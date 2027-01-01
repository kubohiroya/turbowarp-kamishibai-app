import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {zipSync} from 'fflate';
import {parse, stringify} from 'yaml';

import schema from '../../schema/dsl-4.schema.json' with {type: 'json'};
import {
  addProjectAsset,
  projectTarget,
  readProjectMaterial,
} from '../builder/dsl4-asset-project-material.js';
import {
  authorDsl4BlockSourceGraphSb3,
  authorDsl4BlockSourceSb3,
} from '../builder/dsl4-block-source-author.js';
import {unwrapDsl4AuthoredRuntimeSource} from '../builder/dsl4-catalog-extensions.js';
import {createDsl4BlockSourceGraph} from '../dsl4/block-source-export.js';
import {removeDsl4BlockSourceDeclarations} from '../dsl4/compiled-project.js';
import {
  collectDsl4DefinitionReferences,
  definitionRecord as record,
} from '../dsl4/definition-references.js';
import type {Dsl4StoryDocumentAsset} from '../dsl4/story-asset.js';
import {extractDsl4BlockSourcesFromProject} from '../dsl4/turbowarp-yaml-json-block-source.js';
import {omit, storyExecutableValue} from './executable-value.js';
import {
  openSb3,
  projectEntry,
  runtimeComponent,
  runtimeExtensionId,
  zipOptions,
  type WorkProject,
} from './project.js';
import {simplifyStorySource} from './simplify-story-source.js';
import {alignAssetBundle} from './story-assets.js';
import {
  parseGraph,
  projectAssetKinds,
  requireParsed,
  storyFrontend,
  withAssetContents,
} from './story-source.js';

type Source = Record<string, unknown>;
type BlockSources = ReturnType<typeof extractDsl4BlockSourcesFromProject>;

export interface SimplifyBlocksOptions {
  /** The directory that the story's asset files are named from. */
  assetRoot: string;
  /** Let an author switch parts of the script off ("use this part"). On by default. */
  sourceSections?: boolean;
}

export interface SimplifiedBlocks {
  archive: Buffer;
  /** How many assets became the project's own costumes, backdrops and sounds. */
  materialized: number;
  /** How many declarations were left out because the App supplies the same thing. */
  omitted: number;
}

/** The embedded authoring runtime, or undefined when the SB3 was not written by this App. */
function authoredRuntime(project: WorkProject): string | undefined {
  const prefix = 'data:text/javascript;base64,';
  const url = project.extensionURLs?.[runtimeExtensionId] ?? '';
  if (!url.startsWith(prefix)) return undefined;
  const source = Buffer.from(url.slice(prefix.length), 'base64').toString('utf8');
  return source.includes('// Kamishibai capabilities: simple-speech-v1') ? source : undefined;
}

async function composeBlocks(blocks: BlockSources, project: WorkProject): Promise<string> {
  if (Object.keys(blocks.sources).length === 1) return blocks.sources[blocks.entryPath]!;
  return parseGraph(await createDsl4BlockSourceGraph(blocks), project).canonicalSource;
}

/** The filename an author gave to a document: the blocks keep it as the label of its hat. */
function documentFilename(blocks: BlockSources, project: WorkProject, sourcePath: string): string {
  const {targetName, blockId} = blocks.sourceLocations[sourcePath]!;
  const target = project.targets.find(({name}) => name === targetName);
  const label = target?.blocks[blockId]?.inputs?.LABEL;
  const literal = Array.isArray(label) ? (label[1] as unknown) : undefined;
  const filename = Array.isArray(literal) ? (literal[1] as unknown) : undefined;
  if (typeof filename !== 'string') throw new Error(`The document ${sourcePath} has no filename.`);
  return filename;
}

/** Scenes of documents behind a switched-off "use this part". The composed story lacks them. */
function switchedOffScenes(blocks: BlockSources, composed: Source) {
  const scenes: Source = {};
  const documents = new Set<string>();
  for (const [sourcePath, text] of Object.entries(blocks.sources)) {
    const source = record(parse(text));
    // A document of assets holds declarations, not scenes to switch.
    if (sourcePath === blocks.entryPath || !Object.hasOwn(source, 'scenes')) continue;
    const own = record(source.scenes);
    if (Object.keys(own).some((scene) => Object.hasOwn(record(composed.scenes), scene))) continue;
    documents.add(sourcePath);
    Object.assign(scenes, own);
  }
  return {scenes, documents};
}

/** Write the simplified story back into the documents it came from. */
function splitIntoDocuments(
  blocks: BlockSources,
  project: WorkProject,
  simplified: Source,
  switchedOff: ReadonlySet<string>,
): Record<string, string> {
  const sources: Record<string, string> = {};
  const filenames = new Map<string, string>();
  const entryAssets = {...record(simplified.assets)};
  const emptied = new Set<string>();
  for (const [sourcePath, text] of Object.entries(blocks.sources)) {
    if (sourcePath === blocks.entryPath) continue;
    const source = record(parse(text));
    const keys = Object.keys(source);
    if (keys.length > 1 || (keys.length === 1 && keys[0] !== 'scenes' && keys[0] !== 'assets'))
      throw new Error(`${sourcePath} must hold only scenes or only assets.`);
    const filename = documentFilename(blocks, project, sourcePath);
    if (Object.hasOwn(sources, filename)) throw new Error(`Two documents are named ${filename}.`);
    filenames.set(sourcePath, filename);
    if (keys.length === 0 || switchedOff.has(sourcePath)) {
      sources[filename] = text;
    } else if (keys[0] === 'assets') {
      const ids = Object.keys(record(source.assets)).filter((id) => Object.hasOwn(entryAssets, id));
      const assets = Object.fromEntries(ids.map((id) => [id, entryAssets[id]]));
      for (const id of ids) delete entryAssets[id];
      if (ids.length === 0) emptied.add(sourcePath);
      else sources[filename] = stringify({assets}, {lineWidth: 0});
    } else {
      // Simplification may have replaced asset names inside the scenes, so take them from there.
      const scenes = Object.fromEntries(
        Object.keys(record(source.scenes)).map((scene) => {
          if (!Object.hasOwn(record(simplified.scenes), scene))
            throw new Error(`The simplified story lacks the scene ${scene}.`);
          return [scene, record(simplified.scenes)[scene]];
        }),
      );
      sources[filename] = stringify({scenes}, {lineWidth: 0});
    }
  }
  const filenameOf = (sourcePath: unknown) => {
    const filename = filenames.get(String(sourcePath));
    if (filename === undefined)
      throw new Error(`The included document ${String(sourcePath)} is missing.`);
    return filename;
  };
  const definitions = omit(simplified, 'scenes');
  if (Object.keys(entryAssets).length > 0) definitions.assets = entryAssets;
  else delete definitions.assets;
  const entry = record(parse(blocks.sources[blocks.entryPath]!));
  // The top-level `invalidate` holds the includes behind "use this part".
  const invalidate = Array.isArray(entry.invalidate)
    ? entry.invalidate.map((item: unknown) => ({
        ...record(item),
        ...(typeof record(item).after === 'string' ? {after: filenameOf(record(item).after)} : {}),
        then: {include: [record(record(item).then).include].flat().map(filenameOf)},
      }))
    : undefined;
  sources[blocks.entryPath] = stringify({
    ...definitions,
    include: [entry.include]
      .flat()
      .filter((sourcePath) => !emptied.has(String(sourcePath)))
      .map(filenameOf),
    ...(invalidate ? {invalidate} : {}),
  });
  return sources;
}

/**
 * Make the blocks written by `author-block-dsl` easier to edit: turn the files of costumes,
 * backdrops and sounds into the project's own, then leave out the declarations the App supplies by
 * itself. Fails unless the story still does exactly the same with the same files. An SB3 that this
 * App did not author, or with nothing to simplify, is returned unchanged.
 */
export async function simplifyBlocks(
  archive: Uint8Array,
  {assetRoot, sourceSections = true}: SimplifyBlocksOptions,
): Promise<SimplifiedBlocks> {
  const unchanged = {archive: Buffer.from(archive), materialized: 0, omitted: 0};
  const {files, project} = openSb3(archive);
  const bundle = authoredRuntime(project);
  if (bundle === undefined) return unchanged;
  const runtime = unwrapDsl4AuthoredRuntimeSource(bundle);

  const blocks = extractDsl4BlockSourcesFromProject(project);
  const text = await composeBlocks(blocks, project);
  if (text.includes('# kamishibai-block-sections-v1:'))
    throw new Error('A story with switched-off parts of a script cannot be simplified.');
  const normalize = (source: Source) =>
    requireParsed(storyFrontend.parse(stringify(source), {project})).storyDocument;
  const original = record(parse(text));
  const assetFiles = new Map<string, {file: string; bytes: Buffer}>();
  const root = path.resolve(assetRoot);
  for (const [id, raw] of Object.entries(record(original.assets))) {
    const {kind, file} = record(raw);
    if (!projectAssetKinds.has(String(kind)) || typeof file !== 'string') continue;
    const filename = path.resolve(root, file);
    if (!filename.startsWith(root + path.sep))
      throw new Error(`The asset ${id} must be inside the story directory.`);
    assetFiles.set(id, {file, bytes: await readFile(filename)});
  }
  const describe = async (source: Source) =>
    storyExecutableValue(
      await withAssetContents(normalize(source), files, project, (id) => {
        const asset = assetFiles.get(id);
        if (!asset) throw new Error(`The file of the asset ${id} is missing.`);
        return asset.bytes;
      }),
    );
  const expected = await describe(original);

  const source = structuredClone(original);
  const before = normalize(original);
  for (const [id, {file, bytes}] of assetFiles) {
    const declared = record(record(source.assets)[id]);
    const asset = declared as Parameters<typeof addProjectAsset>[3];
    const target = projectTarget(project, asset, id);
    const key = asset.kind === 'sound' ? 'sounds' : 'costumes';
    const slots = (target[key] ??= []) as {name?: unknown}[];
    const index = slots.findIndex(({name}) => name === id);
    if (index >= 0) slots.splice(index, 1);
    if (slots.some(({name}) => name === id))
      throw new Error(`${String(target.name)} has two assets named ${id}.`);
    addProjectAsset(files, project, id, asset, {files: [{path: file, bytes}]});
    // Keep the order of the costumes an existing one is replaced in.
    if (index >= 0) slots.splice(index, 0, slots.pop()!);
    const own = {...omit(declared, 'file'), name: id};
    record(source.assets)[id] = own;
    const [stored] = readProjectMaterial(files, project, id, own as Dsl4StoryDocumentAsset).files;
    if (!stored || !Buffer.from(stored.bytes).equals(bytes))
      throw new Error(`The project did not keep the bytes of the asset ${id}.`);
  }
  // A Stage sound must not start playing on a default cover that was silent before.
  const cover = record(before.cover);
  if (assetFiles.size > 0 && source.cover === undefined && before.cover) {
    const assets = record(before.assets);
    const {scenes} = source;
    delete source.scenes;
    source.cover = {
      backdrop: record(assets[String(cover.backdrop)]).name,
      ...(cover.bgm === undefined ? {} : {bgm: record(assets[String(cover.bgm)]).name}),
    };
    source.scenes = scenes;
  }
  if ((await describe(source)) !== expected)
    throw new Error("Moving files into the project's own assets changed the story.");

  const switchedOff =
    Object.keys(blocks.sources).length > 1 ? switchedOffScenes(blocks, original) : undefined;
  const {source: simplified, removed} = simplifyStorySource(source, {
    normalize,
    // What a switched-off scene uses must stay declared, so that switching it on works.
    references: (value) =>
      collectDsl4DefinitionReferences(
        switchedOff?.documents.size
          ? {...value, scenes: {...record(value.scenes), ...switchedOff.scenes}}
          : value,
        schema,
      ),
  });
  if (assetFiles.size === 0 && removed.length === 0) return unchanged;
  if ((await describe(simplified)) !== expected)
    throw new Error('Leaving out declarations changed the story.');

  const sourceGraph = switchedOff
    ? await createDsl4BlockSourceGraph({
        ...blocks,
        sources: splitIntoDocuments(blocks, project, simplified, switchedOff.documents),
      })
    : undefined;
  removeDsl4BlockSourceDeclarations(project);
  files['project.json'] = projectEntry(project);
  const options = {
    baseBytes: zipSync(files),
    sourceFrontend: storyFrontend,
    sourceSections,
    narrativeRuntimeSource: runtime,
  };
  const authored = sourceGraph
    ? await authorDsl4BlockSourceGraphSb3({...options, sourceGraph})
    : authorDsl4BlockSourceSb3({...options, sourceText: stringify(simplified)});
  if (!authored.ok) throw new Error(JSON.stringify(authored.diagnostics));
  const output = openSb3(authored.bytes);
  const written = record(
    parse(await composeBlocks(extractDsl4BlockSourcesFromProject(output.project), output.project)),
  );
  if ((await describe(written)) !== expected)
    throw new Error('The simplified blocks do not read back as the same story.');
  const component = runtimeComponent(output.project);
  if (component?.assets) {
    component.assets = await alignAssetBundle(output.project, record(component.assets), {
      allowMissingFiles: true,
    });
    output.files['project.json'] = projectEntry(output.project);
  }
  return {
    archive: Buffer.from(zipSync(output.files, zipOptions)),
    materialized: assetFiles.size,
    omitted: removed.length,
  };
}
