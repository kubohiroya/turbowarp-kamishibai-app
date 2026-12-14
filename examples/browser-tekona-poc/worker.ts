/**
 * Web Worker で `buildWorkSb3` を動かす。生成中も画面が固まらず、`worker.terminate()` で即座に止まる。
 *
 * 受け取る: {materials: WorkSb3Materials, request: BuildWorkSb3Request（signal なし）}
 * 返す: {ok: true, bytes, milliseconds} または {ok: false, name, code, message}
 */
import {createBuildWorkSb3} from './build-work-sb3.ts';
import type {BuildWorkSb3Request, WorkSb3Materials} from './build-work-sb3.ts';

interface WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = async (event) => {
  const {materials, request} = event.data as {
    materials: WorkSb3Materials;
    request: Omit<BuildWorkSb3Request, 'signal'>;
  };
  const started = performance.now();
  try {
    const bytes = await createBuildWorkSb3(materials)(request);
    scope.postMessage({ok: true, bytes, milliseconds: performance.now() - started}, [bytes.buffer]);
  } catch (error) {
    const failure = error as {name?: string; code?: string; message?: string};
    scope.postMessage({
      ok: false,
      name: failure.name ?? 'Error',
      code: failure.code ?? null,
      message: failure.message ?? String(error),
    });
  }
};
