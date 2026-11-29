import assert from 'node:assert/strict';
import {test} from 'vitest';
import {deferred} from './helpers/async-test-helpers.ts';
import {withDsl4LocalizedNarration} from '../src/dsl4/platform/localized-narration.js';

test('stops the active recording on advance and disposes a recording prepared after cancellation', async () => {
  const controller = new AbortController();
  const speech = deferred<void>();
  const playing = deferred<AbortSignal>();
  let disposed = 0;
  const active = withDsl4LocalizedNarration({
    signal: controller.signal,
    speak: () => speech.promise,
    async createPlayback() {
      return {
        async play({signal}) {
          playing.resolve(signal);
        },
        dispose() {
          disposed += 1;
        },
      };
    },
    onError: (error) => assert.fail(String(error)),
  });
  const voiceSignal = await playing.promise;
  speech.resolve();
  await active;
  assert.equal(voiceSignal.aborted, true);
  assert.equal(disposed, 1);

  const late = deferred<{play(): Promise<void>; dispose(): void}>();
  const preparationStarted = deferred<void>();
  const disposedLate = deferred<void>();
  const cancelled = withDsl4LocalizedNarration({
    signal: controller.signal,
    async createPlayback() {
      preparationStarted.resolve();
      return late.promise;
    },
    speak: async () => {
      await preparationStarted.promise;
      controller.abort();
    },
    onError: (error) => assert.fail(String(error)),
  });
  await cancelled;
  late.resolve({
    async play() {
      assert.fail('stale voice played');
    },
    dispose() {
      disposedLate.resolve();
    },
  });
  await disposedLate.promise;
});

test('recording failure reports the problem while speech keeps its own completion', async () => {
  const speech = deferred<string>();
  const failure = deferred<unknown>();
  const error = new Error('Audio unavailable');
  const run = withDsl4LocalizedNarration({
    signal: new AbortController().signal,
    async createPlayback() {
      throw error;
    },
    speak: () => speech.promise,
    onError: failure.resolve,
  });
  assert.equal(await failure.promise, error);
  speech.resolve('advanced');
  assert.equal(await run, 'advanced');
});
