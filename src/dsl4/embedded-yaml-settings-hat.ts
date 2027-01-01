import {
  canonicalDsl4AuthoringOpcode,
  dsl4AuthoringBlockName,
  dsl4ConfigBlockSourceHatOpcode,
  isDsl4ConfigBlockSourceHat,
  isDsl4LabeledBlockSourceHat,
} from './block-source-shared.js';
import {dsl4ConfigDefinitionKeys, dsl4DefinitionKey} from './structured-block-source-codec.js';

type ObjectRecord = Record<string, unknown>;
const record = (value: unknown): value is ObjectRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The horizontal distance the block script generator leaves between the two hats. */
const generatedOffset = 900;
/** Upper bounds of the drawn sizes. Settings hold static text only, so a row never grows. */
const rowHeight = 60;
const hatHeight = 100;
const gap = 60;
/** With more rows than this, a story below the settings starts outside a usual window. */
export const maximumStackedRows = 12;
/** Wide enough for a settings row in Plus Editor, which shortens long input texts. */
export const settingsWidth = 780;
/** A usual story row; another script this close to the side place keeps the story below. */
const storyWidth = 980;

/** Settings rows below a hat: one for each block, and one more for each arm of a C block. */
export function settingsRows(blocks: ObjectRecord, configId: string): number {
  let rows = 0;
  const pending = [(blocks[configId] as ObjectRecord).next];
  const seen = new Set<string>();
  while (pending.length) {
    const id = pending.pop();
    if (typeof id !== 'string' || seen.has(id)) continue;
    seen.add(id);
    const block = blocks[id];
    if (!record(block)) continue;
    rows++;
    for (const [name, input] of Object.entries(record(block.inputs) ? block.inputs : {}))
      if (/^SUBSTACK\d*$/u.test(name) && Array.isArray(input)) {
        // The arm that closes a C block takes less than one more row.
        rows++;
        pending.push(input[1]);
      }
    pending.push(block.next);
  }
  return rows;
}

/**
 * Put the settings where the document began and the story directly below them, or beside them when
 * the settings are so long that the story would be hard to find. The blocks are not drawn yet, so
 * only the settings, whose rows are all alike, are estimated.
 */
export function placeKamishibaiSettingsHat(
  blocks: ObjectRecord,
  storyId: string,
  configId: string,
): void {
  const story = blocks[storyId] as ObjectRecord;
  const config = blocks[configId] as ObjectRecord;
  config.x = typeof story.x === 'number' ? story.x : 32;
  config.y = typeof story.y === 'number' ? story.y : 32;
  const x = config.x as number;
  const y = config.y as number;
  const rows = settingsRows(blocks, configId);
  const beside = x + settingsWidth;
  const besideIsFree = !Object.entries(blocks).some(
    ([id, block]) =>
      id !== storyId &&
      id !== configId &&
      record(block) &&
      block.topLevel === true &&
      typeof block.x === 'number' &&
      typeof block.y === 'number' &&
      block.x >= x &&
      block.x < beside + storyWidth &&
      block.y > y - hatHeight,
  );
  if (rows > maximumStackedRows && besideIsFree) Object.assign(story, {x: beside, y});
  else Object.assign(story, {x, y: y + hatHeight + rows * rowHeight + gap});
}

/** Delete an emptied settings hat; its note stays as a workspace note and the story takes its place. */
export function removeKamishibaiSettingsHat(
  target: ObjectRecord,
  story: ObjectRecord,
  configId: string,
): void {
  const blocks = target.blocks as ObjectRecord;
  const config = blocks[configId] as ObjectRecord;
  if (
    typeof story.y === 'number' &&
    typeof config.x === 'number' &&
    typeof config.y === 'number' &&
    ((story.x === config.x && story.y > config.y) ||
      (story.x === config.x + settingsWidth && story.y === config.y))
  )
    Object.assign(story, {x: config.x, y: config.y});
  if (record(target.comments))
    for (const comment of Object.values(target.comments))
      if (record(comment) && comment.blockId === configId) comment.blockId = null;
  delete blocks[configId];
}

/**
 * Give every document of a block script project its own settings hat: move the settings an author
 * connected directly to the story hat there, and create the hat when it is missing. A section whose
 * definitions are all settings moves as a whole and keeps its state. A key that also occurs in a
 * block that must stay is left where it is, so its entries are still read in the same order.
 */
export function separateKamishibaiConfigurationDeclarations(
  project: ObjectRecord,
  readText: (blocks: ObjectRecord, block: ObjectRecord, name: string) => string,
): void {
  for (const target of project.targets as ObjectRecord[]) {
    const blocks = target.blocks as ObjectRecord;
    const configs = new Map<string, string>();
    for (const [id, block] of Object.entries(blocks))
      if (record(block) && isDsl4ConfigBlockSourceHat(block.opcode))
        configs.set(readText(blocks, block, 'LABEL'), id);
    const chain = (start: unknown) => {
      const ids: string[] = [];
      for (let id = start; typeof id === 'string'; id = (blocks[id] as ObjectRecord).next) {
        // A broken or shared graph is reported by the reader that validates the result.
        if (!record(blocks[id]) || ids.includes(id)) return null;
        ids.push(id);
      }
      return ids;
    };
    /** Top-level story keys a block defines, or null when it is not a definition. */
    const keysOf = (id: string): string[] | null => {
      const block = blocks[id] as ObjectRecord;
      if (dsl4AuthoringBlockName(block.opcode) === 'useSection') {
        const input = record(block.inputs) ? block.inputs.SUBSTACK : undefined;
        const children = Array.isArray(input) ? chain(input[1]) : null;
        const keys = children?.map(keysOf);
        return keys?.length && keys.every((item) => item !== null) ? keys.flat() : null;
      }
      const key = dsl4DefinitionKey(
        String(canonicalDsl4AuthoringOpcode(String(block.opcode))),
        () => readText(blocks, block, 'PATH'),
      );
      return key === undefined ? null : [key];
    };
    for (const [storyId, story] of Object.entries(blocks)) {
      if (!record(story) || !isDsl4LabeledBlockSourceHat(story.opcode)) continue;
      const label = readText(blocks, story, 'LABEL');
      const body = chain(story.next);
      if (!body) continue;
      const definitions = body.map((id) => ({id, keys: keysOf(id)}));
      let moving = definitions.filter(({keys}) => keys);
      for (;;) {
        const staying = new Set(
          definitions.filter((item) => !moving.includes(item)).flatMap(({keys}) => keys ?? []),
        );
        const next = moving.filter(({keys}) =>
          keys!.every((key) => dsl4ConfigDefinitionKeys.has(key) && !staying.has(key)),
        );
        if (next.length === moving.length) break;
        moving = next;
      }
      let configId = configs.get(label);
      const created = configId === undefined && moving.length > 0;
      if (created) {
        let serial = 0;
        do configId = `${storyId}_settings${serial++ || ''}`;
        while (Object.hasOwn(blocks, configId));
        blocks[configId] = {
          opcode: String(story.opcode).startsWith('kubohiroyakamishibaiauthoring4_')
            ? dsl4ConfigBlockSourceHatOpcode
            : `${String(story.opcode)}Config`,
          next: null,
          parent: null,
          inputs: {LABEL: [1, [10, label]]},
          fields: {},
          shadow: false,
          topLevel: true,
        };
      }
      if (configId === undefined) continue;
      if (moving.length) {
        const settings = chain((blocks[configId] as ObjectRecord).next);
        if (!settings) continue;
        const connect = (rootId: string, ids: readonly string[]) => {
          (blocks[rootId] as ObjectRecord).next = ids[0] ?? null;
          for (const [index, id] of ids.entries())
            Object.assign(blocks[id] as ObjectRecord, {
              parent: ids[index - 1] ?? rootId,
              next: ids[index + 1] ?? null,
            });
        };
        const moved = new Set(moving.map(({id}) => id));
        connect(configId, [...settings, ...moved]);
        connect(
          storyId,
          body.filter((id) => !moved.has(id)),
        );
      }
      const config = blocks[configId] as ObjectRecord;
      // An author's own arrangement stays; the generated one hides the settings behind the stage.
      if (
        created ||
        (typeof config.x === 'number' &&
          config.x - Number(story.x) === generatedOffset &&
          config.y === story.y)
      )
        placeKamishibaiSettingsHat(blocks, storyId, configId);
    }
  }
}
