import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
import {access, mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {expect, test} from 'vitest';
import {chromium} from 'playwright-core';

import {buildDsl4RuntimeComponent} from '../../dist/builder/dsl4-build.js';
import {excludeEmbeddedProjectExtensionsFromPackagerPreload} from '../../dist/builder/index.js';
import {createKamishibaiSb3} from '../../scripts/sb3/build.ts';
import {createDsl4ReleaseSourceFiles} from '../../scripts/sb3/dsl4-downloadable-release.ts';
import {dsl4TestProductionSourceFrontend as sourceFrontend} from '../helpers/dsl4-test-frontend.ts';

const require = createRequire(import.meta.url);
const TurboWarpPackager = require('@turbowarp/packager');

async function chromeExecutable() {
  for (const candidate of [
    process.env.CHROME_BIN,
    process.env.GOOGLE_CHROME_BIN,
    'google-chrome',
    'chromium',
  ]) {
    if (!candidate) continue;
    const resolved = candidate.includes('/')
      ? candidate
      : spawnSync('which', [candidate], {encoding: 'utf8'}).stdout.trim();
    if (resolved)
      try {
        await access(resolved);
        return resolved;
      } catch {
        /* Try the next installed browser. */
      }
  }
  throw new Error('Set CHROME_BIN to run the direct link regression');
}

async function buildReleaseBase() {
  const sourceDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-deep-link-release-source-'));
  try {
    const sourceFiles = await createDsl4ReleaseSourceFiles();
    await Promise.all(
      [...sourceFiles].map(async ([relativePath, bytes]) => {
        const filename = path.join(sourceDirectory, relativePath);
        await mkdir(path.dirname(filename), {recursive: true});
        await writeFile(filename, bytes);
      }),
    );
    return (await createKamishibaiSb3({sourceDirectory})).archive;
  } finally {
    await rm(sourceDirectory, {recursive: true, force: true});
  }
}

async function startFixtureServer(root: string) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
      const file = path.resolve(root, `.${pathname}`);
      if (!file.startsWith(`${root}${path.sep}`) || !(await stat(file)).isFile()) {
        response.writeHead(404).end('Not found');
        return;
      }
      response.writeHead(200, {'content-type': 'text/html', 'cache-control': 'no-store'});
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture server did not bind TCP');
  return {server, origin: `http://127.0.0.1:${address.port}`};
}

/**
 * A direct link opens its target when the viewer may reach it, and refuses it with a dialog on
 * the title otherwise. A link into a later action replays the scene from its opening.
 */
test(
  'opens an unlocked direct link at its action and refuses a locked one with a dialog',
  {timeout: 300_000},
  async () => {
    const executablePath = await chromeExecutable();
    const projectDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-deep-link-story-'));
    const fixtureDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-deep-link-package-'));
    await writeFile(
      path.join(projectDirectory, 'story.k4.yml'),
      [
        "kamishibai: '4.0'",
        'scenes:',
        '  opening:',
        '    - wait: {seconds: 2.5, stableId: intro}',
        '    - wait: 2.5',
        '    - wait: {seconds: 2.5, stableId: bow}',
        '  middle:',
        '    - wait: {seconds: 2.5, stableId: second}',
        '',
      ].join('\n'),
    );
    const built = await buildDsl4RuntimeComponent({
      baseSb3Bytes: await buildReleaseBase(),
      projectRoot: projectDirectory,
      sourceManifest: {formatVersion: 1, mode: 'external', sourceId: 'main', path: 'story.k4.yml'},
      sourceFrontend,
      controlProfile: 'production',
      channel: 'bundled',
      maxSourceBytes: 64 * 1024,
      maxAssetFileBytes: 4096,
      maxAssetFiles: 8,
      maxTotalAssetBytes: 16 * 1024,
      subtleCrypto: webcrypto.subtle,
      replaceExisting: true,
    });
    const packager = new TurboWarpPackager.Packager();
    packager.project = await TurboWarpPackager.loadProject(Uint8Array.from(built.bytes));
    excludeEmbeddedProjectExtensionsFromPackagerPreload(packager);
    packager.options.autoplay = true;
    packager.options.app.title = 'DSL 4.0 direct link regression';
    await writeFile(path.join(fixtureDirectory, 'index.html'), (await packager.package()).data);
    const {server, origin} = await startFixtureServer(fixtureDirectory);
    const browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});
    try {
      // Empty until the runtime extension has loaded, so polls before that do not throw.
      const diagnostics = `(() => { const report = globalThis.Scratch?.vm?.runtime?._primitives?.['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__runtimeDiagnosticsReporter']; return report ? JSON.parse(report({}, {})) : {}; })()`;
      const runningAt = (actionIndex: number, sceneId = 'opening') =>
        `(() => { const d = ${diagnostics}; return d.status === 'running' && d.runtime?.sceneId === ${JSON.stringify(sceneId)} && d.runtime?.actionIndex === ${actionIndex}; })()`;
      const titleShown = `document.querySelector('[data-dsl4-title-controls=true]')?.style.display === 'block'`;
      const refusalShown = `document.querySelector('dialog[data-dsl4-deep-link-refusal]')?.open === true`;
      const completedScenes = (page: import('playwright-core').Page) =>
        page.evaluate(
          `new Promise((resolve, reject) => {
            const opened = indexedDB.open('kamishibai-save-data-v1');
            opened.onerror = () => reject(opened.error);
            opened.onsuccess = () => {
              const database = opened.result;
              const transaction = database.transaction('saveSlots', 'readonly');
              const rows = transaction.objectStore('saveSlots').getAll();
              transaction.onerror = () => { database.close(); reject(transaction.error); };
              transaction.oncomplete = () => {
                database.close();
                const progress = rows.result.find((row) => {
                  const [, slot, field] = JSON.parse(row.key);
                  return slot === 'default' && field === 'completedSceneIds';
                });
                resolve(progress?.completedSceneIds ?? []);
              };
            };
          })`,
        ) as Promise<string[]>;

      // A fresh viewer has cleared nothing: a link into the middle scene is refused on the title.
      const fresh = await browser.newContext();
      const freshPage = await fresh.newPage();
      await freshPage.goto(`${origin}/index.html?label=second`);
      await freshPage.waitForFunction(refusalShown, null, {timeout: 60_000});
      assert.equal(await freshPage.evaluate(titleShown), true, 'the refusal returns to the title');
      assert.equal(
        await freshPage.evaluate(
          `document.querySelector('dialog[data-dsl4-deep-link-refusal]')?.textContent.includes('まだ解放されていません') || document.querySelector('dialog[data-dsl4-deep-link-refusal]')?.textContent.includes('not been unlocked')`,
        ),
        true,
      );
      await fresh.close();

      // The opening has not been entered yet, so a link into it is refused even at its first action.
      const viewer = await browser.newContext();
      const page = await viewer.newPage();
      page.on('pageerror', (error) => expect.fail(String(error)));
      await page.goto(`${origin}/index.html?label=intro`);
      await page.waitForFunction(refusalShown, null, {timeout: 60_000});

      // The viewer enters the opening the ordinary way, and it runs to its end, so it is cleared.
      await page.goto(`${origin}/index.html`);
      await page.waitForFunction(titleShown, null, {timeout: 60_000});
      await page.click('[data-dsl4-title-action=start]');
      await page.waitForFunction(runningAt(0), null, {timeout: 60_000});
      await expect.poll(() => completedScenes(page), {timeout: 60_000}).toContain('opening');

      // Once cleared, a later action of the opening is reached by replaying it, pausing before it.
      await page.goto(`${origin}/index.html?label=bow`);
      await page.waitForFunction(
        `(() => { const d = ${diagnostics}; return d.runtime?.sceneId === 'opening' && d.runtime?.actionIndex === 2; })()`,
        null,
        {timeout: 60_000},
      );

      // The middle scene was never entered, so its link stays locked for this viewer.
      await page.goto(`${origin}/index.html?label=second`);
      await page.waitForFunction(refusalShown, null, {timeout: 60_000});
      assert.equal(await page.evaluate(titleShown), true);
      await viewer.close();
    } finally {
      await browser.close();
      server.close();
    }
  },
);
