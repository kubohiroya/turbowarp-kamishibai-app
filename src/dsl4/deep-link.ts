/**
 * Direct links into a DSL 4.0 story. A link name is an action's `stableId`: the existing
 * per-action identifier that stays the same when actions are inserted, moved or renamed around it.
 * Scene openings are the actions that come first in their scene, so a scene is linked by its first
 * action's `stableId`.
 *
 * The gate is decided per scene, not per link:
 * - the tutorial profile is unrestricted;
 * - a cleared scene can be entered at any of its actions;
 * - a started but uncleared scene can be entered only at its first action;
 * - any other scene cannot be entered by a direct link.
 *
 * This module is pure. The host supplies the scenes and progress and performs the navigation.
 */

export interface Dsl4DeepLinkScene {
  readonly id: string;
  readonly actions: readonly unknown[];
}

export interface Dsl4DeepLinkTarget {
  readonly sceneId: string;
  readonly actionIndex: number;
}

export interface Dsl4DeepLinkProgress {
  /** The viewer has finished this scene. */
  hasCompleted(sceneId: string): boolean;
  /** The viewer has entered this scene at least once, whether or not it is finished. */
  hasStarted(sceneId: string): boolean;
}

export type Dsl4DeepLinkDecision =
  | {ok: true; sceneId: string; actionIndex: number}
  | {ok: false; code: 'unknown-label' | 'not-cleared'; label: string};

/**
 * Index every action that carries a `stableId`. Returns the targets and one message per name that
 * is used more than once, because a link must point at exactly one action.
 */
export function collectDsl4DeepLinkTargets(scenes: readonly Dsl4DeepLinkScene[]): {
  readonly targets: ReadonlyMap<string, Dsl4DeepLinkTarget>;
  readonly problems: readonly string[];
} {
  const targets = new Map<string, Dsl4DeepLinkTarget>();
  const duplicated = new Set<string>();
  for (const scene of scenes) {
    scene.actions.forEach((action, actionIndex) => {
      const stableId = (action as {stableId?: unknown} | null)?.stableId;
      if (typeof stableId !== 'string' || stableId.length === 0) return;
      if (duplicated.has(stableId)) return;
      if (targets.has(stableId)) {
        targets.delete(stableId);
        duplicated.add(stableId);
        return;
      }
      targets.set(stableId, {sceneId: scene.id, actionIndex});
    });
  }
  const problems = [...duplicated].map(
    (name) => `stableId "${name}" is used by more than one action, so it cannot name a direct link`,
  );
  return {targets, problems};
}

/**
 * Decide whether a direct link may open. `unrestricted` is true for the tutorial profile.
 */
export function resolveDsl4DeepLink({
  label,
  targets,
  unrestricted = false,
  progress,
}: {
  label: string;
  targets: ReadonlyMap<string, Dsl4DeepLinkTarget>;
  unrestricted?: boolean;
  progress: Dsl4DeepLinkProgress;
}): Dsl4DeepLinkDecision {
  const target = targets.get(label);
  if (!target) return {ok: false, code: 'unknown-label', label};
  if (!unrestricted) {
    const {sceneId, actionIndex} = target;
    const allowed =
      progress.hasCompleted(sceneId) || (progress.hasStarted(sceneId) && actionIndex === 0);
    if (!allowed) return {ok: false, code: 'not-cleared', label};
  }
  return {ok: true, sceneId: target.sceneId, actionIndex: target.actionIndex};
}
