/** Own one recording for the lifetime of a speech action, including late preparations. */
export async function withDsl4LocalizedNarration<T>({
  signal,
  createPlayback,
  speak,
  onError,
}: {
  signal: AbortSignal;
  createPlayback: (signal: AbortSignal) => Promise<
    | {
        play(options: {signal: AbortSignal}): Promise<unknown>;
        dispose(): void;
      }
    | undefined
  >;
  speak: () => Promise<T>;
  onError: (error: unknown) => void;
}): Promise<T> {
  const controller = new AbortController();
  let playback: Awaited<ReturnType<typeof createPlayback>>;
  function dispose() {
    const active = playback;
    playback = undefined;
    try {
      active?.dispose();
    } catch (error) {
      onError(error);
    }
  }
  function close() {
    controller.abort();
    dispose();
  }
  signal.addEventListener('abort', close, {once: true});
  if (signal.aborted) close();
  if (!controller.signal.aborted) {
    void Promise.resolve()
      .then(() => (controller.signal.aborted ? undefined : createPlayback(controller.signal)))
      .then(async (prepared) => {
        playback = prepared;
        if (controller.signal.aborted) {
          dispose();
          return;
        }
        await playback?.play({signal: controller.signal});
      })
      .catch((error) => {
        if (!controller.signal.aborted) onError(error);
        dispose();
      });
  }
  try {
    return await speak();
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}
