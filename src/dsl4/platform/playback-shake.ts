const minimumAcceleration = 11; // m/s²
const minimumReversalInterval = 45;
const maximumShakeDuration = 650;
const quietAfterShake = 400;
const gravityTimeConstant = 300;
const standardGravity = 9.81;

type Vector = readonly [number, number, number];

function accelerationVector(sample: DeviceMotionEventAcceleration | null): Vector | undefined {
  if (!sample) return undefined;
  const {x, y, z} = sample;
  const finite = (value: number | null): value is number =>
    value !== null && Number.isFinite(value);
  if (!finite(x) && !finite(y) && !finite(z)) return undefined;
  return [finite(x) ? x : 0, finite(y) ? y : 0, finite(z) ? z : 0];
}

/** A sensor input scoped to the same playback state as the settings shortcut. */
export function createDsl4PlaybackShake({
  view,
  canOpen,
  onShake,
}: {
  view: Window;
  canOpen: () => boolean;
  onShake: () => void;
}) {
  const motionEvent = (
    view as Window & {
      DeviceMotionEvent?: typeof DeviceMotionEvent & {
        requestPermission?(): Promise<PermissionState>;
      };
    }
  ).DeviceMotionEvent;
  if (!view.isSecureContext || typeof motionEvent !== 'function') return undefined;

  const request = motionEvent.requestPermission;
  let permission: 'prompt' | 'pending' | 'granted' | 'denied' = request ? 'prompt' : 'granted';
  let playing = false;
  let listening = false;
  let gravity: {vector: Vector; time: number} | undefined;
  let burst: {direction: Vector; started: number; last: number; count: number} | undefined;
  let lastStrongTime: number | undefined;
  let locked = false;

  function linearAcceleration(event: DeviceMotionEvent) {
    const linear = accelerationVector(event.acceleration);
    if (linear) return linear;
    const sample = accelerationVector(event.accelerationIncludingGravity);
    if (!sample) return undefined;
    const time = event.timeStamp;
    const previous = gravity;
    if (!previous || time - previous.time > maximumShakeDuration) {
      gravity = {vector: sample, time};
      return undefined;
    }
    const retain = Math.exp(-(time - previous.time) / gravityTimeConstant);
    const [x, y, z] = sample;
    const [gx, gy, gz] = previous.vector;
    const change: Vector = [(x - gx) * retain, (y - gy) * retain, (z - gz) * retain];
    gravity = {vector: [x - change[0], y - change[1], z - change[2]], time};
    // A tilt can change the vector quickly while leaving its magnitude close to gravity.
    if (Math.abs(Math.hypot(...sample) - standardGravity) < 1.5) return undefined;
    return change;
  }

  function reset() {
    gravity = undefined;
    burst = undefined;
    lastStrongTime = undefined;
    locked = false;
  }

  function onMotion(event: DeviceMotionEvent) {
    if (view.document.visibilityState === 'hidden') {
      reset();
      return;
    }
    const ready = canOpen();
    if (!ready) burst = undefined;
    const signal = linearAcceleration(event);
    if (!signal) return;
    const magnitude = Math.hypot(...signal);
    if (magnitude < minimumAcceleration) return;
    const time = event.timeStamp;
    if (lastStrongTime !== undefined && time - lastStrongTime >= quietAfterShake) locked = false;
    lastStrongTime = time;
    if (locked || !ready) return;

    const [x, y, z] = signal;
    const direction: Vector = [x / magnitude, y / magnitude, z / magnitude];
    if (!burst || time - burst.started > maximumShakeDuration) {
      burst = {direction, started: time, last: time, count: 1};
      return;
    }
    const [dx, dy, dz] = burst.direction;
    const alignment = dx * direction[0] + dy * direction[1] + dz * direction[2];
    // Three peaks with two reversals reject one impact or a push in one direction.
    if (alignment > -0.5 || time - burst.last < minimumReversalInterval) return;
    burst = {...burst, direction, last: time, count: burst.count + 1};
    if (burst.count < 3) return;
    burst = undefined;
    locked = true;
    onShake();
  }

  function updateListener() {
    const wanted = playing && permission === 'granted';
    if (wanted === listening) return;
    listening = wanted;
    if (listening) {
      view.addEventListener('devicemotion', onMotion);
    } else {
      view.removeEventListener('devicemotion', onMotion);
      reset();
    }
  }

  return {
    requestPermission() {
      if (!request || permission !== 'prompt') return;
      if (view.navigator.userActivation?.isActive === false) return;
      permission = 'pending';
      // Safari must receive the call directly in the user activation, before any await.
      try {
        void request.call(motionEvent).then(
          (result) => {
            permission = result === 'granted' ? 'granted' : 'denied';
            updateListener();
          },
          () => {
            permission = 'prompt';
          },
        );
      } catch {
        permission = 'prompt';
      }
    },
    setPlaying(value: boolean) {
      playing = value;
      updateListener();
    },
  };
}
