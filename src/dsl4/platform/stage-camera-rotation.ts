import {
  readCameraSourceRuntime,
  type CameraFrameRotation,
} from '@kubohiroya/turbowarp-camera-source/runtime';

const stageRotationProperty = '--dsl4-stage-rotation';
const stageRotationChange = 'dsl4-stage-rotation-change';
const inverseQuarterTurns = [0, 270, 180, 90] as const;

/** The shared video needs the inverse of the transform that the stage applies on screen. */
function cameraRotation(stageAngle: string): CameraFrameRotation | undefined {
  const angle = stageAngle.trim();
  if (angle === '' || angle === '0') return 0;
  if (!/^[+-]?\d+deg$/.test(angle)) return undefined;
  const degrees = Number(angle.slice(0, -3));
  if (!Number.isSafeInteger(degrees) || degrees % 90 !== 0) return undefined;
  const turns = (((degrees / 90) % 4) + 4) % 4;
  return inverseQuarterTurns[turns];
}

/** Connect a browser stage's declared CSS rotation to the shared pose camera. */
export function connectDsl4StageCameraRotation(options: {
  runtime: unknown;
  canvas: HTMLCanvasElement | null | undefined;
  onError(error: unknown): void;
}) {
  const {canvas, onError} = options;
  const browser = canvas?.ownerDocument?.defaultView;
  if (!canvas || !browser || typeof canvas.captureStream !== 'function') return null;
  const source = readCameraSourceRuntime(options.runtime);
  const setRotation = source?.setCameraFrameRotation;
  if (typeof setRotation !== 'function') return null;

  const orientation = browser.screen?.orientation;
  let applied: CameraFrameRotation | undefined;
  let disposed = false;
  const sync = () => {
    if (disposed) return;
    const rotation = cameraRotation(
      browser.getComputedStyle(canvas).getPropertyValue(stageRotationProperty),
    );
    if (rotation === undefined || rotation === applied) return;
    try {
      setRotation.call(source, 'pose', rotation);
      applied = rotation;
    } catch (error) {
      onError(error);
    }
  };

  // A host changing CSS without a browser orientation event can notify the stage directly.
  canvas.addEventListener(stageRotationChange, sync);
  browser.addEventListener('orientationchange', sync);
  browser.addEventListener('resize', sync);
  orientation?.addEventListener('change', sync);
  sync();

  return {
    sync,
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener(stageRotationChange, sync);
      browser.removeEventListener('orientationchange', sync);
      browser.removeEventListener('resize', sync);
      orientation?.removeEventListener('change', sync);
      if (applied === undefined) return;
      try {
        setRotation.call(source, 'pose', null);
      } catch (error) {
        onError(error);
      }
    },
  };
}
