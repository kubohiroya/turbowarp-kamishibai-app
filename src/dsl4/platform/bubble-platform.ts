import {dsl4CaptionStyleName, getDsl4CaptionConfiguration} from '../caption-mode.js';
import {createDsl4CaptionComposition} from './caption-surface.js';
import type {BubbleComposition, BubbleStyleInput} from '@kubohiroya/turbowarp-bubble/composition';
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

const defaultContinueIndicator = Object.freeze({
  frames: Object.freeze(['__dsl4_continue_on__', '__dsl4_continue_dim__']),
  frameIntervalSeconds: 0.5,
});

/** Register the default cue in the story-owned asset session before Bubble validates its styles. */
export async function prepareDsl4DefaultBubbleIndicator(
  assetManager: Record<'registerEmbeddedAsset', Dsl4CompositionMethod>,
) {
  await Promise.all(
    defaultContinueIndicator.frames.map((name, index) =>
      assetManager.registerEmbeddedAsset({
        name,
        nameMode: 'literal',
        mimeType: 'image/svg+xml',
        sourceName: `${name}.svg`,
        bytes: new TextEncoder().encode(
          `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="18" viewBox="0 0 20 18"><path d="M2 4h16l-8 10z" fill="#575E75" opacity="${index === 0 ? 1 : 0.25}"/></svg>`,
        ),
      }),
    ),
  );
}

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
  'fillColor',
  'borderColor',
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
  const definition = Object.fromEntries([
    ['name', name],
    ['textStyle', style.textStyle ?? 'default'],
    ...bubbleStyleFields
      .filter((field) => field !== 'textStyle' && Object.hasOwn(style, field))
      .map((field) => [field, style[field]]),
  ]) as unknown as BubbleStyleInput;
  composition.defineStyle(definition);
  return definition;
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
      const config = getDsl4CaptionConfiguration(storyDocument);
      const alternate = config?.modes.some((mode) => mode !== 'bubble')
        ? createDsl4CaptionComposition({
            runtime: options.runtime,
            audio: options.assetManager as Parameters<
              typeof createDsl4CaptionComposition
            >[0]['audio'],
            textStyles: (storyDocument.textStyles ?? {}) as Record<string, unknown>,
            scheduler: options.scheduler as Parameters<
              typeof createDsl4CaptionComposition
            >[0]['scheduler'],
          })
        : undefined;
      const alternateStyles = new Set<string>();
      const define = (name: string, style: Record<string, unknown>) => {
        const definition = defineStyle(composition, name, style);
        if (!alternate || !config) return;
        for (const mode of config.modes) {
          if (mode === 'bubble' || (mode !== 'hidden' && !alternate.usesDom)) continue;
          const variant = dsl4CaptionStyleName(mode, name);
          alternateStyles.add(variant);
          const {textLocale, reveal, audio} = definition;
          alternate.composition.defineStyle({
            name: variant,
            placement: 'FOOTER_LIKE',
            visualStyle: 'NARRATION',
            textStyle:
              (mode === 'hidden' ? definition.textStyle : config.textStyles?.[mode]) ??
              definition.textStyle,
            ...(textLocale === undefined ? {} : {textLocale}),
            ...(reveal === undefined ? {} : {reveal}),
            ...(audio === undefined ? {} : {audio}),
          });
        }
      };
      define('__dsl4_default__', {
        textStyle: 'default',
        visualStyle: 'NORMAL',
        continueIndicator: defaultContinueIndicator,
      });
      define('__dsl4_default_think__', {
        textStyle: 'default',
        visualStyle: 'THINKING',
        continueIndicator: defaultContinueIndicator,
      });
      if (options.narrationEnabled) {
        define('__dsl4_default_narration__', {
          textStyle: 'default',
          ...dsl4NarrationBubbleDefaults,
        });
      }
      const styles = (storyDocument.bubbleStyles ?? {}) as Record<string, Record<string, unknown>>;
      for (const name of Object.keys(styles)) {
        define(name, composeBubbleStyles([name], styles));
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
          define(name, narration ? {...dsl4NarrationBubbleDefaults, ...style} : style);
        }
      }
      if (!alternate)
        return Object.freeze({composition, releaseAll: () => composition.releaseAll()});
      const releaseAll = async () => {
        const released = await Promise.allSettled([
          composition.releaseAll(),
          alternate.composition.releaseAll(),
        ]);
        const errors = released.flatMap((result) =>
          result.status === 'rejected' ? [result.reason] : [],
        );
        if (errors.length === 1) throw errors[0];
        if (errors.length > 1)
          throw new AggregateError(errors, 'Caption and Bubble cleanup failed');
      };
      const routed = {
        ...composition,
        releaseAll,
        show(input: unknown) {
          if (!isRecord(input) || typeof input.styleName !== 'string')
            return composition.show(input);
          const isAlternate = input.styleName.startsWith('__dsl4-caption-');
          if (isAlternate && alternateStyles.has(input.styleName))
            return alternate.composition.show(
              input as unknown as Parameters<BubbleComposition['show']>[0],
            );
          const styleName = isAlternate
            ? input.styleName.slice(input.styleName.indexOf('/') + 1)
            : input.styleName;
          return composition.show({...input, styleName});
        },
      };
      return Object.freeze({composition: routed, releaseAll});
    },
    'Bubble composition initialization cleanup failed',
  );
}
