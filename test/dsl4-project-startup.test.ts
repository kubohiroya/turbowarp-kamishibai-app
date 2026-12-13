import {test} from 'vitest';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDsl4ProductionSourceFrontend} from '../dist/builder/dsl4-source-frontend.js';
import {
  applyDsl4DefaultNavigationKeys,
  resolveDsl4ControlProfile,
} from '../dist/dsl4/control-profile-resolver.js';
import {readDsl4LoadedProject, readDsl4ProjectStartup} from '../src/dsl4/project-startup.ts';

test('a speech-only control profile does not bind a key that skips an operation wait', async () => {
  const schema = JSON.parse(
    await readFile(new URL('../schema/dsl-4.schema.json', import.meta.url), 'utf8'),
  );
  const parsed = createDsl4ProductionSourceFrontend(schema).parse(
    'kamishibai: "4.0"\ncontrols:\n  keymaps:\n    production:\n      Space: null\n      ArrowLeft: null\n      ArrowRight: null\n      ArrowUp: null\n      ArrowDown: null\nscenes:\n  intro:\n    - wait: 0.01\n',
    {sourceId: 'speech-only.k4.yml'},
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const profile = resolveDsl4ControlProfile(parsed.storyDocument, 'production');
  assert.equal(profile.ok, true);
  assert.ok('keymap' in profile);
  assert.deepEqual(profile.keymap, {});
  assert.deepEqual(
    applyDsl4DefaultNavigationKeys(parsed.storyDocument, 'production', profile.keymap),
    {},
  );
});
const component = (mode: unknown, startup: unknown) => ({application: {mode, startup}});
const bundled = (value: unknown) => ({
  extensionStorage: {kubohiroyakamishibai4: {components: {kubohiroyakamishibairuntime4: value}}},
});

test('startup waits for the loader guard and drops a cancelled load', async () => {
  let attempts = 0;
  const snapshot = await readDsl4LoadedProject(
    () => {
      if (++attempts < 3) throw new Error('Wait for project loading to finish before saving');
      return '{"ready":true}';
    },
    () => true,
    async () => {},
  );
  assert.deepEqual(snapshot, {ready: true});
  let current = true;
  assert.equal(
    await readDsl4LoadedProject(
      () => {
        throw new Error('Wait for project loading to finish before saving');
      },
      () => current,
      async () => {
        current = false;
      },
    ),
    undefined,
  );
  await assert.rejects(
    readDsl4LoadedProject(
      () => {
        throw new Error('Unrelated failure');
      },
      () => true,
    ),
    /Unrelated failure/,
  );
});
test('direct playback requires an explicit story setting in either runtime channel', () => {
  assert.equal(readDsl4ProjectStartup(bundled(component('story', 'story'))), 'story');
  assert.equal(
    readDsl4ProjectStartup({
      extensionStorage: {kubohiroyakamishibairuntime4: component('story', 'story')},
    }),
    'story',
  );
  for (const project of [
    null,
    {},
    bundled(component('story', undefined)),
    bundled(component('menu', 'story')),
    bundled(component('story', true)),
    bundled(component('story', 'title')),
  ]) {
    assert.equal(readDsl4ProjectStartup(project), 'title');
  }
  const ambiguous = bundled(component('story', 'story'));
  Object.assign(ambiguous.extensionStorage, {
    kubohiroyakamishibairuntime4: component('story', 'story'),
  });
  assert.equal(readDsl4ProjectStartup(ambiguous), 'title');
  const shared = component('story', 'story');
  const aliased = bundled(shared);
  Object.defineProperty(aliased.extensionStorage, 'kubohiroyakamishibairuntime4', {
    get: () => shared,
  });
  assert.equal(readDsl4ProjectStartup(aliased), 'story');
});
