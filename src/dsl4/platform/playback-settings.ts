import {dsl4PlaybackCommands} from '../playback-controls.js';
import type {Dsl4PlaybackFeatures} from '../playback-features.js';
import {isDsl4KeyBindingCode} from '../keymap-overrides.js';
import type {Dsl4PlaybackPreferences} from './playback-preferences.js';

export type Dsl4PlaybackSettingsLocale = 'en' | 'ja';
/**
 * Which way round the camera frame reaches the recognition model. `mirrored` is the self-view a
 * Teachable Machine model is normally trained on and stays the default; `unmirrored` hands the
 * model the frame as the camera took it. Neither touches the preview or the skeleton.
 */
export type Dsl4RecognitionMirroring = 'mirrored' | 'unmirrored';
const recognitionMirroringModes: readonly Dsl4RecognitionMirroring[] = ['mirrored', 'unmirrored'];
/** The screen that opened these settings. */
export type Dsl4PlaybackSettingsContext = 'title' | 'playback';

const labels = {
  ja: {
    title: '設定',
    close: '閉じる',
    about: 'アプリ情報',
    authoring: '作品の管理',
    build: '配布用SB3を作る',
    buildCompiled: 'YAMLなしで配布用SB3を作る',
    openStoryFile: '台本ファイルを開く',
    sourceFormats: 'DSL 4.0のYAMLまたは作品フォルダー',
    done: {title: '閉じる', playback: '再生に戻る'},
    returnToTitle: 'タイトルに戻る',
    paused: '再生を一時停止しています。閉じると、止めた場面から再開します。',
    languages: '作品の言語',
    captions: '字幕の表示形式',
    captionModes: {
      bubble: '吹き出し',
      bottom: '画面下',
      left: '左縁の縦書き',
      intertitle: '幕間カード',
      hidden: '非表示',
    },
    language: {subtitle: '字幕', voiceAsset: '音声'},
    languageOff: 'なし',
    nextLine: '言語の変更は次の台詞から反映されます。',
    progress: '進行',
    skip: 'ポーズ待ちのスキップを許可する',
    skipFollows: (allowed: boolean) => `台本の設定に従う（${allowed ? '許可' : '禁止'}）`,
    skipOverridden: '台本の設定を上書きしています',
    skipReset: '台本の設定に戻す',
    audio: '音',
    channel: {bgm: 'BGM', effects: '効果音'},
    enabled: 'オン',
    volume: '音量',
    recognition: 'カメラと認識',
    camera: 'カメラの設定',
    computeBackend: 'Teachable Machine の計算方式',
    recognitionInput: '認識に使う映像',
    recognitionInputMode: {
      mirrored: '左右反転（インカメラ）',
      unmirrored: 'そのまま（通常カメラ）',
    },
    recognitionInputNote:
      '左右で形が違うポーズだけ認識されないときに切り替えます。プレビューと骨格表示は変わりません。',
    keys: 'キー操作',
    keysNote: '「変更」を押してから、割り当てるキーを押します。Esc でやめます。',
    keyChange: '変更',
    keyCapturing: 'キーを押してください…',
    keyNone: 'なし',
    keysReset: 'キーの設定を元に戻す',
    command: {
      'playback.togglePause': '再生・一時停止',
      'navigation.nextAction': '次のセリフ・字幕へ',
      'history.previousAction': '前のセリフ・字幕へ',
      'navigation.nextScene': '次のシーンへ',
      'history.previousScene': '前のシーンへ',
    } as Record<string, string>,
    key: {
      Space: 'スペース',
      Enter: 'Enter',
      Backspace: 'Backspace',
      ArrowRight: '→',
      ArrowLeft: '←',
      ArrowUp: '↑',
      ArrowDown: '↓',
    } as Record<string, string>,
    saves: 'セーブデータ',
    saveList: 'セーブデータ一覧',
  },
  en: {
    title: 'Settings',
    close: 'Close',
    about: 'About',
    authoring: 'Manage story',
    build: 'Build distribution SB3',
    buildCompiled: 'Build distribution SB3 without YAML',
    openStoryFile: 'Open story file',
    sourceFormats: 'DSL 4.0 YAML or a project folder',
    done: {title: 'Close', playback: 'Back to the story'},
    returnToTitle: 'Back to title',
    paused: 'The story is paused. Closing resumes it from where it stopped.',
    languages: 'Story languages',
    captions: 'Caption layout',
    captionModes: {
      bubble: 'Speech bubbles',
      bottom: 'Bottom',
      left: 'Vertical left',
      intertitle: 'Intertitle',
      hidden: 'Off',
    },
    language: {subtitle: 'Subtitles', voiceAsset: 'Voice'},
    languageOff: 'Off',
    nextLine: 'Language changes apply from the next line.',
    progress: 'Progress',
    skip: 'Allow skipping pose waits',
    skipFollows: (allowed: boolean) =>
      `Following the story (${allowed ? 'allowed' : 'not allowed'})`,
    skipOverridden: 'Overriding the story',
    skipReset: 'Follow the story',
    audio: 'Sound',
    channel: {bgm: 'BGM', effects: 'Sound effects'},
    enabled: 'On',
    volume: 'Volume',
    recognition: 'Camera and recognition',
    camera: 'Camera',
    computeBackend: 'Recognition backend',
    recognitionInput: 'Video used for recognition',
    recognitionInputMode: {
      mirrored: 'Mirrored (front camera)',
      unmirrored: 'As it comes (rear camera)',
    },
    recognitionInputNote:
      'Change this when only a left-right asymmetric pose goes unrecognized. The preview and the skeleton stay as they are.',
    keys: 'Keys',
    keysNote: 'Press “Change”, then the key to use. Esc cancels.',
    keyChange: 'Change',
    keyCapturing: 'Press a key…',
    keyNone: 'None',
    keysReset: 'Reset keys',
    command: {
      'playback.togglePause': 'Play / pause',
      'navigation.nextAction': 'Next dialogue / caption',
      'history.previousAction': 'Previous dialogue / caption',
      'navigation.nextScene': 'Next scene',
      'history.previousScene': 'Previous scene',
    } as Record<string, string>,
    key: {
      Space: 'Space',
      Enter: 'Enter',
      Backspace: 'Backspace',
      ArrowRight: '→',
      ArrowLeft: '←',
      ArrowUp: '↑',
      ArrowDown: '↓',
    } as Record<string, string>,
    saves: 'Saved games',
    saveList: 'Saved games',
  },
} as const;

const root = '[data-dsl4-playback-settings][data-dsl4-playback-settings]';
let nextLanguageGroupId = 0;
/** Theme rules keyed to the TurboWarp Editor theme variables, like the compute settings panel. */
export const dsl4PlaybackSettingsThemeCss = [
  `${root}{--dsl4-ps-bg:#fff;--dsl4-ps-fg:#25354a;--dsl4-ps-muted:#4b5b6e;--dsl4-ps-border:#9aa8b8;--dsl4-ps-button:#f5f8fc;--dsl4-ps-accent:#007d66;--dsl4-ps-on-accent:#fff;--dsl4-ps-scheme:light}`,
  `@media (prefers-color-scheme:dark){${root}{--dsl4-ps-bg:#1f2329;--dsl4-ps-fg:#e6eaf0;--dsl4-ps-muted:#b4bdc8;--dsl4-ps-border:#4a5563;--dsl4-ps-button:#2f3540;--dsl4-ps-accent:#5cc7ad;--dsl4-ps-on-accent:#0d2a23;--dsl4-ps-scheme:dark}}`,
  `${root} [data-dsl4-settings-panel]{color-scheme:var(--color-scheme,var(--dsl4-ps-scheme));background:var(--ui-modal-background,var(--ui-primary,var(--dsl4-ps-bg)));color:var(--ui-modal-foreground,var(--text-primary,var(--dsl4-ps-fg)));border:1px solid var(--ui-black-transparent,var(--dsl4-ps-border))}`,
  `${root} h2{margin:0;font-size:18px;color:inherit}`,
  `${root} h3{margin:6px 0 2px;font-size:14px;color:inherit}`,
  `${root} p{margin:2px 0;color:var(--text-primary,var(--dsl4-ps-muted));opacity:.9;font-size:12px}`,
  `${root} label{display:flex;align-items:center;gap:8px;min-height:28px}`,
  `${root} [data-dsl4-settings-channel-row]{display:flex;align-items:center;gap:8px}`,
  `${root} [data-dsl4-settings-channel-row] > label:first-child{flex:0 0 auto;min-width:9em}`,
  `${root} [data-dsl4-settings-channel-row] > label:last-child{flex:1 1 auto;min-width:0}`,
  `${root} input[type=range]{flex:1 1 auto;min-width:0;accent-color:var(--looks-secondary,var(--dsl4-ps-accent))}`,
  `${root} input[type=checkbox]{width:20px;height:20px;accent-color:var(--looks-secondary,var(--dsl4-ps-accent))}`,
  `${root} button{font:inherit;min-height:30px;padding:3px 10px;border:1px solid var(--ui-black-transparent,var(--dsl4-ps-border));border-radius:6px;background:var(--ui-secondary,var(--dsl4-ps-button));color:inherit;cursor:pointer}`,
  `${root} [data-dsl4-settings-section=source]{display:grid;gap:4px;margin-bottom:8px}`,
  `${root} button:disabled{cursor:not-allowed;opacity:.6}`,
  `${root} button:hover:not(:disabled){border-color:var(--looks-secondary,var(--dsl4-ps-accent))}`,
  `${root} [data-dsl4-settings-close]{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;min-height:0;padding:0;border:0;background:transparent}`,
  `${root} [data-dsl4-settings-done]{margin-inline-start:auto;background:var(--dsl4-ps-accent);border-color:transparent;color:var(--dsl4-ps-on-accent);font-weight:600}`,
  `${root} :is(button,input,select):focus-visible{outline:2px solid var(--looks-secondary,var(--dsl4-ps-accent));outline-offset:2px}`,
  `${root} [data-dsl4-settings-section="languages"]{margin-block:14px;padding-block:10px;border-block:1px solid var(--ui-black-transparent,var(--dsl4-ps-border))}`,
  `${root} [data-dsl4-settings-section="languages"] h3{font-size:16px;margin:0 0 8px}`,
  `${root} [data-dsl4-settings-language]{min-inline-size:0;border:0;margin:0 0 12px;padding:0}`,
  `${root} [data-dsl4-settings-language] legend{font-size:16px;font-weight:600;padding:0;margin-bottom:6px}`,
  `${root} [data-dsl4-settings-language-options]{display:flex;flex-wrap:wrap;gap:8px}`,
  `${root} label[data-dsl4-settings-language-option]{box-sizing:border-box;min-height:44px;max-inline-size:100%;padding:8px 12px;border:1px solid var(--ui-black-transparent,var(--dsl4-ps-border));border-radius:6px;background:var(--ui-secondary,var(--dsl4-ps-button));font-size:16px;line-height:1.3;overflow-wrap:anywhere;cursor:pointer}`,
  `${root} [data-dsl4-settings-language-option] input{flex:none;inline-size:18px;block-size:18px;margin:0;accent-color:var(--looks-secondary,var(--dsl4-ps-accent))}`,
  `${root} label[data-dsl4-settings-language-option]:is(:hover,:has(input:checked)){border-color:var(--looks-secondary,var(--dsl4-ps-accent))}`,
  `${root} label[data-dsl4-settings-language-option]:has(input:checked){font-weight:600}`,
  `${root} label[data-dsl4-settings-language-option]:has(input:focus-visible){outline:2px solid var(--looks-secondary,var(--dsl4-ps-accent));outline-offset:2px}`,
  `${root} [data-dsl4-settings-section="languages"] p{margin-top:8px;font-size:14px}`,
  `${root} [hidden]{display:none!important}`,
].join('\n');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requireDocument(value: unknown) {
  if (!isRecord(value) || typeof value.createElement !== 'function') {
    throw new TypeError('document must provide createElement');
  }
  return value as unknown as Document;
}

function requireMount(value: unknown) {
  if (!isRecord(value) || typeof value.appendChild !== 'function') {
    throw new TypeError('mount must be a DOM element');
  }
  return value as unknown as HTMLElement;
}

/** A key code as a person reads it: KeyA → A, Digit1 → 1, ArrowRight → →. */
function keyLabel(code: string, names: Readonly<Record<string, string>>) {
  if (names[code]) return names[code];
  const letter = /^Key([A-Z])$/u.exec(code);
  if (letter) return letter[1] as string;
  const digit = /^(?:Digit|Numpad)([0-9])$/u.exec(code);
  if (digit) return digit[1] as string;
  return code;
}

/**
 * The playback settings screen: one place for the settings a story can use.
 *
 * BGM and sound effect preferences are always available. The other controls use the
 * story's features and the host's available actions.
 * Sound and skip changes go to the shared preferences and apply at once; camera and Teachable
 * Machine settings open the panels that already own them. Pausing and resuming the story is the
 * caller's: this screen reports a close or a request to return to the title.
 */
export function createDsl4PlaybackSettings(options: {
  document: unknown;
  mount: unknown;
  preferences: Dsl4PlaybackPreferences;
  onClose: (context: Dsl4PlaybackSettingsContext) => unknown;
  onAbout?: () => unknown;
  onBuild?: (profile: 'source' | 'compiled') => unknown;
  getBuildState?: () => {enabled: boolean; status: string; busy: boolean} | null;
  onOpenStoryFile?: () => unknown;
  canOpenStoryFile?: () => boolean;
  /** Ends the current playback and opens the title. Offered only during playback. */
  onReturnToTitle?: () => unknown;
  /** Opens the camera settings; offered only while `canOpenCamera` answers true. */
  onOpenCamera?: () => unknown;
  canOpenCamera?: () => boolean;
  /** Opens the Teachable Machine compute backend settings. */
  onOpenRecognition?: () => unknown;
  /**
   * Which way round the camera frame reaches the recognition model, and how to change it. The
   * control is offered only while both are given and the getter answers a mode rather than null,
   * that is, while a Teachable Machine runtime that can switch the recognition input is in reach.
   */
  getRecognitionMirroring?: () => Dsl4RecognitionMirroring | null;
  setRecognitionMirroring?: (mode: Dsl4RecognitionMirroring) => unknown;
  /**
   * Opens the saved games over the settings when the story supports saves.
   */
  onOpenSaveList?: () => unknown;
  canOpenSaveList?: () => boolean;
  /**
   * The story keymap and the one in use. Settings list their commands and save reassigned
   * keys in the viewer's preferences.
   */
  getKeymaps?: () => Readonly<{
    story: Readonly<Record<string, string>>;
    effective: Readonly<Record<string, string>>;
  }> | null;
  onError?: (error: unknown) => unknown;
}) {
  if (!isRecord(options)) throw new TypeError('playback settings options are required');
  const document = requireDocument(options.document);
  const mount = requireMount(options.mount);
  const preferences = options.preferences;
  if (
    !isRecord(preferences) ||
    typeof preferences.getSnapshot !== 'function' ||
    typeof preferences.setChannel !== 'function' ||
    typeof preferences.setSkipOverride !== 'function'
  ) {
    throw new TypeError('preferences must be playback preferences');
  }
  if (typeof options.onClose !== 'function') throw new TypeError('onClose must be a function');
  for (const key of [
    'onOpenStoryFile',
    'canOpenStoryFile',
    'onAbout',
    'onBuild',
    'getBuildState',
    'onReturnToTitle',
    'onOpenCamera',
    'canOpenCamera',
    'onOpenRecognition',
    'getRecognitionMirroring',
    'setRecognitionMirroring',
    'onOpenSaveList',
    'canOpenSaveList',
    'getKeymaps',
    'onError',
  ] as const) {
    if (options[key] !== undefined && typeof options[key] !== 'function') {
      throw new TypeError(`${key} must be a function`);
    }
  }

  const create = <K extends keyof HTMLElementTagNameMap>(tag: K) => document.createElement(tag);
  const report = (error: unknown) => {
    try {
      options.onError?.(error);
    } catch {
      // Reporting cannot replace the failure it reports.
    }
  };

  const element = create('section');
  element.setAttribute('data-dsl4-playback-settings', 'true');
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.hidden = true;
  element.style.cssText =
    'position:absolute;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);font:14px/1.4 sans-serif;cursor:default;';
  const themeStyle = create('style');
  themeStyle.textContent = dsl4PlaybackSettingsThemeCss;
  const panel = create('div');
  panel.setAttribute('data-dsl4-settings-panel', 'true');
  panel.style.cssText =
    'box-sizing:border-box;width:min(420px,94%);max-height:94%;overflow:auto;padding:10px 14px 12px;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.35);';

  const header = create('header');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;';
  const heading = create('h2');
  const close = create('button');
  close.type = 'button';
  close.setAttribute('data-dsl4-settings-close', 'true');
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const closeIcon = document.createElementNS(svgNamespace, 'svg');
  closeIcon.setAttribute('viewBox', '0 0 16 16');
  closeIcon.setAttribute('width', '18');
  closeIcon.setAttribute('height', '18');
  closeIcon.setAttribute('aria-hidden', 'true');
  closeIcon.setAttribute('focusable', 'false');
  const closePath = document.createElementNS(svgNamespace, 'path');
  closePath.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
  closePath.setAttribute('stroke', 'currentColor');
  closePath.setAttribute('stroke-width', '1.6');
  closePath.setAttribute('stroke-linecap', 'round');
  closePath.setAttribute('fill', 'none');
  closeIcon.appendChild(closePath);
  close.appendChild(closeIcon);
  header.append(heading, close);

  const pausedNote = create('p');
  pausedNote.setAttribute('data-dsl4-settings-paused', 'true');

  // Progress: the skip switch.
  const progressSection = create('section');
  progressSection.setAttribute('data-dsl4-settings-section', 'progress');
  const progressHeading = create('h3');
  const skipLabel = create('label');
  const skip = create('input');
  skip.type = 'checkbox';
  skip.setAttribute('role', 'switch');
  skip.setAttribute('data-dsl4-settings-skip', 'true');
  const skipText = create('span');
  skipLabel.append(skip, skipText);
  const skipStatus = create('p');
  skipStatus.setAttribute('data-dsl4-settings-skip-status', 'true');
  const skipReset = create('button');
  skipReset.type = 'button';
  skipReset.setAttribute('data-dsl4-settings-skip-reset', 'true');
  progressSection.append(progressHeading, skipLabel, skipStatus, skipReset);

  // Sound: one switch and one slider per channel.
  const audioSection = create('section');
  audioSection.setAttribute('data-dsl4-settings-section', 'audio');
  const audioHeading = create('h3');
  audioSection.appendChild(audioHeading);
  const channelControls = (['bgm', 'effects'] as const).map((channel) => {
    const row = create('div');
    row.setAttribute('data-dsl4-settings-channel-row', channel);
    const toggleLabel = create('label');
    const toggle = create('input');
    toggle.type = 'checkbox';
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('data-dsl4-settings-channel', channel);
    const name = create('span');
    toggleLabel.append(toggle, name);
    const volumeLabel = create('label');
    const volume = create('input');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '100';
    volume.step = '5';
    volume.setAttribute('data-dsl4-settings-volume', channel);
    const value = create('output');
    value.setAttribute('data-dsl4-settings-volume-value', channel);
    value.style.cssText = 'min-width:3em;text-align:right;';
    volumeLabel.append(volume, value);
    row.append(toggleLabel, volumeLabel);
    audioSection.appendChild(row);
    return {channel, row, toggle, name, volume, value};
  });

  // Camera and recognition: open the panels that already own these settings.
  const recognitionSection = create('section');
  recognitionSection.setAttribute('data-dsl4-settings-section', 'recognition');
  const recognitionHeading = create('h3');
  const actions = create('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';
  const camera = create('button');
  camera.type = 'button';
  camera.setAttribute('data-dsl4-settings-open', 'camera');
  const compute = create('button');
  compute.type = 'button';
  compute.setAttribute('data-dsl4-settings-open', 'recognition');
  actions.append(camera, compute);
  // Which way round the frame reaches the model. A select, not a switch: the two orientations are
  // named after the camera a person is using, which a checkbox label cannot say.
  const recognitionInputRow = create('label');
  recognitionInputRow.setAttribute('data-dsl4-settings-recognition-input-row', 'true');
  const recognitionInputLabel = create('span');
  recognitionInputLabel.style.cssText = 'flex:0 0 auto;';
  const recognitionInput = create('select');
  recognitionInput.setAttribute('data-dsl4-settings-recognition-input', 'true');
  recognitionInputRow.append(recognitionInputLabel, recognitionInput);
  const recognitionInputNote = create('p');
  recognitionInputNote.setAttribute('data-dsl4-settings-recognition-input-note', 'true');
  recognitionSection.append(recognitionHeading, actions, recognitionInputRow, recognitionInputNote);

  const languageSection = create('section');
  languageSection.setAttribute('data-dsl4-settings-section', 'languages');
  const languageHeading = create('h3');
  const languageNote = create('p');
  const languageGroupId = ++nextLanguageGroupId;
  const languageControls = (['subtitle', 'voiceAsset'] as const).map((channel) => {
    const row = create('fieldset');
    const legend = create('legend');
    const choices = create('div');
    row.setAttribute('data-dsl4-settings-language', channel);
    choices.setAttribute('data-dsl4-settings-language-options', 'true');
    row.append(legend, choices);
    return {
      channel,
      row,
      legend,
      choices,
      radios: [] as {input: HTMLInputElement; name: HTMLElement; option: HTMLLabelElement}[],
    };
  });
  const captionLabel = create('label');
  const captionName = create('span');
  const captionSelect = create('select');
  captionSelect.setAttribute('data-dsl4-settings-caption-mode', 'true');
  captionLabel.append(captionName, captionSelect);
  languageSection.append(
    languageHeading,
    ...languageControls.map(({row}) => row),
    captionLabel,
    languageNote,
  );

  // Authoring tools are available from the title settings only.
  const sourceSection = create('section');
  sourceSection.setAttribute('data-dsl4-settings-section', 'source');
  const openStoryFile = create('button');
  openStoryFile.type = 'button';
  openStoryFile.setAttribute('data-dsl4-settings-open', 'story-file');
  openStoryFile.setAttribute('aria-describedby', 'dsl4-settings-source-formats');
  const sourceFormats = create('p');
  sourceFormats.id = 'dsl4-settings-source-formats';
  const sourceHeading = create('h3');
  const buildButtons = (['source', 'compiled'] as const).map((profile) => {
    const button = create('button');
    button.type = 'button';
    button.setAttribute('data-dsl4-settings-build', profile);
    return {button, profile};
  });
  const buildStatus = create('p');
  buildStatus.setAttribute('role', 'status');
  buildStatus.setAttribute('data-dsl4-settings-build-status', 'true');
  sourceSection.append(
    sourceHeading,
    openStoryFile,
    sourceFormats,
    ...buildButtons.map(({button}) => button),
    buildStatus,
  );
  const about = create('button');
  about.type = 'button';
  about.setAttribute('data-dsl4-settings-open', 'about');

  const savesSection = create('section');
  savesSection.setAttribute('data-dsl4-settings-section', 'saves');
  const savesHeading = create('h3');
  const saveList = create('button');
  saveList.type = 'button';
  saveList.setAttribute('data-dsl4-settings-open', 'save-list');
  savesSection.append(savesHeading, saveList);

  // Keys: the story's commands, each with the key that runs it, and a way to move it.
  const keysSection = create('section');
  keysSection.setAttribute('data-dsl4-settings-section', 'keys');
  const keysHeading = create('h3');
  const keysNote = create('p');
  const keyRows = create('div');
  keyRows.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
  const keysReset = create('button');
  keysReset.type = 'button';
  keysReset.setAttribute('data-dsl4-settings-keys-reset', 'true');
  keysSection.append(keysHeading, keysNote, keyRows, keysReset);

  const footer = create('footer');
  footer.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:8px;';
  const returnToTitle = create('button');
  returnToTitle.type = 'button';
  returnToTitle.setAttribute('data-dsl4-settings-return-to-title', 'true');
  const done = create('button');
  done.type = 'button';
  done.setAttribute('data-dsl4-settings-done', 'true');
  footer.append(returnToTitle, done);

  panel.append(
    header,
    sourceSection,
    pausedNote,
    savesSection,
    progressSection,
    audioSection,
    languageSection,
    keysSection,
    recognitionSection,
    about,
    footer,
  );
  element.append(themeStyle, panel);
  mount.appendChild(element);

  let open = false;
  let disposed = false;
  let locale: Dsl4PlaybackSettingsLocale = 'en';
  let context: Dsl4PlaybackSettingsContext = 'title';
  let features: Dsl4PlaybackFeatures | null = null;
  let previousFocus: Element | null = null;
  /** The command waiting for its new key, or null. */
  let capturing: string | null = null;
  const keyRowListeners: [EventTarget, () => void][] = [];

  function renderKeys(text: (typeof labels)[Dsl4PlaybackSettingsLocale]) {
    for (const [target, listener] of keyRowListeners.splice(0)) {
      target.removeEventListener('click', listener);
    }
    keyRows.replaceChildren();
    let keymaps: ReturnType<NonNullable<typeof options.getKeymaps>> = null;
    try {
      keymaps = options.getKeymaps?.() ?? null;
    } catch (error) {
      report(error);
    }
    const commands = keymaps ? dsl4PlaybackCommands : [];
    keysSection.hidden = commands.length === 0;
    keysHeading.textContent = text.keys;
    keysNote.textContent = text.keysNote;
    keysReset.textContent = text.keysReset;
    keysReset.hidden = Object.keys(preferences.getKeyBindings()).length === 0;
    if (!keymaps) {
      capturing = null;
      return;
    }
    if (capturing !== null && !commands.includes(capturing)) capturing = null;
    for (const command of commands) {
      const row = create('div');
      row.setAttribute('data-dsl4-settings-key-row', command);
      row.style.cssText = 'display:flex;align-items:center;gap:8px;min-height:30px;';
      const name = create('span');
      name.setAttribute('data-dsl4-settings-key-name', command);
      name.style.cssText = 'flex:1 1 auto;min-width:0;';
      name.textContent = text.command[command] ?? command;
      const keys = create('span');
      keys.setAttribute('data-dsl4-settings-key-codes', command);
      keys.style.cssText = 'flex:0 0 auto;min-width:5em;text-align:right;font-weight:600;';
      const codes = Object.entries(keymaps.effective)
        .filter(([, bound]) => bound === command)
        .map(([code]) => keyLabel(code, text.key));
      keys.textContent =
        capturing === command ? text.keyCapturing : codes.length ? codes.join(' / ') : text.keyNone;
      const change = create('button');
      change.type = 'button';
      change.setAttribute('data-dsl4-settings-key-change', command);
      change.textContent = text.keyChange;
      change.setAttribute('aria-label', `${name.textContent}: ${text.keyChange}`);
      const onChange = () => {
        capturing = capturing === command ? null : command;
        render();
        // Keep the focus inside the screen so the next key comes here, not to the story.
        (
          keyRows.querySelector?.(`[data-dsl4-settings-key-change="${command}"]`) as
            HTMLElement | null | undefined
        )?.focus?.();
      };
      change.addEventListener('click', onChange);
      keyRowListeners.push([change, onChange]);
      row.append(name, keys, change);
      keyRows.appendChild(row);
    }
  }

  function refreshBuild() {
    const state = context === 'title' ? options.getBuildState?.() : null;
    for (const {button, profile} of buildButtons) {
      button.hidden = !state || !options.onBuild;
      button.disabled = !state?.enabled || state.busy;
      button.textContent =
        profile === 'source' ? labels[locale].build : labels[locale].buildCompiled;
    }
    buildStatus.hidden = !state?.status;
    buildStatus.textContent = state?.status ?? '';
    openStoryFile.disabled = about.disabled = close.disabled = done.disabled = state?.busy ?? false;
  }

  function render() {
    if (!features) return;
    const text = labels[locale];
    const snapshot = preferences.getSnapshot();
    element.setAttribute('lang', locale);
    element.setAttribute('aria-label', text.title);
    element.setAttribute('data-dsl4-settings-context', context);
    heading.textContent = text.title;
    close.setAttribute('aria-label', text.close);
    close.setAttribute('title', text.close);
    sourceSection.hidden =
      context !== 'title' ||
      options.onOpenStoryFile === undefined ||
      options.canOpenStoryFile?.() === false;
    sourceHeading.textContent = text.authoring;
    about.hidden = context !== 'title' || !options.onAbout;
    about.textContent = text.about;
    refreshBuild();
    openStoryFile.textContent = text.openStoryFile;
    sourceFormats.textContent = text.sourceFormats;
    pausedNote.textContent = text.paused;
    pausedNote.hidden =
      context !== 'playback' ||
      features.localization !== undefined ||
      features.captions !== undefined;

    const localization = features.localization;
    const selection = localization?.getSelection();
    languageHeading.textContent = text.languages;
    languageNote.textContent = text.nextLine;
    languageNote.hidden = context !== 'playback';
    const displayNames = localization ? new Intl.DisplayNames(locale, {type: 'language'}) : null;
    for (const control of languageControls) {
      const {channel, row, legend, choices} = control;
      const available = localization?.channels[channel] ?? [];
      row.hidden = available.length === 0;
      legend.textContent = text.language[channel];
      const values = available.length ? [...available, ''] : [];
      if (
        control.radios.length !== values.length ||
        values.some((value, index) => control.radios[index]?.input.value !== value)
      ) {
        control.radios = values.map((value) => {
          const option = create('label');
          option.setAttribute('data-dsl4-settings-language-option', 'true');
          const input = create('input');
          input.type = 'radio';
          input.name = `dsl4-settings-language-${languageGroupId}-${channel}`;
          input.value = value;
          input.setAttribute('data-dsl4-settings-language-value', value);
          const name = create('span');
          option.append(input, name);
          input.addEventListener('change', () => {
            if (!open || !input.checked) return;
            try {
              features?.localization?.setSelection(channel, value || null);
            } catch (error) {
              report(error);
            }
            render();
          });
          return {input, name, option};
        });
        choices.replaceChildren(...control.radios.map(({option}) => option));
      }
      for (const {input, name} of control.radios) {
        const language = input.value;
        name.textContent =
          language === '' ? text.languageOff : (displayNames?.of(language) ?? language);
        input.checked = (selection?.[channel] ?? '') === language;
      }
    }
    const captions = features.captions;
    captionName.textContent = text.captions;
    captionLabel.hidden = captions === undefined || captions.modes.length < 2;
    captionSelect.replaceChildren(
      ...(captions?.modes ?? []).map((mode) => {
        const option = create('option');
        option.value = mode;
        option.textContent = text.captionModes[mode];
        return option;
      }),
    );
    captionSelect.value = captions?.getMode() ?? '';
    languageSection.hidden = captionLabel.hidden && languageControls.every(({row}) => row.hidden);

    progressSection.hidden = !features.skip;
    progressHeading.textContent = text.progress;
    skipText.textContent = text.skip;
    skip.checked = snapshot.skipOverride ?? features.skipDefault;
    skipStatus.textContent =
      snapshot.skipOverride === null ? text.skipFollows(features.skipDefault) : text.skipOverridden;
    skipReset.textContent = text.skipReset;
    skipReset.hidden = snapshot.skipOverride === null;

    audioHeading.textContent = text.audio;
    for (const control of channelControls) {
      const preference = snapshot[control.channel];
      const label = text.channel[control.channel];
      control.name.textContent = label;
      control.toggle.checked = preference.enabled;
      control.toggle.setAttribute('aria-label', `${label}: ${text.enabled}`);
      control.volume.value = String(preference.volume);
      control.volume.disabled = !preference.enabled;
      control.volume.setAttribute('aria-label', `${label}: ${text.volume}`);
      control.value.textContent = `${Math.round(preference.volume)}`;
    }

    const cameraAvailable =
      features.recognition &&
      options.onOpenCamera !== undefined &&
      (options.canOpenCamera?.() ?? true);
    const computeAvailable = features.recognition && options.onOpenRecognition !== undefined;
    camera.hidden = !cameraAvailable;
    camera.textContent = text.camera;
    compute.hidden = !computeAvailable;
    compute.textContent = text.computeBackend;
    let recognitionMirroring: Dsl4RecognitionMirroring | null = null;
    if (features.recognition && options.setRecognitionMirroring !== undefined) {
      try {
        const mode = options.getRecognitionMirroring?.();
        recognitionMirroring = recognitionMirroringModes.includes(mode as Dsl4RecognitionMirroring)
          ? (mode as Dsl4RecognitionMirroring)
          : null;
      } catch (error) {
        // A runtime that cannot answer is a runtime that cannot switch: leave the row out.
        report(error);
      }
    }
    const recognitionInputAvailable = recognitionMirroring !== null;
    recognitionInputRow.hidden = !recognitionInputAvailable;
    recognitionInputNote.hidden = !recognitionInputAvailable;
    if (recognitionInputAvailable) {
      recognitionInputLabel.textContent = text.recognitionInput;
      recognitionInputNote.textContent = text.recognitionInputNote;
      recognitionInput.setAttribute('aria-label', text.recognitionInput);
      recognitionInput.replaceChildren(
        ...recognitionMirroringModes.map((mode) => {
          const option = create('option');
          option.value = mode;
          option.textContent = text.recognitionInputMode[mode];
          return option;
        }),
      );
      recognitionInput.value = recognitionMirroring as Dsl4RecognitionMirroring;
    }
    recognitionSection.hidden = !cameraAvailable && !computeAvailable && !recognitionInputAvailable;
    recognitionHeading.textContent = text.recognition;

    const saveListAvailable =
      options.onOpenSaveList !== undefined && (options.canOpenSaveList?.() ?? true);
    savesSection.hidden = !saveListAvailable;
    savesHeading.textContent = text.saves;
    saveList.textContent = text.saveList;

    renderKeys(text);

    returnToTitle.hidden = context !== 'playback' || options.onReturnToTitle === undefined;
    returnToTitle.textContent = text.returnToTitle;
    done.textContent = text.done[context];
  }

  function hide() {
    if (!open) return;
    open = false;
    capturing = null;
    element.hidden = true;
    element.style.display = 'none';
    try {
      (previousFocus as HTMLElement | null)?.focus?.();
    } catch {
      // The element that had focus may be gone; nothing else needs it.
    }
    previousFocus = null;
    // Focus left on a button of the hidden screen would keep the story's keys and Esc from
    // working, since both ignore keys aimed at a button or a dialog.
    const focused = document.activeElement as HTMLElement | null;
    if (focused && focused !== document.body && element.contains(focused)) focused.blur?.();
  }

  function requestClose() {
    if (!open || disposed || close.disabled) return;
    const closedContext = context;
    hide();
    try {
      void Promise.resolve(options.onClose(closedContext)).catch(report);
    } catch (error) {
      report(error);
    }
  }

  const listeners: [EventTarget, string, (event: Event) => void, boolean][] = [];
  const listen = (
    target: EventTarget,
    type: string,
    listener: (event: Event) => void,
    capture = false,
  ) => {
    target.addEventListener(type, listener, capture);
    listeners.push([target, type, listener, capture]);
  };

  listen(captionSelect, 'change', () => {
    features?.captions?.setMode(captionSelect.value);
  });
  listen(close, 'click', requestClose);
  listen(done, 'click', requestClose);
  listen(skip, 'change', () => {
    try {
      preferences.setSkipOverride(skip.checked);
    } catch (error) {
      report(error);
    }
    render();
  });
  listen(skipReset, 'click', () => {
    try {
      preferences.setSkipOverride(null);
    } catch (error) {
      report(error);
    }
    render();
  });
  for (const control of channelControls) {
    listen(control.toggle, 'change', () => {
      try {
        preferences.setChannel(control.channel, {enabled: control.toggle.checked});
      } catch (error) {
        report(error);
      }
      render();
    });
    // `input` fires while dragging, so the change is heard before the slider is released.
    listen(control.volume, 'input', () => {
      try {
        preferences.setChannel(control.channel, {volume: Number(control.volume.value)});
      } catch (error) {
        report(error);
      }
      render();
    });
  }
  const run = (action: (() => unknown) | undefined) => () => {
    try {
      void Promise.resolve(action?.()).catch(report);
    } catch (error) {
      report(error);
    }
  };
  listen(
    returnToTitle,
    'click',
    run(() => {
      if (!open || returnToTitle.hidden) return;
      hide();
      return options.onReturnToTitle?.();
    }),
  );
  listen(openStoryFile, 'click', run(options.onOpenStoryFile));
  for (const {button, profile} of buildButtons) {
    listen(
      button,
      'click',
      run(() => {
        if (open && !button.hidden && !button.disabled) return options.onBuild?.(profile);
      }),
    );
  }
  listen(
    about,
    'click',
    run(() => {
      if (!open || about.hidden || about.disabled) return;
      hide();
      return options.onAbout?.();
    }),
  );
  listen(recognitionInput, 'change', () => {
    const mode = recognitionInput.value;
    if (!recognitionMirroringModes.includes(mode as Dsl4RecognitionMirroring)) {
      render();
      return;
    }
    try {
      options.setRecognitionMirroring?.(mode as Dsl4RecognitionMirroring);
    } catch (error) {
      report(error);
    }
    // Render from the runtime's own answer, so a refused change shows as refused.
    render();
  });
  listen(camera, 'click', run(options.onOpenCamera));
  listen(compute, 'click', run(options.onOpenRecognition));
  listen(saveList, 'click', run(options.onOpenSaveList));
  listen(keysReset, 'click', () => {
    capturing = null;
    try {
      preferences.resetKeyBindings();
    } catch (error) {
      report(error);
    }
    render();
  });
  // Clicks on the backdrop must not reach the Stage, where they would advance the story.
  listen(element, 'pointerup', (event) => event.stopPropagation());
  listen(element, 'click', (event) => {
    event.stopPropagation();
    if (event.target === element) requestClose();
  });
  // Capture Esc before the story's keymap or the editor sees it, but leave it to the camera and
  // compute panels when focus is inside one of them.
  listen(
    document,
    'keydown',
    (event) => {
      if (!open) return;
      const key = event as KeyboardEvent;
      if (capturing !== null) {
        // The next key is the one being assigned; neither the story nor Esc-to-close sees it.
        key.preventDefault();
        key.stopPropagation();
        key.stopImmediatePropagation?.();
        if (key.repeat) return;
        const command = capturing;
        if (key.code === 'Escape' || key.key === 'Escape') {
          capturing = null;
          render();
          return;
        }
        if (!isDsl4KeyBindingCode(key.code)) return;
        capturing = null;
        try {
          preferences.setKeyBinding(command, key.code);
        } catch (error) {
          report(error);
        }
        render();
        return;
      }
      if (key.key !== 'Escape' && key.code !== 'Escape') return;
      const target = key.target as Node | null;
      if (target && target !== document.body && !element.contains(target)) return;
      key.preventDefault();
      key.stopPropagation();
      key.stopImmediatePropagation?.();
      requestClose();
    },
    true,
  );

  return Object.freeze({
    element,
    setLocale(nextLocale: Dsl4PlaybackSettingsLocale) {
      locale = nextLocale;
      if (open) render();
    },
    show(state: {
      features: Dsl4PlaybackFeatures;
      locale?: Dsl4PlaybackSettingsLocale;
      context: Dsl4PlaybackSettingsContext;
    }) {
      if (disposed) throw new TypeError('playback settings are disposed');
      if (!isRecord(state) || !isRecord(state.features)) {
        throw new TypeError('playback settings require story features');
      }
      if (state.context !== 'title' && state.context !== 'playback') {
        throw new TypeError('playback settings context must be title or playback');
      }
      features = state.features;
      context = state.context;
      locale = state.locale === 'ja' ? 'ja' : 'en';
      render();
      if (!open) previousFocus = document.activeElement;
      open = true;
      element.hidden = false;
      element.style.display = 'flex';
      // Focus the top of the panel so a small Stage shows the heading, not a scrolled-down footer.
      close.focus();
    },
    /** Close without reporting, for when the caller tears the story down itself. */
    hide,
    /** Close as the person would, so the caller resumes what it paused. */
    close: requestClose,
    isOpen: () => open,
    getContext: () => (open ? context : null),
    refresh: render,
    refreshBuild,
    dispose() {
      if (disposed) return;
      disposed = true;
      open = false;
      for (const [target, listener] of keyRowListeners.splice(0)) {
        target.removeEventListener('click', listener);
      }
      for (const [target, type, listener, capture] of listeners.splice(0)) {
        target.removeEventListener(type, listener, capture);
      }
      element.remove();
    },
  });
}

export type Dsl4PlaybackSettings = ReturnType<typeof createDsl4PlaybackSettings>;
