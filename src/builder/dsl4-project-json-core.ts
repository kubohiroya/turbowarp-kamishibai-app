import {Sb3BuilderError} from './errors.js';
import type {Dsl4FileSystem} from './file-system.js';
import {copyDsl4Bytes, dsl4BytesEqual, readDsl4BoundedFile} from './portable-bytes.js';
import {dsl4PosixPath, type Dsl4PathOperations, isDsl4PathWithin} from './portable-path.js';

const textDecoder = new TextDecoder('utf-8', {fatal: true});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string, code: string, cause?: unknown): never {
  throw new Sb3BuilderError(message, {stage: 'dsl4-asset-audit', code, cause});
}

interface StableFileState {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
}

export function positiveDsl4ProjectJsonLimit(value: unknown, name: string) {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new TypeError(`${name} must be a positive safe integer`);
  }
  return Number(value);
}

export function validateDsl4ProjectJsonFileSystem(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.realpath !== 'function' ||
    typeof value.lstat !== 'function' ||
    typeof value.open !== 'function'
  ) {
    throw new TypeError('fileSystem must provide realpath, lstat, and open');
  }
  return value as Pick<Dsl4FileSystem, 'realpath' | 'lstat' | 'open'>;
}

function sameFileState(left: StableFileState, right: StableFileState) {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

function failOversizedProjectJson(): never {
  fail('Project JSON exceeds its finite byte limit', 'K4-ASSET-AUDIT-001');
}

/** Read at most `limit + 1` bytes of one project file through the injected file system. */
export function readDsl4ProjectJsonFile(
  filePath: string,
  limit: number,
  fileSystem: Pick<Dsl4FileSystem, 'open'>,
) {
  return readDsl4BoundedFile(filePath, limit, fileSystem, failOversizedProjectJson);
}

/** Read one project-local JSON (or YAML) file as a stable, bounded snapshot. */
export async function readDsl4StableProjectJson(
  requestedRoot: string,
  canonicalRoot: string,
  inputPath: string,
  {
    maxBytes,
    label,
    code,
    fileSystem,
    readFile,
    path,
    extensions = ['.json'],
    formatLabel = 'JSON',
    parse = (source) => JSON.parse(source),
  }: {
    maxBytes: number;
    label: string;
    code: string;
    fileSystem: Pick<Dsl4FileSystem, 'realpath' | 'lstat' | 'open'>;
    readFile: (filePath: string, limit: number) => Promise<Uint8Array>;
    path: Dsl4PathOperations;
    extensions?: readonly string[];
    formatLabel?: string;
    parse?: (source: string, filename: string) => unknown;
  },
) {
  if (typeof inputPath !== 'string' || inputPath.length === 0 || inputPath.includes('\0')) {
    throw new TypeError(`${label} path must be a non-empty string without NUL`);
  }
  const requestedPath = path.resolve(inputPath);
  if (
    !isDsl4PathWithin(path, requestedRoot, requestedPath) ||
    !extensions.includes(path.extname(requestedPath))
  ) {
    fail(`${label} must be a project-local ${formatLabel} file`, code);
  }
  let requestedState;
  let canonicalPath;
  try {
    requestedState = await fileSystem.lstat(requestedPath);
    if (requestedState.isSymbolicLink()) fail(`${label} must not be a symbolic link`, code);
    canonicalPath = await fileSystem.realpath(requestedPath);
  } catch (error) {
    if (error instanceof Sb3BuilderError) throw error;
    fail(`Cannot resolve ${label}`, code, error);
  }
  if (!isDsl4PathWithin(path, canonicalRoot, canonicalPath))
    fail(`${label} escapes the project root`, code);
  if (!requestedState.isFile()) fail(`${label} is not a regular file`, code);
  if (requestedState.size > maxBytes) fail(`${label} exceeds its finite byte limit`, code);

  let before;
  let first;
  let middle;
  let second;
  let after;
  try {
    before = await fileSystem.lstat(canonicalPath);
    first = copyDsl4Bytes(await readFile(canonicalPath, maxBytes));
    middle = await fileSystem.lstat(canonicalPath);
    second = copyDsl4Bytes(await readFile(canonicalPath, maxBytes));
    after = await fileSystem.lstat(canonicalPath);
  } catch (error) {
    if (error instanceof Sb3BuilderError) throw error;
    fail(`Cannot read ${label}`, code, error);
  }
  if (first.length > maxBytes || second.length > maxBytes) {
    fail(`${label} exceeds its finite byte limit`, code);
  }
  if (
    !sameFileState(before, middle) ||
    !sameFileState(middle, after) ||
    !dsl4BytesEqual(first, second)
  ) {
    fail(`${label} changed while it was being read`, code);
  }
  let decoded;
  try {
    decoded = textDecoder.decode(first);
  } catch (error) {
    fail(`${label} must be valid UTF-8`, code, error);
  }
  let parsed;
  try {
    parsed = parse(decoded, path.basename(requestedPath));
  } catch (error) {
    if (error instanceof Sb3BuilderError) throw error;
    fail(`${label} must contain valid ${formatLabel}`, code, error);
  }
  if (!isRecord(parsed)) fail(`${label} ${formatLabel} must contain one object`, code);
  return parsed;
}

/**
 * Read one project-local JSON file with the same bounded stable-snapshot contract used by audit.
 *
 * The file system is required: Node callers use `dsl4-asset-audit.js`, which passes
 * `node:fs/promises` and `node:path`.
 */
export async function loadDsl4ProjectJson({
  projectRoot,
  inputPath,
  maxBytes,
  label,
  code,
  fileSystem,
  path = dsl4PosixPath,
  readFile,
}: {
  projectRoot: string;
  inputPath: string;
  maxBytes: number;
  label: string;
  code: string;
  fileSystem?: Pick<Dsl4FileSystem, 'realpath' | 'lstat' | 'open'> | undefined;
  path?: Dsl4PathOperations | undefined;
  readFile?: ((filePath: string, limit: number) => Promise<Uint8Array>) | undefined;
}) {
  if (typeof projectRoot !== 'string' || projectRoot.length === 0) {
    throw new TypeError('projectRoot must be a non-empty string');
  }
  const limit = positiveDsl4ProjectJsonLimit(maxBytes, 'maxBytes');
  const fs = validateDsl4ProjectJsonFileSystem(fileSystem);
  if (readFile !== undefined && typeof readFile !== 'function') {
    throw new TypeError('readFile must be a function');
  }
  const readSnapshot =
    readFile ?? ((filePath, maximum) => readDsl4ProjectJsonFile(filePath, maximum, fs));
  const requestedRoot = path.resolve(projectRoot);
  let canonicalRoot;
  try {
    canonicalRoot = await fs.realpath(requestedRoot);
    const rootState = await fs.lstat(canonicalRoot);
    if (!rootState.isDirectory()) fail('Project root is not a directory', code);
  } catch (error) {
    if (error instanceof Sb3BuilderError) throw error;
    fail('Cannot resolve project root', code, error);
  }
  return readDsl4StableProjectJson(requestedRoot, canonicalRoot, inputPath, {
    maxBytes: limit,
    label,
    code,
    fileSystem: fs,
    readFile: readSnapshot,
    path,
  });
}
