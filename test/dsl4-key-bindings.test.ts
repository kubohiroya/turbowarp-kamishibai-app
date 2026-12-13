import {
  dsl4PlaybackCommands,
  normalizeDsl4PlaybackKeyBindings,
} from '../src/dsl4/playback-controls.js';
import {
  applyDsl4DefaultNavigationKeys,
  resolveDsl4ControlProfile,
} from '../src/dsl4/control-profile-resolver.js';
import assert from 'node:assert/strict';
import {test} from 'vitest';

import {applyDsl4KeyBindings, isDsl4KeyBindingCode} from '../src/dsl4/keymap-overrides.js';
import {createDsl4NavigationSession} from '../src/dsl4/navigation-session.js';
import {dsl4NoPlaybackFeatures} from '../src/dsl4/playback-features.js';
import {
  createDsl4PlaybackPreferences,
  dsl4KeyBindingsStorageKey,
} from '../src/dsl4/platform/playback-preferences.js';
import {createDsl4PlaybackSettings} from '../src/dsl4/platform/playback-settings.js';
import {dsl4TestSourceFrontend as frontend} from './helpers/dsl4-test-frontend.ts';
import {requireSession} from './helpers/result-outcome.ts';
import {requireRecord} from './helpers/require-value.ts';
import {createFakeDocument, requireByAttribute, type FakeElement} from './helpers/fake-dom.ts';

// Sorted by key, as the control profile resolver hands it to the session.
const storyKeymap = Object.freeze({
  ArrowLeft: 'history.previousAction',
  ArrowRight: 'navigation.nextAction',
  KeyN: 'navigation.nextScene',
  Space: 'navigation.nextAction',
});

test('a binding moves its command to the chosen key and never adds a command', () => {
  assert.deepEqual(applyDsl4KeyBindings(storyKeymap, null), storyKeymap);
  assert.deepEqual(applyDsl4KeyBindings(storyKeymap, {'navigation.nextAction': 'Enter'}), {
    ArrowLeft: 'history.previousAction',
    Enter: 'navigation.nextAction',
    KeyN: 'navigation.nextScene',
  });
  assert.deepEqual(
    applyDsl4KeyBindings(storyKeymap, {'navigation.nextScene': 'ArrowLeft'}),
    {
      ArrowLeft: 'navigation.nextScene',
      ArrowRight: 'navigation.nextAction',
      Space: 'navigation.nextAction',
    },
    'a key another command had moves away from it',
  );
  assert.deepEqual(
    applyDsl4KeyBindings(storyKeymap, {
      'history.previousScene': 'KeyP',
      'navigation.nextAction': 'Escape',
    }),
    storyKeymap,
    'a command the story lacks, or a reserved key, changes nothing',
  );
  for (const code of ['Escape', 'Tab', 'ShiftLeft', 'MetaRight', '', 'a b']) {
    assert.equal(isDsl4KeyBindingCode(code), false, code);
  }
  for (const code of ['Enter', 'KeyA', 'Digit1', 'ArrowUp', 'Space']) {
    assert.equal(isDsl4KeyBindingCode(code), true, code);
  }
});

test('key bindings belong to the device and survive a reload; damaged ones are dropped', () => {
  const values = new Map<string, string>([
    [
      dsl4KeyBindingsStorageKey,
      JSON.stringify({
        'navigation.nextAction': 'Enter',
        bad: 'KeyA',
        'navigation.nextScene': 'Escape',
      }),
    ],
  ]);
  const globalObject = {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    },
  };
  const preferences = createDsl4PlaybackPreferences({globalObject});
  assert.deepEqual(preferences.getKeyBindings(), {'navigation.nextAction': 'Enter'});
  let notified = 0;
  preferences.subscribe(() => (notified += 1));
  preferences.setKeyBinding('history.previousAction', 'KeyB');
  assert.equal(notified, 1);
  preferences.setKeyBinding('playback.togglePause', 'KeyP');
  assert.throws(
    () => preferences.setKeyBinding('navigation.nextAction', 'Escape'),
    /cannot be bound/u,
  );
  const reloaded = createDsl4PlaybackPreferences({globalObject});
  assert.deepEqual(reloaded.getKeyBindings(), {
    'navigation.nextAction': 'Enter',
    'history.previousAction': 'KeyB',
    'playback.togglePause': 'KeyP',
  });
  reloaded.setKeyBinding('navigation.nextAction', null);
  reloaded.resetKeyBindings();
  assert.deepEqual(createDsl4PlaybackPreferences({globalObject}).getKeyBindings(), {});
});

test('a running story follows a rebound key at once', async () => {
  const parsed = frontend.parse(`kamishibai: '4.0'
controls:
  keymaps:
    production: {Space: navigation.nextAction}
scenes:
  opening:
    - wait: 30
    - wait: 30
`);
  assert(parsed.ok, JSON.stringify(parsed.diagnostics));
  const created = createDsl4NavigationSession({
    storyDocument: parsed.storyDocument,
    controlProfile: 'production',
    port: {
      wait(_payload: unknown, ctx: unknown) {
        const {signal} = ctx as {signal: AbortSignal};
        return new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), {once: true}),
        );
      },
    },
  });
  assert('session' in created);
  const session = created.session as unknown as {
    start(): Promise<unknown>;
    setKeyBindings(bindings: Readonly<Record<string, string>> | null): void;
    getKeymaps(): {story: Record<string, string>; effective: Record<string, string>};
    handleKeyDown(event: Record<string, unknown>): boolean;
    whenInputIdle(): Promise<unknown>;
    getState(): {runtime: {actionIndex: unknown}};
    dispose(): Promise<void>;
  };
  const running = session.start();
  const flush = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
  };
  await flush();
  const press = (code: string) =>
    session.handleKeyDown({code, repeat: false, preventDefault() {}, stopPropagation() {}});

  session.setKeyBindings({'navigation.nextAction': 'Enter'});
  assert.deepEqual(session.getKeymaps(), {
    story: {Space: 'navigation.nextAction'},
    effective: {Enter: 'navigation.nextAction'},
  });
  assert.equal(press('Space'), false, 'the story key no longer advances');
  assert.equal(press('Enter'), true);
  await session.whenInputIdle();
  await flush();
  assert.equal(session.getState().runtime.actionIndex, 1);

  session.setKeyBindings(null);
  assert.equal(press('Space'), true, 'null returns to the story keys');
  await session.dispose();
  await running;
});

function mountSettings(
  keymaps: {story: Record<string, string>; effective: Record<string, string>} | null,
) {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const preferences = createDsl4PlaybackPreferences();
  let current = keymaps;
  // The entry applies a change to the story; here the effective keymap follows the bindings.
  preferences.subscribe(() => {
    if (current) {
      current = {
        story: current.story,
        effective: {
          ...applyDsl4KeyBindings(
            current.story,
            normalizeDsl4PlaybackKeyBindings(preferences.getKeyBindings()),
            dsl4PlaybackCommands,
          ),
        },
      };
    }
  });
  const settings = createDsl4PlaybackSettings({
    document,
    mount,
    preferences,
    onClose() {},
    getKeymaps: () => current,
  });
  return {document, preferences, settings, root: settings.element as unknown as FakeElement};
}

test('Esc settings list the story commands with their keys, and move one to a pressed key', () => {
  const {document, preferences, settings, root} = mountSettings({
    story: storyKeymap,
    effective: storyKeymap,
  });
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'playback'});
  const section = requireByAttribute(root, 'data-dsl4-settings-section', 'keys');
  assert.equal(section.hidden, false);
  const codes = (command: string) =>
    requireByAttribute(root, 'data-dsl4-settings-key-codes', command).textContent;
  const row = (command: string) =>
    requireByAttribute(root, 'data-dsl4-settings-key-name', command).textContent ?? '';
  assert.match(row('navigation.nextAction'), /次のセリフ・字幕へ/u);
  assert.match(row('history.previousAction'), /前のセリフ・字幕へ/u);
  assert.match(row('navigation.nextScene'), /次のシーンへ/u);
  assert.equal(codes('navigation.nextAction'), '→ / スペース');
  assert.equal(codes('navigation.nextScene'), 'N');
  const reset = requireByAttribute(root, 'data-dsl4-settings-keys-reset', 'true');
  assert.equal(reset.hidden, true);

  requireByAttribute(root, 'data-dsl4-settings-key-change', 'navigation.nextAction').click();
  assert.equal(codes('navigation.nextAction'), 'キーを押してください…');
  const assigned = document.dispatchKey('Enter');
  assert.equal(assigned.propagationStopped, true, 'the story never sees the key being assigned');
  assert.equal(settings.isOpen(), true);
  assert.deepEqual(preferences.getKeyBindings(), {'navigation.nextAction': 'Enter'});
  assert.equal(codes('navigation.nextAction'), 'Enter');
  assert.equal(reset.hidden, false);

  requireByAttribute(root, 'data-dsl4-settings-key-change', 'navigation.nextScene').click();
  document.dispatchKey('Escape');
  assert.equal(settings.isOpen(), true, 'Esc while choosing a key cancels the choice only');
  assert.equal(codes('navigation.nextScene'), 'N');

  reset.click();
  assert.deepEqual(preferences.getKeyBindings(), {});
  assert.equal(codes('navigation.nextAction'), '→ / スペース');

  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'title'});
  assert.equal(section.hidden, false, 'the title lists the same story keys');
  assert.equal(codes('navigation.nextAction'), '→ / スペース');
});

test('a story without a keymap shows no key controls', () => {
  const {settings, root} = mountSettings(null);
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'en', context: 'playback'});
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-section', 'keys').hidden, true);
});

test('Esc settings expose Play / pause with Space and can rebind and reset it', () => {
  const keymap = {ArrowRight: 'navigation.nextAction', Space: 'playback.togglePause'};
  const {document, settings, root} = mountSettings({story: keymap, effective: keymap});
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'playback'});
  const command = 'playback.togglePause';
  const codes = () => requireByAttribute(root, 'data-dsl4-settings-key-codes', command).textContent;
  assert.equal(
    requireByAttribute(root, 'data-dsl4-settings-key-name', command).textContent,
    '再生・一時停止',
  );
  assert.equal(codes(), 'スペース');
  requireByAttribute(root, 'data-dsl4-settings-key-change', command).click();
  document.dispatchKey('KeyP');
  assert.equal(codes(), 'P');
  requireByAttribute(root, 'data-dsl4-settings-keys-reset', 'true').click();
  assert.equal(codes(), 'スペース');
});

test('Esc lists exactly the five standard controls for a migrated story and saved keys', () => {
  const parsed = frontend.parse(`kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: navigation.nextAction
      KeyP: rehearsal.skipPose
      ArrowRight: rehearsal.skipAction
      ArrowDown: rehearsal.skipScene
      ArrowLeft: history.previousAction
      ArrowUp: history.previousScene
scenes:
  opening: []
`);
  assert(parsed.ok);
  const profile = resolveDsl4ControlProfile(parsed.storyDocument, 'production', {
    historyNavigationAvailable: true,
  });
  assert(profile.ok && 'keymap' in profile);
  const keymap = applyDsl4DefaultNavigationKeys(
    parsed.storyDocument,
    'production',
    profile.keymap as Readonly<Record<string, string>>,
  );
  const {document, preferences, settings, root} = mountSettings({story: keymap, effective: keymap});
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'playback'});
  const names = (element: FakeElement = root): string[] => [
    ...(element.attributes.has('data-dsl4-settings-key-name') ? [element.textContent] : []),
    ...element.children.flatMap((child) => names(child)),
  ];
  assert.deepEqual(names(), [
    '再生・一時停止',
    '前のセリフ・字幕へ',
    '次のセリフ・字幕へ',
    '前のシーンへ',
    '次のシーンへ',
  ]);
  const codes = (command: string) =>
    requireByAttribute(root, 'data-dsl4-settings-key-codes', command).textContent;
  assert.deepEqual(dsl4PlaybackCommands.map(codes), ['スペース', '←', '→', '↑', '↓']);
  preferences.setKeyBinding('rehearsal.skipPose', 'Space');
  preferences.setKeyBinding('rehearsal.skipAction', 'KeyN');
  settings.refresh();
  assert.equal(codes('playback.togglePause'), 'スペース');
  assert.equal(codes('navigation.nextAction'), 'N');
  requireByAttribute(root, 'data-dsl4-settings-key-change', 'navigation.nextAction').click();
  document.dispatchKey('Enter');
  assert.equal(
    codes('navigation.nextAction'),
    'Enter',
    'a current binding wins over a saved legacy alias',
  );
  requireByAttribute(root, 'data-dsl4-settings-keys-reset', 'true').click();
  assert.deepEqual(dsl4PlaybackCommands.map(codes), ['スペース', '←', '→', '↑', '↓']);
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'en', context: 'title'});
  assert.deepEqual(names(), [
    'Play / pause',
    'Previous dialogue / caption',
    'Next dialogue / caption',
    'Previous scene',
    'Next scene',
  ]);
});

test('standard playback can assign a control without an authored default key', async () => {
  const parsed = frontend.parse(`kamishibai: '4.0'
controls:
  keymaps:
    production: {ArrowLeft: null, ArrowUp: null, ArrowDown: null}
assets: {HeroIdle: 'costume:Hero'}
actors: {Hero: HeroIdle}
scenes:
  opening:
    - Hero.say: {text: line1, waitFor: advance}
    - Hero.say: {text: line2, waitFor: advance}
    - Hero.say: {text: line3, waitFor: advance}
`);
  assert(parsed.ok);
  const shown: string[] = [];
  const created = createDsl4NavigationSession({
    storyDocument: parsed.storyDocument,
    controlProfile: 'production',
    defaultNavigationKeysEnabled: true,
    playbackNavigationBoundariesEnabled: true,
    playbackTextNavigationEnabled: true,
    speechAdvanceTypewriterEnabled: true,
    port: {
      say(
        {text}: {text: string},
        {signal, previewNavigationText}: {signal: AbortSignal; previewNavigationText?: boolean},
      ) {
        shown.push(text);
        if (previewNavigationText) return;
        return new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), {once: true}),
        );
      },
    },
  });
  assert(created.ok && 'session' in created);
  const session = requireSession(created) as ReturnType<typeof requireSession> & {
    getKeymaps(): {story: Record<string, string>; effective: Record<string, string>};
    setKeyBindings(bindings: Record<string, string> | null): void;
    dispose(): Promise<unknown>;
  };
  assert(!Object.values(session.getKeymaps().story).includes('history.previousAction'));
  session.setKeyBindings({'history.previousAction': 'KeyB', 'rehearsal.skipPose': 'KeyP'});
  assert.equal(session.getKeymaps().effective.KeyB, 'history.previousAction');
  assert.equal(session.getKeymaps().effective.KeyP, undefined);
  const running = session.start();
  try {
    await Promise.resolve();
    session.handleKeyDown(
      Object.assign(new Event('keydown', {cancelable: true}), {code: 'ArrowRight'}),
    );
    await session.whenInputIdle();
    assert.equal(shown.at(-1), 'line2');
    for (const code of ['Space', 'ArrowRight', 'KeyB']) {
      const event = Object.assign(new Event('keydown', {cancelable: true}), {code});
      assert(session.handleKeyDown(event));
      await session.whenInputIdle();
      const runtime = requireRecord(session.getState().runtime, 'runtime');
      assert.equal(shown.at(-1), code === 'ArrowRight' ? 'line3' : 'line2', code);
      assert.equal(runtime.status, 'paused');
    }
    session.setKeyBindings(null);
    assert.equal(session.getKeymaps().effective.KeyB, undefined);
  } finally {
    await session.dispose();
    await running;
  }
});
