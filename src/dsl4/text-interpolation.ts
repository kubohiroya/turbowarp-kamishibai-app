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
  }: {locale?: string; fractionDigits?: number; grouping?: boolean} = {},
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
    format = new Intl.NumberFormat(resolved, {
      useGrouping: grouping,
      // A negative zero, or a value that rounds to zero, reads as 0 rather than -0.
      signDisplay: 'negative',
      ...(fractionDigits === undefined
        ? {}
        : {minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits}),
    });
    if (numberFormats.size >= 64) numberFormats.clear();
    numberFormats.set(key, format);
  }
  return format.format(value);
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
    shapeOnly = false,
  }: {
    /** The playback language numbers are formatted in. */
    locale?: string | undefined;
    /** Check the expression's shape only, accepting any value where a number or boolean is read. */
    shapeOnly?: boolean;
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

  /** The raw value a number or boolean node formats. */
  function scalar(node: unknown, depth: number): unknown {
    if (depth > dsl4TextInterpolationLimits.depth || ++nodes > dsl4TextInterpolationLimits.nodes) {
      throw dsl4TextInterpolationError('Text interpolation is too deeply nested or too large');
    }
    if (typeof node === 'number' || typeof node === 'boolean') return node;
    if (record(node) && Object.keys(node).length === 1 && Object.hasOwn(node, 'variable')) {
      const name = checkName(node.variable, 'variable');
      const read = readVariable(name);
      if (read === undefined)
        throw dsl4TextInterpolationError(`Unknown story variable in text interpolation: ${name}`);
      return read;
    }
    if (record(node) && Object.keys(node).length === 1 && Object.hasOwn(node, 'constant')) {
      const name = checkName(node.constant, 'constant');
      if (!readConstant)
        throw dsl4TextInterpolationError(`Story constant ${name} must be replaced before playback`);
      const read = readConstant(name);
      if (read === undefined)
        throw dsl4TextInterpolationError(`Unknown story constant in text interpolation: ${name}`);
      return read;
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
    if (shapeOnly) return '';
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw dsl4TextInterpolationError('A number node requires a finite number');
    return spend(
      formatDsl4TextNumber(value, {
        ...(locale === undefined ? {} : {locale}),
        ...(fractionDigits === undefined ? {} : {fractionDigits}),
        grouping: grouping === true,
      }),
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
    if (shapeOnly) return '';
    if (typeof value !== 'boolean')
      throw dsl4TextInterpolationError('A boolean node requires a true or false value');
    return spend(value ? node.true : node.false);
  }

  function visit(node: unknown, depth: number): string {
    if (depth > dsl4TextInterpolationLimits.depth || ++nodes > dsl4TextInterpolationLimits.nodes) {
      throw dsl4TextInterpolationError('Text interpolation is too deeply nested or too large');
    }
    let leaf: unknown = node;
    if (record(node)) {
      if (Object.hasOwn(node, 'number')) return formatNumber(node, depth);
      if (Object.hasOwn(node, 'boolean')) return formatBoolean(node, depth);
      if (Object.keys(node).length !== 1) {
        throw dsl4TextInterpolationError('Expected a variable or a two-part join');
      }
      if (Object.hasOwn(node, 'join') && Array.isArray(node.join) && node.join.length === 2) {
        return visit(node.join[0], depth + 1) + visit(node.join[1], depth + 1);
      }
      if (Object.hasOwn(node, 'constant')) {
        if (
          typeof node.constant !== 'string' ||
          !/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(node.constant) ||
          node.constant !== node.constant.normalize('NFC')
        )
          throw dsl4TextInterpolationError('Invalid story constant name in text interpolation');
        if (!readConstant)
          throw dsl4TextInterpolationError(
            `Story constant ${node.constant} must be replaced before playback`,
          );
        const constant = readConstant(node.constant);
        if (constant === undefined)
          throw dsl4TextInterpolationError(
            `Unknown story constant in text interpolation: ${node.constant}`,
          );
        const text = typeof constant === 'boolean' ? String(constant) : constant;
        if (typeof text !== 'string' && (typeof text !== 'number' || !Number.isFinite(text)))
          throw dsl4TextInterpolationError('Text interpolation requires strings or finite numbers');
        remaining -= String(text).length;
        if (remaining < 0)
          throw dsl4TextInterpolationError('Text interpolation exceeds its text limit');
        return String(text);
      }
      if (
        !Object.hasOwn(node, 'variable') ||
        typeof node.variable !== 'string' ||
        !/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(node.variable) ||
        node.variable !== node.variable.normalize('NFC')
      ) {
        throw dsl4TextInterpolationError('Invalid story variable name in text interpolation');
      }
      leaf = readVariable(node.variable);
      if (leaf === undefined) {
        throw dsl4TextInterpolationError(
          `Unknown story variable in text interpolation: ${node.variable}`,
        );
      }
      if (typeof leaf === 'boolean') leaf = leaf ? 'true' : 'false';
    }
    if (typeof leaf !== 'string' && (typeof leaf !== 'number' || !Number.isFinite(leaf))) {
      throw dsl4TextInterpolationError('Text interpolation requires strings or finite numbers');
    }
    const result = String(leaf);
    remaining -= result.length;
    if (remaining < 0)
      throw dsl4TextInterpolationError('Text interpolation exceeds its text limit');
    return result;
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

export function dsl4StoryUsesTextInterpolation(story: unknown) {
  return (
    record(story) &&
    Array.isArray(story.scenes) &&
    story.scenes.some(
      (scene: unknown) =>
        record(scene) &&
        Array.isArray(scene.actions) &&
        scene.actions.some(
          (action: unknown) =>
            record(action) &&
            action.handler !== 'custom' &&
            record(action.args) &&
            (((action.command === 'say' ||
              action.command === 'think' ||
              action.command === 'setText') &&
              isDsl4TextInterpolation(action.args.text)) ||
              (action.command === 'choice' &&
                record(action.args.options) &&
                Object.values(action.args.options).some(
                  (option) =>
                    record(option) &&
                    record(option.label) &&
                    isDsl4TextInterpolation(option.label.text),
                ))),
        ),
    )
  );
}
