import assert from 'node:assert/strict';
import {test} from 'vitest';

import {createDsl4RuntimeTitleControls} from '../src/dsl4/platform/runtime-title-controls.js';
import {
  createFakeDocument,
  findByAttribute,
  requireByAttribute,
  type FakeElement,
} from './helpers/fake-dom.ts';
import {requireDefined, requireString} from './helpers/require-value.ts';

/**
 * Read the root the controls mounted.
 *
 * `runtime-title-controls` republishes the element the external app-shell factory returns, and that
 * package types it as `HTMLElement`. The module's own `Dsl4RuntimeUiElement` says the narrower
 * surface is the contract, and this suite drives it with the fake, so the read is named once here.
 */
function controlsRoot(controls: {element: unknown}): FakeElement {
  return controls.element as unknown as FakeElement;
}

test('shows the centered close icon only in application information', () => {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  let closeCount = 0;
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Official Website', close: 'Close'},
      ja: {website: '公式Webサイト', close: '閉じる'},
    },
    onWebsite() {},
    onClose() {
      closeCount += 1;
    },
  });

  const close = requireByAttribute(controlsRoot(controls), 'data-dsl4-title-action', 'close');
  const icon = requireByAttribute(close, 'data-dsl4-close-icon', 'true');
  const lines = findByAttribute(icon, 'data-dsl4-close-icon-line', 'true');
  assert.equal(lines.length, 2);
  assert.match(
    requireString(close.style.cssText, 'the close button cssText'),
    /left:92\.5%;top:1\.1111%;width:6\.6667%;height:8\.8889%/u,
  );
  assert.doesNotMatch(requireString(close.style.cssText, 'the close button cssText'), /font:/u);
  assert.equal(close.textContent, '');
  assert.equal(icon.getAttribute('aria-hidden'), 'true');
  for (const line of lines) {
    assert.match(
      requireString(line.style.cssText, 'a close icon line cssText'),
      /left:50%;top:50%/u,
    );
    assert.match(
      requireString(line.style.cssText, 'a close icon line cssText'),
      /transform:translate\(-50%,-50%\) rotate\((?:-)?45deg\)/u,
    );
    assert.match(
      requireString(line.style.cssText, 'a close icon line cssText'),
      /transform-origin:center/u,
    );
  }
  const [firstLine, secondLine] = lines;
  assert.notEqual(
    requireDefined(firstLine, 'the first close icon line').style.cssText,
    requireDefined(secondLine, 'the second close icon line').style.cssText,
  );

  const start = requireByAttribute(controlsRoot(controls), 'data-dsl4-title-action', 'start');
  controls.show('ja');
  assert.equal(close.style.display, 'none');
  close.click();
  assert.equal(closeCount, 0);
  controls.show('ja', 'about');
  assert.equal(close.style.display, 'flex');
  assert.equal(start.style.display, 'none');
  assert.equal(close.getAttribute('aria-label'), '閉じる');
  assert.equal(close.getAttribute('title'), '閉じる');
  start.click();
  assert.equal(closeCount, 0);
  close.click();
  assert.equal(closeCount, 1);
  controls.show('en');
  assert.equal(close.getAttribute('aria-label'), 'Close');
  assert.equal(close.style.display, 'flex');
  controls.show('en', 'launch');
  assert.equal(close.style.display, 'none');
  assert.equal(start.style.display, 'flex');
});

test('splits the title into a prominent start action and a quieter website action', () => {
  const document = createFakeDocument();
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const calls: string[] = [];
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Open Official Website', close: 'Close', start: 'Start Kamishibai'},
      ja: {website: '公式Webサイトを開く', close: '閉じる', start: '紙芝居を始める'},
    },
    onWebsite() {
      calls.push('website');
    },
    onClose() {
      calls.push('close');
    },
  });

  const root = controlsRoot(controls);
  assert.equal(root.style.zIndex, '0', 'title controls must stay below the host startup overlay');
  const start = requireByAttribute(root, 'data-dsl4-title-action', 'start');
  const website = requireByAttribute(root, 'data-dsl4-title-action', 'website');
  const startCss = requireString(start.style.cssText, 'the start button cssText');
  const websiteCss = requireString(website.style.cssText, 'the website button cssText');
  assert.match(startCss, /width:37%;height:16%/u);
  assert.match(startCss, /background:#007d66/u);
  assert.match(websiteCss, /width:31%;height:7%/u);
  assert.match(websiteCss, /background:#c6eadf/u);
  assert.equal(start.textContent, 'Start Kamishibai');

  controls.show('ja');
  assert.equal(start.textContent, '紙芝居を始める');
  assert.equal(start.getAttribute('aria-label'), '紙芝居を始める');
  const title = requireByAttribute(root, 'data-dsl4-title-field', 'title');
  const subtitle = requireByAttribute(root, 'data-dsl4-title-field', 'subtitle');
  const author = requireByAttribute(root, 'data-dsl4-title-field', 'author');
  assert.equal(title.style.display, 'none');
  const rights = requireByAttribute(root, 'data-dsl4-title-rights', 'true');
  const license = requireByAttribute(rights, 'data-dsl4-title-field', 'script-license');
  const materials = requireByAttribute(rights, 'data-dsl4-title-action', 'credits');
  const divider = requireByAttribute(rights, 'aria-hidden', 'true');
  assert.equal(rights.style.display, 'none');
  controls.setStoryTitleScreen({
    title: '浦島太郎',
    subtitle: '竜宮城の物語',
    author: '海野 なぎさ',
    scriptLicense: 'MPL-2.0',
    credits: [{title: 'Theme', author: 'Composer'}],
  });
  assert.equal(title.textContent, '浦島太郎');
  assert.equal(subtitle.textContent, '竜宮城の物語');
  assert.equal(author.textContent, '作　海野 なぎさ');
  assert.equal(rights.style.display, 'flex');
  assert.equal(license.textContent, '作品の台本 MPL-2.0');
  assert.equal(divider.textContent, '/');
  assert.equal(divider.style.display, '');
  assert.equal(materials.textContent, 'クレジットを表示');
  controls.show('en');
  assert.equal(license.textContent, 'Story script MPL-2.0');
  assert.equal(materials.textContent, 'Show credits');
  controls.setStoryTitleScreen({credits: [{title: 'Theme', author: 'Composer'}]});
  assert.equal(rights.style.display, 'flex');
  assert.equal(license.style.display, 'none');
  assert.equal(divider.style.display, 'none');
  controls.setStoryTitleScreen({author: '海野 なぎさ'});
  assert.equal(rights.style.display, 'none');
  assert.equal(author.textContent, 'By 海野 なぎさ');
  controls.setStoryTitleScreen({title: '海の向こうから聞こえてきた忘れられない夏の約束'});
  assert.match(requireString(title.style.fontSize, 'fitted title size'), /^min\(3\.\d+cqw/u);
  assert.equal(subtitle.style.display, 'none');
  assert.equal(author.style.display, 'none');
  start.click();
  website.click();
  assert.deepEqual(calls, ['close', 'website']);

  controls.dispose();
  assert.equal(findByAttribute(mount, 'data-dsl4-title-action', 'start').length, 0);
});

test('paints a busy start action and wait cursor before the start work blocks the page', async () => {
  const document = createFakeDocument();
  const frames: (() => void)[] = [];
  document.defaultView = {
    requestAnimationFrame(callback: () => void) {
      frames.push(callback);
      return frames.length;
    },
  };
  const pageStyle: Record<string, string> = {cursor: 'crosshair'};
  Object.assign(document, {documentElement: {style: pageStyle}});
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  let starts = 0;
  let finishStart: () => void = () => {};
  const controls = createDsl4RuntimeTitleControls({
    document,
    mount,
    locales: {
      en: {website: 'Open Official Website', close: 'Close'},
      ja: {website: '公式Webサイトを開く', close: '閉じる'},
    },
    onWebsite() {},
    onClose() {},
    onStart() {
      starts += 1;
      return new Promise<void>((resolve) => {
        finishStart = resolve;
      });
    },
  });
  const root = controlsRoot(controls);
  // The fake does not parse cssText, so an unset property reads back as empty after restoring.
  const pointerEvents = root.style.pointerEvents ?? '';
  const start = requireByAttribute(root, 'data-dsl4-title-action', 'start');
  controls.show('ja');

  start.click();
  // Nothing starts until the busy state has had two frames to reach the screen.
  assert.equal(starts, 0);
  assert.equal(start.disabled, true);
  assert.equal(start.getAttribute('aria-busy'), 'true');
  assert.equal(start.textContent, '準備しています…');
  assert.equal(root.style.cursor, 'wait');
  assert.equal(root.style.pointerEvents, 'auto');
  assert.equal(pageStyle.cursor, 'wait');
  start.click();
  frames.shift()!();
  assert.equal(starts, 0);
  frames.shift()!();
  assert.equal(starts, 1);

  // Hiding the title for the story keeps the wait until frames run again after the preparation.
  controls.hide();
  assert.equal(pageStyle.cursor, 'wait');
  frames.shift()!();
  frames.shift()!();
  assert.equal(pageStyle.cursor, 'crosshair');
  assert.equal(root.style.pointerEvents, pointerEvents);
  assert.equal(start.disabled, false);
  assert.equal(start.getAttribute('aria-busy'), 'false');

  controls.show('ja');
  assert.equal(start.textContent, '紙芝居を始める');
  start.click();
  frames.shift()!();
  frames.shift()!();
  assert.equal(starts, 2);
  // A start that settles while the title stays up (for instance a failed preparation) ends the wait.
  finishStart();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pageStyle.cursor, 'crosshair');
  assert.equal(start.textContent, '紙芝居を始める');
  controls.dispose();
});
