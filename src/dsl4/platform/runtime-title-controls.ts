/**
 * The DOM surface this runtime UI builds and mounts. Narrower than the platform's `HTMLElement` on
 * purpose: a suite fake only has to provide what is listed here.
 */
interface Dsl4RuntimeUiElement {
  [member: string]: unknown;
  id?: string;
  textContent?: string | null;
  hidden?: boolean;
  /** Set on the button nodes these surfaces create, absent on the rest. */
  type?: string;
  disabled?: boolean;
  dataset?: Record<string, string | undefined>;
  style: Record<string, string> & {cssText?: string};
  setAttribute(name: string, value: string): void;
  appendChild(child: Dsl4RuntimeUiElement): unknown;
  append?(...children: Dsl4RuntimeUiElement[]): unknown;
  replaceChildren?(...children: Dsl4RuntimeUiElement[]): unknown;
  remove(): void;
  focus?(): void;
  click?(): void;
  getAttribute?(name: string): string | null;
  children?: ArrayLike<Dsl4RuntimeUiElement>;
  addEventListener(type: string, listener: (event: never) => unknown, options?: unknown): unknown;
  removeEventListener(
    type: string,
    listener: (event: never) => unknown,
    options?: unknown,
  ): unknown;
}

import {createAppShellTitleControls, resolveAppShellLocale} from '@kubohiroya/turbowarp-app-shell';
import type {Dsl4PreviewDocument, Dsl4PreviewElement} from '../preview-dom.js';
import {createDsl4StoryCardPresenter, readDsl4StoryCredits} from './story-ending.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireElement(value: unknown, name: string) {
  if (!isRecord(value) || typeof value.appendChild !== 'function') {
    throw new TypeError(`${name} must be a DOM element`);
  }
  return value as Dsl4RuntimeUiElement;
}

function requireDocument(value: unknown) {
  if (!isRecord(value) || typeof value.createElement !== 'function') {
    throw new TypeError('document must provide createElement');
  }
  return value as Dsl4RuntimeUiElement;
}

const titleStartLabels = Object.freeze({en: 'Start Kamishibai', ja: '紙芝居を始める'});
const titlePreparingLabels = Object.freeze({en: 'Preparing…', ja: '準備しています…'});
const titleConfigLabels = Object.freeze({en: 'Config', ja: '設定'});
/** With saves to offer, the start action says it begins again rather than continuing. */
const titleRestartLabels = Object.freeze({en: 'Play from the beginning', ja: '最初から再生'});
const titleOpenStoryFileLabels = Object.freeze({en: 'Open story file', ja: '台本ファイルを開く'});
const titleSaveListLabels = Object.freeze({en: 'Saved games', ja: 'セーブデータ一覧'});
const titleRightsLabels = {
  en: {script: 'Story script', materials: 'Story assets', showCredits: 'Show credits'},
  ja: {script: '作品の台本', materials: '作品の素材', showCredits: 'クレジットを表示'},
} as const;

/**
 * The action band leaves space above for the work's title, subtitle and author, and below for
 * the backdrop's licence and version text. The website and settings share its right column.
 */
const titleStartButtonCss =
  'position:absolute;left:15%;top:45%;width:37%;height:16%;display:flex;align-items:center;justify-content:center;box-sizing:border-box;border:.4167cqw solid #005f50;border-radius:2.5cqw;background:#007d66;color:#fff;cursor:pointer;pointer-events:auto;padding:0 2cqw;font:inherit;font-size:3.5417cqw;font-weight:bold;letter-spacing:.05em;line-height:1.15;text-align:center;white-space:nowrap;';
const titleWebsiteButtonCss =
  'position:absolute;left:54%;top:45%;width:31%;height:7%;display:flex;align-items:center;justify-content:center;gap:1.25cqw;box-sizing:border-box;border:.2083cqw solid #8ccfbb;border-radius:1.6667cqw;background:#c6eadf;color:#005f50;box-shadow:none;cursor:pointer;pointer-events:auto;padding:0 1.25cqw;font:inherit;';
const titleWebsiteIconCss =
  'display:inline-flex;flex:none;width:3.5cqw;height:3.5cqw;align-items:center;justify-content:center;line-height:1;font-size:3.5cqw;opacity:.8;';
const titleWebsiteLabelCss = 'font-size:2.0833cqw;line-height:1.15;text-align:center;';
/** The settings action sits under the website action, as quiet as it is. */
const titleConfigButtonCss =
  'position:absolute;left:54%;top:54%;width:31%;height:7%;display:flex;align-items:center;justify-content:center;gap:1.25cqw;box-sizing:border-box;border:.2083cqw solid #8ccfbb;border-radius:1.6667cqw;background:#c6eadf;color:#005f50;box-shadow:none;cursor:pointer;pointer-events:auto;padding:0 1.25cqw;font:inherit;font-size:2.0833cqw;line-height:1.15;text-align:center;white-space:nowrap;';
const titleConfigIconCss = 'flex:none;font-size:2.9167cqw;line-height:1;opacity:.8;';
/**
 * The saved games action sits under the start action, as wide as it, on the paler green of the
 * secondary actions: continuing is offered, but starting stays the primary call to action.
 */
const titleSaveListButtonCss =
  'position:absolute;left:15%;top:54%;width:37%;height:7%;display:flex;align-items:center;justify-content:center;gap:1.25cqw;box-sizing:border-box;border:.3125cqw solid #007d66;border-radius:1.6667cqw;background:#c6eadf;color:#005f50;box-shadow:none;cursor:pointer;pointer-events:auto;padding:0 1.25cqw;font:inherit;font-size:2.7083cqw;font-weight:bold;line-height:1.15;text-align:center;white-space:nowrap;';

const titleCreditsCss =
  'position:absolute;inset:20.5% 10% auto;height:22.5%;display:flex;flex-direction:column;justify-content:center;gap:min(.65cqw,.87cqh);text-align:center;color:#17463d;';
const titleCreditLineCss =
  'margin:0;line-height:1.12;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
const titleRightsCss =
  'position:absolute;top:78.8%;left:4%;right:4%;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;column-gap:.65em;text-align:center;color:#4d6b64;font:clamp(10px,2cqw,17px)/1.25 sans-serif;';
const titleMaterialsCss = 'display:inline-flex;align-items:center;gap:.35em;white-space:nowrap;';
const titleMaterialsButtonCss =
  'pointer-events:auto;min-height:28px;padding:0 .12em;border:0;background:transparent;color:#285f51;cursor:pointer;font:inherit;text-decoration:underline;text-underline-offset:.17em;';

function fitTitleLine(element: Dsl4RuntimeUiElement, text: string, maximum: number) {
  // Estimate a conservative width in ems, allowing for wide Latin and full-width glyphs.
  const width = Array.from(text).reduce((sum, character) => {
    const narrowLatin = /^[\x20-\x7e]$/u.test(character) && !/[MWmw@%&]/u.test(character);
    return sum + (narrowLatin ? 0.85 : 1);
  }, 0);
  element.textContent = text;
  element.style.display = text ? '' : 'none';
  const size = Math.min(maximum, 76 / Math.max(1, width));
  element.style.fontSize = `min(${size}cqw, ${(maximum * 4) / 3}cqh)`;
  return size;
}

function childElements(element: Dsl4RuntimeUiElement) {
  return Array.from(element.children ?? []);
}

export type Dsl4RuntimeTitleMode = 'launch' | 'about';

/**
 * Render title actions above the Stage without adding Scratch sprites or clones.
 * Pointer events pass through the empty overlay so the Stage itself remains clickable.
 *
 * The overlay mechanics live in `@kubohiroya/turbowarp-app-shell`. This module injects the
 * Kamishibai copy, website icon, stage-relative close glyph metrics, and `data-dsl4-*` hooks.
 */
export function createDsl4RuntimeTitleControls(options: {
  document: unknown;
  mount: unknown;
  locales: Readonly<
    Record<
      'en' | 'ja',
      Readonly<{
        website: string;
        close: string;
        start?: string;
        config?: string;
        restart?: string;
        saveList?: string;
      }>
    >
  >;
  websiteIconUrl?: string;
  initialLocale?: 'en' | 'ja';
  onWebsite: () => unknown | Promise<unknown>;
  /** Defaults to `onClose`: leaving the title is what starts the Kamishibai. */
  onStart?: () => unknown | Promise<unknown>;
  onClose: () => unknown | Promise<unknown>;
  /** Opens the playback settings. Without it the title has no settings action. */
  onConfig?: () => unknown | Promise<unknown>;
  onOpenStoryFile?: () => unknown | Promise<unknown>;
  /**
   * Opens the saved games. Without it the title has no such action; with it the action shows
   * only after `setSaveListVisible(true)`, when the story has saves to offer.
   */
  onSaveList?: () => unknown | Promise<unknown>;
  onError?: (error: unknown) => unknown;
}) {
  if (!isRecord(options)) throw new TypeError('title control options are required');
  const document = requireDocument(options.document);
  const mount = requireElement(options.mount, 'mount');
  if (typeof options.onWebsite !== 'function') throw new TypeError('onWebsite must be a function');
  if (typeof options.onClose !== 'function') throw new TypeError('onClose must be a function');
  if (options.onStart !== undefined && typeof options.onStart !== 'function')
    throw new TypeError('onStart must be a function');
  if (options.onConfig !== undefined && typeof options.onConfig !== 'function')
    throw new TypeError('onConfig must be a function');
  if (options.onSaveList !== undefined && typeof options.onSaveList !== 'function')
    throw new TypeError('onSaveList must be a function');
  for (const locale of ['en', 'ja'] as const) {
    if (
      !isRecord(options.locales?.[locale]) ||
      typeof options.locales[locale].website !== 'string' ||
      typeof options.locales[locale].close !== 'string'
    ) {
      throw new TypeError(`locales.${locale} must provide website and close`);
    }
  }

  let locale = options.initialLocale ?? resolveAppShellLocale();
  let mode: Dsl4RuntimeTitleMode = 'launch';
  const controls = createAppShellTitleControls({
    document: document as unknown as Document,
    mount: mount as unknown as HTMLElement,
    locales: options.locales,
    initialLocale: locale,
    fallbackLocale: 'en',
    ariaLabel: 'Kamishibai title controls',
    closeVisible: false,
    websiteIcon: options.websiteIconUrl
      ? {url: options.websiteIconUrl}
      : {text: '🌐', fontSize: '3.75cqw'},
    // The stage scales with its container, so the close glyph is sized in container units.
    closeIconMetrics: {size: '4.1667cqw', thickness: '.625cqw', radius: '.3125cqw'},
    attributes: {
      root: {'data-dsl4-title-controls': 'true'},
      website: {'data-dsl4-title-action': 'website'},
      close: {'data-dsl4-title-action': 'close'},
      closeIcon: {'data-dsl4-close-icon': 'true'},
      closeIconLine: {'data-dsl4-close-icon-line': 'true'},
    },
    onWebsite: options.onWebsite,
    onClose: options.onClose,
    ...(options.onError === undefined ? {} : {onError: options.onError}),
  });

  // Keep title actions above the canvas, below the host's later startup overlay.
  controls.element.style.zIndex = '0';
  controls.element.style.containerType = 'size';

  const root = controls.element as unknown as Dsl4RuntimeUiElement;
  const website = childElements(root).find(
    (child) => child.getAttribute?.('data-dsl4-title-action') === 'website',
  );
  if (website) {
    website.style.cssText = titleWebsiteButtonCss;
    const [websiteIcon, websiteLabel] = childElements(website);
    if (websiteIcon) websiteIcon.style.cssText = titleWebsiteIconCss;
    if (websiteLabel) websiteLabel.style.cssText = titleWebsiteLabelCss;
  }

  const createElement = document.createElement as (tag: string) => Dsl4RuntimeUiElement;
  const credits = createElement.call(document, 'div');
  credits.setAttribute('data-dsl4-title-credits', 'true');
  credits.style.cssText = titleCreditsCss;
  const workTitle = createElement.call(document, 'h1');
  const subtitle = createElement.call(document, 'p');
  const author = createElement.call(document, 'p');
  workTitle.setAttribute('data-dsl4-title-field', 'title');
  subtitle.setAttribute('data-dsl4-title-field', 'subtitle');
  author.setAttribute('data-dsl4-title-field', 'author');
  workTitle.style.cssText = `${titleCreditLineCss}font-weight:700;`;
  subtitle.style.cssText = `${titleCreditLineCss}font-weight:600;`;
  author.style.cssText = titleCreditLineCss;
  credits.appendChild(workTitle);
  credits.appendChild(subtitle);
  credits.appendChild(author);
  root.appendChild(credits);

  let storyCredits: Record<string, unknown> = {};
  let materialCredits: ReturnType<typeof readDsl4StoryCredits> = [];
  const creditCard = createDsl4StoryCardPresenter(
    document as unknown as Dsl4PreviewDocument,
    mount as unknown as Dsl4PreviewElement,
  );
  const rights = createElement.call(document, 'div');
  rights.setAttribute('data-dsl4-title-rights', 'true');
  rights.style.cssText = titleRightsCss;
  const scriptLicense = createElement.call(document, 'span');
  scriptLicense.setAttribute('data-dsl4-title-field', 'script-license');
  scriptLicense.style.cssText = 'max-width:100%;overflow-wrap:anywhere;';
  const divider = createElement.call(document, 'span');
  divider.textContent = '/';
  divider.setAttribute('aria-hidden', 'true');
  const materials = createElement.call(document, 'span');
  materials.style.cssText = titleMaterialsCss;
  const materialLabel = createElement.call(document, 'span');
  const materialCreditsButton = createElement.call(document, 'button');
  materialCreditsButton.type = 'button';
  materialCreditsButton.setAttribute('data-dsl4-title-action', 'credits');
  materialCreditsButton.style.cssText = titleMaterialsButtonCss;
  const openCredits = (event: {stopPropagation?: () => void}) => {
    event.stopPropagation?.();
    if (!materialCredits.length) return;
    void creditCard
      .showCredits(materialCredits, locale)
      .then((closed) => {
        if (closed) materialCreditsButton.focus?.();
      })
      .catch((error: unknown) => options.onError?.(error));
  };
  materialCreditsButton.addEventListener('click', openCredits);
  materials.appendChild(materialLabel);
  materials.appendChild(materialCreditsButton);
  rights.appendChild(scriptLicense);
  rights.appendChild(divider);
  rights.appendChild(materials);
  const renderCredits = () => {
    const text = (key: string) => {
      const value = storyCredits[key];
      return typeof value === 'string' ? value.trim() : '';
    };
    const license = text('scriptLicense');
    const hasMaterials = materialCredits.length > 0;
    const labels = titleRightsLabels[locale];
    rights.style.display = license || hasMaterials ? 'flex' : 'none';
    scriptLicense.textContent = license ? `${labels.script} ${license}` : '';
    scriptLicense.style.display = license ? '' : 'none';
    divider.style.display = license && hasMaterials ? '' : 'none';
    materials.style.display = hasMaterials ? 'inline-flex' : 'none';
    materialLabel.textContent = labels.materials;
    materialCreditsButton.textContent = labels.showCredits;
    const authorName = text('author');
    const titleSize = fitTitleLine(workTitle, text('title'), 7.5);
    const creditScale = Math.max(3, titleSize);
    fitTitleLine(subtitle, text('subtitle'), Math.min(3.6, creditScale * 0.8));
    fitTitleLine(
      author,
      authorName ? `${locale === 'ja' ? '作　' : 'By '}${authorName}` : '',
      Math.min(2.8, creditScale * 0.68),
    );
  };
  renderCredits();

  const start = createElement.call(document, 'button');
  start.type = 'button';
  start.setAttribute('data-dsl4-title-action', 'start');
  start.style.cssText = titleStartButtonCss;
  const onStart = options.onStart ?? options.onClose;
  // Preparing a story can hold the page for seconds. The busy state must be painted before that
  // work begins, so in a browser the start waits two frames; without frames it starts at once.
  const view = (document as {defaultView?: unknown}).defaultView as
    {requestAnimationFrame?: (callback: () => void) => unknown} | null | undefined;
  const nextFrame =
    typeof view?.requestAnimationFrame === 'function'
      ? (callback: () => void) => view.requestAnimationFrame!.call(view, callback)
      : null;
  const pageStyle = (document as {documentElement?: {style?: Record<string, string>}})
    .documentElement?.style;
  let busy = false;
  let restoreBusyStyles: (() => void) | null = null;
  const setBusy = (next: boolean) => {
    if (busy === next) return;
    busy = next;
    start.disabled = next;
    start.setAttribute('aria-busy', next ? 'true' : 'false');
    if (next) {
      const previous = {
        rootPointerEvents: root.style.pointerEvents ?? '',
        rootCursor: root.style.cursor ?? '',
        startCursor: start.style.cursor ?? '',
        pageCursor: pageStyle?.cursor ?? '',
      };
      // The overlay normally lets pointer events through to the Stage. While busy it covers the
      // Stage so the wait cursor shows there too and a second click cannot reach the story.
      root.style.pointerEvents = 'auto';
      root.style.cursor = 'wait';
      start.style.cursor = 'wait';
      if (pageStyle) pageStyle.cursor = 'wait';
      restoreBusyStyles = () => {
        root.style.pointerEvents = previous.rootPointerEvents;
        root.style.cursor = previous.rootCursor;
        start.style.cursor = previous.startCursor;
        if (pageStyle) pageStyle.cursor = previous.pageCursor;
      };
    } else {
      restoreBusyStyles?.();
      restoreBusyStyles = null;
    }
    renderStart();
  };
  const runStart = () => {
    try {
      void Promise.resolve(onStart())
        .catch((error: unknown) => options.onError?.(error))
        .finally(() => setBusy(false));
    } catch (error) {
      setBusy(false);
      options.onError?.(error);
    }
  };
  const onStartClick = () => {
    if (mode !== 'launch' || busy) return;
    if (!nextFrame) {
      runStart();
      return;
    }
    setBusy(true);
    nextFrame(() => nextFrame(() => (busy ? runStart() : undefined)));
  };
  start.addEventListener('click', onStartClick);
  root.appendChild(start);

  const onConfig = options.onConfig;
  let config: Dsl4RuntimeUiElement | null = null;
  let configLabel: Dsl4RuntimeUiElement | null = null;
  const onConfigClick = (event: {stopPropagation?: () => void}) => {
    // The title overlay sits on the Stage; the click must not also start the story.
    event?.stopPropagation?.();
    try {
      void Promise.resolve(onConfig?.()).catch((error: unknown) => options.onError?.(error));
    } catch (error) {
      options.onError?.(error);
    }
  };
  if (onConfig) {
    config = createElement.call(document, 'button');
    config.type = 'button';
    config.setAttribute('data-dsl4-title-action', 'config');
    config.style.cssText = titleConfigButtonCss;
    const icon = createElement.call(document, 'span');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.cssText = titleConfigIconCss;
    icon.textContent = '⚙';
    configLabel = createElement.call(document, 'span');
    config.appendChild(icon);
    config.appendChild(configLabel);
    config.addEventListener('click', onConfigClick);
    root.appendChild(config);
  }

  const onSaveList = options.onSaveList;
  let saveList: Dsl4RuntimeUiElement | null = null;
  let saveListVisible = false;
  const onSaveListClick = (event: {stopPropagation?: () => void}) => {
    // Like the settings action, opening the list must not also start the story.
    event?.stopPropagation?.();
    try {
      void Promise.resolve(onSaveList?.()).catch((error: unknown) => options.onError?.(error));
    } catch (error) {
      options.onError?.(error);
    }
  };
  if (onSaveList) {
    saveList = createElement.call(document, 'button');
    saveList.type = 'button';
    saveList.setAttribute('data-dsl4-title-action', 'save-list');
    saveList.style.cssText = titleSaveListButtonCss;
    saveList.hidden = true;
    saveList.style.display = 'none';
    saveList.addEventListener('click', onSaveListClick);
    root.appendChild(saveList);
  }

  const openStoryFile = options.onOpenStoryFile && createElement.call(document, 'button');
  let openStoryFileVisible = false;
  const onOpenStoryFileClick = (event: {stopPropagation?: () => void}) => {
    event?.stopPropagation?.();
    try {
      void Promise.resolve(options.onOpenStoryFile?.()).catch((error: unknown) =>
        options.onError?.(error),
      );
    } catch (error) {
      options.onError?.(error);
    }
  };
  if (openStoryFile) {
    openStoryFile.type = 'button';
    openStoryFile.setAttribute('data-dsl4-title-action', 'open-story-file');
    openStoryFile.style.cssText = titleSaveListButtonCss;
    openStoryFile.addEventListener('click', onOpenStoryFileClick);
    root.appendChild(openStoryFile);
  }

  const renderStart = () => {
    const launching = mode === 'launch';
    const offered = launching && saveList !== null && saveListVisible;
    start.hidden = !launching;
    start.style.display = launching ? 'flex' : 'none';
    const label = busy
      ? titlePreparingLabels[locale]
      : offered
        ? (options.locales[locale].restart ?? titleRestartLabels[locale])
        : (options.locales[locale].start ?? titleStartLabels[locale]);
    start.textContent = label;
    start.setAttribute('aria-label', label);
    start.setAttribute('data-dsl4-title-start-mode', offered ? 'restart' : 'start');
    // With the saved games offered, the start action gives up the bottom of its band so the
    // two sit in the rows of the website and settings actions, clear of the licence text.
    const showOpenStoryFile = Boolean(openStoryFile && openStoryFileVisible && !offered);
    start.style.height = offered || showOpenStoryFile ? '7%' : '16%';
    if (openStoryFile) {
      openStoryFile.textContent = titleOpenStoryFileLabels[locale];
      openStoryFile.hidden = !showOpenStoryFile;
      openStoryFile.style.display = showOpenStoryFile ? 'flex' : 'none';
    }
    if (saveList) {
      const text = options.locales[locale].saveList ?? titleSaveListLabels[locale];
      saveList.textContent = text;
      saveList.setAttribute('aria-label', text);
      saveList.hidden = !offered;
      saveList.style.display = offered ? 'flex' : 'none';
    }
    if (config && configLabel) {
      const text = options.locales[locale].config ?? titleConfigLabels[locale];
      configLabel.textContent = text;
      config.setAttribute('aria-label', text);
    }
  };
  root.appendChild(rights);
  renderStart();

  return Object.freeze({
    element: controls.element,
    canOpenSettings: () =>
      config !== null && mode === 'launch' && !busy && root.style.display === 'block',
    show(nextLocale?: 'en' | 'ja', nextMode: Dsl4RuntimeTitleMode = mode) {
      if (nextLocale !== undefined) locale = nextLocale === 'ja' ? 'ja' : 'en';
      if (mode !== nextMode) {
        mode = nextMode;
        controls.setActionState('close', {visible: mode === 'about'});
      }
      // Coming back to the title (a failed start, the end of the story) ends any wait.
      setBusy(false);
      renderStart();
      renderCredits();
      return controls.show(nextLocale === undefined ? undefined : locale);
    },
    hide: () => {
      creditCard.clear();
      // The title can be hidden just before the story's preparation blocks the page, so the wait
      // ends only once frames run again rather than here.
      if (busy && nextFrame) nextFrame(() => nextFrame(() => setBusy(false)));
      else setBusy(false);
      return controls.hide();
    },
    setStoryTitleScreen(value: unknown) {
      creditCard.clear();
      storyCredits = isRecord(value) ? value : {};
      materialCredits = readDsl4StoryCredits(value);
      renderCredits();
    },
    /** Offer the saved games, and say "from the beginning" on the start action, while true. */
    setSaveListVisible(visible: boolean) {
      if (typeof visible !== 'boolean') throw new TypeError('save list visible must be boolean');
      saveListVisible = visible;
      renderStart();
    },
    setOpenStoryFileVisible(visible: boolean) {
      openStoryFileVisible = visible;
      renderStart();
    },
    dispose: () => {
      creditCard.clear();
      materialCreditsButton.removeEventListener('click', openCredits);
      rights.remove();
      setBusy(false);
      openStoryFile?.removeEventListener('click', onOpenStoryFileClick);
      openStoryFile?.remove();
      start.removeEventListener('click', onStartClick);
      start.remove();
      saveList?.removeEventListener('click', onSaveListClick);
      saveList?.remove();
      config?.removeEventListener('click', onConfigClick);
      config?.remove();
      controls.dispose();
    },
  });
}
