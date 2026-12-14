import * as nodeFileSystem from 'node:fs/promises';
import path from 'node:path';

import {buildDsl4RuntimeComponent as buildDsl4RuntimeComponentWith} from './dsl4-build-core.js';
import type {Dsl4FileSystem} from './file-system.js';

export {Dsl4BuildError} from './dsl4-build-core.js';

const defaultFileSystem: Dsl4FileSystem = Object.freeze({
  lstat: nodeFileSystem.lstat,
  open: nodeFileSystem.open,
  readdir: nodeFileSystem.readdir,
  realpath: nodeFileSystem.realpath,
});

/**
 * Build one DSL 4.0 runtime component from the local file system (see the core build). Node callers
 * receive the SB3 as a `Buffer`.
 */
export async function buildDsl4RuntimeComponent(
  options: Parameters<typeof buildDsl4RuntimeComponentWith>[0],
) {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) {
    throw new TypeError('DSL 4.0 build options are required');
  }
  const built = await buildDsl4RuntimeComponentWith({
    ...options,
    fileSystem: options.fileSystem ?? defaultFileSystem,
    path: options.path ?? path,
  });
  return Object.freeze({
    ...built,
    bytes: Buffer.from(built.bytes.buffer, built.bytes.byteOffset, built.bytes.byteLength),
  });
}
