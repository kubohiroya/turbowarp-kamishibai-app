import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {webcrypto} from 'node:crypto';
import {access, mkdtemp, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'vitest';
import {chromium} from 'playwright-core';

import {buildDsl4RuntimeComponent} from '../../dist/builder/dsl4-build.js';
import {excludeEmbeddedProjectExtensionsFromPackagerPreload} from '../../dist/builder/index.js';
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
  throw new Error('Set CHROME_BIN to run the audio autoplay regression');
}

/** A 16-bit mono tone. */
function tone(seconds: number) {
  const rate = 8000;
  const samples = Math.round(seconds * rate);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) {
    wav.writeInt16LE(
      Math.round(Math.sin((index * 440 * 2 * Math.PI) / rate) * 20000),
      44 + index * 2,
    );
  }
  return wav;
}

/**
 * WebKit's rules, which Chromium does not have: an audio element plays only shortly after a real
 * tap, and a context that the system stopped resumes only during one.
 */
const webKitAudioRules = `
  globalThis.refusedAudio = 0;
  globalThis.acceptedAudio = 0;
  let lastTap = -Infinity;
  for (const name of ['pointerup', 'click']) {
    addEventListener(name, (event) => { if (event.isTrusted) lastTap = performance.now(); }, true);
  }
  const recentTap = () => performance.now() - lastTap < 500;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (this instanceof HTMLAudioElement && !recentTap()) {
      globalThis.refusedAudio++;
      return Promise.reject(new DOMException('Not allowed in the current context.', 'NotAllowedError'));
    }
    globalThis.acceptedAudio++;
    return play.call(this);
  };
  const resume = AudioContext.prototype.resume;
  AudioContext.prototype.resume = function () {
    return globalThis.contextHeld && !recentTap() ? new Promise(() => {}) : resume.call(this);
  };
`;

test(
  'keeps a story playing and heard when the browser refuses its audio elements',
  {timeout: 120_000},
  async () => {
    const executablePath = await chromeExecutable();
    const projectDirectory = await mkdtemp(path.join(tmpdir(), 'dsl4-audio-autoplay-'));
    await writeFile(path.join(projectDirectory, 'chime.wav'), tone(0.5));
    await writeFile(path.join(projectDirectory, 'theme.wav'), tone(30));
    await writeFile(
      path.join(projectDirectory, 'story.k4.yml'),
      `kamishibai: '4.0'
assets:
  Theme: {kind: sound, file: theme.wav}
  Chime: {kind: sound, file: chime.wav}
scenes:
  opening:
    - wait: 2
    - bgm: Theme
    - sound: Chime
    - wait: 30
`,
    );
    const built = await buildDsl4RuntimeComponent({
      baseSb3Bytes: await buildReleaseBase(),
      projectRoot: projectDirectory,
      sourceManifest: {formatVersion: 1, mode: 'external', sourceId: 'main', path: 'story.k4.yml'},
      sourceFrontend,
      controlProfile: 'production',
      channel: 'bundled',
      maxSourceBytes: 64 * 1024,
      maxAssetFileBytes: 1024 * 1024,
      maxAssetFiles: 8,
      maxTotalAssetBytes: 2 * 1024 * 1024,
      subtleCrypto: webcrypto.subtle,
      replaceExisting: true,
    });
    const packager = new TurboWarpPackager.Packager();
    packager.project = await TurboWarpPackager.loadProject(Uint8Array.from(built.bytes));
    excludeEmbeddedProjectExtensionsFromPackagerPreload(packager);
    packager.options.autoplay = true;
    const html = (await packager.package()).data;
    const server = createServer((_request, response) => {
      response.writeHead(200, {'content-type': 'text/html'}).end(html);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert(address && typeof address === 'object');
    const browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});
    try {
      await Promise.all(
        (['accepted', 'refused', 'held'] as const).map(async (mode) => {
          const context = await browser.newContext({locale: 'ja-JP'});
          const page = await context.newPage();
          const errors: string[] = [];
          page.on('pageerror', (error) => errors.push(String(error)));
          if (mode !== 'accepted') await page.addInitScript(webKitAudioRules);
          await page.goto(`http://127.0.0.1:${address.port}/`);
          const start = page.locator('[data-dsl4-title-action=start]');
          await start.waitFor({timeout: 60_000});
          await page.evaluate(`(() => {
            const {audioContext, inputNode} = Scratch.vm.runtime.audioEngine;
            const analyser = audioContext.createAnalyser();
            inputNode.connect(analyser);
            globalThis.heard = () => {
              const samples = new Float32Array(analyser.fftSize);
              analyser.getFloatTimeDomainData(samples);
              return audioContext.state === 'running' && Math.max(...samples) > 0.01;
            };
          })()`);
          await start.click();
          if (mode === 'held') {
            // The tap is still starting the context; suspending it before that settles is undone.
            const state = 'Scratch.vm.runtime.audioEngine.audioContext.state';
            await page.waitForFunction(`${state} === 'running'`, null, {timeout: 5_000});
            await page.evaluate(`(async () => {
              globalThis.contextHeld = true;
              await Scratch.vm.runtime.audioEngine.audioContext.suspend();
            })()`);
            assert.equal(await page.evaluate(state), 'suspended');
          }
          // Reaching the last wait means that neither the BGM nor the awaited chime stopped it.
          await page.waitForFunction(
            `(() => { const report = Scratch.vm.runtime._primitives['kubohiroyakamishibai4_kubohiroyakamishibairuntime4__runtimeDiagnosticsReporter']; const d = JSON.parse(report({}, {})); return d.status === 'running' && d.runtime?.actionIndex === 3; })()`,
            null,
            {timeout: 15_000},
          );
          const notice = page.locator('[data-dsl4-audio-unlock]');
          if (mode === 'accepted') {
            assert.equal(await page.evaluate('heard()'), false, 'audio elements play as before');
          } else {
            assert.equal(await page.evaluate('refusedAudio'), 2);
          }
          if (mode === 'held') {
            await notice.waitFor({timeout: 5_000});
            assert.match((await notice.textContent()) ?? '', /タップして音を出す/u);
            assert.equal(await page.evaluate('heard()'), false);
            await page.mouse.click(5, 5);
          }
          if (mode !== 'accepted') await page.waitForFunction('heard()', null, {timeout: 5_000});
          assert.equal(await notice.count(), 0, 'nothing is asked while the sound is on');
          assert.deepEqual(errors, []);
          await context.close();
        }),
      );
    } finally {
      await browser.close();
      server.close();
    }
  },
);
