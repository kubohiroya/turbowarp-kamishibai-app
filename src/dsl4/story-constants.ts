import {
  dsl4TextInterpolationFormats,
  evaluateDsl4TextInterpolation,
  isDsl4TextInterpolation,
} from './text-interpolation.js';

/**
 * Story constants: named scalar values declared once at the top of a story and fixed for the whole
 * playback.
 *
 * ```yaml
 * constants:
 *   useRyoshi: false
 *   suitorName: 入江の漁師
 * scenes:
 *   ryoshi:
 *     - invalidate:
 *         condition: {constant: useRyoshi}
 *         then: [...]
 *     - Ryoshi.say: {text: {constant: suitorName}}
 * ```
 *
 * A reference `{constant: name}` is replaced by the value before narrative control, schema and
 * semantic validation run, so every later stage sees the literal it stands for. That keeps an
 * `invalidate` condition static: an OFF section is still neither resolved nor dispatched, and its
 * recognition models are still not preloaded.
 *
 * References are read in scene action positions: `invalidate` and `if` conditions, text
 * interpolation (`interpolate`) trees such as dialogue, and, inside `repeat` and `forEach`, any
 * scalar argument (where scoped `{ref}` values are read too). A bare reference in a top-level
 * action argument is rejected; write it in a text expression instead. The body of an
 * `invalidate` whose condition is false is left as written, like any OFF draft.
 */
export type Dsl4StoryConstantValue = string | number | boolean;
export type Dsl4StoryConstants = Readonly<Record<string, Dsl4StoryConstantValue>>;
type Path = (string | number)[];

export class Dsl4StoryConstantError extends Error {
  readonly code = 'K4-CONSTANT-001';
  constructor(
    message: string,
    readonly path: Path,
  ) {
    super(message);
    this.name = 'Dsl4StoryConstantError';
  }
}

const identifier = /^[\p{L}_][\p{L}\p{N}_-]*$/u;
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string, path: Path): never {
  throw new Dsl4StoryConstantError(message, path);
}

/** Whether a value is exactly a constant reference `{constant: name}`. */
export function isDsl4ConstantReference(value: unknown): value is {constant: string} {
  return record(value) && Object.keys(value).length === 1 && typeof value.constant === 'string';
}

/** Read and validate the `constants` declaration of a story (or source module). */
export function readDsl4StoryConstants(story: unknown, path: Path = ['constants']) {
  const declared = record(story) ? story.constants : undefined;
  if (declared === undefined) return Object.freeze({}) as Dsl4StoryConstants;
  if (!record(declared)) fail('constants must be a mapping of names to scalar values', path);
  const constants: Record<string, Dsl4StoryConstantValue> = {};
  for (const [name, value] of Object.entries(declared)) {
    if (!identifier.test(name) || forbidden.has(name) || name !== name.normalize('NFC'))
      fail(`Invalid story constant name: ${name}`, [...path, name]);
    if (
      typeof value !== 'string' &&
      typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))
    )
      fail('A story constant must be a string, a finite number or a boolean', [...path, name]);
    constants[name] = value;
  }
  return Object.freeze(constants) as Dsl4StoryConstants;
}

/** The value a reference names, or an error naming the path of the reference. */
export function lookupDsl4StoryConstant(
  constants: Dsl4StoryConstants,
  reference: {constant: string},
  path: Path,
): Dsl4StoryConstantValue {
  if (!Object.hasOwn(constants, reference.constant))
    fail(`Unknown story constant: ${reference.constant}`, path);
  return constants[reference.constant]!;
}

function booleanConstant(constants: Dsl4StoryConstants, value: unknown, path: Path) {
  const resolved = lookupDsl4StoryConstant(constants, value as {constant: string}, path);
  if (typeof resolved !== 'boolean')
    fail(`Story constant ${(value as {constant: string}).constant} must be a boolean here`, path);
  return resolved;
}

/** Whether a story refers to a constant anywhere it is read, so the pass can be skipped. */
function mentionsConstant(value: unknown, depth = 0): boolean {
  if (depth > 64) return false;
  if (Array.isArray(value)) return value.some((child) => mentionsConstant(child, depth + 1));
  if (!record(value)) return false;
  if (isDsl4ConstantReference(value)) return true;
  return Object.values(value).some((child) => mentionsConstant(child, depth + 1));
}

/**
 * Replace every constant reference of a story by its value. A story without references is
 * returned as it is, so stories that do not use constants are unchanged byte for byte downstream.
 */
export function resolveDsl4StoryConstants(story: unknown): unknown {
  if (!record(story)) return story;
  const constants = readDsl4StoryConstants(story);
  if (!record(story.scenes) || (!mentionsConstant(story.scenes) && !mentionsConstant(story.macros)))
    return story;

  function deep(value: unknown, path: Path, scoped: boolean, depth = 0): unknown {
    if (depth > 64) fail('Story value is nested too deeply', path);
    if (Array.isArray(value))
      return value.map((child, i) => deep(child, [...path, i], scoped, depth + 1));
    if (!record(value)) return value;
    if (isDsl4ConstantReference(value)) {
      if (!scoped)
        fail(
          'A story constant in an action argument must be written in a text expression ({interpolate: {constant: name}}), a condition, or a repeat/forEach body',
          path,
        );
      return lookupDsl4StoryConstant(constants, value, path);
    }
    if (isDsl4TextInterpolation(value)) return interpolation(value, path);
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        deep(child, [...path, key], scoped, depth + 1),
      ]),
    );
  }

  /**
   * Constants inside dialogue expressions become literals. An expression left with no story
   * variable is folded to its text, so it needs no interpolation-capable runner.
   */
  function interpolation(value: Record<string, unknown>, path: Path) {
    let variables = false;
    // `operand` is true for the value a number or boolean node formats, which stays a raw value.
    function leaf(node: unknown, at: Path, depth: number, operand = false): unknown {
      if (depth > 64) fail('Text interpolation is nested too deeply', at);
      if (isDsl4ConstantReference(node)) {
        const resolved = lookupDsl4StoryConstant(constants, node, at);
        return typeof resolved === 'boolean' && !operand ? String(resolved) : resolved;
      }
      if (Array.isArray(node)) return node.map((child, i) => leaf(child, [...at, i], depth + 1));
      if (!record(node)) return node;
      if (Object.hasOwn(node, 'variable')) variables = true;
      const formats = Object.hasOwn(node, 'number') || Object.hasOwn(node, 'boolean');
      return Object.fromEntries(
        Object.entries(node).map(([key, child]) => [
          key,
          leaf(child, [...at, key], depth + 1, formats && (key === 'number' || key === 'boolean')),
        ]),
      );
    }
    const resolved = Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, leaf(child, [...path, key], 0)]),
    );
    if (variables || dsl4TextInterpolationFormats(resolved)) return resolved;
    // A whole expression that was one constant is that constant's text.
    if (typeof resolved.interpolate === 'string' || typeof resolved.interpolate === 'number')
      return String(resolved.interpolate);
    try {
      return evaluateDsl4TextInterpolation(resolved, () => undefined);
    } catch {
      // Leave a malformed expression to the interpolation validator, which reports it in place.
      return resolved;
    }
  }

  function condition(value: unknown, path: Path, operand = false): unknown {
    if (isDsl4ConstantReference(value))
      return operand
        ? lookupDsl4StoryConstant(constants, value, path)
        : booleanConstant(constants, value, path);
    if (!record(value)) return value;
    if (record(value.compare))
      return {
        compare: {
          ...value.compare,
          left: condition(value.compare.left, [...path, 'compare', 'left'], true),
          right: condition(value.compare.right, [...path, 'compare', 'right'], true),
        },
      };
    if (Object.hasOwn(value, 'not')) return {not: condition(value.not, [...path, 'not'])};
    for (const kind of ['all', 'any'])
      if (Array.isArray(value[kind]))
        return {
          [kind]: (value[kind] as unknown[]).map((child, i) =>
            condition(child, [...path, kind, i]),
          ),
        };
    return value;
  }

  function actions(list: unknown, path: Path, scoped = false): unknown {
    if (!Array.isArray(list)) return list;
    return list.map((action, index) => {
      if (!record(action) || Object.keys(action).length !== 1) return action;
      const [command] = Object.keys(action) as [string];
      const value = action[command];
      const at = [...path, index, command];
      // Bind include arguments in the caller's scope, with the macro definition for diagnostics.
      if (command === 'include') return action;
      if (!record(value)) return {[command]: deep(value, at, scoped)};
      if (command === 'invalidate') {
        const enabled = isDsl4ConstantReference(value.condition)
          ? booleanConstant(constants, value.condition, [...at, 'condition'])
          : value.condition;
        // An OFF body stays a draft: its references are not resolved.
        return {
          invalidate: {
            ...value,
            condition: enabled,
            ...(enabled === true ? {then: actions(value.then, [...at, 'then'], scoped)} : {}),
          },
        };
      }
      if (command === 'if')
        return {
          if: {
            ...value,
            condition: condition(value.condition, [...at, 'condition']),
            ...(Object.hasOwn(value, 'then')
              ? {then: actions(value.then, [...at, 'then'], scoped)}
              : {}),
            ...(Object.hasOwn(value, 'else')
              ? {else: actions(value.else, [...at, 'else'], scoped)}
              : {}),
          },
        };
      if (command === 'repeat' || command === 'forEach') {
        const {do: body, ...rest} = value;
        return {
          [command]: {
            ...(deep(rest, at, true) as Record<string, unknown>),
            ...(body === undefined ? {} : {do: actions(body, [...at, 'do'], true)}),
          },
        };
      }
      return {[command]: deep(value, at, scoped)};
    });
  }

  const scenes = Object.fromEntries(
    Object.entries(story.scenes).map(([id, scene]) => {
      const path: Path = ['scenes', id];
      if (Array.isArray(scene)) return [id, actions(scene, path)];
      if (record(scene) && Array.isArray(scene.actions))
        return [id, {...scene, actions: actions(scene.actions, [...path, 'actions'])}];
      return [id, scene];
    }),
  );
  const macros = record(story.macros)
    ? Object.fromEntries(
        Object.entries(story.macros).map(([name, macro]) => [
          name,
          record(macro) && Array.isArray(macro.actions)
            ? {...macro, actions: actions(macro.actions, ['macros', name, 'actions'])}
            : macro,
        ]),
      )
    : undefined;
  return {...story, scenes, ...(macros ? {macros} : {})};
}
