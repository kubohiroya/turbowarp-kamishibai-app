import {definitionRecord as record} from '../dsl4/definition-references.js';

/** A copy of an object without some of its keys. */
export const omit = (value: Readonly<Record<string, unknown>>, ...keys: string[]) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, child]) => [key, canonical(child)]),
        )
      : value;

/** Fields whose value may be the name of an asset. */
const assetFields = new Set([
  'asset',
  'backdrop',
  'bgm',
  'skin',
  'sound',
  'recognitionModel',
  'finish',
  'reveal',
  'voice',
  'frames',
  'base',
  'characterSound',
  'buttonAsset',
  'showMirrored',
  'showUnmirrored',
  'chargeSound',
  'idleSound',
  'startSound',
  'costumes',
]);
const positionFields = new Set(['sourceRange', 'sourceMap', 'sourceOrigins', 'metadata']);

/**
 * What a normalized story does, as text to compare. Asset names are replaced by the assets they
 * name; source positions and declarations nothing uses are left out.
 */
export function storyExecutableValue(story: Readonly<Record<string, unknown>>): string {
  const {assets: declared, ...body} = story;
  const assets = record(declared);
  const walk = (value: unknown, field = '', parent = ''): unknown => {
    if (
      typeof value === 'string' &&
      (assetFields.has(field) || parent === 'actors') &&
      Object.hasOwn(assets, value)
    ) {
      return {$asset: omit(record(assets[value]), 'id')};
    }
    if (Array.isArray(value)) return value.map((child) => walk(child, field, parent));
    if (value !== null && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !positionFields.has(key))
          .map(([key, child]) => [key, walk(child, key, field)]),
      );
    return value;
  };
  return JSON.stringify(canonical(walk(body)));
}
