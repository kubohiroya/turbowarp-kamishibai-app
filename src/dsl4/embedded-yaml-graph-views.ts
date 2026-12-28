import {dsl4RuntimeTranslations, localizeDsl4ExtensionInfo} from './block-palette-i18n.js';
import {cloneKamishibaiDocumentProject} from './embedded-yaml-project-clone.js';
import {
  Dsl4IncludeEntriesError,
  dsl4IncludePaths,
  mapDsl4IncludeEntries,
  readDsl4IncludeEntries,
  writeDsl4IncludeEntries,
} from './source-include-entries.js';
import type {Dsl4IncludeEntry} from './source-include-entries.js';
import {
  addSchemaLineCommentBlocks,
  stripSchemaLineCommentBlocks,
  reconcileSchemaLineComments,
  type SchemaSourceLocation,
  type ObservedSchemaLineComment,
  type SchemaLineCommentDescriptor,
} from './embedded-yaml-schema-comments.js';
import {parse} from 'yaml';
import {dsl4AuthoringBlockName, isDsl4ConfigBlockSourceHat} from './block-source-shared.js';
import {appendKamishibaiSettingsRows, joinKamishibaiDocumentSettingsHats} from './settings-hats.js';
import {
  removeKamishibaiSettingsHat,
  placeKamishibaiSettingsHat,
} from './embedded-yaml-settings-hat.js';
import {readReference} from '@kubohiroya/turbowarp-document-source';
import {
  createYamlBlockDefinitions,
  createYamlBlockMenus,
  createYamlBlockOpcodes,
} from '@kubohiroya/turbowarp-yaml-json/yaml-blocks';
import {
  createYamlSourceBlockView,
  readYamlSourceBlockView,
} from '@kubohiroya/turbowarp-yaml-json/source-view';
import {
  readDocumentViewMetadata,
  writeDocumentViewMetadata,
} from '@kubohiroya/turbowarp-document-data/view-metadata';
import {parseSourceSyntax} from '@kubohiroya/turbowarp-yaml-json/source-syntax';
import {
  encodeSourceDocumentReference,
  normalizeSourceDocumentPreview,
  type SourceDocumentReference,
} from '@kubohiroya/turbowarp-document-data/composition';
import {kamishibaiDocumentOwner} from './embedded-yaml-document-owner.js';
import {
  readEmbeddedYamlSourceGraphRecord,
  sourceGraphDocumentId,
  sourceGraphDocumentPath,
} from './embedded-yaml-source-graph.js';
import {collectDsl4LocalizedSayLines} from './localized-story-validation.js';
import {resolveDsl4IncludePath} from './source-graph.js';
import {
  createDsl4StructuredBlockSourceDeclaration,
  createDsl4BlockAuthoringInfo,
  createDsl4LocalizedBlockMenus,
  dsl4LocalizedNoVoice,
  readDsl4StructuredBlockSource,
} from './structured-block-source-codec.js';
import {
  dsl4LabeledBlockSourceHatOpcode,
  dsl4ConfigBlockSourceHatOpcode,
  isDsl4LabeledBlockSourceHat,
  isDsl4IncludeBlocks,
} from './block-source-shared.js';
import {dsl4IncludeBlocksOpcode} from './structured-block-source-codec.js';
import {
  createKamishibaiIncludeReferenceView,
  readKamishibaiIncludeReferenceView,
  createDsl4EmbeddedYamlIncludeDefinition,
  dsl4EmbeddedYamlIncludeOpcode,
  dsl4BundledEmbeddedYamlIncludeOpcode,
  type KamishibaiIncludeReferenceDescriptor,
} from './embedded-yaml-include-views.js';
import {
  createDsl4EmbeddedYamlHatDefinition,
  createDsl4EmbeddedYamlConfigHatDefinition,
  installDsl4EmbeddedYamlRoot,
} from './embedded-yaml-hat.js';
import {
  kamishibaiEmbeddedYamlProviderId,
  kamishibaiProjectSchemaRepresentation,
  dsl4EmbeddedYamlHatOpcode,
  dsl4BundledEmbeddedYamlHatOpcode,
  dsl4EmbeddedYamlConfigHatOpcode,
  dsl4BundledEmbeddedYamlConfigHatOpcode,
} from './embedded-yaml-identity.js';
import {patchKamishibaiSourceValue} from './embedded-yaml-syntax-patch.js';
import type {Dsl4SourceFrontend} from './source-frontend.js';
type ObjectRecord = Record<string, unknown>;
const record = (v: unknown): v is ObjectRecord =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), {code});
}
const key = (ref: SourceDocumentReference) => encodeSourceDocumentReference(ref);
const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const canonical = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonical)
    : record(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;
const roles = (form: 'bundled' | 'unbundled') =>
  form === 'bundled'
    ? {
        story: dsl4BundledEmbeddedYamlHatOpcode,
        config: dsl4BundledEmbeddedYamlConfigHatOpcode,
        include: dsl4BundledEmbeddedYamlIncludeOpcode,
      }
    : {
        story: dsl4EmbeddedYamlHatOpcode,
        config: dsl4EmbeddedYamlConfigHatOpcode,
        include: dsl4EmbeddedYamlIncludeOpcode,
      };
function selectedOwner(project: ObjectRecord, reference: SourceDocumentReference) {
  const selected = kamishibaiDocumentOwner(project);
  if (!selected || selected.owner.sourceDocuments === undefined)
    fail('SOURCE_GRAPH_MISSING', 'This project does not contain canonical raw module files.');
  if (reference.providerId !== kamishibaiEmbeddedYamlProviderId)
    fail('DOCUMENT_UNKNOWN', 'This document belongs to a different source owner.');
  const graph = readEmbeddedYamlSourceGraphRecord(selected.owner.sourceDocuments),
    path = sourceGraphDocumentPath(graph, reference.documentId);
  return {...selected, graph, path, file: graph.files[path]!};
}
function targets(project: ObjectRecord): ObjectRecord[] {
  if (
    !Array.isArray(project.targets) ||
    project.targets.some((t) => !record(t) || !record(t.blocks))
  )
    fail('VIEW_PROJECT_INVALID', 'A project with serialized target block graphs is required.');
  return project.targets as ObjectRecord[];
}
interface Root {
  id: string;
  block: ObjectRecord;
  target: ObjectRecord;
}
function root(
  project: ObjectRecord,
  reference: SourceDocumentReference,
  opcode: string,
): Root | null {
  const found: Root[] = [];
  for (const target of targets(project))
    for (const [id, b] of Object.entries(target.blocks as ObjectRecord))
      if (record(b) && b.opcode === opcode) {
        let ref: SourceDocumentReference;
        try {
          ref = readReference(b, {blocks: target.blocks});
        } catch {
          fail('VIEW_ROOT_INVALID', 'A source document reference is malformed.');
        }
        if (key(ref) !== key(reference)) continue;
        if (
          b.parent !== null ||
          b.topLevel !== true ||
          b.shadow === true ||
          !record(b.inputs) ||
          Object.keys(b.inputs).length
        )
          fail('VIEW_ROOT_INVALID', 'A document root has unsupported connections.');
        found.push({id, block: b, target});
      }
  if (found.length > 1)
    fail('VIEW_ROOT_INVALID', 'The document has duplicate roots with the same role.');
  return found[0] ?? null;
}
function edges(b: ObjectRecord): string[] {
  const result = typeof b.next === 'string' ? [b.next] : [];
  for (const input of Object.values(record(b.inputs) ? b.inputs : {}))
    if (Array.isArray(input))
      for (const v of input.slice(1)) if (typeof v === 'string') result.push(v);
  return result;
}
function subtree(r: Root): ObjectRecord {
  const result: ObjectRecord = {};
  const pending = [r.id];
  let count = 0;
  while (pending.length) {
    const id = pending.pop()!;
    if (Object.hasOwn(result, id)) fail('VIEW_GRAPH_INVALID', 'A view graph is cyclic or shared.');
    const b = (r.target.blocks as ObjectRecord)[id];
    if (!record(b)) fail('VIEW_GRAPH_INVALID', 'A view block is missing.');
    if (++count > 100000) fail('VIEW_GRAPH_LIMIT', 'The view graph exceeds its block limit.');
    result[id] = clone(b);
    pending.push(...Array.from(new Set(edges(b))).reverse());
  }
  return result;
}
function removeBody(
  project: ObjectRecord,
  reference: SourceDocumentReference,
  form: 'bundled' | 'unbundled',
  schema: boolean,
) {
  const known = roles(form),
    story = root(project, reference, known.story);
  if (!story) fail('VIEW_ROOT_MISSING', 'The document root is missing.');
  const config = schema ? root(project, reference, known.config) : null;
  for (const r of [story, ...(config ? [config] : [])]) {
    const blocks = r.target.blocks as ObjectRecord,
      owned = new Set(Object.keys(subtree(r)).filter((id) => id !== r.id));
    for (const [id, b] of Object.entries(blocks))
      if (id !== r.id && !owned.has(id) && record(b) && edges(b).some((next) => owned.has(next)))
        fail('VIEW_GRAPH_INVALID', 'Another script shares document view blocks.');
    for (const id of owned) delete blocks[id];
    r.block.next = null;
    if (r === config) removeKamishibaiSettingsHat(r.target, story.block, r.id);
    if (record(r.target.comments))
      for (const [id, c] of Object.entries(r.target.comments))
        if (record(c) && typeof c.blockId === 'string' && owned.has(c.blockId))
          delete r.target.comments[id];
  }
}
function uniquePrefix(project: ObjectRecord) {
  let prefix = 'graphYaml1_',
    serial = 1;
  const ids = targets(project).flatMap((t) => Object.keys(t.blocks as ObjectRecord));
  while (ids.some((id) => id.startsWith(prefix))) prefix = `graphYaml${++serial}_`;
  return prefix;
}
/** One conversion reads the same files many times; their values are kept only until it ends. */
let conversions = 0;
const sourceValues = new Map<string, ObjectRecord>();
async function duringConversion<T>(operation: () => Promise<T>): Promise<T> {
  conversions++;
  try {
    return await operation();
  } finally {
    if (--conversions === 0) sourceValues.clear();
  }
}
/** The caller owns the returned value and may change it. */
function parsed(source: string): ObjectRecord {
  const known = sourceValues.get(source);
  if (known) return structuredClone(known);
  const value = parse(source) as unknown;
  if (!record(value)) fail('VIEW_SOURCE_INVALID', 'A source module must be a YAML mapping.');
  if (conversions) sourceValues.set(source, structuredClone(value));
  return value;
}
function includeValues(value: ObjectRecord): Dsl4IncludeEntry[] {
  const entries = readDsl4IncludeEntries(value);
  if (!entries)
    fail(
      'VIEW_INCLUDE_LITERAL',
      'Includes must use static relative source paths, optionally in a top-level invalidate.',
    );
  return entries;
}
function relativePath(from: string, to: string) {
  const base = from.split('/').slice(0, -1),
    dest = to.split('/');
  while (base.length && dest.length && base[0] === dest[0]) {
    base.shift();
    dest.shift();
  }
  return [...base.map(() => '..'), ...dest].join('/');
}
function translateTrackReferences(
  project: ObjectRecord,
  graph: ReturnType<typeof readEmbeddedYamlSourceGraphRecord>,
  reference: SourceDocumentReference,
  direction: 'to-blocks' | 'to-source',
  roots?: readonly Root[],
) {
  const entry = parsed(graph.files[graph.entryPath]!.source);
  const localization = record(entry.localization) ? entry.localization : {};
  if (!record(entry.localization)) return;
  const paths = record(localization.tracks) ? Object.values(localization.tracks) : [];
  const originals = new Map(
    paths
      .filter((path): path is string => typeof path === 'string')
      .map((path) => [resolveDsl4IncludePath(graph.entryPath, path), path] as const),
  );
  const references = new Map(
    Object.keys(graph.files).map((path) => [
      key({providerId: reference.providerId, documentId: sourceGraphDocumentId(graph, path)}),
      path,
    ]),
  );
  const inputs = roots
    ? roots.map((root) => {
        const blocks = root.target.blocks as ObjectRecord;
        return {blocks, trackCandidates: Object.keys(subtree(root)).map((id) => blocks[id])};
      })
    : targets(project).map((target) => {
        const blocks = target.blocks as ObjectRecord;
        return {blocks, trackCandidates: Object.values(blocks)};
      });
  for (const {blocks, trackCandidates} of inputs) {
    for (const block of trackCandidates) {
      if (!record(block) || dsl4AuthoringBlockName(block.opcode) !== 'localizationTrack') continue;
      if (!record(block.inputs) || !record(block.fields))
        fail('VIEW_TRACK_REFERENCE', 'A language reference has invalid arguments.');
      if (direction === 'to-blocks') {
        const sourcePath = String(staticValue(blocks, block.inputs.DOCUMENT));
        const path = resolveDsl4IncludePath(graph.entryPath, sourcePath);
        if (!Object.hasOwn(graph.files, path))
          fail('VIEW_TRACK_REFERENCE', 'The language document is missing.');
        delete block.inputs.DOCUMENT;
        block.fields.DOCUMENT = [
          key({
            providerId: reference.providerId,
            documentId: sourceGraphDocumentId(graph, path),
          }),
          null,
        ];
      } else {
        const field = block.fields.DOCUMENT;
        const path =
          Array.isArray(field) && typeof field[0] === 'string'
            ? references.get(field[0])
            : undefined;
        if (Object.hasOwn(block.inputs, 'DOCUMENT') || !path || path === graph.entryPath)
          fail('VIEW_TRACK_REFERENCE', 'A language must point to a document in this project.');
        const locale = String(staticValue(blocks, block.inputs.LOCALE));
        const original = record(localization.tracks) ? localization.tracks[locale] : undefined;
        const sourcePath =
          typeof original === 'string' && resolveDsl4IncludePath(graph.entryPath, original) === path
            ? original
            : (originals.get(path) ?? relativePath(graph.entryPath, path));
        block.inputs.DOCUMENT = [1, [10, sourcePath]];
        delete block.fields.DOCUMENT;
      }
    }
  }
}

/** Turn connected entry selectors into literals on the temporary block-location graph. */
export function translateKamishibaiGraphPreviewTrackReferences(
  project: ObjectRecord,
  entryReference: SourceDocumentReference,
) {
  const {graph, form} = selectedOwner(project, entryReference);
  const known = roles(form);
  const roots = [
    root(project, entryReference, known.story),
    root(project, entryReference, known.config),
  ].filter((view) => view !== null);
  translateTrackReferences(project, graph, entryReference, 'to-source', roots);
}
function descriptorFor(
  project: ObjectRecord,
  reference: SourceDocumentReference,
): KamishibaiIncludeReferenceDescriptor {
  const selected = selectedOwner(project, reference);
  return {
    version: 1,
    kind: 'schema-include-references',
    form: selected.form,
    entryReference: {
      providerId: reference.providerId,
      documentId: sourceGraphDocumentId(selected.graph, selected.graph.entryPath),
    },
    documents: Object.keys(selected.graph.files)
      .sort()
      .map((path) => ({
        reference: {
          providerId: reference.providerId,
          documentId: sourceGraphDocumentId(selected.graph, path),
        },
        label: path === selected.graph.entryPath ? '' : path,
      })),
    maxIncludeDepth: 32,
  };
}
function rawModuleDeclaration(
  selected: ReturnType<typeof selectedOwner>,
  path: string,
  prefix: string,
) {
  const source = parsed(selected.graph.files[path]!.source);
  const includes = mapDsl4IncludeEntries(includeValues(source), (value) => {
    const target = resolveDsl4IncludePath(path, value);
    if (!selected.graph.files[target] || target === selected.graph.entryPath)
      fail('VIEW_INCLUDE_UNKNOWN', 'An include must refer to a known module file.');
    return target;
  });
  delete source.include;
  delete source.invalidate;
  const declaration = createDsl4StructuredBlockSourceDeclaration({
    source,
    form: selected.form === 'bundled' ? 'bundle' : 'runtime',
    hatId: `${prefix}root`,
    idPrefix: prefix,
    label: path === selected.graph.entryPath ? '' : path,
    includeLabels: includes,
    version: '4.0',
    simpleSpeech: false,
    textSafeLiterals: true,
  });
  for (const block of Object.values(declaration))
    for (const value of Object.values(block.inputs))
      if (
        Array.isArray(value) &&
        Array.isArray(value[1]) &&
        value[1][0] === 10 &&
        typeof value[1][1] === 'string' &&
        /[\r\n]/u.test(value[1][1])
      )
        fail(
          'VIEW_LITERAL_UNSUPPORTED',
          'Use YAML blocks or raw source for multiline schema fields.',
        );
  return declaration;
}

function rawDeclarations(project: ObjectRecord, reference: SourceDocumentReference) {
  const selected = selectedOwner(project, reference),
    descriptor = descriptorFor(project, reference),
    prefix = uniquePrefix(project);
  const all: ObjectRecord = {};
  for (const [index, path] of Object.keys(selected.graph.files).sort().entries())
    Object.assign(all, rawModuleDeclaration(selected, path, `${prefix}${index}_`));
  const temporary = {
    targets: [{isStage: true, name: 'Stage', blocks: all}],
  };
  const result = createKamishibaiIncludeReferenceView(temporary, descriptor).project;
  translateTrackReferences(result, selected.graph, reference, 'to-blocks');
  return result;
}
function staticValue(blocks: ObjectRecord, input: unknown): unknown {
  if (!Array.isArray(input) || ![1, 2, 3].includes(input[0] as number))
    fail('VIEW_LITERAL_INVALID', 'A source input must be a static scalar.');
  const v = input[1];
  if (
    Array.isArray(v) &&
    [4, 5, 6, 7, 8, 10, 11].includes(v[0] as number) &&
    ['string', 'number', 'boolean'].includes(typeof v[1])
  )
    return v[1];
  if (typeof v === 'string') {
    const b = blocks[v];
    if (
      record(b) &&
      b.shadow === true &&
      b.next === null &&
      b.topLevel === false &&
      record(b.fields) &&
      record(b.inputs) &&
      !Object.keys(b.inputs).length
    ) {
      const field =
        b.opcode === 'text'
          ? b.fields.TEXT
          : /^math_(?:number|integer|whole_number|positive_number|angle)$/u.test(String(b.opcode))
            ? b.fields.NUM
            : null;
      if (Array.isArray(field) && ['string', 'number', 'boolean'].includes(typeof field[0]))
        return field[0];
    }
  }
  fail('VIEW_LITERAL_INVALID', 'Dynamic reporters cannot supply source literals.');
}

/** Round-trip only the installed module. The raw graph has already been validated as a whole. */
function installSchemaModule(
  project: ObjectRecord,
  reference: SourceDocumentReference,
  selected: ReturnType<typeof selectedOwner>,
  existing: Root | null,
) {
  const stage = existing?.target ?? targets(project).find((target) => target.isStage === true);
  if (!stage) fail('VIEW_PROJECT_INVALID', 'A Stage is required.');
  const prefix = uniquePrefix(project);
  const index = Object.keys(selected.graph.files).sort().indexOf(selected.path);
  const modulePrefix = `${prefix}${index}_`;
  const hatId = `${modulePrefix}root`;
  const declaration = rawModuleDeclaration(selected, selected.path, modulePrefix);
  const temporary = {targets: [{isStage: true, name: 'Stage', blocks: declaration}]};
  const blocks = temporary.targets[0]!.blocks as ObjectRecord;
  const entry = selected.path === selected.graph.entryPath;
  const known = roles(selected.form);
  const existingConfig = root(project, reference, known.config);
  // Settings already connected to the document's hat join the ones its source holds.
  const addedRows = existingConfig?.block.next;
  if (existingConfig) existingConfig.block.next = null;
  if (existingConfig && existingConfig.target !== stage)
    fail('VIEW_GRAPH_INVALID', 'A document configuration must share its target.');
  const generatedConfigId = Object.entries(blocks).find(
    ([, block]) => record(block) && isDsl4ConfigBlockSourceHat(block.opcode),
  )?.[0];
  const read = (
    values: ObjectRecord,
    id: string,
    configHatIds: readonly string[],
    locations?: SchemaSourceLocation[],
  ) =>
    parsed(
      readDsl4StructuredBlockSource(values, id, (input) => staticValue(values, input), {
        entry,
        configHatIds,
        resolveInclude: (include) =>
          String(staticValue(values, (values[include] as {inputs: ObjectRecord}).inputs.LABEL)),
        ...(locations
          ? {onSourceLocation: (path, blockId) => locations.push({path, blockId})}
          : {}),
      }),
    );
  const baseline = read(blocks, hatId, generatedConfigId ? [generatedConfigId] : []);
  for (const merged of Object.values(blocks)) {
    if (!record(merged)) continue;
    const story = isDsl4LabeledBlockSourceHat(merged.opcode);
    const config = isDsl4ConfigBlockSourceHat(merged.opcode);
    if (!story && !config && !isDsl4IncludeBlocks(merged.opcode)) continue;
    const path =
      story || config
        ? selected.path
        : String(staticValue(blocks, (merged.inputs as ObjectRecord).LABEL));
    merged.opcode = story ? known.story : config ? known.config : known.include;
    merged.inputs = {};
    merged.fields = {
      DOCUMENT: [
        key({
          providerId: reference.providerId,
          documentId: sourceGraphDocumentId(selected.graph, path),
        }),
        null,
      ],
    };
  }
  translateTrackReferences(temporary, selected.graph, reference, 'to-blocks');
  const generated = blocks[hatId] as ObjectRecord;
  const rootId = existing?.id ?? hatId;
  if (existing) {
    delete blocks[hatId];
    if (typeof generated.next === 'string')
      (blocks[generated.next] as ObjectRecord).parent = rootId;
    blocks[rootId] = {...existing.block, next: generated.next};
  }
  // An empty settings hat from the palette is already in place; connect the settings to it.
  if (existingConfig && generatedConfigId) {
    const {next} = blocks[generatedConfigId] as ObjectRecord;
    delete blocks[generatedConfigId];
    if (typeof next === 'string') (blocks[next] as ObjectRecord).parent = existingConfig.id;
    existingConfig.block.next = next;
  }
  Object.assign(stage.blocks as ObjectRecord, blocks);
  const configId = existingConfig?.id ?? generatedConfigId;
  const rootIds = [rootId, ...(configId ? [configId] : [])];

  const installed = Object.assign(
    {},
    ...rootIds.map((id) =>
      subtree({id, block: (stage.blocks as ObjectRecord)[id] as ObjectRecord, target: stage}),
    ),
  ) as ObjectRecord;
  const snapshot = {targets: [{isStage: true, blocks: installed}]};
  translateTrackReferences(snapshot, selected.graph, reference, 'to-source');
  const story = installed[rootId] as ObjectRecord;
  story.opcode = dsl4LabeledBlockSourceHatOpcode;
  story.inputs = {VERSION: [1, [10, '4.0']], LABEL: [1, [10, entry ? '' : selected.path]]};
  story.fields = {};
  if (configId)
    Object.assign(installed[configId] as ObjectRecord, {
      opcode: dsl4ConfigBlockSourceHatOpcode,
      inputs: {LABEL: [1, [10, entry ? '' : selected.path]]},
      fields: {},
    });
  for (const block of Object.values(installed)) {
    if (!record(block) || block.opcode !== known.include) continue;
    const destination = readReference(block, {blocks: installed});
    if (destination.providerId !== reference.providerId)
      fail('VIEW_INCLUDE_UNKNOWN', 'An include reference is outside this graph.');
    block.opcode = dsl4IncludeBlocksOpcode;
    block.inputs = {
      LABEL: [1, [10, sourceGraphDocumentPath(selected.graph, destination.documentId)]],
    };
    block.fields = {};
  }
  const locations: SchemaSourceLocation[] = [];
  const value = read(installed, rootId, configId ? [configId] : [], locations);
  if (!same(baseline, value))
    fail('VIEW_NOT_EQUIVALENT', 'The module script view changed the source graph meaning.');
  const lineOpcode = createYamlBlockOpcodes(
    known.story.slice(0, -'embeddedYaml'.length),
  ).lineComment;
  if (typeof lineOpcode !== 'string')
    fail(
      'VIEW_SCHEMA_COMMENT_UNSUPPORTED',
      'The explicit line comment declaration is unavailable.',
    );
  const lineComments = addSchemaLineCommentBlocks({
    source: selected.file.source,
    blocks: stage.blocks as ObjectRecord,
    rootIds,
    locations,
    semanticValue: value,
    opcode: lineOpcode,
    idPrefix: prefix + 'comment-',
  });
  if (configId && !existingConfig)
    placeKamishibaiSettingsHat(stage.blocks as ObjectRecord, rootId, configId);
  if (existingConfig)
    appendKamishibaiSettingsRows(stage.blocks as ObjectRecord, existingConfig.id, addedRows);
  return {
    version: 1,
    kind: 'graph-schema-blocks',
    lineComments,
    reference: clone(reference),
    form: selected.form,
    baseSourceRevision: selected.file.integrity,
    sourceGraphIntegrity: selected.graph.integrity,
  };
}
interface CommentReadDetails {
  locations?: SchemaSourceLocation[];
  blocks?: ObjectRecord;
  rootIds?: string[];
  comments?: ObservedSchemaLineComment[];
}
interface EditedGraphDocument {
  reference: SourceDocumentReference;
  details?: CommentReadDetails;
}

function readGraphValues(
  project: ObjectRecord,
  reference: SourceDocumentReference,
  documents: readonly EditedGraphDocument[] = [],
) {
  const selected = selectedOwner(project, reference),
    descriptor = descriptorFor(project, reference),
    temporary = rawDeclarations(project, reference),
    known = roles(selected.form);
  const edited = documents.length ? cloneKamishibaiDocumentProject(project) : project;
  for (const {reference: editedReference, details} of documents) {
    const editedStory = root(edited, editedReference, known.story);
    if (!editedStory) fail('VIEW_ROOT_MISSING', 'The module root is missing.');
    const editedConfig = root(edited, editedReference, known.config);
    const rootIds = [editedStory.id, ...(editedConfig ? [editedConfig.id] : [])];
    const lineOpcode = createYamlBlockOpcodes(
      known.story.slice(0, -'embeddedYaml'.length),
    ).lineComment;
    if (typeof lineOpcode !== 'string')
      fail(
        'VIEW_SCHEMA_COMMENT_UNSUPPORTED',
        'The explicit line comment declaration is unavailable.',
      );
    const comments = stripSchemaLineCommentBlocks(
      editedStory.target.blocks as ObjectRecord,
      rootIds,
      lineOpcode,
    );
    if (details) {
      details.blocks = editedStory.target.blocks as ObjectRecord;
      details.rootIds = rootIds;
      details.comments = comments;
    }
    const oldStory = root(temporary, editedReference, known.story)!;
    removeBody(temporary, editedReference, selected.form, true);
    const temporaryBlocks = oldStory.target.blocks as ObjectRecord;
    delete temporaryBlocks[oldStory.id];
    for (const r of [editedStory, ...(editedConfig ? [editedConfig] : [])]) {
      const blocks = subtree(r);
      if (Object.keys(blocks).some((id) => Object.hasOwn(temporaryBlocks, id)))
        fail('VIEW_GRAPH_INVALID', 'Document view block IDs conflict.');
      Object.assign(temporaryBlocks, blocks);
    }
  }
  translateTrackReferences(temporary, selected.graph, reference, 'to-source');
  const extracted = readKamishibaiIncludeReferenceView(temporary, descriptor),
    modulePaths = Object.keys(selected.graph.files)
      .filter((p) => p !== selected.graph.entryPath)
      .sort(),
    paths = new Map<string, string>([
      [extracted.entryPath, selected.graph.entryPath],
      ...modulePaths.map(
        (path, index) =>
          [`blocks-${String(index + 1).padStart(4, '0')}.k4.yml`, path] as [string, string],
      ),
    ]);
  const values: Record<string, ObjectRecord> = {};
  for (const [synthetic, source] of Object.entries(extracted.sources)) {
    const path = paths.get(synthetic);
    if (!path) fail('VIEW_INCLUDE_UNKNOWN', 'An extracted module is not part of the source graph.');
    const value = parsed(source),
      original = parsed(selected.graph.files[path]!.source),
      originalIncludes = includeValues(original),
      targets = mapDsl4IncludeEntries(includeValues(value), (p) => {
        const result = paths.get(p);
        if (!result) fail('VIEW_INCLUDE_UNKNOWN', 'An include points outside the source graph.');
        return result;
      });
    const originalTargets = mapDsl4IncludeEntries(originalIncludes, (p) =>
      resolveDsl4IncludePath(path, p),
    );
    // Rebuild the include keys where the extracted value had them, so key order does not move.
    const keys = Object.keys(value);
    const anchor = keys.findIndex((k) => k === 'include' || k === 'invalidate');
    const before = Object.fromEntries(
      keys.slice(0, anchor < 0 ? keys.length : anchor).map((k) => [k, value[k]]),
    );
    const after = Object.fromEntries(
      (anchor < 0 ? [] : keys.slice(anchor))
        .filter((k) => k !== 'include' && k !== 'invalidate')
        .map((k) => [k, value[k]]),
    );
    for (const k of keys) delete value[k];
    Object.assign(value, before);
    if (same(targets, originalTargets)) {
      // Keep the author's spelling when the includes and their sections did not change.
      if (Object.hasOwn(original, 'include')) value.include = clone(original.include);
      if (Object.hasOwn(original, 'invalidate')) value.invalidate = clone(original.invalidate);
    } else {
      const originalPaths = dsl4IncludePaths(originalIncludes).map(({path: p}) => p);
      const rewritten = mapDsl4IncludeEntries(
        targets,
        (target) =>
          originalPaths.find((p) => resolveDsl4IncludePath(path, p) === target) ??
          relativePath(path, target),
      );
      let written;
      try {
        written = writeDsl4IncludeEntries(rewritten);
      } catch (error) {
        if (!(error instanceof Dsl4IncludeEntriesError)) throw error;
        fail('VIEW_INCLUDE_SECTION', error.message);
      }
      if (written.include)
        value.include =
          typeof original.include === 'string' &&
          written.include.length === 1 &&
          !written.invalidate
            ? written.include[0]
            : written.include;
      if (written.invalidate) value.invalidate = written.invalidate;
    }
    Object.assign(value, after);
    if (Object.hasOwn(original, 'kamishibai')) value.kamishibai = original.kamishibai;
    else delete value.kamishibai;
    values[path] = value;
  }
  for (const {reference: editedReference, details} of documents) {
    if (!details) continue;
    const path = sourceGraphDocumentPath(selected.graph, editedReference.documentId);
    details.locations = extracted.blockLocations
      .filter((location) => paths.get(location.sourcePath) === path)
      .map((location) => ({path: location.path, blockId: location.blockId}));
  }
  return values;
}
interface LocalizedLineKey {
  scene: string;
  line: string;
  signature: string;
}

function localizedLineKeys(value: ObjectRecord | undefined) {
  return collectDsl4LocalizedSayLines(value).lines.map(({sceneId, lineId, path}) => {
    const command = String(path.at(-2));
    const input = path
      .slice(0, -1)
      .reduce<unknown>(
        (node, key) =>
          Array.isArray(node) ? node[Number(key)] : record(node) ? node[key] : undefined,
        value,
      );
    const options = record(input) ? {...input} : {};
    delete options.lineId;
    return {scene: sceneId, line: lineId, signature: JSON.stringify(canonical([command, options]))};
  });
}

function localizedLineMoves(before: ObjectRecord | undefined, after: ObjectRecord | undefined) {
  const oldKeys = localizedLineKeys(before),
    newKeys = localizedLineKeys(after);
  const identity = ({scene, line}: LocalizedLineKey) => JSON.stringify([scene, line]);
  const oldIds = new Set(oldKeys.map(identity)),
    newIds = new Set(newKeys.map(identity));
  const removed = oldKeys.filter((key) => !newIds.has(identity(key)));
  const added = newKeys.filter((key) => !oldIds.has(identity(key)));
  const paired: {from: LocalizedLineKey; to: LocalizedLineKey}[] = [];
  const used = new Set<LocalizedLineKey>();
  // Same line IDs identify scene moves; same scenes identify edits of local IDs.
  // Pair only unique matches on both sides, leaving ambiguous edits to graph validation.
  for (const key of [
    (item: LocalizedLineKey) => JSON.stringify([item.signature, item.line]),
    (item: LocalizedLineKey) => JSON.stringify([item.signature, item.scene]),
    (item: LocalizedLineKey) => item.signature,
  ]) {
    const group = (lines: LocalizedLineKey[]) => {
      const groups = new Map<string, LocalizedLineKey[]>();
      for (const item of lines) {
        if (used.has(item)) continue;
        const id = key(item);
        const entries = groups.get(id) ?? [];
        entries.push(item);
        groups.set(id, entries);
      }
      return groups;
    };
    const destinations = group(added);
    for (const [id, [from, ...others]] of group(removed)) {
      const targets = destinations.get(id);
      const to = targets?.[0];
      if (!from || others.length || !to || targets.length !== 1) continue;
      used.add(from);
      used.add(to);
      paired.push({from, to});
    }
  }
  return paired;
}

function moveLocalizedTranslations(
  value: ObjectRecord,
  moves: readonly {from: LocalizedLineKey; to: LocalizedLineKey}[],
) {
  const updated = clone(value);
  const lines = updated.lines;
  if (!record(lines)) return updated;
  for (const {from, to} of moves) {
    const originalScene = lines[from.scene];
    if (!record(originalScene) || !Object.hasOwn(originalScene, from.line)) continue;
    if (['__proto__', 'prototype', 'constructor'].includes(to.scene))
      fail('VIEW_LINE_ID', 'Invalid scene ID.');
    const target = (lines[to.scene] ??= {});
    if (!record(target) || Object.hasOwn(target, to.line))
      fail('VIEW_LINE_ID_CONFLICT', `The language document already has ${to.scene}/${to.line}.`);
    Object.defineProperty(target, to.line, {
      value: originalScene[from.line],
      writable: true,
      configurable: true,
      enumerable: true,
    });
    delete originalScene[from.line];
    if (Object.keys(originalScene).length === 0) delete lines[from.scene];
  }
  return updated;
}

export interface KamishibaiGraphDocumentViewInput {
  project: ObjectRecord;
  source: string;
  reference: SourceDocumentReference;
  request: {kind: string; direction: 'from-source' | 'to-source'};
}
interface Options {
  frontend: Dsl4SourceFrontend;
  replaceSource: (
    project: ObjectRecord,
    documentId: string,
    source: string,
    relatedSources?: Readonly<Record<string, string>>,
  ) => Promise<{project: ObjectRecord; component: ObjectRecord}>;
  /** The editor's language, read when a preview is drawn. Previews are in English without it. */
  displayLanguage?: (() => string | undefined) | undefined;
}

function validateViewDescriptor(
  selected: Pick<ReturnType<typeof selectedOwner>, 'file' | 'form'>,
  reference: SourceDocumentReference,
  kind: 'yaml-blocks' | 'schema-blocks',
  descriptor: unknown,
) {
  if (
    !record(descriptor) ||
    descriptor.baseSourceRevision !== selected.file.integrity ||
    !record(descriptor.reference) ||
    key(descriptor.reference as unknown as SourceDocumentReference) !== key(reference)
  )
    fail('PROJECT_CONFLICT', 'This document source changed after its module view was created.');
  if (
    kind === 'schema-blocks' &&
    (descriptor.kind !== 'graph-schema-blocks' || descriptor.form !== selected.form)
  )
    fail('VIEW_DESCRIPTOR_INVALID', 'The script view descriptor does not match this graph.');
  return descriptor;
}

function reflectSchemaDocumentSource(
  source: string,
  descriptor: ObjectRecord,
  before: ObjectRecord | undefined,
  after: ObjectRecord | undefined,
  details: CommentReadDetails,
) {
  const patch = (text: string) => patchKamishibaiSourceValue(text, before, after);
  return descriptor.lineComments || details.comments?.length
    ? reconcileSchemaLineComments({
        source,
        descriptor: descriptor.lineComments as SchemaLineCommentDescriptor | undefined,
        observed: details.comments!,
        blocks: details.blocks!,
        rootIds: details.rootIds!,
        locations: details.locations!,
        semanticValue: after,
        patch,
      })
    : patch(source);
}

function readGraphDocumentView(input: ObjectRecord, reference: SourceDocumentReference) {
  const project = joinKamishibaiDocumentSettingsHats(input);
  const selected = selectedOwner(project, reference),
    state = readDocumentViewMetadata(selected.owner, reference),
    kind = state?.activeKind,
    known = roles(selected.form);
  if (!state || (kind !== 'yaml-blocks' && kind !== 'schema-blocks'))
    fail('VIEW_INACTIVE', 'This module does not have a known active block representation.');
  let source = selected.file.source;
  const descriptor = validateViewDescriptor(selected, reference, kind, state.descriptors[kind]);
  if (kind === 'yaml-blocks') {
    if (descriptor.rootOpcode !== known.story)
      fail('VIEW_DESCRIPTOR_INVALID', 'The YAML view uses a different root declaration.');
    const r = root(project, reference, known.story);
    if (!r) fail('VIEW_ROOT_MISSING', 'The module root is missing.');
    source = readYamlSourceBlockView({
      baseline: parseSourceSyntax(source, {format: 'yaml'}).baseline,
      blocks: r.target.blocks as ObjectRecord,
      descriptor:
        descriptor as unknown as import('@kubohiroya/turbowarp-yaml-json/yaml-blocks').YamlViewDescriptor,
      sourceRevision: selected.file.integrity,
    }).source;
  } else {
    const before = readGraphValues(project, reference),
      details: CommentReadDetails = {};
    const after = readGraphValues(project, reference, [{reference, details}]);
    source = reflectSchemaDocumentSource(
      source,
      descriptor,
      before[selected.path],
      after[selected.path],
      details,
    );
    return {source, values: after, previousValues: before};
  }
  return {source};
}
/** Read the visible module without updating its source, representation or project. */
export function readKamishibaiGraphDocumentViewSource(
  project: ObjectRecord,
  reference: SourceDocumentReference,
): string {
  return readGraphDocumentView(project, reference).source;
}

/** Read all live views together for an isolated preview. No view is committed or removed. */
export function readKamishibaiGraphPreviewSources(
  input: ObjectRecord,
  entryReference: SourceDocumentReference,
) {
  const project = joinKamishibaiDocumentSettingsHats(input);
  const {owner, form, graph} = selectedOwner(project, entryReference);
  const documents: (EditedGraphDocument & {
    path: string;
    descriptor: ObjectRecord;
    details: CommentReadDetails;
  })[] = [];
  const sources: Record<string, string> = {};
  for (const [path, file] of Object.entries(graph.files)) {
    const reference = {
      providerId: entryReference.providerId,
      documentId: sourceGraphDocumentId(graph, path),
    };
    const state = readDocumentViewMetadata(owner, reference);
    sources[path] = file.source;
    if (!state || state.activeKind === 'source') continue;
    if (state.activeKind === 'yaml-blocks') {
      sources[path] = readKamishibaiGraphDocumentViewSource(project, reference);
      continue;
    }
    if (state.activeKind !== 'schema-blocks')
      fail('VIEW_INACTIVE', 'This module does not have a known active block representation.');
    const descriptor = validateViewDescriptor(
      {file, form},
      reference,
      state.activeKind,
      state.descriptors[state.activeKind],
    );
    documents.push({path, reference, descriptor, details: {}});
  }
  if (!documents.length) return sources;

  const before = readGraphValues(project, entryReference);
  const after = readGraphValues(project, entryReference, documents);
  for (const {path, descriptor, details} of documents)
    sources[path] = reflectSchemaDocumentSource(
      sources[path]!,
      descriptor,
      before[path],
      after[path],
      details,
    );
  const moves = documents.flatMap(({path}) => localizedLineMoves(before[path], after[path]));
  if (moves.length) {
    for (const [path, source] of Object.entries(sources)) {
      const value = parsed(source);
      if (!record(value.lines)) continue;
      const moved = moveLocalizedTranslations(value, moves);
      if (!same(value, moved)) sources[path] = patchKamishibaiSourceValue(source, value, moved);
    }
  }
  return sources;
}

function installLocalizedRootAnchors(
  project: ObjectRecord,
  reference: SourceDocumentReference,
  selected: ReturnType<typeof selectedOwner>,
) {
  const known = roles(selected.form);
  const entry = parsed(selected.graph.files[selected.graph.entryPath]!.source);
  if (record(entry.localization)) {
    const stage = targets(project).find((target) => target.isStage === true);
    if (!stage) fail('VIEW_PROJECT_INVALID', 'A Stage is required.');
    const stageBlocks = stage.blocks as ObjectRecord;
    const prefix = uniquePrefix(project);
    let x = Math.max(
      32,
      ...Object.values(stageBlocks)
        .filter(record)
        .filter((block) => block.topLevel === true && typeof block.x === 'number')
        .map((block) => (block.x as number) + 580),
    );
    let index = 0;
    for (const path of [
      selected.graph.entryPath,
      ...Object.keys(selected.graph.files)
        .filter((path) => path !== selected.graph.entryPath)
        .sort(),
    ]) {
      const destination = {
        providerId: reference.providerId,
        documentId: sourceGraphDocumentId(selected.graph, path),
      };
      if (!root(project, destination, known.story)) {
        stageBlocks[`${prefix}document_${index++}`] = {
          opcode: known.story,
          parent: null,
          next: null,
          topLevel: true,
          shadow: false,
          inputs: {},
          fields: {DOCUMENT: [key(destination), null]},
          x,
          y: 32,
        };
        x += 580;
      }
    }
  }
}

export function canConvertKamishibaiModuleToSchema(kind: string) {
  return kind === 'source' || kind === 'yaml-blocks';
}

/** Prepare the complete batch before a single project patch reaches the VM. */
export function buildKamishibaiGraphProjectViewCandidate(
  input: KamishibaiGraphDocumentViewInput,
  options: Options,
) {
  return duringConversion(() => buildProjectViewCandidate(input, options));
}
async function buildProjectViewCandidate(
  {project, source, reference, request}: KamishibaiGraphDocumentViewInput,
  options: Options,
) {
  if (request.kind !== kamishibaiProjectSchemaRepresentation || request.direction !== 'from-source')
    fail('REPRESENTATION_UNSUPPORTED', 'Choose project script block conversion.');
  let candidate = joinKamishibaiDocumentSettingsHats(cloneKamishibaiDocumentProject(project));
  let selected = selectedOwner(candidate, reference);
  if (selected.file.source !== source) fail('PROJECT_CONFLICT', 'This module source changed.');
  const destinations = [
    selected.graph.entryPath,
    ...Object.keys(selected.graph.files)
      .filter((path) => path !== selected.graph.entryPath)
      .sort(),
  ].flatMap((path) => {
    const destination = {...reference, documentId: sourceGraphDocumentId(selected.graph, path)};
    const kind = readDocumentViewMetadata(selected.owner, destination)?.activeKind ?? 'source';
    return canConvertKamishibaiModuleToSchema(kind) ? [{destination, kind}] : [];
  });
  if (destinations.length < 2)
    fail(
      'REPRESENTATION_UNSUPPORTED',
      'Choose at least two YAML documents for project conversion.',
    );
  for (const {destination, kind} of destinations) {
    if (kind !== 'yaml-blocks') continue;
    const current = selectedOwner(candidate, destination);
    candidate = (
      await buildKamishibaiGraphDocumentViewCandidate(
        {
          project: candidate,
          source: current.file.source,
          reference: destination,
          request: {kind, direction: 'to-source'},
        },
        options,
      )
    ).project;
  }

  installDsl4EmbeddedYamlRoot(candidate, {channel: selected.form});
  selected = selectedOwner(candidate, reference);
  candidate = (await options.replaceSource(candidate, reference.documentId, selected.file.source))
    .project;
  selected = selectedOwner(candidate, reference);
  installLocalizedRootAnchors(candidate, reference, selected);
  const known = roles(selected.form);
  for (const {destination} of destinations) {
    const current = selectedOwner(candidate, destination);
    const existing = root(candidate, destination, known.story);
    if (existing?.block.next)
      fail('VIEW_OCCUPIED', `The document root already has connected blocks: ${current.path}.`);
    let descriptor: ReturnType<typeof installSchemaModule>;
    try {
      descriptor = installSchemaModule(candidate, destination, current, existing);
    } catch (cause) {
      const code =
        record(cause) && typeof cause.code === 'string' ? cause.code : 'VIEW_CONVERSION_FAILED';
      throw Object.assign(
        new Error(`${current.path}: ${cause instanceof Error ? cause.message : String(cause)}`, {
          cause,
        }),
        {code},
      );
    }
    writeDocumentViewMetadata(current.owner, destination, {
      activeKind: 'schema-blocks',
      descriptors: {'schema-blocks': descriptor},
    });
  }
  return {
    project: candidate,
    source: selectedOwner(candidate, reference).file.source,
    summary: `Convert ${destinations.length} YAML documents to script blocks in one transaction.`,
  };
}

/** Module raw files stay canonical; every candidate owns a caller-created project copy. */
export function buildKamishibaiGraphDocumentViewCandidate(
  input: KamishibaiGraphDocumentViewInput,
  options: Options,
): Promise<{project: ObjectRecord; source: string; summary: string}> {
  return duringConversion(() => buildDocumentViewCandidate(input, options));
}
async function buildDocumentViewCandidate(
  input: KamishibaiGraphDocumentViewInput,
  options: Options,
): Promise<{project: ObjectRecord; source: string; summary: string}> {
  let {project, source} = input;
  project = joinKamishibaiDocumentSettingsHats(cloneKamishibaiDocumentProject(project));
  const {reference, request} = input;
  let selected = selectedOwner(project, reference);
  if (selected.file.source !== source) fail('PROJECT_CONFLICT', 'This module source changed.');
  const state = readDocumentViewMetadata(selected.owner, reference),
    active = state?.activeKind ?? 'source',
    known = roles(selected.form);
  if (!['yaml-blocks', 'schema-blocks'].includes(request.kind))
    fail('REPRESENTATION_UNSUPPORTED', 'Choose YAML blocks or script blocks.');
  if (request.direction === 'from-source') {
    if (active !== 'source') {
      if (!['yaml-blocks', 'schema-blocks'].includes(active))
        fail('DOCUMENT_VIEW_ACTIVE', 'The active view is unsupported.');
      const reflected = await buildKamishibaiGraphDocumentViewCandidate(
        {...input, request: {kind: active, direction: 'to-source'}},
        options,
      );
      if (active === request.kind && reflected.source === source)
        return {
          project,
          source,
          summary: 'Validate the unchanged visible module and retain its saved block format.',
        };
      return buildKamishibaiGraphDocumentViewCandidate({...input, ...reflected, request}, options);
    }
    installDsl4EmbeddedYamlRoot(project, {channel: selected.form});
    const checked = await options.replaceSource(project, reference.documentId, source);
    project = checked.project;
    selected = selectedOwner(project, reference);
    if (request.kind === 'schema-blocks') installLocalizedRootAnchors(project, reference, selected);
    const existing = root(project, reference, known.story);
    if (existing?.block.next)
      fail('VIEW_OCCUPIED', 'The document root already has connected blocks.');
    let descriptor: unknown;
    if (request.kind === 'yaml-blocks') {
      const stages = targets(project).filter((t) => t.isStage === true);
      if (!existing && stages.length !== 1)
        fail('VIEW_PROJECT_INVALID', 'A unique Stage is required.');
      const target = existing?.target ?? stages[0]!,
        blocks = target.blocks as ObjectRecord,
        prefix = uniquePrefix(project),
        rootId = existing?.id ?? `${prefix}root`,
        built = createYamlSourceBlockView({
          source,
          format: 'yaml',
          sourceRevision: selected.file.integrity,
          reference,
          rootId,
          rootOpcode: known.story,
          opcodes: createYamlBlockOpcodes(known.story.slice(0, -'embeddedYaml'.length)),
          idPrefix: prefix,
          x: typeof existing?.block.x === 'number' ? existing.block.x : 32,
          y: typeof existing?.block.y === 'number' ? existing.block.y : 32,
        });
      if (existing)
        built.blocks[rootId] = {
          ...existing.block,
          next: built.blocks[rootId]!.next,
        } as (typeof built.blocks)[string];
      Object.assign(blocks, built.blocks);
      descriptor = {
        ...built.descriptor,
        sourceGraphIntegrity: selected.graph.integrity,
      };
    } else {
      descriptor = installSchemaModule(project, reference, selected, existing);
    }
    writeDocumentViewMetadata(selected.owner, reference, {
      activeKind: request.kind,
      descriptors: {[request.kind]: descriptor},
    });
    return {
      project,
      source,
      summary: `Create ${request.kind} for ${selected.path}; preserve all original module files and assets.`,
    };
  }
  if (request.direction !== 'to-source' || active !== request.kind || !state)
    fail('VIEW_INACTIVE', 'This module does not have that active representation.');
  const read = readGraphDocumentView(project, reference);
  source = read.source;
  const moves = localizedLineMoves(
    read.previousValues?.[selected.path],
    read.values?.[selected.path],
  );
  const relatedSources: Record<string, string> = {};
  const restoreViews: {reference: SourceDocumentReference; kind: string}[] = [];
  if (moves.length) {
    for (const [path, file] of Object.entries(selected.graph.files)) {
      const related = {
        providerId: reference.providerId,
        documentId: sourceGraphDocumentId(selected.graph, path),
      };
      const {lines} = parsed(file.source);
      if (
        !record(lines) ||
        !moves.some(({from}) => {
          const scene = lines[from.scene];
          return record(scene) && Object.hasOwn(scene, from.line);
        })
      )
        continue;
      const view = readDocumentViewMetadata(selected.owner, related);
      const previous =
        view && view.activeKind !== 'source'
          ? readGraphDocumentView(project, related).source
          : file.source;
      const before = parsed(previous);
      const after = moveLocalizedTranslations(before, moves);
      if (same(before, after)) continue;
      relatedSources[path] = patchKamishibaiSourceValue(previous, before, after);
      if (view && view.activeKind !== 'source') {
        removeBody(project, related, selected.form, view.activeKind === 'schema-blocks');
        writeDocumentViewMetadata(selected.owner, related, {activeKind: 'source', descriptors: {}});
        restoreViews.push({reference: related, kind: view.activeKind});
      }
    }
  }
  if (read.values) {
    const checked = await options.replaceSource(
      cloneKamishibaiDocumentProject(project),
      reference.documentId,
      source,
      relatedSources,
    );
    const values = readGraphValues(checked.project, reference);
    for (const [path, previous] of Object.entries(read.values))
      if (
        !same(
          Object.hasOwn(relatedSources, path) ? parsed(relatedSources[path]!) : previous,
          values[path],
        )
      )
        fail('VIEW_NOT_EQUIVALENT', 'The edited module does not preserve the full graph meaning.');
    if (Object.keys(read.values).length !== Object.keys(values).length)
      fail('VIEW_NOT_EQUIVALENT', 'The edited module does not preserve the full graph meaning.');
  }
  removeBody(project, reference, selected.form, request.kind === 'schema-blocks');
  const updated = await options.replaceSource(
    project,
    reference.documentId,
    source,
    relatedSources,
  );
  project = updated.project;
  selected = selectedOwner(project, reference);
  source = selected.file.source;
  writeDocumentViewMetadata(selected.owner, reference, {
    activeKind: 'source',
    descriptors: {},
  });
  for (const view of restoreViews) {
    const restored = await buildKamishibaiGraphDocumentViewCandidate(
      {
        project,
        source:
          selected.graph.files[sourceGraphDocumentPath(selected.graph, view.reference.documentId)]!
            .source,
        reference: view.reference,
        request: {kind: view.kind, direction: 'from-source'},
      },
      options,
    );
    project = restored.project;
  }
  return {
    project,
    source,
    summary: `Reflect ${selected.path} into its canonical raw file; preserve other documents and assets.`,
  };
}
/** Preview only the selected document subtree, without copying archive assets or loading extensions. */
export function buildKamishibaiGraphDocumentPreviewArtifact(
  input: Omit<KamishibaiGraphDocumentViewInput, 'request'> & {kind: string},
  options: Options,
) {
  return duringConversion(() => buildDocumentPreviewArtifact(input, options));
}
async function buildDocumentPreviewArtifact(
  input: Omit<KamishibaiGraphDocumentViewInput, 'request'> & {kind: string},
  options: Options,
) {
  const {reference, kind} = input;
  const project = joinKamishibaiDocumentSettingsHats(input.project);
  let source = input.source;
  const selected = selectedOwner(project, reference),
    active = readDocumentViewMetadata(selected.owner, reference)?.activeKind ?? 'source';
  if (!['source', 'yaml-blocks', 'schema-blocks'].includes(kind))
    fail('REPRESENTATION_UNSUPPORTED', 'Choose an available representation.');
  if (selected.file.source !== source) fail('PROJECT_CONFLICT', 'This module source changed.');
  let graphProject = project;
  let candidate:
    | ({request: KamishibaiGraphDocumentViewInput['request']} & Awaited<
        ReturnType<typeof buildKamishibaiGraphDocumentViewCandidate>
      >)
    | undefined;
  if (kind !== active) {
    const request: KamishibaiGraphDocumentViewInput['request'] =
      kind === 'source' ? {kind: active, direction: 'to-source'} : {kind, direction: 'from-source'};
    const converted = await buildKamishibaiGraphDocumentViewCandidate(
      {project, source, reference, request},
      options,
    );
    candidate = {...converted, request};
    graphProject = converted.project;
    source = converted.source;
  } else if (active !== 'source') {
    const request: KamishibaiGraphDocumentViewInput['request'] = {kind, direction: 'from-source'};
    const converted = await buildKamishibaiGraphDocumentViewCandidate(
      {project, source, reference, request},
      options,
    );
    candidate = {...converted, request};
    graphProject = converted.project;
    source = converted.source;
  }
  if (kind === 'source')
    return {
      preview: normalizeSourceDocumentPreview({kind, source}, kind),
      ...(candidate ? {candidate} : {}),
    };
  const current = selectedOwner(graphProject, reference),
    known = roles(current.form),
    blocks: ObjectRecord = {},
    rootIds: string[] = [];
  for (const opcode of [known.story, known.config]) {
    const r = root(graphProject, reference, opcode);
    if (r) {
      Object.assign(blocks, subtree(r));
      rootIds.push(r.id);
    }
  }
  if (!rootIds.length) fail('VIEW_ROOT_MISSING', 'The module preview has no root.');
  const localizedStoryEnabled = record(
    parsed(current.graph.files[current.graph.entryPath]!.source).localization,
  );
  // The preview shows the texts that the installed blocks will have in the editor's language.
  const localize = <T>(info: T) =>
    localizeDsl4ExtensionInfo(info, dsl4RuntimeTranslations, options.displayLanguage?.());
  const info = localize(
      createDsl4BlockAuthoringInfo({
        narrativeControlEnabled: true,
        referenceViews: true,
        localizedStoryEnabled,
      }),
    ),
    prefix = known.story.slice(0, -'embeddedYaml'.length),
    runtimeDefinitions = localize({
      blocks: [
        createDsl4EmbeddedYamlHatDefinition({HAT: 'hat'}),
        createDsl4EmbeddedYamlConfigHatDefinition({HAT: 'hat'}),
        createDsl4EmbeddedYamlIncludeDefinition({
          BlockType: {COMMAND: 'command'},
        }),
        ...createYamlBlockDefinitions(),
      ],
    }).blocks;
  const used = new Set(
    Object.values(blocks)
      .filter(record)
      .map((b) => b.opcode),
  );
  const blockDefinitions = [
    // Declarations are runtime blocks now; a view saved earlier may still use the retired spelling.
    ...info.blocks.flatMap((d) =>
      [`${prefix}${d.opcode}`, `${info.id}_${d.opcode}`].map((opcode) => ({
        ...d,
        opcode,
        colour: info.color1,
      })),
    ),
    ...runtimeDefinitions.map((d) => ({
      ...d,
      opcode: `${prefix}${d.opcode}`,
      colour: '#6b49a8',
    })),
  ].filter((d) => used.has(d.opcode));
  const sourceText = record(current.owner.source) ? current.owner.source.text : undefined;
  const choices = localizedStoryEnabled ? createDsl4LocalizedBlockMenus(sourceText) : undefined;
  const documentMenu = {
    items: Object.keys(current.graph.files)
      .sort()
      .map((path) => ({
        text: path,
        value: key({
          providerId: reference.providerId,
          documentId: sourceGraphDocumentId(current.graph, path),
        }),
      })),
  };
  const menus = {
    ...info.menus,
    ...(choices
      ? {
          localizedScenes: {items: choices.localizedScenes},
          localizedLines: {items: choices.localizedLines},
          localizedLabels: {items: choices.localizedLabels},
          localizedVoiceAssets: {
            items: [{text: 'None', value: dsl4LocalizedNoVoice}, ...choices.localizedVoiceAssets],
          },
        }
      : {}),
    ...localize({menus: createYamlBlockMenus()}).menus,
    embeddedYamlDocuments: documentMenu,
    embeddedYamlSettingsDocuments: documentMenu,
    embeddedYamlIncludeDocuments: {
      items: Object.keys(current.graph.files)
        .filter((path) => path !== current.graph.entryPath)
        .sort()
        .map((path) => ({
          text: path,
          value: key({
            providerId: reference.providerId,
            documentId: sourceGraphDocumentId(current.graph, path),
          }),
        })),
    },
  };
  return {
    preview: normalizeSourceDocumentPreview(
      {kind, source, blocks, rootIds, blockDefinitions, menus},
      kind,
    ),
    ...(candidate ? {candidate} : {}),
  };
}

/** Public preview compatibility: conversion artifacts remain private to the owner transaction. */
export async function buildKamishibaiGraphDocumentPreview(
  input: Parameters<typeof buildKamishibaiGraphDocumentPreviewArtifact>[0],
  options: Parameters<typeof buildKamishibaiGraphDocumentPreviewArtifact>[1],
) {
  return (await buildKamishibaiGraphDocumentPreviewArtifact(input, options)).preview;
}
