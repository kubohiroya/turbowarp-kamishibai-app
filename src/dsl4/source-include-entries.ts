/**
 * The sources a story source includes, in composition order.
 *
 * A source lists plain paths in `include`. A top-level `invalidate` keeps more paths with a static
 * on/off switch; it is the YAML form of the "use this part" block around `includeBlocks`. An OFF
 * section keeps its files in the project and the editor, but they are not composed. `after` names
 * the plain include the section follows; without it the section comes after every plain include.
 *
 * ```yaml
 * include:
 *   - well.k4.yml
 *   - haru.k4.yml
 * invalidate:
 *   - condition: false
 *     after: well.k4.yml
 *     then:
 *       include:
 *         - ryoshi.k4.yml
 * ```
 *
 * The condition may name a boolean story constant (`{constant: name}`) declared in the same source;
 * the Source Graph reads its value before deciding what to compose.
 *
 * Inside this module the two keys are one ordered list of entries: a plain path, or a section.
 */
export type Dsl4IncludeCondition = boolean | {readonly constant: string};

export interface Dsl4IncludeSection {
  readonly condition: Dsl4IncludeCondition;
  readonly paths: readonly string[];
}

export type Dsl4IncludeEntry = string | Dsl4IncludeSection;

/** A path as the entries list it, with whether it is composed. */
export interface Dsl4IncludePath {
  readonly path: string;
  readonly enabled: boolean;
  /** Position of the entry in the ordered entries. Paths of one section share it. */
  readonly entry: number;
  /** Position inside the section, or `undefined` for a plain path. */
  readonly sectionIndex?: number;
}

/** Why the YAML keys could not be read or written. */
export class Dsl4IncludeEntriesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Dsl4IncludeEntriesError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function fail(message: string): never {
  throw new Dsl4IncludeEntriesError(message);
}

function readPaths(value: unknown, what: string): string[] {
  if (isPath(value)) return [value];
  if (Array.isArray(value) && value.length > 0 && value.every(isPath)) return [...value];
  return fail(`${what} must be a source path or a non-empty sequence of source paths`);
}

/** One validated item of the top-level `invalidate`, before it is placed. */
export interface Dsl4IncludeSectionDeclaration extends Dsl4IncludeSection {
  readonly after?: string;
}

/** Read one item of the top-level `invalidate`. */
export function readDsl4IncludeSectionDeclaration(value: unknown): Dsl4IncludeSectionDeclaration {
  if (!isRecord(value)) fail('Each invalidate item must be a mapping');
  for (const key of Object.keys(value))
    if (!['condition', 'after', 'then'].includes(key))
      fail(`Unknown key ${key} in an invalidate item; use condition, after and then`);
  const condition = value.condition;
  if (
    typeof condition !== 'boolean' &&
    !(
      typeof condition === 'object' &&
      condition !== null &&
      !Array.isArray(condition) &&
      Object.keys(condition).length === 1 &&
      typeof (condition as Record<string, unknown>).constant === 'string' &&
      /^[\p{L}_][\p{L}\p{N}_-]*$/u.test((condition as {constant: string}).constant)
    )
  )
    fail('An invalidate item needs a static boolean or story constant condition');
  if (value.after !== undefined && !isPath(value.after))
    fail('invalidate after must be a source path listed in include');
  if (!isRecord(value.then) || Object.keys(value.then).some((key) => key !== 'include'))
    fail('A top-level invalidate item may contain only include in then');
  return {
    condition:
      typeof condition === 'boolean'
        ? condition
        : {constant: (condition as {constant: string}).constant},
    paths: readPaths(value.then.include, 'invalidate then.include'),
    ...(value.after === undefined ? {} : {after: value.after}),
  };
}

/**
 * Place sections after the plain includes they name, in the order the sections are written.
 * `after` must name a path of `include` exactly as it is written there.
 */
export function placeDsl4IncludeSections(
  plain: readonly string[],
  sections: readonly Dsl4IncludeSectionDeclaration[],
): {entries: Dsl4IncludeEntry[]; sectionOrder: number[]} {
  for (const section of sections)
    if (section.after !== undefined && !plain.includes(section.after))
      fail(`invalidate after ${section.after} is not a path listed in include`);
  const entries: Dsl4IncludeEntry[] = [];
  // sectionOrder[i] is the entry index of the i-th written section.
  const sectionOrder: number[] = Array.from({length: sections.length}, () => -1);
  const place = (after: string | undefined) =>
    sections.forEach((section, index) => {
      if (section.after !== after || sectionOrder[index] !== -1) return;
      sectionOrder[index] = entries.length;
      entries.push({condition: section.condition, paths: section.paths});
    });
  for (const path of plain) {
    entries.push(path);
    place(path);
  }
  place(undefined);
  return {entries, sectionOrder};
}

/**
 * Read the include entries of a source mapping (its `include` and top-level `invalidate`), or
 * `null` if either is malformed. A source without both has no entries.
 */
export function readDsl4IncludeEntries(source: unknown): Dsl4IncludeEntry[] | null {
  if (!isRecord(source)) return null;
  try {
    const plain = source.include === undefined ? [] : readPaths(source.include, 'include');
    const sections =
      source.invalidate === undefined
        ? []
        : Array.isArray(source.invalidate) && source.invalidate.length > 0
          ? source.invalidate.map(readDsl4IncludeSectionDeclaration)
          : fail('Top-level invalidate must be a non-empty sequence');
    return placeDsl4IncludeSections(plain, sections).entries;
  } catch (error) {
    if (error instanceof Dsl4IncludeEntriesError) return null;
    throw error;
  }
}

/**
 * Every path the entries list, in order, OFF sections included. `constantValue` reads the value of
 * a constant condition; without it, a constant section counts as enabled.
 */
export function dsl4IncludePaths(
  entries: readonly Dsl4IncludeEntry[],
  constantValue: (name: string) => boolean = () => true,
): Dsl4IncludePath[] {
  return entries.flatMap((entry, index): Dsl4IncludePath[] =>
    typeof entry === 'string'
      ? [{path: entry, enabled: true, entry: index}]
      : entry.paths.map((path, sectionIndex) => ({
          path,
          enabled:
            typeof entry.condition === 'boolean'
              ? entry.condition
              : constantValue(entry.condition.constant),
          entry: index,
          sectionIndex,
        })),
  );
}

/**
 * Write entries back as the `include` and `invalidate` values of a source; an absent value means
 * the key is not written. A section that precedes every plain include cannot be written, because
 * `after` can only name a plain include and an omitted `after` means the end.
 */
export function writeDsl4IncludeEntries(entries: readonly Dsl4IncludeEntry[]): {
  include?: string[];
  invalidate?: Record<string, unknown>[];
} {
  const include: string[] = [];
  const invalidate: Record<string, unknown>[] = [];
  let previous: string | undefined;
  const lastPlain = entries.reduce<number>(
    (last, entry, index) => (typeof entry === 'string' ? index : last),
    -1,
  );
  entries.forEach((entry, index) => {
    if (typeof entry === 'string') {
      include.push(entry);
      previous = entry;
      return;
    }
    if (previous === undefined && lastPlain > index)
      fail('A "use this part" around includes cannot come before every plain include');
    invalidate.push({
      condition:
        typeof entry.condition === 'boolean'
          ? entry.condition
          : {constant: entry.condition.constant},
      ...(previous === undefined || index > lastPlain ? {} : {after: previous}),
      then: {include: [...entry.paths]},
    });
  });
  if (new Set(include).size !== include.length && invalidate.some((item) => 'after' in item))
    fail('invalidate after cannot name a path that include lists more than once');
  return {
    ...(include.length ? {include} : {}),
    ...(invalidate.length ? {invalidate} : {}),
  };
}

/** Replace every path of the entries, keeping their sections. */
export function mapDsl4IncludeEntries(
  entries: readonly Dsl4IncludeEntry[],
  map: (path: string) => string,
): Dsl4IncludeEntry[] {
  return entries.map((entry) =>
    typeof entry === 'string'
      ? map(entry)
      : {condition: entry.condition, paths: entry.paths.map(map)},
  );
}

/** Whether any entry is a section. Runtimes that predate sections reject such a source. */
export function hasDsl4IncludeSections(entries: readonly Dsl4IncludeEntry[]) {
  return entries.some((entry) => typeof entry !== 'string');
}
