import {guardDsl4CompositionCreation} from '../creation-cleanup.js';
import {
  createAssetManagerSvgOverlayImageCapability,
  createTurboWarpBubbleComposition,
  type AssetManagerDOMImageCapability,
} from '@kubohiroya/turbowarp-bubble/turbowarp-adapter';
import {
  bubbleStyleNameForStyleIds,
  composeBubbleStyles,
  dsl4NarrationBubbleDefaults,
} from '../bubble-style.js';
import type {Dsl4CompositionMethod, Dsl4ForwardedFactory} from './composition-contract.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const bubbleStyleFields = Object.freeze([
  'textStyle',
  'maxWidth',
  'textLocale',
  'placement',
  'distance',
  'tailLength',
  'offset',
  'visualStyle',
  'portrait',
  'continueIndicator',
  'reveal',
  'audio',
  'showAnimation',
  'hideAnimation',
]);

function defineStyle(
  composition: Record<'defineStyle' | 'releaseAll', Dsl4CompositionMethod>,
  name: string,
  style: Record<string, unknown>,
) {
  composition.defineStyle(
    Object.fromEntries([
      ['name', name],
      ['textStyle', style.textStyle ?? 'default'],
      ...bubbleStyleFields
        .filter((field) => field !== 'textStyle' && Object.hasOwn(style, field))
        .map((field) => [field, style[field]]),
    ]),
  );
}

/** Create the app-shell-owned Bubble composition used by DSL 4.0 say and think actions. */
export function createDsl4BubblePlatform(options: {
  runtime: unknown;
  storyDocument: unknown;
  assetManager: unknown;
  textCapability: unknown;
  narrationEnabled?: boolean;
  scheduler?: unknown;
  createComposition?: Dsl4ForwardedFactory;
}) {
  if (!isRecord(options)) throw new TypeError('Bubble platform options must be an object');
  if (!isRecord(options.storyDocument) || options.storyDocument.version !== '4.0') {
    throw new TypeError('Bubble platform requires a validated DSL 4.0 StoryDocument');
  }
  const storyDocument = options.storyDocument;
  // The injected factory is forwarded through the runtime host, so it arrives as the permissive
  // `Dsl4ForwardedFactory`. Narrow it to the call this module makes; the result is validated below.
  const createComposition = (options.createComposition ?? createTurboWarpBubbleComposition) as (
    runtime: unknown,
    compositionOptions: Readonly<Record<string, unknown>>,
  ) => unknown;
  if (typeof createComposition !== 'function') {
    throw new TypeError('Bubble platform createComposition must be a function');
  }
  // The App uses the Asset Cache composition directly, not the registered extension wrapper.
  const cache = options.assetManager;
  const svgOverlayImageCapability =
    isRecord(cache) &&
    typeof cache.resolveDOMImageResource === 'function' &&
    typeof cache.isRegistered === 'function' &&
    typeof cache.getMimeType === 'function'
      ? createAssetManagerSvgOverlayImageCapability(
          cache as unknown as AssetManagerDOMImageCapability,
        )
      : undefined;
  const composition = createComposition(options.runtime, {
    imageResolver: options.assetManager,
    ...(svgOverlayImageCapability === undefined ? {} : {svgOverlayImageCapability}),
    audio: options.assetManager,
    textCapability: options.textCapability,
    // Bubble prefers its SVG overlay and refuses to start on a host without one. Speech is the
    // only renderer DSL 4.0 has, so a host that cannot overlay draws through scratch-render
    // instead of failing the story at startup.
    svgOverlayUnsupportedBehavior: 'fallback',
    ...(options.scheduler === undefined ? {} : {scheduler: options.scheduler}),
  }) as Record<'defineStyle' | 'show' | 'releaseAll', Dsl4CompositionMethod>;
  return guardDsl4CompositionCreation(
    composition,
    () => {
      for (const method of ['defineStyle', 'show', 'releaseAll'] as const) {
        if (typeof composition[method] !== 'function') {
          throw new TypeError(`Bubble composition must provide ${method}`);
        }
      }
      composition.defineStyle({
        name: '__dsl4_default__',
        textStyle: 'default',
        visualStyle: 'NORMAL',
      });
      composition.defineStyle({
        name: '__dsl4_default_think__',
        textStyle: 'default',
        visualStyle: 'THINKING',
      });
      if (options.narrationEnabled) {
        composition.defineStyle({
          name: '__dsl4_default_narration__',
          textStyle: 'default',
          ...dsl4NarrationBubbleDefaults,
        });
      }
      const styles = (storyDocument.bubbleStyles ?? {}) as Record<string, Record<string, unknown>>;
      for (const name of Object.keys(styles)) {
        defineStyle(composition, name, composeBubbleStyles([name], styles));
      }
      const definedCompositions = new Set();
      for (const scene of (storyDocument.scenes ?? []) as ReadonlyArray<Record<string, unknown>>) {
        for (const action of (scene.actions ?? []) as ReadonlyArray<Record<string, unknown>>) {
          const narration = action.command === 'narration';
          if (!narration && action.command !== 'say' && action.command !== 'think') continue;
          const args = (action.args ?? {}) as Record<string, unknown>;
          if (!Array.isArray(args.styles) || args.styles.length === 0) continue;
          const styleIds = args.styles as string[];
          const localized = typeof args.lineId === 'string';
          const name = bubbleStyleNameForStyleIds(
            styleIds,
            localized,
            narration ? 'narration' : 'speech',
          );
          if (definedCompositions.has(name)) continue;
          definedCompositions.add(name);
          const style = composeBubbleStyles(styleIds, styles);
          if (localized && isRecord(style.audio)) delete style.audio.voice;
          defineStyle(
            composition,
            name,
            narration ? {...dsl4NarrationBubbleDefaults, ...style} : style,
          );
        }
      }
      return Object.freeze({composition, releaseAll: () => composition.releaseAll()});
    },
    'Bubble composition initialization cleanup failed',
  );
}
