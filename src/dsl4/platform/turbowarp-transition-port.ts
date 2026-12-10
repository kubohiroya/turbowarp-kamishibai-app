import type {Dsl4PresentationEffectSurface} from './presentation-effect-port.js';

const maxTimeoutMilliseconds = 2_147_483_647;

const transitionEndpoints = Object.freeze({
  fadeOut: -100,
  fadeUp: 0,
  fadeToWhite: 100,
  fadeFromWhite: 0,
  reset: 0,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function transitionError(code: string, message: string) {
  const error = new Error(message);
  Object.defineProperty(error, 'code', {value: code});
  return error;
}

function abortError() {
  const error = transitionError('K4-TRANSITION-PORT-003', 'Stage transition was cancelled');
  error.name = 'AbortError';
  return error;
}

function defaultScheduler() {
  return Object.freeze({
    setTimeout(callback: () => void, milliseconds: number) {
      return setTimeout(callback, milliseconds);
    },
    clearTimeout(handle: ReturnType<typeof setTimeout>) {
      clearTimeout(handle);
    },
  });
}

function validateScheduler(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.setTimeout !== 'function' ||
    typeof value.clearTimeout !== 'function'
  ) {
    throw new TypeError('transition scheduler must provide setTimeout and clearTimeout');
  }
  return value as {
    setTimeout: (callback: () => void, milliseconds: number) => ReturnType<typeof setTimeout>;
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
  };
}

function validateContext(value: unknown) {
  const signal = isRecord(value) ? value.signal : null;
  if (
    !isRecord(signal) ||
    typeof signal.aborted !== 'boolean' ||
    typeof signal.addEventListener !== 'function' ||
    typeof signal.removeEventListener !== 'function'
  ) {
    throw transitionError(
      'K4-TRANSITION-PORT-001',
      'transition context must provide an AbortSignal',
    );
  }
  return signal as unknown as AbortSignal;
}

type TransitionEffect = keyof typeof transitionEndpoints;

function validatePayload(value: unknown) {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !['effect', 'seconds', 'layer', 'holdSeconds'].includes(key),
    ) ||
    typeof value.effect !== 'string' ||
    !Object.hasOwn(transitionEndpoints, value.effect) ||
    typeof value.seconds !== 'number' ||
    !Number.isFinite(value.seconds) ||
    value.seconds < 0 ||
    (value.layer !== undefined && value.layer !== 'overlay') ||
    (value.holdSeconds !== undefined &&
      (value.layer !== 'overlay' ||
        typeof value.holdSeconds !== 'number' ||
        !Number.isFinite(value.holdSeconds) ||
        value.holdSeconds < 0))
  ) {
    throw transitionError(
      'K4-TRANSITION-PORT-001',
      'transition must provide a supported effect and non-negative seconds',
    );
  }
  return value as unknown as {
    effect: TransitionEffect;
    seconds: number;
    layer?: 'overlay';
    holdSeconds?: number;
  };
}

type TransitionTiming = {scheduler?: unknown; now?: () => number; frameMilliseconds?: number};

function createTransitionTimeline(options: TransitionTiming) {
  const scheduler = validateScheduler(options.scheduler ?? defaultScheduler());
  const now = options.now ?? (() => performance.now());
  if (typeof now !== 'function') throw new TypeError('transition now must be a function');
  const frameMilliseconds = options.frameMilliseconds ?? 50;
  if (!Number.isFinite(frameMilliseconds) || frameMilliseconds <= 0) {
    throw new TypeError('transition frameMilliseconds must be positive');
  }
  let active: (() => void) | null = null;

  return {
    finish() {
      active?.();
    },
    run(
      seconds: number,
      holdSeconds: number,
      paint: (progress: number) => void,
      signal: AbortSignal,
    ) {
      const duration = seconds * 1000;
      const end = duration + holdSeconds * 1000;
      if (end === 0) {
        paint(1);
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        const startedAt = now();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let settled = false;
        let holding = false;
        function settle(error?: unknown, commit = true) {
          if (settled) return;
          settled = true;
          if (timer !== undefined) scheduler.clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          if (active === finish) active = null;
          try {
            if (commit && !holding) paint(1);
          } catch (failure) {
            reject(failure);
            return;
          }
          if (error === undefined) resolve();
          else reject(error);
        }
        const finish = () => settle();
        const abort = () => settle(abortError());
        const tick = () => {
          if (settled) return;
          const elapsed = Math.max(0, now() - startedAt);
          if (elapsed >= end) {
            finish();
            return;
          }
          try {
            if (!holding) paint(duration === 0 ? 1 : Math.min(1, elapsed / duration));
            holding = elapsed >= duration;
            timer = scheduler.setTimeout(
              tick,
              holding
                ? Math.min(maxTimeoutMilliseconds, end - elapsed)
                : Math.min(frameMilliseconds, duration - elapsed),
            );
          } catch (error) {
            settle(error, false);
          }
        };
        active = finish;
        signal.addEventListener('abort', abort, {once: true});
        if (signal.aborted) abort();
        else if (duration === 0) tick();
        else {
          try {
            timer = scheduler.setTimeout(tick, Math.min(frameMilliseconds, duration));
          } catch (error) {
            settle(error, false);
          }
        }
      });
    },
  };
}

/**
 * Render the DSL 3.2 brightness transitions through one TurboWarp Stage target.
 * Cancellation commits the named effect endpoint synchronously before rejecting, matching the
 * rehearsal skip behavior of the 3.2 runtime.
 */
export function createDsl4TurboWarpTransitionPort(options: {
  /** Injected `@kubohiroya/turbowarp-runtime-adapter` adapter. */
  runtimeHost: unknown;
  scheduler?: unknown;
  now?: () => number;
  frameMilliseconds?: number;
}) {
  if (!isRecord(options)) throw new TypeError('transition port options must be an object');
  const runtimeHost = options.runtimeHost;
  if (!isRecord(runtimeHost) || typeof runtimeHost.getStageTarget !== 'function') {
    throw new TypeError('transition port requires an injected TurboWarp runtime host');
  }
  const stageCandidate = runtimeHost.getStageTarget();
  if (
    !isRecord(stageCandidate) ||
    stageCandidate.isStage !== true ||
    typeof stageCandidate.setEffect !== 'function'
  ) {
    throw transitionError('K4-TRANSITION-PORT-002', 'TurboWarp Stage target is unavailable');
  }
  const stage = stageCandidate as Record<string, unknown> & {
    setEffect: (effect: string, value: number) => void;
  };
  const timeline = createTransitionTimeline(options);
  let disposed = false;

  function currentBrightness() {
    const value = isRecord(stage.effects) ? stage.effects.brightness : 0;
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  return Object.freeze({
    transition(payload: unknown, context: unknown) {
      if (disposed) throw transitionError('K4-TRANSITION-PORT-004', 'transition port is disposed');
      const input = validatePayload(payload);
      const signal = validateContext(context);
      if (signal.aborted) throw abortError();
      if (input.layer === 'overlay') {
        throw transitionError('K4-PRESENTATION-EFFECT-002', 'Stage overlay is unavailable');
      }
      timeline.finish();
      const start = currentBrightness();
      const endpoint = transitionEndpoints[input.effect];
      return timeline.run(
        start === endpoint ? 0 : input.seconds,
        0,
        (progress) => stage.setEffect('brightness', start + (endpoint - start) * progress),
        signal,
      );
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      timeline.finish();
    },
  });
}

const overlayColors = {black: '#000000', white: '#ffffff'} as const;
export type Dsl4StageOverlayState = Readonly<{
  color: keyof typeof overlayColors;
  opacity: number;
}> | null;

function validateOverlayState(value: unknown): Dsl4StageOverlayState {
  if (value === undefined || value === null) return null;
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => key !== 'color' && key !== 'opacity') ||
    (value.color !== 'black' && value.color !== 'white') ||
    typeof value.opacity !== 'number' ||
    !Number.isFinite(value.opacity) ||
    value.opacity <= 0 ||
    value.opacity > 1
  ) {
    throw new TypeError('Invalid saved stage overlay');
  }
  return {color: value.color, opacity: value.opacity};
}

/** Retain one cover over the stage while its backdrop and actors change under it. */
export function createDsl4StageOverlayTransitionPort(
  options: TransitionTiming & {
    getSurface(): Dsl4PresentationEffectSurface | undefined;
  },
) {
  const timeline = createTransitionTimeline({frameMilliseconds: 16, ...options});
  let state: Dsl4StageOverlayState = null;
  let cover: ReturnType<NonNullable<Dsl4PresentationEffectSurface['createOverlay']>> | undefined;
  let disposed = false;

  function remove() {
    cover?.dispose();
    cover = undefined;
    state = null;
  }

  function paint(color: keyof typeof overlayColors, opacity: number) {
    if (opacity <= 0) {
      remove();
      return;
    }
    if (!cover || state?.color !== color) {
      const surface = options.getSurface();
      const next = surface?.createOverlay?.(overlayColors[color]);
      if (!next?.setOpacity) {
        next?.dispose();
        throw transitionError('K4-PRESENTATION-EFFECT-002', 'Stage overlay is unavailable');
      }
      try {
        next.setOpacity(opacity);
        remove();
      } catch (error) {
        next.dispose();
        throw error;
      }
      cover = next;
    } else {
      cover.setOpacity!(opacity);
    }
    state = {color, opacity};
  }

  function clear() {
    try {
      timeline.finish();
    } finally {
      remove();
    }
  }

  return Object.freeze({
    transition(payload: unknown, context: unknown) {
      if (disposed) throw transitionError('K4-TRANSITION-PORT-004', 'transition port is disposed');
      const input = validatePayload(payload);
      const signal = validateContext(context);
      if (signal.aborted) throw abortError();
      timeline.finish();
      const color =
        input.effect === 'reset'
          ? (state?.color ?? 'black')
          : input.effect === 'fadeToWhite' || input.effect === 'fadeFromWhite'
            ? 'white'
            : 'black';
      const endpoint = input.effect === 'fadeOut' || input.effect === 'fadeToWhite' ? 1 : 0;
      const start =
        state?.color === color
          ? state.opacity
          : input.effect === 'fadeUp' || input.effect === 'fadeFromWhite'
            ? 1
            : 0;
      if (input.seconds > 0) paint(color, start);
      return timeline.run(
        start === endpoint ? 0 : input.seconds,
        input.holdSeconds ?? 0,
        (progress) => paint(color, start + (endpoint - start) * progress),
        signal,
      );
    },
    capture: () => (state === null ? null : {...state}),
    validate: validateOverlayState,
    apply(saved: Dsl4StageOverlayState) {
      timeline.finish();
      if (saved) paint(saved.color, saved.opacity);
      else remove();
    },
    clear,
    dispose() {
      if (disposed) return;
      clear();
      disposed = true;
    },
  });
}
