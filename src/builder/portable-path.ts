/**
 * The path operations the builder needs, as a value the caller passes in.
 *
 * On Node the builder uses `node:path`, so a Windows path keeps its own separators. A browser has no
 * platform path module, so the browser entry uses {@link dsl4PosixPath}, which follows
 * `node:path/posix`.
 */
export interface Dsl4PathOperations {
  readonly sep: string;
  resolve(...segments: string[]): string;
  relative(from: string, to: string): string;
  join(...segments: string[]): string;
  isAbsolute(value: string): boolean;
  basename(value: string, suffix?: string): string;
  extname(value: string): string;
  dirname(value: string): string;
}

/** Collapse `.` and `..` segments; leading `..` stay only when the path is relative. */
function normalizeSegments(value: string, allowAboveRoot: boolean) {
  const segments: string[] = [];
  for (const segment of value.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length > 0 && segments[segments.length - 1] !== '..') segments.pop();
      else if (allowAboveRoot) segments.push('..');
      continue;
    }
    segments.push(segment);
  }
  return segments.join('/');
}

function isAbsolute(value: string) {
  return value.startsWith('/');
}

function normalize(value: string) {
  if (value.length === 0) return '.';
  const absolute = isAbsolute(value);
  const trailingSeparator = value.endsWith('/');
  let result = normalizeSegments(value, !absolute);
  if (result.length === 0) {
    if (absolute) return '/';
    return trailingSeparator ? './' : '.';
  }
  if (trailingSeparator) result += '/';
  return absolute ? `/${result}` : result;
}

/** Resolve against `/`: a browser has no working directory. */
function resolve(...segments: string[]) {
  let resolved = '';
  for (let index = segments.length - 1; index >= 0 && !isAbsolute(resolved); index -= 1) {
    const segment = segments[index];
    if (typeof segment !== 'string') throw new TypeError('Path segments must be strings');
    if (segment.length === 0) continue;
    resolved = resolved.length === 0 ? segment : `${segment}/${resolved}`;
  }
  return `/${normalizeSegments(resolved, false)}`;
}

function relative(from: string, to: string) {
  if (from === to) return '';
  const fromSegments = resolve(from).split('/').filter(Boolean);
  const toSegments = resolve(to).split('/').filter(Boolean);
  let common = 0;
  while (
    common < fromSegments.length &&
    common < toSegments.length &&
    fromSegments[common] === toSegments[common]
  ) {
    common += 1;
  }
  return [
    ...Array.from({length: fromSegments.length - common}, () => '..'),
    ...toSegments.slice(common),
  ].join('/');
}

function join(...segments: string[]) {
  for (const segment of segments) {
    if (typeof segment !== 'string') throw new TypeError('Path segments must be strings');
  }
  const joined = segments.filter((segment) => segment.length > 0).join('/');
  return joined.length === 0 ? '.' : normalize(joined);
}

function trimTrailingSeparators(value: string) {
  let end = value.length;
  while (end > 1 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

function basename(value: string, suffix?: string) {
  const trimmed = trimTrailingSeparators(value);
  if (trimmed === '/') return '';
  const base = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  if (suffix !== undefined && suffix !== base && base.endsWith(suffix)) {
    return base.slice(0, base.length - suffix.length);
  }
  return base;
}

function extname(value: string) {
  const base = basename(value);
  const dot = base.lastIndexOf('.');
  // A leading dot names a hidden file, not an extension; `..` is the parent directory.
  if (dot <= 0 || base === '..') return '';
  return base.slice(dot);
}

function dirname(value: string) {
  if (value.length === 0) return '.';
  const trimmed = trimTrailingSeparators(value);
  const separator = trimmed.lastIndexOf('/');
  if (separator === -1) return '.';
  if (separator === 0) return '/';
  // `node:path` keeps a leading `//` here, so the two agree.
  if (separator === 1 && trimmed.startsWith('//')) return '//';
  return trimmed.slice(0, separator);
}

/** POSIX path operations that never read a working directory or the platform. */
export const dsl4PosixPath: Dsl4PathOperations = Object.freeze({
  sep: '/',
  resolve,
  relative,
  join,
  isAbsolute,
  basename,
  extname,
  dirname,
});

/** Normalize a POSIX path the way `node:path/posix` does. */
export const normalizeDsl4PosixPath = normalize;

/** Whether `candidate` is `ancestor` or lies below it. */
export function isDsl4PathWithin(
  pathOperations: Dsl4PathOperations,
  ancestor: string,
  candidate: string,
) {
  const relativePath = pathOperations.relative(ancestor, candidate);
  return (
    relativePath === '' ||
    (!relativePath.startsWith(`..${pathOperations.sep}`) &&
      relativePath !== '..' &&
      !pathOperations.isAbsolute(relativePath))
  );
}
