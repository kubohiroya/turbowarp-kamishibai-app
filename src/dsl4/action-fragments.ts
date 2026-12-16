import {dsl4NestedActionBodies} from './action-macros.js';
import type {NarrativePath} from './narrative-control.js';

type Mapping = Record<string, unknown>;

/**
 * Action fragments let a long scene keep its actions in other documents.
 *
 * A scene (or a macro, or another fragment) writes `- include: {actions: part.k4.yml}` where an
 * action goes. The fragment document holds only `actions:`. Composition replaces the include with
 * the fragment's actions before the story is parsed, so the composed story, its IR and playback are
 * the same as if the actions had been written in place. The block editor shows each fragment
 * document as its own script of ordinary action blocks.
 */
export const dsl4ActionFragmentsRuntimeCapability =
  '// Kamishibai capabilities: action-fragments-v1';

/** The deepest a fragment may include further fragments, matching the action nesting limit. */
export const dsl4MaxActionFragmentNesting = 64;

export class Dsl4ActionFragmentError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly path: NarrativePath,
  ) {
    super(message);
    this.name = 'Dsl4ActionFragmentError';
  }
}

function mapping(value: unknown): value is Mapping {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The fragment path one action includes, or undefined when the action is not a fragment include.
 *
 * `include: {macro: …}` is a macro call and is left to the macro reader.
 */
export function readDsl4ActionFragmentInclude(
  action: unknown,
  path: NarrativePath = [],
): string | undefined {
  if (!mapping(action) || !Object.hasOwn(action, 'include')) return undefined;
  const value = action.include;
  if (!mapping(value) || !Object.hasOwn(value, 'actions')) return undefined;
  if (
    Object.keys(action).length !== 1 ||
    Object.keys(value).length !== 1 ||
    typeof value.actions !== 'string' ||
    value.actions.length === 0
  )
    throw new Dsl4ActionFragmentError(
      'K4-FRAGMENT-INCLUDE-001',
      'An action fragment include takes one document path: include: {actions: part.k4.yml}',
      [...path, 'include'],
    );
  return value.actions;
}

/** The action sequences a source declares: its scenes, its macros and its own fragment body. */
export function dsl4SourceActionBodies(source: unknown): [NarrativePath, unknown[]][] {
  if (!mapping(source)) return [];
  const bodies: [NarrativePath, unknown[]][] = [];
  if (Array.isArray(source.actions)) bodies.push([['actions'], source.actions]);
  if (mapping(source.scenes))
    for (const [name, scene] of Object.entries(source.scenes)) {
      if (Array.isArray(scene)) bodies.push([['scenes', name], scene]);
      else if (mapping(scene) && Array.isArray(scene.actions))
        bodies.push([['scenes', name, 'actions'], scene.actions]);
    }
  if (mapping(source.macros))
    for (const [name, macro] of Object.entries(source.macros))
      if (mapping(macro) && Array.isArray(macro.actions))
        bodies.push([['macros', name, 'actions'], macro.actions]);
  return bodies;
}

/** Visit every fragment include a source writes, at any depth of if, repeat, forEach or sections. */
export function forEachDsl4ActionFragmentInclude(
  source: unknown,
  visit: (specifier: string, path: NarrativePath) => void,
) {
  function walk(body: unknown, path: NarrativePath, depth: number) {
    if (!Array.isArray(body)) return;
    if (depth > dsl4MaxActionFragmentNesting)
      throw new Dsl4ActionFragmentError(
        'K4-NARRATIVE-LIMIT-001',
        `Action nesting exceeds ${dsl4MaxActionFragmentNesting}`,
        path,
      );
    for (const [index, action] of body.entries()) {
      const at = [...path, index];
      const specifier = readDsl4ActionFragmentInclude(action, at);
      if (specifier !== undefined) visit(specifier, [...at, 'include', 'actions']);
      else if (mapping(action))
        for (const [part, child] of dsl4NestedActionBodies(action))
          walk(child, [...at, ...part], depth + 1);
    }
  }
  for (const [path, body] of dsl4SourceActionBodies(source)) walk(body, path, 0);
}

/** Rewrite every fragment include's path in place, at any nesting depth. */
export function rewriteDsl4ActionFragmentIncludes(
  source: unknown,
  rewrite: (specifier: string) => string,
) {
  function walk(body: unknown, path: NarrativePath, depth: number) {
    if (!Array.isArray(body) || depth > dsl4MaxActionFragmentNesting) return;
    for (const [index, action] of body.entries()) {
      const specifier = readDsl4ActionFragmentInclude(action, [...path, index]);
      if (specifier !== undefined)
        (action as {include: Mapping}).include.actions = rewrite(specifier);
      else if (mapping(action))
        for (const [part, child] of dsl4NestedActionBodies(action))
          walk(child, [...path, index, ...part], depth + 1);
    }
  }
  for (const [path, body] of dsl4SourceActionBodies(source)) walk(body, path, 0);
}

/** Whether a source writes any fragment include. */
export function hasDsl4ActionFragmentInclude(source: unknown) {
  let found = false;
  forEachDsl4ActionFragmentInclude(source, () => {
    found = true;
  });
  return found;
}

/** Where one composed action came from: its document and its path in that document. */
export interface Dsl4ActionFragmentOrigin {
  readonly sourcePath: string;
  readonly path: NarrativePath;
}

/**
 * Replace every fragment include in one action sequence with the fragment's actions, recursively.
 *
 * `onOrigin` receives each composed action's path (in the composed story) and where it was
 * written, so locations can be projected back onto the fragment documents.
 */
export function expandDsl4ActionFragments(
  body: readonly unknown[],
  {
    sourcePath,
    bodyPath,
    composedPath,
    resolve,
    onOrigin,
  }: {
    sourcePath: string;
    bodyPath: NarrativePath;
    composedPath: NarrativePath;
    /** The fragment's document path and actions, for a specifier written in `from`. */
    resolve: (
      specifier: string,
      from: string,
      at: NarrativePath,
    ) => {sourcePath: string; actions: readonly unknown[]};
    onOrigin?: (composedPath: NarrativePath, origin: Dsl4ActionFragmentOrigin) => void;
  },
): unknown[] {
  type Entry = {value: unknown; sourcePath: string; path: NarrativePath};
  function flatten(
    actions: readonly unknown[],
    from: string,
    path: NarrativePath,
    depth: number,
    entries: Entry[],
  ) {
    if (depth > dsl4MaxActionFragmentNesting)
      throw new Dsl4ActionFragmentError(
        'K4-NARRATIVE-LIMIT-001',
        `Action fragment nesting exceeds ${dsl4MaxActionFragmentNesting}`,
        path,
      );
    for (const [index, action] of actions.entries()) {
      const at = [...path, index];
      const specifier = readDsl4ActionFragmentInclude(action, at);
      if (specifier === undefined) {
        entries.push({value: action, sourcePath: from, path: at});
        continue;
      }
      const fragment = resolve(specifier, from, [...at, 'include', 'actions']);
      flatten(fragment.actions, fragment.sourcePath, ['actions'], depth + 1, entries);
    }
    return entries;
  }
  function place(
    actions: readonly unknown[],
    from: string,
    path: NarrativePath,
    composed: NarrativePath,
    depth: number,
  ): unknown[] {
    return flatten(actions, from, path, depth, []).map((entry, index) => {
      const at = [...composed, index];
      onOrigin?.(at, {sourcePath: entry.sourcePath, path: entry.path});
      if (!mapping(entry.value)) return entry.value;
      const nested = dsl4NestedActionBodies(entry.value);
      if (!nested.some(([, child]) => Array.isArray(child))) return entry.value;
      const copy: Mapping = {...entry.value};
      for (const [[key, member], child] of nested) {
        if (!Array.isArray(child)) continue;
        copy[key as string] = {
          ...(copy[key as string] as Mapping),
          [member as string]: place(
            child,
            entry.sourcePath,
            [...entry.path, key!, member!],
            [...at, key!, member!],
            depth + 1,
          ),
        };
      }
      return copy;
    });
  }
  return place(body, sourcePath, bodyPath, composedPath, 0);
}
