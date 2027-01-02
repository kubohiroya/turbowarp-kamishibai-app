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

/** Resolve choice input through the existing hit shapes underneath choice labels. */
export function createDsl4TurboWarpChoicePointer({
  renderer: candidate,
  targets,
  resolveActor,
  resolveActors,
}: {
  renderer: unknown;
  targets: () => readonly unknown[];
  resolveActor: (actorId: string) => unknown;
  resolveActors?: (actorIds: readonly string[]) => readonly unknown[];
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

  /** The one candidate actor drawn topmost at a client point, seen through label overlays. */
  function candidateAt(scope: ChoicePointerScope, clientX: number, clientY: number) {
    const {actors, labelActors} = scope;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return undefined;
    const x = ((clientX - rect.left) * canvas.clientWidth) / rect.width;
    const y = ((clientY - rect.top) * canvas.clientHeight) / rect.height;
    if (x < 0 || y < 0 || x >= canvas.clientWidth || y >= canvas.clientHeight) return undefined;
    let hit = pick(x, y);
    const layers = new Set(
      resolveActors
        ? resolveActors(labelActors).map(drawableId)
        : labelActors.map((id) => drawableId(resolveActor(id))),
    );
    if (layers.has(hit)) {
      const drawables = targets()
        .map(drawableId)
        .filter((id): id is number => id !== undefined && !layers.has(id) && getOrder(id) >= 0)
        .sort((a, b) => getOrder(a) - getOrder(b));
      hit = pick(x, y, 1, 1, drawables);
    }
    if (hit < 0) return undefined;
    const candidates = resolveActors?.(actors);
    const matches = actors.filter(
      (id, index) => drawableId(candidates ? candidates[index] : resolveActor(id)) === hit,
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  /** Show the pointer cursor only while it rests on an actor that the current wait accepts. */
  function trackHover(scope: ChoicePointerScope) {
    const style = (canvas as Partial<HTMLCanvasElement>).style;
    if (!style) return () => {};
    const resting = style.cursor;
    function onPointerMove(event: PointerEvent) {
      if (current !== scope) return;
      style!.cursor =
        candidateAt(scope, event.clientX, event.clientY) === undefined ? resting : 'pointer';
    }
    function onPointerLeave() {
      style!.cursor = resting;
    }
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    return () => {
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      style.cursor = resting;
    };
  }

  const source: ActorTouchCandidateSource = {
    subscribeActorTouchCandidate(listener) {
      function onPointerDown(event: PointerEvent) {
        if (!current || event.button !== 0 || event.isPrimary === false) return;
        const actorId = candidateAt(current, event.clientX, event.clientY);
        if (actorId === undefined) return;
        listener({
          version: 1,
          actorId,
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
    begin({actors, labelActors}: ChoicePointerScope) {
      const accepted = new Set(actors);
      const scope = {actors, labelActors: labelActors.filter((id) => !accepted.has(id))};
      current = scope;
      const stopHover = trackHover(scope);
      return () => {
        stopHover();
        if (current === scope) current = undefined;
      };
    },
  };
}
