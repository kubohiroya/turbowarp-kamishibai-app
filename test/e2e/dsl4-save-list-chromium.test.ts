import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
import {access, mkdir, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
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
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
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
  throw new Error('Set CHROME_BIN to run the saved games regression');
}

async function buildReleaseBase() {
  const sourceDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-save-release-source-'));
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
 * The saved games are the viewer's only way to keep a place in a published work. A viewer saves
 * from the settings Esc opens, quits to the menu, and back on the title finds the saves offered:
 * the start action says it begins again, and the list plays the story from the saved action, not
 * from the first.
 */
test(
  'persists completed scenes across reloads and plays from the selected save slot',
  {timeout: 180_000},
  async () => {
    const executablePath = await chromeExecutable();
    const projectDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-save-story-'));
    const fixtureDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-save-package-'));
    await writeFile(
      path.join(projectDirectory, 'story.k4.yml'),
      "kamishibai: '4.0'\nscenes:\n  opening:\n    - wait: 2.5\n    - wait: 2.5\n    - wait: 2.5\n  middle:\n    - wait: 2.5\n  ending:\n    - wait: 4\n",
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
    packager.options.app.title = 'DSL 4.0 saved games regression';
    await writeFile(path.join(fixtureDirectory, 'index.html'), (await packager.package()).data);
    const {server, origin} = await startFixtureServer(fixtureDirectory);
    const browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});
    try {
      const page = await browser.newPage({viewport: {width: 900, height: 700}});
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.addInitScript(`
        globalThis.warningTones = 0;
        const createOscillator = AudioContext.prototype.createOscillator;
        AudioContext.prototype.createOscillator = function () {
          globalThis.warningTones += 1;
          return createOscillator.call(this);
        };
      `);
      await page.goto(`${origin}/index.html`);
      const diagnostics = `JSON.parse(globalThis.Scratch.vm.runtime._primitives['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__runtimeDiagnosticsReporter']({}, {}))`;
      const runningAt = (actionIndex: number, sceneId = 'opening') =>
        `(() => { const d = ${diagnostics}; return d.status === 'running' && d.runtime?.status === 'running' && d.runtime?.sceneId === ${JSON.stringify(sceneId)} && d.runtime?.actionIndex === ${actionIndex}; })()`;
      const titleShown = `document.querySelector('[data-dsl4-title-controls=true]')?.style.display === 'block'`;
      const menuShown = `document.querySelector('[data-dsl4-application-menu=true]')?.style.display === 'block'`;
      const offered = `document.querySelector('[data-dsl4-title-action=save-list]')?.style.display === 'flex'`;
      const listOpen = `document.querySelector('[data-dsl4-save-list=true]')?.style.display === 'flex'`;
      const entryCount = `document.querySelectorAll('[data-dsl4-save-list-entry]').length`;
      const completedScenes = (slot: string) =>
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
                  return slot === ${JSON.stringify(slot)} && field === 'completedSceneIds';
                });
                resolve(progress?.completedSceneIds ?? []);
              };
            };
          })`,
        );

      await page.waitForFunction('Boolean(globalThis.Scratch?.vm)', null, {timeout: 30_000});
      await page.waitForFunction(titleShown, null, {timeout: 30_000});
      assert.equal(await page.evaluate(offered), false, 'a story without saves offers none');
      assert.equal(
        await page
          .locator('[data-dsl4-title-action=start]')
          .getAttribute('data-dsl4-title-start-mode'),
        'start',
      );

      // First viewing: the mapped forward keys are both ignored, with a warning tone each.
      await page.click('[data-dsl4-title-action=start]');
      await page.waitForFunction(runningAt(0), null, {timeout: 30_000});
      const warningCount = Number(await page.evaluate('globalThis.warningTones'));
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(runningAt(0)), true);
      assert.equal(await page.evaluate('globalThis.warningTones'), warningCount + 2);
      await page.waitForFunction(runningAt(0, 'middle'), null, {timeout: 15_000});
      assert.deepEqual(await completedScenes('default'), ['opening']);

      // A reload reads the default slot's viewing history without offering a saved checkpoint.
      await page.reload();
      await page.waitForFunction(titleShown, null, {timeout: 30_000});
      assert.equal(await page.evaluate(offered), false);
      await page.click('[data-dsl4-title-action=start]');
      await page.waitForFunction(runningAt(0), null, {timeout: 30_000});

      // On the replay, the Esc settings move "next action" from the right arrow to Enter.
      const nextActionKeys = `document.querySelector('[data-dsl4-settings-key-codes="navigation.nextAction"]')?.textContent`;
      await page.keyboard.press('Escape');
      const storyKeyLabel = String((await page.evaluate(nextActionKeys)) ?? '');
      assert.equal(storyKeyLabel, '→');
      await page.click('[data-dsl4-settings-key-change="navigation.nextAction"]');
      await page.keyboard.press('Enter');
      await page.waitForFunction(`${nextActionKeys} === 'Enter'`, null, {timeout: 5_000});
      await page.click('[data-dsl4-settings-done=true]');
      await page.waitForFunction(runningAt(0), null, {timeout: 10_000});
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(runningAt(0)), true, 'the story key no longer advances');
      await page.keyboard.press('Enter');
      await page.waitForFunction(runningAt(1), null, {timeout: 1_250});
      assert.equal(await page.evaluate('globalThis.warningTones'), 0);
      // Back to the story's own keys for the rest of the run.
      await page.keyboard.press('Escape');
      await page.click('[data-dsl4-settings-keys-reset=true]');
      await page.waitForFunction(`${nextActionKeys} === ${JSON.stringify(storyKeyLabel)}`, null, {
        timeout: 5_000,
      });
      await page.click('[data-dsl4-settings-done=true]');
      await page.waitForFunction(runningAt(1), null, {timeout: 10_000});
      await page.keyboard.press('Escape');
      await page.click('[data-dsl4-settings-open=save-list]');
      await page.waitForFunction(listOpen, null, {timeout: 10_000});
      assert.equal(await page.evaluate(entryCount), 0);
      await page.click('[data-dsl4-save-list-action=save]');
      await page.waitForFunction(`${entryCount} === 1`, null, {timeout: 10_000});
      const slot = await page
        .locator('[data-dsl4-save-list-entry]')
        .getAttribute('data-dsl4-save-list-entry');
      assert.ok(slot);
      assert.deepEqual(await completedScenes(slot), ['opening']);
      assert.equal(
        await page
          .locator('[data-dsl4-save-list-status]')
          .getAttribute('data-dsl4-save-list-error'),
        null,
        (await page.locator('[data-dsl4-save-list-status]').textContent()) ?? '',
      );
      assert.equal(
        await page.locator('[data-dsl4-playback-settings=true]').isVisible(),
        true,
        'saving keeps the settings open behind the list',
      );
      assert.match(
        (await page.locator('[data-dsl4-save-list-entry-image]').getAttribute('src')) ?? '',
        /^data:image\/jpeg;base64,/u,
        'the save keeps a picture of the stage',
      );
      assert.match(
        (await page.locator('[data-dsl4-save-list-entry-position]').textContent()) ?? '',
        /opening/u,
        'the save names its scene',
      );

      // Quit to the menu, then return to the title with the green flag.
      await page.click('[data-dsl4-save-list-action=exit]');
      await page.waitForFunction(menuShown, null, {timeout: 10_000});
      assert.equal(await page.locator('[data-dsl4-playback-settings=true]').isVisible(), false);
      await page.evaluate('globalThis.Scratch.vm.greenFlag()');
      await page.waitForFunction(titleShown, null, {timeout: 30_000});
      await page.waitForFunction(offered, null, {timeout: 10_000});
      assert.equal(
        await page
          .locator('[data-dsl4-title-action=start]')
          .getAttribute('data-dsl4-title-start-mode'),
        'restart',
      );

      // Play from the save: the story resumes at the second action.
      await page.click('[data-dsl4-title-action=save-list]');
      await page.waitForFunction(`${listOpen} && ${entryCount} === 1`, null, {timeout: 10_000});
      await page.click('[data-dsl4-save-list-action=load]');
      await page.waitForFunction(runningAt(1), null, {timeout: 30_000});
      assert.equal(await page.evaluate(listOpen), false);
      // The selected save inherits the viewed opening, so fast-forward still works here.
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(runningAt(2), null, {timeout: 1_250});

      // While it plays, a save can be played again from the settings: back to the second action.
      await page.keyboard.press('Escape');
      await page.click('[data-dsl4-settings-open=save-list]');
      await page.waitForFunction(`${listOpen} && ${entryCount} === 1`, null, {timeout: 10_000});
      await page.click('[data-dsl4-save-list-action=load]');
      await page.waitForFunction(runningAt(1), null, {timeout: 30_000});
      assert.equal(await page.locator('[data-dsl4-playback-settings=true]').isVisible(), false);

      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(runningAt(0, 'middle'), null, {timeout: 1_250});
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(runningAt(0, 'middle')), true);
      await page.waitForFunction(runningAt(0, 'ending'), null, {timeout: 10_000});
      assert.deepEqual(await completedScenes(slot), ['opening', 'middle']);
      assert.deepEqual(await completedScenes('default'), ['opening']);

      await page.waitForFunction(menuShown, null, {timeout: 10_000});
      await page.click('[data-dsl4-menu-action=settings]');
      await page.click('[data-dsl4-settings-open=save-list]');
      await page.waitForFunction(`${listOpen} && ${entryCount} === 1`, null, {timeout: 10_000});
      assert.equal(await page.locator('[data-dsl4-save-list-action=exit]').isVisible(), false);
      await page.click('[data-dsl4-save-list-action=save]');
      await page.waitForFunction(`${entryCount} === 2`, null, {timeout: 10_000});
      const completedSave = page.locator('[data-dsl4-save-list-entry]').filter({
        hasText: /最後まで再生済み|Played to the end/u,
      });
      assert.equal(await completedSave.count(), 1);
      await completedSave.locator('[data-dsl4-save-list-action=delete]').click();
      await completedSave.locator('[data-dsl4-save-list-action=confirm-delete]').click();
      await page.waitForFunction(`${entryCount} === 1`, null, {timeout: 10_000});
      await page.click('[data-dsl4-save-list-action=load]');
      await page.waitForFunction(runningAt(1), null, {timeout: 30_000});
      assert.equal(await page.locator('[data-dsl4-playback-settings=true]').isVisible(), false);

      // Delete it; the title then offers nothing again.
      await page.keyboard.press('Escape');
      await page.click('[data-dsl4-settings-open=save-list]');
      await page.waitForFunction(`${listOpen} && ${entryCount} === 1`, null, {timeout: 10_000});
      await page.click('[data-dsl4-save-list-action=delete]');
      await page.click('[data-dsl4-save-list-action=confirm-delete]');
      await page.waitForFunction(`${entryCount} === 0`, null, {timeout: 10_000});
      assert.deepEqual(await completedScenes(slot), []);
      await page.click('[data-dsl4-save-list-action=exit]');
      await page.waitForFunction(menuShown, null, {timeout: 10_000});
      await page.evaluate('globalThis.Scratch.vm.greenFlag()');
      await page.waitForFunction(titleShown, null, {timeout: 30_000});
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(offered), false);

      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await new Promise((resolve) => server.close(resolve));
      await Promise.all([
        rm(projectDirectory, {recursive: true, force: true}),
        rm(fixtureDirectory, {recursive: true, force: true}),
      ]);
    }
  },
);

/**
 * A published story whose keymap goes back used to stop at startup: only the Editor preview
 * allowed history navigation. It now runs, goes back an action and a scene, and its back commands
 * are listed among the keys the Esc settings can move.
 */
test(
  'plays a published story that goes back, and moves its back key from the Esc settings',
  {timeout: 180_000},
  async () => {
    const executablePath = await chromeExecutable();
    const projectDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-history-story-'));
    const fixtureDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-history-package-'));
    for (const [name, color] of [
      ['red', '#da2222'],
      ['blue', '#2255dd'],
    ]) {
      await writeFile(
        path.join(projectDirectory, `${name}.svg`),
        `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="${color}"/></svg>`,
      );
    }
    await writeFile(
      path.join(projectDirectory, 'story.k4.yml'),
      "kamishibai: '4.0'\ncontrols:\n  keymaps:\n    production:\n      Space: navigation.nextAction\nassets:\n  RedBackdrop: {kind: backdrop, file: red.svg}\n  BlueBackdrop: {kind: backdrop, file: blue.svg}\nscenes:\n  opening:\n    - stage: RedBackdrop\n    - stage: BlueBackdrop\n    - wait: 2.5\n  second:\n    - wait: 60\n",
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
      historyNavigationAvailable: true,
    });
    const packager = new TurboWarpPackager.Packager();
    packager.project = await TurboWarpPackager.loadProject(Uint8Array.from(built.bytes));
    excludeEmbeddedProjectExtensionsFromPackagerPreload(packager);
    packager.options.autoplay = true;
    packager.options.app.title = 'DSL 4.0 history regression';
    await writeFile(path.join(fixtureDirectory, 'index.html'), (await packager.package()).data);
    const {server, origin} = await startFixtureServer(fixtureDirectory);
    const browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});
    try {
      const page = await browser.newPage({viewport: {width: 900, height: 700}, hasTouch: true});
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.goto(`${origin}/index.html`);
      const diagnostics = `JSON.parse(globalThis.Scratch.vm.runtime._primitives['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__runtimeDiagnosticsReporter']({}, {}))`;
      const at = (sceneId: string, actionIndex: number) =>
        `(() => { const d = ${diagnostics}; return d.status === 'running' && d.runtime?.sceneId === ${JSON.stringify(sceneId)} && d.runtime?.actionIndex === ${actionIndex}; })()`;
      const playingAt = (sceneId: string, actionIndex: number) =>
        `(${at(sceneId, actionIndex)} && ${diagnostics}.runtime?.status === 'running')`;
      const pausedAt = (sceneId: string, actionIndex: number) =>
        `(${at(sceneId, actionIndex)} && ${diagnostics}.runtime?.status === 'paused')`;
      const titleShown = `document.querySelector('[data-dsl4-title-controls=true]')?.style.display === 'block'`;
      const press = async (key: string, sceneId: string, actionIndex: number) => {
        await page.keyboard.press(key);
        await page
          .waitForFunction(at(sceneId, actionIndex), null, {timeout: 10_000})
          .catch(async (error: unknown) => {
            throw new Error(
              `${key} did not reach ${sceneId}#${actionIndex}: ${JSON.stringify(await page.evaluate(`${diagnostics}.runtime`))}`,
              {cause: error},
            );
          });
      };

      await page.waitForFunction('Boolean(globalThis.Scratch?.vm)', null, {timeout: 30_000});
      await page.waitForFunction(titleShown, null, {timeout: 30_000});
      // The first two actions end by themselves, so going back has actions to return to.
      await page.click('[data-dsl4-title-action=start]');
      await page.waitForFunction(playingAt('opening', 2), null, {timeout: 30_000});
      await page.waitForFunction(playingAt('second', 0), null, {timeout: 10_000});
      await press('ArrowUp', 'second', 0);
      const pauseButton = page.locator('[data-dsl4-pause-indicator]');
      await pauseButton.waitFor({state: 'visible'});
      const stage = pauseButton.locator('..').locator('canvas');
      const bounds = await stage.boundingBox();
      assert(bounds, 'the stage must be visible');
      const tapEdgeTwice = async (x: number, y: number) => {
        await page.touchscreen.tap(x, y);
        await page.touchscreen.tap(x, y);
      };
      await tapEdgeTwice(bounds.x + bounds.width / 2, bounds.y + 8);
      await page.waitForFunction(pausedAt('opening', 0), null, {timeout: 10_000});
      await tapEdgeTwice(bounds.x + bounds.width / 2, bounds.y + bounds.height - 8);
      await page.waitForFunction(pausedAt('second', 0), null, {timeout: 10_000});
      await press('ArrowUp', 'opening', 0);
      await page.touchscreen.tap(bounds.x + bounds.width / 4, bounds.y + bounds.height / 4);
      await page.waitForFunction(playingAt('opening', 2), null, {timeout: 10_000});
      // Each rewind pauses at a completed visual state before the next action starts.
      const stagePixel = `(() => {
        const renderer = Scratch.vm.renderer;
        renderer.draw();
        const {canvas, _gl: gl} = renderer;
        const rgba = new Uint8Array(4);
        gl.readPixels(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        return [...rgba];
      })()`;
      await page.waitForFunction(
        `(() => { const [r,,b] = ${stagePixel}; return b > 2 * r; })()`,
        null,
        {timeout: 10_000},
      );
      await press('ArrowLeft', 'opening', 2);
      await tapEdgeTwice(bounds.x + 8, bounds.y + bounds.height / 2);
      await page.waitForFunction(pausedAt('opening', 1), null, {timeout: 10_000});
      await page.waitForFunction(
        `(() => { const [r,,b] = ${stagePixel}; return r > 2 * b; })()`,
        null,
        {timeout: 10_000},
      );
      await pauseButton.waitFor({state: 'visible'});
      const appearance = await pauseButton.evaluate((button) => {
        const icon = button.getBoundingClientRect();
        const stage = button.parentElement?.querySelector('canvas')?.getBoundingClientRect();
        return {
          centered:
            !!stage &&
            Math.abs((icon.left + icon.right) / 2 - (stage.left + stage.right) / 2) < 2 &&
            Math.abs((icon.top + icon.bottom) / 2 - (stage.top + stage.bottom) / 2) < 2,
          widthInRem: icon.width / parseFloat(getComputedStyle(document.documentElement).fontSize),
          background: getComputedStyle(button).backgroundColor,
        };
      });
      assert.deepEqual(appearance, {
        centered: true,
        widthInRem: 6.5,
        background: 'rgba(0, 0, 0, 0.24)',
      });
      await page.mouse.click(bounds.x + bounds.width * 0.75, bounds.y + bounds.height * 0.75);
      await pauseButton.waitFor({state: 'hidden'});
      await page.waitForFunction(playingAt('opening', 2), null, {timeout: 10_000});
      await press('ArrowDown', 'second', 0);
      await press('ArrowUp', 'second', 0);
      await press('ArrowUp', 'opening', 0);

      // The Esc settings list all five commands, and the back key can move.
      await page.keyboard.press('Escape');
      const keys = (command: string) =>
        page.evaluate(
          `document.querySelector('[data-dsl4-settings-key-codes=${JSON.stringify(command)}]')?.textContent ?? null`,
        );
      assert.deepEqual(
        await page.evaluate(
          `[...document.querySelectorAll('[data-dsl4-settings-key-row]')].map((row) => row.getAttribute('data-dsl4-settings-key-row'))`,
        ),
        [
          'playback.togglePause',
          'navigation.nextAction',
          'history.previousAction',
          'history.previousScene',
          'navigation.nextScene',
        ],
      );
      assert.match(String(await keys('playback.togglePause')), /^(Space|スペース)$/u);
      assert.equal(await keys('navigation.nextAction'), '→');
      assert.equal(await keys('history.previousAction'), '←');
      assert.equal(await keys('history.previousScene'), '↑');
      assert.equal(await keys('navigation.nextScene'), '↓');
      await page.click('[data-dsl4-settings-key-change="history.previousAction"]');
      await page.keyboard.press('KeyB');
      await page.waitForFunction(
        `document.querySelector('[data-dsl4-settings-key-codes="history.previousAction"]')?.textContent === 'B'`,
        null,
        {timeout: 5_000},
      );
      await page.click('[data-dsl4-settings-done=true]');
      await pauseButton.waitFor({state: 'visible'});
      assert.equal(await page.evaluate(`${diagnostics}.runtime.status`), 'paused');
      await page.keyboard.press('Space');
      await page.waitForFunction(playingAt('opening', 2), null, {timeout: 10_000});
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(500);
      assert.equal(
        await page.evaluate(playingAt('opening', 2)),
        true,
        'the old back key no longer goes back',
      );
      await press('KeyB', 'opening', 2);
      await press('KeyB', 'opening', 1);
      await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await pauseButton.waitFor({state: 'hidden'});
      await page.waitForFunction(playingAt('opening', 2), null, {timeout: 10_000});
      await press('ArrowDown', 'second', 0);

      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await new Promise((resolve) => server.close(resolve));
      await Promise.all([
        rm(projectDirectory, {recursive: true, force: true}),
        rm(fixtureDirectory, {recursive: true, force: true}),
      ]);
    }
  },
);

test('restores an actor at the previous dialogue boundary', {timeout: 180_000}, async () => {
  const executablePath = await chromeExecutable();
  const projectDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-rewind-actor-story-'));
  const fixtureDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-rewind-actor-package-'));
  try {
    await writeFile(
      path.join(projectDirectory, 'hero.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#22ee44"/></svg>',
    );
    await writeFile(
      path.join(projectDirectory, 'story.k4.yml'),
      `kamishibai: '4.0'
assets:
  HeroSkin: {kind: costume, target: Hero, file: hero.svg}
  EarlierBase: {kind: costume, target: Earlier, file: hero.svg}
  EarlierSkin: {kind: costume, target: Earlier, file: hero.svg, loading: lazy, retention: scene}
actors:
  Hero: HeroSkin
  Earlier: EarlierBase
scenes:
  intro:
    - Earlier.show: {skin: EarlierSkin, x: 0, y: 0, scale: 100}
    - wait: 0.2
  opening:
    - Hero.show: {skin: HeroSkin, x: 80, y: 20, scale: 100}
    - Hero.say: {text: 衣装の確認, waitFor: advance}
    - Hero.hide: {}
    - wait: 60
`,
    );
    const entries = unzipSync(await buildReleaseBase());
    const projectEntry = entries['project.json'];
    assert(projectEntry);
    const project = JSON.parse(strFromU8(projectEntry));
    project.targets.push({
      isStage: false,
      name: 'Hero',
      variables: {},
      lists: {},
      broadcasts: {},
      blocks: {},
      comments: {},
      currentCostume: 0,
      costumes: [project.targets[0].costumes[0]],
      sounds: [],
      volume: 100,
      layerOrder: 1,
      visible: false,
      x: 0,
      y: 0,
      size: 100,
      direction: 90,
      draggable: false,
      rotationStyle: 'all around',
    });
    project.targets.push({...project.targets.at(-1), name: 'Earlier', layerOrder: 2});
    entries['project.json'] = strToU8(JSON.stringify(project));
    const built = await buildDsl4RuntimeComponent({
      baseSb3Bytes: zipSync(entries),
      projectRoot: projectDirectory,
      sourceManifest: {
        formatVersion: 1,
        mode: 'external',
        sourceId: 'main',
        path: 'story.k4.yml',
      },
      sourceFrontend,
      controlProfile: 'production',
      channel: 'bundled',
      maxSourceBytes: 64 * 1024,
      maxAssetFileBytes: 4096,
      maxAssetFiles: 8,
      maxTotalAssetBytes: 16 * 1024,
      subtleCrypto: webcrypto.subtle,
      replaceExisting: true,
      historyNavigationAvailable: true,
    });
    const packager = new TurboWarpPackager.Packager();
    packager.project = await TurboWarpPackager.loadProject(Uint8Array.from(built.bytes));
    excludeEmbeddedProjectExtensionsFromPackagerPreload(packager);
    packager.options.autoplay = true;
    await writeFile(path.join(fixtureDirectory, 'index.html'), (await packager.package()).data);
    const {server, origin} = await startFixtureServer(fixtureDirectory);
    try {
      const browser = await chromium.launch({
        executablePath,
        headless: true,
        args: ['--no-sandbox'],
      });
      try {
        const page = await browser.newPage({viewport: {width: 900, height: 700}});
        const messages: string[] = [];
        page.on('console', (message) =>
          messages.push(message.text().split('\n', 1).join('').slice(0, 300)),
        );
        page.on('pageerror', (error) => messages.push(String(error)));
        await page.goto(`${origin}/index.html`);
        await page.click('[data-dsl4-title-action=start]');
        const diagnostics = `JSON.parse(Scratch.vm.runtime._primitives['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__runtimeDiagnosticsReporter']({}, {}))`;
        const at = (status: string, index: number) =>
          `(() => { const state = ${diagnostics}.runtime; return state?.status === '${status}' && state?.sceneId === 'opening' && state?.actionIndex === ${index}; })()`;
        const hero = `Scratch.vm.runtime.targets.find(target => target.sprite.name === 'Hero')`;
        const waitFor = async (predicate: string) => {
          try {
            await page.waitForFunction(predicate, null, {timeout: 10_000, polling: 100});
          } catch (error) {
            throw new Error(
              JSON.stringify({
                predicate,
                runtime: await page.evaluate(`${diagnostics}.runtime`),
                hero: await page.evaluate(
                  `(() => { const actor = ${hero}; return actor && {visible: actor.visible, x: actor.x, costume: actor.sprite.costumes[actor.currentCostume]?.name}; })()`,
                ),
                messages: messages.slice(-15),
              }),
              {cause: error},
            );
          }
        };
        async function heroIsDrawn() {
          const screenshot = await page.screenshot();
          return page.evaluate(async (base64) => {
            const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
            const frame = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
            const canvas = new OffscreenCanvas(frame.width, frame.height);
            const context = canvas.getContext('2d');
            if (!context) throw new Error('Cannot read the composed stage frame');
            context.drawImage(frame, 0, 0);
            frame.close();
            const {data} = context.getImageData(0, 0, canvas.width, canvas.height);
            let costumePixels = 0;
            for (let offset = 0; offset < data.length; offset += 16) {
              const red = data[offset]!;
              const green = data[offset + 1]!;
              const blue = data[offset + 2]!;
              if (green > 160 && green > 2 * red && green > 2 * blue && ++costumePixels >= 16)
                return true;
            }
            return false;
          }, screenshot.toString('base64'));
        }
        await waitFor(at('running', 1));
        await expect.poll(heroIsDrawn, {timeout: 10_000}).toBe(true);
        // Complete the speech input; forward navigation is locked before this scene is viewed.
        await page.keyboard.press('Enter');
        await waitFor(at('running', 3));
        await expect.poll(heroIsDrawn, {timeout: 10_000}).toBe(false);
        // Returning crosses the wait and the hide action to show the previous dialogue.
        await page.keyboard.press('ArrowLeft');
        await waitFor(at('paused', 1));
        await expect.poll(heroIsDrawn, {timeout: 10_000}).toBe(true);
        assert.equal(await page.evaluate(`${hero}.visible && ${hero}.x === 80`), true);

        // The scene-entry snapshot predates the release of the earlier scene's costume.
        await page.keyboard.press('ArrowUp');
        await waitFor(at('paused', 0));
        await page.keyboard.press('ArrowRight');
        await waitFor(at('paused', 1));
        await page.keyboard.press('Space');
        await waitFor(at('running', 1));
        await expect.poll(heroIsDrawn, {timeout: 10_000}).toBe(true);
        assert.deepEqual(
          messages.filter((message) => message.includes('playback command')),
          [],
        );
      } finally {
        await browser.close();
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await Promise.all([
      rm(projectDirectory, {recursive: true, force: true}),
      rm(fixtureDirectory, {recursive: true, force: true}),
    ]);
  }
});
