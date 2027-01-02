import assert from 'node:assert/strict';
import {afterEach, beforeEach, test, vi} from 'vitest';

import {
  supportsDsl4AudioAutoplayFallback,
  withDsl4AudioAutoplayFallback,
} from '../src/dsl4/platform/audio-autoplay-fallback.ts';

type Composition = Parameters<typeof withDsl4AudioAutoplayFallback>[0];
interface Voice {
  ended: Promise<void>;
  setGain(gain: number): void;
  stop(): void;
}
interface Playback {
  readonly ended: Promise<void>;
  readonly currentTime: number;
  readonly gain: number;
  readonly loop: boolean;
  readonly paused: boolean;
  play(options?: object): Promise<void>;
  pause(): void;
  stop(options?: object): void | Promise<void>;
  setGain(gain: number): void;
  setMuted(muted: boolean): void;
  dispose(): void;
}

/** An AudioContext that records what it is asked to play. */
class FakeContext extends EventTarget {
  state: string;
  destination = {};
  decoded: number[][] = [];
  sources: {offset: number; loop: boolean; stopped: boolean}[] = [];
  gains: {gain: {value: number}}[] = [];
  resumes = 0;
  allowResume = false;
  constructor(state: string) {
    super();
    this.state = state;
  }
  setState(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
  async resume() {
    this.resumes++;
    if (this.allowResume) this.setState('running');
  }
  async decodeAudioData(bytes: ArrayBuffer) {
    this.decoded.push([...new Uint8Array(bytes)]);
    return {duration: 4};
  }
  createGain() {
    const node = {gain: {value: 1}, connect() {}, disconnect() {}};
    this.gains.push(node);
    return node;
  }
  createBufferSource() {
    const record = {offset: -1, loop: false, stopped: false};
    this.sources.push(record);
    return {
      playbackRate: {value: 1},
      set loop(value: boolean) {
        record.loop = value;
      },
      connect() {},
      disconnect() {},
      start(_when: number, offset: number) {
        record.offset = offset;
      },
      stop() {
        record.stopped = true;
      },
    };
  }
}

function refusal() {
  return new Error('Failed to play', {cause: new DOMException('not allowed', 'NotAllowedError')});
}

async function setup({state = 'running', error = refusal() as Error | null} = {}) {
  const context = new FakeContext(state);
  const bytes = new Uint8Array([1, 2, 3]);
  const runtime = {
    audioEngine: {audioContext: context, inputNode: {}},
    targets: [
      {isStage: true, sprite: {name: 'Stage', sounds: [{name: 'Chords', asset: {data: bytes}}]}},
    ],
  };
  let nativeDisposed = 0;
  const playedSounds: unknown[] = [];
  const nativeVoice = {ended: Promise.resolve(), setGain() {}, stop() {}};
  const composition = {
    registerProjectAsset: async () => ({name: 'Theme', mimeType: 'audio/mpeg'}),
    releaseAsset() {},
    releaseAll() {},
    stopAllSounds() {},
    stopSound() {},
    isRegistered: () => true,
    getMimeType: () => 'audio/wav',
    playSound: async (name: string, options: object) => {
      playedSounds.push([name, options]);
      if (error) throw error;
    },
    registerEmbeddedAsset: async ({name}: {name: string}) => ({name, mimeType: 'audio/wav'}),
    createAudioVoice: async () => {
      if (error) throw error;
      return nativeVoice;
    },
    createAudioPlayback: async (_source: unknown, options: {gain?: number} = {}) => {
      const native = {
        ended: Promise.resolve(),
        currentTime: 0,
        paused: true,
        loop: false,
        gain: options.gain ?? 1,
        muted: false,
        playbackRate: 1,
        // The real element keeps the settings of a run the browser refused.
        play: async (playOptions: {gain?: number; loop?: boolean} = {}) => {
          native.gain = playOptions.gain ?? native.gain;
          native.loop = playOptions.loop ?? native.loop;
          if (error) throw error;
        },
        dispose: () => void nativeDisposed++,
      };
      return native;
    },
  } as unknown as Composition;
  const wrapped = withDsl4AudioAutoplayFallback(composition, runtime);
  for (const name of ['Embedded', 'First', 'Second', 'Charge', 'Chime']) {
    await wrapped.registerEmbeddedAsset({name, bytes: new Uint8Array([7, 8])});
  }
  return {
    bytes,
    context,
    nativeVoice,
    playedSounds,
    wrapped,
    nativeDisposals: () => nativeDisposed,
    voice: async (name = 'Theme') => (await wrapped.createAudioVoice!(name, {gain: 0.5})) as Voice,
    playback: async (source: object = {asset: 'Embedded'}) =>
      (await wrapped.createAudioPlayback!(source, {gain: 0.5})) as Playback,
    register: () =>
      wrapped.registerProjectAsset({name: 'Theme', locator: {kind: 'sound', name: 'Chords'}}),
  };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('needs a runtime AudioContext', () => {
  assert.equal(supportsDsl4AudioAutoplayFallback(undefined), false);
  assert.equal(supportsDsl4AudioAutoplayFallback({audioEngine: {}}), false);
  assert.equal(
    supportsDsl4AudioAutoplayFallback({audioEngine: {audioContext: new FakeContext('running')}}),
    true,
  );
});

test('leaves an accepted audio element alone', async () => {
  const {context, nativeVoice, voice} = await setup({error: null});
  assert.equal(await voice(), nativeVoice);
  assert.equal(context.decoded.length, 0);
});

test('reports an error that is not an autoplay refusal unchanged', async () => {
  const error = new Error('broken', {cause: new DOMException('bad', 'NotSupportedError')});
  const {context, voice, playback} = await setup({error});
  await assert.rejects(voice(), (actual) => actual === error);
  await assert.rejects((await playback()).play(), (actual) => actual === error);
  assert.equal(context.decoded.length, 0);
});

test('plays a refused BGM through the story AudioContext and ends it on time', async () => {
  const {bytes, context, register, voice} = await setup();
  await register();
  const playing = await voice();
  assert.deepEqual(context.decoded, [[1, 2, 3]]);
  assert.deepEqual([...bytes], [1, 2, 3], 'the project keeps its own bytes');
  assert.deepEqual(context.sources, [{offset: 0, loop: false, stopped: false}]);
  assert.equal(context.gains[0]?.gain.value, 0.5);
  playing.setGain(0.2);
  assert.equal(context.gains[0]?.gain.value, 0.2);
  await vi.advanceTimersByTimeAsync(4001);
  await playing.ended;
  assert.equal(context.sources[0]?.stopped, true);
  playing.setGain(1);
});

test('reports the refusal when the sound cannot be decoded', async () => {
  const {context, voice} = await setup();
  context.decodeAudioData = async () => {
    throw new Error('unsupported');
  };
  await assert.rejects(voice('Embedded'), /Failed to play/u);
});

test('keeps time in silence while the context is suspended, then is heard from there', async () => {
  const view = new EventTarget();
  vi.stubGlobal('window', view);
  const {context, voice} = await setup({state: 'suspended'});
  const playing = await voice('Embedded');
  assert.equal(context.sources.length, 0);
  assert.equal(context.resumes, 1);
  await vi.advanceTimersByTimeAsync(1500);
  context.allowResume = true;
  view.dispatchEvent(new Event('pointerup'));
  assert.equal(context.sources.length, 1);
  assert.equal(context.sources[0]?.offset, 1.5);
  view.dispatchEvent(new Event('pointerup'));
  assert.equal(context.resumes, 2, 'a running context needs no further interaction');
  playing.stop();
  await playing.ended;
  assert.equal(context.sources[0]?.stopped, true);
});

test('does not hold a story that waits for a sound nobody can hear', async () => {
  const {context, playback} = await setup({state: 'suspended'});
  const playing = await playback();
  await playing.play({loop: false, signal: new AbortController().signal});
  let ended = false;
  void playing.ended.then(() => (ended = true));
  await vi.advanceTimersByTimeAsync(3000);
  assert.equal(ended, false);
  await vi.advanceTimersByTimeAsync(1010);
  assert.equal(ended, true);
  assert.equal(context.sources.length, 0);
});

test('keeps the controls of a refused playback', async () => {
  const {context, nativeDisposals, playback} = await setup();
  const playing = await playback();
  await playing.play({loop: true, gain: 0.8});
  assert.deepEqual(context.decoded, [[7, 8]]);
  assert.equal(nativeDisposals(), 1);
  assert.equal(playing.loop, true);
  await vi.advanceTimersByTimeAsync(5000);
  assert.equal(playing.currentTime, 1, 'a loop wraps');
  playing.pause();
  assert.equal(playing.paused, true);
  await vi.advanceTimersByTimeAsync(5000);
  assert.equal(playing.currentTime, 1);
  await playing.play({fadeIn: 1});
  assert.equal(context.sources.at(-1)?.offset, 1);
  await vi.advanceTimersByTimeAsync(500);
  const gain = context.gains[0]!.gain;
  assert.ok(Math.abs(gain.value - 0.4) < 0.02);
  playing.setMuted(true);
  assert.equal(gain.value, 0);
  playing.setMuted(false);
  const stopped = playing.stop({fadeOut: 1});
  await vi.advanceTimersByTimeAsync(1100);
  await stopped;
  assert.equal(playing.paused, true);
  assert.equal(playing.currentTime, 0);
});

test('an abort stops the replacement and rejects its end', async () => {
  const {context, playback} = await setup();
  const playing = await playback();
  const controller = new AbortController();
  await playing.play({signal: controller.signal});
  controller.abort();
  await assert.rejects(playing.ended, {name: 'AbortError'});
  assert.equal(context.sources[0]?.stopped, true);
});

test('releases replacements with their asset and with the session', async () => {
  const {context, voice, wrapped} = await setup();
  const first = await voice('First');
  const second = await voice('Second');
  wrapped.releaseAsset('First');
  await first.ended;
  assert.deepEqual(
    context.sources.map(({stopped}) => stopped),
    [true, false],
  );
  wrapped.releaseAll();
  await second.ended;
  assert.equal(context.sources[1]?.stopped, true);
});

test('a playback disposed while its replacement is prepared never starts', async () => {
  const {context, playback} = await setup();
  const playing = await playback();
  const started = playing.play();
  playing.dispose();
  await assert.rejects(started, {name: 'AbortError'});
  assert.equal(context.sources.length, 0);
});

test('a direct URL keeps reporting the refusal', async () => {
  const {playback} = await setup();
  await assert.rejects(
    (await playback({url: 'https://example.com/a.mp3'})).play(),
    /Failed to play/u,
  );
});

test('plays a refused pose sound and stops it by name', async () => {
  const {context, wrapped} = await setup();
  let ended = false;
  const finished = Promise.resolve(wrapped.playSound('Charge', {untilDone: true})).then(
    () => (ended = true),
  );
  await vi.advanceTimersByTimeAsync(100);
  assert.equal(context.sources.length, 1);
  assert.equal(ended, false);
  wrapped.stopSound('Charge');
  await finished;
  assert.equal(context.sources[0]?.stopped, true);
});

test('a pose sound stopped while its replacement is prepared never starts', async () => {
  const {context, wrapped} = await setup();
  const finished = wrapped.playSound('Charge', {untilDone: true});
  wrapped.stopSound('Charge');
  await finished;
  assert.equal(context.sources.length, 0);
});

test('a background sound returns at once, and a project sound keeps its own path', async () => {
  const {context, playedSounds, register, wrapped} = await setup();
  await wrapped.playSound('Chime');
  await vi.advanceTimersByTimeAsync(10);
  assert.equal(context.sources.length, 1);
  await register();
  await assert.rejects(Promise.resolve(wrapped.playSound('Theme', {untilDone: false})));
  assert.deepEqual(playedSounds, [
    ['Chime', {untilDone: true}],
    ['Theme', {untilDone: false}],
  ]);
});
