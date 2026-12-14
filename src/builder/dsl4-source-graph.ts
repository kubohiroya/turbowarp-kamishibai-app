import {lstat, open, realpath} from 'node:fs/promises';
import path from 'node:path';

import {loadDsl4BuildSourceGraph as loadDsl4BuildSourceGraphWith} from './dsl4-source-graph-core.js';

const defaultFileSystem = Object.freeze({lstat, open, realpath});

/** Load a stable Source Graph from the local file system (see the core loader). */
export function loadDsl4BuildSourceGraph(
  projectRoot: string,
  entrySource: unknown,
  options: Parameters<typeof loadDsl4BuildSourceGraphWith>[2] = {},
) {
  return loadDsl4BuildSourceGraphWith(projectRoot, entrySource, {
    ...options,
    fileSystem: options.fileSystem ?? defaultFileSystem,
    path: options.path ?? path,
  });
}
