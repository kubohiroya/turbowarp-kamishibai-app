import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {strFromU8, unzipSync} from 'fflate';
import {parse} from 'yaml';

import schema from '../../schema/dsl-4.schema.json' with {type: 'json'};
import {readProjectMaterial} from '../builder/dsl4-asset-project-material.js';
import {loadDsl4BuildSourceGraph} from '../builder/dsl4-source-graph.js';
import {definitionRecord as record} from '../dsl4/definition-references.js';
import {createDsl4ProductionSourceFrontend} from '../dsl4/production-source-frontend.js';
import type {ParseResult, ParseSuccess} from '../dsl4/source-frontend.js';
import {createDsl4SourceGraphFrontend} from '../dsl4/source-graph-frontend.js';
import {createDsl4SourceGraph} from '../dsl4/source-graph.js';
import type {Dsl4StoryDocumentAsset} from '../dsl4/story-asset.js';
import {omit, storyExecutableValue} from './executable-value.js';

type Graph = Awaited<ReturnType<typeof createDsl4SourceGraph>>;
type Project = Record<string, unknown>;

/** The kinds of asset that have a slot of their own in a Scratch project. */
export const projectAssetKinds: ReadonlySet<string> = new Set(['costume', 'backdrop', 'sound']);

export const storyFrontend = createDsl4ProductionSourceFrontend(schema, {
  narrativeControlEnabled: true,
});

/** The parsed story, or an error that names what the App rejected. */
export function requireParsed(result: ParseResult): ParseSuccess {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result;
}

export function parseGraph(graph: Graph, project?: Project): ParseSuccess {
  return requireParsed(
    createDsl4SourceGraphFrontend(storyFrontend).parse(graph, {
      project,
      featureFlags: {dsl4Runtime: true},
      maxComposedSourceBytes: graph.limits.maxTotalSourceBytes,
    }),
  );
}

/** The included documents of a story: a directory, or their text by filename. */
export type StoryDocuments = string | {entryPath: string; files: Readonly<Record<string, string>>};

/**
 * Put the documents a story includes into one source, as a build does. A story without `include` is
 * returned unchanged.
 */
export async function composeStorySource(
  sourceText: string,
  documents: StoryDocuments,
  project?: Project,
): Promise<string> {
  if (!Object.hasOwn(record(parse(sourceText)), 'include')) return sourceText;
  const graph =
    typeof documents === 'string'
      ? await loadDsl4BuildSourceGraph(documents, {
          manifest: {path: 'story.k4.yml'},
          descriptor: {text: sourceText},
        })
      : await createDsl4SourceGraph(documents.entryPath, {
          readSource(filename) {
            const source = Object.hasOwn(documents.files, filename)
              ? documents.files[filename]
              : undefined;
            if (source === undefined) throw new Error(`The story source ${filename} is missing.`);
            return source;
          },
        });
  return parseGraph(graph, project).canonicalSource;
}

/** Read and compose the story that `export-block-dsl --format json` reports, as a file or a ZIP. */
export async function readExportedStory(cliOutput: string, project?: Project): Promise<string> {
  const {kind, entryFilename, outputPath, files} = JSON.parse(cliOutput) as {
    kind: 'single' | 'package';
    entryFilename: string;
    outputPath: string;
    files: {path: string}[];
  };
  if (kind === 'single') return readFile(outputPath, 'utf8');
  const entry = files.find(({path: filename}) => filename.endsWith(`/${entryFilename}`));
  if (!entry) throw new Error(`The export does not list its entry ${entryFilename}.`);
  const prefix = `${path.posix.dirname(entry.path)}/`;
  const sources = Object.fromEntries(
    Object.entries(unzipSync(await readFile(outputPath))).map(([name, bytes]) => {
      if (!name.startsWith(prefix)) throw new Error(`Unexpected file in the export: ${name}.`);
      return [name.slice(prefix.length), strFromU8(bytes)];
    }),
  );
  const source = sources[entryFilename];
  if (source === undefined) throw new Error(`The export does not hold its entry ${entryFilename}.`);
  return composeStorySource(source, {entryPath: entryFilename, files: sources}, project);
}

/** The bytes of a costume, backdrop or sound, from its file or from its slot in the project. */
function assetBytes(
  archive: Record<string, Uint8Array>,
  project: Project,
  id: string,
  asset: Dsl4StoryDocumentAsset,
): Uint8Array {
  const [file] = readProjectMaterial(archive, project, id, asset).files;
  if (!file) throw new Error(`The project holds no file for the asset ${id}.`);
  return file.bytes;
}

/**
 * Describe each costume, backdrop and sound by its bytes instead of where they are kept, so that a
 * story reading files and one using the project's own costumes can be compared.
 */
export async function withAssetContents(
  story: Readonly<Record<string, unknown>>,
  archive: Record<string, Uint8Array>,
  project: Project,
  readAssetFile: (id: string, file: string) => Promise<Uint8Array> | Uint8Array,
): Promise<Record<string, unknown>> {
  const assets: Record<string, unknown> = {};
  for (const [id, raw] of Object.entries(record(story.assets))) {
    const asset = record(raw) as Dsl4StoryDocumentAsset;
    if (!projectAssetKinds.has(String(asset.kind)) || asset.delivery === 'remote') {
      assets[id] = raw;
      continue;
    }
    const bytes =
      typeof asset.file === 'string'
        ? await readAssetFile(id, asset.file)
        : assetBytes(archive, project, id, asset);
    assets[id] = {
      ...omit(record(raw), 'id', 'file', 'name'),
      contentSha256: createHash('sha256').update(bytes).digest('hex'),
    };
  }
  return {...structuredClone(story), assets};
}

/**
 * What a story does, as text to compare: its commands and settings, with each asset given by its
 * contents. Names of declarations nothing uses, and where an asset is kept, make no difference.
 *
 * `assetRoot` holds the included documents and the asset files that the source names.
 */
export async function describeStory(
  sourceText: string,
  archive: Uint8Array,
  assetRoot: string,
): Promise<string> {
  const files = unzipSync(archive);
  if (!files['project.json']) throw new Error('The SB3 must contain project.json.');
  const project = JSON.parse(strFromU8(files['project.json'])) as Project;
  const {storyDocument} = requireParsed(
    storyFrontend.parse(await composeStorySource(sourceText, assetRoot, project), {project}),
  );
  return storyExecutableValue(
    await withAssetContents(storyDocument, files, project, (_id, file) =>
      readFile(path.resolve(assetRoot, file)),
    ),
  );
}
