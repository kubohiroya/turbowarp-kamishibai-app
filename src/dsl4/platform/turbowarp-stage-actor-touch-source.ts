import type {ActorTouchCandidateSource} from '@kubohiroya/turbowarp-async-input/composition';

type Sprite = {
  isStage?: boolean;
  isOriginal?: boolean;
  drawableID?: number;
  getName?: () => string;
  lookupVariableByNameAndType?: (name: string, type: string) => {value?: unknown} | null;
};

type Host = {
  renderer?: {canvas?: HTMLCanvasElement; pick?: (x: number, y: number) => number};
  targets?: Sprite[];
};

function actorName(target: Sprite) {
  const name = target.lookupVariableByNameAndType?.('actorName', '')?.value;
  if (typeof name === 'string' && name.length > 0) return name;
  return target.isOriginal === false ? undefined : target.getName?.();
}

/** Supply the standard canvas adapter without affecting headless or injected hosts. */
export function createDsl4TurboWarpStageActorTouchSource(
  runtime: unknown,
): ActorTouchCandidateSource | undefined {
  const host = runtime as Host | null | undefined;
  const renderer = host?.renderer;
  const canvas = renderer?.canvas;
  if (
    !canvas ||
    typeof canvas.addEventListener !== 'function' ||
    typeof canvas.removeEventListener !== 'function' ||
    typeof canvas.getBoundingClientRect !== 'function' ||
    typeof renderer.pick !== 'function'
  ) {
    return undefined;
  }

  return {
    subscribeActorTouchCandidate(listener) {
      const observe = (event: PointerEvent) => {
        if (!event.isPrimary || event.button !== 0) return;
        const bounds = canvas.getBoundingClientRect();
        const x = event.clientX - bounds.left;
        const y = event.clientY - bounds.top;
        if (
          !(x >= 0 && x < bounds.width && y >= 0 && y < bounds.height) ||
          canvas.clientWidth <= 0 ||
          canvas.clientHeight <= 0
        )
          return;
        const drawableID = renderer.pick!(
          (x * canvas.clientWidth) / bounds.width,
          (y * canvas.clientHeight) / bounds.height,
        );
        const sprites = (host?.targets ?? []).filter((target) => target.isStage === false);
        const picked = sprites.find((target) => target.drawableID === drawableID);
        const actorId = picked && actorName(picked);
        if (!actorId) return;
        listener({
          version: 1,
          actorId,
          primaryButton: true,
          topmost: true,
          actorNameUnique: sprites.filter((target) => actorName(target) === actorId).length === 1,
          timestamp: event.timeStamp,
        });
      };
      canvas.addEventListener('pointerdown', observe);
      return () => canvas.removeEventListener('pointerdown', observe);
    },
  };
}
