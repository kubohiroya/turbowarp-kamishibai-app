/**
 * Direct links into a DSL 4.0 story: `labels` in the YAML name a scene, optionally one of its
 * actions, and a URL such as `?label=bow` opens that position.
 *
 * The gate is decided per scene, not per link:
 * - the tutorial profile is unrestricted;
 * - a cleared scene can be entered at any of its actions;
 * - a started but uncleared scene can be entered only at its first action;
 * - any other scene cannot be entered by a direct link.
 *
 * This module is pure. The host supplies the progress and performs the navigation.
 */

export interface Dsl4DeepLinkTarget {
  readonly scene: string;
  readonly action?: number;
}

export type Dsl4DeepLinkLabels = Readonly<Record<string, Dsl4DeepLinkTarget>>;

export interface Dsl4DeepLinkScene {
  readonly id: string;
  readonly actions: readonly unknown[];
}

export interface Dsl4DeepLinkProgress {
  /** The viewer has finished this scene. */
  hasCompleted(sceneId: string): boolean;
  /** The viewer has entered this scene at least once, whether or not it is finished. */
  hasStarted(sceneId: string): boolean;
}

export type Dsl4DeepLinkDecision =
  | {ok: true; sceneId: string; actionIndex: number}
  | {ok: false; code: 'unknown-label' | 'not-cleared' | 'invalid-target'; label: string};

const labelNamePattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;

export const dsl4DeepLinkLabelNamePattern = labelNamePattern;

/**
 * Check every label against the scenes. Returns one message per problem; an empty array means the
 * labels are usable. Scene ids and action counts come from the parsed story.
 */
export function validateDsl4DeepLinkLabels(
  labels: unknown,
  scenes: readonly Dsl4DeepLinkScene[],
): readonly string[] {
  if (labels === undefined) return [];
  if (typeof labels !== 'object' || labels === null || Array.isArray(labels)) {
    return ['labels must be an object'];
  }
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const problems: string[] = [];
  for (const [name, target] of Object.entries(labels as Record<string, unknown>)) {
    if (!labelNamePattern.test(name)) {
      problems.push(`labels.${name}: label names may use letters, digits, "-" and "_" only`);
      continue;
    }
    if (typeof target !== 'object' || target === null || typeof (target as {scene?: unknown}).scene !== 'string') {
      problems.push(`labels.${name}: scene is required`);
      continue;
    }
    const {scene: sceneId, action} = target as {scene: string; action?: unknown};
    const scene = sceneById.get(sceneId);
    if (!scene) {
      problems.push(`labels.${name}: scene "${sceneId}" does not exist`);
      continue;
    }
    if (action === undefined) {
      if (scene.actions.length === 0) {
        problems.push(`labels.${name}: scene "${sceneId}" has no actions to start from`);
      }
      continue;
    }
    if (!Number.isInteger(action) || (action as number) < 0) {
      problems.push(`labels.${name}: action must be a non-negative integer`);
      continue;
    }
    if ((action as number) >= scene.actions.length) {
      problems.push(
        `labels.${name}: action ${action} is out of range for scene "${sceneId}" (${scene.actions.length} actions)`,
      );
    }
  }
  return problems;
}

/**
 * Decide whether a direct link may open. `unrestricted` is true for the tutorial profile.
 */
export function resolveDsl4DeepLink({
  label,
  labels,
  unrestricted = false,
  progress,
}: {
  label: string;
  labels: Dsl4DeepLinkLabels;
  unrestricted?: boolean;
  progress: Dsl4DeepLinkProgress;
}): Dsl4DeepLinkDecision {
  const target = Object.hasOwn(labels, label) ? labels[label] : undefined;
  if (!target) return {ok: false, code: 'unknown-label', label};
  const actionIndex = target.action ?? 0;
  if (!Number.isInteger(actionIndex) || actionIndex < 0) {
    return {ok: false, code: 'invalid-target', label};
  }
  if (!unrestricted) {
    const sceneId = target.scene;
    const allowed =
      progress.hasCompleted(sceneId) ||
      (progress.hasStarted(sceneId) && actionIndex === 0);
    if (!allowed) return {ok: false, code: 'not-cleared', label};
  }
  return {ok: true, sceneId: target.scene, actionIndex};
}
