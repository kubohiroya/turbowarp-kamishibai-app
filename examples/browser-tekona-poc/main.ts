/**
 * PoC のページ側。材料を取得し、Worker（既定）またはページ内で SB3 を生成し、
 * 保存（ダウンロード）または同じページの既存プレイヤー（Packager で作った再生ページ）へ渡す。
 *
 * 専用UI（#62）は、この `buildInWorker` を `buildWorkSb3` の実装として使える。
 */
import {createBuildWorkSb3} from './build-work-sb3.ts';
import type {BuildWorkSb3Request, WorkSb3Materials, WorkSuitor} from './build-work-sb3.ts';
import {restoreWorkError} from './work-error.ts';
import type {WorkErrorRecord} from './work-error.ts';

/** 材料の置き場所。すべて同一オリジン（またはCORSを許可したオリジン）から取得する。 */
export interface WorkMaterialUrls {
  readonly baseSb3: string;
  readonly story: string;
  readonly storyPath: string;
  readonly suitors: string;
  /** `.../browser/dsl4-narrative-playback-runtime-extension.js` を配信するURL。 */
  readonly runtime: string;
  /** 台本が `file:` で参照するファイル（台本からの相対パス → URL）。 */
  readonly files?: Readonly<Record<string, string>>;
}

async function fetchOk(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

export async function loadMaterials(urls: WorkMaterialUrls): Promise<WorkSb3Materials> {
  const bytes = async (url: string) => new Uint8Array(await (await fetchOk(url)).arrayBuffer());
  const [baseSb3Bytes, storyText, suitors, runtimeExtensionSource, files] = await Promise.all([
    bytes(urls.baseSb3),
    fetchOk(urls.story).then((response) => response.text()),
    fetchOk(urls.suitors).then(
      async (response) => ((await response.json()) as {suitors: WorkSuitor[]}).suitors,
    ),
    fetchOk(urls.runtime).then((response) => response.text()),
    Promise.all(
      Object.entries(urls.files ?? {}).map(async ([name, url]) => [name, await bytes(url)]),
    ).then((entries) => Object.fromEntries(entries) as Record<string, Uint8Array>),
  ]);
  return {
    baseSb3Bytes,
    storyText,
    storyPath: urls.storyPath,
    suitors,
    runtimeExtensionSource,
    files,
  };
}

/** 呼び出しのたびに Worker を1つ作る。signal で中止すると terminate して AbortError で終わる。 */
export function buildInWorker(
  materials: WorkSb3Materials,
  request: BuildWorkSb3Request,
  workerUrl: string | URL = new URL('./worker.js', import.meta.url),
) {
  const {signal, ...message} = request;
  return new Promise<Uint8Array>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('生成を中止しました', 'AbortError'));
      return;
    }
    const worker = new Worker(workerUrl, {type: 'module'});
    const abort = () => {
      worker.terminate();
      reject(new DOMException('生成を中止しました', 'AbortError'));
    };
    signal?.addEventListener('abort', abort, {once: true});
    worker.onmessage = (event: MessageEvent) => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      const data = event.data as
        {ok: true; bytes: Uint8Array} | {ok: false; error: WorkErrorRecord};
      if (data.ok) resolve(data.bytes);
      else reject(restoreWorkError(data.error));
    };
    const fail = (error: Error) => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      reject(error);
    };
    worker.onerror = (event) => fail(new Error(event.message || 'Worker を起動できません'));
    // 結果を構造化複製で受け取れなかったとき。
    worker.onmessageerror = () => fail(new Error('Worker の結果を受け取れません'));
    // kimePng の Blob は構造化複製でそのまま渡せる。材料はコピーされる（転送すると再利用できない）。
    worker.postMessage({materials, request: message});
  });
}

/** ページ内で生成する（Worker が使えないとき）。中止は各段の合間でだけ効く。 */
export function buildInPage(materials: WorkSb3Materials, request: BuildWorkSb3Request) {
  return createBuildWorkSb3(materials)(request);
}

/** 作品を .sb3 として保存させる。 */
export function saveSb3(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], {type: 'application/x.scratch.sb3'}),
  );
  const link = Object.assign(document.createElement('a'), {href: url, download: filename});
  link.click();
  // ダウンロードの開始を待ってから解放する。
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

interface PackagedPlayerWindow {
  Scratch?: {vm?: {loadProject(input: ArrayBuffer): Promise<void>; greenFlag(): void}};
}

/**
 * Packager で作った再生ページ（`globalThis.Scratch.vm` を持つ）へ、生成した作品をそのまま読ませる。
 * 同一オリジンの iframe なら `player = iframe.contentWindow`。読み込んだら緑の旗を押す。
 */
export async function handOffToPlayer(player: Window, bytes: Uint8Array) {
  const vm = (player as unknown as PackagedPlayerWindow).Scratch?.vm;
  if (!vm) throw new Error('再生ページの Scratch.vm が見つかりません');
  await vm.loadProject(bytes.slice().buffer);
  // 読み込みだけでは始まらない。緑の旗で紙芝居のタイトル画面を出す。
  vm.greenFlag();
}
