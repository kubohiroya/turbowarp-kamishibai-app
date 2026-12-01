// SPDX-License-Identifier: MPL-2.0

export type Dsl4SaveListLocale = 'en' | 'ja';
/** The screen that opened the save list. */
export type Dsl4SaveListContext = 'title' | 'playback' | 'menu';

/** One save as the list shows it. `slot` is the store key the callbacks receive back. */
export interface Dsl4SaveListEntry {
  slot: string;
  savedAt: string;
  sceneId: string;
  actionIndex: number;
  finished: boolean;
  /** A picture of the stage at the save point, as a data URL; null when none was kept. */
  thumbnail?: string | null;
}

const labels = {
  ja: {
    title: 'セーブデータ一覧',
    close: '閉じる',
    back: {title: '閉じる', playback: '設定に戻る', menu: '設定に戻る'},
    empty: 'セーブデータはありません。',
    scene: (sceneId: string, actionIndex: number) =>
      `シーン「${sceneId}」（${actionIndex + 1}番目の命令）`,
    thumbnail: (sceneId: string) => `シーン「${sceneId}」の画面`,
    noThumbnail: '画面なし',
    finished: '最後まで再生済み',
    load: '再生',
    delete: '削除',
    confirmDelete: '削除する',
    cancelDelete: 'やめる',
    save: '保存',
    exit: '終了',
    loading: '読み込んでいます…',
    saving: '保存しています…',
    saved: '保存しました。',
    deleted: '削除しました。',
    slotLimit:
      'セーブデータが上限に達しています。不要なセーブデータを削除してから保存してください。',
    failed: {
      list: 'セーブデータを読み込めませんでした',
      load: 'このセーブデータから再生できませんでした',
      delete: '削除できませんでした',
      save: '保存できませんでした',
      exit: '終了できませんでした',
    },
  },
  en: {
    title: 'Saved games',
    close: 'Close',
    back: {title: 'Close', playback: 'Back to settings', menu: 'Back to settings'},
    empty: 'There are no saved games.',
    scene: (sceneId: string, actionIndex: number) =>
      `Scene “${sceneId}” (action ${actionIndex + 1})`,
    thumbnail: (sceneId: string) => `The stage in scene “${sceneId}”`,
    noThumbnail: 'No picture',
    finished: 'Played to the end',
    load: 'Play',
    delete: 'Delete',
    confirmDelete: 'Delete',
    cancelDelete: 'Keep',
    save: 'Save',
    exit: 'Quit',
    loading: 'Loading…',
    saving: 'Saving…',
    saved: 'Saved.',
    deleted: 'Deleted.',
    slotLimit: 'There are as many saved games as this story can keep. Delete one, then save again.',
    failed: {
      list: 'The saved games could not be read',
      load: 'The story could not start from this save',
      delete: 'The save could not be deleted',
      save: 'The story could not be saved',
      exit: 'The story could not be stopped',
    },
  },
} as const;

const root = '[data-dsl4-save-list][data-dsl4-save-list]';
/** The same theme as the playback settings, which this list opens over. */
export const dsl4SaveListThemeCss = [
  `${root}{--dsl4-sl-bg:#fff;--dsl4-sl-fg:#25354a;--dsl4-sl-muted:#4b5b6e;--dsl4-sl-border:#9aa8b8;--dsl4-sl-button:#f5f8fc;--dsl4-sl-accent:#007d66;--dsl4-sl-on-accent:#fff;--dsl4-sl-danger:#b3261e;--dsl4-sl-scheme:light}`,
  `@media (prefers-color-scheme:dark){${root}{--dsl4-sl-bg:#1f2329;--dsl4-sl-fg:#e6eaf0;--dsl4-sl-muted:#b4bdc8;--dsl4-sl-border:#4a5563;--dsl4-sl-button:#2f3540;--dsl4-sl-accent:#5cc7ad;--dsl4-sl-on-accent:#0d2a23;--dsl4-sl-danger:#f2b8b5;--dsl4-sl-scheme:dark}}`,
  `${root} [data-dsl4-save-list-panel]{color-scheme:var(--color-scheme,var(--dsl4-sl-scheme));background:var(--ui-modal-background,var(--ui-primary,var(--dsl4-sl-bg)));color:var(--ui-modal-foreground,var(--text-primary,var(--dsl4-sl-fg)));border:1px solid var(--ui-black-transparent,var(--dsl4-sl-border))}`,
  `${root} h2{margin:0;font-size:18px;color:inherit}`,
  `${root} p{margin:2px 0;color:var(--text-primary,var(--dsl4-sl-muted));opacity:.9;font-size:12px}`,
  `${root} ul{list-style:none;margin:8px 0;padding:0;display:flex;flex-direction:column;gap:6px}`,
  `${root} li{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--ui-black-transparent,var(--dsl4-sl-border));border-radius:8px}`,
  `${root} [data-dsl4-save-list-entry-text]{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}`,
  `${root} [data-dsl4-save-list-entry-thumbnail]{flex:0 0 auto;width:96px;aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:4px;background:#000;color:#ccc;font-size:11px}`,
  `${root} [data-dsl4-save-list-entry-thumbnail] img{width:100%;height:100%;object-fit:contain;display:block}`,
  `${root} [data-dsl4-save-list-entry-date]{font-weight:600}`,
  `${root} [data-dsl4-save-list-entry-position]{font-size:12px;opacity:.85;overflow-wrap:anywhere}`,
  `${root} button{font:inherit;min-height:30px;padding:3px 10px;border:1px solid var(--ui-black-transparent,var(--dsl4-sl-border));border-radius:6px;background:var(--ui-secondary,var(--dsl4-sl-button));color:inherit;cursor:pointer;white-space:nowrap}`,
  `${root} button:hover:not(:disabled){border-color:var(--looks-secondary,var(--dsl4-sl-accent))}`,
  `${root} button:disabled{opacity:.55;cursor:default}`,
  `${root} [data-dsl4-save-list-close]{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;min-height:0;padding:0;border:0;background:transparent}`,
  `${root} :is([data-dsl4-save-list-action=load],[data-dsl4-save-list-action=save]){background:var(--dsl4-sl-accent);border-color:transparent;color:var(--dsl4-sl-on-accent);font-weight:600}`,
  `${root} [data-dsl4-save-list-action=confirm-delete]{border-color:var(--dsl4-sl-danger);color:var(--dsl4-sl-danger);font-weight:600}`,
  `${root} [data-dsl4-save-list-status][data-dsl4-save-list-error]{color:var(--dsl4-sl-danger)}`,
  `${root} button:focus-visible{outline:2px solid var(--looks-secondary,var(--dsl4-sl-accent));outline-offset:2px}`,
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

function errorText(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === 'string' ? error : '';
}

function formatSavedAt(savedAt: string, locale: Dsl4SaveListLocale) {
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return savedAt;
  try {
    return date.toLocaleString(locale === 'ja' ? 'ja-JP' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return date.toISOString();
  }
}

/**
 * The saved games of one story: play from a save or delete it, and while the story plays, save
 * the current point or quit to the menu.
 *
 * The list owns no saves and no story. It reads the saves through `listSaves`, hands the chosen
 * slot to the caller, and reads the list again after a delete or a save. Pausing the story,
 * restoring and stopping it stay the caller's, which also decides when the list closes.
 */
export function createDsl4SaveList(options: {
  document: unknown;
  mount: unknown;
  listSaves: () => Promise<ReadonlyArray<Dsl4SaveListEntry>>;
  onLoad: (slot: string) => unknown;
  onDelete: (slot: string) => unknown;
  /** Saves the current point during playback or after completing the story. */
  onSave?: () => unknown;
  canSave?: () => boolean;
  /** Stops the story and returns to the menu. Offered only while opened from playback. */
  onExit?: () => unknown;
  onClose: (context: Dsl4SaveListContext) => unknown;
  onError?: (error: unknown) => unknown;
}) {
  if (!isRecord(options)) throw new TypeError('save list options are required');
  const document = requireDocument(options.document);
  const mount = requireMount(options.mount);
  for (const key of ['listSaves', 'onLoad', 'onDelete', 'onClose'] as const) {
    if (typeof options[key] !== 'function') throw new TypeError(`${key} must be a function`);
  }
  for (const key of ['onSave', 'canSave', 'onExit', 'onError'] as const) {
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
  element.setAttribute('data-dsl4-save-list', 'true');
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.hidden = true;
  // Above the playback settings it opens from.
  element.style.cssText =
    'position:absolute;inset:0;z-index:2147482100;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.45);font:14px/1.4 sans-serif;cursor:default;';
  const themeStyle = create('style');
  themeStyle.textContent = dsl4SaveListThemeCss;
  const panel = create('div');
  panel.setAttribute('data-dsl4-save-list-panel', 'true');
  panel.style.cssText =
    'box-sizing:border-box;width:min(460px,94%);max-height:94%;overflow:auto;padding:10px 14px 12px;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.35);';

  const header = create('header');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;';
  const heading = create('h2');
  const close = create('button');
  close.type = 'button';
  close.setAttribute('data-dsl4-save-list-close', 'true');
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

  const status = create('p');
  status.setAttribute('data-dsl4-save-list-status', 'true');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const empty = create('p');
  empty.setAttribute('data-dsl4-save-list-empty', 'true');
  const list = create('ul');
  list.setAttribute('data-dsl4-save-list-entries', 'true');

  const footer = create('footer');
  footer.style.cssText =
    'display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:8px;';
  const save = create('button');
  save.type = 'button';
  save.setAttribute('data-dsl4-save-list-action', 'save');
  const exit = create('button');
  exit.type = 'button';
  exit.setAttribute('data-dsl4-save-list-action', 'exit');
  const back = create('button');
  back.type = 'button';
  back.setAttribute('data-dsl4-save-list-action', 'back');
  footer.append(save, exit, back);

  panel.append(header, status, empty, list, footer);
  element.append(themeStyle, panel);
  mount.appendChild(element);

  let open = false;
  let disposed = false;
  let busy = false;
  let loaded = false;
  let locale: Dsl4SaveListLocale = 'en';
  let context: Dsl4SaveListContext = 'title';
  let entries: ReadonlyArray<Dsl4SaveListEntry> = [];
  let confirming: string | null = null;
  let message: {text: string; error: boolean} | null = null;
  let generation = 0;
  let previousFocus: Element | null = null;

  const rowListeners: [EventTarget, string, () => void][] = [];
  function clearRows() {
    for (const [target, type, listener] of rowListeners.splice(0)) {
      target.removeEventListener(type, listener);
    }
    list.replaceChildren();
  }

  function button(action: string, text: string, onClick: () => void) {
    const node = create('button');
    node.type = 'button';
    node.setAttribute('data-dsl4-save-list-action', action);
    node.textContent = text;
    node.disabled = busy;
    node.addEventListener('click', onClick);
    rowListeners.push([node, 'click', onClick]);
    return node;
  }

  function render() {
    const text = labels[locale];
    element.setAttribute('lang', locale);
    element.setAttribute('aria-label', text.title);
    element.setAttribute('data-dsl4-save-list-context', context);
    heading.textContent = text.title;
    close.setAttribute('aria-label', text.close);
    close.setAttribute('title', text.close);

    status.textContent = message?.text ?? '';
    status.hidden = message === null;
    if (message?.error) status.setAttribute('data-dsl4-save-list-error', 'true');
    else status.removeAttribute('data-dsl4-save-list-error');

    empty.textContent = text.empty;
    empty.hidden = !loaded || entries.length > 0;

    clearRows();
    for (const entry of entries) {
      const row = create('li');
      row.setAttribute('data-dsl4-save-list-entry', entry.slot);
      const description = create('div');
      description.setAttribute('data-dsl4-save-list-entry-text', 'true');
      const date = create('span');
      date.setAttribute('data-dsl4-save-list-entry-date', 'true');
      date.textContent = formatSavedAt(entry.savedAt, locale);
      const position = create('span');
      position.setAttribute('data-dsl4-save-list-entry-position', 'true');
      position.textContent = entry.finished
        ? text.finished
        : text.scene(entry.sceneId, entry.actionIndex);
      description.append(date, position);
      // The stage as it was at the save point, so a save is recognised by its picture.
      const picture = create('div');
      picture.setAttribute('data-dsl4-save-list-entry-thumbnail', 'true');
      if (entry.thumbnail) {
        const image = create('img');
        image.src = entry.thumbnail;
        image.alt = text.thumbnail(entry.sceneId);
        image.setAttribute('data-dsl4-save-list-entry-image', 'true');
        picture.appendChild(image);
      } else {
        picture.textContent = text.noThumbnail;
      }
      row.append(picture, description);
      if (confirming === entry.slot) {
        row.append(
          button('confirm-delete', text.confirmDelete, () => void remove(entry.slot)),
          button('cancel-delete', text.cancelDelete, () => {
            confirming = null;
            render();
          }),
        );
      } else {
        row.append(
          button('load', text.load, () => void load(entry.slot)),
          button('delete', text.delete, () => {
            confirming = entry.slot;
            message = null;
            render();
          }),
        );
      }
      list.appendChild(row);
    }

    const playback = context === 'playback';
    save.hidden =
      context === 'title' || options.onSave === undefined || !(options.canSave?.() ?? playback);
    save.textContent = text.save;
    save.disabled = busy;
    exit.hidden = !playback || options.onExit === undefined;
    exit.textContent = text.exit;
    exit.disabled = busy;
    back.textContent = text.back[context];
    back.disabled = busy;
  }

  async function refresh() {
    const current = ++generation;
    try {
      const next = await options.listSaves();
      if (current !== generation || disposed) return;
      entries = Object.freeze([...next]);
      loaded = true;
      if (confirming !== null && !entries.some((entry) => entry.slot === confirming))
        confirming = null;
    } catch (error) {
      if (current !== generation || disposed) return;
      report(error);
      entries = Object.freeze([]);
      loaded = true;
      message = failure('list', error);
    }
    if (open) render();
  }

  function failure(kind: keyof (typeof labels)['en']['failed'], error: unknown) {
    if (isRecord(error) && error.code === 'K4-SAVE-SLOT-LIMIT')
      return {text: labels[locale].slotLimit, error: true};
    const detail = errorText(error);
    const prefix = labels[locale].failed[kind];
    return {text: detail ? `${prefix}: ${detail}` : `${prefix}.`, error: true};
  }

  /** Run one caller action at a time, with every button disabled until it settles. */
  async function perform(
    kind: keyof (typeof labels)['en']['failed'],
    action: () => unknown,
    after?: () => Promise<void> | void,
  ) {
    if (busy || !open || disposed) return false;
    busy = true;
    confirming = null;
    render();
    try {
      await action();
      return true;
    } catch (error) {
      report(error);
      message = failure(kind, error);
      return false;
    } finally {
      busy = false;
      if (!disposed) {
        await after?.();
        if (open) render();
      }
    }
  }

  async function load(slot: string) {
    message = null;
    await perform('load', () => options.onLoad(slot));
  }

  async function remove(slot: string) {
    message = null;
    const ok = await perform('delete', () => options.onDelete(slot), refresh);
    if (ok) {
      message = {text: labels[locale].deleted, error: false};
      if (open) render();
    }
  }

  async function saveCurrent() {
    if (save.hidden || !options.onSave) return;
    message = {text: labels[locale].saving, error: false};
    const onSave = options.onSave;
    const ok = await perform('save', () => onSave(), refresh);
    if (ok) {
      message = {text: labels[locale].saved, error: false};
      if (open) render();
    }
  }

  async function exitStory() {
    if (exit.hidden || !options.onExit) return;
    message = null;
    const onExit = options.onExit;
    await perform('exit', () => onExit());
  }

  function hide() {
    if (!open) return;
    open = false;
    generation += 1;
    confirming = null;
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
    if (!open || disposed || busy) return;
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
  listen(close, 'click', requestClose);
  listen(back, 'click', requestClose);
  listen(save, 'click', () => void saveCurrent());
  listen(exit, 'click', () => void exitStory());
  // Clicks on the backdrop must not reach the Stage, where they would advance the story.
  listen(element, 'pointerup', (event) => event.stopPropagation());
  listen(element, 'click', (event) => {
    event.stopPropagation();
    if (event.target === element) requestClose();
  });
  // Esc closes the list first, before the settings underneath or the story's keymap see it.
  listen(
    document,
    'keydown',
    (event) => {
      if (!open) return;
      const key = event as KeyboardEvent;
      if (key.key !== 'Escape' && key.code !== 'Escape') return;
      key.preventDefault();
      key.stopPropagation();
      key.stopImmediatePropagation?.();
      requestClose();
    },
    true,
  );

  return Object.freeze({
    element,
    show(state: {context: Dsl4SaveListContext; locale?: Dsl4SaveListLocale}) {
      if (disposed) throw new TypeError('save list is disposed');
      if (
        !isRecord(state) ||
        (state.context !== 'title' && state.context !== 'playback' && state.context !== 'menu')
      ) {
        throw new TypeError('save list context must be title, playback, or menu');
      }
      context = state.context;
      locale = state.locale === 'ja' ? 'ja' : 'en';
      message = {text: labels[locale].loading, error: false};
      loaded = false;
      entries = Object.freeze([]);
      confirming = null;
      if (!open) previousFocus = document.activeElement;
      open = true;
      element.hidden = false;
      element.style.display = 'flex';
      render();
      close.focus();
      const pending = refresh().then(() => {
        if (message?.text === labels[locale].loading) message = null;
        if (open) render();
      });
      return pending;
    },
    /** Close without reporting, for when the caller moves on itself (a load or a quit). */
    hide,
    isOpen: () => open,
    isBusy: () => busy,
    refresh,
    dispose() {
      if (disposed) return;
      disposed = true;
      open = false;
      generation += 1;
      clearRows();
      for (const [target, type, listener, capture] of listeners.splice(0)) {
        target.removeEventListener(type, listener, capture);
      }
      element.remove();
    },
  });
}

export type Dsl4SaveList = ReturnType<typeof createDsl4SaveList>;
