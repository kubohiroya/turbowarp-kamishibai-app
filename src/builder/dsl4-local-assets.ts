import {lstat, open, readdir, realpath} from 'node:fs/promises';
import path from 'node:path';

import {loadDsl4LocalAssetSnapshot as loadDsl4LocalAssetSnapshotWith} from './dsl4-local-assets-core.js';

const defaultFileSystem = Object.freeze({lstat, open, readdir, realpath});

function asBuffer(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * Load a DSL 4.0 asset snapshot from the local file system (see the core loader). Node callers
 * receive each file as a `Buffer`.
 */
export async function loadDsl4LocalAssetSnapshot(
  projectRoot: string,
  storyDocument: Readonly<Record<string, unknown>>,
  options: Parameters<typeof loadDsl4LocalAssetSnapshotWith>[2],
) {
  const snapshot = await loadDsl4LocalAssetSnapshotWith(projectRoot, storyDocument, {
    ...options,
    fileSystem: options.fileSystem ?? defaultFileSystem,
    path: options.path ?? path,
  });
  return Object.freeze({
    manifest: snapshot.manifest,
    getFile(assetId: string, filePath: string) {
      return asBuffer(snapshot.getFile(assetId, filePath));
    },
    getPoseArchive(assetId: string) {
      return asBuffer(snapshot.getPoseArchive(assetId));
    },
  });
}
