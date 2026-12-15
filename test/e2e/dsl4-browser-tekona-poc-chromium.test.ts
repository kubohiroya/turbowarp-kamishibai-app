import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'vitest';

import {build as bundleModules} from 'esbuild';
import {chromium} from 'playwright-core';

import {
  createDsl4PoseNetRemoteDescriptor,
  dsl4PoseNetRemoteBaseUrl,
} from '../../dist/dsl4/platform/posenet-remote.js';
import {excludeEmbeddedProjectExtensionsFromPackagerPreload} from '../../dist/builder/index.js';
import {createBuildWorkSb3} from '../../examples/browser-tekona-poc/build-work-sb3.ts';
import {createKamishibaiSb3} from '../../scripts/sb3/build.ts';
import {createDsl4ReleaseSourceFiles} from '../../scripts/sb3/dsl4-downloadable-release.ts';
import {
  dsl4TeachableMachineSiteBaseUrl,
  dsl4TeachableMachineSiteFiles,
  readDsl4TeachableMachineRuntimeSite,
  readDsl4TeachableMachineSiteFile,
} from '../../scripts/sb3/teachable-machine-runtime.ts';
import {loadTekonaPocMaterials, solidPng, tekonaPocRoot} from '../helpers/tekona-poc-materials.ts';

const require = createRequire(import.meta.url);
const TurboWarpPackager = require('@turbowarp/packager');
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

function chromeExecutable() {
  for (const candidate of [process.env.CHROME_BIN, 'google-chrome', 'chromium']) {
    if (!candidate) continue;
    if (candidate.includes('/')) return candidate;
    const found = spawnSync('which', [candidate], {encoding: 'utf8'}).stdout.trim();
    if (found) return found;
  }
  throw new Error('Set CHROME_BIN to run the browser Tekona PoC');
}

async function releaseBase() {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsl4-tekona-poc-release-'));
  try {
    for (const [relativePath, bytes] of await createDsl4ReleaseSourceFiles()) {
      const filename = path.join(directory, relativePath);
      await mkdir(path.dirname(filename), {recursive: true});
      await writeFile(filename, bytes);
    }
    return new Uint8Array((await createKamishibaiSb3({sourceDirectory: directory})).archive);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
}

/** Bundle the example page and its worker as an application would ship them. */
async function bundleExample(outdir: string) {
  await bundleModules({
    absWorkingDir: repositoryRoot,
    entryPoints: {
      harness: path.join(tekonaPocRoot, 'harness.ts'),
      worker: path.join(tekonaPocRoot, 'worker.ts'),
    },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    outdir,
    logLevel: 'silent',
    plugins: [
      {
        name: 'package-entry',
        setup(build) {
          build.onResolve({filter: /^@kubohiroya\/turbowarp-kamishibai-app\/browser$/}, () => ({
            path: path.join(repositoryRoot, 'src', 'browser', 'index.ts'),
          }));
        },
      },
    ],
  });
}

/**
 * A two-class model with raw labels deliberately reversed relative to the story's classOrder.
 * Its dense layer ignores PoseNet features and always selects the second raw label (stand).
 * The story must recognize the result as kime by position. The classifier and Chrome camera are
 * stand-ins; PoseNet, Teachable Machine and Kamishibai are the real runtimes.
 */
function twoClassPoseModel(modelBase: string) {
  const features = 14739;
  const weights = new Float32Array(features * 2 + 2);
  weights[features * 2 + 1] = 20;
  return new Map<string, {body: Uint8Array | string; type: string}>([
    [
      `${modelBase}model.json`,
      {
        type: 'application/json',
        body: JSON.stringify({
          modelTopology: {
            class_name: 'Sequential',
            config: {
              name: 'sequential_1',
              layers: [
                {
                  class_name: 'Dense',
                  config: {
                    units: 2,
                    activation: 'softmax',
                    use_bias: true,
                    kernel_initializer: {class_name: 'Zeros', config: {}},
                    bias_initializer: {class_name: 'Zeros', config: {}},
                    name: 'dense_1',
                    trainable: true,
                    batch_input_shape: [null, features],
                    dtype: 'float32',
                  },
                },
              ],
            },
            keras_version: 'tfjs-layers 1.3.1',
            backend: 'tensor_flow.js',
          },
          format: 'layers-model',
          generatedBy: 'TensorFlow.js tfjs-layers v1.3.1',
          convertedBy: null,
          weightsManifest: [
            {
              paths: ['./model.weights.bin'],
              weights: [
                {name: 'dense_1/kernel', shape: [features, 2], dtype: 'float32'},
                {name: 'dense_1/bias', shape: [2], dtype: 'float32'},
              ],
            },
          ],
        }),
      },
    ],
    [
      `${modelBase}metadata.json`,
      {
        type: 'application/json',
        body: JSON.stringify({
          tfjsVersion: '1.3.1',
          tmVersion: '0.8.6',
          packageVersion: '0.8.6',
          packageName: '@teachablemachine/pose',
          timeStamp: '2026-12-14T00:00:00.000Z',
          userMetadata: {},
          modelName: 'tm-my-image-model',
          labels: ['kime', 'stand'],
          modelSettings: {
            posenet: {
              architecture: 'MobileNetV1',
              outputStride: 16,
              inputResolution: 257,
              multiplier: 0.75,
            },
          },
        }),
      },
    ],
    [
      `${modelBase}model.weights.bin`,
      {type: 'application/octet-stream', body: new Uint8Array(weights.buffer)},
    ],
  ]);
}

const chromeMarker = `--tekona-poc-${process.pid}`;

/** Resident memory of the browser launched with {@link chromeMarker} and its children (Linux). */
function chromeResidentBytes() {
  if (process.platform !== 'linux') return 0;
  const listed = spawnSync('ps', ['-e', '-o', 'pid=,ppid=,rss=,args='], {encoding: 'utf8'}).stdout;
  const rows = listed
    .trim()
    .split('\n')
    .map((line) => {
      const [pid = 0, ppid = 0, rss = 0] = line.trim().split(/\s+/u, 3).map(Number);
      return {pid, ppid, rss, root: line.includes(chromeMarker)};
    });
  const family = new Set(rows.filter((row) => row.root).map((row) => row.pid));
  for (let grown = true; grown;) {
    grown = false;
    for (const row of rows)
      if (family.has(row.ppid) && !family.has(row.pid)) {
        family.add(row.pid);
        grown = true;
      }
  }
  return rows.filter((row) => family.has(row.pid)).reduce((sum, row) => sum + row.rss * 1024, 0);
}

async function listen(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  return {server, origin: `http://127.0.0.1:${address.port}`};
}

const contentType = (name: string) =>
  name.endsWith('.js')
    ? 'text/javascript'
    : name.endsWith('.html')
      ? 'text/html'
      : name.endsWith('.json')
        ? 'application/json'
        : name.endsWith('.yml')
          ? 'text/yaml'
          : 'application/octet-stream';

test(
  'builds a Tekona work in a browser worker and recognizes only the chosen pose by class order',
  {timeout: 300_000},
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'dsl4-tekona-poc-chromium-'));
    const materials = await loadTekonaPocMaterials({baseSb3Bytes: await releaseBase()});
    // The player page the workshop already hosts: Packager output of a default work.
    const defaultWork = await createBuildWorkSb3(materials)({suitorId: 'sato', mode: 'full'});
    const packager = new TurboWarpPackager.Packager();
    packager.project = await TurboWarpPackager.loadProject(defaultWork);
    excludeEmbeddedProjectExtensionsFromPackagerPreload(packager);
    packager.options.autoplay = true;
    packager.options.app.title = 'Tekona PoC player';
    const packaged = Buffer.from((await packager.package()).data).toString('utf8');
    // The page script of the workshop UI goes after the player's own scripts.
    const end = packaged.lastIndexOf('</body>');
    const playerHtml = `${packaged.slice(0, end)}<script type="module" src="/poc/harness.js"></script>${packaged.slice(end)}`;
    await bundleExample(path.join(directory, 'poc'));

    const files = new Map<string, {body: Uint8Array | string; type: string}>([
      ['/player.html', {body: playerHtml, type: 'text/html'}],
      ['/materials/base.sb3', {body: materials.baseSb3Bytes, type: 'application/octet-stream'}],
      ['/materials/story.k4.yml', {body: materials.storyText, type: 'text/yaml'}],
      [
        '/materials/suitors.json',
        {body: JSON.stringify({suitors: materials.suitors}), type: 'application/json'},
      ],
      ['/materials/runtime.js', {body: materials.runtimeExtensionSource, type: 'text/javascript'}],
      ['/materials/kime.png', {body: solidPng(720, 720, [235, 90, 40]), type: 'image/png'}],
      [
        '/materials/config.json',
        {
          type: 'application/json',
          body: JSON.stringify({
            baseSb3: '/materials/base.sb3',
            story: '/materials/story.k4.yml',
            storyPath: materials.storyPath,
            suitors: '/materials/suitors.json',
            runtime: '/materials/runtime.js',
          }),
        },
      ],
    ]);
    // Optionally measure the real story too: TEKONA_POC_STORY_DIR is samples-tekona's
    // stories/tekona, TEKONA_POC_BASE_SB3 its tekona-workshop-4.0.sb3.
    const tekonaStory = process.env.TEKONA_POC_STORY_DIR;
    const tekonaBase = process.env.TEKONA_POC_BASE_SB3;
    if (tekonaStory && tekonaBase) {
      const storyFiles = [
        'assets/opening/moon-approach.mp4',
        'assets/dialogue/next-a.svg',
        'assets/dialogue/next-b.svg',
      ];
      for (const name of storyFiles)
        files.set(`/tekona/${name}`, {
          body: await readFile(path.join(tekonaStory, name)),
          type: 'application/octet-stream',
        });
      files.set('/tekona/base.sb3', {
        body: await readFile(tekonaBase),
        type: 'application/octet-stream',
      });
      files.set('/tekona/tekona.k4.yml', {
        body: await readFile(path.join(tekonaStory, 'tekona.k4.yml')),
        type: 'text/yaml',
      });
      files.set('/tekona/suitors.json', {
        type: 'application/json',
        body: JSON.stringify({
          suitors: [{id: 'sato', sprite: 'Sato', kimeAsset: 'sato-kime', sceneIds: ['sato']}],
        }),
      });
      files.set('/tekona/config.json', {
        type: 'application/json',
        body: JSON.stringify({
          baseSb3: '/tekona/base.sb3',
          story: '/tekona/tekona.k4.yml',
          storyPath: 'tekona.k4.yml',
          suitors: '/tekona/suitors.json',
          runtime: '/materials/runtime.js',
          files: Object.fromEntries(storyFiles.map((name) => [name, `/tekona/${name}`])),
        }),
      });
    }
    for (const name of ['harness.js', 'worker.js'])
      files.set(`/poc/${name}`, {
        body: await readFile(path.join(directory, 'poc', name)),
        type: 'text/javascript',
      });
    const app = await listen((request, response) => {
      const file = files.get(new URL(request.url ?? '/', 'http://localhost').pathname);
      if (!file) return void response.writeHead(404).end();
      response.writeHead(200, {'content-type': file.type, 'cache-control': 'no-store'});
      response.end(file.body);
    });

    // The model lives on another HTTPS origin, as a Teachable Machine share link does, and allows
    // CORS. Its weights wait for the test, so the story is seen waiting for the pose.
    let releaseWeights = () => {};
    const weightsReleased = new Promise<void>((resolve) => {
      releaseWeights = resolve;
    });
    const modelOrigin = 'https://models.tekona-poc.test';
    const modelUrl = `${modelOrigin}/sato/`;
    const models = twoClassPoseModel(modelUrl);
    const modelRequests: string[] = [];

    // The Kamishibai site, which works load PoseNet and the TM runtime from, served from packages.
    const site = new Map<string, Uint8Array>();
    for (const file of createDsl4PoseNetRemoteDescriptor().files)
      site.set(
        `${dsl4PoseNetRemoteBaseUrl}sha256-${file.sha256}`,
        await readFile(
          require.resolve(`@kubohiroya/turbowarp-teachable-machine/posenet-assets/${file.path}`),
        ),
      );
    const tmBase = dsl4TeachableMachineSiteBaseUrl(
      (await readDsl4TeachableMachineRuntimeSite()).version,
    );
    for (const file of dsl4TeachableMachineSiteFiles)
      site.set(`${tmBase}${file}`, await readDsl4TeachableMachineSiteFile(file));

    const browser = await chromium.launch({
      executablePath: chromeExecutable(),
      headless: true,
      args: [
        '--no-sandbox',
        '--enable-precise-memory-info',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        chromeMarker,
      ],
    });
    try {
      const context = await browser.newContext({viewport: {width: 900, height: 700}});
      await context.grantPermissions(['camera'], {origin: app.origin});
      const blocked: string[] = [];
      const siteRequests: string[] = [];
      await context.route('**/*', async (route) => {
        const url = route.request().url();
        if (url.startsWith(app.origin)) return route.continue();
        if (url.startsWith(modelOrigin)) {
          modelRequests.push(new URL(url).pathname);
          const file = models.get(url);
          if (!file)
            return route.fulfill({status: 404, headers: {'access-control-allow-origin': '*'}});
          if (url.endsWith('.bin')) await weightsReleased;
          return route.fulfill({
            status: 200,
            body: Buffer.from(file.body),
            headers: {'access-control-allow-origin': '*', 'content-type': file.type},
          });
        }
        const body = site.get(url.split('?')[0]!);
        siteRequests.push(`${body ? 'served' : 'missing'} ${url.slice(0, 120)}`);
        if (body)
          return route.fulfill({
            status: 200,
            body: Buffer.from(body),
            headers: {
              'access-control-allow-origin': '*',
              'content-type': contentType(url),
              'cross-origin-resource-policy': 'cross-origin',
            },
          });
        if (/^https?:/u.test(url)) blocked.push(url);
        return route.abort();
      });
      const page = await context.newPage();
      const errors: string[] = [];
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => {
        pageErrors.push(String(error));
        errors.push(String(error));
      });
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          errors.push(`console ${message.type()}: ${message.text().slice(0, 300)}`);
      });
      await page.goto(`${app.origin}/player.html`);
      await page
        .waitForFunction('Boolean(globalThis.tekonaPoc && globalThis.Scratch?.vm)', null, {
          timeout: 60_000,
        })
        .catch(async (error: unknown) => {
          const seen = await page.evaluate(
            '({poc: typeof globalThis.tekonaPoc, scratch: typeof globalThis.Scratch, vm: typeof globalThis.Scratch?.vm})',
          );
          throw new Error(`${String(error)} ${JSON.stringify({seen, errors, blocked})}`);
        });

      // Build: in a worker and on the page, with timings and the page heap.
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      const measure = async (config: string): Promise<Record<string, unknown>> => {
        // Sample the page heap and the resident memory of every Chrome process while it builds.
        const sample = async () => {
          const {metrics} = (await cdp.send('Performance.getMetrics')) as {
            metrics: {name: string; value: number}[];
          };
          return {
            heap: metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0,
            rss: chromeResidentBytes(),
          };
        };
        const baseline = await sample();
        const peak = {...baseline};
        let sampling = true;
        const sampler = (async () => {
          while (sampling) {
            const current = await sample();
            peak.heap = Math.max(peak.heap, current.heap);
            peak.rss = Math.max(peak.rss, current.rss);
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        })();
        try {
          return {
            ...((await page.evaluate(
              `globalThis.tekonaPoc.measure(${JSON.stringify(modelUrl)}, ${JSON.stringify(config)})`,
            )) as Record<string, unknown>),
            pageHeapPeakMiB: Math.round((peak.heap - baseline.heap) / 2 ** 20),
            chromeRssPeakMiB: Math.round((peak.rss - baseline.rss) / 2 ** 20),
            chromeRssBaselineMiB: Math.round(baseline.rss / 2 ** 20),
          };
        } finally {
          sampling = false;
          await sampler;
        }
      };
      const measured = await measure('/materials/config.json');
      console.log('tekona-poc measurements', JSON.stringify(measured));
      for (const key of ['workerScene', 'workerFull', 'pageScene', 'pageFull'])
        assert(Number(measured[key]) < 15_000, `${key}: ${measured[key]} ms`);
      assert.equal(measured.cancelled, 'AbortError');
      assert(Number(measured.cancelMs) < 1_000);
      assert.equal(measured.notPng, 'not-png');
      assert.match(String(measured.badStory), /^K4-/u);
      assert(Number(measured.badStoryDiagnostics) > 0, JSON.stringify(measured));
      assert.equal(typeof measured.badStoryStage, 'string');
      if (files.has('/tekona/config.json'))
        console.log('tekona-poc real story', JSON.stringify(await measure('/tekona/config.json')));

      // Hand the work to the player on the same page and play it.
      await page.evaluate(`globalThis.tekonaPoc.buildAndPlay(${JSON.stringify(modelUrl)}, 'full')`);
      const reporter = (name: string) =>
        `globalThis.Scratch.vm.runtime._primitives['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__${name}']({}, {})`;
      const state = () =>
        page.evaluate(
          `({scene: ${reporter('currentSceneIdReporter')}, action: ${reporter('currentActionPathReporter')}, pose: ${reporter('posePhaseReporter')}, poseName: ${reporter('poseNameReporter')}, error: ${reporter('lastErrorReporter')}})`,
        ) as Promise<Record<string, string>>;
      const kimeCostumes = await page.evaluate(
        `globalThis.Scratch.vm.runtime.getSpriteTargetByName('Sato').getCostumes().map((c) => c.name)`,
      );
      assert.deepEqual(kimeCostumes, ['kime', 'rejected', 'stand', 'kime-ws']);
      await page.waitForSelector('[data-dsl4-title-action=start]', {
        state: 'visible',
        timeout: 30_000,
      });
      await page.click('[data-dsl4-title-action=start]');
      const advanceUntil = async (expression: string | (() => boolean), label: string) => {
        for (let attempt = 0; attempt < 40; attempt += 1) {
          if (typeof expression === 'function' ? expression() : await page.evaluate(expression))
            return;
          await page.keyboard.press('Enter');
          await page.waitForTimeout(400);
        }
        throw new Error(`${label}: ${JSON.stringify(await state())}`);
      };
      // Through the opening and the narration of Sato's scene, up to the kime pose.
      // Through the opening up to Sato's scene, which reads the model from its share link.
      await advanceUntil(() => modelRequests.includes('/sato/model.json'), 'kime pose');
      // The scene prefetches the model as it starts; let the narration end without a key press.
      await page.waitForTimeout(2_000);
      const waiting = await state();
      await page.waitForTimeout(3_000);
      const stillWaiting = await state();
      assert.equal(stillWaiting.scene, 'sato', JSON.stringify(stillWaiting));
      assert.equal(stillWaiting.action, waiting.action, JSON.stringify({waiting, stillWaiting}));
      assert.notEqual(stillWaiting.pose, 'completed', JSON.stringify(stillWaiting));
      // Record every change of scene, action and pose from inside the page from here on.
      await page.evaluate(`(() => {
        const trail = (globalThis.tekonaTrail = []);
        const read = () => JSON.stringify({scene: ${reporter('currentSceneIdReporter')}, action: ${reporter('currentActionPathReporter')}, pose: ${reporter('posePhaseReporter')}, poseName: ${reporter('poseNameReporter')}, story: ${reporter('storyStatusReporter')}});
        setInterval(() => { const now = read(); if (trail.at(-1) !== now) trail.push(now); }, 20);
      })()`);
      releaseWeights();
      // Sato recognizes kime with the two-class model. The refusal that follows waits for no pose,
      // and Kokufu's scene recognizes nothing, so the story ends with key presses alone.
      await advanceUntil(
        `${reporter('storyStatusReporter')} === 'finished'`,
        'the end of the story',
      );
      const trail = ((await page.evaluate('globalThis.tekonaTrail')) as string[]).map(
        (entry) => JSON.parse(entry) as Record<string, string>,
      );
      console.log('tekona-poc playback', JSON.stringify({waiting, trail, modelRequests}));
      // The pose reporters keep the last pose after it completes; a pose is awaited only while
      // it is waiting or charging.
      const awaited = trail
        .filter((entry) => entry.pose === 'waiting' || entry.pose === 'charging')
        .map((entry) => `${entry.scene}:${entry.poseName}`);
      assert.deepEqual([...new Set(awaited)], ['sato:kime'], JSON.stringify(trail));
      assert(
        trail.some((entry) => entry.scene === 'sato' && entry.pose === 'completed'),
        JSON.stringify(trail),
      );
      assert(trail.some((entry) => entry.scene === 'kokufu'));
      // Only the chosen suitor's model is read; the other suitor's placeholder link never is.
      assert.deepEqual(
        [...new Set(modelRequests)],
        ['/sato/model.json', '/sato/metadata.json', '/sato/model.weights.bin'],
      );
      assert.equal(blocked.filter((url) => url.includes('placeholder')).length, 0);
      assert.deepEqual(pageErrors, []);
    } finally {
      await browser.close();
      await Promise.all(
        [app.server].map((server) => new Promise((resolve) => server.close(resolve))),
      );
      await rm(directory, {recursive: true, force: true});
    }
  },
);
