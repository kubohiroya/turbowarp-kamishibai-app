import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {test} from 'vitest';

import {createDsl4NavigationSession} from '../src/dsl4/navigation-session.js';
import {dsl4NoPlaybackFeatures} from '../src/dsl4/playback-features.js';
import {createDsl4PlaybackPreferences} from '../src/dsl4/platform/playback-preferences.js';
import {createDsl4PlaybackSettings} from '../src/dsl4/platform/playback-settings.js';
import {createDsl4RuntimeTitleControls} from '../src/dsl4/platform/runtime-title-controls.js';
import {createDsl4SaveList, type Dsl4SaveListEntry} from '../src/dsl4/platform/save-list.js';
import type {Dsl4SaveDataV1} from '../src/dsl4/save-data.js';
import {createDsl4SaveSlotStore, dsl4DefaultSaveSlot} from '../src/dsl4/save-slot-store.js';
import {dsl4TestSourceFrontend as frontend} from './helpers/dsl4-test-frontend.ts';
import {
  createFakeDocument,
  findByAttribute,
  requireByAttribute,
  type FakeElement,
} from './helpers/fake-dom.ts';

interface Session {
  start(): Promise<unknown>;
  captureSave(): Promise<Readonly<Dsl4SaveDataV1>>;
  restore(input: unknown): Promise<unknown>;
  resumeFromSave(): Promise<unknown>;
  getSaveIdentity(): Readonly<{storyId: string; sourceIntegrity: string}> | null;
  dispatchCommand(command: string): unknown;
  dispose(): Promise<void>;
  getState(): {runtime: {status: unknown; sceneId: unknown; actionIndex: unknown}};
}

const identity = {storyId: 'save-list-story', sourceIntegrity: `sha256-${'b'.repeat(43)}=`};

function session({saveIdentity = identity as typeof identity | null} = {}) {
  const parsed = frontend.parse(`kamishibai: '4.0'
controls:
  keymaps:
    production: {Space: navigation.nextAction}
scenes:
  opening:
    - wait: 30
    - wait: 30
    - wait: 30
`);
  assert(parsed.ok, JSON.stringify(parsed.diagnostics));
  const waits: {signal: AbortSignal}[] = [];
  const created = createDsl4NavigationSession({
    storyDocument: parsed.storyDocument,
    controlProfile: 'production',
    ...(saveIdentity === null ? {} : {saveIdentity}),
    port: {
      wait(_payload: unknown, ctx: unknown) {
        const context = ctx as {signal: AbortSignal};
        waits.push(context);
        return new Promise<void>((resolve) =>
          context.signal.addEventListener('abort', () => resolve(), {once: true}),
        );
      },
    },
  });
  assert('session' in created, JSON.stringify(created));
  return {session: created.session as unknown as Session, waits};
}

async function flush() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

/** A save at the second wait, made by a session that played there. */
async function saveAtSecondWait() {
  const first = session();
  const running = first.session.start();
  await flush();
  first.session.dispatchCommand('navigation.nextAction');
  await flush();
  assert.equal(first.session.getState().runtime.actionIndex, 1);
  const save = await first.session.captureSave();
  await first.session.dispose();
  await running;
  return save;
}

test('a restored session plays on from its save point, and only from one', async () => {
  const save = await saveAtSecondWait();
  assert.equal(save.runtime.actionIndex, 1);

  const fresh = session();
  assert.deepEqual(fresh.session.getSaveIdentity(), identity);
  await assert.rejects(fresh.session.resumeFromSave(), /No restored save point/u);
  await fresh.session.restore(save);
  assert.equal(fresh.session.getState().runtime.status, 'paused');
  const resumed = fresh.session.resumeFromSave();
  await flush();
  const state = fresh.session.getState().runtime;
  assert.equal(state.status, 'running');
  assert.equal(state.sceneId, 'opening');
  assert.equal(state.actionIndex, 1, 'playback resumes at the saved action, not the first');
  assert.equal(fresh.waits.length, 1, 'only the saved action is waiting, nothing before it ran');

  fresh.session.dispatchCommand('navigation.nextAction');
  await flush();
  assert.equal(fresh.session.getState().runtime.actionIndex, 2, 'the story advances from there');
  await fresh.session.dispose();
  await resumed;

  assert.equal(session({saveIdentity: null}).session.getSaveIdentity(), null);
});

test('save slots list one story newest first and forget deleted slots', async () => {
  const store = createDsl4SaveSlotStore({indexedDB: new IDBFactory()});
  const save = await saveAtSecondWait();
  const older = {...save, savedAt: '2026-01-01T00:00:00.000Z'};
  const newer = {...save, savedAt: '2026-02-01T00:00:00.000Z'};
  const other = {...save, storyId: 'another-story'};
  await store.put('older', older, {thumbnail: 'javascript:alert(1)'});
  await store.put('newer', newer, {thumbnail});
  await store.put('other', other);

  const listed = await store.list(identity.storyId);
  assert.deepEqual(
    listed.map((entry) => entry.slot),
    ['newer', 'older'],
  );
  assert.equal(listed[0]?.save.runtime.actionIndex, 1);
  assert.equal(listed[0]?.save.savedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(listed[0]?.save.runtime.sceneId, 'opening');
  assert.equal(listed[0]?.thumbnail, thumbnail, 'the stage picture is kept beside the save');
  assert.equal(listed[1]?.thumbnail, null, 'anything but an image data URL is dropped');
  assert.equal(
    'thumbnail' in ((await store.get(identity.storyId, 'newer')) ?? {}),
    false,
    'the save itself stays SaveDataV1',
  );
  assert.deepEqual(
    (await store.list('another-story')).map((entry) => entry.slot),
    ['other'],
  );

  await store.delete(identity.storyId, 'newer');
  assert.deepEqual(
    (await store.list(identity.storyId)).map((entry) => entry.slot),
    ['older'],
  );
  assert.deepEqual(await store.list('no-saves-yet'), []);
  assert.throws(() => store.list(''), /Invalid story/u);
  await store.dispose();
});

test('completed scenes persist per story and slot without counting as checkpoints', async () => {
  const options = {indexedDB: new IDBFactory(), maxSlots: 1};
  const store = createDsl4SaveSlotStore(options);
  const otherTab = createDsl4SaveSlotStore(options);
  const save = await saveAtSecondWait();
  const storyId = save.storyId;

  await Promise.all([
    store.markSceneCompleted(storyId, 'intro'),
    otherTab.markSceneCompleted(storyId, 'river'),
    store.markSceneCompleted(storyId, 'intro'),
  ]);
  const defaultProgress = await store.getCompletedSceneIds(storyId);
  assert.deepEqual(new Set(defaultProgress), new Set(['intro', 'river']));
  assert.equal(defaultProgress.length, 2);
  assert.equal(await store.get(storyId, dsl4DefaultSaveSlot), null);
  assert.deepEqual(await store.list(storyId), []);
  await store.put('named', save, {completedSceneIds: defaultProgress});
  await store.markSceneCompleted(storyId, 'forest', 'named');
  await store.put('named', save);
  await assert.rejects(store.put('overflow', save), /Save slot limit exceeded/u);
  assert.deepEqual(await store.getCompletedSceneIds('another-story'), []);
  assert.deepEqual(await store.getCompletedSceneIds(storyId), defaultProgress);
  await store.dispose();
  await otherTab.dispose();

  const reopened = createDsl4SaveSlotStore(options);
  assert.deepEqual(await reopened.getCompletedSceneIds(storyId, 'named'), [
    ...defaultProgress,
    'forest',
  ]);
  assert.deepEqual(await reopened.getCompletedSceneIds(storyId), defaultProgress);
  assert.deepEqual(
    (await reopened.list(storyId)).map(({slot}) => slot),
    ['named'],
  );
  await reopened.delete(storyId, 'named');
  await reopened.markSceneCompleted(storyId, 'late-scene', 'named');
  assert.deepEqual(await reopened.getCompletedSceneIds(storyId, 'named'), []);
  assert.deepEqual(await reopened.getCompletedSceneIds(storyId), defaultProgress);
  await reopened.dispose();
});

/** A one-pixel JPEG, standing in for the stage picture taken at a save. */
const thumbnail =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

const entries: Dsl4SaveListEntry[] = [
  {
    slot: 'b',
    savedAt: '2026-02-01T09:30:00.000Z',
    sceneId: 'forest',
    actionIndex: 2,
    finished: false,
    thumbnail,
  },
  {
    slot: 'a',
    savedAt: '2026-01-01T09:30:00.000Z',
    sceneId: 'opening',
    actionIndex: 0,
    finished: true,
  },
];

function mountList(options: {fail?: Partial<Record<'save' | 'load', Error>>} = {}) {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  let saves = [...entries];
  const calls: string[] = [];
  const list = createDsl4SaveList({
    document,
    mount,
    listSaves: async () => {
      calls.push('list');
      return saves;
    },
    onLoad: (slot) => {
      calls.push(`load:${slot}`);
      if (options.fail?.load) throw options.fail.load;
    },
    onDelete: (slot) => {
      calls.push(`delete:${slot}`);
      saves = saves.filter((entry) => entry.slot !== slot);
    },
    onSave: () => {
      calls.push('save');
      if (options.fail?.save) throw options.fail.save;
      saves = [
        {
          slot: 'c',
          savedAt: '2026-03-01T09:30:00.000Z',
          sceneId: 'river',
          actionIndex: 1,
          finished: false,
        },
        ...saves,
      ];
    },
    onExit: () => {
      calls.push('exit');
    },
    onClose: (context) => calls.push(`close:${context}`),
  });
  const root = list.element as unknown as FakeElement;
  return {document, list, root, calls};
}

function rows(root: FakeElement) {
  return findByAttribute(root, 'data-dsl4-save-list-entry', 'b')
    .concat(findByAttribute(root, 'data-dsl4-save-list-entry', 'a'))
    .concat(findByAttribute(root, 'data-dsl4-save-list-entry', 'c'));
}

function action(root: FakeElement, slot: string, name: string) {
  return requireByAttribute(
    requireByAttribute(root, 'data-dsl4-save-list-entry', slot),
    'data-dsl4-save-list-action',
    name,
  );
}

test('from the title the list plays or deletes a save, and never saves or quits', async () => {
  const {list, root, calls} = mountList();
  await list.show({context: 'title', locale: 'ja'});
  assert.equal(rows(root).length, 2);
  assert.equal(
    requireByAttribute(
      requireByAttribute(root, 'data-dsl4-save-list-entry', 'b'),
      'data-dsl4-save-list-entry-position',
      'true',
    ).textContent,
    'シーン「forest」（3番目の命令）',
  );
  const picture = requireByAttribute(
    requireByAttribute(root, 'data-dsl4-save-list-entry', 'b'),
    'data-dsl4-save-list-entry-image',
    'true',
  ) as FakeElement & {src?: string; alt?: string};
  assert.equal(picture.src, thumbnail);
  assert.equal(picture.alt, 'シーン「forest」の画面');
  assert.equal(
    requireByAttribute(
      requireByAttribute(root, 'data-dsl4-save-list-entry', 'a'),
      'data-dsl4-save-list-entry-thumbnail',
      'true',
    ).textContent,
    '画面なし',
    'a save without a picture says so',
  );
  assert.equal(
    requireByAttribute(
      requireByAttribute(root, 'data-dsl4-save-list-entry', 'a'),
      'data-dsl4-save-list-entry-position',
      'true',
    ).textContent,
    '最後まで再生済み',
  );
  assert.equal(requireByAttribute(root, 'data-dsl4-save-list-action', 'save').hidden, true);
  assert.equal(requireByAttribute(root, 'data-dsl4-save-list-action', 'exit').hidden, true);
  assert.equal(requireByAttribute(root, 'data-dsl4-save-list-empty', 'true').hidden, true);

  action(root, 'b', 'delete').click();
  assert.deepEqual(calls, ['list'], 'the first press only asks to confirm');
  action(root, 'b', 'cancel-delete').click();
  action(root, 'b', 'delete').click();
  action(root, 'b', 'confirm-delete').click();
  await flush();
  assert.deepEqual(calls, ['list', 'delete:b', 'list']);
  assert.equal(rows(root).length, 1);
  assert.equal(
    requireByAttribute(root, 'data-dsl4-save-list-status', 'true').textContent,
    '削除しました。',
  );

  action(root, 'a', 'load').click();
  await flush();
  assert.deepEqual(calls.slice(-1), ['load:a']);

  requireByAttribute(root, 'data-dsl4-save-list-action', 'back').click();
  assert.equal(list.isOpen(), false);
  assert.deepEqual(calls.slice(-1), ['close:title']);
});

test('while the story plays the list also saves the current point and quits', async () => {
  const {document, list, root, calls} = mountList();
  await list.show({context: 'playback', locale: 'en'});
  const save = requireByAttribute(root, 'data-dsl4-save-list-action', 'save');
  const exit = requireByAttribute(root, 'data-dsl4-save-list-action', 'exit');
  assert.equal(save.hidden, false);
  assert.equal(exit.hidden, false);
  assert.equal(
    requireByAttribute(root, 'data-dsl4-save-list-action', 'back').textContent,
    'Back to settings',
  );

  save.click();
  await flush();
  assert.deepEqual(calls, ['list', 'save', 'list']);
  assert.equal(rows(root).length, 3, 'the new save is listed');
  assert.equal(
    requireByAttribute(root, 'data-dsl4-save-list-status', 'true').textContent,
    'Saved.',
  );

  exit.click();
  await flush();
  assert.deepEqual(calls.slice(-1), ['exit']);

  const escape = document.dispatchKey('Escape');
  assert.equal(escape.propagationStopped, true, 'the settings underneath never see this Esc');
  assert.deepEqual(calls.slice(-1), ['close:playback']);

  list.dispose();
  assert.equal(document.listenerCount('keydown'), 0);
});

test('a refused save or load is explained and leaves the list open', async () => {
  const refusal = new Error('broadcastMessageAndWait needs saveSafe: true');
  const {list, root, calls} = mountList({fail: {save: refusal, load: new Error('gone')}});
  await list.show({context: 'playback', locale: 'ja'});
  requireByAttribute(root, 'data-dsl4-save-list-action', 'save').click();
  await flush();
  const status = requireByAttribute(root, 'data-dsl4-save-list-status', 'true');
  assert.equal(status.textContent, `保存できませんでした: ${refusal.message}`);
  assert.equal(status.getAttribute('data-dsl4-save-list-error'), 'true');
  assert.equal(list.isOpen(), true);
  assert.deepEqual(calls, ['list', 'save', 'list']);

  action(root, 'b', 'load').click();
  await flush();
  assert.equal(status.textContent, 'このセーブデータから再生できませんでした: gone');
});

test('a full slot store asks for a deletion instead of quoting the store error', async () => {
  const limit = Object.assign(new Error('Save slot limit exceeded'), {code: 'K4-SAVE-SLOT-LIMIT'});
  const {list, root} = mountList({fail: {save: limit}});
  await list.show({context: 'playback', locale: 'ja'});
  requireByAttribute(root, 'data-dsl4-save-list-action', 'save').click();
  await flush();
  assert.equal(
    requireByAttribute(root, 'data-dsl4-save-list-status', 'true').textContent,
    'セーブデータが上限に達しています。不要なセーブデータを削除してから保存してください。',
  );
});

test('an empty list says so', async () => {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const list = createDsl4SaveList({
    document,
    mount,
    listSaves: async () => [],
    onLoad() {},
    onDelete() {},
    onClose() {},
  });
  const root = list.element as unknown as FakeElement;
  await list.show({context: 'title', locale: 'en'});
  assert.equal(requireByAttribute(root, 'data-dsl4-save-list-empty', 'true').hidden, false);
  assert.equal(
    requireByAttribute(root, 'data-dsl4-save-list-empty', 'true').textContent,
    'There are no saved games.',
  );
});

test('the title offers the saved games, and says the start begins again, only when told', () => {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const calls: string[] = [];
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Website', close: 'Close', start: 'Start Kamishibai'},
      ja: {website: 'Webサイト', close: '閉じる', start: '紙芝居を始める'},
    },
    onWebsite: () => calls.push('website'),
    onClose: () => calls.push('close'),
    onSaveList: () => calls.push('save-list'),
  });
  const root = controls.element as unknown as FakeElement;
  const start = requireByAttribute(root, 'data-dsl4-title-action', 'start');
  const saveList = requireByAttribute(root, 'data-dsl4-title-action', 'save-list');
  controls.show('ja');
  assert.equal(saveList.hidden, true);
  assert.equal(start.textContent, '紙芝居を始める');

  controls.setSaveListVisible(true);
  assert.equal(saveList.hidden, false);
  assert.equal(saveList.textContent, 'セーブデータ一覧');
  assert.equal(start.textContent, '最初から再生');
  const event = saveList.dispatch('click');
  assert.equal(event.propagationStopped, true, 'opening the list does not start the story');
  assert.deepEqual(calls, ['save-list']);

  controls.show('en');
  assert.equal(start.textContent, 'Play from the beginning');
  assert.equal(saveList.textContent, 'Saved games');

  controls.setSaveListVisible(false);
  assert.equal(saveList.hidden, true);
  assert.equal(start.textContent, 'Start Kamishibai');
  controls.dispose();
  assert.equal(findByAttribute(mount, 'data-dsl4-title-action', 'save-list').length, 0);
});

test('the playback and menu settings offer the saved games for a savable story', () => {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const calls: string[] = [];
  let savable = true;
  const settings = createDsl4PlaybackSettings({
    document,
    mount,
    preferences: createDsl4PlaybackPreferences(),
    onClose() {},
    onOpenSaveList: () => calls.push('save-list'),
    canOpenSaveList: () => savable,
  });
  const root = settings.element as unknown as FakeElement;
  const section = requireByAttribute(root, 'data-dsl4-settings-section', 'saves');
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'playback'});
  assert.equal(section.hidden, false);
  const open = requireByAttribute(root, 'data-dsl4-settings-open', 'save-list');
  assert.equal(open.textContent, 'セーブデータ一覧');
  open.click();
  assert.deepEqual(calls, ['save-list']);
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'menu'});
  assert.equal(section.hidden, false);

  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'title'});
  assert.equal(section.hidden, true, 'the title has its own saved games action');

  savable = false;
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'playback'});
  assert.equal(section.hidden, true, 'a story without a save identity cannot be saved');
});
