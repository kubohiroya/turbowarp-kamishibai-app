import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {test} from 'vitest';
import type * as conversionFeedback from '../../src/dsl4/embedded-yaml-conversion-feedback.js';

test('YAML conversion paints moving progress until the result is drawn, after success and failure', async () => {
  const bundle = await build({
    entryPoints: [
      fileURLToPath(
        new URL('../../src/dsl4/embedded-yaml-conversion-feedback.ts', import.meta.url),
      ),
    ],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'conversionFeedback',
  });
  const executablePath = [
    process.env.CHROME_BIN,
    process.env.GOOGLE_CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((path) => path && existsSync(path));
  const browser = await chromium.launch(executablePath ? {executablePath} : {});
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<!doctype html><html lang="ja"><dialog><button>ブロック表示</button></dialog><p>台本</p></html>',
    );
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    // The pointer rests on the button in the open dialog, and moves to the text after the dialog closes.
    await page.evaluate(() => document.querySelector('dialog')!.showModal());
    await page.locator('button').hover();
    await page.waitForFunction(() => document.querySelector('button:hover'));
    const outcome = await page.evaluate(async () => {
      const {createKamishibaiDocumentRepresentationAdapter} = (
        globalThis as unknown as {conversionFeedback: typeof conversionFeedback}
      ).conversionFeedback;
      const dialog = document.querySelector('dialog')!;
      const button = dialog.querySelector('button')!;
      const request = {kind: 'schema-blocks', direction: 'from-source'} as const;
      let changed = false;
      let observedFrame = false;
      let startedAfterFrame = false;
      const adapter = createKamishibaiDocumentRepresentationAdapter({
        vm: {runtime: {}, toJSON: () => JSON.stringify({targets: [], changed})},
        adapter: {
          inspect: () => ({available: true}),
          capture: () => ({source: 'scenes: {}'}),
          prepare: async (_snapshot, source) => ({source}),
          commit: async (_snapshot, prepared) => prepared,
          dispose() {},
        },
        reference: {providerId: 'kamishibai-dsl4', documentId: 'story'},
        buildCandidate: ({project, source}) => ({project, source, summary: 'script blocks'}),
        buildPreview: ({kind, source}) => {
          startedAfterFrame = observedFrame;
          return {kind, source, blocks: {hat: {opcode: 'story', topLevel: true}}, rootIds: ['hat']};
        },
      });
      const snapshot = adapter.capture();
      const preview = adapter.previewRepresentation!(snapshot, request);
      const duringPreview = await new Promise((resolve) => {
        requestAnimationFrame(() => {
          observedFrame = true;
          resolve({
            label: dialog.querySelector('[role="progressbar"]')?.getAttribute('aria-label'),
            // Only a transform keeps moving while scripts and layout keep the browser busy.
            moves: dialog
              .querySelector('[role="progressbar"] > div')
              ?.getAnimations()
              .map((animation) => [
                animation.playState,
                (animation.effect as KeyframeEffect)
                  .getKeyframes()
                  .every((frame) => 'transform' in frame),
              ]),
            cursor: getComputedStyle(button).cursor,
            others: getComputedStyle(document.querySelector('p')!).cursor,
            focused: document.activeElement === button,
            // A new style sheet would make the browser check every block before the first progress.
            sheets: document.styleSheets.length,
          });
        });
      });
      await preview;
      const drawn = async () => {
        for (let frame = 0; frame < 60 && document.querySelector('[role="progressbar"]'); frame++)
          await new Promise(requestAnimationFrame);
      };
      const untilDrawn = !!dialog.querySelector('[role="progressbar"]');
      await drawn();
      const afterPreview = {
        progress: !!dialog.querySelector('[role="progressbar"]'),
        cursor: getComputedStyle(button).cursor,
      };
      const candidate = await adapter.prepareRepresentation(snapshot, request);
      dialog.close();
      const under = document.querySelector('p')!;
      under.style.cursor = 'help';
      changed = true;
      const commit = adapter.commitRepresentation(snapshot, candidate);
      under.dispatchEvent(new PointerEvent('pointerover', {bubbles: true}));
      const duringCommit = {
        progress: !!document.querySelector(
          'body > [data-dsl4-yaml-conversion] [role="progressbar"]',
        ),
        // The panel of the preparation is reused rather than shown twice.
        panels: document.querySelectorAll('[data-dsl4-yaml-conversion]').length,
        cursor: getComputedStyle(under).cursor,
      };
      const error = await commit.catch((cause: {code: string}) => cause.code);
      await drawn();
      const afterCommit = {
        progress: !!document.querySelector('[role="progressbar"]'),
        cursor: getComputedStyle(under).cursor,
      };
      const leftovers = document.querySelectorAll('button[style], style').length;
      return {
        duringPreview,
        startedAfterFrame,
        untilDrawn,
        afterPreview,
        duringCommit,
        error,
        afterCommit,
        leftovers,
      };
    });
    assert.deepEqual(outcome, {
      duringPreview: {
        label: 'ブロック表示に切り替えています…',
        moves: [['running', true]],
        cursor: 'wait',
        others: 'auto',
        focused: true,
        sheets: 0,
      },
      startedAfterFrame: true,
      untilDrawn: true,
      afterPreview: {progress: false, cursor: 'default'},
      duringCommit: {progress: true, panels: 1, cursor: 'wait'},
      error: 'PROJECT_CONFLICT',
      afterCommit: {progress: false, cursor: 'help'},
      leftovers: 0,
    });
  } finally {
    await browser.close();
  }
});
