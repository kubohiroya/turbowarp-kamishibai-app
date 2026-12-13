import assert from 'node:assert/strict';
import {test} from 'vitest';
import {EventEmitter} from 'node:events';
import {createDsl4BubblePlaybackState} from '../src/dsl4/platform/bubble-playback-state.js';
import {deferred} from './helpers/async-test-helpers.ts';

test('a late bubble and queued reveal cannot restart the cue during a story pause', async () => {
  const ready = deferred();
  const runtime = new EventEmitter();
  const requests: Record<string, unknown>[] = [];
  const modes: unknown[] = [];
  let closed = false;
  const playback = createDsl4BubblePlaybackState({
    runtime,
    async show(input) {
      requests.push(input as Record<string, unknown>);
      await ready.promise;
      return {
        animationMode: 'awaiting-continue',
        async setAnimationMode(mode: unknown) {
          modes.push(mode);
        },
        async close() {
          closed = true;
        },
      };
    },
    releaseAll() {},
    onError(error) {
      throw error;
    },
  });
  playback.attach();
  const pending = playback.show({animationMode: 'awaiting-continue'});
  playback.onRuntimeEvent({type: 'navigation.pause'});
  ready.resolve();
  const bubble = await pending;
  assert.equal(requests[0]?.animationMode, 'awaiting-continue');
  assert.equal(
    modes.at(-1),
    'idle',
    'a show already in flight is stopped before its handle escapes',
  );
  await bubble.setAnimationMode('awaiting-continue');
  assert.equal(modes.at(-1), 'idle', 'a reveal finishing while paused must not blink');
  playback.onRuntimeEvent({type: 'runtime.resume', details: {transient: true}});
  assert.equal(modes.at(-1), 'idle');
  runtime.emit('RUNTIME_PAUSED');
  playback.onRuntimeEvent({type: 'runtime.resume'});
  assert.equal(modes.at(-1), 'idle', 'a story resume cannot override the VM pause');
  runtime.emit('RUNTIME_UNPAUSED');
  assert.equal(modes.at(-1), 'awaiting-continue');
  await bubble.close();
  assert(closed);
  const count = modes.length;
  playback.onRuntimeEvent({type: 'runtime.quiesce'});
  assert.equal(modes.length, count, 'closed bubbles are no longer controlled');
  const pausedBubble = await playback.show({animationMode: 'awaiting-continue'});
  assert.equal(requests[1]?.animationMode, 'idle');
  await pausedBubble.close();
  playback.dispose();
  assert.equal(runtime.listenerCount('RUNTIME_PAUSED'), 0);
  assert.equal(runtime.listenerCount('RUNTIME_UNPAUSED'), 0);
});
