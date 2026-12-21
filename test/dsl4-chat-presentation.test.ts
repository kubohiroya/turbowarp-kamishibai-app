import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  createDsl4ChatPresentation,
  isDsl4EmbeddedPngHref,
} from '../src/dsl4/platform/chat-presentation.js';
import {dsl4TestProductionSourceFrontend as frontend} from './helpers/dsl4-test-frontend.ts';

const source = `kamishibai: '4.0'
inlineStyles:
  keyword: {color: '#1d4ed8', fontWeight: bold}
assets:
  guide: {kind: image, file: figures/guide.svg, delivery: embedded, loading: eager, retention: story}
  pura: {kind: costume, target: Pura, name: pura}
actors: {Pura: pura}
scenes:
  start:
    - Pura.say:
        stableId: explain
        text:
          - "保存と"
          - span: {text: コミット, style: keyword}
          - ruby: {base: 履歴, reading: りれき}
        figure: {asset: guide, alt: 記録の違い}
        waitFor: advance
`;
test('production frontend accepts named style and figure references and retains them in IR', () => {
  const result = frontend.parse(source, {sourceId: 'story.k4.yml'});
  assert.ok(result.ok, JSON.stringify(result));
  if (!result.ok) return;
  const story = result.storyDocument as Record<string, unknown>;
  assert.deepEqual(story.inlineStyles, {keyword: {color: '#1d4ed8', fontWeight: 'bold'}});
  const scenes = story.scenes as {actions: {args: Record<string, unknown>}[]}[];
  assert.deepEqual(scenes[0]?.actions[0]?.args.figure, {asset: 'guide', alt: '記録の違い'});
  assert.deepEqual((scenes[0]?.actions[0]?.args.text as unknown[])[1], {
    type: 'text',
    text: 'コミット',
    style: 'keyword',
  });
});
test('production frontend rejects undefined style, inline style object, non-SVG, missing alt', () => {
  for (const invalid of [
    source.replace('style: keyword', 'style: unknown'),
    source.replace('style: keyword', "style: {color: '#123456'}"),
    source.replace('guide.svg', 'guide.png'),
    source.replace(', alt: 記録の違い', ''),
    source.replace('asset: guide', 'asset: missing'),
  ]) {
    const result = frontend.parse(invalid, {sourceId: 'story.k4.yml'});
    assert.equal(result.ok, false, invalid);
  }
});
test('runtime surface resolves named styles and is scoped to the current owner', () => {
  const events: string[] = [];
  const runtime: Record<string, unknown> = {emit: (name: string) => events.push(name)};
  const controller = createDsl4ChatPresentation(
    runtime,
    {inlineStyles: {keyword: {color: '#123456', fontWeight: 'bold'}}},
    async () => {
      throw new Error('unused');
    },
  );
  controller.attach();
  const surface = runtime.kamishibaiChatPresentation as {getSnapshot(): unknown};
  controller.show({
    actor: 'pura',
    context: {actionPath: '/scenes/start/actions/0', generation: 1},
    text: [{type: 'text', text: '保存', style: 'keyword'}],
    figure: {asset: 'guide', alt: '図'},
  });
  assert.deepEqual(surface.getSnapshot(), {
    actor: 'pura',
    path: '/scenes/start/actions/0',
    generation: 1,
    runs: [
      {
        type: 'text',
        text: '保存',
        style: 'keyword',
        appearance: {color: '#123456', fontWeight: 'bold'},
      },
    ],
    figure: {asset: 'guide', alt: '図'},
  });
  controller.dispose();
  assert.equal(surface.getSnapshot(), null);
  assert.equal(runtime.kamishibaiChatPresentation, undefined);
  assert.equal(events.length, 2);
});

test('static SVG image href permits only a bounded embedded PNG screenshot', () => {
  const ns = 'http://www.w3.org/2000/svg';
  const prefix = 'data:image/png;base64,';
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1cAAAAASUVORK5CYII=';
  const href = prefix + png;
  assert.equal(isDsl4EmbeddedPngHref('image', ns, href), true);
  for (const denied of [
    'https://example.invalid/figure.png',
    'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    'data:text/html;base64,' + btoa('<script>alert(1)</script>'),
    prefix + btoa('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    prefix + 'A'.repeat(1024 * 1024),
    prefix + png + ' ',
    prefix + png.slice(0, -1),
  ]) {
    assert.equal(isDsl4EmbeddedPngHref('image', ns, denied), false, denied.slice(0, 40));
  }
  assert.equal(isDsl4EmbeddedPngHref('a', ns, href), false);
  assert.equal(isDsl4EmbeddedPngHref('image', 'http://www.w3.org/1999/xhtml', href), false);
  const oversized = Buffer.from(png, 'base64');
  oversized.writeUInt32BE(8193, 16);
  assert.equal(isDsl4EmbeddedPngHref('image', ns, prefix + oversized.toString('base64')), false);
});
