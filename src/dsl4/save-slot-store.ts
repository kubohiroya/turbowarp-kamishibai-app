import {decodeDsl4SaveData, Dsl4SaveDataError, type Dsl4SaveDataV1} from './save-data.js';
import {appendDsl4SceneOrderList, isDsl4SceneOrderList} from './scene-order.js';

/** One listed save, with the stage picture taken when it was saved (null when there is none). */
export interface Dsl4SaveSlotEntry {
  slot: string;
  save: Readonly<Dsl4SaveDataV1>;
  thumbnail: string | null;
}

/** The largest stage picture kept with a save, as a data URL. */
export const dsl4SaveThumbnailMaxLength = 256 * 1024;
export const dsl4DefaultSaveSlot = 'default';

/** Scene progress per story and slot. `sceneOrder` is absent in records written before it existed. */
type StoredSceneProgress = {completedSceneIds: string[]; sceneOrder?: string[]};

/** What a slot's scene progress holds: the finished scenes, and the order they were finished in. */
export interface Dsl4StoredSceneProgress {
  completedSceneIds: readonly string[];
  sceneOrder: readonly string[];
}

function validSceneId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** A stage picture is a PNG, JPEG or WebP data URL within the limit; anything else is dropped. */
function validThumbnail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > dsl4SaveThumbnailMaxLength) return null;
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/u.test(value) ? value : null;
}

/** Saves have their own database, store and ownership, independent of verified asset cache eviction. */
export function createDsl4SaveSlotStore({
  indexedDB = globalThis.indexedDB,
  databaseName = 'kamishibai-save-data-v1',
  maxSlots = 32,
}: {
  indexedDB?: IDBFactory;
  databaseName?: string;
  maxSlots?: number;
} = {}) {
  if (!indexedDB || typeof indexedDB.open !== 'function')
    throw new TypeError('IndexedDB is required for save slots');
  if (!databaseName || !Number.isSafeInteger(maxSlots) || maxSlots < 1 || maxSlots > 1024)
    throw new TypeError('Invalid save store configuration');
  let database: IDBDatabase | null = null;
  let opening: Promise<IDBDatabase> | null = null;
  let closing: Promise<void> | null = null;
  let closed = false;
  const operations = new Set<Promise<unknown>>();
  function active() {
    if (closed) throw new Dsl4SaveDataError('K4-SAVE-DISPOSED', 'Save slot store is closed');
  }
  function open() {
    active();
    if (database) return Promise.resolve(database);
    if (opening) return opening;
    opening = Promise.resolve().then(
      () =>
        new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(databaseName, 1);
          request.onupgradeneeded = () => {
            const store = request.result.createObjectStore('saveSlots', {keyPath: 'key'});
            store.createIndex('storyId', 'storyId');
          };
          request.onerror = () => reject(request.error ?? new Error('Save database open failed'));
          request.onsuccess = () => {
            const connection = request.result;
            database = connection;
            connection.onversionchange = () => {
              closed = true;
              // A failed close keeps the connection reachable for explicit dispose.
              try {
                connection.close();
                if (database === connection) database = null;
              } catch {
                /* Explicit dispose reports a persistent failure. */
              }
            };
            resolve(connection);
          };
        }),
    );
    const done = () => {
      opening = null;
    };
    void opening.then(done, done);
    return opening;
  }
  function identity(storyId: string, slot: string, metadata?: 'completedSceneIds' | 'lastVisits') {
    if (
      typeof storyId !== 'string' ||
      !storyId ||
      storyId.length > 256 ||
      typeof slot !== 'string' ||
      !slot ||
      slot.length > 128 ||
      storyId.includes('\0') ||
      slot.includes('\0')
    )
      throw new TypeError('Invalid story/slot ID');
    return JSON.stringify(metadata === undefined ? [storyId, slot] : [storyId, slot, metadata]);
  }
  function operation<T>(task: () => Promise<T>): Promise<T> {
    active();
    const pending = Promise.resolve().then(task);
    operations.add(pending);
    const done = () => operations.delete(pending);
    void pending.then(done, done);
    return pending;
  }
  async function transaction<T>(
    mode: IDBTransactionMode,
    run: (
      store: IDBObjectStore,
      result: (value: T) => void,
      fail: (error: unknown) => void,
    ) => void,
  ): Promise<T> {
    const db = await open();
    active();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('saveSlots', mode);
      let value: T, failure: unknown;
      tx.oncomplete = () => {
        try {
          active();
          resolve(value);
        } catch (error) {
          reject(error);
        }
      };
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('Save transaction aborted'));
      tx.onerror = () => {
        failure ??= tx.error;
      };
      const fail = (error: unknown) => {
        failure = error;
        try {
          tx.abort();
        } catch {
          reject(error);
        }
      };
      try {
        run(
          tx.objectStore('saveSlots'),
          (next) => {
            value = next;
          },
          fail,
        );
      } catch (error) {
        fail(error);
      }
    });
  }

  /**
   * Add finished scenes to a slot's progress. `order` replaces the stored order; `append` adds one
   * finished scene to it. Without either, the stored order stays.
   */
  function mergeCompletedSceneIds(
    store: IDBObjectStore,
    key: string,
    sceneIds: readonly string[],
    done: (value: void) => void,
    fail: (error: unknown) => void,
    order: {replace?: readonly string[]; append?: string} = {},
  ) {
    const request = store.get(key);
    request.onsuccess = () => {
      try {
        const progress = request.result as StoredSceneProgress | undefined;
        const previous = progress?.completedSceneIds ?? [];
        const completedSceneIds = new Set([...previous, ...sceneIds]);
        const previousOrder = isDsl4SceneOrderList(progress?.sceneOrder) ? progress.sceneOrder : [];
        const sceneOrder =
          order.replace !== undefined
            ? [...order.replace]
            : order.append !== undefined
              ? appendDsl4SceneOrderList(previousOrder, order.append)
              : previousOrder;
        if (completedSceneIds.size > previous.length || sceneOrder !== previousOrder) {
          // Keep metadata out of the storyId index used for listing and counting checkpoints.
          store.put({key, completedSceneIds: [...completedSceneIds], sceneOrder});
        }
        done(undefined);
      } catch (error) {
        fail(error);
      }
    };
  }

  return Object.freeze({
    /**
     * Keep a save in a slot. `thumbnail` is an optional picture of the stage at the save point,
     * kept beside the save rather than in it, so the save format and its limits stay unchanged.
     */
    put(
      slot: string,
      input: unknown,
      metadata: {
        thumbnail?: string | null;
        completedSceneIds?: readonly string[];
        /** The order scenes were finished in up to this save; it becomes the slot's order. */
        sceneOrder?: readonly string[];
      } = {},
    ) {
      const save = decodeDsl4SaveData(input),
        key = identity(save.storyId, slot);
      const thumbnail = validThumbnail(metadata?.thumbnail);
      const sceneIds = [...(metadata?.completedSceneIds ?? [])];
      if (!sceneIds.every(validSceneId)) throw new TypeError('Invalid scene ID');
      const sceneOrder = metadata?.sceneOrder;
      if (sceneOrder !== undefined && !isDsl4SceneOrderList(sceneOrder))
        throw new TypeError('Invalid scene order');
      return operation(() =>
        transaction<void>('readwrite', (store, result, fail) => {
          const existing = store.get(key);
          existing.onsuccess = () => {
            const count = store.index('storyId').count(save.storyId);
            count.onsuccess = () => {
              if (!existing.result && count.result >= maxSlots) {
                fail(new Dsl4SaveDataError('K4-SAVE-SLOT-LIMIT', 'Save slot limit exceeded'));
                return;
              }
              try {
                store.put({
                  key,
                  storyId: save.storyId,
                  slot,
                  json: JSON.stringify(save),
                  ...(thumbnail === null ? {} : {thumbnail}),
                  // The clear state at this save, so loading the save can restore it.
                  ...(metadata?.completedSceneIds === undefined
                    ? {}
                    : {
                        progress: {
                          completedSceneIds: sceneIds,
                          sceneOrder: sceneOrder === undefined ? [] : [...sceneOrder],
                        },
                      }),
                });
                if (sceneIds.length > 0 || sceneOrder !== undefined) {
                  const progressKey = identity(save.storyId, slot, 'completedSceneIds');
                  mergeCompletedSceneIds(
                    store,
                    progressKey,
                    sceneIds,
                    result,
                    fail,
                    sceneOrder === undefined ? {} : {replace: sceneOrder},
                  );
                } else {
                  result(undefined);
                }
              } catch (error) {
                fail(error);
              }
            };
          };
        }),
      );
    },
    getLastSceneVisits(storyId: string) {
      const key = identity(storyId, dsl4DefaultSaveSlot, 'lastVisits');
      return operation(() =>
        transaction<readonly string[]>('readonly', (store, result) => {
          const request = store.get(key);
          request.onsuccess = () => {
            const visits = (request.result as {visits?: unknown} | undefined)?.visits;
            result(Object.freeze(isDsl4SceneOrderList(visits) ? [...visits] : []));
          };
        }),
      );
    },
    setLastSceneVisits(storyId: string, visits: readonly string[]) {
      const key = identity(storyId, dsl4DefaultSaveSlot, 'lastVisits');
      if (!isDsl4SceneOrderList(visits)) throw new TypeError('Invalid scene visits');
      const value = {key, visits: [...visits]};
      return operation(() =>
        transaction<void>('readwrite', (store, result) => {
          const request = store.put(value);
          request.onsuccess = () => result(undefined);
        }),
      );
    },
    getCompletedSceneIds(storyId: string, slot = dsl4DefaultSaveSlot) {
      const key = identity(storyId, slot, 'completedSceneIds');
      return operation(() =>
        transaction<readonly string[]>('readonly', (store, result) => {
          const request = store.get(key);
          request.onsuccess = () => {
            const progress = request.result as StoredSceneProgress | undefined;
            result(Object.freeze(progress?.completedSceneIds ?? []));
          };
        }),
      );
    },
    /** A slot's finished scenes and the order they were finished in. */
    getSceneProgress(storyId: string, slot = dsl4DefaultSaveSlot) {
      const key = identity(storyId, slot, 'completedSceneIds');
      return operation(() =>
        transaction<Readonly<Dsl4StoredSceneProgress>>('readonly', (store, result) => {
          const request = store.get(key);
          request.onsuccess = () => {
            const progress = request.result as StoredSceneProgress | undefined;
            result(
              Object.freeze({
                completedSceneIds: Object.freeze([...(progress?.completedSceneIds ?? [])]),
                sceneOrder: Object.freeze(
                  isDsl4SceneOrderList(progress?.sceneOrder) ? [...progress.sceneOrder] : [],
                ),
              }),
            );
          };
        }),
      );
    },
    markSceneCompleted(storyId: string, sceneId: string, slot = dsl4DefaultSaveSlot) {
      const key = identity(storyId, slot, 'completedSceneIds');
      if (!validSceneId(sceneId)) throw new TypeError('Invalid scene ID');
      return operation(() =>
        transaction<void>('readwrite', (store, result, fail) => {
          if (slot === dsl4DefaultSaveSlot) {
            mergeCompletedSceneIds(store, key, [sceneId], result, fail, {append: sceneId});
            return;
          }
          const checkpoint = store.getKey(identity(storyId, slot));
          checkpoint.onsuccess = () => {
            if (checkpoint.result === undefined) {
              result(undefined);
            } else {
              mergeCompletedSceneIds(store, key, [sceneId], result, fail, {append: sceneId});
            }
          };
        }),
      );
    },
    get(storyId: string, slot: string) {
      const key = identity(storyId, slot);
      return operation(() =>
        transaction<Readonly<Dsl4SaveDataV1> | null>('readonly', (store, result, fail) => {
          const request = store.get(key);
          request.onsuccess = () => {
            try {
              if (request.result === undefined) {
                result(null);
                return;
              }
              const save = decodeDsl4SaveData(JSON.parse(request.result.json));
              if (save.storyId !== storyId)
                throw new Dsl4SaveDataError('K4-SAVE-INCOMPATIBLE', 'Save slot identity mismatch');
              result(save);
            } catch (error) {
              fail(error);
            }
          };
        }),
      );
    },
    /**
     * Every save of one story, newest first. A slot that no longer decodes is left out rather
     * than failing the whole list, so one broken entry cannot hide the others.
     */
    list(storyId: string) {
      identity(storyId, 'list');
      return operation(() =>
        transaction<ReadonlyArray<Readonly<Dsl4SaveSlotEntry>>>(
          'readonly',
          (store, result, fail) => {
            const request = store.index('storyId').getAll(storyId);
            request.onsuccess = () => {
              try {
                const entries: Dsl4SaveSlotEntry[] = [];
                for (const record of request.result as {
                  slot?: unknown;
                  json?: unknown;
                  thumbnail?: unknown;
                }[]) {
                  if (typeof record?.slot !== 'string' || typeof record.json !== 'string') continue;
                  try {
                    const save = decodeDsl4SaveData(JSON.parse(record.json));
                    if (save.storyId === storyId)
                      entries.push({
                        slot: record.slot,
                        save,
                        thumbnail: validThumbnail(record.thumbnail),
                      });
                  } catch {
                    /* A slot that no longer decodes is not offered. */
                  }
                }
                entries.sort((a, b) => b.save.savedAt.localeCompare(a.save.savedAt));
                result(Object.freeze(entries.map((entry) => Object.freeze(entry))));
              } catch (error) {
                fail(error);
              }
            };
          },
        ),
      );
    },
    /** The clear state recorded with a save, or null for saves written without one. */
    getSaveSceneProgress(storyId: string, slot: string) {
      const key = identity(storyId, slot);
      return operation(() =>
        transaction<Readonly<Dsl4StoredSceneProgress> | null>('readonly', (store, result) => {
          const request = store.get(key);
          request.onsuccess = () => {
            const progress = (request.result as {progress?: unknown} | undefined)?.progress as
              | {completedSceneIds?: unknown; sceneOrder?: unknown}
              | undefined;
            if (!progress || !Array.isArray(progress.completedSceneIds)) {
              result(null);
              return;
            }
            result(
              Object.freeze({
                completedSceneIds: Object.freeze([...(progress.completedSceneIds as string[])]),
                sceneOrder: Object.freeze(
                  isDsl4SceneOrderList(progress.sceneOrder) ? [...progress.sceneOrder] : [],
                ),
              }),
            );
          };
        }),
      );
    },
    /** Replace a slot's live clear state with the state recorded in a save. */
    restoreSceneProgress(
      storyId: string,
      slot: string,
      progress: Readonly<Dsl4StoredSceneProgress>,
    ) {
      const key = identity(storyId, slot, 'completedSceneIds');
      if (!progress.completedSceneIds.every(validSceneId)) throw new TypeError('Invalid scene ID');
      if (!isDsl4SceneOrderList(progress.sceneOrder)) throw new TypeError('Invalid scene order');
      const value = {
        key,
        completedSceneIds: [...progress.completedSceneIds],
        sceneOrder: [...progress.sceneOrder],
      };
      return operation(() =>
        transaction<void>('readwrite', (store, result) => {
          const request = store.put(value);
          request.onsuccess = () => result(undefined);
        }),
      );
    },
    delete(storyId: string, slot: string) {
      const key = identity(storyId, slot);
      const progressKey = identity(storyId, slot, 'completedSceneIds');
      return operation(() =>
        transaction<void>('readwrite', (store, result) => {
          store.delete(key);
          store.delete(progressKey);
          result(undefined);
        }),
      );
    },
    hasPendingCleanup: () => database !== null || opening !== null || operations.size > 0,
    dispose() {
      if (closing) return closing;
      closed = true;
      const pending = Promise.resolve().then(async () => {
        await Promise.allSettled([...operations]);
        if (opening) await opening.catch(() => {});
        if (database) {
          database.close();
          database = null;
        }
      });
      closing = pending;
      const done = () => {
        closing = null;
      };
      void pending.then(done, done);
      return pending;
    },
  });
}
