/**
 * The order in which a viewer finished scenes.
 *
 * Each natural completion of a scene appends its ID, so a scene watched twice appears twice. The
 * list keeps the newest {@link dsl4SceneOrderLimit} entries. It is kept in IndexedDB beside the
 * completed-scene set and in save data, so rewinding can reach scenes that an earlier playback,
 * page load or save showed, beyond the in-memory history of the current playback.
 *
 * `historyStart` is the index where the in-memory history of the current playback begins: the
 * entries before it were finished before that history started.
 */
export const dsl4SceneOrderLimit = 1024;

export interface Dsl4SceneOrder {
  readonly scenes: readonly string[];
  readonly historyStart: number;
}

function validSceneId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256;
}

/** Whether a value is a list of scene IDs within the limit. */
export function isDsl4SceneOrderList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= dsl4SceneOrderLimit && value.every(validSceneId);
}

/** Read a saved order, or `null` if it is malformed. */
export function readDsl4SceneOrder(value: unknown): Dsl4SceneOrder | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== 2 ||
    !isDsl4SceneOrderList(record.scenes) ||
    !Number.isSafeInteger(record.historyStart) ||
    Number(record.historyStart) < 0 ||
    Number(record.historyStart) > record.scenes.length
  )
    return null;
  return {scenes: [...record.scenes], historyStart: Number(record.historyStart)};
}

/** Append one finished scene, dropping the oldest entry beyond the limit. */
export function appendDsl4SceneOrderList(scenes: readonly string[], sceneId: string): string[] {
  if (!validSceneId(sceneId)) throw new TypeError('Invalid scene ID');
  const next = [...scenes, sceneId];
  return next.length > dsl4SceneOrderLimit ? next.slice(next.length - dsl4SceneOrderLimit) : next;
}
