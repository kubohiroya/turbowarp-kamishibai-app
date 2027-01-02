import type {
  AssetManagerAudioPlayback,
  AssetManagerAudioPlaybackOptions,
  AssetManagerAudioPlayOptions,
  AssetManagerAudioStopOptions,
} from '@kubohiroya/turbowarp-asset-cache/composition';

const fadeTickMilliseconds = 16;

function cancelled() {
  const error = new Error('Audio playback was cancelled.');
  error.name = 'AbortError';
  return error;
}

/**
 * Play one decoded sound through a shared AudioContext, with the controls of an Asset Manager
 * playback.
 *
 * The position follows the clock, not the context. While the browser keeps the context suspended
 * the playback advances in silence and still ends on time, so a story that waits for a sound is
 * never held; when the context starts running, the sound is heard from where the story is.
 */
export function createDsl4WebAudioPlayback(
  source: Readonly<{context: AudioContext; destination: AudioNode; buffer: AudioBuffer}>,
  options: AssetManagerAudioPlaybackOptions = {},
  onPlayingChange: (playing: boolean) => void = () => {},
): AssetManagerAudioPlayback {
  const {context, buffer} = source;
  const output = context.createGain();
  output.connect(source.destination);
  let gain = options.gain ?? 1;
  let muted = options.muted ?? false;
  let playbackRate = options.playbackRate ?? 1;
  let loop = false;
  let fadeIn = options.fadeIn ?? 0;
  let fadeOut = options.fadeOut ?? 0;
  let position = 0;
  let playing = false;
  let disposed = false;
  let startedAt = 0;
  let fadeStartedAt = 0;
  let node: AudioBufferSourceNode | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended: Promise<void> = Promise.resolve();
  let settle: ((error?: Error) => void) | undefined;
  let detachAbort: (() => void) | undefined;
  let stopping: {from: number; startedAt: number; seconds: number; resolve: () => void} | null =
    null;

  const now = () => performance.now();
  const currentTime = () => {
    if (!playing) return position;
    const elapsed = position + ((now() - startedAt) / 1000) * playbackRate;
    if (loop && buffer.duration > 0) return elapsed % buffer.duration;
    return Math.min(elapsed, buffer.duration);
  };

  function envelope() {
    if (stopping) {
      const progress = (now() - stopping.startedAt) / (stopping.seconds * 1000);
      return stopping.from * Math.max(0, 1 - progress);
    }
    if (!playing) return 1;
    const rising = fadeIn > 0 ? Math.min(1, (now() - fadeStartedAt) / (fadeIn * 1000)) : 1;
    const remaining = (buffer.duration - currentTime()) / playbackRate;
    const falling = !loop && fadeOut > 0 ? Math.min(1, remaining / fadeOut) : 1;
    return Math.max(0, Math.min(rising, falling));
  }

  function writeGain() {
    output.gain.value = muted ? 0 : gain * envelope();
  }

  function stopNode() {
    const previous = node;
    node = null;
    if (!previous) return;
    previous.stop();
    previous.disconnect();
  }

  function syncNode() {
    stopNode();
    if (!playing || context.state !== 'running') return;
    const next = context.createBufferSource();
    next.buffer = buffer;
    next.loop = loop;
    next.playbackRate.value = playbackRate;
    next.connect(output);
    next.start(0, currentTime());
    node = next;
  }

  /** Freeze the position before a change to what it is measured with. */
  function rebase(nextPosition = currentTime()) {
    position = nextPosition;
    startedAt = now();
  }

  function finish(error?: Error) {
    const wasPlaying = playing;
    if (playing) rebase();
    playing = false;
    clearTimeout(timer);
    timer = undefined;
    stopNode();
    detachAbort?.();
    detachAbort = undefined;
    const pendingStop = stopping;
    stopping = null;
    const settleRun = settle;
    settle = undefined;
    settleRun?.(error);
    pendingStop?.resolve();
    if (wasPlaying) onPlayingChange(false);
  }

  function stopNow() {
    finish();
    position = 0;
    loop = false;
  }

  function tick() {
    clearTimeout(timer);
    timer = undefined;
    if (!playing) return;
    writeGain();
    if (stopping && now() - stopping.startedAt >= stopping.seconds * 1000) return stopNow();
    const remaining = ((buffer.duration - currentTime()) / playbackRate) * 1000;
    if (!loop && remaining <= 0) return finish();
    const fading =
      stopping !== null ||
      now() - fadeStartedAt < fadeIn * 1000 ||
      (!loop && fadeOut > 0 && remaining <= fadeOut * 1000);
    if (fading) timer = setTimeout(tick, fadeTickMilliseconds);
    else if (!loop) timer = setTimeout(tick, Math.max(1, remaining - fadeOut * 1000));
  }

  function requireActive() {
    if (disposed) throw new Error('Audio playback is disposed.');
  }

  context.addEventListener('statechange', syncNode);

  return Object.freeze({
    get ended() {
      return ended;
    },
    get currentTime() {
      return currentTime();
    },
    get paused() {
      return !playing;
    },
    get loop() {
      return loop;
    },
    get gain() {
      return gain;
    },
    get muted() {
      return muted;
    },
    get playbackRate() {
      return playbackRate;
    },
    async play(playOptions: AssetManagerAudioPlayOptions = {}) {
      requireActive();
      const {signal} = playOptions;
      if (signal?.aborted) throw cancelled();
      finish(cancelled());
      if (playOptions.restart || position >= buffer.duration) position = 0;
      loop = playOptions.loop ?? loop;
      gain = playOptions.gain ?? gain;
      fadeIn = playOptions.fadeIn ?? options.fadeIn ?? 0;
      fadeOut = playOptions.fadeOut ?? options.fadeOut ?? 0;
      ended = new Promise<void>((resolve, reject) => {
        settle = (error) => (error === undefined ? resolve() : reject(error));
      });
      // A caller that plays in the background does not observe a cancelled run.
      ended.catch(() => {});
      const onAbort = () => finish(cancelled());
      signal?.addEventListener('abort', onAbort, {once: true});
      detachAbort = () => signal?.removeEventListener('abort', onAbort);
      playing = true;
      startedAt = now();
      fadeStartedAt = startedAt;
      onPlayingChange(true);
      writeGain();
      syncNode();
      tick();
    },
    pause() {
      requireActive();
      finish();
    },
    stop(stopOptions: AssetManagerAudioStopOptions = {}) {
      requireActive();
      const {signal} = stopOptions;
      if (signal?.aborted) throw cancelled();
      const seconds = stopOptions.fadeOut ?? fadeOut;
      if (!playing || seconds === 0) {
        stopNow();
        return;
      }
      const from = envelope();
      stopping?.resolve();
      return new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          reject(cancelled());
          stopNow();
        };
        signal?.addEventListener('abort', onAbort, {once: true});
        stopping = {
          from,
          seconds,
          startedAt: now(),
          resolve: () => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          },
        };
        tick();
      });
    },
    async seek(seconds: number, signal?: AbortSignal) {
      requireActive();
      if (signal?.aborted) throw cancelled();
      if (!Number.isFinite(seconds) || seconds < 0)
        throw new TypeError('Audio seek time must be non-negative.');
      if (seconds > buffer.duration) throw new RangeError('Audio seek exceeds its duration.');
      rebase(seconds);
      syncNode();
      tick();
    },
    setGain(value: number) {
      requireActive();
      if (!Number.isFinite(value) || value < 0)
        throw new TypeError('Audio gain must be a finite non-negative number.');
      gain = value;
      writeGain();
    },
    setMuted(value: boolean) {
      requireActive();
      muted = value;
      writeGain();
    },
    setPlaybackRate(value: number) {
      requireActive();
      rebase();
      playbackRate = value;
      if (node) node.playbackRate.value = value;
      tick();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      context.removeEventListener('statechange', syncNode);
      finish();
      output.disconnect();
    },
  });
}
