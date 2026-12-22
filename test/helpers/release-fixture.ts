import {existsSync} from 'node:fs';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {inject} from 'vitest';
import {createKamishibaiSb3} from '../../scripts/sb3/build.ts';
import {
  createDsl4ReleaseSourceFiles,
  createDsl4RuntimeBundleSource,
  createDsl4RuntimeExtensionSource,
} from '../../scripts/sb3/dsl4-downloadable-release.ts';

/** Build from the checkout, not a published SB3. Each reader gets its own bytes. */
async function build(directory: string) {
  const sourceDirectory = path.join(directory, 'source');
  for (const [name, bytes] of await createDsl4ReleaseSourceFiles()) {
    const file = path.join(sourceDirectory, name);
    await mkdir(path.dirname(file), {recursive: true});
    await writeFile(file, bytes);
  }
  // The generator memoizes minification per profile inside this process.
  for (const profile of ['authoring', 'playback'] as const) {
    await writeFile(
      path.join(directory, profile + '.js'),
      await createDsl4RuntimeExtensionSource({profile}),
    );
    await writeFile(
      path.join(directory, profile + '.bundle.js'),
      profile === 'authoring'
        ? await createDsl4RuntimeBundleSource()
        : await createDsl4RuntimeBundleSource({profile}),
    );
    await writeFile(
      path.join(directory, profile + '.narrative.js'),
      await createDsl4RuntimeBundleSource({profile, narrativeControlEnabled: true}),
    );
  }
}

/** The first requesting fork owns the build. Publish only complete output, including failures. */
async function prepare() {
  const root = inject('releaseFixtureDirectory');
  const ready = path.join(root, 'ready');
  // Recursive mkdir returns the created path only to the winning fork. Keep it until teardown.
  if (await mkdir(path.join(root, 'owner'), {recursive: true})) {
    const pending = path.join(root, 'pending');
    try {
      await build(pending);
      await rename(pending, ready);
    } catch (error) {
      await writeFile(path.join(root, 'failed'), String(error));
      throw error;
    }
  } else {
    const failed = path.join(root, 'failed');
    const deadline = Date.now() + 110_000;
    while (!existsSync(ready)) {
      if (existsSync(failed)) throw new Error(await readFile(failed, 'utf8'));
      if (Date.now() >= deadline) throw new Error('Timed out waiting for the release fixture');
      await delay(100);
    }
  }
  return ready;
}

let pending: Promise<string> | undefined;

export async function releaseSourceDirectory() {
  return path.join(await (pending ??= prepare()), 'source');
}

export async function releaseFixtureFile(file: string) {
  return readFile(path.join(await (pending ??= prepare()), file));
}

/** Chromium files run serially. Build the identical default archive once for the suite. */
export async function buildReleaseBase() {
  const directory = await (pending ??= prepare());
  const archive = path.join(directory, 'base.sb3');
  if (!existsSync(archive)) {
    const built = await createKamishibaiSb3({sourceDirectory: path.join(directory, 'source')});
    await writeFile(archive, built.archive);
  }
  return new Uint8Array(await readFile(archive));
}
