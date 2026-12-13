export const dsl4PoseCycleRuntimeCapability = '// Kamishibai capabilities: pose-cycles-v1';
export const dsl4PoseCycleRuntimeCode = 'K4-POSE-CYCLE-RUNTIME-001';
export const dsl4PoseCycleRuntimeMessage = 'Pose cycles require a compatible Kamishibai runtime.';

export interface Dsl4PoseCycle {
  poses: readonly string[];
  count: number;
  maxGapSeconds: number;
  holdSeconds?: number;
}

const defaultHoldSeconds = 0.15;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function dsl4StoryUsesPoseCycles(story: unknown) {
  return (
    isRecord(story) &&
    Array.isArray(story.scenes) &&
    story.scenes.some(
      (scene: unknown) =>
        isRecord(scene) &&
        Array.isArray(scene.actions) &&
        scene.actions.some(
          (action: unknown) =>
            isRecord(action) &&
            action.handler !== 'custom' &&
            action.command === 'pose' &&
            isRecord(action.args) &&
            Object.hasOwn(action.args, 'cycle'),
        ),
    )
  );
}

export function isDsl4PoseCycle(value: unknown): value is Dsl4PoseCycle {
  if (!isRecord(value)) return false;
  const {poses, count, maxGapSeconds, holdSeconds} = value;
  return (
    Object.keys(value).every((key) =>
      ['poses', 'count', 'maxGapSeconds', 'holdSeconds'].includes(key),
    ) &&
    Array.isArray(poses) &&
    poses.length >= 2 &&
    poses.length <= 3 &&
    [...poses].every((pose) => typeof pose === 'string' && pose.trim().length > 0) &&
    new Set(poses).size === poses.length &&
    typeof count === 'number' &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    typeof maxGapSeconds === 'number' &&
    Number.isFinite(maxGapSeconds) &&
    maxGapSeconds > 0 &&
    (holdSeconds === undefined ||
      (typeof holdSeconds === 'number' && Number.isFinite(holdSeconds) && holdSeconds > 0)) &&
    maxGapSeconds > (holdSeconds ?? defaultHoldSeconds)
  );
}

/** Count a closed cycle, sharing its final pose with the start of the next cycle. */
export function createDsl4PoseCycle(cycle: Dsl4PoseCycle) {
  const {poses, count, maxGapSeconds, holdSeconds = defaultHoldSeconds} = cycle;
  let stepIndex = 0;
  let completed = 0;
  let latestTransition: number | undefined;
  let holdStart: number | undefined;

  return {
    sample(timestamp: number, read: (pose: string) => {confidence: number; matches: boolean}) {
      if (latestTransition !== undefined && timestamp - latestTransition > maxGapSeconds * 1000) {
        stepIndex = 0;
        completed = 0;
        latestTransition = undefined;
        holdStart = undefined;
      }

      const expectedIndex = stepIndex;
      const pose = poses[expectedIndex % poses.length]!;
      const {confidence, matches} = read(pose);
      if (!matches) {
        holdStart = undefined;
      } else {
        holdStart ??= timestamp;
        if (timestamp - holdStart >= holdSeconds * 1000) {
          holdStart = undefined;
          latestTransition = timestamp;
          if (stepIndex === poses.length) {
            completed += 1;
            stepIndex = 1;
          } else {
            stepIndex += 1;
          }
        }
      }
      return {pose, stepIndex: expectedIndex, confidence, matches, progress: completed / count};
    },
  };
}
