import {cameraSourceRuntimeKey} from '@kubohiroya/turbowarp-camera-source/runtime';

export type Dsl4CameraUnavailableReason = 'declined' | 'camera';

/** Selecting another camera stops the shared one for a moment, so a short gap is not a loss. */
const cameraLossGraceMilliseconds = 2000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether Camera Source has the shared pose camera open; null when it cannot say. */
export function readDsl4SharedPoseCameraRunning(runtime: unknown): boolean | null {
  if (!isRecord(runtime)) return null;
  const source = runtime[cameraSourceRuntimeKey];
  if (!isRecord(source) || typeof source.isCameraRunning !== 'function') return null;
  try {
    return (
      (source.isCameraRunning as (args: unknown) => unknown).call(source, {CAMERA_ID: 'pose'}) ===
      true
    );
  } catch {
    return null;
  }
}

/**
 * Whether the viewer takes part with a camera, for `recognition.camera: optional`.
 *
 * The choice is made before the story starts and holds for one run. A camera that cannot start or
 * goes away turns the rest of the run into one without a camera.
 */
export function createDsl4CameraParticipation(options: {
  /** The viewer's choice when a run starts. */
  readJoined: () => boolean;
  /** Whether the shared camera still delivers frames; null when that is unknown. */
  isCameraRunning: () => boolean | null;
  /** Told once per run when a camera the viewer chose to use stops being usable. */
  onUnavailable?: (error: unknown) => void;
  now?: () => number;
}) {
  const now = options.now ?? (() => performance.now());
  let reason: Dsl4CameraUnavailableReason | null = 'declined';
  let started = false;
  let missingSince: number | null = null;

  function fail(error: unknown) {
    if (reason !== null) return;
    reason = 'camera';
    try {
      options.onUnavailable?.(error);
    } catch {
      // A diagnostic observer cannot stop the story.
    }
  }

  return Object.freeze({
    /** Read the viewer's choice for the run that is starting. */
    begin() {
      let joined = false;
      try {
        joined = options.readJoined() === true;
      } catch {
        // Without an answer the camera stays off.
      }
      reason = joined ? null : 'declined';
      started = false;
      missingSince = null;
    },
    /** Why this run cannot recognise poses, or null while it can. */
    getUnavailableReason(): Dsl4CameraUnavailableReason | null {
      if (reason !== null || !started) return reason;
      if (options.isCameraRunning() !== false) {
        missingSince = null;
        return null;
      }
      const timestamp = now();
      missingSince ??= timestamp;
      if (timestamp - missingSince >= cameraLossGraceMilliseconds) {
        fail(new Error('The camera was disconnected'));
      }
      return reason;
    },
    /** Open the story camera unless the viewer plays without one. */
    async startCamera(start: () => Promise<boolean>) {
      if (reason !== null) return false;
      try {
        const result = await start();
        if (result) {
          started = true;
          missingSince = null;
        }
        return result;
      } catch (error) {
        fail(error);
        throw error;
      }
    },
  });
}

export type Dsl4CameraParticipation = ReturnType<typeof createDsl4CameraParticipation>;
