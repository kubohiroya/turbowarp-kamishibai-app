import assert from 'node:assert/strict';
import {test, vi} from 'vitest';

import {createDsl4LoadingScreenPresenter} from '../src/dsl4/platform/loading-screen-presenter.js';
import {
  createDsl4RuntimeApplicationMenu,
  dsl4RuntimeApplicationMenuDefaultIcons,
} from '../src/dsl4/platform/runtime-application-menu.js';
import {createDsl4RuntimeSourceChooser} from '../src/dsl4/platform/runtime-source-chooser.js';
import {createDsl4RuntimeTitleControls} from '../src/dsl4/platform/runtime-title-controls.js';
import {
  createDsl4StoryCardPresenter,
  readDsl4StoryEnding,
} from '../src/dsl4/platform/story-ending.js';
import type {FakeElement} from './helpers/fake-dom.ts';
import {
  createFakeDocument,
  findByAttribute,
  requireByAttribute,
  requireFirst,
} from './helpers/fake-dom.ts';

/**
 * The app-shell package types the element it hands back as the platform's `HTMLElement`, while
 * these suites drive it through an injected fake. Read it as what is actually there.
 */
const asFake = (element: unknown) => element as unknown as FakeElement;

const menuLocales = Object.freeze({
  en: Object.freeze({
    open: 'Open',
    reload: 'Reload',
    build: 'Build',
    about: 'About',
    settings: 'Settings',
  }),
  ja: Object.freeze({
    open: '台本を開く',
    reload: 'もう一度',
    build: '配布用SB3を作る',
    about: 'アプリ情報',
    settings: '設定',
  }),
});

/** A fake document with one mounted stage element, which every case here builds first. */
function stageMount() {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  return {document, mount};
}

test('title controls render injected Kamishibai copy, icon, and stage-relative close glyph', () => {
  const {document, mount} = stageMount();
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Official Website', close: 'Close'},
      ja: {website: '公式Webサイト', close: '閉じる'},
    },
    websiteIconUrl: 'https://example.test/site.png',
    onWebsite() {},
    onClose() {},
  });

  const root = requireByAttribute(mount, 'data-dsl4-title-controls', 'true');
  assert.equal(root, controls.element);
  assert.equal(root.getAttribute('aria-label'), 'Kamishibai title controls');

  const website = requireByAttribute(root, 'data-dsl4-title-action', 'website');
  assert.equal(website.getAttribute('aria-label'), 'Official Website');
  assert.equal(controls.show('ja'), 'ja');
  assert.equal(website.getAttribute('aria-label'), '公式Webサイト');
  // An unknown locale falls back to the Kamishibai default rather than the browser language.
  // An unsupported locale is rejected by the surface, not by the type, so ask for one.
  assert.equal(controls.show('fr' as 'en'), 'en');

  const icon = requireFirst(website.children, 'website icon');
  assert.equal(icon.style.backgroundImage, 'url("https://example.test/site.png")');
  assert.equal(icon.style.backgroundSize, 'contain');
  assert.match(String(icon.style.cssText), /width:3\.5cqw;height:3\.5cqw/u);

  // The stage scales with its container, so the close glyph must stay in container units.
  const lines = findByAttribute(root, 'data-dsl4-close-icon-line', 'true');
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.match(String(line.style.cssText), /width:4\.1667cqw;height:\.625cqw/u);
    assert.doesNotMatch(String(line.style.cssText), /px/u);
  }

  controls.dispose();
  assert.equal(findByAttribute(mount, 'data-dsl4-title-controls', 'true').length, 0);
});

test('times an end card and cancels the older card without affecting its replacement', async () => {
  const {document, mount} = stageMount();
  const ending = readDsl4StoryEnding({
    ending: {card: {seconds: 0.5, showCredits: false}},
    titleScreen: {credits: [{title: 'Theme', author: 'Composer'}]},
  });
  assert.ok(ending);
  vi.useFakeTimers();
  const presenter = createDsl4StoryCardPresenter(
    document as unknown as Parameters<typeof createDsl4StoryCardPresenter>[0],
    mount as unknown as Parameters<typeof createDsl4StoryCardPresenter>[1],
  );
  try {
    const first = presenter.showEnding(ending, 'ja');
    await vi.advanceTimersByTimeAsync(250);
    const second = presenter.showEnding(ending, 'en');
    assert.equal(await first, false);
    const card = requireByAttribute(mount, 'data-dsl4-ending-card', 'true');
    assert.equal(card.getAttribute('aria-label'), 'The End');
    assert.equal(findByAttribute(card, 'data-dsl4-story-credit-list', 'true').length, 0);
    await vi.advanceTimersByTimeAsync(250);
    assert.equal(findByAttribute(mount, 'data-dsl4-ending-card', 'true').length, 1);
    await vi.advanceTimersByTimeAsync(250);
    assert.equal(await second, true);
    assert.equal(findByAttribute(mount, 'data-dsl4-ending-card', 'true').length, 0);
  } finally {
    presenter.clear();
    vi.useRealTimers();
  }
});

test('reads the next work an ending names, with or without a card', () => {
  assert.deepEqual(readDsl4StoryEnding({ending: {next: 'chapter-02.sb3'}}), {
    card: null,
    credits: [],
    next: 'chapter-02.sb3',
  });
  assert.equal(
    readDsl4StoryEnding({ending: {card: {}, next: '../part-2/start.sb3'}})?.next,
    '../part-2/start.sb3',
  );
  assert.equal(
    readDsl4StoryEnding({ending: {next: 'https://example.com/works/2.sb3'}})?.next,
    'https://example.com/works/2.sb3',
  );
  for (const next of ['javascript:alert(1).sb3', '/root.sb3', 'next.sb3?x=1', 'next.html', 1]) {
    assert.equal(readDsl4StoryEnding({ending: {next}}), null, String(next));
    assert.equal(readDsl4StoryEnding({ending: {card: {}, next}})?.next, undefined, String(next));
  }
});

test('title controls invoke injected actions and report their failures', async () => {
  const {document, mount} = stageMount();
  const failures: unknown[] = [];
  let closes = 0;
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Official Website', close: 'Close'},
      ja: {website: '公式Webサイト', close: '閉じる'},
    },
    onWebsite() {
      return Promise.reject(new Error('website unavailable'));
    },
    onClose() {
      closes += 1;
    },
    onError(error) {
      failures.push(error);
    },
  });

  controls.show('en', 'about');
  requireByAttribute(asFake(controls.element), 'data-dsl4-title-action', 'close').click();
  requireByAttribute(asFake(controls.element), 'data-dsl4-title-action', 'website').click();
  await Promise.resolve();
  assert.equal(closes, 1);
  assert.equal(failures.length, 1);
  assert.match(String((failures[0] as Error | undefined)?.message), /website unavailable/u);
  controls.dispose();
});

test('application menu keeps the Kamishibai icon set, recolor, and stage-relative layout', () => {
  const {document, mount} = stageMount();
  const menu = createDsl4RuntimeApplicationMenu({
    document,
    mount,
    locales: menuLocales,
    onOpen() {},
    onReload() {},
    onBuild() {},
    onAbout() {},
    onSettings() {},
  });

  const root = requireByAttribute(mount, 'data-dsl4-application-menu', 'true');
  assert.equal(root.getAttribute('aria-label'), 'Kamishibai application menu');

  const menuActionNames = ['open', 'reload', 'build', 'about', 'settings'] as const;
  const button = (action: string) =>
    requireByAttribute(asFake(root), 'data-dsl4-menu-action', action);
  for (const action of menuActionNames) {
    const icon = requireFirst(button(action).children, `${action} icon`);
    assert.equal(
      icon.style.backgroundImage,
      `url("${dsl4RuntimeApplicationMenuDefaultIcons[action]}")`,
    );
    // The shipped artwork is dark line art, so the stage buttons recolor it instead of
    // carrying a second icon set.
    assert.equal(icon.style.filter, 'invert(1) brightness(1.7) saturate(.35)');
    assert.match(String(icon.style.cssText), /width:6\.6667cqw;height:6\.6667cqw/u);
  }

  assert.equal(button('about').style.top, '58.8889%');
  assert.equal(button('build').hidden, true);

  menu.setBuildState({visible: true, enabled: true, status: 'Ready'});
  assert.equal(button('build').hidden, false);
  assert.equal(button('build').style.top, '43%');
  assert.equal(button('build').style.width, '80%');
  assert.equal(button('about').style.top, '68%');

  const status = requireByAttribute(root, 'data-dsl4-menu-build-status', 'true');
  assert.equal(status.textContent, 'Ready');
  assert.equal(status.style.color, '#004d40');

  menu.setBuildState({visible: false});
  assert.equal(button('about').style.top, '58.8889%');
  assert.equal(status.textContent, '');
  menu.dispose();
});

test('application menu centers reload when only reload, about, and settings are offered', () => {
  const {document, mount} = stageMount();
  const menu = createDsl4RuntimeApplicationMenu({
    document,
    mount,
    locales: menuLocales,
    openVisible: false,
    onReload() {},
    onAbout() {},
    onSettings() {},
  });
  const button = (action: string) =>
    requireByAttribute(asFake(menu.element), 'data-dsl4-menu-action', action);
  assert.equal(button('open').hidden, true);
  const reload = button('reload');
  assert.equal(reload.style.left, '31.6667%');
  const margins =
    Number.parseFloat(String(reload.style.left)) * 2 +
    Number.parseFloat(String(reload.style.width));
  assert.ok(Math.abs(margins - 100) < 0.001, `reload is off center: ${margins}`);
  assert.equal(button('about').style.left, '10%');
  assert.equal(button('settings').style.left, '53.3333%');
  menu.dispose();
});

test('application menu follows the UI locale and opens Settings', () => {
  const {document, mount} = stageMount();
  let settingsOpens = 0;
  const menu = createDsl4RuntimeApplicationMenu({
    document,
    mount,
    locales: menuLocales,
    initialLocale: 'ja',
    onOpen() {},
    onReload() {},
    onAbout() {},
    onSettings() {
      settingsOpens += 1;
    },
    reloadEnabled: false,
  });
  const root = asFake(menu.element);
  const open = requireByAttribute(root, 'data-dsl4-menu-action', 'open');
  const reload = requireByAttribute(root, 'data-dsl4-menu-action', 'reload');
  const settings = requireByAttribute(root, 'data-dsl4-menu-action', 'settings');
  assert.equal(menu.show(), 'ja');
  assert.equal(open.getAttribute('aria-label'), '台本を開く');
  assert.equal(reload.disabled, true);
  assert.equal(reload.style.cursor, 'not-allowed');
  assert.equal(settings.hidden, false);
  assert.equal(settings.getAttribute('aria-label'), '設定');
  settings.click();
  assert.equal(settingsOpens, 1);

  menu.setLocale('en');
  assert.equal(open.getAttribute('aria-label'), 'Open');
  assert.equal(settings.getAttribute('aria-label'), 'Settings');
  menu.setReloadEnabled(true);
  assert.equal(reload.disabled, false);
  assert.equal(reload.style.cursor, 'pointer');
  menu.dispose();
});

test('source chooser centers the injected Kamishibai choices', () => {
  const {document, mount} = stageMount();
  const chooser = createDsl4RuntimeSourceChooser({
    document,
    mount,
    locales: {
      en: {openFile: 'Open story file', openProject: 'Open project directory', cancel: 'Cancel'},
      ja: {openFile: '台本ファイルを開く', openProject: 'プロジェクトを開く', cancel: 'やめる'},
    },
    onFile() {},
    onProject() {},
    onCancel() {},
  });

  const root = requireByAttribute(mount, 'data-dsl4-source-chooser', 'true');
  assert.equal(root, chooser.element);
  chooser.show('en', {fileEnabled: false});
  for (const choice of ['file', 'project', 'cancel']) {
    const button = requireByAttribute(root, 'data-dsl4-source-choice', choice);
    assert.match(String(button.style.cssText), /justify-content:center;text-align:center;/u);
    assert.doesNotMatch(String(button.style.cssText), /grid-template-columns/u);
  }
  assert.equal(requireByAttribute(root, 'data-dsl4-source-choice', 'file').disabled, true);
  assert.equal(requireByAttribute(root, 'data-dsl4-source-choice', 'project').disabled, false);
  chooser.dispose();
});

test('loading screen stays hidden until the story supplies loading artwork', () => {
  const {document, mount} = stageMount();
  const presenter = createDsl4LoadingScreenPresenter({document, mount});
  const root = requireByAttribute(mount, 'data-dsl4-loading-screen', 'true');
  assert.equal(root.getAttribute('aria-hidden'), 'true');

  presenter.setLoading({visible: true});
  assert.equal(root.style.display, 'none');

  presenter.setLoading({visible: true, resources: {backdrop: 'blob:backdrop', costumes: []}});
  assert.equal(root.style.display, 'flex');
  assert.equal(requireFirst(root.children, 'loading backdrop').src, 'blob:backdrop');

  presenter.setLoading({visible: false, resources: {backdrop: 'blob:backdrop'}});
  assert.equal(root.style.display, 'none');
  presenter.dispose();
  assert.equal(findByAttribute(mount, 'data-dsl4-loading-screen', 'true').length, 0);
});
