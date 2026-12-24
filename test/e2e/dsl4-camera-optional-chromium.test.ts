import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
import {access, mkdir, mkdtemp, readFile, stat, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'vitest';
import {chromium} from 'playwright-core';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';

import {buildDsl4RuntimeComponent} from '../../dist/builder/dsl4-build.js';
import {excludeEmbeddedProjectExtensionsFromPackagerPreload} from '../../dist/builder/index.js';
import {
  dsl4TeachableMachineSiteBaseUrl,
  dsl4TeachableMachineSiteFiles,
  readDsl4TeachableMachineRuntimeSite,
  readDsl4TeachableMachineSiteFile,
} from '../../scripts/sb3/teachable-machine-runtime.ts';
import {buildReleaseBase} from '../helpers/release-fixture.ts';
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
  throw new Error('Set CHROME_BIN to run the camera participation regression');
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

/** The release base with one sprite for the story's actor. */
async function baseWithActor(name: string) {
  const files = unzipSync(Uint8Array.from(await buildReleaseBase()));
  const project = JSON.parse(strFromU8(files['project.json']!)) as {
    targets: Record<string, unknown>[];
  };
  const stage = project.targets.find(({isStage}) => isStage);
  assert(stage, 'the release base has a stage');
  project.targets.push({
    isStage: false,
    name,
    variables: {},
    lists: {},
    broadcasts: {},
    blocks: {},
    comments: {},
    currentCostume: 0,
    costumes: (stage.costumes as unknown[]).slice(0, 1),
    sounds: [],
    volume: 100,
    layerOrder: project.targets.length,
    visible: false,
    x: 0,
    y: 0,
    size: 100,
    direction: 90,
    draggable: false,
    rotationStyle: 'all around',
  });
  files['project.json'] = strToU8(JSON.stringify(project));
  return Buffer.from(zipSync(files, {level: 0}));
}

/**
 * The camera is switched on from the title or not at all, and the story reaches its end either way.
 * The recognition model is deliberately unusable: a viewer who joined must not get stuck on it.
 */
test(
  'plays a camera-optional story to the end with and without the camera',
  {timeout: 300_000},
  async () => {
    const executablePath = await chromeExecutable();
    const projectDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-camera-optional-story-'));
    const fixtureDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-camera-optional-package-'));
    await mkdir(path.join(projectDirectory, 'pose'));
    for (const [name, content] of [
      ['hero.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'],
      ['pose/metadata.json', '{"labels":["help"]}'],
      ['pose/model.json', '{"modelTopology":{}}'],
      ['pose/weights.bin', '1'],
    ] as const) {
      await writeFile(path.join(projectDirectory, name), content);
    }
    await writeFile(
      path.join(projectDirectory, 'story.k4.yml'),
      `kamishibai: '4.0'
assets:
  HeroIdle: {kind: costume, target: Hero, file: hero.svg}
  RescuePose: {kind: recognitionModel, file: pose}
actors:
  Hero: HeroIdle
recognition:
  camera: optional
scenes:
  opening:
    recognitionModel: RescuePose
    actions:
      - Hero.pose: {steps: [{pose: help}]}
      - wait: 1.5
`,
    );
    const built = await buildDsl4RuntimeComponent({
      baseSb3Bytes: await baseWithActor('Hero'),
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
    await writeFile(path.join(fixtureDirectory, 'index.html'), (await packager.package()).data);
    // The camera opens through the Teachable Machine runtime, which the Kamishibai site publishes.
    const siteBase = dsl4TeachableMachineSiteBaseUrl(
      (await readDsl4TeachableMachineRuntimeSite()).version,
    );
    const site = new Map(
      await Promise.all(
        dsl4TeachableMachineSiteFiles.map(
          async (file) =>
            [`${siteBase}${file}`, await readDsl4TeachableMachineSiteFile(file)] as const,
        ),
      ),
    );
    const {server, origin} = await startFixtureServer(fixtureDirectory);
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    });
    try {
      for (const joined of [false, true]) {
        const context = await browser.newContext({locale: 'ja-JP'});
        await context.grantPermissions(['camera'], {origin});
        const remote: string[] = [];
        await context.route('**/*', (route) => {
          const url = route.request().url();
          if (!/^https?:/u.test(url) || url.startsWith(`${origin}/`)) return route.continue();
          remote.push(url);
          const body = site.get(url);
          if (!body) return route.abort();
          return route.fulfill({
            status: 200,
            body,
            headers: {
              'access-control-allow-origin': '*',
              'content-type': url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
            },
          });
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        await page.addInitScript(`
          globalThis.cameraTracks = [];
          const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia = async (constraints) => {
            const stream = await open(constraints);
            globalThis.cameraTracks.push(...stream.getTracks());
            return stream;
          };
        `);
        await page.goto(`${origin}/index.html`);
        const button = page.locator('[data-dsl4-camera-participation] button');
        await button.waitFor({timeout: 60_000});
        assert.equal(await button.getAttribute('aria-pressed'), 'false');
        // The title's credits end at nine tenths of the Stage, whatever its size.
        const desktop = page.viewportSize()!;
        for (const viewport of [{width: 390, height: 700}, {width: 667, height: 375}, desktop]) {
          await page.setViewportSize(viewport);
          await page.waitForTimeout(300);
          const stage = (await page.locator('.sc-layers').boundingBox())!;
          const box = (await button.boundingBox())!;
          assert.ok(box.y >= stage.y + stage.height * 0.9, JSON.stringify({viewport, stage, box}));
          assert.ok(box.y + box.height <= stage.y + stage.height);
        }
        const remoteBeforeStart = remote.length;
        if (joined) {
          await button.click();
          await page
            .locator('[data-dsl4-camera-participation=on]')
            .waitFor({state: 'attached', timeout: 60_000});
        }
        await page.click('[data-dsl4-title-action=start]');
        const position = `(() => { const report = Scratch.vm.runtime._primitives['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__runtimeDiagnosticsReporter']; const d = JSON.parse(report({}, {})); return d.status === 'running' && d.runtime?.actionIndex === 1; })()`;
        await page.waitForFunction(position, null, {timeout: 60_000});
        assert.equal(await button.count(), 0, 'the button leaves with the title');
        const live = `globalThis.cameraTracks.filter(({readyState}) => readyState === 'live').length`;
        if (joined) {
          await page.waitForFunction(`${live} > 0`, null, {timeout: 10_000});
          assert.ok(remote.length > remoteBeforeStart, 'recognition is prepared');
        } else {
          assert.equal(await page.evaluate('globalThis.cameraTracks.length'), 0);
          assert.deepEqual(remote.slice(remoteBeforeStart), [], 'nothing loads for recognition');
        }
        // The story ends by itself and the title offers the camera again, switched off.
        await button.waitFor({timeout: 60_000});
        assert.equal(await button.getAttribute('aria-pressed'), 'false');
        assert.equal(await page.evaluate(live), 0, 'the camera is off after the performance');
        assert.deepEqual(errors, []);
        await context.close();
      }
    } finally {
      await browser.close();
      server.close();
    }
  },
);
