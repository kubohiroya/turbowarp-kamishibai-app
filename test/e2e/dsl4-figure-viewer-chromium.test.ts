import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'vitest';
import {chromium} from 'playwright-core';
import type {createDsl4FigureViewer} from '../../src/dsl4/platform/figure-viewer.js';

interface FigureTestWindow {
  keys: number;
  createDsl4FigureViewer: typeof createDsl4FigureViewer;
  viewer: ReturnType<typeof createDsl4FigureViewer>;
  url: string;
}

test('story figure viewer uses a centered modal, closes on outside or Escape, and restores focus', async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || process.env.GOOGLE_CHROME_BIN || 'chromium',
    args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage({viewport: {width: 1200, height: 900}});
    await page.setContent('<html lang="ja"><body><button id="thumb">図版</button></body></html>');
    const script = await readFile(
      new URL('../../dist/dsl4/platform/figure-viewer.js', import.meta.url),
      'utf8',
    );
    await page.addScriptTag({
      content: script.replace(
        'export function createDsl4FigureViewer',
        'function createDsl4FigureViewer',
      ),
    });
    await page.evaluate(() => {
      const win = window as unknown as FigureTestWindow;
      win.keys = 0;
      document.addEventListener('keydown', () => win.keys++, true);
      const create = (window as unknown as FigureTestWindow).createDsl4FigureViewer;
      win.viewer = create(document);
      const thumb = document.getElementById('thumb')!;
      win.url = URL.createObjectURL(
        new Blob(
          [
            '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="blue"/></svg>',
          ],
          {type: 'image/svg+xml'},
        ),
      );
      thumb.onclick = () =>
        win.viewer.open(
          {asset: 'figure', alt: '図版'},
          {url: win.url, mimeType: 'image/svg+xml', release() {}},
          thumb,
        );
    });
    const thumb = page.locator('#thumb');
    await thumb.click();
    const modal = page.locator('dialog[data-dsl4-figure-viewer][open]');
    await modal.waitFor();
    const bounds = await modal.boundingBox();
    assert.ok(bounds);
    assert.ok(Math.abs(bounds.x + bounds.width / 2 - 600) < 2);
    assert.ok(Math.abs(bounds.y + bounds.height / 2 - 450) < 2);
    await page.waitForFunction(
      () => (document.querySelector('dialog img') as HTMLImageElement)?.naturalWidth === 120,
    );
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await modal.waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => (window as unknown as FigureTestWindow).keys), 0);
    assert.equal(await thumb.evaluate((e) => e === document.activeElement), true);
    await thumb.click();
    await page.mouse.click(1, 1);
    await modal.waitFor({state: 'hidden'});
    await page.evaluate(() => {
      const w = window as unknown as FigureTestWindow;
      w.viewer.dispose();
      URL.revokeObjectURL(w.url);
    });
  } finally {
    await browser.close();
  }
}, 30000);
