import type {ActorTouchCandidateSource} from '@kubohiroya/turbowarp-async-input/composition';

interface ChoiceRenderer {
  canvas: HTMLCanvasElement;
  pick(x: number, y: number, w?: number, h?: number, candidates?: number[]): number;
  getDrawableOrder(id: number): number;
}

interface ChoicePointerScope {
  readonly actors: readonly string[];
  readonly labelActors: readonly string[];
}

function drawableId(target: unknown) {
  if (typeof target !== 'object' || target === null || !('drawableID' in target)) return undefined;
  return typeof target.drawableID === 'number' && target.drawableID >= 0
    ? target.drawableID
    : undefined;
}

/** Resolve choice input through the existing hit shapes underneath localized text actors. */
export function createDsl4TurboWarpChoicePointer({
  renderer: candidate,
  targets,
  resolveActor,
}: {
  renderer: unknown;
  targets: () => readonly unknown[];
  resolveActor: (actorId: string) => unknown;
}) {
  const renderer = candidate as Partial<ChoiceRenderer> | undefined;
  if (
    typeof renderer?.pick !== 'function' ||
    typeof renderer.getDrawableOrder !== 'function' ||
    typeof renderer.canvas?.addEventListener !== 'function' ||
    typeof renderer.canvas.getBoundingClientRect !== 'function'
  )
    return undefined;
  const {canvas} = renderer as ChoiceRenderer;
  const pick = renderer.pick.bind(renderer);
  const getOrder = renderer.getDrawableOrder.bind(renderer);
  let current: ChoicePointerScope | undefined;
  const source: ActorTouchCandidateSource = {
    subscribeActorTouchCandidate(listener) {
      function onPointerDown(event: PointerEvent) {
        if (!current || event.button !== 0 || event.isPrimary === false) return;
        const {actors, labelActors} = current;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = ((event.clientX - rect.left) * canvas.clientWidth) / rect.width;
        const y = ((event.clientY - rect.top) * canvas.clientHeight) / rect.height;
        if (x < 0 || y < 0 || x >= canvas.clientWidth || y >= canvas.clientHeight) return;
        let hit = pick(x, y);
        const layers = new Set(
          labelActors
            .filter((actorId) => !actors.includes(actorId))
            .map((actorId) => drawableId(resolveActor(actorId))),
        );
        if (layers.has(hit)) {
          const drawables = targets()
            .map(drawableId)
            .filter((id): id is number => id !== undefined && !layers.has(id) && getOrder(id) >= 0)
            .sort((a, b) => getOrder(a) - getOrder(b));
          hit = pick(x, y, 1, 1, drawables);
        }
        if (hit < 0) return;
        const matches = actors.filter((actorId) => drawableId(resolveActor(actorId)) === hit);
        if (matches.length !== 1) return;
        listener({
          version: 1,
          actorId: matches[0]!,
          primaryButton: true,
          topmost: true,
          actorNameUnique: true,
          timestamp: event.timeStamp,
        });
      }
      // Story input settles before pointerup so the navigation adapter can consume that release.
      canvas.addEventListener('pointerdown', onPointerDown);
      return () => canvas.removeEventListener('pointerdown', onPointerDown);
    },
  };
  return {
    source,
    begin(scope: ChoicePointerScope) {
      current = scope;
      return () => {
        if (current === scope) current = undefined;
      };
    },
  };
}
