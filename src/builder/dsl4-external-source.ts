import {lstat, open, realpath} from 'node:fs/promises';
import path from 'node:path';

import {loadDsl4ExternalSource as loadDsl4ExternalSourceWith} from './dsl4-external-source-core.js';

export {
  ensureDsl4ExternalSourceCacheIdentity,
  parseDsl4ExternalSourceManifest,
  serializeDsl4ExternalSourceManifest,
  validateDsl4ExternalSourceManifest,
} from './dsl4-external-source-core.js';

const defaultFileSystem = Object.freeze({lstat, open, realpath});

/** Read one stable external source snapshot from the local file system (see the core loader). */
export function loadDsl4ExternalSource(
  projectRoot: string,
  inputManifest: unknown,
  options: Parameters<typeof loadDsl4ExternalSourceWith>[2],
) {
  return loadDsl4ExternalSourceWith(projectRoot, inputManifest, {
    ...options,
    fileSystem: options.fileSystem ?? defaultFileSystem,
    path: options.path ?? path,
  });
}
