import {
  Dsl4BlockSourceError,
  canonicalDsl4AuthoringOpcode,
  dsl4ConfigBlockSourceHatOpcode,
  isDsl4ConfigBlockSourceHat,
  isDsl4LabeledBlockSourceHat,
} from './block-source-shared.js';
import {
  decodeSourceDocumentReference,
  encodeSourceDocumentReference,
} from '@kubohiroya/turbowarp-document-data/composition';
import {readDocumentViewMetadata} from '@kubohiroya/turbowarp-document-data/view-metadata';
import {kamishibaiDocumentOwner} from './embedded-yaml-document-owner.js';
import {cloneKamishibaiDocumentProject} from './embedded-yaml-project-clone.js';
import {
  dsl4BundledEmbeddedYamlConfigHatOpcode,
  dsl4BundledEmbeddedYamlHatOpcode,
  dsl4EmbeddedYamlConfigHatOpcode,
  dsl4EmbeddedYamlHatOpcode,
  kamishibaiEmbeddedYamlDocumentId,
  kamishibaiEmbeddedYamlProviderId,
  kamishibaiEmbeddedYamlReference,
} from './embedded-yaml-identity.js';
import {
  readEmbeddedYamlSourceGraphRecord,
  sourceGraphDocumentId,
} from './embedded-yaml-source-graph.js';

/**
 * The palette has one settings hat, `embeddedYamlConfig`, and block script projects also hold its
 * predecessor, `kamishibaiConfig`. An author cannot tell which kind of work a hat was made for, so
 * readers accept either one in both kinds of work:
 *
 * - In a block script work the settings belong to the story, whatever document the hat names.
 * - In an embedded YAML work they belong to the document the hat names, or to the entry document
 *   when it names none.
 *
 * Saved opcodes never change by reading; only a caller's copy is rewritten here.
 */
type ObjectRecord = Record<string, unknown>;
const record = (value: unknown): value is ObjectRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const storyOpcodes = new Set([dsl4EmbeddedYamlHatOpcode, dsl4BundledEmbeddedYamlHatOpcode]);
const settingsOpcodes = new Set([
  dsl4EmbeddedYamlConfigHatOpcode,
  dsl4BundledEmbeddedYamlConfigHatOpcode,
]);

interface Hat {
  id: string;
  block: ObjectRecord;
  target: ObjectRecord;
}

function hats(project: unknown, matches: (opcode: string) => boolean): Hat[] {
  if (!record(project) || !Array.isArray(project.targets)) return [];
  return project.targets.flatMap((target) =>
    record(target) && record(target.blocks)
      ? Object.entries(target.blocks).flatMap(([id, block]) =>
          record(block) && typeof block.opcode === 'string' && matches(block.opcode)
            ? [{id, block, target}]
            : [],
        )
      : [],
  );
}

/** Whether an opcode is the settings hat of the palette. */
export function isKamishibaiDocumentSettingsHat(opcode: unknown): boolean {
  return typeof opcode === 'string' && settingsOpcodes.has(opcode);
}

/** The document a hat names, or null when its field is blank or unreadable. */
function namedDocument(block: ObjectRecord): string | null {
  const field = record(block.fields) ? block.fields.DOCUMENT : undefined;
  if (!Array.isArray(field) || typeof field[0] !== 'string') return null;
  try {
    const reference = decodeSourceDocumentReference(field[0]);
    return reference.providerId === kamishibaiEmbeddedYamlProviderId ? reference.documentId : null;
  } catch {
    return null;
  }
}

/** Whether a palette hat names no document of its own: it is blank or keeps the menu's default. */
export function isKamishibaiSettingsHatUnnamed(block: Record<string, unknown>): boolean {
  const name = namedDocument(block);
  return name === null || name === kamishibaiEmbeddedYamlDocumentId;
}

/**
 * Which story the project plays: its block script, its embedded documents, or none. A block script
 * hat just placed beside embedded documents holds nothing yet, so it does not stop their story.
 */
export function kamishibaiStoryKind(project: unknown): 'blocks' | 'documents' | null {
  const documents = hats(project, (opcode) => storyOpcodes.has(opcode)).length > 0;
  const scripts = hats(
    project,
    (opcode) => isDsl4LabeledBlockSourceHat(opcode) || opcode.endsWith('whenDsl4Source'),
  );
  if (scripts.some(({block}) => !documents || block.next !== null)) return 'blocks';
  return documents ? 'documents' : null;
}

/**
 * Whether the project's story is read from script blocks. Settings without any story count too, so
 * the reader reports the missing story instead of leaving the settings unused.
 */
export function isDsl4BlockStoryProject(project: unknown): boolean {
  const kind = kamishibaiStoryKind(project);
  if (kind) return kind === 'blocks';
  return hats(
    project,
    (opcode) => isDsl4ConfigBlockSourceHat(opcode) || settingsOpcodes.has(opcode),
  ).some(({block}) => isDsl4ConfigBlockSourceHat(block.opcode) || typeof block.next === 'string');
}

/**
 * The palette's settings hats that belong to a block script story. A hat whose document shows its
 * own blocks beside the script belongs to that document and is left to it.
 */
export function kamishibaiBlockStorySettingsHats(project: unknown): Hat[] {
  const shown = new Set(
    hats(project, (opcode) => storyOpcodes.has(opcode))
      .filter(({block}) => typeof block.next === 'string')
      .map(({block}) => namedDocument(block)),
  );
  return hats(project, (opcode) => settingsOpcodes.has(opcode)).filter(
    ({block}) => typeof block.next === 'string' && !shown.has(namedDocument(block)),
  );
}

/** Connect a chain below the last block of another one. A broken chain is left to its reader. */
export function appendKamishibaiSettingsRows(
  blocks: Record<string, unknown>,
  hatId: string,
  first: unknown,
): void {
  if (typeof first !== 'string') return;
  let tail = hatId;
  const seen = new Set([hatId]);
  for (;;) {
    const block = blocks[tail];
    if (!record(block)) return;
    if (typeof block.next !== 'string') break;
    if (seen.has(block.next)) return;
    seen.add(block.next);
    tail = block.next;
  }
  blocks[tail] = {...(blocks[tail] as ObjectRecord), next: first};
  if (record(blocks[first])) blocks[first] = {...blocks[first], parent: tail};
}

/** Move a chain and its notes to another target, giving new IDs only to blocks that would clash. */
function moveRows(from: ObjectRecord, to: ObjectRecord, first: unknown): string | null {
  if (typeof first !== 'string') return null;
  if (from === to) return first;
  const source = from.blocks as ObjectRecord;
  const destination = to.blocks as ObjectRecord;
  const ids = new Map<string, string>();
  const pending = [first];
  while (pending.length) {
    const id = pending.pop()!;
    const block = source[id];
    if (ids.has(id) || !record(block)) continue;
    let moved = id;
    while (Object.hasOwn(destination, moved)) moved = `settings_${moved}`;
    ids.set(id, moved);
    if (typeof block.next === 'string') pending.push(block.next);
    for (const input of Object.values(record(block.inputs) ? block.inputs : {}))
      if (Array.isArray(input))
        for (const part of input.slice(1)) if (typeof part === 'string') pending.push(part);
  }
  const mapped = (value: unknown) =>
    typeof value === 'string' ? (ids.get(value) ?? value) : (value ?? null);
  for (const [id, moved] of ids) {
    const block = structuredClone(source[id]) as ObjectRecord;
    block.next = mapped(block.next);
    block.parent = mapped(block.parent);
    for (const input of Object.values(record(block.inputs) ? block.inputs : {}))
      if (Array.isArray(input))
        for (const offset of [1, 2])
          if (typeof input[offset] === 'string') input[offset] = mapped(input[offset]);
    destination[moved] = block;
    delete source[id];
  }
  if (record(from.comments))
    for (const [id, comment] of Object.entries(from.comments)) {
      if (!record(comment) || typeof comment.blockId !== 'string' || !ids.has(comment.blockId))
        continue;
      const comments = (to.comments = record(to.comments) ? to.comments : {}) as ObjectRecord;
      let moved = id;
      while (Object.hasOwn(comments, moved)) moved = `settings_${moved}`;
      comments[moved] = {...comment, blockId: ids.get(comment.blockId)};
      const owner = destination[ids.get(comment.blockId)!] as ObjectRecord;
      if (owner.comment === id) owner.comment = moved;
      delete from.comments[id];
    }
  return ids.get(first) ?? null;
}

function removeHat({id, target}: Hat): void {
  delete (target.blocks as ObjectRecord)[id];
  // An author's note on the hat stays in the workspace.
  if (record(target.comments))
    for (const comment of Object.values(target.comments))
      if (record(comment) && comment.blockId === id) comment.blockId = null;
}

function labelOf({block, target}: Hat): string {
  const input = record(block.inputs) ? block.inputs.LABEL : undefined;
  if (!Array.isArray(input)) return '';
  const literal = input[1];
  if (Array.isArray(literal)) return String(literal[1] ?? '');
  const shadow = (target.blocks as ObjectRecord)[String(literal)];
  const text = record(shadow) && record(shadow.fields) ? shadow.fields.TEXT : undefined;
  return Array.isArray(text) ? String(text[0] ?? '') : '';
}

interface DocumentNames {
  entry: string;
  /** Document IDs by the names an author may type, the IDs themselves included. */
  ids: Map<string, string>;
}

function documentNames(owner: ObjectRecord): DocumentNames {
  if (owner.sourceDocuments === undefined) {
    const source = record(owner.source) ? owner.source : {};
    return {
      entry: kamishibaiEmbeddedYamlDocumentId,
      ids: new Map(
        [kamishibaiEmbeddedYamlDocumentId, String(source.displayName ?? 'story.k4.yml')].map(
          (name) => [name, kamishibaiEmbeddedYamlDocumentId],
        ),
      ),
    };
  }
  const graph = readEmbeddedYamlSourceGraphRecord(owner.sourceDocuments);
  const ids = new Map<string, string>();
  for (const path of Object.keys(graph.files)) {
    const id = sourceGraphDocumentId(graph, path);
    ids.set(path, id);
    ids.set(id, id);
  }
  return {entry: sourceGraphDocumentId(graph, graph.entryPath), ids};
}

function failAt(code: string, message: string, hat: Hat): never {
  throw new Dsl4BlockSourceError(code, message, {
    targetName: String(hat.target.name ?? ''),
    blockId: hat.id,
  });
}

/** Hears about blocks that playback leaves out. Without a listener they are errors. */
export type KamishibaiUnusedBlocksListener = (problem: unknown) => void;

function documentOf(hat: Hat, names: DocumentNames): string | null {
  if (isDsl4ConfigBlockSourceHat(hat.block.opcode)) {
    const label = labelOf(hat);
    return label ? (names.ids.get(label) ?? null) : names.entry;
  }
  const name = namedDocument(hat.block);
  if (name !== null && names.ids.has(name)) return names.ids.get(name)!;
  return isKamishibaiSettingsHatUnnamed(hat.block) ? names.entry : null;
}

/**
 * Give every document of an embedded YAML work one settings hat of its own: name the document of
 * an unnamed hat, respell a block script hat, and join further hats to the first one, also from
 * another sprite. Returns the project itself when nothing has to change, else a copy.
 */
export function joinKamishibaiDocumentSettingsHats<T extends Record<string, unknown>>(
  project: T,
): T {
  const selected = kamishibaiDocumentOwner(project);
  if (!selected || kamishibaiStoryKind(project) === 'blocks') return project;
  const matches = (opcode: string) =>
    settingsOpcodes.has(opcode) || isDsl4ConfigBlockSourceHat(opcode);
  if (!hats(project, matches).length) return project;
  const names = documentNames(selected.owner);
  const opcode =
    selected.form === 'bundled'
      ? dsl4BundledEmbeddedYamlConfigHatOpcode
      : dsl4EmbeddedYamlConfigHatOpcode;
  const candidate = cloneKamishibaiDocumentProject(project);
  const stories = new Map<string | null, Hat>(
    hats(candidate, (value) => storyOpcodes.has(value)).map((hat) => [
      namedDocument(hat.block),
      hat,
    ]),
  );
  let changed = false;
  const groups = new Map<string, Hat[]>();
  for (const hat of hats(candidate, matches)) {
    const id = documentOf(hat, names);
    if (id === null) {
      if (typeof hat.block.next === 'string')
        failAt(
          'K4-SETTINGS-HAT-DOCUMENT-001',
          'The settings hat names a document that this project does not have.',
          hat,
        );
      if (isDsl4ConfigBlockSourceHat(hat.block.opcode)) {
        removeHat(hat);
        changed = true;
      }
      continue;
    }
    groups.set(id, [...(groups.get(id) ?? []), hat]);
  }
  for (const [id, group] of groups) {
    const story = stories.get(id);
    const home = story?.target ?? group[0]!.target;
    const spelled = (hat: Hat) =>
      hat.target === home && hat.block.opcode === opcode && namedDocument(hat.block) === id;
    const own =
      group.find((hat) => spelled(hat) && typeof hat.block.next === 'string') ??
      group.find(spelled) ??
      group.find((hat) => hat.target === home);
    if (group.length === 1 && own && spelled(own)) continue;
    changed = true;
    const reference = encodeSourceDocumentReference({
      ...kamishibaiEmbeddedYamlReference,
      documentId: id,
    });
    const blocks = home.blocks as ObjectRecord;
    let ownId = own?.id;
    if (ownId === undefined) {
      ownId = group[0]!.id;
      while (Object.hasOwn(blocks, ownId)) ownId = `settings_${ownId}`;
      const at = story?.block ?? group[0]!.block;
      blocks[ownId] = {
        next: null,
        parent: null,
        shadow: false,
        topLevel: true,
        x: Number(at.x ?? 0) + 780,
        y: Number(at.y ?? 0),
      };
    }
    blocks[ownId] = {
      ...(blocks[ownId] as ObjectRecord),
      opcode,
      inputs: {},
      fields: {DOCUMENT: [reference, null]},
    };
    for (const hat of group) {
      if (hat === own) continue;
      appendKamishibaiSettingsRows(blocks, ownId, moveRows(hat.target, home, hat.block.next));
      removeHat(hat);
    }
  }
  return changed ? candidate : project;
}

/**
 * Respell the palette's settings hats of a block script work as its own `kamishibaiConfig`, joined
 * to the unnamed one beside the story. Migration uses it, since the stored result needs one hat.
 */
export function joinKamishibaiBlockStorySettingsHats<T extends Record<string, unknown>>(
  project: T,
): T {
  if (kamishibaiStoryKind(project) !== 'blocks') return project;
  if (!kamishibaiBlockStorySettingsHats(project).length) return project;
  const candidate = cloneKamishibaiDocumentProject(project);
  const story = hats(candidate, isDsl4LabeledBlockSourceHat).find(
    (hat) => hat.target.isStage === true && labelOf(hat) === '',
  );
  if (!story) return project;
  const own = hats(candidate, isDsl4ConfigBlockSourceHat).find(
    (hat) => hat.target === story.target && labelOf(hat) === '',
  );
  const blocks = story.target.blocks as ObjectRecord;
  let ownId = own?.id;
  for (const hat of kamishibaiBlockStorySettingsHats(candidate)) {
    if (ownId === undefined && hat.target === story.target) {
      ownId = hat.id;
      Object.assign(hat.block, blockStorySettingsHat(String(story.block.opcode)));
      continue;
    }
    const rows = moveRows(hat.target, story.target, hat.block.next);
    if (ownId === undefined) {
      ownId = hat.id;
      while (Object.hasOwn(blocks, ownId)) ownId = `settings_${ownId}`;
      blocks[ownId] = {
        ...hat.block,
        next: null,
        ...blockStorySettingsHat(String(story.block.opcode)),
      };
    }
    appendKamishibaiSettingsRows(blocks, ownId, rows);
    removeHat(hat);
  }
  return candidate;
}

/** The spelling of an unnamed `kamishibaiConfig` beside the given story hat. */
function blockStorySettingsHat(storyOpcode: string) {
  return {
    opcode:
      canonicalDsl4AuthoringOpcode(storyOpcode) === storyOpcode
        ? dsl4ConfigBlockSourceHatOpcode
        : `${storyOpcode}Config`,
    inputs: {LABEL: [1, [10, '']]},
    fields: {},
  };
}

/**
 * The project without the palette's settings hats of its block script, or null when it has none.
 * Releases up to 4.0.122 ignored those hats, so this is what a work saved by them has played.
 */
export function withoutKamishibaiBlockStorySettingsHats<T extends Record<string, unknown>>(
  project: T,
): T | null {
  if (!kamishibaiBlockStorySettingsHats(project).length) return null;
  const candidate = cloneKamishibaiDocumentProject(project);
  for (const hat of kamishibaiBlockStorySettingsHats(candidate)) removeHat(hat);
  return candidate;
}

/** The problem of a block script beside embedded documents that show their own blocks, if any. */
export function kamishibaiMixedStoryProblem(project: unknown): Dsl4BlockSourceError | null {
  if (kamishibaiStoryKind(project) !== 'blocks') return null;
  const shown = hats(project, (opcode) => storyOpcodes.has(opcode)).some(
    ({block}) => typeof block.next === 'string',
  );
  const script = hats(project, isDsl4LabeledBlockSourceHat)[0];
  if (!shown || !script) return null;
  return new Dsl4BlockSourceError(
    'K4-STORY-HAT-MIXED-001',
    'The project has a block script beside embedded documents that show their own blocks.',
    {targetName: String(script.target.name ?? ''), blockId: script.id},
  );
}

/** Opcode names of the include block that only the other kind of story reads. */
const otherInclude = {blocks: /(?:_|^)embeddedYamlInclude$/u, documents: /(?:_|^)includeBlocks$/u};

/** Refuse an include block of the other kind of story, which playback cannot read. */
export function assertKamishibaiIncludesUsed(project: Record<string, unknown>): void {
  const kind = kamishibaiStoryKind(project);
  if (!kind) return;
  const isStory = (opcode: string) =>
    kind === 'blocks' ? isDsl4LabeledBlockSourceHat(opcode) : storyOpcodes.has(opcode);
  for (const {id, target} of hats(project, isStory)) {
    const blocks = target.blocks as ObjectRecord;
    const pending = [(blocks[id] as ObjectRecord).next];
    const seen = new Set<unknown>();
    while (pending.length) {
      const next = pending.pop();
      const block = typeof next === 'string' && !seen.has(next) ? blocks[next] : undefined;
      if (!record(block)) continue;
      seen.add(next);
      if (otherInclude[kind].test(String(block.opcode)))
        failAt('K4-STORY-INCLUDE-KIND-001', 'This include block is not read by this story.', {
          id: String(next),
          block,
          target,
        });
      pending.push(block.next);
      const inputs = record(block.inputs) ? block.inputs : {};
      if (Array.isArray(inputs.SUBSTACK)) pending.push(inputs.SUBSTACK[1]);
    }
  }
}

/**
 * Refuse settings that playback would not use: those of a document that still shows its file, and
 * those of a project without any story.
 */
export function assertKamishibaiSettingsHatsUsed(project: Record<string, unknown>): void {
  if (kamishibaiStoryKind(project) !== 'documents') return;
  const joined = joinKamishibaiDocumentSettingsHats(project);
  const selected = kamishibaiDocumentOwner(joined);
  if (!selected) return;
  for (const hat of hats(joined, (opcode) => settingsOpcodes.has(opcode))) {
    if (typeof hat.block.next !== 'string') continue;
    const documentId = namedDocument(hat.block);
    const view =
      documentId === null
        ? null
        : readDocumentViewMetadata(selected.owner, {
            ...kamishibaiEmbeddedYamlReference,
            documentId,
          });
    // An unknown representation is reported by the check of the views themselves.
    if (!view || view.activeKind === 'source' || view.activeKind === 'yaml-blocks')
      failAt(
        'K4-SETTINGS-HAT-VIEW-001',
        'The document of this settings hat is not shown as script blocks, so its story does not hold these settings.',
        hat,
      );
  }
}
