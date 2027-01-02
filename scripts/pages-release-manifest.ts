import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {dsl4RuntimePackagePaths} from './sb3/playback-runtime-site.ts';

/** Names the release a Pages snapshot carries, so a later publication can compare against it. */
export const releaseManifestFilename = 'release.json';

export interface PagesFile {
  readonly path: string;
  readonly size: number;
  readonly sha256: string;
}

export interface PagesReleaseManifest {
  readonly formatVersion: 1;
  readonly version: string;
  readonly sb3: PagesFile;
  readonly runtimes: readonly PagesFile[];
}

const root = fileURLToPath(new URL('../', import.meta.url));

export function describeFile(publicPath: string, bytes: Uint8Array): PagesFile {
  return {
    path: publicPath,
    size: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

/** The release files a build of this checkout publishes, from its SB3 and its built package. */
export async function createReleaseManifest(version: string, sb3: Uint8Array, packageRoot = root) {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
  const runtimes = await Promise.all(
    Object.values(dsl4RuntimePackagePaths).map(async (file) => ({
      bytes: await readFile(path.join(packageRoot, file)),
      file: `runtime/${version}/${path.posix.basename(file)}`,
    })),
  );
  const manifest: PagesReleaseManifest = {
    formatVersion: 1,
    version,
    sb3: describeFile(`downloads/kamishibai-${version}.sb3`, sb3),
    runtimes: runtimes.map(({file, bytes}) => describeFile(file, bytes)),
  };
  return {manifest, runtimes};
}

/** Serve the current release's runtimes beside its SB3: npm may not carry the version yet. */
export async function writeReleaseManifest(
  outputPath: string,
  release: {version: string; filename: string},
  packageRoot = root,
) {
  const sb3 = await readFile(path.join(outputPath, 'downloads', release.filename));
  const {manifest, runtimes} = await createReleaseManifest(release.version, sb3, packageRoot);
  for (const {file, bytes} of runtimes) {
    const target = path.join(outputPath, file);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, bytes);
  }
  await writeFile(
    path.join(outputPath, releaseManifestFilename),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}
