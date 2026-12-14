import {createDsl4BrowserStagePresentationEffectSurfaces} from '../dsl4/platform/presentation-effect-surfaces.js';
import {createDsl4AppScreenBackdropSurface} from '../dsl4/platform/app-screen-backdrop-surface.js';
import {dsl4RuntimeEventReleasesAppScreen} from '../dsl4/app-screen-backdrops.js';
import {resolveAppShellLocale} from '@kubohiroya/turbowarp-app-shell';
import {createDsl4BrowserPreviewRuntimeBridge} from '../dsl4/browser-preview-runtime-bridge.js';
import {
  createDsl4BrowserTurboWarpStage,
  dsl4BrowserTurboWarpStageDefaults,
  dsl4BrowserTurboWarpStageMaximumProjectBytes,
} from '../dsl4/browser-turbowarp-stage.js';
import {createDsl4TurboWarpPreviewSessionFactory} from '../dsl4/platform/turbowarp-preview-session.js';
import {readDsl4BrowserPreferredLanguages} from '../dsl4/platform/browser-language-preferences.js';
import {
  createDsl4RuntimeApplicationMenu,
  dsl4RuntimeApplicationMenuDefaultIcons,
} from '../dsl4/platform/runtime-application-menu.js';
import {createDsl4RuntimeErrorIndicator} from '../dsl4/platform/runtime-error-indicator.js';
import {createDsl4NavigationSnackbar} from '../dsl4/platform/navigation-snackbar.js';
import {createDsl4AudioMixer} from '../dsl4/platform/audio-mixer.js';
import {createDsl4PlaybackSettings} from '../dsl4/platform/playback-settings.js';
import {createDsl4PlaybackPreferences} from '../dsl4/platform/playback-preferences.js';
import {dsl4NoPlaybackFeatures} from '../dsl4/playback-features.js';
import {dsl4RuntimeProvenance} from '../dsl4/runtime-provenance.js';
import {createDsl4RuntimeTitleControls} from '../dsl4/platform/runtime-title-controls.js';
import type {Dsl4PreviewDocument, Dsl4PreviewElement} from '../dsl4/preview-dom.js';
import type {Dsl4SourceFrontend} from '../dsl4/source-frontend.js';
import {deepFreeze} from '../dsl4/story-document.js';
import {createDsl4RetryableCleanup} from '../dsl4/retryable-cleanup.js';
import {createDsl4FailedCreationOwners} from '../dsl4/failed-creation-owners.js';
import {createDsl4AssetObserverWaits} from '../dsl4/asset-cleanup-owners.js';
import {loadDsl4BrowserRuntimeComponent} from './dsl4-browser-runtime-component.js';

import {createDsl4StoryCardPresenter, readDsl4StoryEnding} from '../dsl4/platform/story-ending.js';

const standardRuntimeExtensionId = 'kubohiroyakamishibai4';
const runtimeFailureTitles = Object.freeze({
  en: 'Kamishibai runtime error',
  ja: '紙芝居の実行エラー',
});

type PreviewCallback = (...args: unknown[]) => unknown;

interface RuntimeGlobalObject extends Record<string, unknown> {
  Scratch?: unknown;
  navigator?: Readonly<{language?: string; languages?: readonly string[]}>;
  localStorage?: Storage;
  addEventListener?: Window['addEventListener'];
  removeEventListener?: Window['removeEventListener'];
  open?: (url: string, target?: string, features?: string) => unknown;
}

interface RuntimeOptionsPort extends Record<string, unknown> {
  tmPoseRuntime?: unknown;
  setLoading?: unknown;
}

interface LocalPreviewBrowserRuntimeOptions extends Record<string, unknown> {
  projectBytes: Uint8Array;
  maxProjectBytes?: unknown;
  maxArchiveEntries?: unknown;
  maxProjectJsonBytes?: unknown;
  maxSourceBytes?: unknown;
  maxAssetFiles?: unknown;
  maxTotalAssetBytes?: unknown;
  maxGenerationMessageBytes?: number;
  sourceFrontend: Dsl4SourceFrontend;
  runtimeOptions: RuntimeOptionsPort;
  globalObject?: RuntimeGlobalObject;
  sessionId: string;
  featureFlags?: unknown;
  document: Dsl4PreviewDocument;
  mount: Dsl4PreviewElement;
  platform?: unknown;
  stageWidth?: number;
  stageHeight?: number;
  historyNavigationAvailable?: unknown;
  subtleCrypto?: unknown;
  prepareVm?: (vm: unknown) => unknown | Promise<unknown>;
  onBridgeEvent?: PreviewCallback;
  onRuntimeEvent?: PreviewCallback;
  onError?: (error: unknown) => unknown;
  onApplicationOpen?: () => unknown;
}

interface RuntimeComponentFailure {
  readonly ok: false;
  readonly diagnostics?: readonly unknown[];
}

interface RuntimeComponentSuccess extends Readonly<Record<string, unknown>> {
  readonly ok: true;
  readonly standardRuntimeMarkerRequired?: boolean;
  readonly sourceDocumentMarkerExtensionIds?: readonly string[];
}

type RuntimeComponentResult = RuntimeComponentFailure | RuntimeComponentSuccess;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredFunction(value: unknown, name: string) {
  if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  return value as PreviewCallback;
}

function optionalFunction(value: unknown, name: string) {
  if (value !== undefined && typeof value !== 'function') {
    throw new TypeError(`${name} must be a function`);
  }
  return value as PreviewCallback | undefined;
}

function installRuntimeMarker(vm: unknown, extensionId: string) {
  if (!isRecord(vm)) {
    throw new TypeError('TurboWarp VM must be an object');
  }
  const extensionManager = vm.extensionManager;
  if (!isRecord(extensionManager) || typeof extensionManager.addBuiltinExtension !== 'function') {
    throw new TypeError('TurboWarp VM must provide extensionManager.addBuiltinExtension');
  }
  class StandardRuntimeMarker {
    getInfo() {
      return {
        id: extensionId,
        name: 'Kamishibai DSL 4.0 local preview marker',
        blocks: [],
      };
    }
  }
  extensionManager.addBuiltinExtension(extensionId, StandardRuntimeMarker);
}

function boundedInteger(value: unknown, name: string, maximum: number) {
  if (!Number.isSafeInteger(value) || Number(value) < 1 || Number(value) > maximum) {
    throw new TypeError(`${name} must be a safe integer between 1 and ${maximum}`);
  }
  return Number(value);
}

function validateTMRuntime(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.Webcam !== 'function' ||
    typeof value.loadFromFiles !== 'function'
  ) {
    throw new TypeError('runtimeOptions.tmPoseRuntime must provide Webcam and loadFromFiles');
  }
}

export class Dsl4LocalPreviewBrowserRuntimeError extends Error {
  code: string;

  constructor(code: string, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : {cause});
    this.name = 'Dsl4LocalPreviewBrowserRuntimeError';
    this.code = code;
  }
}

/** @returns {Dsl4LocalPreviewBrowserRuntimeError} */
function disposedError() {
  return new Dsl4LocalPreviewBrowserRuntimeError(
    'K4-PREVIEW-RUNTIME-DISPOSED',
    'The local preview browser runtime is disposed',
  );
}

function componentError(result: RuntimeComponentFailure) {
  const first = Array.isArray(result.diagnostics) ? result.diagnostics[0] : null;
  const error = new Dsl4LocalPreviewBrowserRuntimeError(
    'K4-PREVIEW-RUNTIME-COMPONENT-001',
    'The local preview base runtime component is invalid',
  );
  Object.defineProperty(error, 'diagnostics', {
    value: deepFreeze(Array.isArray(result.diagnostics) ? [...result.diagnostics] : []),
  });
  if (isRecord(first) && typeof first.code === 'string') {
    Object.defineProperty(error, 'diagnosticCode', {value: first.code});
  }
  return error;
}

/**
 * Scope the legacy global expected by pinned block-free TurboWarp compositions to this page.
 * The exact prior value is restored when the browser runtime owner is disposed.
 */
function installScratchCompatibility(globalObject: RuntimeGlobalObject, runtime: unknown) {
  const hadScratch = Object.hasOwn(globalObject, 'Scratch');
  const previousScratch = globalObject.Scratch;
  const inheritedScratch = isRecord(previousScratch) ? previousScratch : {};
  const inheritedVm = isRecord(inheritedScratch.vm) ? inheritedScratch.vm : {};
  const inheritedCast = isRecord(inheritedScratch.Cast) ? inheritedScratch.Cast : {};
  globalObject.Scratch = Object.freeze({
    ...inheritedScratch,
    vm: Object.freeze({...inheritedVm, runtime}),
    Cast: Object.freeze({
      ...inheritedCast,
      toString:
        typeof inheritedCast.toString === 'function'
          ? inheritedCast.toString.bind(inheritedCast)
          : (value: unknown) => String(value ?? ''),
    }),
    translate:
      typeof inheritedScratch.translate === 'function'
        ? inheritedScratch.translate.bind(inheritedScratch)
        : (value: unknown) => String(value ?? ''),
  });
  let restored = false;
  return () => {
    if (restored) return;
    if (hadScratch) globalObject.Scratch = previousScratch;
    else delete globalObject.Scratch;
    restored = true;
  };
}

/**
 * Own the validated base component, one visible TurboWarp stage, and the generation bridge.
 * External source text and paths never cross this browser boundary.
 */
export function createDsl4LocalPreviewBrowserRuntime(optionsInput: object) {
  if (!isRecord(optionsInput)) {
    throw new TypeError('local preview browser runtime options are required');
  }
  const options = optionsInput as LocalPreviewBrowserRuntimeOptions;
  if (!(options.projectBytes instanceof Uint8Array) || options.projectBytes.byteLength < 1) {
    throw new TypeError('projectBytes must be a non-empty Uint8Array');
  }
  const maxProjectBytes = boundedInteger(
    options.maxProjectBytes ?? dsl4BrowserTurboWarpStageDefaults.maxProjectBytes,
    'maxProjectBytes',
    dsl4BrowserTurboWarpStageMaximumProjectBytes,
  );
  if (options.projectBytes.byteLength > maxProjectBytes) {
    throw new TypeError(`projectBytes must contain 1-${maxProjectBytes} bytes`);
  }
  if (!isRecord(options.sourceFrontend) || typeof options.sourceFrontend.parse !== 'function') {
    throw new TypeError('sourceFrontend must provide parse');
  }
  if (!isRecord(options.runtimeOptions)) {
    throw new TypeError('runtimeOptions must be an object');
  }
  const globalObject = isRecord(options.globalObject)
    ? options.globalObject
    : (globalThis as unknown as RuntimeGlobalObject);
  if (typeof options.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(options.sessionId)) {
    throw new TypeError('sessionId must contain 1-128 URL-safe characters');
  }
  optionalFunction(options.onBridgeEvent, 'onBridgeEvent');
  optionalFunction(options.onRuntimeEvent, 'onRuntimeEvent');
  optionalFunction(options.onError, 'onError');
  optionalFunction(options.onApplicationOpen, 'onApplicationOpen');
  const featureFlags = options.featureFlags ?? {dsl4Runtime: true};
  const playbackPreferences = createDsl4PlaybackPreferences({globalObject});
  const audioMixer = createDsl4AudioMixer(playbackPreferences);
  let retainedProjectBytes = new Uint8Array(options.projectBytes);

  let status = 'idle';
  let disposed = false;
  let disposeRequested = false;
  let stage: ReturnType<typeof createDsl4BrowserTurboWarpStage> | null = null;
  let bridge: ReturnType<typeof createDsl4BrowserPreviewRuntimeBridge> | null = null;
  let applicationMenu: ReturnType<typeof createDsl4RuntimeApplicationMenu> | null = null;
  let playbackSettings: ReturnType<typeof createDsl4PlaybackSettings> | null = null;
  let titleControls: ReturnType<typeof createDsl4RuntimeTitleControls> | null = null;
  let errorIndicator: ReturnType<typeof createDsl4RuntimeErrorIndicator> | null = null;
  let navigationSnackbar: ReturnType<typeof createDsl4NavigationSnackbar> | null = null;
  let storyCard: ReturnType<typeof createDsl4StoryCardPresenter> | null = null;
  let applicationLocale = resolveAppShellLocale(globalObject.navigator);
  let removeLocaleListener: (() => void) | undefined;
  let restoreScratchCompatibility: (() => void) | null = null;
  let startPromise: Promise<Readonly<Record<string, unknown>>> | null = null;
  let cleanupPromise: Promise<void> | null = null;
  let stageJoin: Promise<void> | null = null;
  let disposePromise: Promise<Readonly<Record<string, unknown>>> | null = null;

  function snapshot() {
    return deepFreeze({
      version: 1,
      status,
      ready: status === 'ready',
      disposed,
      stage: stage?.getState() ?? null,
      bridge: bridge?.getState() ?? null,
    });
  }

  function reportError(error: unknown) {
    try {
      options.onError?.(error);
    } catch {
      // Error observers cannot change runtime ownership.
    }
  }

  const failedCreations = createDsl4FailedCreationOwners('Preview runtime factory cleanup failed');
  const observers = createDsl4AssetObserverWaits((error) => {
    void failedCreations.joinLateFailure(error)?.catch(reportError);
    reportError(error);
  });
  const resourceCleanup = createDsl4RetryableCleanup({
    message: 'Local preview browser runtime cleanup failed',
    steps: [
      () => removeLocaleListener?.(),
      () => storyCard?.clear(),
      () => {
        playbackSettings?.dispose();
        playbackSettings = null;
      },
      async () => {
        await applicationMenu?.dispose();
        applicationMenu = null;
      },
      async () => {
        await titleControls?.dispose();
        titleControls = null;
      },
      async () => {
        await errorIndicator?.dispose();
        errorIndicator = null;
      },
      () => {
        navigationSnackbar?.dispose();
        navigationSnackbar = null;
      },
      {
        isPending: () => bridge?.hasPendingCleanup() ?? false,
        async run() {
          await bridge?.dispose();
          if (bridge?.hasPendingCleanup()) throw new Error('Preview bridge cleanup is pending');
          bridge = null;
        },
      },
      {
        isPending: () => stage?.hasPendingCleanup() ?? false,
        async run() {
          const pending = stageJoin;
          stageJoin = null;
          if (pending) await pending;
          else await stage?.dispose();
          if (stage?.hasPendingCleanup()) throw new Error('Preview stage cleanup is pending');
          stage = null;
        },
      },
      () => audioMixer.dispose(),
      () => {
        restoreScratchCompatibility?.();
        restoreScratchCompatibility = null;
      },
      () => {
        retainedProjectBytes.fill(0);
        retainedProjectBytes = new Uint8Array(0);
      },
    ],
  });
  let cleanupRunning: Promise<void> | null = null;
  let startSettled = false;
  function cleanup() {
    if (cleanupRunning) return cleanupRunning;
    const operation = Promise.resolve().then(async () => {
      const results = await Promise.allSettled([resourceCleanup.run()]);
      results.push(...(await Promise.allSettled([failedCreations.drain()])));
      const errors = results.flatMap((result) =>
        result.status === 'rejected' ? [result.reason] : [],
      );
      if (errors.length) throw new AggregateError(errors, 'Preview runtime cleanup failed');
    });
    cleanupPromise = cleanupRunning = operation;
    const settled = () => {
      if (cleanupRunning === operation) cleanupRunning = null;
    };
    void operation.then(settled, settled);
    return operation;
  }

  function start() {
    if (disposed || disposeRequested) throw disposedError();
    if (startPromise) return startPromise;
    status = 'starting';
    startPromise = (async () => {
      try {
        const component = (await loadDsl4BrowserRuntimeComponent({
          projectBytes: retainedProjectBytes,
          sourceFrontend: options.sourceFrontend,
          maxProjectBytes,
          maxArchiveEntries: options.maxArchiveEntries,
          maxProjectJsonBytes: options.maxProjectJsonBytes,
          maxSourceBytes: options.maxSourceBytes,
          maxAssetFiles: options.maxAssetFiles,
          maxTotalAssetBytes: options.maxTotalAssetBytes,
          historyNavigationAvailable: options.historyNavigationAvailable,
          localizedStoryEnabled: isRecord(featureFlags) && featureFlags.dsl4LocalizedStory === true,
          subtleCrypto: options.subtleCrypto,
        })) as unknown as RuntimeComponentResult;
        if (!component.ok) throw componentError(component);
        if (disposeRequested) throw disposedError();
        const runtimeOptions = {...options.runtimeOptions};
        validateTMRuntime(runtimeOptions.tmPoseRuntime);
        requiredFunction(runtimeOptions.setLoading, 'runtimeOptions.setLoading');

        const activeStage = createDsl4BrowserTurboWarpStage({
          document: options.document,
          mount: options.mount,
          projectBytes: retainedProjectBytes,
          platform: options.platform,
          createAppScreenBackdrop: createDsl4AppScreenBackdropSurface,
          ...((component.storyDocument as Readonly<Record<string, unknown>>).viewport === undefined
            ? {}
            : {viewport: (component.storyDocument as Readonly<Record<string, unknown>>).viewport}),
          maxProjectBytes,
          ...(options.stageWidth === undefined ? {} : {stageWidth: options.stageWidth}),
          ...(options.stageHeight === undefined ? {} : {stageHeight: options.stageHeight}),
          async prepareVm(vm) {
            const markers = new Set(component.sourceDocumentMarkerExtensionIds ?? []);
            if (component.standardRuntimeMarkerRequired === true)
              markers.add(standardRuntimeExtensionId);
            for (const marker of markers) installRuntimeMarker(vm, marker);
            await options.prepareVm?.(vm);
          },
        });
        stage = activeStage;
        try {
          await activeStage.start();
        } catch (error) {
          stageJoin = activeStage.cleanupCompletion;
          throw error;
        }
        if (disposeRequested) throw disposedError();

        const canvas = activeStage.getCanvas();
        const presentationMount =
          (component.storyDocument as Readonly<Record<string, unknown>>).viewport === undefined
            ? options.mount
            : ((canvas as unknown as HTMLCanvasElement)
                .parentElement as unknown as Dsl4PreviewElement);
        let applicationScreen: 'menu' | 'title' | null = null;
        let finishHandled = false;
        // The title and menu artwork are an overlay, not the Stage backdrop. A start or a replay
        // keeps it up until the opening scene has set itself up, so the project's saved backdrop
        // never shows in between.
        let holdingScreenBackdrop = false;
        // The restart reuses this session, so the run it replaces may still report its stop: only
        // the new run, once it has started, lets the held artwork go.
        let heldRunStarted = false;
        const releaseScreenBackdrop = () => {
          if (!holdingScreenBackdrop) return;
          holdingScreenBackdrop = false;
          heldRunStarted = false;
          if (disposeRequested || disposed) return;
          try {
            activeStage.hideApplicationOverlay();
          } catch {
            // A stage that is resetting or gone has no overlay left to take away.
          }
        };
        const showApplicationMenu = () => {
          if (disposeRequested || disposed) return;
          holdingScreenBackdrop = false;
          applicationScreen = 'menu';
          titleControls?.hide();
          activeStage.showApplicationMenu(applicationLocale);
          applicationMenu?.show(applicationLocale);
        };
        const showApplicationTitle = (mode: 'launch' | 'about') => {
          if (disposeRequested || disposed) return;
          holdingScreenBackdrop = false;
          applicationScreen = 'title';
          applicationMenu?.hide();
          activeStage.showApplicationTitle(applicationLocale);
          titleControls?.setStoryTitleScreen(bridge?.getTitleScreen());
          titleControls?.show(applicationLocale, mode);
        };
        const hideApplicationUi = ({keepBackdrop = false} = {}) => {
          storyCard?.clear();
          applicationScreen = null;
          playbackSettings?.hide();
          errorIndicator?.hide();
          applicationMenu?.hide();
          titleControls?.hide();
          if (keepBackdrop) return;
          holdingScreenBackdrop = false;
          activeStage.hideApplicationOverlay();
        };
        // A failed run never resolves as rejected, so without this the stage would just stop.
        const showRuntimeFailure = (diagnosticInput: unknown) => {
          if (disposeRequested || disposed) return;
          const diagnostic = isRecord(diagnosticInput)
            ? diagnosticInput
            : {message: String(diagnosticInput ?? 'DSL 4.0 story execution failed.')};
          try {
            applicationScreen = null;
            playbackSettings?.hide();
            applicationMenu?.hide();
            titleControls?.hide();
            errorIndicator ??= createDsl4RuntimeErrorIndicator({
              document: options.document,
              mount: options.mount,
              locales: {en: {title: runtimeFailureTitles.en}, ja: {title: runtimeFailureTitles.ja}},
              initialLocale: applicationLocale,
              runtimeVersion: dsl4RuntimeProvenance[0]!.version,
              onReturnToMenu() {
                errorIndicator?.hide();
                showApplicationMenu();
              },
            });
            errorIndicator.show(
              {
                ...diagnostic,
                title: runtimeFailureTitles[applicationLocale],
                phase: 'preview',
              },
              {returnToMenu: true},
            );
          } catch (indicatorError) {
            failedCreations.retain(indicatorError);
            reportError(indicatorError);
          }
        };
        applicationMenu = createDsl4RuntimeApplicationMenu({
          document: options.document,
          mount: presentationMount,
          locales: {
            en: {open: 'Open', reload: 'Reload', about: 'About'},
            ja: {
              open: '台本を開く',
              reload: 'もう一度',
              about: 'アプリ情報',
            },
          },
          icons: dsl4RuntimeApplicationMenuDefaultIcons,
          initialLocale: applicationLocale,
          onOpen() {
            const hostOpenButton = options.document.querySelector?.(
              '#dsl4-web-preview-open-project',
            );
            if (typeof hostOpenButton?.click === 'function') return hostOpenButton.click();
            if (options.onApplicationOpen) return options.onApplicationOpen();
            throw new Error('This preview host does not provide a project-open action.');
          },
          async onReload() {
            hideApplicationUi({keepBackdrop: true});
            holdingScreenBackdrop = true;
            heldRunStarted = false;
            try {
              await bridge?.restart('storyStart');
            } catch (error) {
              showApplicationMenu();
              throw error;
            }
          },
          onAbout: () => showApplicationTitle('about'),
          onSettings() {
            playbackSettings ??= createDsl4PlaybackSettings({
              document: options.document,
              mount: presentationMount,
              preferences: playbackPreferences,
              onClose() {
                showApplicationMenu();
                applicationMenu?.element
                  .querySelector?.<HTMLButtonElement>('[data-dsl4-menu-action="settings"]')
                  ?.focus?.();
              },
              onError: reportError,
            });
            applicationMenu?.hide();
            playbackSettings.show({
              features: bridge?.getPlaybackFeatures() ?? dsl4NoPlaybackFeatures,
              locale: applicationLocale,
              context: 'menu',
            });
          },
          onError: reportError,
        });
        titleControls = createDsl4RuntimeTitleControls({
          document: options.document,
          mount: presentationMount,
          initialLocale: applicationLocale,
          locales: {
            en: {website: 'Open Official Website', close: 'Close', start: 'Start Kamishibai'},
            ja: {website: '公式Webサイトを開く', close: '閉じる', start: '紙芝居を始める'},
          },
          onWebsite() {
            globalObject.open?.(
              'https://kubohiroya.github.io/turbowarp-kamishibai-app/',
              '_blank',
              'noopener,noreferrer',
            );
          },
          async onStart() {
            hideApplicationUi({keepBackdrop: true});
            holdingScreenBackdrop = true;
            heldRunStarted = false;
            try {
              await bridge?.restart('storyStart');
            } catch (error) {
              showApplicationMenu();
              throw error;
            }
          },
          onClose: showApplicationMenu,
          onError: reportError,
        });
        const refreshLocale = () => {
          applicationLocale = resolveAppShellLocale(globalObject.navigator);
          applicationMenu?.setLocale(applicationLocale);
          playbackSettings?.setLocale(applicationLocale);
          if (applicationScreen === 'menu') activeStage.showApplicationMenu(applicationLocale);
          if (applicationScreen === 'title') {
            activeStage.showApplicationTitle(applicationLocale);
            titleControls?.show(applicationLocale);
          }
        };
        globalObject.addEventListener?.('languagechange', refreshLocale);
        removeLocaleListener = () =>
          globalObject.removeEventListener?.('languagechange', refreshLocale);
        restoreScratchCompatibility = installScratchCompatibility(
          globalObject,
          activeStage.getRuntime(),
        );
        const presentationElements = activeStage.getPresentationElements();
        const createSession = createDsl4TurboWarpPreviewSessionFactory({
          audioMixer,
          skipOverride: () => playbackPreferences.getSkipOverride(),
          ...runtimeOptions,
          featureFlags,
          preferredStoryLanguages: readDsl4BrowserPreferredLanguages(globalObject.navigator),
          runtimeComponent: component,
          runtime: activeStage.getRuntime(),
          ...(isRecord(featureFlags) && featureFlags.dsl4PresentationEffects === true
            ? {
                presentationEffectSurfaces: createDsl4BrowserStagePresentationEffectSurfaces({
                  canvas: presentationElements.canvas as unknown as HTMLCanvasElement,
                  stageLayers: presentationElements.stageLayers as unknown as HTMLElement,
                }),
              }
            : {}),
          resetManagedPresentation: () => activeStage.resetManagedPresentation(),
          inputTarget: canvas,
          stagePointerTarget: canvas,
          historyNavigationAvailable: options.historyNavigationAvailable,
          onEvent(
            event: Readonly<Record<string, unknown>>,
            storyDocument: Readonly<Record<string, unknown>>,
          ) {
            if (disposeRequested || disposed) return;
            if (event?.type === 'runtime.start' || event?.type === 'runtime.resume') {
              heldRunStarted = holdingScreenBackdrop;
            }
            if (heldRunStarted && dsl4RuntimeEventReleasesAppScreen(event)) {
              releaseScreenBackdrop();
            }
            if (event?.type === 'navigation.input' && isRecord(event.details)) {
              try {
                navigationSnackbar ??= createDsl4NavigationSnackbar(
                  options.document,
                  presentationMount,
                );
                navigationSnackbar.show(event.details, applicationLocale);
              } catch {
                // The snackbar cannot interrupt playback.
              }
            } else if (event?.type === 'runtime.finish' && !finishHandled) {
              finishHandled = true;
              navigationSnackbar?.hide();
              const ending =
                isRecord(event.details) && event.details.natural === true
                  ? readDsl4StoryEnding(storyDocument)
                  : null;
              if (ending) {
                storyCard ??= createDsl4StoryCardPresenter(options.document, presentationMount);
                void storyCard
                  .showEnding(ending, applicationLocale)
                  .then((completed) => {
                    if (!completed) return;
                    if (ending.returnToTitle) showApplicationTitle('launch');
                    else showApplicationMenu();
                  })
                  .catch(reportError);
              } else showApplicationMenu();
            } else if (event?.type === 'runtime.fail') {
              storyCard?.clear();
              navigationSnackbar?.hide();
              showRuntimeFailure(event.diagnostic);
            } else if (
              event?.type === 'runtime.start' ||
              event?.type === 'runtime.resume' ||
              event?.type === 'runtime.stop'
            ) {
              storyCard?.clear();
              navigationSnackbar?.hide();
              if (event.type !== 'runtime.stop') {
                finishHandled = false;
                errorIndicator?.hide();
              }
            }
            options.onRuntimeEvent?.(event);
          },
        });
        const activeBridge = createDsl4BrowserPreviewRuntimeBridge({
          createSession,
          sessionId: options.sessionId,
          ...(options.maxGenerationMessageBytes === undefined
            ? {}
            : {maxGenerationMessageBytes: options.maxGenerationMessageBytes}),
          onEvent: (event: unknown) => {
            if (disposeRequested || disposed) return;
            return observers.wait(() => options.onBridgeEvent?.(event));
          },
          onError: reportError,
        });
        bridge = activeBridge;
        await activeBridge.start();
        if (disposeRequested) throw disposedError();

        retainedProjectBytes.fill(0);
        retainedProjectBytes = new Uint8Array(0);
        status = 'ready';
        return snapshot();
      } catch (error) {
        failedCreations.retain(error);
        if (!disposeRequested) status = 'failed';
        try {
          await cleanup();
        } catch (cleanupError) {
          throw new AggregateError(
            [error, cleanupError],
            'Local preview browser runtime startup and cleanup failed',
          );
        }
        throw error;
      }
    })();
    const settled = () => {
      startSettled = true;
    };
    void startPromise.then(settled, settled);
    return startPromise;
  }

  function activeBridge() {
    if (disposed || disposeRequested) throw disposedError();
    if (status !== 'ready' || !bridge) {
      throw new Dsl4LocalPreviewBrowserRuntimeError(
        'K4-PREVIEW-RUNTIME-NOT-READY',
        'The local preview browser runtime is not ready',
      );
    }
    return bridge;
  }

  function dispose() {
    if (disposePromise) return disposePromise;
    disposeRequested = true;
    status = 'disposing';
    failedCreations.beginDispose();
    const pendingCleanup = cleanupRunning;
    const priorCleanup = cleanupPromise;
    const waitingForStart = startPromise !== null && !startSettled;
    const operation = Promise.resolve().then(async () => {
      if (startPromise) await startPromise.catch(() => {});
      // Join cleanup begun during startup; a later explicit call may retry its failure.
      if (pendingCleanup) await pendingCleanup;
      else if (waitingForStart && cleanupPromise && cleanupPromise !== priorCleanup)
        await cleanupPromise;
      else await cleanup();
      status = 'disposed';
      return snapshot();
    });
    disposePromise = operation;
    observers.close();
    disposed = true;
    const settled = () => {
      failedCreations.endDispose();
      status = 'disposed';
      disposePromise = null;
    };
    void operation.then(settled, settled);
    return operation;
  }

  return Object.freeze({
    start,
    accept(record: unknown) {
      return activeBridge().accept(record);
    },
    commit(choice: unknown) {
      return activeBridge().commit(choice);
    },
    restart(choice: unknown) {
      return activeBridge().restart(choice);
    },
    defer() {
      return activeBridge().defer();
    },
    async whenIdle() {
      await activeBridge().whenIdle();
      return snapshot();
    },
    dispose,
    getState: snapshot,
    hasPendingCleanup: () =>
      resourceCleanup.hasPendingCleanup() || failedCreations.hasPendingCleanup(),
    get cleanupCompletion() {
      return cleanupPromise;
    },
  });
}
