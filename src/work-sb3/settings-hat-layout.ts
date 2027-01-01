import {
  dsl4BundledEmbeddedYamlHatOpcode,
  dsl4EmbeddedYamlHatOpcode,
} from '../dsl4/embedded-yaml-identity.js';
import {
  maximumStackedRows,
  settingsRows,
  settingsWidth,
} from '../dsl4/embedded-yaml-settings-hat.js';
import {isKamishibaiDocumentSettingsHat} from '../dsl4/settings-hats.js';

export interface LayoutBlock {
  opcode?: string;
  parent?: string | null;
  next?: string | null;
  topLevel?: boolean;
  x?: number;
  y?: number;
  inputs?: Record<string, unknown>;
  fields?: Record<string, unknown>;
}
export interface Size {
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
type Blocks = Readonly<Record<string, LayoutBlock>>;

export interface EstimateSizeOptions {
  /**
   * Width allowed for the label beside each input, 40 by default. Blocks with many labelled inputs,
   * such as the one that shows an actor, need about 60.
   */
  inputLabelWidth?: number;
}

export interface PlaceSettingsHatsOptions {
  /**
   * Space between columns, 96 by default as in the SB3 toolchain's clean-up. Sizes measured in the
   * English editor need more when the work is read with wider labels, such as the Japanese ones.
   */
  columnGap?: number;
}

/** The row gap of the SB3 toolchain's clean-up. */
const rowGap = 72;

const isStoryHat = ({opcode}: LayoutBlock) =>
  opcode === dsl4BundledEmbeddedYamlHatOpcode || opcode === dsl4EmbeddedYamlHatOpcode;

function documentOf({fields}: LayoutBlock): string {
  const field = fields?.DOCUMENT;
  if (!Array.isArray(field) || typeof field[0] !== 'string')
    throw new Error('A document hat must name its document.');
  return field[0];
}

function childId(input: unknown, blocks: Blocks): string | undefined {
  return Array.isArray(input)
    ? input
        .slice(1)
        .find((value): value is string => typeof value === 'string' && Object.hasOwn(blocks, value))
    : undefined;
}

/** Upper bounds of the drawn size of a script, for builds that do not open the editor. */
export function estimateSize(blocks: Blocks, id: string, options: EstimateSizeOptions = {}): Size {
  const {inputLabelWidth = 40} = options;
  let width = 0;
  let height = 0;
  for (
    let current: string | null | undefined = id;
    current;
    current = blocks[current]?.next as string | null | undefined
  ) {
    const block: LayoutBlock = blocks[current]!;
    // The editor shortens long input texts, so a longer one does not make the row wider.
    const text = (value: unknown) =>
      [...String(value ?? '')]
        .slice(0, 32)
        .reduce((sum, character) => sum + (character.charCodeAt(0) < 0x100 ? 10 : 17), 0);
    let row = 240;
    let rowHeight = 64;
    for (const field of Object.values(block.fields ?? {}))
      row += 40 + text(Array.isArray(field) ? field[0] : '');
    for (const [name, input] of Object.entries(block.inputs ?? {})) {
      const child = childId(input, blocks);
      if (/^SUBSTACK\d*$/u.test(name)) {
        const nested = child ? estimateSize(blocks, child, options) : {width: 0, height: 32};
        width = Math.max(width, nested.width + 64);
        height += nested.height + 40;
      } else if (child) {
        const reporter = estimateSize(blocks, child, options);
        row += reporter.width;
        rowHeight = Math.max(rowHeight, reporter.height + 16);
      } else {
        const primitive: unknown = Array.isArray(input) ? input.find(Array.isArray) : undefined;
        row += inputLabelWidth + text(Array.isArray(primitive) ? primitive[1] : undefined);
      }
    }
    width = Math.max(width, row);
    height += rowHeight;
  }
  return {width, height};
}

/**
 * Put the script of each document back beside its settings hat after a general clean-up, which
 * knows nothing about the pair and may separate them. The side is chosen by the rule the App uses
 * when it creates the hat; the columns and their order are the ones the clean-up chose.
 *
 * `sizeOf` gives the drawn size of a script, `positionOf` the place the clean-up gave it. The result
 * holds the positions of all scripts, or is undefined when the target has no settings hats.
 */
export function placeSettingsHats(
  blocks: Blocks,
  sizeOf: (id: string) => Size,
  positionOf: (id: string) => Point,
  {columnGap = 96}: PlaceSettingsHatsOptions = {},
): Record<string, Point> | undefined {
  const scripts = Object.keys(blocks).filter((id) => blocks[id]!.topLevel === true);
  const settings = new Map(
    scripts
      .filter((id) => isKamishibaiDocumentSettingsHat(blocks[id]!.opcode))
      .map((id) => [documentOf(blocks[id]!), id]),
  );
  if (settings.size === 0) return undefined;
  const pairs = new Map<string, {settingsId: string; scriptId: string}>();
  for (const scriptId of scripts.filter((id) => isStoryHat(blocks[id]!))) {
    const settingsId = settings.get(documentOf(blocks[scriptId]!));
    if (!settingsId) continue;
    pairs.set(settingsId, {settingsId, scriptId});
    pairs.set(scriptId, {settingsId, scriptId});
  }
  const ordered = scripts
    .map((id) => {
      const {x, y} = positionOf(id);
      return {id, x, y};
    })
    .sort((left, right) => left.x - right.x || left.y - right.y);
  const columns = new Map<number, typeof ordered>();
  for (const script of ordered) columns.set(script.x, [...(columns.get(script.x) ?? []), script]);

  const placed: Record<string, Point> = {};
  let left = ordered[0]!.x;
  const top = Math.min(...ordered.map(({y}) => y));
  for (const column of columns.values()) {
    let y = top;
    let columnWidth = 0;
    for (const {id} of column) {
      if (placed[id]) continue;
      const pair = pairs.get(id);
      const first = pair?.settingsId ?? id;
      let {width, height} = sizeOf(first);
      placed[first] = {x: left, y};
      if (pair) {
        const script = sizeOf(pair.scriptId);
        if (settingsRows(blocks, pair.settingsId) > maximumStackedRows) {
          placed[pair.scriptId] = {x: left + settingsWidth, y};
          width = settingsWidth + script.width;
          height = Math.max(height, script.height);
        } else {
          placed[pair.scriptId] = {x: left, y: y + height + rowGap};
          width = Math.max(width, script.width);
          height += rowGap + script.height;
        }
      }
      y += Math.ceil(height) + rowGap;
      columnWidth = Math.max(columnWidth, width);
    }
    // A column whose scripts all moved to the documents before it leaves no space behind.
    if (columnWidth > 0) left += Math.ceil(columnWidth) + columnGap;
  }
  return Object.fromEntries(
    Object.entries(placed).map(([id, {x, y}]) => [id, {x: Math.round(x), y: Math.round(y)}]),
  );
}
