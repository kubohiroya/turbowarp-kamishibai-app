import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';

import {
  addDsl4DecodedImageTargets,
  decodeDsl4ImageFiles,
  type Dsl4ImageFile,
  type Dsl4ImageTargetReport,
  isDsl4ImageFileName,
  sortDsl4ImageNames,
} from './dsl4-image-targets-core.js';
import {Sb3BuilderError} from './errors.js';

export {formatDsl4ImageTargetReport} from './dsl4-image-targets-core.js';
export type {Dsl4ImageTargetReport} from './dsl4-image-targets-core.js';

/**
 * Image folders that `build-dsl4` turns into Scratch costumes before it builds the story.
 *
 * Each subfolder of `sprites` adds its images as costumes of the sprite with the subfolder's name,
 * creating the sprite when the base has none. The `backdrops` folder adds its images to the Stage.
 * A costume or backdrop is named after its file name without the extension.
 */
export interface Dsl4ImageTargets {
  readonly sprites?: string | undefined;
  readonly backdrops?: string | undefined;
  readonly bitmapResolution: 1 | 2;
}

function fail(message: string, code: string, cause?: unknown): never {
  throw new Sb3BuilderError(message, {stage: 'dsl4-image-targets', code, cause});
}

/** Read the images of one folder, sorted in natural file-name order. */
export async function readDsl4ImageFolder(directory: string): Promise<Dsl4ImageFile[]> {
  let entries;
  try {
    entries = await readdir(directory, {withFileTypes: true});
  } catch (error) {
    fail(`Cannot read image folder ${directory}`, 'K4-IMAGE-FOLDER-001', error);
  }
  const files: [string, Uint8Array][] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isDsl4ImageFileName(entry.name)) continue;
    files.push([entry.name, await readFile(path.join(directory, entry.name))]);
  }
  return decodeDsl4ImageFiles(files, directory);
}

async function readSpriteFolderNames(directory: string | undefined) {
  if (directory === undefined) return [];
  try {
    return sortDsl4ImageNames(
      (await readdir(directory, {withFileTypes: true}))
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name),
    );
  } catch (error) {
    fail(`Cannot read sprite folder ${directory}`, 'K4-IMAGE-FOLDER-001', error);
  }
}

/** Add the sprite and backdrop images to a base SB3 and return the new archive bytes. */
export async function addDsl4ImageTargets(
  baseSb3Bytes: Buffer | Uint8Array,
  imageTargets: Dsl4ImageTargets,
): Promise<{bytes: Buffer; report: Dsl4ImageTargetReport}> {
  const sprites = [];
  for (const name of await readSpriteFolderNames(imageTargets.sprites)) {
    const location = path.join(imageTargets.sprites ?? '', name);
    const images = await readDsl4ImageFolder(location);
    if (images.length === 0) fail(`Sprite folder ${location} has no images`, 'K4-IMAGE-FOLDER-002');
    sprites.push({name, images, location});
  }
  const backdrops =
    imageTargets.backdrops === undefined ? [] : await readDsl4ImageFolder(imageTargets.backdrops);
  const {bytes, report} = addDsl4DecodedImageTargets(baseSb3Bytes, {
    sprites,
    backdrops,
    bitmapResolution: imageTargets.bitmapResolution,
  });
  return {bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), report};
}
