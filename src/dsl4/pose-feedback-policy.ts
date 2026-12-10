import {deepFreeze} from './story-document.js';

const requiredEventKeys = new Set([
  'phase',
  'target',
  'pose',
  'stepIndex',
  'confidence',
  'progress',
]);
const eventKeys = new Set([...requiredEventKeys, 'panel']);
const phases = new Set(['waiting', 'charging', 'completed', 'cancelled']);

export interface Dsl4StagePoseState {
  readonly scores: Readonly<Record<string, number>>;
  readonly ready: boolean;
  readonly canSkip: boolean;
  readonly notice?: string;
  readonly remainingSeconds?: number;
  readonly timeoutSeconds?: number;
}

export interface Dsl4PoseStateEvent {
  phase: 'waiting' | 'charging' | 'completed' | 'cancelled';
  target: string;
  pose: string;
  stepIndex: number;
  confidence: number;
  progress: number;
  panel?: Dsl4StagePoseState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown, name: string) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

function normalizedNumber(value: unknown, name: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new TypeError(`${name} must be a finite number between 0 and 1`);
  }
  return value;
}

function normalizePanel(input: unknown): Dsl4StagePoseState {
  if (
    !isRecord(input) ||
    !isRecord(input.scores) ||
    typeof input.ready !== 'boolean' ||
    typeof input.canSkip !== 'boolean'
  ) {
    throw new TypeError('Invalid stage pose feedback state');
  }
  const {remainingSeconds, timeoutSeconds} = input;
  if (remainingSeconds !== undefined || timeoutSeconds !== undefined) {
    if (
      typeof timeoutSeconds !== 'number' ||
      !Number.isFinite(timeoutSeconds) ||
      timeoutSeconds <= 0 ||
      typeof remainingSeconds !== 'number' ||
      !Number.isFinite(remainingSeconds) ||
      remainingSeconds < 0 ||
      remainingSeconds > timeoutSeconds
    ) {
      throw new TypeError('Invalid stage pose feedback deadline');
    }
  }
  return {
    scores: Object.fromEntries(
      Object.entries(input.scores).map(([pose, score]) => [
        nonEmptyString(pose, 'pose'),
        normalizedNumber(score, 'score'),
      ]),
    ),
    ready: input.ready,
    canSkip: input.canSkip,
    ...(input.notice === undefined ? {} : {notice: nonEmptyString(input.notice, 'notice')}),
    ...(remainingSeconds === undefined
      ? {}
      : {remainingSeconds, timeoutSeconds: timeoutSeconds as number}),
  };
}

/** Validate and freeze one renderer-independent DSL 4.0 pose feedback event. */
export function createDsl4PoseStateEvent(input: unknown): Readonly<Dsl4PoseStateEvent> {
  if (!isRecord(input)) throw new TypeError('pose state event must be an object');
  const unknown = Object.keys(input).filter((key) => !eventKeys.has(key));
  const missing = [...requiredEventKeys].filter((key) => !Object.hasOwn(input, key));
  if (unknown.length > 0 || missing.length > 0) {
    throw new TypeError(
      `pose state event keys are invalid (unknown: ${unknown.sort().join(', ') || 'none'}; missing: ${missing.sort().join(', ') || 'none'})`,
    );
  }
  if (typeof input.phase !== 'string' || !phases.has(input.phase)) {
    throw new TypeError('pose state event phase is unsupported');
  }
  if (!Number.isSafeInteger(input.stepIndex) || Number(input.stepIndex) < 0) {
    throw new TypeError('pose state event stepIndex must be a non-negative safe integer');
  }
  return deepFreeze({
    phase: input.phase as Dsl4PoseStateEvent['phase'],
    target: nonEmptyString(input.target, 'pose state event target'),
    pose: nonEmptyString(input.pose, 'pose state event pose'),
    stepIndex: Number(input.stepIndex),
    confidence: normalizedNumber(input.confidence, 'pose state event confidence'),
    progress: normalizedNumber(input.progress, 'pose state event progress'),
    ...(input.panel === undefined ? {} : {panel: normalizePanel(input.panel)}),
  });
}
