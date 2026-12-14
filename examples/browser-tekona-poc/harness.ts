/**
 * 実測用のページスクリプト。Packager の再生ページに `<script type="module">` で足し、
 * `globalThis.tekonaPoc` から生成時間・ヒープ・中止・エラーを測り、作品を同じページのプレイヤーへ渡す。
 * 材料は同一オリジンの /materials/ に置く（test/e2e/dsl4-browser-tekona-poc-chromium.test.ts）。
 */
import {buildInPage, buildInWorker, handOffToPlayer, loadMaterials} from './main.ts';
import type {BuildWorkSb3Request, WorkSb3Materials} from './build-work-sb3.ts';
import type {WorkMaterialUrls} from './main.ts';
import type {WorkError} from './work-error.ts';

const workerUrl = new URL('./worker.js', import.meta.url);
const cached = new Map<string, Promise<WorkSb3Materials>>();

/** `config` は材料のURL（{@link WorkMaterialUrls}）を書いたJSON。 */
function materials(config = '/materials/config.json') {
  let loaded = cached.get(config);
  if (!loaded) {
    loaded = fetch(config)
      .then(async (response) => (await response.json()) as WorkMaterialUrls)
      .then(loadMaterials);
    cached.set(config, loaded);
  }
  return loaded;
}

async function kimePng() {
  return (await fetch('/materials/kime.png')).blob();
}

/** Run `work` and report its time. Memory is sampled from outside the page by the test. */
async function timed(work: () => Promise<Uint8Array>) {
  const started = performance.now();
  const bytes = await work();
  return {ms: Math.round(performance.now() - started), bytes};
}

async function failure(work: Promise<unknown>) {
  try {
    await work;
    return 'resolved';
  } catch (error) {
    const {code, name} = error as {code?: unknown; name?: string};
    return typeof code === 'string' ? code : (name ?? 'Error');
  }
}

async function measure(modelUrl: string, config?: string, suitorId = 'sato') {
  const loadStarted = performance.now();
  const loaded = await materials(config);
  const loadMs = Math.round(performance.now() - loadStarted);
  const png = await kimePng();
  const request = (mode: 'full' | 'scene'): BuildWorkSb3Request => ({
    suitorId,
    kimePng: png,
    modelUrl,
    mode,
  });
  // The first worker build includes starting the worker and compiling the bundle.
  const workerFirst = await timed(() => buildInWorker(loaded, request('scene'), workerUrl));
  const workerScene = await timed(() => buildInWorker(loaded, request('scene'), workerUrl));
  const workerFull = await timed(() => buildInWorker(loaded, request('full'), workerUrl));
  const pageScene = await timed(() => buildInPage(loaded, request('scene')));
  const pageFull = await timed(() => buildInPage(loaded, request('full')));

  const controller = new AbortController();
  const cancelling = failure(
    buildInWorker(loaded, {...request('full'), signal: controller.signal}, workerUrl),
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  const cancelStarted = performance.now();
  controller.abort();
  const cancelled = await cancelling;
  const cancelMs = Math.round(performance.now() - cancelStarted);

  const notPng = await failure(
    buildInWorker(loaded, {...request('scene'), kimePng: new Blob(['GIF89a'])}, workerUrl),
  );
  // A script error crosses the worker with its code, stage and located diagnostics.
  const badStoryError = await buildInWorker(
    {...loaded, storyText: loaded.storyText.replace(/Tekona\.show/gu, 'Nobody.show')},
    request('scene'),
    workerUrl,
  ).then(
    () => null,
    (error: unknown) => error as WorkError,
  );
  const badStory = badStoryError?.code ?? 'resolved';
  const badStoryDiagnostics = badStoryError?.diagnostics?.length ?? 0;
  const badStoryStage = badStoryError?.stage ?? null;
  return {
    loadMs,
    baseSb3Bytes: loaded.baseSb3Bytes.length,
    workerFirst: workerFirst.ms,
    workerScene: workerScene.ms,
    workerFull: workerFull.ms,
    pageScene: pageScene.ms,
    pageFull: pageFull.ms,
    outputBytes: workerFull.bytes.length,
    cancelled,
    cancelMs,
    notPng,
    badStory,
    badStoryStage,
    badStoryDiagnostics,
  };
}

async function buildAndPlay(modelUrl: string, mode: 'full' | 'scene') {
  const bytes = await buildInWorker(
    await materials(),
    {suitorId: 'sato', kimePng: await kimePng(), modelUrl, mode},
    workerUrl,
  );
  await handOffToPlayer(window, bytes);
}

Object.assign(globalThis, {tekonaPoc: {measure, buildAndPlay}});
