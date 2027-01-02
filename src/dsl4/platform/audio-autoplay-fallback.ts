import type {
  AssetManagerAudioPlayback,
  AssetManagerAudioPlaybackOptions,
  AssetManagerAudioPlayOptions,
} from '@kubohiroya/turbowarp-asset-cache/composition';
import {createDsl4AudioUnlock} from './audio-unlock.js';
import type {Dsl4CompositionMethod} from './composition-contract.js';
import {createDsl4WebAudioPlayback} from './web-audio-playback.js';

interface AudioComposition {
  releaseAsset: Dsl4CompositionMethod;
  releaseAll: Dsl4CompositionMethod;
  stopAllSounds: Dsl4CompositionMethod;
  playSound: Dsl4CompositionMethod;
  stopSound: Dsl4CompositionMethod;
  isRegistered: Dsl4CompositionMethod;
  getMimeType: Dsl4CompositionMethod;
  registerProjectAsset: Dsl4CompositionMethod;
  registerEmbeddedAsset: Dsl4CompositionMethod;
  createAudioVoice?: Dsl4CompositionMethod;
  createAudioPlayback?: Dsl4CompositionMethod;
}

interface ProjectSound {
  readonly name?: unknown;
  readonly assetId?: string;
  readonly asset?: {readonly data?: Uint8Array};
}

interface AudioRuntime {
  readonly audioEngine?: {readonly audioContext?: AudioContext; readonly inputNode?: AudioNode};
  readonly storage?: {get?(assetId: string): {readonly data?: Uint8Array} | null};
  readonly targets?: readonly {
    readonly isStage?: boolean;
    readonly sprite?: {readonly name?: string; readonly sounds?: readonly ProjectSound[]};
  }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Whether the browser refused an audio element because no interaction allowed it to play. */
function isAutoplayRefusal(error: unknown) {
  for (let cause = error, depth = 0; isRecord(cause) && depth < 5; cause = cause.cause, depth++) {
    if (cause.name === 'NotAllowedError') return true;
  }
  return false;
}

function cancelled() {
  const error = new Error('Audio playback was cancelled.');
  error.name = 'AbortError';
  return error;
}

/** Whether the runtime has the AudioContext this fallback plays through. */
export function supportsDsl4AudioAutoplayFallback(runtime: unknown) {
  const context = (runtime as AudioRuntime | undefined)?.audioEngine?.audioContext;
  return (
    typeof context?.decodeAudioData === 'function' && typeof context.addEventListener === 'function'
  );
}

/**
 * Keep a story playing when the browser refuses an audio element.
 *
 * Each BGM and sound effect is a new audio element, and WebKit on iPad refuses to play one that no
 * recent tap started. The Scratch AudioContext was unlocked by the tap that started the story and
 * stays so. A refused sound is therefore decoded and played there; an accepted one is untouched.
 */
export function withDsl4AudioAutoplayFallback<Composition extends AudioComposition>(
  composition: Composition,
  runtimeInput: unknown,
): Composition {
  const runtime = runtimeInput as AudioRuntime;
  const context = runtime.audioEngine!.audioContext!;
  const destination = runtime.audioEngine!.inputNode ?? context.destination;
  const unlock = createDsl4AudioUnlock(context);
  const projectSounds = new Map<string, {name: unknown; target?: unknown}>();
  /** Embedded sounds, as blobs so that the browser can keep the second copy out of memory. */
  const embeddedSounds = new Map<string, Blob>();
  const live = new Map<AssetManagerAudioPlayback, string>();
  /** The replacements `stopSound` stops; an explicit playback belongs to its own caller. */
  const stoppable = new Set<AssetManagerAudioPlayback>();
  const stopCounts = new Map<string, number>();
  let allStops = 0;
  const stopMark = (assetId: string) => `${allStops}:${stopCounts.get(assetId) ?? 0}`;

  async function readBytes(assetId: string) {
    const locator = projectSounds.get(assetId);
    if (locator) {
      const target = runtime.targets?.find((candidate) =>
        locator.target === undefined
          ? candidate.isStage === true
          : candidate.sprite?.name === locator.target,
      );
      const sound = target?.sprite?.sounds?.find(({name}) => name === locator.name);
      const stored = sound?.assetId ? runtime.storage?.get?.(sound.assetId) : undefined;
      return (sound?.asset ?? stored)?.data?.slice();
    }
    const embedded = embeddedSounds.get(assetId);
    return embedded && new Uint8Array(await embedded.arrayBuffer());
  }

  /** Prepare the replacement, or report the browser's own refusal when there is none. */
  async function createFallback(
    assetId: string,
    options: AssetManagerAudioPlaybackOptions,
    refusal: unknown,
  ) {
    let buffer: AudioBuffer;
    try {
      const bytes = await readBytes(assetId);
      if (!bytes) throw refusal;
      // These bytes are a copy: decoding takes the buffer away from its owner.
      buffer = await context.decodeAudioData(bytes.buffer as ArrayBuffer);
    } catch {
      throw refusal;
    }
    const playback = createDsl4WebAudioPlayback(
      {context, destination, buffer},
      options,
      unlock.setPlaying,
    );
    const tracked = Object.freeze(
      Object.defineProperties(
        {},
        {
          ...Object.getOwnPropertyDescriptors(playback),
          dispose: {
            enumerable: true,
            value: () => {
              live.delete(tracked);
              stoppable.delete(tracked);
              playback.dispose();
            },
          },
        },
      ),
    ) as AssetManagerAudioPlayback;
    live.set(tracked, assetId);
    return tracked;
  }

  function disposeLive(matches: (assetId: string) => boolean) {
    for (const [playback, assetId] of [...live]) if (matches(assetId)) playback.dispose();
  }

  function guard(
    assetId: string,
    native: AssetManagerAudioPlayback,
    options: AssetManagerAudioPlaybackOptions,
  ): AssetManagerAudioPlayback {
    let active = native;
    let disposed = false;
    let run = 0;
    return Object.freeze({
      get ended() {
        return active.ended;
      },
      get currentTime() {
        return active.currentTime;
      },
      get paused() {
        return active.paused;
      },
      get loop() {
        return active.loop;
      },
      get gain() {
        return active.gain;
      },
      get muted() {
        return active.muted;
      },
      get playbackRate() {
        return active.playbackRate;
      },
      async play(playOptions: AssetManagerAudioPlayOptions = {}) {
        const current = ++run;
        try {
          return await active.play(playOptions);
        } catch (error) {
          if (active !== native || !isAutoplayRefusal(error)) throw error;
          const {currentTime: position, loop} = native;
          const replacement = await createFallback(
            assetId,
            {
              ...options,
              gain: native.gain,
              muted: native.muted,
              playbackRate: native.playbackRate,
            },
            error,
          );
          if (disposed || current !== run || playOptions.signal?.aborted) {
            replacement.dispose();
            throw cancelled();
          }
          if (position > 0) await replacement.seek(position).catch(() => {});
          active = replacement;
          native.dispose();
          return replacement.play({...playOptions, loop});
        }
      },
      pause() {
        run++;
        active.pause();
      },
      stop(stopOptions?: Parameters<AssetManagerAudioPlayback['stop']>[0]) {
        run++;
        return active.stop(stopOptions);
      },
      seek: (seconds: number, signal?: AbortSignal) => active.seek(seconds, signal),
      setGain: (value: number) => active.setGain(value),
      setMuted: (value: boolean) => active.setMuted(value),
      setPlaybackRate: (value: number) => active.setPlaybackRate(value),
      dispose() {
        disposed = true;
        active.dispose();
      },
    });
  }

  /** Play a refused one-shot sound to its end, unless it is stopped while it is prepared. */
  async function playRefusedSound(assetId: string, mark: string, refusal: unknown) {
    const playback = await createFallback(assetId, {}, refusal);
    try {
      if (stopMark(assetId) !== mark) return;
      stoppable.add(playback);
      await playback.play();
      await playback.ended;
    } finally {
      playback.dispose();
    }
  }

  const {createAudioVoice, createAudioPlayback} = composition;
  return Object.freeze({
    ...composition,
    async registerProjectAsset(input: unknown) {
      const registration = await composition.registerProjectAsset(input);
      const {name, locator} = input as {name: string; locator?: {kind: string; name: unknown}};
      if (locator?.kind === 'sound') projectSounds.set(name, locator);
      return registration;
    },
    async registerEmbeddedAsset(input: unknown) {
      const registration = (await composition.registerEmbeddedAsset(input)) as {mimeType?: unknown};
      const {name, bytes} = input as {name: string; bytes: BlobPart};
      if (String(registration?.mimeType).startsWith('audio/')) {
        embeddedSounds.set(name, new Blob([bytes]));
      }
      return registration;
    },
    releaseAsset(name: unknown) {
      embeddedSounds.delete(String(name));
      projectSounds.delete(String(name));
      disposeLive((assetId) => assetId === name);
      return composition.releaseAsset(name);
    },
    releaseAll() {
      allStops++;
      projectSounds.clear();
      embeddedSounds.clear();
      disposeLive(() => true);
      unlock.dispose();
      return composition.releaseAll();
    },
    async playSound(name: string, options: {untilDone?: boolean} = {}) {
      // Project sounds already play through the AudioContext, and other names only report an error.
      if (
        projectSounds.has(name) ||
        !composition.isRegistered(name) ||
        !String(composition.getMimeType(name)).startsWith('audio/')
      ) {
        return composition.playSound(name, options);
      }
      const mark = stopMark(name);
      const finished = Promise.resolve(composition.playSound(name, {untilDone: true})).catch(
        (error: unknown) => {
          if (!isAutoplayRefusal(error)) throw error;
          return playRefusedSound(name, mark, error);
        },
      );
      if (options.untilDone) return finished;
      finished.catch((error: unknown) => console.error(error));
    },
    stopSound(name: string) {
      stopCounts.set(name, (stopCounts.get(name) ?? 0) + 1);
      for (const playback of [...stoppable]) if (live.get(playback) === name) playback.dispose();
      return composition.stopSound(name);
    },
    stopAllSounds() {
      allStops++;
      disposeLive(() => true);
      return composition.stopAllSounds();
    },
    ...(createAudioVoice === undefined
      ? {}
      : {
          async createAudioVoice(assetId: string, options: {gain?: number} = {}) {
            try {
              return await createAudioVoice(assetId, options);
            } catch (error) {
              if (!isAutoplayRefusal(error)) throw error;
              const playback = await createFallback(assetId, options, error);
              stoppable.add(playback);
              await playback.play();
              const {ended} = playback;
              void ended.then(
                () => playback.dispose(),
                () => playback.dispose(),
              );
              let active = true;
              return Object.freeze({
                ended,
                setGain(gain: number) {
                  if (active && !playback.paused) void playback.setGain(gain);
                },
                stop() {
                  active = false;
                  playback.dispose();
                },
              });
            }
          },
        }),
    ...(createAudioPlayback === undefined
      ? {}
      : {
          async createAudioPlayback(
            source: {asset?: string; url?: string},
            options: AssetManagerAudioPlaybackOptions = {},
          ) {
            const native = (await createAudioPlayback(
              source,
              options,
            )) as AssetManagerAudioPlayback;
            // A direct URL has no registered bytes to decode, so its refusal is reported as before.
            return source.asset === undefined ? native : guard(source.asset, native, options);
          },
        }),
  }) as Composition;
}
