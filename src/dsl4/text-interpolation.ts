export const dsl4TextInterpolationLimits = Object.freeze({depth: 16, nodes: 128, chars: 8192});

/** A value a formatting node reads: a literal, a story variable, or a story constant. */
export type Dsl4TextValue =
  number | boolean | {readonly variable: string} | {readonly constant: string};

export type Dsl4TextExpression =
  | string
  | number
  | {readonly variable: string}
  /** A story constant; source conversion replaces it by its value before playback. */
  | {readonly constant: string}
  | {readonly join: readonly [Dsl4TextExpression, Dsl4TextExpression]}
  /** A number formatted in the playback language. */
  | {readonly number: Dsl4TextValue; readonly fractionDigits?: number; readonly grouping?: boolean}
  /** The author's words for a true or a false value. */
  | {readonly boolean: Dsl4TextValue; readonly true: string; readonly false: string};

/**
 * The language numbers are formatted in when no playback language is known: a story without
 * localization tracks. It is fixed so a story reads the same for every viewer, whatever the
 * viewer's browser locale.
 */
export const dsl4TextInterpolationFallbackLocale = 'en-US';

const numberFormats = new Map<string, Intl.NumberFormat>();

/** Format a finite number for text: in `locale`, without grouping unless asked, rounding half away from zero. */
export function formatDsl4TextNumber(
  value: number,
  {
    locale = dsl4TextInterpolationFallbackLocale,
    fractionDigits,
    grouping = false,
  }: {locale?: string | undefined; fractionDigits?: number | undefined; grouping?: boolean} = {},
) {
  let resolved = locale;
  try {
    resolved = Intl.getCanonicalLocales(locale)[0] ?? dsl4TextInterpolationFallbackLocale;
  } catch {
    resolved = dsl4TextInterpolationFallbackLocale;
  }
  const key = `${resolved}\u0000${fractionDigits ?? ''}\u0000${grouping}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat([resolved, dsl4TextInterpolationFallbackLocale], {
      useGrouping: grouping,
      ...(fractionDigits === undefined
        ? {}
        : {minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits}),
    });
    if (numberFormats.size >= 64) numberFormats.clear();
    numberFormats.set(key, format);
  }
  const text = format.format(value);
  // Use the locale's own zero representation and support browsers without signDisplay: 'negative'.
  return (value < 0 || Object.is(value, -0)) && text === format.format(-0)
    ? format.format(0)
    : text;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDsl4TextInterpolation(value: unknown): value is {interpolate: unknown} {
  return record(value) && Object.hasOwn(value, 'interpolate');
}

export function dsl4TextInterpolationError(message: string) {
  return Object.assign(new Error(message), {code: 'K4-TEXT-INTERPOLATION-001'});
}

/**
 * Walk only typed, bounded nodes. No Scratch, JavaScript, or implicit variable lookup. The only
 * locale is the one passed in, which the runtime sets to the playback language.
 */
export function evaluateDsl4TextInterpolation(
  value: unknown,
  readVariable: (name: string) => unknown,
  /**
   * Reads a story constant. Source conversion replaces constants before playback, so a reader is
   * passed only by authoring code that checks an expression's shape.
   */
  readConstant?: (name: string) => unknown,
  {
    locale,
    sourceValidation = false,
  }: {
    /** The playback language numbers are formatted in. */
    locale?: string | undefined;
    /** Check declared types and the literal text budget before any variables are evaluated. */
    sourceValidation?: boolean;
  } = {},
): string {
  if (
    !isDsl4TextInterpolation(value) ||
    Object.keys(value).length !== 1 ||
    !record(value.interpolate)
  ) {
    throw dsl4TextInterpolationError('Expected a text interpolation');
  }
  let remaining = dsl4TextInterpolationLimits.chars;
  let nodes = 0;

  function spend(text: string) {
    remaining -= text.length;
    if (remaining < 0)
      throw dsl4TextInterpolationError('Text interpolation exceeds its text limit');
    return text;
  }

  function checkName(name: unknown, kind: 'variable' | 'constant'): string {
    if (
      typeof name !== 'string' ||
      !/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name) ||
      name !== name.normalize('NFC')
    )
      throw dsl4TextInterpolationError(
        kind === 'variable'
          ? 'Invalid story variable name in text interpolation'
          : 'Invalid story constant name in text interpolation',
      );
    return name;
  }

  function readReference(name: unknown, kind: 'variable' | 'constant'): unknown {
    const checkedName = checkName(name, kind);
    const read = kind === 'variable' ? readVariable : readConstant;
    if (!read)
      throw dsl4TextInterpolationError(
        `Story constant ${checkedName} must be replaced before playback`,
      );
    const value = read(checkedName);
    if (value === undefined)
      throw dsl4TextInterpolationError(
        `Unknown story ${kind} in text interpolation: ${checkedName}`,
      );
    return value;
  }

  function countNode(depth: number) {
    if (depth > dsl4TextInterpolationLimits.depth || ++nodes > dsl4TextInterpolationLimits.nodes) {
      throw dsl4TextInterpolationError('Text interpolation is too deeply nested or too large');
    }
  }

  function scalar(node: unknown, depth: number): unknown {
    countNode(depth);
    if (typeof node === 'number' || typeof node === 'boolean') return node;
    if (record(node) && Object.keys(node).length === 1) {
      if (Object.hasOwn(node, 'variable')) return readReference(node.variable, 'variable');
      if (Object.hasOwn(node, 'constant')) return readReference(node.constant, 'constant');
    }
    throw dsl4TextInterpolationError('Expected a number, a boolean, a variable or a constant');
  }

  function formatNumber(node: Record<string, unknown>, depth: number) {
    const keys = Object.keys(node);
    if (keys.some((key) => !['number', 'fractionDigits', 'grouping'].includes(key)))
      throw dsl4TextInterpolationError(
        'A number node takes only number, fractionDigits and grouping',
      );
    const {fractionDigits, grouping} = node;
    if (
      fractionDigits !== undefined &&
      (typeof fractionDigits !== 'number' ||
        !Number.isInteger(fractionDigits) ||
        fractionDigits < 0 ||
        fractionDigits > 20)
    )
      throw dsl4TextInterpolationError('fractionDigits must be an integer from 0 to 20');
    if (grouping !== undefined && typeof grouping !== 'boolean')
      throw dsl4TextInterpolationError('grouping must be true or false');
    const value = scalar(node.number, depth + 1);
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw dsl4TextInterpolationError('A number node requires a finite number');
    if (sourceValidation && record(node.number) && Object.hasOwn(node.number, 'variable'))
      return '';
    return spend(
      formatDsl4TextNumber(value, {locale, fractionDigits, grouping: grouping === true}),
    );
  }

  function formatBoolean(node: Record<string, unknown>, depth: number) {
    const keys = Object.keys(node);
    if (keys.length !== 3 || !['boolean', 'true', 'false'].every((key) => keys.includes(key)))
      throw dsl4TextInterpolationError('A boolean node takes boolean, true and false');
    if (typeof node.true !== 'string' || typeof node.false !== 'string')
      throw dsl4TextInterpolationError(
        'The true and false texts of a boolean node must be strings',
      );
    const value = scalar(node.boolean, depth + 1);
    if (typeof value !== 'boolean')
      throw dsl4TextInterpolationError('A boolean node requires a true or false value');
    if (sourceValidation && record(node.boolean) && Object.hasOwn(node.boolean, 'variable'))
      return spend(node.true.length > node.false.length ? node.true : node.false);
    return spend(value ? node.true : node.false);
  }

  function visit(node: unknown, depth: number): string {
    countNode(depth);
    let leaf: unknown = node;
    if (record(node)) {
      if (Object.hasOwn(node, 'number')) return formatNumber(node, depth);
      if (Object.hasOwn(node, 'boolean')) return formatBoolean(node, depth);
      if (Object.keys(node).length !== 1)
        throw dsl4TextInterpolationError('Expected a variable or a two-part join');
      if (Object.hasOwn(node, 'join') && Array.isArray(node.join) && node.join.length === 2)
        return visit(node.join[0], depth + 1) + visit(node.join[1], depth + 1);
      if (Object.hasOwn(node, 'constant')) {
        leaf = readReference(node.constant, 'constant');
      } else {
        if (!Object.hasOwn(node, 'variable'))
          throw dsl4TextInterpolationError('Invalid story variable name in text interpolation');
        leaf = readReference(node.variable, 'variable');
        if (sourceValidation) return '';
      }
      if (typeof leaf === 'boolean') leaf = String(leaf);
    }
    if (typeof leaf !== 'string' && (typeof leaf !== 'number' || !Number.isFinite(leaf)))
      throw dsl4TextInterpolationError('Text interpolation requires strings or finite numbers');
    return spend(String(leaf));
  }

  return visit(value.interpolate, 0);
}

/** Whether an expression has a number or boolean node, which only playback can format. */
export function dsl4TextInterpolationFormats(value: unknown): boolean {
  const visit = (node: unknown, depth: number): boolean => {
    if (depth > dsl4TextInterpolationLimits.depth || !record(node)) return false;
    if (Object.hasOwn(node, 'number') || Object.hasOwn(node, 'boolean')) return true;
    return Array.isArray(node.join) && node.join.some((child) => visit(child, depth + 1));
  };
  return isDsl4TextInterpolation(value) && visit(value.interpolate, 0);
}

export const dsl4TextInterpolationRuntimeCapability =
  '// Kamishibai capabilities: text-interpolation-v1';

export const dsl4TextFormattingRuntimeCapability =
  '// Kamishibai capabilities: text-interpolation-format-v1';

/**
 * The runtime defines the number and true/false text reporters. 4.0.53 formats text but stores it in
 * block scripts as JSON text, so a block script built from these reporters needs this marker too.
 */
export const dsl4TextFormattingBlocksRuntimeCapability =
  '// Kamishibai capabilities: text-interpolation-format-blocks-v1';

export function dsl4RequiredTextInterpolationRuntimeCapability(story: unknown) {
  if (!record(story) || !Array.isArray(story.scenes)) return undefined;

  let required: string | undefined;
  for (const scene of story.scenes) {
    if (!record(scene) || !Array.isArray(scene.actions)) continue;
    for (const action of scene.actions) {
      if (!record(action) || action.handler === 'custom' || !record(action.args)) continue;

      let texts: unknown[];
      if (['say', 'think', 'narration', 'setText'].includes(String(action.command))) {
        texts = [action.args.text];
      } else if (action.command === 'choice' && record(action.args.options)) {
        texts = Object.values(action.args.options).flatMap((option) =>
          record(option)
            ? [option.label, option.button].flatMap((label) => (record(label) ? [label.text] : []))
            : [],
        );
      } else {
        continue;
      }
      for (const text of texts) {
        if (dsl4TextInterpolationFormats(text)) return dsl4TextFormattingRuntimeCapability;
        if (isDsl4TextInterpolation(text)) required = dsl4TextInterpolationRuntimeCapability;
      }
    }
  }
  return required;
}
