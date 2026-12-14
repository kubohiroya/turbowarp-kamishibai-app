import {createDsl4SourceGraph, Dsl4SourceGraphError} from '../dsl4/source-graph.js';
import {Sb3BuilderError} from './errors.js';
import type {Dsl4FileSystem} from './file-system.js';
import {copyDsl4Bytes, dsl4BytesEqual, readDsl4BoundedFile} from './portable-bytes.js';
import {dsl4PosixPath, type Dsl4PathOperations, isDsl4PathWithin} from './portable-path.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown) {
  return isRecord(error) && typeof error.code === 'string' ? error.code : '';
}

/** The `fs.Stats` members the watcher compares to decide whether a file really changed. */
interface Dsl4SourceFileState {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
}

function sameFileState(left: Dsl4SourceFileState, right: Dsl4SourceFileState) {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

function validateFileSystem(value: unknown) {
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

function failOversizedSource(): never {
  throw new Dsl4SourceGraphError(
    'K4-SOURCE-SIZE-001',
    'Included source exceeds the finite raw read limit',
  );
}

async function readStableIncludedSource(
  sourcePath: string,
  canonicalRoot: string,
  limit: number,
  fileSystem: Pick<Dsl4FileSystem, 'realpath' | 'lstat' | 'open'>,
  readSource: (filePath: string, limit: number) => Promise<Uint8Array>,
  path: Dsl4PathOperations,
) {
  const requestedPath = path.resolve(canonicalRoot, ...sourcePath.split('/'));
  let canonicalPath;
  try {
    canonicalPath = await fileSystem.realpath(requestedPath);
  } catch (error) {
    throw new Dsl4SourceGraphError(
      errorCode(error) === 'ENOENT' ? 'K4-SOURCE-MISSING' : 'K4-SOURCE-READ-001',
      errorCode(error) === 'ENOENT'
        ? 'Included DSL 4.0 source is missing'
        : 'Cannot resolve included DSL 4.0 source',
      {sourceId: sourcePath, sourcePath, cause: error},
    );
  }
  if (!isDsl4PathWithin(path, canonicalRoot, canonicalPath)) {
    throw new Dsl4SourceGraphError(
      'K4-SOURCE-PATH-001',
      'Included source path escapes the project root',
      {sourceId: sourcePath, sourcePath},
    );
  }

  const rawLimit = Math.min(Number.MAX_SAFE_INTEGER, limit * 2 + 3);
  try {
    const before = await fileSystem.lstat(canonicalPath);
    if (!before.isFile()) {
      throw new Dsl4SourceGraphError(
        'K4-SOURCE-FILE-001',
        'Included source is not a regular file',
        {sourceId: sourcePath, sourcePath},
      );
    }
    if (before.size > rawLimit) {
      throw new Dsl4SourceGraphError(
        'K4-SOURCE-SIZE-001',
        'Included source exceeds the finite raw read limit',
        {sourceId: sourcePath, sourcePath},
      );
    }
    const firstBytes = copyDsl4Bytes(await readSource(canonicalPath, rawLimit));
    const middle = await fileSystem.lstat(canonicalPath);
    const secondBytes = copyDsl4Bytes(await readSource(canonicalPath, rawLimit));
    const after = await fileSystem.lstat(canonicalPath);
    if (firstBytes.length > rawLimit || secondBytes.length > rawLimit) {
      throw new Dsl4SourceGraphError(
        'K4-SOURCE-SIZE-001',
        'Included source exceeds the finite raw read limit',
        {sourceId: sourcePath, sourcePath},
      );
    }
    if (
      !sameFileState(before, middle) ||
      !sameFileState(middle, after) ||
      !dsl4BytesEqual(firstBytes, secondBytes)
    ) {
      throw new Dsl4SourceGraphError(
        'K4-PREVIEW-SOURCE-UNSTABLE',
        'Included source changed while it was being read',
        {sourceId: sourcePath, sourcePath},
      );
    }
    return firstBytes;
  } catch (error) {
    if (error instanceof Dsl4SourceGraphError) throw error;
    throw new Dsl4SourceGraphError('K4-SOURCE-READ-001', 'Cannot read included DSL 4.0 source', {
      sourceId: sourcePath,
      sourcePath,
      cause: error,
    });
  }
}

/**
 * Load a complete, stable Source Graph rooted at an already validated external source.
 *
 * The file system is required: Node callers use `dsl4-source-graph.js`, which passes
 * `node:fs/promises` and `node:path`.
 */
export async function loadDsl4BuildSourceGraph(
  projectRoot: string,
  entrySource: unknown,
  {
    limits,
    fileSystem,
    path = dsl4PosixPath,
    readSource,
    preserveOriginalSources = false,
    localizedStoryEnabled = false,
  }: {
    limits?: Partial<{
      maxSourceFiles: number;
      maxSourceBytes: number;
      maxTotalSourceBytes: number;
      maxIncludeDepth: number;
    }>;
    fileSystem?: Pick<Dsl4FileSystem, 'realpath' | 'lstat' | 'open'> | undefined;
    path?: Dsl4PathOperations | undefined;
    readSource?: ((filePath: string, limit: number) => Promise<Uint8Array>) | undefined;
    preserveOriginalSources?: boolean;
    localizedStoryEnabled?: boolean;
  } = {},
) {
  if (typeof projectRoot !== 'string' || projectRoot.length === 0) {
    throw new TypeError('projectRoot must be a non-empty string');
  }
  if (typeof preserveOriginalSources !== 'boolean')
    throw new TypeError('preserveOriginalSources must be boolean');
  if (
    !isRecord(entrySource) ||
    !isRecord(entrySource.manifest) ||
    typeof entrySource.manifest.path !== 'string' ||
    !isRecord(entrySource.descriptor) ||
    typeof entrySource.descriptor.text !== 'string'
  ) {
    throw new TypeError('entrySource must contain a validated manifest and source descriptor');
  }
  const source = entrySource as {
    manifest: {path: string};
    descriptor: {text: string};
    originalSource?: string;
  };
  if (preserveOriginalSources && typeof source.originalSource !== 'string')
    throw new TypeError('The original entry source is required for embedded documents.');
  const fs = validateFileSystem(fileSystem);
  if (readSource !== undefined && typeof readSource !== 'function') {
    throw new TypeError('readSource must be a function');
  }
  const readSnapshot =
    readSource ??
    ((filePath, maximum) => readDsl4BoundedFile(filePath, maximum, fs, failOversizedSource));
  let canonicalRoot;
  try {
    canonicalRoot = await fs.realpath(path.resolve(projectRoot));
    const rootState = await fs.lstat(canonicalRoot);
    if (!rootState.isDirectory()) {
      throw new Dsl4SourceGraphError('K4-SOURCE-ROOT-001', 'Project root is not a directory');
    }
  } catch (error) {
    if (error instanceof Dsl4SourceGraphError) {
      throw new Sb3BuilderError(error.message, {
        stage: 'dsl4-source-graph',
        code: error.code,
        cause: error,
      });
    }
    throw new Sb3BuilderError('Cannot resolve project root', {
      stage: 'dsl4-source-graph',
      code: 'K4-SOURCE-ROOT-001',
      cause: error,
    });
  }

  try {
    const originals: Record<string, string> = {};
    const graph = await createDsl4SourceGraph(source.manifest.path, {
      limits,
      localizedStoryEnabled,
      readSource: async (sourcePath, maximum) => {
        const loaded =
          sourcePath === source.manifest.path
            ? preserveOriginalSources
              ? source.originalSource!
              : source.descriptor.text
            : await readStableIncludedSource(
                sourcePath,
                canonicalRoot,
                maximum,
                fs,
                readSnapshot,
                path,
              );
        if (preserveOriginalSources)
          originals[sourcePath] =
            typeof loaded === 'string'
              ? loaded
              : new TextDecoder('utf-8', {
                  fatal: true,
                  ignoreBOM: true,
                }).decode(loaded);
        return loaded;
      },
    });
    return Object.freeze({
      ...graph,
      ...(preserveOriginalSources ? {originalSources: Object.freeze(originals)} : {}),
    });
  } catch (error) {
    if (error instanceof Dsl4SourceGraphError) {
      throw new Sb3BuilderError(error.message, {
        stage: 'dsl4-source-graph',
        code: error.code,
        cause: error,
      });
    }
    throw error;
  }
}
