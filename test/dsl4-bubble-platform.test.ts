import assert from 'node:assert/strict';
import {test} from 'vitest';

import {createDsl4BubblePlatform} from '../src/dsl4/platform/index.js';
import {prepareDsl4DefaultBubbleIndicator} from '../src/dsl4/platform/bubble-platform.js';
import type {BubbleSvgOverlayImageCapability} from '@kubohiroya/turbowarp-bubble/turbowarp-adapter';

test('SVG bubbles resolve and release images through the story-owned asset session', async () => {
  let released = false;
  const requested: unknown[] = [];
  let capability: BubbleSvgOverlayImageCapability | undefined;
  const assetManager = {
    isRegistered: () => true,
    getMimeType: () => 'image/svg+xml',
    async resolveDOMImageResource(name: unknown) {
      requested.push(name);
      return {
        url: 'blob:story-cue',
        width: 20,
        height: 18,
        mimeType: 'image/svg+xml',
        release() {
          released = true;
        },
      };
    },
  };
  const platform = createDsl4BubblePlatform({
    runtime: {renderer: {}},
    storyDocument: {version: '4.0'},
    assetManager,
    textCapability: {},
    createComposition(_runtime: unknown, options: Readonly<Record<string, unknown>>) {
      capability = options.svgOverlayImageCapability as BubbleSvgOverlayImageCapability;
      return {defineStyle() {}, async show() {}, async releaseAll() {}};
    },
  });
  assert.ok(capability);
  assert.equal(capability.isRegistered('cue'), true);
  const image = await capability.resolveImage('cue');
  assert.deepEqual(requested, ['cue']);
  assert.equal(image.src, 'blob:story-cue');
  assert.equal(image.svgSecurity, 'sanitized');
  await image.release?.();
  assert.equal(released, true);
  await platform.releaseAll();
});

const defaultIndicator = {
  frames: ['__dsl4_continue_on__', '__dsl4_continue_dim__'],
  frameIntervalSeconds: 0.5,
};

test('the default continue cue has two registered triangle frames for the waiting animation', async () => {
  const registered: Record<string, unknown>[] = [];
  await prepareDsl4DefaultBubbleIndicator({
    async registerEmbeddedAsset(input: unknown) {
      registered.push(input as Record<string, unknown>);
    },
  });
  assert.deepEqual(
    registered.map(({name}) => name),
    defaultIndicator.frames,
  );
  for (const frame of registered) {
    assert.equal(frame.mimeType, 'image/svg+xml');
    assert.match(new TextDecoder().decode(frame.bytes as Uint8Array), /M2 4h16l-8 10z/);
  }
  assert.notDeepEqual(registered[0]?.bytes, registered[1]?.bytes);
});

test('maps DSL 4.0 bubble styles into one host-owned Bubble composition', async () => {
  const definitions: unknown[] = [];
  const composition = {
    defineStyle(style: unknown) {
      definitions.push(style);
    },
    async show() {},
    async releaseAll() {},
  };
  const calls: unknown[][] = [];
  const platform = createDsl4BubblePlatform({
    runtime: {renderer: {}},
    storyDocument: {
      kind: 'StoryDocument',
      version: '4.0',
      bubbleStyles: {
        dialogue: {
          textStyle: 'dialogue-text',
          placement: 'up-right',
          visualStyle: 'WAVY',
          fillColor: '#dbeeff',
          borderColor: '#3f6d9e',
          characterIntervalSeconds: 0.05,
          portrait: {
            base: 'Face',
            lipSync: {frames: ['Lip1', 'Lip2'], frameIntervalSeconds: 0.08},
            placement: 'top-left',
            offset: [-4, 6, 120],
            cornerRadius: 12,
          },
          maxWidth: 320,
          textLocale: 'ja',
          continueIndicator: {frames: ['Next1', 'Next2'], periodSeconds: 4, mode: 'blink'},
          reveal: {unit: 'CHARACTER', intervalSeconds: 0.04, sound: 'Tick'},
          audio: {voice: 'Voice', finish: 'Finish'},
          showAnimation: {name: 'fadeIn', durationSeconds: 0.2},
          hideAnimation: {name: 'fadeOut', durationSeconds: 0.15},
          visibleAnimations: [{name: 'shake', count: 2}],
        },
      },
    },
    assetManager: {id: 'assets'},
    textCapability: {id: 'text'},
    createComposition(runtime, options) {
      calls.push([runtime, options]);
      return composition;
    },
  });

  assert.equal(platform.composition, composition);
  assert.deepEqual(definitions, [
    {
      name: '__dsl4_default__',
      textStyle: 'default',
      visualStyle: 'NORMAL',
      continueIndicator: defaultIndicator,
    },
    {
      name: '__dsl4_default_think__',
      textStyle: 'default',
      visualStyle: 'THINKING',
      continueIndicator: defaultIndicator,
    },
    {
      name: 'dialogue',
      textStyle: 'dialogue-text',
      placement: 'up-right',
      visualStyle: 'WAVY',
      fillColor: '#dbeeff',
      borderColor: '#3f6d9e',
      portrait: {
        base: 'Face',
        lipSync: {frames: ['Lip1', 'Lip2'], frameIntervalSeconds: 0.08},
        placement: 'top-left',
        offset: [-4, 6, 120],
        cornerRadius: 12,
      },
      maxWidth: 320,
      textLocale: 'ja',
      continueIndicator: {frames: ['Next1', 'Next2'], periodSeconds: 4, mode: 'blink'},
      reveal: {unit: 'CHARACTER', intervalSeconds: 0.04, sound: 'Tick'},
      audio: {voice: 'Voice', finish: 'Finish'},
      showAnimation: {name: 'fadeIn', durationSeconds: 0.2},
      hideAnimation: {name: 'fadeOut', durationSeconds: 0.15},
    },
  ]);
  assert.deepEqual(calls[0], [
    {renderer: {}},
    {
      imageResolver: {id: 'assets'},
      audio: {id: 'assets'},
      textCapability: {id: 'text'},
      // A host without an SVG overlay draws bubbles through scratch-render instead of refusing
      // to start, because Bubble is the only speech renderer DSL 4.0 has.
      svgOverlayUnsupportedBehavior: 'fallback',
    },
  ]);
  await platform.releaseAll();
});

test('adapts the owned Asset Cache composition as the Bubble SVG image capability', () => {
  const cache = {
    isRegistered: () => true,
    getMimeType: () => 'image/svg+xml',
    async resolveDOMImageResource() {
      return {width: 20, height: 20, url: 'blob:face', mimeType: 'image/svg+xml', release() {}};
    },
  };
  createDsl4BubblePlatform({
    runtime: {},
    storyDocument: {version: '4.0'},
    assetManager: cache,
    textCapability: {},
    createComposition(_runtime: unknown, options: Record<string, unknown>) {
      assert.equal(options.imageResolver, cache);
      assert.equal(options.audio, cache);
      assert.ok(options.svgOverlayImageCapability);
      return {defineStyle() {}, show() {}, releaseAll() {}};
    },
  });
});
