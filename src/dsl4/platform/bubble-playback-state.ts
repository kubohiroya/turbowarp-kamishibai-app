import type {BubbleHandle} from '@kubohiroya/turbowarp-bubble/composition';

/** Keep every owned bubble in sync with both story and TurboWarp playback pauses. */
export function createDsl4BubblePlaybackState(options: {
  show(input: unknown): unknown;
  releaseAll(): unknown;
  runtime: unknown;
  onError(error: unknown): void;
}) {
  const runtime = (options.runtime ?? {}) as {
    on?(event: string, listener: () => void): unknown;
    removeListener?(event: string, listener: () => void): unknown;
    ioDevices?: {clock?: {_paused?: boolean}};
  };
  let storyPaused = false;
  let vmPaused = runtime.ioDevices?.clock?._paused === true;
  const paused = () => storyPaused || vmPaused;
  const active = new Set<{
    handle: BubbleHandle;
    mode: Parameters<BubbleHandle['setAnimationMode']>[0];
  }>();
  const sync = () =>
    Promise.all(
      [...active].map(({handle, mode}) => handle.setAnimationMode(paused() ? 'idle' : mode)),
    );
  const update = (source: 'story' | 'vm', value: boolean) => {
    const before = paused();
    if (source === 'story') storyPaused = value;
    else vmPaused = value;
    if (paused() !== before) void sync().catch(options.onError);
  };
  const onPaused = () => update('vm', true);
  const onUnpaused = () => update('vm', false);
  return {
    attach() {
      if (runtime.on && runtime.removeListener) {
        runtime.on('RUNTIME_PAUSED', onPaused);
        runtime.on('RUNTIME_UNPAUSED', onUnpaused);
      }
    },
    async show(input: unknown) {
      const request = input as {animationMode?: Parameters<BubbleHandle['setAnimationMode']>[0]};
      const mode = request.animationMode ?? 'talking';
      const initialMode = paused() ? 'idle' : mode;
      const handle = (await options.show({...request, animationMode: initialMode})) as BubbleHandle;
      const entry = {handle, mode};
      active.add(entry);
      // Loading an image can finish after the playback state has changed.
      const currentMode = paused() ? 'idle' : mode;
      if (currentMode !== initialMode) await handle.setAnimationMode(currentMode);
      return Object.freeze({
        ...handle,
        get animationMode() {
          return handle.animationMode;
        },
        setAnimationMode(next: Parameters<BubbleHandle['setAnimationMode']>[0]) {
          entry.mode = next;
          return handle.setAnimationMode(paused() ? 'idle' : next);
        },
        async close() {
          active.delete(entry);
          await handle.close();
        },
      });
    },
    releaseAll() {
      active.clear();
      return options.releaseAll();
    },
    onRuntimeEvent(event: Readonly<Record<string, unknown>>) {
      const details = (event.details ?? {}) as Record<string, unknown>;
      if (
        event.type === 'runtime.quiesce' ||
        event.type === 'navigation.pause' ||
        (event.type === 'navigation.reposition' && details.transient !== true)
      )
        update('story', true);
      else if (event.type === 'runtime.restore') update('story', details.status === 'paused');
      else if (event.type === 'navigation.advanceScene' && typeof details.paused === 'boolean')
        update('story', details.paused);
      else if (
        event.type === 'runtime.start' ||
        (event.type === 'runtime.resume' && details.transient !== true)
      )
        update('story', false);
    },
    dispose() {
      runtime.removeListener?.('RUNTIME_PAUSED', onPaused);
      runtime.removeListener?.('RUNTIME_UNPAUSED', onUnpaused);
      active.clear();
    },
  };
}
