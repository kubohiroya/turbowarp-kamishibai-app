import {isDsl4ConstantReference, lookupDsl4StoryConstant} from './story-constants.js';
import type {Dsl4StoryConstants, Dsl4StoryConstantValue} from './story-constants.js';
import type {NarrativePath} from './narrative-control.js';

type Mapping = Record<string, unknown>;
export type Dsl4MacroArguments = ReadonlyMap<string, Dsl4StoryConstantValue>;
type ScalarType = 'string' | 'number' | 'boolean';
export type Dsl4ActionMacro = {
  path: NarrativePath;
  params: ReadonlyMap<string, ScalarType>;
  body: Mapping[];
};
export const dsl4ActionMacrosRuntimeCapability = '// Kamishibai capabilities: action-macros-v1';

export class Dsl4ActionMacroError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly path: NarrativePath,
    readonly definition?: NarrativePath,
  ) {
    super(message);
    this.name = 'Dsl4ActionMacroError';
  }
}

function mapping(value: unknown): value is Mapping {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(value) &&
    value === value.normalize('NFC') &&
    !['__proto__', 'prototype', 'constructor'].includes(value)
  );
}

/** The action sequences nested in one action: if/else branches and loop or section bodies. */
export function dsl4NestedActionBodies(action: Mapping): [NarrativePath, unknown][] {
  if (mapping(action.if))
    return [
      [['if', 'then'], action.if.then],
      [['if', 'else'], action.if.else],
    ];
  if (mapping(action.repeat)) return [[['repeat', 'do'], action.repeat.do]];
  if (mapping(action.forEach)) return [[['forEach', 'do'], action.forEach.do]];
  if (mapping(action.invalidate)) return [[['invalidate', 'then'], action.invalidate.then]];
  return [];
}

/** Whether an action-position include names an action fragment rather than a macro. */
function isDsl4ActionFragmentIncludeValue(value: unknown) {
  return mapping(value) && Object.hasOwn(value, 'actions') && !Object.hasOwn(value, 'macro');
}

export function findDsl4ActionMacroPath(source: unknown): NarrativePath | undefined {
  if (!mapping(source)) return undefined;
  if (Object.hasOwn(source, 'macros')) return ['macros'];
  if (!mapping(source.scenes)) return undefined;
  function find(body: unknown, path: NarrativePath, depth: number): NarrativePath | undefined {
    if (!Array.isArray(body) || depth > 64) return undefined;
    for (const [index, action] of body.entries()) {
      if (!mapping(action)) continue;
      // An action fragment include is composed away before macros are read.
      if (Object.hasOwn(action, 'include') && !isDsl4ActionFragmentIncludeValue(action.include))
        return [...path, index, 'include'];
      for (const [part, child] of dsl4NestedActionBodies(action)) {
        const found = find(child, [...path, index, ...part], depth + 1);
        if (found) return found;
      }
    }
    return undefined;
  }
  for (const [name, scene] of Object.entries(source.scenes)) {
    const found = Array.isArray(scene)
      ? find(scene, ['scenes', name], 0)
      : find(mapping(scene) ? scene.actions : undefined, ['scenes', name, 'actions'], 0);
    if (found) return found;
  }
  return undefined;
}

export function isDsl4MacroParameter(value: unknown): value is {param: unknown} {
  return mapping(value) && Object.keys(value).length === 1 && Object.hasOwn(value, 'param');
}

export function resolveDsl4MacroParameter(
  reference: {param: unknown},
  args: Dsl4MacroArguments | undefined,
  path: NarrativePath,
) {
  if (typeof reference.param !== 'string' || !args?.has(reference.param))
    throw new Dsl4ActionMacroError(
      'K4-MACRO-PARAMETER-001',
      typeof reference.param === 'string'
        ? `Unknown macro parameter: ${reference.param}`
        : 'Macro parameter reference must name a parameter',
      path,
    );
  return args.get(reference.param)!;
}

export function readDsl4ActionMacros(source: Mapping, maxNesting: number) {
  const declarations = new Map<string, Dsl4ActionMacro>();
  if (!Object.hasOwn(source, 'macros')) return declarations;
  if (!mapping(source.macros))
    throw new Dsl4ActionMacroError('K4-MACRO-DECLARATION-001', 'macros must be a mapping', [
      'macros',
    ]);
  for (const [name, value] of Object.entries(source.macros)) {
    const path = ['macros', name];
    if (
      !identifier(name) ||
      !mapping(value) ||
      !Object.keys(value).every((key) => key === 'params' || key === 'actions') ||
      !mapping(value.params) ||
      !Array.isArray(value.actions) ||
      value.actions.some((action) => !mapping(action) || Object.keys(action).length !== 1)
    ) {
      throw new Dsl4ActionMacroError(
        'K4-MACRO-DECLARATION-001',
        'Expected a named macro with params and a sequence of actions',
        path,
      );
    }
    const params = new Map<string, ScalarType>();
    for (const [param, type] of Object.entries(value.params)) {
      if (!identifier(param) || (type !== 'string' && type !== 'number' && type !== 'boolean'))
        throw new Dsl4ActionMacroError(
          'K4-MACRO-DECLARATION-001',
          'Expected a parameter name and type (number, string or boolean)',
          [...path, 'params', param],
        );
      params.set(param, type);
    }
    declarations.set(name, {path, params, body: value.actions});
  }
  const checked = new Set<Dsl4ActionMacro>();
  function check(macro: Dsl4ActionMacro, stack: Dsl4ActionMacro[], at: NarrativePath) {
    if (checked.has(macro)) return;
    if (stack.includes(macro))
      throw new Dsl4ActionMacroError(
        'K4-MACRO-CYCLE-001',
        `Circular action macro call: ${[...stack, macro].map(({path}) => path[1]).join(' -> ')}`,
        at,
        macro.path,
      );
    if (stack.length > maxNesting)
      throw new Dsl4ActionMacroError(
        'K4-NARRATIVE-LIMIT-001',
        `Narrative nesting exceeds ${maxNesting}`,
        at,
        macro.path,
      );
    const chain = [...stack, macro];
    function walk(body: unknown, path: NarrativePath, depth: number) {
      if (!Array.isArray(body) || depth > maxNesting) return;
      for (const [index, action] of body.entries()) {
        if (!mapping(action)) continue;
        const position = [...path, index];
        if (Object.hasOwn(action, 'include')) {
          const call = [...position, 'include'];
          check(findMacro(action.include, call, declarations).definition, chain, call);
        }
        if (mapping(action.invalidate) && action.invalidate.condition === false) continue;
        for (const [part, child] of dsl4NestedActionBodies(action))
          walk(child, [...position, ...part], depth + 1);
      }
    }
    walk(macro.body, [...macro.path, 'actions'], 0);
    checked.add(macro);
  }
  for (const macro of declarations.values()) check(macro, [], macro.path);
  return declarations;
}

function findMacro(
  value: unknown,
  path: NarrativePath,
  declarations: ReadonlyMap<string, Dsl4ActionMacro>,
) {
  if (mapping(value) && Object.hasOwn(value, 'actions') && !Object.hasOwn(value, 'macro'))
    throw new Dsl4ActionMacroError(
      'K4-FRAGMENT-INCLUDE-003',
      'An action fragment is composed from its document; build the story from its files so include: {actions: …} can be read',
      path,
    );
  if (!mapping(value) || !identifier(value.macro))
    throw new Dsl4ActionMacroError(
      'K4-MACRO-CALL-001',
      'include at an action position requires a static macro name',
      path,
    );
  const macro = declarations.get(value.macro);
  if (!macro)
    throw new Dsl4ActionMacroError(
      'K4-MACRO-UNDEFINED-001',
      `Unknown action macro: ${value.macro}`,
      [...path, 'macro'],
    );
  return {definition: macro, call: value};
}

export function bindDsl4ActionMacro(
  value: unknown,
  path: NarrativePath,
  declarations: ReadonlyMap<string, Dsl4ActionMacro>,
  constants: Dsl4StoryConstants,
  resolveReference: (value: unknown, path: NarrativePath) => unknown,
) {
  const {definition: macro, call} = findMacro(value, path, declarations);
  const invalid = (message: string, at: NarrativePath) =>
    new Dsl4ActionMacroError('K4-MACRO-ARGUMENT-001', message, at, macro.path);
  for (const key of Object.keys(call))
    if (key !== 'macro' && key !== 'args')
      throw invalid(`Unknown include field: ${key}`, [...path, key]);
  const provided = Object.hasOwn(call, 'args') ? call.args : {};
  if (!mapping(provided)) throw invalid('Macro args must be a mapping', [...path, 'args']);
  for (const name of Object.keys(provided))
    if (!macro.params.has(name))
      throw invalid(`Unknown macro argument: ${name}`, [...path, 'args', name]);
  const args = new Map<string, Dsl4StoryConstantValue>();
  for (const [name, type] of macro.params) {
    if (!Object.hasOwn(provided, name))
      throw invalid(`Missing macro argument: ${name}`, [...path, 'args']);
    const at = [...path, 'args', name];
    const raw = provided[name];
    let resolved: unknown;
    try {
      resolved = isDsl4ConstantReference(raw)
        ? lookupDsl4StoryConstant(constants, raw, at)
        : mapping(raw) &&
            Object.keys(raw).length === 1 &&
            (Object.hasOwn(raw, 'ref') || Object.hasOwn(raw, 'param'))
          ? resolveReference(raw, at)
          : raw;
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw invalid(error.message, at);
    }
    if (typeof resolved !== type || (typeof resolved === 'number' && !Number.isFinite(resolved)))
      throw invalid(`Macro argument ${name} must be a finite value of type ${type}`, at);
    args.set(name, resolved as Dsl4StoryConstantValue);
  }
  return {macro, args};
}
