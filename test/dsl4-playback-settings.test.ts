import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  dsl4NoPlaybackFeatures,
  resolveDsl4PlaybackFeatures,
  type Dsl4PlaybackFeatures,
} from '../src/dsl4/playback-features.js';
import {createDsl4AudioMixer} from '../src/dsl4/platform/audio-mixer.js';
import {
  createDsl4PlaybackPreferences,
  dsl4PlaybackPreferencesStorageKey,
} from '../src/dsl4/platform/playback-preferences.js';
import {
  createDsl4PlaybackSettings,
  type Dsl4RecognitionMirroring,
} from '../src/dsl4/platform/playback-settings.js';
import {createDsl4RuntimeTitleControls} from '../src/dsl4/platform/runtime-title-controls.js';
import {
  createFakeDocument,
  findByAttribute,
  requireByAttribute,
  type FakeElement,
} from './helpers/fake-dom.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    },
  };
}

const allFeatures: Dsl4PlaybackFeatures = Object.freeze({
  bgm: true,
  effects: true,
  skip: true,
  skipDefault: false,
  recognition: true,
});

test('features show only the settings a story uses, including nested actions', () => {
  assert.deepEqual(resolveDsl4PlaybackFeatures({scenes: []}), dsl4NoPlaybackFeatures);
  assert.deepEqual(resolveDsl4PlaybackFeatures(null), dsl4NoPlaybackFeatures);
  const story = {
    recognition: {navigation: {allowSkip: true}},
    scenes: [
      {
        id: 'opening',
        actions: [
          {command: 'bgm', args: {sound: 'Theme'}},
          {
            command: 'if',
            args: {then: [{command: 'sound', args: {sound: 'Ding'}}]},
          },
        ],
      },
    ],
  };
  assert.deepEqual(resolveDsl4PlaybackFeatures(story), {
    bgm: true,
    effects: true,
    skip: false,
    skipDefault: true,
    recognition: false,
  });
  assert.deepEqual(
    resolveDsl4PlaybackFeatures({
      scenes: [{actions: [{command: 'imageInputToChangeScene'}]}],
    }),
    {bgm: false, effects: false, skip: false, skipDefault: false, recognition: true},
  );
});

test('audio preferences persist per device while the skip choice stays in the session', () => {
  const storage = memoryStorage();
  const preferences = createDsl4PlaybackPreferences({globalObject: storage});
  let notified = 0;
  const unsubscribe = preferences.subscribe(() => notified++);
  assert.equal(preferences.getChannelFactor('bgm'), 1);
  preferences.setChannel('bgm', {volume: 40});
  preferences.setChannel('effects', {enabled: false});
  preferences.setSkipOverride(true);
  assert.equal(preferences.getChannelFactor('bgm'), 0.4);
  assert.equal(preferences.getChannelFactor('effects'), 0);
  assert.equal(notified, 3);
  preferences.setChannel('bgm', {volume: 40});
  assert.equal(notified, 3, 'an unchanged value does not notify');
  unsubscribe();

  const reloaded = createDsl4PlaybackPreferences({globalObject: storage});
  assert.deepEqual(reloaded.getSnapshot(), {
    bgm: {enabled: true, volume: 40},
    effects: {enabled: false, volume: 100},
    skipOverride: null,
  });
  assert.throws(() => preferences.setChannel('bgm', {volume: 101}), /0 to 100/u);
  assert.throws(() => preferences.setChannel('voice' as 'bgm', {}), /bgm or effects/u);
  assert.throws(() => preferences.setSkipOverride('yes' as unknown as boolean), /skip override/u);
});

test('damaged or refused storage falls back to full volume instead of muting', () => {
  const damaged = memoryStorage({
    [dsl4PlaybackPreferencesStorageKey]: JSON.stringify({bgm: {enabled: 'no', volume: 900}}),
  });
  assert.deepEqual(createDsl4PlaybackPreferences({globalObject: damaged}).getSnapshot().bgm, {
    enabled: true,
    volume: 100,
  });
  const refused = createDsl4PlaybackPreferences({
    globalObject: {
      get localStorage(): Storage {
        throw new Error('blocked');
      },
    },
  });
  refused.setChannel('effects', {volume: 20});
  assert.equal(refused.getChannelFactor('effects'), 0.2);
});

function fakePlayback(gain: number) {
  let resolveEnded!: () => void;
  const ended = new Promise<void>((resolve) => {
    resolveEnded = resolve;
  });
  const calls: string[] = [];
  const playback = {
    ended,
    currentTime: 0,
    paused: true,
    loop: false,
    gain,
    muted: false,
    playbackRate: 1,
    async play(options?: {gain?: number}) {
      calls.push(`play:${options?.gain ?? '-'}`);
    },
    pause() {},
    stop() {},
    async seek() {},
    setGain(value: number) {
      playback.gain = value;
      calls.push(`gain:${value}`);
    },
    setMuted() {},
    setPlaybackRate() {},
    dispose() {
      calls.push('dispose');
    },
  };
  return {playback, calls, end: resolveEnded};
}

test('the mixer scales authored gains and applies slider changes to live playbacks', async () => {
  const preferences = createDsl4PlaybackPreferences();
  const mixer = createDsl4AudioMixer(preferences);
  preferences.setChannel('effects', {volume: 50});
  const created: {gain?: number}[] = [];
  let latest = fakePlayback(0);
  const create = mixer.playbackFactory('effects', async (_source, options) => {
    created.push({...(options?.gain === undefined ? {} : {gain: options.gain})});
    latest = fakePlayback(options?.gain ?? 1);
    return latest.playback;
  });
  const playback = await create({asset: 'Ding'}, {gain: 0.8});
  assert.deepEqual(created, [{gain: 0.4}]);
  assert.equal(playback.gain, 0.8, 'the story still reads the gain it authored');
  await playback.play({gain: 0.6});
  playback.setGain(1);
  preferences.setChannel('effects', {volume: 25});
  preferences.setChannel('effects', {enabled: false});
  assert.deepEqual(latest.calls, ['play:0.3', 'gain:0.5', 'gain:0.25', 'gain:0']);
  assert.equal(mixer.liveCount('effects'), 1);
  playback.dispose();
  assert.equal(mixer.liveCount('effects'), 0);
  preferences.setChannel('effects', {enabled: true});
  assert.deepEqual(latest.calls.at(-1), 'dispose', 'a disposed playback is left alone');

  const voiceGains: number[] = [];
  let endVoice!: () => void;
  const voiceFactory = mixer.voiceFactory('bgm', (_assetId, options) => {
    voiceGains.push(options.gain);
    return {
      ended: new Promise<void>((resolve) => {
        endVoice = resolve;
      }),
      setGain: (gain: number) => voiceGains.push(gain),
      stop() {},
    };
  });
  preferences.setChannel('bgm', {volume: 50});
  const voice = voiceFactory('Theme', {gain: 1}) as {setGain(gain: number): unknown};
  voice.setGain(0.5);
  preferences.setChannel('bgm', {volume: 100});
  assert.deepEqual(voiceGains, [0.5, 0.25, 0.5]);
  endVoice();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(mixer.liveCount('bgm'), 0, 'an ended voice stops following the slider');
  mixer.dispose();
});

function mountSettings(
  options: {
    canOpenCamera?: boolean;
    onOpenRecognition?: boolean;
    /**
     * The recognition input the runtime reports, or null for a runtime that cannot turn it round.
     * Leaving it out offers no such control at all, as a host that never wired one.
     */
    recognitionMirroring?: Dsl4RecognitionMirroring | null;
    /** A runtime that refuses the change, the way a released composition does. */
    refuseRecognitionMirroring?: boolean;
  } = {},
) {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const preferences = createDsl4PlaybackPreferences();
  const calls: string[] = [];
  let recognitionMirroring = options.recognitionMirroring ?? null;
  const settings = createDsl4PlaybackSettings({
    document,
    mount,
    preferences,
    onClose: (context) => calls.push(`close:${context}`),
    onReturnToTitle: () => calls.push('return-to-title'),
    onOpenCamera: () => calls.push('camera'),
    canOpenCamera: () => options.canOpenCamera ?? true,
    ...(options.onOpenRecognition === false
      ? {}
      : {onOpenRecognition: () => calls.push('recognition')}),
    ...(options.recognitionMirroring === undefined
      ? {}
      : {
          getRecognitionMirroring: () => recognitionMirroring,
          setRecognitionMirroring: (mode: Dsl4RecognitionMirroring) => {
            calls.push(`recognition-input:${mode}`);
            if (options.refuseRecognitionMirroring) throw new Error('composition released');
            recognitionMirroring = mode;
          },
        }),
  });
  const root = settings.element as unknown as FakeElement;
  return {
    document,
    mount,
    preferences,
    settings,
    root,
    calls,
    readRecognitionMirroring: () => recognitionMirroring,
  };
}

function section(root: FakeElement, name: string) {
  return requireByAttribute(root, 'data-dsl4-settings-section', name);
}

test('authoring settings dispatch both build profiles and prevent re-entry while saving', () => {
  const document = createFakeDocument();
  const builds: string[] = [];
  const state = {enabled: false, busy: false, status: '作品フォルダーを開いてください'};
  const settings = createDsl4PlaybackSettings({
    document,
    mount: document.body,
    preferences: createDsl4PlaybackPreferences(),
    onClose() {},
    onOpenStoryFile() {},
    onBuild: (profile) => builds.push(profile),
    getBuildState: () => state,
  });
  const root = settings.element as unknown as FakeElement;
  settings.show({features: allFeatures, locale: 'ja', context: 'title'});
  const source = requireByAttribute(root, 'data-dsl4-settings-build', 'source');
  const compiled = requireByAttribute(root, 'data-dsl4-settings-build', 'compiled');
  assert.equal(source.disabled, true);
  assert.equal(compiled.disabled, true);
  state.enabled = true;
  settings.refreshBuild();
  source.click();
  compiled.click();
  state.busy = true;
  state.status = '保存中';
  settings.refreshBuild();
  assert.equal(
    requireByAttribute(root, 'data-dsl4-settings-build-status', 'true').textContent,
    '保存中',
  );
  source.click();
  settings.close();
  assert.equal(settings.isOpen(), true);
  assert.deepEqual(builds, ['source', 'compiled']);
  state.busy = false;
  settings.refreshBuild();
  settings.close();
  assert.equal(settings.isOpen(), false);
  settings.show({features: allFeatures, locale: 'ja', context: 'playback'});
  assert.equal(section(root, 'source').hidden, true);
  settings.dispose();
});

test('the title shows device audio settings and the supported story settings', () => {
  const {settings, root} = mountSettings();
  settings.show({features: {...dsl4NoPlaybackFeatures, bgm: true}, locale: 'ja', context: 'title'});
  assert.equal(section(root, 'source').hidden, true);
  assert.equal(section(root, 'audio').hidden, false);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-channel-row', 'bgm').hidden, false);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-channel-row', 'effects').hidden, false);
  assert.equal(section(root, 'progress').hidden, true);
  assert.equal(section(root, 'recognition').hidden, true);
  assert.equal(findByAttribute(root, 'data-dsl4-settings-empty', 'true').length, 0);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-paused', 'true').hidden, true);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-done', 'true').textContent, '閉じる');

  settings.show({features: dsl4NoPlaybackFeatures, locale: 'en', context: 'title'});
  assert.equal(findByAttribute(root, 'data-dsl4-settings-empty', 'true').length, 0);
  assert.equal(section(root, 'audio').hidden, false);
});

test('skip follows the story until the person overrides it, and can return to the story', () => {
  const {settings, root, preferences} = mountSettings();
  settings.show({features: {...allFeatures, skipDefault: true}, locale: 'en', context: 'title'});
  const skip = requireByAttribute(root, 'data-dsl4-settings-skip', 'true') as FakeElement & {
    checked: boolean;
  };
  const reset = requireByAttribute(root, 'data-dsl4-settings-skip-reset', 'true');
  assert.equal(skip.checked, true, 'the story default is shown');
  assert.equal(reset.hidden, true);
  skip.checked = false;
  skip.dispatch('change');
  assert.equal(preferences.getSkipOverride(), false);
  assert.equal(reset.hidden, false);
  reset.click();
  assert.equal(preferences.getSkipOverride(), null);
  assert.equal(skip.checked, true);
});

test('BGM and sound effects switch and change volume independently', () => {
  const {settings, root, preferences} = mountSettings();
  settings.show({features: allFeatures, locale: 'en', context: 'playback'});
  const bgmVolume = requireByAttribute(root, 'data-dsl4-settings-volume', 'bgm');
  const effectsToggle = requireByAttribute(
    root,
    'data-dsl4-settings-channel',
    'effects',
  ) as FakeElement & {
    checked: boolean;
  };
  bgmVolume.value = '35';
  bgmVolume.dispatch('input');
  effectsToggle.checked = false;
  effectsToggle.dispatch('change');
  assert.deepEqual(preferences.getSnapshot().bgm, {enabled: true, volume: 35});
  assert.deepEqual(preferences.getSnapshot().effects, {enabled: false, volume: 100});
  assert.equal(
    requireByAttribute(root, 'data-dsl4-settings-volume', 'effects').disabled,
    true,
    'a switched-off channel disables its slider',
  );
  assert.equal(
    requireByAttribute(root, 'data-dsl4-settings-volume-value', 'bgm').textContent,
    '35',
  );
});

test('camera and Teachable Machine open their own panels when the story recognizes', () => {
  const {settings, root, calls} = mountSettings({canOpenCamera: false});
  settings.show({features: allFeatures, locale: 'en', context: 'title'});
  const camera = requireByAttribute(root, 'data-dsl4-settings-open', 'camera');
  const compute = requireByAttribute(root, 'data-dsl4-settings-open', 'recognition');
  assert.equal(camera.hidden, true, 'no camera entry to open in this host');
  assert.equal(compute.hidden, false);
  compute.click();
  assert.deepEqual(calls, ['recognition']);

  const other = mountSettings({onOpenRecognition: false});
  other.settings.show({features: allFeatures, locale: 'en', context: 'title'});
  requireByAttribute(other.root, 'data-dsl4-settings-open', 'camera').click();
  assert.equal(
    requireByAttribute(other.root, 'data-dsl4-settings-open', 'recognition').hidden,
    true,
  );
  assert.deepEqual(other.calls, ['camera']);
});

test('the recognition input is offered only by a runtime that can turn it round', () => {
  const {settings, root, calls, readRecognitionMirroring} = mountSettings({
    recognitionMirroring: 'mirrored',
  });
  settings.show({features: allFeatures, locale: 'ja', context: 'playback'});
  const row = requireByAttribute(root, 'data-dsl4-settings-recognition-input-row', 'true');
  const select = requireByAttribute(
    root,
    'data-dsl4-settings-recognition-input',
    'true',
  ) as FakeElement & {value: string};
  assert.equal(row.hidden, false);
  assert.equal(select.value, 'mirrored');
  assert.deepEqual(
    select.children.map((option) => (option as FakeElement).textContent),
    ['左右反転（インカメラ）', 'そのまま（通常カメラ）'],
  );

  select.value = 'unmirrored';
  select.dispatch('change');
  assert.deepEqual(calls, ['recognition-input:unmirrored']);
  assert.equal(readRecognitionMirroring(), 'unmirrored');
  assert.equal(select.value, 'unmirrored', 'the screen shows what the runtime now holds');

  // A story that does not recognize keeps the whole section out, control and all.
  settings.show({
    features: {...allFeatures, recognition: false},
    locale: 'ja',
    context: 'playback',
  });
  assert.equal(section(root, 'recognition').hidden, true);
  assert.equal(
    requireByAttribute(root, 'data-dsl4-settings-recognition-input-row', 'true').hidden,
    true,
  );
});

test('a runtime without the recognition input block is not offered one', () => {
  const absent = mountSettings();
  absent.settings.show({features: allFeatures, locale: 'en', context: 'playback'});
  assert.equal(
    requireByAttribute(absent.root, 'data-dsl4-settings-recognition-input-row', 'true').hidden,
    true,
    'no host wiring, no control',
  );

  // Wired, but no Teachable Machine composition in reach yet: the getter answers null.
  const pending = mountSettings({recognitionMirroring: null});
  pending.settings.show({features: allFeatures, locale: 'en', context: 'playback'});
  assert.equal(
    requireByAttribute(pending.root, 'data-dsl4-settings-recognition-input-row', 'true').hidden,
    true,
  );
  // The panels the section already offered are untouched by the missing control.
  assert.equal(section(pending.root, 'recognition').hidden, false);
});

test('a refused recognition input change leaves the screen showing what the runtime holds', () => {
  const {settings, root, readRecognitionMirroring} = mountSettings({
    recognitionMirroring: 'mirrored',
    refuseRecognitionMirroring: true,
  });
  settings.show({features: allFeatures, locale: 'en', context: 'playback'});
  const select = requireByAttribute(
    root,
    'data-dsl4-settings-recognition-input',
    'true',
  ) as FakeElement & {value: string};
  select.value = 'unmirrored';
  select.dispatch('change');
  assert.equal(readRecognitionMirroring(), 'mirrored', 'the runtime kept its own mode');
  assert.equal(select.value, 'mirrored', 'and the screen followed it back');
});

test('closing reports the context it was opened in, from the button, backdrop, or Esc', () => {
  const {document, settings, root, calls} = mountSettings();
  settings.show({features: allFeatures, locale: 'ja', context: 'playback'});
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-paused', 'true').hidden, false);
  assert.equal(
    requireByAttribute(root, 'data-dsl4-settings-done', 'true').textContent,
    '再生に戻る',
  );
  const escape = document.dispatchKey('Escape');
  assert.equal(escape.propagationStopped, true, 'the story keymap never sees this Esc');
  assert.equal(settings.isOpen(), false);

  settings.show({features: allFeatures, locale: 'en', context: 'title'});
  root.dispatch('click');
  settings.show({features: allFeatures, locale: 'en', context: 'playback'});
  requireByAttribute(root, 'data-dsl4-settings-done', 'true').click();

  settings.show({features: allFeatures, locale: 'ja', context: 'title'});
  assert.equal(section(root, 'progress').hidden, false);
  assert.equal(section(root, 'recognition').hidden, false);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-paused', 'true').hidden, true);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-return-to-title', 'true').hidden, true);
  const done = requireByAttribute(root, 'data-dsl4-settings-done', 'true');
  assert.equal(done.textContent, '閉じる');
  done.click();
  assert.deepEqual(calls, ['close:playback', 'close:title', 'close:playback', 'close:title']);

  const ignored = document.dispatchKey('Escape');
  assert.equal(ignored.propagationStopped, false, 'a closed screen leaves Esc alone');

  settings.hide();
  settings.dispose();
  assert.equal(document.listenerCount('keydown'), 0);
  assert.equal(findByAttribute(document.body, 'data-dsl4-playback-settings', 'true').length, 0);
});

test('returning to the title is offered during playback and closes without resuming', () => {
  const {settings, root, calls} = mountSettings();
  settings.show({features: allFeatures, locale: 'ja', context: 'title'});
  const button = requireByAttribute(root, 'data-dsl4-settings-return-to-title', 'true');
  assert.equal(button.hidden, true);
  button.click();
  assert.equal(settings.isOpen(), true);

  settings.show({features: allFeatures, locale: 'ja', context: 'playback'});
  assert.equal(button.hidden, false);
  assert.equal(button.textContent, 'タイトルに戻る');
  settings.setLocale('en');
  assert.equal(button.textContent, 'Back to title');
  button.click();
  assert.equal(settings.isOpen(), false);
  assert.deepEqual(calls, ['return-to-title']);
});

test('the title offers Config without starting the story', () => {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const calls: string[] = [];
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Website', close: 'Close', start: 'Start', config: 'Config'},
      ja: {website: 'Webサイト', close: '閉じる', start: '始める', config: '設定'},
    },
    onWebsite: () => calls.push('website'),
    onClose: () => calls.push('close'),
    onConfig: () => calls.push('config'),
  });
  const root = controls.element as unknown as FakeElement;
  const config = requireByAttribute(root, 'data-dsl4-title-action', 'config');
  assert.equal(config.getAttribute('aria-label'), 'Config');
  controls.show('ja');
  assert.equal(config.getAttribute('aria-label'), '設定');
  const event = config.dispatch('click');
  assert.equal(event.propagationStopped, true);
  assert.deepEqual(calls, ['config']);
  controls.dispose();
  assert.equal(findByAttribute(mount, 'data-dsl4-title-action', 'config').length, 0);

  const withoutConfig = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {en: {website: 'W', close: 'C'}, ja: {website: 'W', close: 'C'}},
    onWebsite() {},
    onClose() {},
  });
  assert.equal(
    findByAttribute(
      withoutConfig.element as unknown as FakeElement,
      'data-dsl4-title-action',
      'config',
    ).length,
    0,
  );
});

test('language controls are independent and reflect each channel offered by the work', async () => {
  const {createDsl4LocalizedPlayback} = await import('../src/dsl4/localized-playback.js');
  const localization = createDsl4LocalizedPlayback({
    default: 'ja',
    tracks: {
      ja: {lines: {opening: {first: {subtitle: '最初', voiceAsset: 'voiceJa'}}}},
      en: {lines: {opening: {first: {subtitle: 'First', voiceAsset: null}}}},
    },
  });
  const {settings, root} = mountSettings();
  settings.show({features: {...allFeatures, localization}, locale: 'ja', context: 'playback'});
  assert.equal(section(root, 'audio').hidden, false);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-paused', 'true').hidden, true);
  assert.equal(section(root, 'languages').hidden, false);
  assert.equal(requireByAttribute(root, 'data-dsl4-settings-paused', 'true').hidden, true);
  const subtitle = requireByAttribute(root, 'data-dsl4-settings-language', 'subtitle');
  const voice = requireByAttribute(root, 'data-dsl4-settings-language', 'voiceAsset');
  const radio = (group: FakeElement, value: string) =>
    requireByAttribute(group, 'data-dsl4-settings-language-value', value) as FakeElement & {
      checked: boolean;
    };
  assert.equal(subtitle.tagName, 'FIELDSET');
  assert.equal(subtitle.children[0]?.textContent, '字幕');
  assert.equal(radio(subtitle, 'ja').type, 'radio');
  assert.equal(radio(subtitle, 'ja').checked, true);
  assert.equal(radio(voice, 'ja').checked, true);
  assert.equal(findByAttribute(voice, 'data-dsl4-settings-language-value', 'en').length, 0);
  const english = radio(subtitle, 'en');
  english.checked = true;
  english.dispatch('change');
  assert.equal(radio(subtitle, 'ja').checked, false);
  assert.equal(radio(subtitle, 'en'), english, 'the focused control is not replaced');
  assert.equal(radio(voice, 'ja').checked, true, 'changing subtitles keeps the voice');
  const off = radio(voice, '');
  off.checked = true;
  off.dispatch('change');
  assert.deepEqual(localization.getSelection(), {subtitle: 'en', voiceAsset: null});
  settings.show({features: allFeatures, context: 'playback'});
  assert.equal(section(root, 'languages').hidden, true);
});

test('the settings offer both audio channels for a story without audio in every context', () => {
  const {settings, root, preferences} = mountSettings();
  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'playback'});
  assert.equal(section(root, 'audio').hidden, false);
  for (const channel of ['bgm', 'effects']) {
    assert.equal(
      requireByAttribute(root, 'data-dsl4-settings-channel-row', channel).hidden,
      false,
      `${channel} is offered even before the story has used it`,
    );
  }
  const effects = requireByAttribute(root, 'data-dsl4-settings-volume', 'effects');
  effects.value = '40';
  effects.dispatch('input');
  assert.equal(preferences.getSnapshot().effects.volume, 40);

  settings.show({features: dsl4NoPlaybackFeatures, locale: 'ja', context: 'title'});
  assert.equal(section(root, 'audio').hidden, false);
  assert.equal(effects.value, '40');
  assert.equal(findByAttribute(root, 'data-dsl4-settings-empty', 'true').length, 0);
});
