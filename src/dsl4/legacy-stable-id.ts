import {isMap, isScalar, isSeq} from 'yaml';
import type {Node, Pair} from 'yaml';

/**
 * Read the retired `stableId` spelling as `anchor`, so stories written before the rename still load.
 *
 * Until 4.0.114 an action named itself with `stableId`. The key is now `anchor`, and an anchor
 * inside a macro body, `repeat` or `forEach` is refused, because each expansion would carry it.
 * Before the rename those copies got generated suffixes instead. This pass keeps such stories
 * loading without inventing names: a `stableId` there only ever identified the copy for live
 * reload, which falls back to the story path, so it is dropped.
 *
 * The YAML document is rewritten in place before anything else reads it. The key node keeps its
 * source range, so a later diagnostic about the anchor still points at what the author wrote.
 */
export type Dsl4LegacyStableIdFinding = Readonly<{
  /** `renamed`: read as anchor. `dropped`: inside a repeated expansion. `conflict`: both keys. */
  kind: 'renamed' | 'dropped' | 'conflict';
  path: readonly (string | number)[];
  node: Node;
}>;

/** The top-level keys whose values hold actions. */
const actionRoots = new Set(['scenes', 'macros']);
/** Commands that expand their `do` body once per iteration. */
const repeatedCommands = new Set(['repeat', 'forEach']);

function keyOf(pair: Pair): string | number | undefined {
  const key = isScalar(pair.key) ? pair.key.value : pair.key;
  return typeof key === 'string' || typeof key === 'number' ? key : undefined;
}

export function rewriteDsl4LegacyStableIds(document: {
  contents?: unknown;
}): Dsl4LegacyStableIdFinding[] {
  const findings: Dsl4LegacyStableIdFinding[] = [];
  function walk(
    node: unknown,
    path: readonly (string | number)[],
    repeated: boolean,
    depth: number,
  ): void {
    // Restricted YAML already bounds nesting; this only guards against a malformed tree.
    if (depth > 256) return;
    if (isSeq(node)) {
      node.items.forEach((item, index) => walk(item, [...path, index], repeated, depth + 1));
      return;
    }
    if (!isMap(node)) return;
    const legacy = node.items.find((pair) => keyOf(pair) === 'stableId');
    if (legacy) {
      const at = [...path, 'stableId'];
      const keyNode = legacy.key as Node;
      if (node.items.some((pair) => keyOf(pair) === 'anchor')) {
        findings.push({kind: 'conflict', path: at, node: keyNode});
      } else if (repeated) {
        node.items.splice(node.items.indexOf(legacy), 1);
        findings.push({kind: 'dropped', path: at, node: keyNode});
      } else {
        if (isScalar(legacy.key)) legacy.key.value = 'anchor';
        findings.push({kind: 'renamed', path: at, node: keyNode});
      }
    }
    for (const pair of node.items) {
      const key = keyOf(pair);
      if (key === undefined) continue;
      walk(pair.value, [...path, key], repeated || repeatedCommands.has(String(key)), depth + 1);
    }
  }
  const root = document.contents;
  if (!isMap(root)) return findings;
  for (const pair of root.items) {
    const key = keyOf(pair);
    if (typeof key === 'string' && actionRoots.has(key))
      walk(pair.value, [key], key === 'macros', 1);
  }
  return findings;
}
