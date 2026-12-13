const doubleTapInterval = 320;
const tapMotionLimit = 16;
const doubleTapMotionLimit = 32;
const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const;

interface TouchPointer {
  readonly clientX?: unknown;
  readonly clientY?: unknown;
  readonly pointerId?: unknown;
  readonly pointerType?: unknown;
  readonly timeStamp?: unknown;
}

function touchPoint(event: TouchPointer) {
  const {clientX: x, clientY: y, pointerId: id, timeStamp: time} = event;
  if (
    (event.pointerType !== 'touch' && event.pointerType !== 'mouse') ||
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof id !== 'number' ||
    typeof time !== 'number' ||
    ![x, y, id, time].every(Number.isFinite)
  ) {
    return undefined;
  }
  return {x, y, id, time, pointerType: event.pointerType};
}

function distance(a: {x: number; y: number}, b: {x: number; y: number}) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function attachDsl4StageEdgeDoubleTap(
  stage: Partial<HTMLElement>,
  canStart: (event: PointerEvent) => boolean,
  keyboardTarget: () => Pick<EventTarget, 'dispatchEvent'> | undefined,
) {
  const view = stage.ownerDocument?.defaultView;
  if (!view || typeof stage.getBoundingClientRect !== 'function') return undefined;
  const element = stage as HTMLElement;
  const KeyboardEvent = (view as Window & typeof globalThis).KeyboardEvent;
  if (typeof KeyboardEvent !== 'function') return undefined;
  const stageView = view;

  function edgePoint(event: TouchPointer) {
    const point = touchPoint(event);
    if (!point) return undefined;
    const rect = element.getBoundingClientRect();
    const left = Math.max(rect.left, 0);
    const right = Math.min(rect.right, stageView.innerWidth);
    const top = Math.max(rect.top, 0);
    const bottom = Math.min(rect.bottom, stageView.innerHeight);
    const distances = [point.x - left, right - point.x, point.y - top, bottom - point.y];
    const closest = Math.min(...distances);
    const edgeWidth = Math.min(32, Math.min(right - left, bottom - top) * 0.1);
    const code = arrows[distances.indexOf(closest)];
    if (!code || closest < 0 || edgeWidth <= 0 || closest > edgeWidth) return undefined;
    return {...point, code};
  }

  type EdgePoint = NonNullable<ReturnType<typeof edgePoint>>;
  let start: EdgePoint | undefined;
  let pending:
    {point: EdgePoint; single: () => void; timer: ReturnType<typeof setTimeout>} | undefined;

  function settleSingle(run: boolean) {
    if (!pending) return;
    const {timer, single} = pending;
    pending = undefined;
    clearTimeout(timer);
    if (run) single();
  }

  function reset() {
    start = undefined;
    settleSingle(false);
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType !== 'touch' && event.pointerType !== 'mouse') return;
    if (!event.isPrimary) {
      reset();
      return;
    }
    start = canStart(event) ? edgePoint(event) : undefined;
  }

  function onPointerMove(event: PointerEvent) {
    const point = touchPoint(event);
    if (start && point?.id === start.id && distance(start, point) > tapMotionLimit) {
      start = undefined;
    }
  }

  function release(event: TouchPointer, single: () => void) {
    const down = start;
    start = undefined;
    const up = edgePoint(event);
    if (
      !down ||
      !up ||
      up.id !== down.id ||
      up.code !== down.code ||
      up.time - down.time > doubleTapInterval ||
      distance(up, down) > tapMotionLimit
    ) {
      settleSingle(true);
      return false;
    }
    const previous = pending?.point;
    if (
      previous &&
      previous.pointerType === up.pointerType &&
      previous.code === up.code &&
      up.time - previous.time <= doubleTapInterval &&
      distance(up, previous) <= doubleTapMotionLimit
    ) {
      settleSingle(false);
      const target = keyboardTarget() ?? element;
      const init = {key: up.code, code: up.code, bubbles: true, cancelable: true, composed: true};
      target.dispatchEvent(new KeyboardEvent('keydown', init));
      target.dispatchEvent(new KeyboardEvent('keyup', init));
    } else {
      settleSingle(true);
      pending = {point: up, single, timer: setTimeout(() => settleSingle(true), doubleTapInterval)};
    }
    return true;
  }

  // Keep any stricter touch behavior already supplied by the host.
  const restoreTouchAction = view.getComputedStyle(element).touchAction === 'auto';
  const touchAction = element.style.touchAction;
  if (restoreTouchAction) element.style.touchAction = 'manipulation';
  element.addEventListener('pointerdown', onPointerDown, true);
  element.addEventListener('pointermove', onPointerMove, true);
  return {
    release,
    reset,
    detach() {
      reset();
      element.removeEventListener('pointerdown', onPointerDown, true);
      element.removeEventListener('pointermove', onPointerMove, true);
      if (restoreTouchAction && element.style.touchAction === 'manipulation') {
        element.style.touchAction = touchAction;
      }
    },
  };
}
