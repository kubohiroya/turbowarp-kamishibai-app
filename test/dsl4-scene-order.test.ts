import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {IDBFactory} from 'fake-indexeddb';
import {test} from 'vitest';

import {createDsl4NavigationSession, createDsl4SourceFrontend} from '../src/dsl4/index.js';
import {createDsl4HistoryReducer} from '../src/dsl4/history-reducer.js';
import {decodeDsl4SaveData} from '../src/dsl4/save-data.js';
import {createDsl4SaveSlotStore} from '../src/dsl4/save-slot-store.js';
import {
  appendDsl4SceneOrderList,
  dsl4SceneOrderLimit,
  readDsl4SceneOrder,
} from '../src/dsl4/scene-order.js';
import {deferred} from './helpers/async-test-helpers.ts';
import {requireSession} from './helpers/result-outcome.ts';
import {requireRecord} from './helpers/require-value.ts';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const schema = JSON.parse(
  await readFile(path.join(projectRoot, 'schema', 'dsl-4.schema.json'), 'utf8'),
);
const frontend = createDsl4SourceFrontend(schema);

function keyEvent(code: string) {
  return {
    code,
    defaultPrevented: false,
    repeat: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {},
  };
}
async function waitFor(predicate: () => unknown, message: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  assert.fail(message);
}
const runtimeOf = (state: Record<string, unknown>) =>
  requireRecord(state.runtime, 'the runtime state') as {status: string; sceneId?: string};

test('appends finished scenes with repeats and keeps the newest entries', () => {
  let order: string[] = [];
  for (const id of ['a', 'b', 'a']) order = appendDsl4SceneOrderList(order, id);
  assert.deepEqual(order, ['a', 'b', 'a']);
  const full = Array.from({length: dsl4SceneOrderLimit}, (_, i) => `s${i}`);
  const next = appendDsl4SceneOrderList(full, 'last');
  assert.equal(next.length, dsl4SceneOrderLimit);
  assert.equal(next[0], 's1');
  assert.equal(next.at(-1), 'last');
  assert.deepEqual(readDsl4SceneOrder({scenes: ['a'], historyStart: 1}), {
    scenes: ['a'],
    historyStart: 1,
  });
  assert.equal(readDsl4SceneOrder({scenes: ['a'], historyStart: 2}), null);
  assert.equal(readDsl4SceneOrder({scenes: [''], historyStart: 0}), null);
});

function save(runtimeExtra: Record<string, unknown> = {}) {
  const reducer = createDsl4HistoryReducer({maxActionEntries: 10, maxSceneVisits: 10});
  return {
    formatVersion: 1,
    dslVersion: '4.0',
    storyId: 'story',
    sourceIntegrity: `sha256-${'A'.repeat(43)}=`,
    savedAt: new Date(0).toISOString(),
    runtime: {
      sceneId: 'opening',
      actionIndex: 0,
      variables: {},
      status: 'paused',
      history: reducer.initialState(),
      ...runtimeExtra,
    },
    presentation: {},
  };
}

test('keeps the scene order in save data and still reads saves without it', () => {
  const withOrder = decodeDsl4SaveData(
    save({sceneOrder: {scenes: ['opening', 'middle'], historyStart: 1}}),
  );
  assert.deepEqual(withOrder.runtime.sceneOrder, {scenes: ['opening', 'middle'], historyStart: 1});
  assert.equal(decodeDsl4SaveData(save()).runtime.sceneOrder, undefined);
  assert.throws(
    () => decodeDsl4SaveData(save({sceneOrder: {scenes: ['a'], historyStart: 5}})),
    /scene order/u,
  );
});

test('stores the order beside the finished scenes and gives a save its order', async () => {
  const store = createDsl4SaveSlotStore({indexedDB: new IDBFactory()});
  await store.markSceneCompleted('story', 'opening');
  await store.markSceneCompleted('story', 'middle');
  await store.markSceneCompleted('story', 'opening');
  assert.deepEqual(await store.getSceneProgress('story'), {
    completedSceneIds: ['opening', 'middle'],
    sceneOrder: ['opening', 'middle', 'opening'],
  });
  await store.put('slot-1', save(), {completedSceneIds: ['opening'], sceneOrder: ['opening']});
  assert.deepEqual((await store.getSceneProgress('story', 'slot-1')).sceneOrder, ['opening']);
  await store.markSceneCompleted('story', 'middle', 'slot-1');
  assert.deepEqual((await store.getSceneProgress('story', 'slot-1')).sceneOrder, [
    'opening',
    'middle',
  ]);
  await store.dispose();
});

test('rewinds past the oldest scene of the playback into the scenes finished before it', async () => {
  const story = frontend.parse(
    `
kamishibai: '4.0'
controls:
  keymaps:
    development:
      Space: navigation.nextAction
      ArrowUp: history.previousScene
      ArrowDown: history.nextScene
scenes:
  opening:
    - wait: 1
  middle:
    - wait: 1
  ending:
    - wait: 1
`,
    {sourceId: 'scene-order.kamishibai.yaml'},
  );
  assert(story.ok, JSON.stringify(story.diagnostics));
  const completed: string[] = [];
  const waits: ReturnType<typeof deferred<void>>[] = [];
  const created = createDsl4NavigationSession({
    storyDocument: story.storyDocument,
    controlProfile: 'development',
    historyNavigationAvailable: true,
    historyLimits: {maxActionEntries: 20, maxSceneVisits: 20},
    sceneProgress: {
      hasCompleted: () => true,
      complete: (sceneId: string) => completed.push(sceneId),
      onBlocked() {},
      // An earlier playback finished opening, then a scene this story no longer has, then middle.
      sceneOrder: () => ['opening', 'removed', 'middle'],
    },
    port: {
      wait() {
        const pending = deferred<void>();
        waits.push(pending);
        return pending.promise;
      },
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const session = requireSession(created);
  session.start({sceneId: 'ending'});
  await waitFor(() => waits.length === 1, 'ending did not start');

  const press = async (code: string) => {
    session.handleKeyDown(keyEvent(code));
    await session.whenInputIdle();
    return runtimeOf(session.getState());
  };
  // The first press returns to the start of the current scene, as before.
  assert.equal((await press('ArrowUp')).sceneId, 'ending');
  // Then the order of the earlier playback, newest first, passing over the removed scene.
  assert.deepEqual(await press('ArrowUp'), {...runtimeOf(session.getState()), sceneId: 'middle'});
  assert.equal(runtimeOf(session.getState()).status, 'paused');
  assert.equal((await press('ArrowUp')).sceneId, 'opening');
  assert.equal((await press('ArrowUp')).sceneId, 'opening');
  // Forward again, and back into the in-memory history at its oldest scene.
  assert.equal((await press('ArrowDown')).sceneId, 'middle');
  assert.equal((await press('ArrowDown')).sceneId, 'ending');
  assert.equal((await press('ArrowUp')).sceneId, 'middle');

  // Playing on from middle continues the story from there, and records what it finishes.
  await press('Space');
  await waitFor(() => waits.length === 2, 'middle did not resume');
  assert.equal(runtimeOf(session.getState()).sceneId, 'middle');
  waits[1]!.resolve();
  await waitFor(() => waits.length === 3, 'ending did not follow middle');
  assert.deepEqual(completed, ['middle']);
  // The new history begins at middle, so rewinding past it reaches opening again.
  assert.equal((await press('ArrowUp')).sceneId, 'ending');
  assert.equal((await press('ArrowUp')).sceneId, 'middle');
  assert.equal((await press('ArrowUp')).sceneId, 'opening');
  session.stop('test-complete');
  for (const wait of waits) wait.resolve();
});

test('puts the order into a save and rewinds into it after the save is restored', async () => {
  const story = frontend.parse(
    `
kamishibai: '4.0'
controls:
  keymaps:
    development:
      Space: navigation.nextAction
      ArrowUp: history.previousScene
scenes:
  opening:
    - wait: 1
  middle:
    - wait: 1
    - wait: 2
`,
    {sourceId: 'scene-order-save.kamishibai.yaml'},
  );
  assert(story.ok, JSON.stringify(story.diagnostics));
  const storyDocument = story.storyDocument;
  const saveIdentity = {storyId: 'scene-order', sourceIntegrity: `sha256-${'a'.repeat(43)}=`};
  type Wait = (payload: {seconds: number}, context: {signal: AbortSignal}) => unknown;
  const untilAborted: Wait = (_payload, {signal}) =>
    new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), {once: true}));
  function createSession(order: string[], wait: Wait) {
    const created = createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'development',
      historyNavigationAvailable: true,
      historyLimits: {maxActionEntries: 20, maxSceneVisits: 20},
      saveIdentity,
      sceneProgress: {
        hasCompleted: () => true,
        complete() {},
        onBlocked() {},
        sceneOrder: () => order,
      },
      port: {wait},
    });
    assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
    return requireSession(created) as ReturnType<typeof requireSession> & {
      captureSave(): Promise<{runtime: {sceneOrder?: unknown}}>;
      restore(save: unknown): Promise<unknown>;
    };
  }
  let current = 0;
  const source = createSession(['opening'], (payload, context) => {
    current = payload.seconds;
    if (payload.seconds === 1) return;
    return untilAborted(payload, context);
  });
  void source.start({sceneId: 'middle'});
  await waitFor(() => current === 2, 'the save point did not start');
  const saved = await source.captureSave();
  assert.deepEqual(saved.runtime.sceneOrder, {scenes: ['opening'], historyStart: 1});
  await source.dispose();

  // Another browser has no order of its own; the save brings it.
  const restored = createSession([], untilAborted);
  await restored.restore(saved);
  restored.handleKeyDown(keyEvent('ArrowUp'));
  await restored.whenInputIdle();
  assert.equal(runtimeOf(restored.getState()).sceneId, 'middle');
  restored.handleKeyDown(keyEvent('ArrowUp'));
  await restored.whenInputIdle();
  assert.equal(runtimeOf(restored.getState()).sceneId, 'opening');
  await restored.dispose();
});

test('persists the latest visit path per story independently of completed scene progress', async () => {
  const indexedDB = new IDBFactory();
  const store = createDsl4SaveSlotStore({indexedDB});
  await store.setLastSceneVisits('story', ['opening', 'middle', 'opening']);
  await store.markSceneCompleted('story', 'opening');
  await store.setLastSceneVisits('another-story', ['ending']);
  await store.dispose();

  const reopened = createDsl4SaveSlotStore({indexedDB});
  assert.deepEqual(await reopened.getLastSceneVisits('story'), ['opening', 'middle', 'opening']);
  assert.deepEqual(await reopened.getLastSceneVisits('another-story'), ['ending']);
  assert.deepEqual(await reopened.getCompletedSceneIds('story'), ['opening']);
  await reopened.setLastSceneVisits('story', ['ending', 'opening']);
  assert.deepEqual(await reopened.getLastSceneVisits('story'), ['ending', 'opening']);
  await reopened.dispose();
});
