interface DimmableTarget {
  effects?: Record<string, number>;
  setEffect?(name: string, value: number): unknown;
}

/** What `recognition.feedback.dimOthers` declares, with its default filled in. */
export function readDsl4PoseDimOthers(feedback: unknown) {
  if (typeof feedback !== 'object' || feedback === null) return null;
  const {dimOthers} = feedback as {dimOthers?: {actors: readonly string[]; brightness?: number}};
  return dimOthers ? {actors: dimOthers.actors, brightness: dimOthers.brightness ?? -50} : null;
}

/**
 * Darken the listed actors, except the one whose pose is awaited, while a pose is awaited.
 *
 * It only follows pose events, so a story played without a camera never darkens anyone.
 */
export function createDsl4PoseDimOthers(options: {
  actors: readonly string[];
  /** Added to each actor's own brightness, which is given back afterwards. */
  brightness: number;
  resolveActor: (actorId: string) => unknown;
}) {
  const originals = new Map<DimmableTarget, number>();
  let awaited: string | null = null;

  function restore() {
    awaited = null;
    const entries = [...originals];
    originals.clear();
    for (const [target, brightness] of entries) {
      try {
        target.setEffect?.('brightness', brightness);
      } catch {
        // One actor that has gone away must not leave the others dark.
      }
    }
  }

  function dim(actorId: string) {
    if (awaited === actorId) return;
    restore();
    awaited = actorId;
    for (const actor of options.actors) {
      if (actor === actorId) continue;
      try {
        const target = options.resolveActor(actor) as DimmableTarget | null | undefined;
        if (typeof target?.setEffect !== 'function' || originals.has(target)) continue;
        const brightness = target.effects?.brightness ?? 0;
        originals.set(target, brightness);
        target.setEffect(
          'brightness',
          Math.max(-100, Math.min(100, brightness + options.brightness)),
        );
      } catch {
        // Darkening is presentation only and cannot stop the pose.
      }
    }
  }

  return Object.freeze({
    onPoseState(event: Readonly<Record<string, unknown>>) {
      if (event.phase === 'waiting' || event.phase === 'charging') dim(String(event.target));
      else restore();
    },
    /** The effects a save should keep: a play saved during a pose must not reopen dark. */
    readOwnEffects(target: unknown): Record<string, number> {
      const {effects} = target as DimmableTarget;
      const brightness = originals.get(target as DimmableTarget);
      return brightness === undefined ? {...effects} : {...effects, brightness};
    },
    dispose: restore,
  });
}
