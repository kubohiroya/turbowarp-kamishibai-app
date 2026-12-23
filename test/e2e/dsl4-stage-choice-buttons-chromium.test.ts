import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {test} from 'vitest';
import {createDsl4TestSourceFrontend} from '../helpers/dsl4-test-frontend.ts';

test('stage choices accept click, tap, focused keys and authored shortcuts and clean up on stop', async () => {
  const position = {line: 1, column: 1, offset: 0};
  const range = {start: position, end: position};
  const track = (locale: string, labels: Record<string, string>) => ({
    entryPath: `${locale}.k4.yml`,
    entryRange: range,
    declarationRange: range,
    sourcePaths: [`${locale}.k4.yml`],
    lines: {},
    origins: {},
    labels: {opening: labels},
  });
  const source = createDsl4TestSourceFrontend({localizedStoryEnabled: true}).parse(
    `
kamishibai: '4.0'
localization: {default: ja, tracks: {ja: ja.k4.yml, en: en.k4.yml}}
variables: {route: none}
scenes:
  opening:
    - choice:
        presentation:
          title: どちらへ？
          layout: row
          position: top
          theme: {button: '#70462e'}
        options:
          stairs:
            scene: ending
            button: {labelId: stairs}
            variables: [{setVariable: {name: route, value: stairs}}]
          door:
            scene: ending
            button:
              labelId: door
              inspectData: {target: Practice, name: numbers, view: array, tab: values, focus: swap}
            variables: [{setVariable: {name: route, value: door}}]
          garden:
            scene: ending
            key: KeyG
            variables: [{setVariable: {name: route, value: garden}}]
        timeout: {seconds: 20, option: garden}
  ending: []
`,
    {
      sourceId: 'stage-choice.kamishibai.yaml',
      localization: {
        default: 'ja',
        tracks: {
          ja: track('ja', {stairs: '階段', door: '扉'}),
          en: track('en', {stairs: 'Stairs'}),
        },
        nodes: [],
      },
    },
  );
  assert.ok(source.ok, JSON.stringify(source.diagnostics));

  const result = await build({
    stdin: {
      contents: `
export {createDsl4RuntimeController} from './src/dsl4/runtime-controller.ts';
export {createDsl4LocalizedPlayback} from './src/dsl4/localized-playback.ts';
export {createDsl4StageChoiceButtonPort} from './src/dsl4/platform/stage-choice-button-port.ts';
`,
      resolveDir: path.resolve('.'),
    },
    bundle: true,
    format: 'iife',
    globalName: 'StageChoiceFixture',
    write: false,
  });
  const bundle = result.outputFiles[0]?.text;
  assert(bundle);

  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--no-sandbox'],
  });
  try {
    const page = await browser.newPage({hasTouch: true});
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.setContent(`
      <!doctype html><html lang="ja"><meta charset="utf-8">
      <button id="before">台本</button>
      <div id="stage" style="position:relative; width:320px; height:240px">
        <canvas width="320" height="240"></canvas>
        <div id="overlay" style="position:absolute; inset:0; pointer-events:none"></div>
      </div>
    `);
    await page.addScriptTag({content: bundle});
    await page.evaluate(`
      window.playChoice = () => {
        document.querySelector('#before').focus();
        const stage = {
          canvas: document.querySelector('canvas'),
          overlayContainer: document.querySelector('#overlay')
        };
        const storyDocument = ${JSON.stringify(source.storyDocument)};
        window.localized = StageChoiceFixture.createDsl4LocalizedPlayback(storyDocument.localization);
        window.requests = [];
        window.controller = StageChoiceFixture.createDsl4RuntimeController({
          storyDocument,
          localizedPlayback: window.localized,
          port: {
            ...StageChoiceFixture.createDsl4StageChoiceButtonPort({renderer: stage, emit: (type, payload) => window.requests.push([type,payload])}),
            wait({seconds}, {signal}) {
              if (seconds !== 20) throw new Error('unexpected choice timeout');
              return new Promise((resolve, reject) => {
                window.expireChoice = resolve;
                signal.addEventListener('abort', () => reject(signal.reason), {once: true});
              });
            },
            keyInputToChangeScene(_payload, {signal}) {
              return new Promise((_, reject) => {
                signal.addEventListener('abort', () => reject(signal.reason), {once: true});
              });
            },
          },
        });
        window.runChoice = window.controller.start();
      };
    `);

    const group = page.getByRole('group', {name: 'どちらへ？'});
    const stairs = group.getByRole('button', {name: '階段'});
    const door = group.getByRole('button', {name: '扉'});
    for (const [choose, route] of [
      [() => door.click(), 'door'],
      [() => door.tap(), 'door'],
      [
        async () => {
          await page.keyboard.press('Tab');
          await page.keyboard.press('Space');
        },
        'door',
      ],
      [() => page.keyboard.press('g'), 'garden'],
      [() => page.evaluate('window.expireChoice()'), 'garden'],
    ] as const) {
      await page.mouse.move(0, 0);
      await page.evaluate('window.playChoice()');
      await group.waitFor();
      assert.deepEqual(await group.getByRole('button').allTextContents(), ['階段', '扉']);
      assert.equal(await stairs.evaluate((button) => button === document.activeElement), true);
      assert.equal(
        await door.evaluate((button) => getComputedStyle(button).backgroundColor),
        'rgb(112, 70, 46)',
      );
      assert.deepEqual(await page.evaluate('window.requests'), []);
      await choose();
      await page.evaluate('window.runChoice');
      await group.waitFor({state: 'detached'});
      assert.equal(await page.evaluate('window.controller.getState().variables.route'), route);
      assert.deepEqual(
        await page.evaluate('window.requests'),
        route === 'door'
          ? [
              [
                'TW_INSPECT_DATA',
                {target: 'Practice', name: 'numbers', view: 'array', tab: 'values', focus: 'swap'},
              ],
            ]
          : [],
      );
      assert.equal(await page.evaluate('document.activeElement.id'), 'before');
    }

    await page.evaluate('window.playChoice()');
    await group.waitFor();
    await page.evaluate(`
      window.localized.setSelection('subtitle', 'en');
      window.controller.refreshLocalizedLabels();
    `);
    assert.deepEqual(await group.getByRole('button').allTextContents(), ['Stairs', '扉']);
    assert.equal(
      await group
        .getByRole('button', {name: 'Stairs'})
        .evaluate((button) => button === document.activeElement),
      true,
    );
    await page.evaluate('window.controller.stop()');
    await group.waitFor({state: 'detached'});
    assert.equal(await page.evaluate('window.controller.getState().variables.route'), 'none');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
