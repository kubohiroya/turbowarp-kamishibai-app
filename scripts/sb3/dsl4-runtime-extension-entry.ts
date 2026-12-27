import {packageVersion as extensionVersion} from '../../dist/builder/constants.js';
import {dsl4PoseCycleRuntimeCapability} from '../../dist/dsl4/pose-cycle.js';
import {resolveDsl4DeepLink} from '../../dist/dsl4/deep-link.js';
import {
  dsl4AppScreenRuntimeCapability,
  dsl4RuntimeEventReleasesAppScreen,
  readDsl4AppScreenBackdrop,
  type Dsl4AppScreen,
} from '../../dist/dsl4/app-screen-backdrops.js';
import {createDsl4AppScreenBackdropSurface} from '../../dist/dsl4/platform/app-screen-backdrop-surface.js';
import {readDsl4LoadedProject, readDsl4ProjectStartup} from '../../dist/dsl4/project-startup.js';
import {
  dsl4RuntimePaletteDeclarations,
  dsl4RuntimePaletteGroups,
  dsl4RuntimeTranslations,
  localizeDsl4ExtensionInfo,
  withDsl4PaletteGroups,
} from '../../dist/dsl4/block-palette-i18n.js';
import {dsl4MaxZipEntries, dsl4UnlimitedAssetCount} from '../../dist/dsl4/asset-count-limit.js';
import {assertKamishibaiDocumentSourceReady} from '../../dist/dsl4/embedded-yaml-view-state.js';
import {
  createEmbeddedYamlDocumentMenu,
  createEmbeddedYamlRootVersionMenu,
  registerEmbeddedYamlRootHatShape,
  getProviderRegistry,
  type EmbeddedYamlRootShapeHost,
} from '@kubohiroya/turbowarp-document-data/document-source';
import {encodeSourceDocumentReference} from '@kubohiroya/turbowarp-document-data/composition';
import {
  registerKamishibaiEmbeddedYamlProvider,
  buildKamishibaiDocumentSourceProject,
} from '../../dist/dsl4/embedded-yaml-provider-core.js';
import {resolveKamishibaiDocumentSourceProject} from '../../dist/dsl4/document-source-runtime.js';
import {documentSourceEnabledAtStartup} from '../../dist/dsl4/document-source.js';
import {getRuntimeControlsDock} from '@kubohiroya/turbowarp-app-shell';
import {
  createTMComposition,
  type TMCompositionOptions,
} from '@kubohiroya/turbowarp-teachable-machine/composition';
import {
  createDsl4ComputePreferences,
  createDsl4ComputeSettings,
} from '../../dist/dsl4/platform/compute-settings.js';
import {createDsl4PlaybackPreferences} from '../../dist/dsl4/platform/playback-preferences.js';
import {createDsl4AudioMixer} from '../../dist/dsl4/platform/audio-mixer.js';
import {createDsl4PlaybackSettings} from '../../dist/dsl4/platform/playback-settings.js';
import type {
  Dsl4PlaybackSettingsContext,
  Dsl4RecognitionMirroring,
} from '../../dist/dsl4/platform/playback-settings.js';
import {createDsl4PlaybackShake} from '../../dist/dsl4/platform/playback-shake.js';
import {createDsl4SaveList} from '../../dist/dsl4/platform/save-list.js';
import type {Dsl4SaveListContext, Dsl4SaveListEntry} from '../../dist/dsl4/platform/save-list.js';
import {createDsl4SaveSlotStore, dsl4DefaultSaveSlot} from '../../dist/dsl4/save-slot-store.js';
import {appendDsl4SceneOrderList} from '../../dist/dsl4/scene-order.js';
import type {Dsl4PlaybackFeatures} from '../../dist/dsl4/playback-features.js';
import type {Dsl4CameraControlsController} from '../../dist/dsl4/platform/camera-preview-controls.js';
import {
  connectDsl4TitleCameraControls,
  readDsl4CameraControlsSource,
} from '../../dist/dsl4/platform/camera-controls-connection.js';
import {connectDsl4StageCameraRotation} from '../../dist/dsl4/platform/stage-camera-rotation.js';
import type {Dsl4PreviewStageControls} from '../../dist/builder/dsl4-preview-reload-overlay.js';
import {
  createTurboWarpDebuggerLog,
  createTurboWarpRuntimeHost,
} from '@kubohiroya/turbowarp-runtime-adapter';

import schema from '../../schema/dsl-4.schema.json' with {type: 'json'};
// Only the authoring profile references it, so the playback bundle drops the 150 KB schema.
import editorSchema from '../../schema/dsl-4-editor.schema.json' with {type: 'json'};

import {
  createDsl4ProductionSourceFrontend,
  createLazyDsl4SourceFrontend,
} from '../../dist/builder/dsl4-source-frontend.js';
import {
  dsl4StandardProductionFeatureFlags,
  resolveDsl4FeatureFlags,
} from '../../dist/dsl4/feature-flags.js';
import {createDsl4BrowserRemoteAssetLoader} from '../../dist/dsl4/platform/browser-remote-asset-loader.js';
import {createDsl4ProjectTMRuntime} from '../../dist/dsl4/platform/posenet-bundle.js';
import {
  createDsl4TMRuntimeOwner,
  installDsl4TMRuntimeOwner,
  readDsl4TMOfflineRuntime,
  type Dsl4TMRuntimeSite,
} from '../../dist/dsl4/platform/tm-runtime-owner.js';
import {createDsl4PackagedBinaryRuntimeBridge} from '../../dist/dsl4/platform/packaged-binary-runtime.js';
import type {Dsl4PlaybackRuntimeSite} from '../../dist/dsl4/platform/playback-runtime-remote.js';
import {describeDsl4UnusedBlocks} from '../../dist/dsl4/platform/unused-blocks-notice.js';
import {createDsl4RuntimeErrorIndicator} from '../../dist/dsl4/platform/runtime-error-indicator.js';
import {createDsl4BlockErrorLocation} from '../../dist/dsl4/platform/block-error-location.js';
import {createDsl4RuntimeBlockDiagnosticLocator} from '../../dist/dsl4/platform/runtime-block-diagnostic.js';
import {runtimeErrorCauses} from '../../dist/dsl4/runtime-error-context.js';
import {normalizeDsl4VmProjectSnapshot} from '../../dist/dsl4/platform/vm-project-snapshot.js';
import type {Dsl4BlockErrorHost} from '../../dist/dsl4/platform/block-error-location.js';
import {
  createDsl4RuntimeTitleControls,
  type Dsl4RuntimeTitleMode,
} from '../../dist/dsl4/platform/runtime-title-controls.js';
import {createDsl4RuntimeWarningIndicator} from '../../dist/dsl4/platform/runtime-warning-indicator.js';
import {
  createDsl4SessionBackingFatalDiagnostic,
  createDsl4SessionBackingWarningDiagnostic,
} from '../../dist/dsl4/platform/session-backing-diagnostic.js';
import {dsl4NarrationRuntimeCapability} from '../../dist/dsl4/narration-capability.js';
import {
  dsl4OptionalCameraRuntimeCapability,
  dsl4PoseDimOthersRuntimeCapability,
} from '../../dist/dsl4/recognition-actions.js';
import {dsl4PresentationEffectsRuntimeCapability} from '../../dist/dsl4/presentation-effects-gate.js';
import {dsl4ActionFragmentsRuntimeCapability} from '../../dist/dsl4/action-fragments.js';
import {
  dsl4TextFormattingBlocksRuntimeCapability,
  dsl4TextFormattingRuntimeCapability,
  dsl4TextInterpolationRuntimeCapability,
} from '../../dist/dsl4/text-interpolation.js';
import {dsl4VariableExpressionRuntimeCapability} from '../../dist/dsl4/core-action-block-codec.js';
import {
  dsl4AuthoringBlockName,
  dsl4AuthoringBlockNames,
  dsl4EmbeddedSettingsHatRuntimeCapability,
  dsl4SettingsActorsRuntimeCapability,
  dsl4UnifiedDeclarationsRuntimeCapability,
} from '../../dist/dsl4/block-source-shared.js';
import {
  createDsl4BlockAuthoringInfo,
  createDsl4LocalizedBlockMenus,
  dsl4LocalizedNoVoice,
  dsl4SectionConstantPrefix,
} from '../../dist/dsl4/structured-block-source-codec.js';
import {collectDsl4BooleanConstantsFromTargets} from '../../dist/dsl4/story-constant-blocks.js';
import {installDsl4RuntimeDeclarationEditors} from '../../dist/builder/dsl4-runtime-declaration-editors.js';
import {copyDsl4LocalizedPlaybackSelection} from '../../dist/dsl4/localized-playback.js';
import {readDsl4BrowserPreferredLanguages} from '../../dist/dsl4/platform/browser-language-preferences.js';
import {createDsl4StandardAppShell} from '../../dist/dsl4/platform/standard-app-shell.js';
import {
  hasDsl4EmbeddedBlockStory,
  prepareDsl4EmbeddedBlockStoryProject,
  readDsl4EmbeddedBlockTitle,
} from '../../dist/dsl4/platform/embedded-block-story.js';
import {
  createDsl4CameraProjectContext,
  packagedStoryOffersCameraChoice,
  packagedStoryUsesPoseRecognition,
  readDsl4PackagedTitleScreen,
} from '../../dist/dsl4/platform/packaged-story-camera.js';
import {
  dsl4ScriptLicenseRuntimeCapability,
  dsl4TitleScreenRuntimeCapability,
} from '../../dist/dsl4/story-document.js';
import {dsl4StoryPresentationRuntimeCapability} from '../../dist/dsl4/story-presentation-capability.js';
import type {Dsl4CaptionMode} from '../../dist/dsl4/caption-mode.js';
import type {
  createDsl4StoryCardPresenter,
  Dsl4StoryEnding,
} from '../../dist/dsl4/platform/story-ending.js';
import {createDsl4CameraParticipationButton} from '../../dist/dsl4/platform/camera-participation-button.js';
import {readDsl4SharedPoseCameraRunning} from '../../dist/dsl4/platform/camera-participation.js';
import {
  createDsl4UserMediaGate,
  supportsDsl4UserMediaGate,
} from '../../dist/dsl4/platform/user-media-gate.js';
import {
  createDsl4TurboWarpCoreActionBlockAdapter,
  createDsl4TurboWarpCoreActionBlockSurface,
} from '../../dist/dsl4/platform/turbowarp-core-action-block.js';
import {createDsl4TurboWarpRuntimeVariableBlockSurface} from '../../dist/dsl4/platform/turbowarp-runtime-variable-block.js';
import {createDsl4TurboWarpTransitionPort} from '../../dist/dsl4/platform/turbowarp-transition-port.js';
import {dsl4RuntimeProvenance} from '../../dist/dsl4/runtime-provenance.js';
import {dsl4RuntimeBlockIconSvg, dsl4RuntimeBlockIconURI} from '../../dist/dsl4/runtime-icon.js';
import {
  createYamlBlockDefinitions,
  createYamlBlockMenus,
  yamlBlockOperations,
} from '@kubohiroya/turbowarp-yaml-json/yaml-blocks';
import {documentViewsEnabledAtStartup} from '../../dist/dsl4/embedded-yaml-feature-flags.js';
import {
  createDsl4EmbeddedYamlHatDefinition,
  createDsl4EmbeddedYamlConfigHatDefinition,
  createDsl4EmbeddedYamlRootDefinition,
} from '../../dist/dsl4/embedded-yaml-hat.js';
import {createDsl4EmbeddedYamlIncludeDefinition} from '../../dist/dsl4/embedded-yaml-include-views.js';
import {
  dsl4EmbeddedYamlDocumentRelationReference,
  dsl4EmbeddedYamlDocumentRelationTarget,
  kamishibaiEmbeddedYamlProviderId,
  kamishibaiEmbeddedYamlReference,
} from '../../dist/dsl4/embedded-yaml-identity.js';
import {
  appShellCameraParticipationLabels,
  appShellCameraPermissionLabels,
  appShellCameraPreviewControlLabels,
  appShellCommon,
  appShellLocales,
} from './app-shell-locales.ts';
import {installDsl4RuntimeAuthoringProfile} from './dsl4-runtime-authoring-profile.js';
import {
  installDsl4BlockIconPreviews,
  type Dsl4BlockPreviewScratch,
} from '../../dist/dsl4/platform/block-icon-preview-editor.js';
import {
  assetIconPreviewsEnabledAtStartup,
  blockIconPreviewsEnabledAtStartup,
} from '../../dist/dsl4/block-icon-preview-feature-flags.js';

const extensionId = 'kubohiroyakamishibairuntime4';
/** The bundle that projects load this runtime in, and so the id the Editor lists it under. */
const bundleExtensionId = 'kubohiroyakamishibai4';
const blockIconURI = dsl4RuntimeBlockIconURI;
const officialWebsiteIcon = DSL4_OFFICIAL_WEBSITE_ICON;
/** How long a stop-all keeps the title artwork for the green flag's scripts to restart. */
const stopAllScreenBackdropGraceMs = 500;
const limits = Object.freeze({
  maxSourceBytes: 1024 * 1024,
  maxAssetFiles: dsl4UnlimitedAssetCount,
  maxTotalAssetBytes: 64 * 1024 * 1024,
  maxSelectedEntries: dsl4MaxZipEntries,
  maxSelectedDirectoryDepth: 32,
});
const runtimeErrorTitles = Object.freeze({
  en: 'Kamishibai runtime error',
  ja: '紙芝居の実行エラー',
});
const sourceDiagnosticPrefixes = Object.freeze([
  'K4-ACTION-LIMIT',
  'K4-ASSET-001',
  'K4-ASSET-IMAGE-MIME',
  'K4-ASSET-LIMIT',
  'K4-ASSET-MISSING',
  'K4-ASSET-PATH',
  'K4-ASSET-PERMISSION',
  'K4-ASSET-POSE',
  'K4-ASSET-PREPARE',
  'K4-ASSET-PROJECT',
  'K4-ASSET-REMOTE-URL',
  'K4-ASSET-UNSTABLE',
  'K4-BRANCH',
  'K4-BLOCK-SOURCE',
  'K4-SETTINGS-HAT',
  'K4-STORY-HAT',
  'K4-STORY-INCLUDE',
  'K4-COMMAND',
  'K4-EXPRESSION',
  'K4-ID',
  'K4-INCLUDE',
  'K4-KEY',
  'K4-POSE-MODEL',
  'K4-REF',
  'K4-SCENE-LIMIT',
  'K4-SCHEMA',
  'K4-SOURCE',
  'K4-SPEECH-STYLE',
  'K4-STABLE-ID',
  'K4-VERSION',
  'K4-YAML',
]);

type RuntimeEntryFunction = (...parameters: unknown[]) => unknown;
type RuntimeEntryLocale = 'en' | 'ja';

interface RuntimeEntryMount {
  style?: Record<string, string>;
  appendChild?(child: unknown): unknown;
}

interface RuntimeEntryCanvas extends RuntimeEntryMount {
  parentElement?: RuntimeEntryMount | null;
  parentNode?: RuntimeEntryMount | null;
}

interface RuntimeEntryScratchVm {
  renderer?: {canvas?: RuntimeEntryCanvas | null};
  runtime?: unknown;
  getLocale?(): string;
  on?(event: 'LOCALE_CHANGED', listener: () => void): unknown;
  toJSON(targetId?: string, options?: {allowOptimization?: boolean}): string;
  saveProjectSb3DontZip(): unknown | Promise<unknown>;
}

interface RuntimeEntryScratch {
  translate?: {readonly language?: string};
  /** The extension's own network capability; absent hosts refuse URL scripts. */
  fetch?: typeof globalThis.fetch;
  gui?: Dsl4BlockErrorHost['gui'] &
    NonNullable<Dsl4BlockPreviewScratch['gui']> & {
      stageControls?: Dsl4PreviewStageControls;
      cameraControls?: unknown;
    };
  ArgumentType: Readonly<Record<string, string>>;
  BlockType: Readonly<Record<string, string>>;
  vm: RuntimeEntryScratchVm;
  extensions?: {
    unsandboxed?: boolean;
    register(extension: unknown): unknown;
  };
}

interface RuntimeEntryBundledTMRuntime extends Readonly<Record<string, unknown>> {
  Webcam: RuntimeEntryFunction;
  loadFromFiles: RuntimeEntryFunction;
}

interface RuntimeEntryFailureRecord {
  message?: unknown;
  code?: unknown;
  storyPath?: unknown;
  targetName?: unknown;
  blockId?: unknown;
}

interface RuntimeEntryPackagedComponent {
  application?: {mode?: unknown};
  /** The story the artifact carries, which the title reads before the runtime parses it. */
  source?: {text?: unknown};
}

interface RuntimeEntryPackagedProject extends Readonly<Record<string, unknown>> {
  extensionStorage?: {
    kubohiroyakamishibai4?: {
      components?: {
        kubohiroyakamishibairuntime4?: RuntimeEntryPackagedComponent;
      };
    };
    kubohiroyakamishibairuntime4?: RuntimeEntryPackagedComponent;
  };
}

interface RuntimeEntryStateSnapshot {
  storyVariables?: Readonly<Record<string, unknown>>;
  runtime?: Readonly<Record<string, unknown>>;
  diagnostic?: RuntimeEntryFailureRecord | null;
}

/**
 * The members the entry reads off whichever runtime is active. Both the packaged runtime host and
 * the preview live-reload session answer this surface, and each one implements its own subset, so
 * every member stays optional here.
 */
interface RuntimeEntryRuntimeInvoker {
  getRuntimeVariableSnapshot?(): unknown;
  getPlaybackFeatures?(): Dsl4PlaybackFeatures | undefined;
  getTitleScreen?(): unknown;
  offersCameraChoice?(): boolean;
  getState?(): unknown;
  invokeAction?(action: unknown): unknown;
  rejectActionInvocation?(error: unknown): unknown;
  sessionBinaryBacking?: {getState?(): unknown};
  diagnostics?: {getState?(): unknown};
}

/**
 * The runtime host the packaged entry creates through the Standard app-shell. The entry owns that
 * construction, so the startup members it drives are present rather than optional.
 */
interface RuntimeEntryRuntimeHost extends RuntimeEntryRuntimeInvoker {
  getState?(): RuntimeEntryStateSnapshot;
  /** Probed: a host may not support pausing at an action boundary. */
  quiesce?(request: {candidateId: number}): Promise<unknown>;
  resumeQuiesce?(candidateId: number): unknown;
  getPlaybackFeatures?(): Dsl4PlaybackFeatures;
  /** With `save`, the story starts at that save point instead of its first scene. */
  start(options?: {
    save?: unknown;
    sceneId?: string;
    actionIndex?: number;
    replayFromSceneStart?: boolean;
  }): Promise<{status: string; diagnostic?: unknown; failureContext?: unknown}>;
  getDeepLinkTargets?(): {
    readonly targets: ReadonlyMap<string, {readonly sceneId: string; readonly actionIndex: number}>;
  };
  getControlProfile?(): string;
  stop?(reason?: string): unknown;
  prepareMenu(): unknown | Promise<unknown>;
  getStoryEnding(): Dsl4StoryEnding | null;
  attach(target: unknown): unknown;
  attachStagePointer?(target: unknown): unknown;
  /** Probed: save points need a story with a verified identity. */
  getSaveIdentity?(): Readonly<{storyId: string; sourceIntegrity: string}> | null;
  captureSave?(): Promise<unknown>;
  restore?(save: unknown): Promise<unknown>;
  resumeFromSave?(): Promise<unknown>;
  /** Probed: the person's own keys for the story's commands. */
  setKeyBindings?(bindings: Readonly<Record<string, string>> | null): void;
  getKeymaps?(): Readonly<{
    story: Readonly<Record<string, string>>;
    effective: Readonly<Record<string, string>>;
  }> | null;
}

/** The action surface `actionInvoker` guarantees to its callers after validating the runtime. */
interface RuntimeEntryActionInvoker {
  invokeAction(action: unknown): unknown;
  rejectActionInvocation(error: unknown): unknown;
}

interface RuntimeEntryDisposable {
  dispose(reason?: unknown): unknown;
}

interface RuntimeEntryPreviewShell extends RuntimeEntryDisposable {
  setReloadVisible(visible: boolean): void;
  getSnapshot(): Readonly<{
    coordinator?: {source?: {started?: unknown}};
    sourceDisplayName: string;
  }>;
  start(projectRoot: unknown): unknown | Promise<unknown>;
  restart(reason: string): unknown | Promise<unknown>;
  prepareDistributionBuild(): Promise<
    Readonly<{
      integrity: unknown;
      sourceResult: Readonly<{storyDocument: unknown; usesActionMacros?: true}>;
      projectRoot: unknown;
    }>
  >;
  getDistributionBuildState(): Readonly<{enabled?: boolean; reason?: unknown}>;
}

interface RuntimeEntrySourceChooser {
  show(
    locale: RuntimeEntryLocale,
    options: {fileEnabled: boolean; projectEnabled: boolean},
  ): unknown;
  hide(): unknown;
}

interface RuntimeEntryFileInput {
  remove?(): unknown;
}

interface RuntimeEntryPendingStart {
  shell: RuntimeEntryAppShell | null;
  start(): unknown | Promise<unknown>;
  /** Starts the story at a save point instead; only a story start offers it. */
  startFromSave?(save: unknown, slot: string): unknown | Promise<unknown>;
}

/** How far back a published story can go: the same bounds save points keep their history in. */
const dsl4PlaybackHistoryLimits = Object.freeze({maxActionEntries: 4096, maxSceneVisits: 1024});

/** A save store key: unique per save, so a new save never replaces an older one. */
function newSaveSlotId() {
  const random = Math.floor(Math.random() * 0x100000000)
    .toString(36)
    .padStart(7, '0');
  return `save-${Date.now().toString(36)}-${random}`;
}

interface RuntimeEntryStageCostume {
  name?: unknown;
}

interface RuntimeEntryStageTarget {
  sprite?: {costumes?: RuntimeEntryStageCostume[]};
  setCostume?(index: number): unknown;
  setVisible?(visible: boolean): unknown;
}

interface RuntimeEntryGenerationComponents {
  get(key: unknown): unknown;
}

type RuntimeEntryAppShell = Extract<
  Awaited<ReturnType<typeof createDsl4StandardAppShell>>,
  {hideTitle: unknown}
> & {
  runtimeHost: RuntimeEntryRuntimeHost;
  dispose(reason?: unknown): unknown;
};

interface RuntimeEntrySceneProgress {
  shell: RuntimeEntryAppShell;
  storyId: string | null;
  slot: string;
  completedSceneIds: Set<string>;
  /** The order this viewer finished scenes in, oldest first; rewinding reaches into it. */
  sceneOrder: string[];
  lastVisits: readonly string[];
}

function resolveRuntimeMount(Scratch: RuntimeEntryScratch) {
  const canvas = Scratch?.vm?.renderer?.canvas;
  const parent = canvas?.parentElement ?? canvas?.parentNode;
  if (parent && typeof parent.appendChild === 'function') return parent;
  return globalThis.document?.body;
}

/**
 * The camera preview box the preview controls anchor against, in client pixels.
 *
 * DSL 4.0 shows the camera full-stage -- the schema has no preview position and the story camera
 * lifecycle sets `full-stage` before every start -- so the preview box is the stage canvas, and its
 * client rect is what the controls need. Reading the canvas rect each frame also keeps the controls
 * on the preview while the stage is resized or scaled, which the packager does.
 */
function resolveCameraPreviewRect(Scratch: RuntimeEntryScratch) {
  const canvas = Scratch?.vm?.renderer?.canvas as
    {getBoundingClientRect?: () => DOMRect} | undefined;
  if (typeof canvas?.getBoundingClientRect !== 'function') return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect) return null;
  return {left: rect.left, top: rect.top, width: rect.width, height: rect.height};
}

/**
 * Drive the control placement from the frame loop, and stop driving it in a hidden tab.
 *
 * The renderer's own fallback is a 16 ms timer, which keeps measuring a stage nobody is looking at.
 */
function scheduleCameraPreviewControlFrame(callback: () => void) {
  const request = globalThis.requestAnimationFrame;
  if (typeof request !== 'function') {
    const timer = setTimeout(callback, 16);
    return () => clearTimeout(timer);
  }
  const frame = request.call(globalThis, () => callback());
  return () => globalThis.cancelAnimationFrame?.(frame);
}

const cameraSourceRuntimeKey = 'ext_kubohiroyacamerasource';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * What the story asks the browser for when it offers the camera on its title.
 *
 * Only the facing matters here. Resolution is left to the browser, because the consumer of these
 * frames decides what it needs from them and a number chosen here would quietly cap it.
 */
const cameraPermissionConstraints = Object.freeze({video: Object.freeze({facingMode: 'user'})});

/**
 * A place for the camera permission step, over the Stage, while the title is up.
 *
 * The packaged story has no app-shell title panel: its title is a Stage backdrop with an overlay
 * of actions. So the step gets its own box, anchored to the bottom of the Stage where it does not
 * cover the title art, and removed with the step itself.
 */
function createCameraPermissionMount(document: Document, mount: Element) {
  const box = document.createElement('div');
  box.dataset.dsl4CameraPermission = 'true';
  Object.assign(box.style, {
    position: 'absolute',
    left: '50%',
    bottom: '16px',
    transform: 'translateX(-50%)',
    zIndex: '30',
    display: 'flex',
    justifyContent: 'center',
  });
  mount.appendChild(box);
  return box;
}

/**
 * Hold the camera the person granted on the title, for as long as the story runs.
 *
 * The stream is handed to Camera Source, which is what every frame reader in the bundle leases
 * from; the Teachable Machine extension then finds a camera already open and never calls
 * `getUserMedia`. Camera Source does not stop the tracks of a stream it was given -- it only stops
 * the ones it opened -- so stopping them when the story ends is this owner's job. Nobody else can:
 * the page asked for the camera, so the page turns it off.
 */
function createCameraPermissionOwner(readRuntime: () => unknown) {
  let lease: {release(): unknown} | null = null;
  let stream: {getTracks?: () => Array<{stop?: () => void}>} | null = null;
  return {
    async adopt(granted: unknown) {
      const runtime = readRuntime();
      const cameraSource = isRecord(runtime) ? runtime[cameraSourceRuntimeKey] : undefined;
      const adoptCamera = isRecord(cameraSource) ? cameraSource.adoptCamera : undefined;
      if (typeof adoptCamera !== 'function') {
        // Camera Source is not in this bundle, so there is nobody to hand the stream to. The
        // person granted a camera that recognition will open for itself; say so rather than
        // pretending the handover worked.
        throw new Error('Camera Source is unavailable, so the granted camera cannot be shared.');
      }
      const acquired = await (
        adoptCamera as (options: unknown) => Promise<{release(): unknown}>
      ).call(cameraSource, {
        stream: granted,
        owner: extensionId,
        cameraId: 'pose',
      });
      lease = acquired;
      stream = granted as typeof stream;
    },
    release() {
      const held = lease;
      const granted = stream;
      lease = null;
      stream = null;
      try {
        held?.release();
      } finally {
        for (const track of granted?.getTracks?.() ?? []) track.stop?.();
      }
    },
  };
}

/**
 * The page's one owner of the Teachable Machine runtime. The Standard bundle carries no
 * TensorFlow.js: recognition loads the reviewed runtime from the Kamishibai site, or from the copy a
 * network-free work carries, the first time it needs it.
 */
let tmRuntimeOwner: ReturnType<typeof createDsl4TMRuntimeOwner> | null = null;
function teachableMachineRuntime() {
  if (!tmRuntimeOwner) {
    tmRuntimeOwner = createDsl4TMRuntimeOwner({
      site: DSL4_TM_RUNTIME,
      readOfflineRuntime: () =>
        readDsl4TMOfflineRuntime(
          (Scratch.vm?.runtime as {extensionStorage?: unknown} | undefined)?.extensionStorage,
        ),
    });
    installDsl4TMRuntimeOwner(tmRuntimeOwner);
  }
  return tmRuntimeOwner;
}

function resolveBundledTMRuntime() {
  return teachableMachineRuntime().poseRuntime as unknown as RuntimeEntryBundledTMRuntime;
}

/** The `label` of the page's URL, read once: only the first start of the page may follow it. */
let initialDeepLinkLabel: string | null | undefined;
function takeInitialDeepLinkLabel(): string | null {
  if (initialDeepLinkLabel === undefined) {
    const label = new URLSearchParams(globalThis.location?.search ?? '').get('label');
    initialDeepLinkLabel = label && label.length <= 200 ? label : null;
  }
  const taken = initialDeepLinkLabel;
  initialDeepLinkLabel = null;
  return taken;
}

/** The refusal shown when a direct link points at a scene the viewer has not unlocked. */
function showDsl4DeepLinkRefusal(locale: RuntimeEntryLocale) {
  const doc = globalThis.document;
  if (!doc?.body) return;
  const dialog = doc.createElement('dialog');
  dialog.setAttribute('role', 'alertdialog');
  dialog.dataset.dsl4DeepLinkRefusal = '';
  const message = doc.createElement('p');
  message.textContent =
    locale === 'ja' ? 'まだ解放されていません' : 'This part has not been unlocked yet.';
  const ok = doc.createElement('button');
  ok.type = 'button';
  ok.textContent = 'OK';
  ok.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.append(message, ok);
  doc.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function applicationLocale(Scratch: RuntimeEntryScratch): RuntimeEntryLocale {
  const editorLocale = Scratch.gui ? Scratch.vm.getLocale?.() || Scratch.translate?.language : '';
  const locale =
    editorLocale || globalThis.navigator?.language || globalThis.navigator?.languages?.[0];
  return /^ja(?:-|$)/iu.test(locale ?? '') ? 'ja' : 'en';
}

function packagedRuntimeComponent(project: RuntimeEntryPackagedProject) {
  return (
    project?.extensionStorage?.kubohiroyakamishibai4?.components?.kubohiroyakamishibairuntime4 ??
    project?.extensionStorage?.kubohiroyakamishibairuntime4
  );
}

function packagedApplicationMode(project: RuntimeEntryPackagedProject) {
  if (hasDsl4EmbeddedBlockStory(project)) return 'story';
  const mode = packagedRuntimeComponent(project)?.application?.mode;
  return mode === 'menu' ? 'menu' : 'story';
}

function isSourceDiagnostic(code: string) {
  return sourceDiagnosticPrefixes.some((prefix) => code.startsWith(prefix));
}

/**
 * Warnings and errors of this extension. They go to the console as before and, in an editor with the
 * debugger add-on on, also to its Logs tab next to the other extensions' entries.
 */
const kamishibaiLog = createKamishibaiLog();

function createKamishibaiLog() {
  const source = 'Kamishibai DSL 4.0';
  try {
    // The runtime the runtime host reads from `Scratch`, resolved and checked the same way.
    return createTurboWarpDebuggerLog({
      ...(typeof Scratch === 'undefined' ? {} : {Scratch}),
      source,
    });
  } catch {
    // A host without a usable runtime still gets the console, and bootstrap reports its own error.
    return createTurboWarpDebuggerLog({source});
  }
}

function loggedError(failure: unknown) {
  if (failure instanceof Error) return failure;
  const failureRecord = failure as RuntimeEntryFailureRecord | null | undefined;
  const error = new Error(
    String(failureRecord?.message ?? failure ?? 'DSL 4.0 story execution failed.'),
    {cause: failure},
  );
  if (typeof failureRecord?.code === 'string') {
    Object.defineProperty(error, 'code', {value: failureRecord.code});
  }
  return error;
}

const productionFeatureFlags = resolveDsl4FeatureFlags({
  ...dsl4StandardProductionFeatureFlags,
  dsl4NarrativeControl: DSL4_NARRATIVE_CONTROL,
  dsl4ActionMacros: DSL4_ACTION_MACROS,
  dsl4LocalizedStory: DSL4_LOCALIZED_STORY,
});
const stageCameraRotationEnabledAtStartup =
  globalThis.document?.documentElement?.dataset?.dsl4StageCameraRotation !== 'false';

declare const DSL4_OFFICIAL_WEBSITE_ICON: string;
declare const DSL4_AUTHORING_PROFILE: boolean;
declare const DSL4_NARRATIVE_CONTROL: boolean;
declare const DSL4_ACTION_MACROS: boolean;
declare const DSL4_LOCALIZED_STORY: boolean;
declare const DSL4_TM_RUNTIME: Dsl4TMRuntimeSite;
/** The playback runtime of this release, set only in the authoring profile. */
declare const DSL4_PLAYBACK_RUNTIME: Dsl4PlaybackRuntimeSite | null;
declare const Scratch: RuntimeEntryScratch;

/**
 * What Scratch hands a block implementation.
 *
 * `args` is keyed by the argument names the block declared, with values the VM has already coerced,
 * so each implementation reads its own keys with the conversion that block wants. `util` is the
 * block utility; this extension reads only the calling thread off it, to key one story variable
 * write result per thread.
 */
type ScratchBlockArguments = Readonly<Record<string, unknown>>;

/**
 * The runtime extension instance, as the authoring profile drives it.
 *
 * `installDsl4RuntimeAuthoringProfile` assigns its methods onto this class's prototype, so they run
 * as an instance of it. The `export type` below is what lets the profile say so. It has to be a
 * type-only export: the TurboWarp extension contract forbids module syntax in the bundle, and an
 * `export class` here fails the build with "must not contain import or export statements".
 */
class KamishibaiDsl4RuntimeExtension {
  Scratch: RuntimeEntryScratch;
  turboWarpHost: ReturnType<typeof createTurboWarpRuntimeHost>;
  /**
   * Installed on the prototype by `installDsl4RuntimeAuthoringProfile`, not defined here.
   *
   * The non-embedded authoring build assigns these at startup; the packaged build never does, so
   * every call site probes for the member first. Declaring the whole set — not only the five this
   * file calls — is what lets the profile's own methods reach for each other and be checked.
   */
  declare buildDistributionSb3: (distributionProfile?: 'source' | 'compiled') => Promise<unknown>;
  declare cancelSourceChoice: () => unknown;
  declare completeWatchedSourceOpen: (opening: unknown) => Promise<unknown>;
  declare ensureSourceChooser: () => Readonly<{
    show(locale: string, options: {fileEnabled: boolean; projectEnabled: boolean}): unknown;
  }> | null;
  declare initializeNonEmbeddedPreview: (project: unknown) => Promise<unknown>;
  declare loadSelectedEntries: (entries: unknown) => Promise<unknown>;
  declare openOneShotStoryFile: () => unknown;
  declare openWatchedProjectDirectory: () => unknown;
  declare openWatchedStoryFile: () => Promise<unknown>;
  declare startNewWatchedSource: (projectRoot: unknown) => Promise<unknown>;
  declare createEditorDebugExecution: () => Readonly<{
    coordinator: Readonly<{getState(): Readonly<Record<string, unknown>>}>;
    dispose(): unknown;
  }> | null;
  declare getInspectorVariables: () => unknown;
  /** The coordinator of the editor run, which `getInspectorVariables` reads the pause from. */
  editorDebugExecution: Readonly<{getState(): Readonly<Record<string, unknown>>}> | null = null;
  editorDebugSession: RuntimeEntryDisposable | null = null;
  coreActionBlockAdapterInstance: ReturnType<
    typeof createDsl4TurboWarpCoreActionBlockAdapter
  > | null = null;
  /** Builds the production frontend, and compiles its schema, on the first parse. */
  frontend: ReturnType<typeof createLazyDsl4SourceFrontend>;
  declare installDropTarget: () => unknown;
  declare isDistributionBuildEnabled: () => boolean;
  declare openStoryFile: () => unknown;
  operation: Promise<unknown>;
  declare showAuthoringTitle: () => void;
  declare initializeAuthoringTitle: (
    project: unknown,
    options: {showTitle: unknown},
  ) => Promise<unknown>;
  /**
   * The mounted app shell. `createDsl4StandardAppShell` can answer with a disabled shell, but this
   * entry only stores one it has already read `runtimeHost` and `diagnostics` off, so the field is
   * the enabled branch.
   */
  shell: RuntimeEntryAppShell | null;
  errorIndicator: ReturnType<typeof createDsl4RuntimeErrorIndicator> | null;
  blockErrorLocation: ReturnType<typeof createDsl4BlockErrorLocation> = null;
  runtimeBlockDiagnosticLocator: ReturnType<typeof createDsl4RuntimeBlockDiagnosticLocator> | null =
    null;
  errorPresentation = 0;
  warningIndicator: ReturnType<typeof createDsl4RuntimeWarningIndicator> | null;
  /** Says in the editor which blocks the story plays without. Viewers never see it. */
  unusedBlocksNotice: {
    indicator: ReturnType<typeof createDsl4RuntimeWarningIndicator>;
    location: ReturnType<typeof createDsl4BlockErrorLocation>;
  } | null = null;
  binaryRuntimeSurface: unknown;
  pendingStart: RuntimeEntryPendingStart | null;
  private initialTitleStart: Promise<unknown> | null = null;
  private storyRun: Promise<void> | null = null;
  /**
   * The Scratch threads that already existed when a finished story put the title back. The click
   * that read the last line started one of them; it must not close the title it ran into.
   */
  private threadsBeforeTitle: WeakSet<object> | null = null;
  /**
   * Whether the story now playing goes back to the title when it ends. A story started without
   * the title menu (the startStory block) leaves its last screen up instead, for a host such as a
   * course page that keeps its own controls next to it.
   */
  private storyReturnsToTitle = true;
  status: string;
  // Keep the capability marker when a static bundle strips its member Gallery headers.
  readonly localizedStoryCapability = DSL4_LOCALIZED_STORY
    ? '// Kamishibai capabilities: localized-story-v1'
    : undefined;
  readonly localizedLabelCapability = DSL4_LOCALIZED_STORY
    ? '// Kamishibai capabilities: localized-labels-v1'
    : undefined;
  readonly localizedPoseGuideCapability = DSL4_LOCALIZED_STORY
    ? '// Kamishibai capabilities: localized-pose-guides-v1'
    : undefined;
  readonly narrativeControlCapability = DSL4_NARRATIVE_CONTROL
    ? '// Kamishibai capabilities: narrative-control-v1'
    : undefined;
  readonly actionMacrosCapability = DSL4_ACTION_MACROS
    ? '// Kamishibai capabilities: action-macros-v1'
    : undefined;
  readonly invalidationSourceCapability = DSL4_NARRATIVE_CONTROL
    ? '// Kamishibai capabilities: invalidate-source-v1'
    : undefined;
  readonly narrationCapability = productionFeatureFlags.dsl4Narration
    ? dsl4NarrationRuntimeCapability
    : undefined;
  readonly poseCyclesCapability = productionFeatureFlags.dsl4PoseCycles
    ? dsl4PoseCycleRuntimeCapability
    : undefined;
  readonly optionalCameraCapability = dsl4OptionalCameraRuntimeCapability;
  readonly poseDimOthersCapability = dsl4PoseDimOthersRuntimeCapability;
  readonly presentationEffectsCapability = dsl4PresentationEffectsRuntimeCapability;
  /** Block scripts may keep a scene's actions in action fragment documents. */
  readonly actionFragmentsCapability = dsl4ActionFragmentsRuntimeCapability;
  readonly textInterpolationCapability = dsl4TextInterpolationRuntimeCapability;
  readonly textFormattingCapability = dsl4TextFormattingRuntimeCapability;
  /** The number and true/false text reporters are defined. */
  readonly textFormattingBlocksCapability = dsl4TextFormattingBlocksRuntimeCapability;
  /** The setVariable block reads its "expression" type. */
  readonly variableExpressionCapability = dsl4VariableExpressionRuntimeCapability;
  readonly titleScreenCapability = dsl4TitleScreenRuntimeCapability;
  readonly scriptLicenseCapability = dsl4ScriptLicenseRuntimeCapability;
  readonly storyPresentationCapability = dsl4StoryPresentationRuntimeCapability;
  readonly appScreenCapability = dsl4AppScreenRuntimeCapability;
  /** Writers check this marker before giving the declarations the runtime's own opcodes. */
  readonly unifiedDeclarationsCapability = dsl4UnifiedDeclarationsRuntimeCapability;
  /** Writers check this marker before placing actors under the settings hat. */
  readonly settingsActorsCapability = dsl4SettingsActorsRuntimeCapability;
  /** A migration checks this marker before it keeps the settings hat of an embedded document. */
  readonly embeddedSettingsHatCapability = dsl4EmbeddedSettingsHatRuntimeCapability;
  /** Read palette overrides once when the authoring runner starts. */
  readonly sectionBlocksVisible =
    globalThis.document?.documentElement?.dataset?.dsl4BlockSections !== 'false';
  lastError: string;
  titleLocale: RuntimeEntryLocale;
  selectedProject: Readonly<Record<string, unknown>> | null;
  previewShell: RuntimeEntryPreviewShell | null;
  previewNavigationSnackbar: ReturnType<
    typeof import('../../dist/dsl4/platform/navigation-snackbar.js').createDsl4NavigationSnackbar
  > | null = null;
  previewStoryCard: ReturnType<typeof createDsl4StoryCardPresenter> | null = null;
  previewLiveReload: (RuntimeEntryRuntimeInvoker & RuntimeEntryDisposable) | null;
  previewDebugExecution: RuntimeEntryDisposable | null;
  previewGenerationComponents: RuntimeEntryGenerationComponents | null;
  previewHasCurrent: boolean;
  distributionBuildStatus: string;
  fileInput: RuntimeEntryFileInput | null;
  computePreferences = createDsl4ComputePreferences({globalObject: globalThis});
  computeSettings: ReturnType<typeof createDsl4ComputeSettings> | null = null;
  /** Device audio preferences and this story's skip choice, shared by every generation. */
  playbackPreferences = createDsl4PlaybackPreferences({globalObject: globalThis});
  audioMixer = createDsl4AudioMixer(this.playbackPreferences);
  playbackSettings: ReturnType<typeof createDsl4PlaybackSettings> | null = null;
  /**
   * Which way round the camera frame reaches the recognition model, and the Teachable Machine
   * composition it is set on.
   *
   * `mirrored` is what every story saw before this setting existed, and stays the default: a
   * Teachable Machine model is trained on the self-view the capture page shows. A work whose model
   * was trained on the camera's own frames needs `unmirrored`, or its left-right asymmetric poses
   * never match. The preview and the skeleton are drawn from a setting of their own and do not move.
   *
   * The composition, not the Scratch primitive `kubohiroyatm_setRecognitionMirroring`, is what the
   * story's recognition actually runs on: `createTMComposition` builds a Teachable Machine
   * extension instance of its own, so the one the VM registers for the palette's blocks is a
   * different object with a mirroring flag of its own. The choice lives as long as the page does and
   * is handed to each composition a restart creates.
   */
  recognitionMirroring: Dsl4RecognitionMirroring = 'mirrored';
  tmComposition: ReturnType<typeof createTMComposition> | null = null;
  playbackShake: ReturnType<typeof createDsl4PlaybackShake>;
  /** The story stopped at an action boundary while the settings are open. */
  settingsPause: {
    shell: RuntimeEntryAppShell;
    candidateId: number;
    paused: Promise<boolean>;
  } | null = null;
  settingsCandidateId = 0;
  /** The saves of every story on this device; undefined until first used, null without IndexedDB. */
  saveSlotStore: ReturnType<typeof createDsl4SaveSlotStore> | null | undefined = undefined;
  activeSceneProgress: RuntimeEntrySceneProgress | null = null;
  saveList: ReturnType<typeof createDsl4SaveList> | null = null;
  /** Counts title offers, so a slow save lookup cannot change a later title. */
  saveOfferGeneration = 0;
  /** The story the person quit from the saved games; its stop returns to the title. */
  exitRequestedShell: RuntimeEntryAppShell | null = null;

  titleControls: ReturnType<typeof createDsl4RuntimeTitleControls> | null;
  private appScreenBackdrop?: ReturnType<typeof createDsl4AppScreenBackdropSurface>;
  /**
   * The start that still shows the title artwork. That artwork is not a Stage costume, so
   * taking it away at once would show whatever backdrop the project was saved with until the
   * first scene draws its own. Each start holds it with a token of its own, so an event from a
   * story that has already gone cannot take away the artwork a newer start is holding.
   */
  private screenBackdropHold: object | null = null;
  /** The hold of the Editor preview's replay, released by that preview's runtime events. */
  previewBackdropHold: object | null = null;
  /** Whether the Editor preview's replayed run has started under that hold. */
  previewBackdropHoldStarted = false;
  sourceChooser: RuntimeEntrySourceChooser | null;
  /** The camera the person granted on the title, held for as long as the story runs. */
  cameraPermission: ReturnType<typeof createCameraPermissionOwner>;
  cameraPermissionGate:
    | ReturnType<typeof createDsl4UserMediaGate>
    | ReturnType<typeof createDsl4CameraParticipationButton>
    | null;
  /** Whether the viewer last started a story with the camera on (`recognition.camera: optional`). */
  cameraChoice = false;
  /** Whether the project's block story offers that choice, once its blocks have been read. */
  blockStoryOffersCameraChoice = false;
  cameraPermissionContainer: {remove(): void} | null;
  cameraControls: Dsl4CameraControlsController | null;
  stageCameraRotation: ReturnType<typeof connectDsl4StageCameraRotation> = null;
  cameraTitleGeneration = 0;
  projectStartupGeneration = 0;

  constructor(Scratch: RuntimeEntryScratch) {
    this.Scratch = Scratch;
    if (Scratch.gui?.getBlockly) {
      void Scratch.gui
        .getBlockly()
        .then((Blockly) => {
          const host = Blockly as Partial<EmbeddedYamlRootShapeHost>;
          // Only the shared editor adapter exposes the supported extension registry.
          if (host.Extensions) registerEmbeddedYamlRootHatShape(host as EmbeddedYamlRootShapeHost);
        })
        .catch(() => {
          // Hosts without the shared editor adapter retain loading diagnostics instead of mutating registration.
        });
    }
    for (const operation of Object.values(yamlBlockOperations))
      Object.defineProperty(this, operation, {value: () => false});
    // Compiling the schema costs on the order of 100 ms, which the title screen, compiled stories
    // and projects without a story never need; the first parse pays for it instead.
    this.frontend = createLazyDsl4SourceFrontend(() =>
      createDsl4ProductionSourceFrontend(schema, {
        runtimeStateExpressionsEnabled: productionFeatureFlags.dsl4ExpressionRuntimeState,
        narrativeControlEnabled: productionFeatureFlags.dsl4NarrativeControl,
        actionMacrosEnabled: productionFeatureFlags.dsl4ActionMacros,
        localizedStoryEnabled: productionFeatureFlags.dsl4LocalizedStory,
      }),
    );
    this.shell = null;
    this.errorIndicator = null;
    this.warningIndicator = null;
    this.binaryRuntimeSurface = null;
    this.pendingStart = null;
    this.operation = Promise.resolve();
    this.status = 'ready';
    this.lastError = '';
    this.titleLocale = applicationLocale(Scratch);
    this.selectedProject = null;
    this.previewShell = null;
    this.previewLiveReload = null;
    this.previewDebugExecution = null;
    this.previewGenerationComponents = null;
    this.previewHasCurrent = false;
    this.distributionBuildStatus = '';
    this.fileInput = null;
    this.titleControls = null;
    this.sourceChooser = null;
    // A key moved in the settings applies to the running story at once.
    this.playbackPreferences.subscribe(() => this.applyKeyBindings());

    this.turboWarpHost = createTurboWarpRuntimeHost({Scratch, requireUnsandboxed: true});
    const refreshLocale = () => this.refreshApplicationLocale();
    Scratch.vm.on?.('LOCALE_CHANGED', refreshLocale);
    globalThis.document?.defaultView?.addEventListener?.('languagechange', refreshLocale);
    this.cameraPermission = createCameraPermissionOwner(() => this.turboWarpHost.runtime);
    this.cameraPermissionGate = null;
    this.cameraPermissionContainer = null;
    this.cameraControls = null;
    this.turboWarpHost.onRuntimeEvent('PROJECT_STOP_ALL', () => {
      this.projectStartupGeneration += 1;
      // The green flag stops everything just before its title script runs again, and a player
      // presses it right after loading. Taking the title artwork down here would show the
      // backdrop the work was saved with until the title is back. A restart puts its own screen
      // up; otherwise the artwork goes once the flag's scripts have had their turn.
      const hold = this.holdScreenBackdrop();
      globalThis.setTimeout(() => {
        void this.enqueue(() => this.releaseScreenBackdrop(hold), 'shutdown');
      }, stopAllScreenBackdropGraceMs);
      return this.enqueue(
        () => this.stop('project-stop-all', {keepScreenBackdrop: true}),
        'shutdown',
      );
    });
    // The first title is drawn from here, before the project exists, so the camera step cannot
    // read the story yet. The project arriving is the moment it can.
    this.turboWarpHost.onRuntimeEvent('PROJECT_LOADED', () => {
      const startupGeneration = ++this.projectStartupGeneration;
      // The GUI clears camera providers at the project boundary. Its old registration handle
      // cannot be revived with update(), so release it and register after all boundary handlers.
      this.cameraTitleGeneration += 1;
      const previousCameraControls = this.cameraControls;
      this.cameraControls = null;
      this.cameraChoice = false;
      this.blockStoryOffersCameraChoice = false;
      for (const dispose of [
        () => previousCameraControls?.dispose(),
        () => this.disposeCameraPermissionGate(),
        () => this.disposeStageCameraRotation(),
      ]) {
        try {
          dispose();
        } catch (error) {
          kamishibaiLog.warn('camera controls cleanup failed.', loggedError(error));
        }
      }
      // The skip choice belongs to one story; a new project starts from what its story says.
      this.playbackPreferences.setSkipOverride(null);
      // The artwork is in the project's storage now. Reading the whole project below can take a
      // second for a large work, and until the title artwork is up the Stage shows the backdrop
      // the work was saved with.
      if (this.status === 'ready' && this.projectStartup() !== 'story') {
        this.setAppScreenBackdrop('title', this.titleLocale, {useCostumeFallback: false});
      }
      queueMicrotask(() => {
        if (startupGeneration !== this.projectStartupGeneration) return;
        this.computeSettings?.dispose();
        this.computeSettings = null;
        this.ensureComputeSettings();
        void this.enqueue(async () => {
          const project = await readDsl4LoadedProject(
            () => this.Scratch.vm.toJSON(),
            () => startupGeneration === this.projectStartupGeneration,
          );
          if (startupGeneration !== this.projectStartupGeneration) return;
          if (project && readDsl4ProjectStartup(project) === 'story') {
            this.hideScratchTitle();
            // A work that skips the title also ends on its last screen, as startStory does.
            return this.restart({showTitle: false, forceStory: true, returnToTitle: false});
          }
          if (this.status === 'ready') {
            this.setAppScreenBackdrop('title', this.titleLocale, {useCostumeFallback: false});
            await this.refreshReadyTitleScreen();
          }
        }, 'project-direct-start');
      });
      this.retryCameraPermissionGateAfterStack();
    });
    // Declarations are inert: their hats never start, and a clicked one does nothing. The builder
    // and the runtime read them as the story's source.
    for (const name of dsl4AuthoringBlockNames) {
      const self = this as unknown as Record<string, unknown>;
      if (self[name] === undefined) self[name] = () => {};
    }
    // Every profile registers the declaration forms: a work carrying the playback runtime is still
    // opened in an editor, and outside one the editor API is absent and nothing is registered.
    installDsl4RuntimeDeclarationEditors(Scratch as never, {
      narrativeControlEnabled: productionFeatureFlags.dsl4NarrativeControl,
    });
    if (
      DSL4_AUTHORING_PROFILE &&
      (assetIconPreviewsEnabledAtStartup || blockIconPreviewsEnabledAtStartup) &&
      typeof Scratch.gui?.blockEditors?.registerPreview === 'function'
    ) {
      installDsl4BlockIconPreviews({
        Scratch,
        assetEnabled: assetIconPreviewsEnabledAtStartup,
        sceneActionEnabled: blockIconPreviewsEnabledAtStartup,
        sourceFrontend: this.frontend,
        localizedStoryEnabled: productionFeatureFlags.dsl4LocalizedStory,
        schema,
        runtimeVersion: extensionVersion,
        resolveTMPoseRuntime: resolveBundledTMRuntime,
        limits,
      });
    }
    if (DSL4_AUTHORING_PROFILE) this.installDropTarget();
    this.installPlaybackSettingsShortcut();
    this.hideRuntimeDockInPlayer();
    this.ensureComputeSettings();
    if (this.projectStartup() !== 'story') {
      this.ensureTitleControls()?.show(this.titleLocale);
    }
    this.ensureCameraPermissionGate(this.titleLocale);
    // Static bundle members register synchronously after this member. Retry after that stack,
    // before the first paint, so a temporary permission fallback does not mask Camera Source.
    this.retryCameraPermissionGateAfterStack();
    this.setStageCursor('pointer');
    registerKamishibaiEmbeddedYamlProvider(Scratch.vm, {
      sourceFrontend: this.frontend,
      // Editing happens in the authoring runtime; playback keeps editable documents without hints.
      editorSchema: DSL4_AUTHORING_PROFILE ? editorSchema : null,
      localizedStoryEnabled: productionFeatureFlags.dsl4LocalizedStory,
      displayLanguage: () => this.Scratch.translate?.language,
      // Explicit Editor requests use the host's fetch; playback keeps the extension's own.
      ...(typeof globalThis.fetch === 'function' ? {fetch: globalThis.fetch.bind(globalThis)} : {}),
    });
  }

  getInfo() {
    const {ArgumentType, BlockType} = this.Scratch;
    const coreActionSurface = createDsl4TurboWarpCoreActionBlockSurface(
      {ArgumentType, BlockType},
      {
        visible: productionFeatureFlags.dsl4TurboWarpActionSurface,
        includeOptIn: productionFeatureFlags.dsl4PresentationEffects,
      },
    );
    const runtimeVariableSurface = createDsl4TurboWarpRuntimeVariableBlockSurface(
      {ArgumentType, BlockType},
      {stateVisible: productionFeatureFlags.dsl4TurboWarpStateSurface === true},
    );
    // The Block Script declarations, defined here so a scene and its actions share one palette.
    // Their groups come from the runtime's own list below.
    const declarations = createDsl4BlockAuthoringInfo({
      sourceSections: this.sectionBlocksVisible,
      narrativeControlEnabled: productionFeatureFlags.dsl4NarrativeControl,
      actionMacrosEnabled: productionFeatureFlags.dsl4ActionMacros,
      referenceViews: true,
      localizedStoryEnabled: productionFeatureFlags.dsl4LocalizedStory,
    });
    const info = {
      id: extensionId,
      name: 'Kamishibai',
      description:
        'TurboWarp Kamishibai runtime. This source-composed extension preserves the original component notices in its source header.',
      docsURI:
        'https://kubohiroya.github.io/turbowarp-kamishibai-docs/4.0/turbowarp-programmer-guides/dsl-4.0-runtime-block-reference/',
      blockIconURI,
      creator: 'Hiroya Kubo',
      license: 'MPL-2.0',
      credits: dsl4RuntimeProvenance
        .map(
          (component) =>
            `${component.title} — ${component.copyright} — ${component.license} (${component.source}@${component.version})`,
        )
        .join('\n'),
      blocks: [
        {
          ...createDsl4EmbeddedYamlRootDefinition(BlockType),
          hideFromPalette: !documentViewsEnabledAtStartup,
          scriptRelations: dsl4EmbeddedYamlDocumentRelationReference,
        },
        {
          ...createDsl4EmbeddedYamlHatDefinition(BlockType),
          scriptRelations: dsl4EmbeddedYamlDocumentRelationTarget,
        },
        {
          // The one settings hat of the palette; a block script work needs it without the views.
          ...createDsl4EmbeddedYamlConfigHatDefinition(BlockType),
        },
        {
          ...createDsl4EmbeddedYamlIncludeDefinition({
            BlockType: {COMMAND: BlockType.COMMAND ?? 'command'},
          }),
          hideFromPalette: !documentViewsEnabledAtStartup,
          scriptRelations: dsl4EmbeddedYamlDocumentRelationReference,
        },
        ...createYamlBlockDefinitions().map((definition) => ({
          ...definition,
          hideFromPalette: definition.hideFromPalette || !documentViewsEnabledAtStartup,
        })),
        ...dsl4RuntimePaletteDeclarations(declarations.blocks),
        ...coreActionSurface.blocks,
        ...runtimeVariableSurface.blocks,
        {
          opcode: 'versionReporter',
          blockType: BlockType.REPORTER,
          text: 'Kamishibai DSL 4.0 runtime version',
          hideFromPalette: true,
          disableMonitor: true,
        },
        {
          opcode: 'statusReporter',
          blockType: BlockType.REPORTER,
          text: 'Kamishibai DSL 4.0 runtime status',
          hideFromPalette: true,
          disableMonitor: true,
        },
        {
          opcode: 'lastErrorReporter',
          blockType: BlockType.REPORTER,
          text: 'Kamishibai DSL 4.0 runtime error',
          hideFromPalette: true,
          disableMonitor: true,
        },
        {
          opcode: 'binaryBackingStatusReporter',
          blockType: BlockType.REPORTER,
          text: 'Kamishibai DSL 4.0 binary backing status',
          hideFromPalette: true,
          disableMonitor: true,
        },
        {
          opcode: 'runtimeDiagnosticsReporter',
          blockType: BlockType.REPORTER,
          text: 'Kamishibai DSL 4.0 runtime diagnostics',
          hideFromPalette: true,
          disableMonitor: true,
        },
        {
          opcode: 'setTextValue',
          blockType: BlockType.COMMAND,
          text: 'set internal text [NAME] to [VALUE]',
          arguments: {
            NAME: {type: ArgumentType.STRING, defaultValue: ''},
            VALUE: {type: ArgumentType.STRING, defaultValue: ''},
          },
          hideFromPalette: true,
        },
        {
          opcode: 'startStory',
          blockType: BlockType.COMMAND,
          text: 'start story without the title menu',
        },
        {
          opcode: 'showTitle',
          blockType: BlockType.COMMAND,
          text: 'show title screen',
          hideFromPalette: true,
        },
        {
          opcode: 'closeTitle',
          blockType: BlockType.COMMAND,
          text: 'close title screen',
          hideFromPalette: true,
        },
        {
          opcode: 'openOfficialWebsite',
          blockType: BlockType.COMMAND,
          text: 'open official website',
          hideFromPalette: true,
        },
        {
          opcode: 'toggleTitleLanguage',
          blockType: BlockType.COMMAND,
          text: 'toggle title language',
          hideFromPalette: true,
        },
      ],
      menus: {
        ...declarations.menus,
        ...coreActionSurface.menus,
        ...runtimeVariableSurface.menus,
        ...createYamlBlockMenus(),
        ...(productionFeatureFlags.dsl4LocalizedStory
          ? {
              localizedScenes: {acceptReporters: false, items: 'localizedScenesMenu'},
              localizedLines: {acceptReporters: false, items: 'localizedLinesMenu'},
              localizedLabels: {acceptReporters: false, items: 'localizedLabelsMenu'},
              localizedVoiceAssets: {acceptReporters: false, items: 'localizedVoiceAssetsMenu'},
            }
          : {}),
        // "Use this part": on, off, and each boolean story constant declared in the project.
        sectionEnabled: {acceptReporters: false, items: 'sectionEnabledMenu'},
        embeddedYamlVersions: createEmbeddedYamlRootVersionMenu(['4.0']),
        embeddedYamlDocuments: {acceptReporters: false, items: 'embeddedYamlDocumentsMenu'},
        embeddedYamlSettingsDocuments: {
          acceptReporters: false,
          items: 'embeddedYamlSettingsDocumentsMenu',
        },
        embeddedYamlIncludeDocuments: {
          acceptReporters: false,
          items: 'embeddedYamlIncludeDocumentsMenu',
        },
      },
    };
    // Groups for the palette of TurboWarp Plus, and the texts in the editor's language.
    return localizeDsl4ExtensionInfo(
      withDsl4PaletteGroups(info, dsl4RuntimePaletteGroups, dsl4RuntimeBlockIconSvg),
      dsl4RuntimeTranslations,
      this.Scratch.translate?.language,
    );
  }

  hasAuthoringBlock(name: string) {
    const targets = (this.turboWarpHost.runtime as {targets?: unknown}).targets;
    return (
      Array.isArray(targets) &&
      targets.some((target) => {
        const blocks = (target as {blocks?: {_blocks?: Record<string, {opcode?: unknown}>}})?.blocks
          ?._blocks;
        return (
          !!blocks &&
          Object.values(blocks).some((block) => dsl4AuthoringBlockName(block?.opcode) === name)
        );
      })
    );
  }

  private localizedMenuSource: unknown;
  private localizedMenus: ReturnType<typeof createDsl4LocalizedBlockMenus> | undefined;

  private localizedBlockMenus() {
    const source = packagedRuntimeComponent({
      extensionStorage: (this.turboWarpHost.runtime as {extensionStorage?: unknown})
        .extensionStorage,
    } as RuntimeEntryPackagedProject)?.source?.text;
    if (!this.localizedMenus || source !== this.localizedMenuSource) {
      this.localizedMenuSource = source;
      this.localizedMenus = createDsl4LocalizedBlockMenus(source);
    }
    return this.localizedMenus;
  }

  sectionEnabledMenu() {
    const ja = this.titleLocale === 'ja';
    return [
      {text: ja ? '✅ オン' : '✅ on', value: 'on'},
      {text: ja ? '🚫 オフ' : '🚫 off', value: 'off'},
      ...Object.keys(
        collectDsl4BooleanConstantsFromTargets(
          (this.turboWarpHost.runtime as {targets?: unknown}).targets,
        ),
      )
        .sort()
        .map((name) => ({text: `📌 ${name}`, value: `${dsl4SectionConstantPrefix}${name}`})),
    ];
  }

  localizedScenesMenu() {
    const items = this.localizedBlockMenus().localizedScenes;
    return items.length ? items : [' '];
  }

  localizedLinesMenu() {
    const items = this.localizedBlockMenus().localizedLines;
    return items.length ? items : [' '];
  }

  localizedLabelsMenu() {
    const items = this.localizedBlockMenus().localizedLabels;
    return items.length ? items : [' '];
  }

  localizedVoiceAssetsMenu() {
    return [
      {text: this.titleLocale === 'ja' ? 'なし' : 'None', value: dsl4LocalizedNoVoice},
      ...this.localizedBlockMenus().localizedVoiceAssets.map((value) => ({text: value, value})),
    ];
  }

  /** The documents of this project, then the palette's default when it is not one of them. */
  private documentMenu(defaultText: string, list = true) {
    const {items} = createEmbeddedYamlDocumentMenu(
      list
        ? getProviderRegistry(this.Scratch.vm)
            .list()
            .filter((item) => item.reference.providerId === kamishibaiEmbeddedYamlProviderId)
        : [],
    );
    const value = encodeSourceDocumentReference(kamishibaiEmbeddedYamlReference);
    const documents = items.filter((item) => item.value !== '');
    return documents.some((item) => item.value === value)
      ? documents
      : [...documents, {text: defaultText, value}];
  }

  embeddedYamlDocumentsMenu() {
    return this.documentMenu(this.titleLocale === 'ja' ? '台本を選ぶ' : 'choose a story');
  }

  /** The settings of a block script belong to its story, so no document is offered there. */
  embeddedYamlSettingsDocumentsMenu() {
    return this.documentMenu(
      this.titleLocale === 'ja' ? '最初の台本' : 'first story',
      !this.hasAuthoringBlock('kamishibai'),
    );
  }

  embeddedYamlIncludeDocumentsMenu() {
    return createEmbeddedYamlDocumentMenu(
      getProviderRegistry(this.Scratch.vm)
        .list()
        .filter(
          (item) =>
            item.reference.providerId === kamishibaiEmbeddedYamlProviderId &&
            item.reference.documentId.startsWith('file:'),
        ),
    ).items;
  }

  embeddedYamlRoot() {
    return false;
  }

  embeddedYamlConfig() {
    return false;
  }

  embeddedYamlInclude() {
    return false;
  }

  embeddedYaml() {
    return false;
  }

  versionReporter() {
    return extensionVersion;
  }

  runtimeVersionReporter() {
    return extensionVersion;
  }

  runtimeVariableInvoker() {
    return this.shell?.runtimeHost ?? this.previewLiveReload;
  }

  runtimeVariableSnapshot() {
    if (!productionFeatureFlags.dsl4TurboWarpStateSurface) return null;
    return (
      (this.runtimeVariableInvoker()?.getRuntimeVariableSnapshot?.() as
        RuntimeEntryStateSnapshot | null | undefined) ?? null
    );
  }

  storyVariableReporter(args: ScratchBlockArguments) {
    const variables = this.runtimeVariableSnapshot()?.storyVariables;
    const name = String(args?.NAME ?? '');
    return variables && Object.hasOwn(variables, name) ? variables[name] : '';
  }

  storyVariableExists(args: ScratchBlockArguments) {
    const variables = this.runtimeVariableSnapshot()?.storyVariables;
    return Boolean(variables && Object.hasOwn(variables, String(args?.NAME ?? '')));
  }

  storyVariableType(args: ScratchBlockArguments) {
    const variables = this.runtimeVariableSnapshot()?.storyVariables;
    const name = String(args?.NAME ?? '');
    return variables && Object.hasOwn(variables, name) ? typeof variables[name] : 'unknown';
  }

  storyStatusReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.status ?? 'idle';
  }

  currentSceneIdReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['scene.id'] ?? '';
  }

  currentActionNumberReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['action.number'] ?? 0;
  }

  currentActionPathReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['action.path'] ?? '';
  }

  lastRuntimeErrorCodeReporter() {
    return this.runtimeVariableSnapshot()?.diagnostic?.code ?? '';
  }

  lastRuntimeErrorStoryPathReporter() {
    return this.runtimeVariableSnapshot()?.diagnostic?.storyPath ?? '';
  }

  posePhaseReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['pose.phase'] ?? 'inactive';
  }

  poseTargetReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['pose.target'] ?? '';
  }

  poseNameReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['pose.name'] ?? '';
  }

  poseStepNumberReporter() {
    return this.runtimeVariableSnapshot()?.runtime?.['pose.stepNumber'] ?? 0;
  }

  applicationStatusReporter() {
    return productionFeatureFlags.dsl4TurboWarpStateSurface ? this.status : 'ready';
  }

  canNavigateToPreviousAction() {
    if (!productionFeatureFlags.dsl4TurboWarpStateSurface) return false;
    const state = this.runtimeVariableInvoker()?.getState?.() as
      | Readonly<{
          historyEnabled?: boolean;
          history?: Readonly<{
            mode?: string;
            actionCursor?: number;
            actionEntries?: readonly unknown[];
          }>;
          runtime?: Readonly<{status?: string}>;
        }>
      | undefined;
    return Boolean(
      state?.historyEnabled &&
      typeof state.history?.actionCursor === 'number' &&
      state.history.actionCursor > 0,
    );
  }

  canNavigateToNextAction() {
    if (!productionFeatureFlags.dsl4TurboWarpStateSurface) return false;
    const state = this.runtimeVariableInvoker()?.getState?.() as
      | Readonly<{
          historyEnabled?: boolean;
          sceneAdvanceBlocked?: boolean;
          history?: Readonly<{
            mode?: string;
            actionCursor?: number;
            actionEntries?: readonly unknown[];
          }>;
          runtime?: Readonly<{status?: string}>;
        }>
      | undefined;
    if (state?.historyEnabled && state?.history?.mode === 'history') {
      return (
        typeof state.history.actionCursor === 'number' &&
        Array.isArray(state.history.actionEntries) &&
        state.history.actionCursor < state.history.actionEntries.length
      );
    }
    return state?.runtime?.status === 'running' && state.sceneAdvanceBlocked !== true;
  }

  statusReporter() {
    return this.status;
  }

  lastErrorReporter() {
    return this.lastError;
  }

  binaryBackingStatusReporter() {
    const backing = this.shell?.runtimeHost?.sessionBinaryBacking;
    return JSON.stringify({
      surface: this.binaryRuntimeSurface,
      backing: backing?.getState?.() ?? null,
    });
  }

  runtimeDiagnosticsReporter() {
    const runtimeHost = this.shell?.runtimeHost;
    return JSON.stringify({
      status: this.status,
      surface: this.binaryRuntimeSurface,
      runtime: runtimeHost?.getState?.().runtime ?? null,
      resources: runtimeHost?.diagnostics?.getState?.() ?? null,
      backing: runtimeHost?.sessionBinaryBacking?.getState?.() ?? null,
    });
  }

  setTextValue() {}

  projectStartup() {
    const runtime = this.turboWarpHost.runtime as {extensionStorage?: unknown} | undefined;
    return readDsl4ProjectStartup({extensionStorage: runtime?.extensionStorage});
  }

  startStory() {
    this.noteCameraChoice();
    return this.enqueue(
      () => this.restart({showTitle: false, forceStory: true, returnToTitle: false}),
      'direct-start',
    );
  }

  showTitle() {
    return this.enqueue(() => this.restart(), 'initialization');
  }

  closeTitle(_args?: ScratchBlockArguments, util?: {thread?: unknown}) {
    // A Stage click restarts its Scratch thread. The replacement must wait for the
    // same story so the VM keeps reporting the project as running.
    if (this.storyRun) return this.storyRun;
    // The VM runs a click's script on its next frame, which can come after the story that click
    // ended has returned to the title. That click was for the story, not for the title.
    const thread = util?.thread;
    if (typeof thread === 'object' && thread !== null && this.threadsBeforeTitle?.has(thread))
      return undefined;
    if (this.initialTitleStart) return this.initialTitleStart;
    this.noteCameraChoice();
    const pendingStart = this.pendingStart;
    if (!pendingStart || pendingStart.shell !== this.shell) {
      if (this.status === 'title') this.hideScratchTitle();
      if (this.status === 'ready') {
        // Only the restart belongs in the queue. The story itself runs on the promise this block
        // hands back, as it does below, so the stop button's teardown is never queued behind it.
        const prepared = this.enqueue(() => this.restart(), 'initial-title-close');
        this.initialTitleStart = (async () => {
          try {
            await prepared;
          } finally {
            this.initialTitleStart = null;
          }
          return this.pendingStart?.start();
        })();
        return this.initialTitleStart;
      }
      return undefined;
    }
    return pendingStart.start();
  }

  openOfficialWebsite() {
    if (this.shell?.titleElement) {
      this.shell.openOfficialWebsite();
      return;
    }
    const opener = globalThis.open;
    if (typeof opener === 'function') {
      opener(appShellCommon.about.officialWebsite.url, '_blank', 'noopener,noreferrer');
    }
  }

  toggleTitleLanguage() {
    this.refreshApplicationLocale();
  }

  refreshApplicationLocale() {
    const locale = applicationLocale(this.Scratch);
    if (locale === this.titleLocale) return;
    this.titleLocale = locale;
    this.playbackSettings?.setLocale(locale);
    const onTitle = this.status === 'title' || this.status === 'ready';
    if (onTitle) {
      this.titleControls?.show(locale);
      this.setAppScreenBackdrop('title', locale);
    }
  }

  actionInvoker(): RuntimeEntryActionInvoker {
    const invoker = this.shell?.runtimeHost ?? this.previewLiveReload;
    if (
      !invoker ||
      typeof invoker.invokeAction !== 'function' ||
      typeof invoker.rejectActionInvocation !== 'function'
    ) {
      const error = new Error('A running DSL 4.0 story is required for action blocks');
      Object.defineProperty(error, 'code', {value: 'K4-BLOCK-RUNTIME-INACTIVE'});
      throw error;
    }
    return invoker as RuntimeEntryActionInvoker;
  }

  /** The action block adapter compiles its schema definitions, so it is built on first use. */
  coreActionBlockAdapter() {
    this.coreActionBlockAdapterInstance ??= createDsl4TurboWarpCoreActionBlockAdapter(schema);
    return this.coreActionBlockAdapterInstance;
  }

  async invokeCoreActionBlock(command: string, args: ScratchBlockArguments) {
    let invoker;
    try {
      invoker = this.actionInvoker();
      const action = this.coreActionBlockAdapter().createAction(command, args);
      return await invoker.invokeAction(action);
    } catch (error) {
      if (invoker) {
        try {
          await invoker.rejectActionInvocation(error);
        } catch {
          // The original normalized block failure remains authoritative.
        }
      }
      this.reportFailure(error, `action-${command}`);
      return undefined;
    }
  }

  stage(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('stage', args);
  }

  bgm(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('bgm', args);
  }

  stopBgm(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('stopBgm', args);
  }

  audio(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('audio', args);
  }

  audioControl(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('audioControl', args);
  }

  video(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('video', args);
  }

  videoControl(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('videoControl', args);
  }

  setBgmVolume(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('setBgmVolume', args);
  }

  sound(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('sound', args);
  }

  wait(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('wait', args);
  }

  debugger(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('debugger', args);
  }

  broadcastMessageAndWait(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('broadcastMessageAndWait', args);
  }

  transition(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('transition', args);
  }

  presentationEffect(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('presentationEffect', args);
  }

  goto(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('goto', args);
  }

  branch(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('branch', args);
  }

  setVariable(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('setVariable', args);
  }

  changeVariable(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('changeVariable', args);
  }

  toggleVariable(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('toggleVariable', args);
  }

  keyInputToChangeScene(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('keyInputToChangeScene', args);
  }

  touchInputToChangeScene(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('touchInputToChangeScene', args);
  }

  poseInputToChangeScene(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('poseInputToChangeScene', args);
  }

  imageInputToChangeScene(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('imageInputToChangeScene', args);
  }

  choice(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('choice', args);
  }

  show(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('show', args);
  }

  hide(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('hide', args);
  }

  setTransparency(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('setTransparency', args);
  }

  moveTo(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('moveTo', args);
  }

  animate(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('animate', args);
  }

  narration(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('narration', args);
  }

  say(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('say', args);
  }

  think(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('think', args);
  }

  sayText(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('sayText', args);
  }

  thinkText(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('thinkText', args);
  }

  setSkin(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('setSkin', args);
  }

  setLayer(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('setLayer', args);
  }

  loop(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('loop', args);
  }

  setText(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('setText', args);
  }

  pose(args: ScratchBlockArguments) {
    return this.invokeCoreActionBlock('pose', args);
  }

  tmComputeOptions() {
    const compute = teachableMachineRuntime()
      .compute as unknown as TMCompositionOptions['compute'] & {getSelection(): unknown};
    return {
      compute,
      computeMode: this.computePreferences.getMode(),
      // Preview factories outlive a story generation; read the current preference at creation.
      createTMComposition: (options: TMCompositionOptions) => {
        const composition = createTMComposition({
          ...options,
          compute,
          computeMode: this.computePreferences.getMode(),
        });
        this.tmComposition = composition;
        this.applyRecognitionMirroring();
        return composition;
      },
    };
  }

  /**
   * The composition whose recognition input can be turned round, or null while no Teachable Machine
   * runtime in reach carries the block that does it — a work packaged against an extension older
   * than 4.5.0, or a page where no story has started yet.
   */
  recognitionMirroringPort(): {
    setRecognitionMirroring(mode: Dsl4RecognitionMirroring): void;
  } | null {
    const composition = this.tmComposition;
    if (!composition) return null;
    // A runtime older than 4.5.0 of the extension has no such method, so ask before declaring it.
    const setter = (composition as {setRecognitionMirroring?: unknown}).setRecognitionMirroring;
    return typeof setter === 'function'
      ? (composition as unknown as {setRecognitionMirroring(mode: Dsl4RecognitionMirroring): void})
      : null;
  }

  /** Hand the current choice to the live composition; a released one simply has nothing to tell. */
  applyRecognitionMirroring() {
    const port = this.recognitionMirroringPort();
    if (!port) return false;
    try {
      port.setRecognitionMirroring(this.recognitionMirroring);
      return true;
    } catch (error) {
      kamishibaiLog.warn('recognition-mirroring failed.', loggedError(error));
      return false;
    }
  }

  ensureComputeSettings() {
    if (this.computeSettings) return this.computeSettings;
    const document = globalThis.document;
    if (!document || Array.isArray(document.scripts) || !document.defaultView) return null;
    const stageControls =
      this.Scratch.gui?.stageControls ??
      getRuntimeControlsDock({
        document,
        locale: this.Scratch.translate?.language || globalThis.navigator?.language || 'en',
      }).stageControls;
    this.computeSettings = createDsl4ComputeSettings({
      document,
      stageControls,
      extensionId: bundleExtensionId,
      getLocale: () => this.titleLocale,
      preferences: this.computePreferences,
      getSelection: () => this.tmComputeOptions().compute.getSelection(),
      onClose() {},
      onApply: async (mode) => {
        // Restart owns disposal. Never switch the shared backend while old models still exist.
        this.computePreferences.setMode(mode);
        if (this.status === 'title') return;
        if (this.previewShell && this.previewHasCurrent) {
          await this.previewShell.restart('storyStart');
          return;
        }
        if (this.shell || this.selectedProject) {
          const {localization: previousLocalization, captions} = this.playbackFeatures();
          const previousCaptionMode = captions?.getMode();
          const project =
            this.selectedProject ??
            normalizeDsl4VmProjectSnapshot(
              JSON.parse(
                DSL4_AUTHORING_PROFILE
                  ? this.Scratch.vm.toJSON(undefined, {allowOptimization: false})
                  : this.Scratch.vm.toJSON(),
              ),
            );
          await this.stop('compute-mode-change');
          await this.enqueue(
            () =>
              this.restart({
                projectOverride: project,
                showTitle: false,
                forceStory: true,
                returnToTitle: this.storyReturnsToTitle,
                previousLocalization,
                previousCaptionMode,
              }),
            'compute-mode-change',
          );
        }
      },
    });
    return this.computeSettings;
  }

  /**
   * The Player has no Editor toolbar, so app-shell shows its Runtime controls Dock ("Tools") over
   * the page all the time. The playback settings are the entry point instead: they open the
   * Teachable Machine and camera panels the Dock would have, so the Dock itself stays hidden.
   */
  hideRuntimeDockInPlayer() {
    const document = globalThis.document;
    if (!document || Array.isArray(document.scripts) || this.Scratch.gui?.stageControls) return;
    if (document.querySelector?.('style[data-dsl4-hidden-runtime-dock]')) return;
    const style = document.createElement('style');
    style.dataset.dsl4HiddenRuntimeDock = 'true';
    style.textContent = '[data-runtime-controls-dock]{display:none!important}';
    (document.head ?? document.body)?.appendChild(style);
  }

  /** The Dock's camera entry, which Camera Source registers in players. */
  runtimeDockCameraButton() {
    const button = globalThis.document?.querySelector?.(
      '[data-runtime-controls-dock] [data-runtime-dock-control="camera"]',
    ) as HTMLButtonElement | null | undefined;
    return button && !button.hidden ? button : null;
  }

  canOpenPlaybackSettingsShortcut(
    target: EventTarget | null,
    context: 'title' | 'playback' = 'playback',
  ) {
    if (this.playbackSettings?.isOpen() || this.saveList?.isOpen()) return false;
    // A figure viewer owns Escape, even when a browser retargets the key to body.
    if (globalThis.document?.querySelector?.('dialog[data-dsl4-figure-viewer][open]')) return false;
    if (context === 'title' && !this.titleControls?.canOpenSettings()) return false;
    if (context === 'playback' && (this.status !== 'running' || !this.shell)) return false;
    const element = target as HTMLElement | null;
    // Leave the input to text fields, the editor, and panels with their own shortcuts.
    return !(
      element &&
      (element.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName) ||
        element.closest?.(
          '[data-dsl4-compute-settings], [data-camera-source-settings], [role="dialog"], dialog[open], [data-kamishibai-keymap-ignore]',
        ))
    );
  }

  /** Open playback settings before the story's keymap or the browser menu handles the input. */
  installPlaybackSettingsShortcut() {
    const document = globalThis.document;
    if (!document || Array.isArray(document.scripts)) return;
    // Capture at the window so the document and the stage see only unhandled shortcuts.
    const view = document.defaultView;
    if (!view || typeof view.addEventListener !== 'function') return;
    if (productionFeatureFlags.dsl4ShakePlaybackSettings) {
      const shake = createDsl4PlaybackShake({
        view,
        canOpen: () => this.canOpenPlaybackSettingsShortcut(document.activeElement),
        onShake: () => this.openPlaybackSettings('playback'),
      });
      this.playbackShake = shake;
      // TurboWarp clears and reuses the same runtime when another project is loaded.
      if (shake)
        this.turboWarpHost.onRuntimeEvent('RUNTIME_DISPOSED', () => shake.setPlaying(false));
    }
    view.addEventListener(
      'keydown',
      (event: KeyboardEvent) => {
        if (event.key !== 'Escape' && event.code !== 'Escape') return;
        if (event.repeat) return;
        const context = this.status === 'ready' || this.status === 'title' ? 'title' : 'playback';
        if (!this.canOpenPlaybackSettingsShortcut(event.target, context)) return;
        event.preventDefault();
        // The settings close on Esc from their own listener; this press only opens them.
        event.stopImmediatePropagation();
        if (context === 'title') void this.openTitlePlaybackSettings();
        else this.openPlaybackSettings(context);
      },
      true,
    );
    if (productionFeatureFlags.dsl4StageContextMenuSettings) {
      view.addEventListener(
        'contextmenu',
        (event: MouseEvent) => {
          if (event.button !== 2 || ('pointerType' in event && event.pointerType !== 'mouse'))
            return;
          const stage = this.Scratch.vm.renderer?.canvas;
          if (!stage || event.target !== stage) return;
          if (!this.canOpenPlaybackSettingsShortcut(event.target)) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          this.openPlaybackSettings('playback');
        },
        true,
      );
    }
  }

  ensurePlaybackSettings() {
    if (this.playbackSettings) return this.playbackSettings;
    const document = globalThis.document;
    if (!document || Array.isArray(document.scripts)) return null;
    try {
      this.playbackSettings = createDsl4PlaybackSettings({
        document,
        mount: resolveRuntimeMount(this.Scratch),
        preferences: this.playbackPreferences,
        onClose: (context) => this.closePlaybackSettings(context),
        onAbout: () => this.showScratchTitle(this.titleLocale, 'about'),
        ...(DSL4_AUTHORING_PROFILE
          ? {
              onOpenStoryFile: () => this.openStoryFile(),
              getBuildState: () => {
                if (!this.previewShell || !this.isDistributionBuildEnabled()) return null;
                const {enabled} = this.previewShell.getDistributionBuildState();
                return {
                  enabled: enabled === true,
                  busy: this.status === 'building',
                  status:
                    this.distributionBuildStatus ||
                    (enabled ? '' : appShellLocales[this.titleLocale].ui.buildUnavailable),
                };
              },
              onBuild: (profile: 'source' | 'compiled') =>
                this.buildDistributionSb3(profile).catch((error) =>
                  this.reportFailure(error, 'distribution-build'),
                ),
            }
          : {}),
        onReturnToTitle: () =>
          this.enqueue(
            () =>
              this.restart({
                previousLocalization: this.playbackFeatures().localization,
                previousCaptionMode: this.playbackFeatures().captions?.getMode(),
              }),
            'return-to-title',
          ),
        canOpenCamera: () => this.runtimeDockCameraButton() !== null,
        onOpenCamera: () => this.runtimeDockCameraButton()?.click(),
        onOpenRecognition: () => this.ensureComputeSettings()?.show(this.titleLocale),
        getRecognitionMirroring: () =>
          this.recognitionMirroringPort() ? this.recognitionMirroring : null,
        setRecognitionMirroring: (mode) => {
          const previous = this.recognitionMirroring;
          this.recognitionMirroring = mode;
          // Keep what the composition actually holds, so a refused change shows as refused.
          if (!this.applyRecognitionMirroring()) this.recognitionMirroring = previous;
        },
        onOpenSaveList: () => {
          const context = this.playbackSettings?.getContext();
          if (context) return this.openSaveList(context);
        },
        getKeymaps: () => this.shell?.runtimeHost.getKeymaps?.() ?? null,
        canOpenSaveList: () =>
          (this.status !== 'title' || typeof this.pendingStart?.startFromSave === 'function') &&
          this.currentSaveIdentity() !== null &&
          this.ensureSaveSlotStore() !== null,
        onError: (error) => kamishibaiLog.warn('playback settings failed.', loggedError(error)),
      });
    } catch (error) {
      kamishibaiLog.error('playback-settings failed.', loggedError(error));
      return null;
    }
    return this.playbackSettings;
  }

  /** What the settings can offer: the story's own answer once it is loaded. */
  playbackFeatures(): Dsl4PlaybackFeatures {
    const features = (this.shell?.runtimeHost ?? this.previewLiveReload)?.getPlaybackFeatures?.();
    if (features) return features;
    // Before a story is loaded only device settings are known to apply.
    return Object.freeze({
      bgm: true,
      effects: true,
      skip: false,
      skipDefault: false,
      recognition: this.computeSettings !== null,
    });
  }

  openPlaybackSettings(context: Dsl4PlaybackSettingsContext) {
    const settings = this.ensurePlaybackSettings();
    if (!settings || settings.getContext() === context) return;
    const features = this.playbackFeatures();
    // Keep the current speech running while settings are changed for the next cue.
    if (context === 'playback' && !features.localization && !features.captions)
      this.pauseForSettings();
    settings.show({features, locale: this.titleLocale, context});
  }

  openTitlePlaybackSettings() {
    if (this.status === 'title') return this.openPlaybackSettings('title');
    if (this.status !== 'ready') return;
    const stage = this.turboWarpHost.getStageTarget();
    if (!stage) return this.openPlaybackSettings('title');
    return this.enqueue(async () => {
      if (stage !== this.turboWarpHost.getStageTarget()) return;
      if (this.status === 'ready') {
        const project = this.readPackagedProject();
        await this.restart({projectOverride: project});
        (this.titleControls?.element as HTMLElement | undefined)
          ?.querySelector<HTMLButtonElement>('[data-dsl4-title-action="config"]')
          ?.focus();
      }
      if (this.status === 'ready' || this.status === 'title') this.openPlaybackSettings('title');
    }, 'title-settings');
  }

  /** Give the running story the person's own keys, as stored on this device. */
  applyKeyBindings() {
    const host = this.shell?.runtimeHost;
    if (typeof host?.setKeyBindings !== 'function') return;
    try {
      host.setKeyBindings(this.playbackPreferences.getKeyBindings());
    } catch (error) {
      kamishibaiLog.warn('the key settings could not be applied.', loggedError(error));
    }
  }

  /** Stop the story at an action boundary while the settings (or the saved games) are open. */
  pauseForSettings() {
    const shell = this.shell;
    const host = shell?.runtimeHost;
    if (!shell || typeof host?.quiesce !== 'function' || this.settingsPause) return;
    // Settings must not take ownership of an existing playback pause.
    if (
      productionFeatureFlags.dsl4PlaybackNavigationBoundaries &&
      host.getState?.().runtime?.status === 'paused'
    )
      return;
    this.settingsCandidateId += 1;
    const candidateId = this.settingsCandidateId;
    const paused = host.quiesce({candidateId}).then(
      () => true,
      (error: unknown) => {
        // A story that cannot stop here keeps playing behind the settings.
        kamishibaiLog.warn('playback could not pause for settings.', loggedError(error));
        return false;
      },
    );
    this.settingsPause = {shell, candidateId, paused};
  }

  async closePlaybackSettings(context: Dsl4PlaybackSettingsContext) {
    this.computeSettings?.hide();
    this.saveList?.hide();
    if (context !== 'playback') return;
    await this.playbackFeatures().refreshLocalizedLabels?.();
    const pause = this.settingsPause;
    this.settingsPause = null;
    if (!pause || !(await pause.paused) || this.shell !== pause.shell) return;
    await pause.shell.runtimeHost.resumeQuiesce?.(pause.candidateId);
  }

  /**
   * Hand the settings pause over to a save operation. A capture or restore pauses the story at
   * the same boundary itself and takes over the pending pause, so the settings must not resume
   * it later with their own, now stale, candidate.
   */
  async releaseSettingsPause(shell: RuntimeEntryAppShell) {
    const pause = this.settingsPause;
    this.settingsPause = null;
    if (pause && pause.shell === shell) await pause.paused;
  }

  ensureSaveSlotStore() {
    if (this.saveSlotStore !== undefined) return this.saveSlotStore;
    try {
      this.saveSlotStore = createDsl4SaveSlotStore();
    } catch (error) {
      // Without IndexedDB (or with it blocked) there is nowhere to keep a save.
      kamishibaiLog.warn('save slots are unavailable.', loggedError(error));
      this.saveSlotStore = null;
    }
    return this.saveSlotStore;
  }

  /** The identity saves of the current story carry, or null when it cannot be saved. */
  currentSaveIdentity() {
    const host = this.shell?.runtimeHost;
    if (!host || typeof host.getSaveIdentity !== 'function') return null;
    try {
      return host.getSaveIdentity() ?? null;
    } catch {
      return null;
    }
  }

  async readSceneProgress(shell: RuntimeEntryAppShell, slot: string) {
    if (!productionFeatureFlags.dsl4CompletedSceneNavigation) return null;
    const active = this.activeSceneProgress;
    if (active?.shell === shell && active.slot === slot) return active;
    const storyId = this.currentSaveIdentity()?.storyId ?? null;
    const completedSceneIds = new Set<string>();
    let sceneOrder: string[] = [];
    let lastVisits: readonly string[] = [];
    if (storyId) {
      try {
        const store = this.ensureSaveSlotStore();
        const progress = await store?.getSceneProgress(storyId, slot);
        for (const id of progress?.completedSceneIds ?? []) completedSceneIds.add(id);
        sceneOrder = [...(progress?.sceneOrder ?? [])];
        if (productionFeatureFlags.dsl4PlaybackNavigationBoundaries) {
          lastVisits = (await store?.getLastSceneVisits(storyId)) ?? [];
        }
      } catch (error) {
        kamishibaiLog.warn('completed scenes could not be read.', loggedError(error));
      }
    }
    return {shell, storyId, slot, completedSceneIds, sceneOrder, lastVisits};
  }

  recordLastSceneVisits(shell: RuntimeEntryAppShell, visits: readonly string[]) {
    const progress = this.activeSceneProgress;
    if (progress?.shell !== shell) return;
    progress.lastVisits = visits;
    const {storyId} = progress;
    if (storyId) {
      void Promise.resolve()
        .then(() => this.ensureSaveSlotStore()?.setLastSceneVisits(storyId, visits))
        .catch((error: unknown) =>
          kamishibaiLog.warn('the scene visits could not be saved.', loggedError(error)),
        );
    }
  }

  recordCompletedScene(shell: RuntimeEntryAppShell, sceneId: string) {
    const progress = this.activeSceneProgress;
    if (progress?.shell !== shell) return;
    progress.completedSceneIds.add(sceneId);
    progress.sceneOrder = appendDsl4SceneOrderList(progress.sceneOrder, sceneId);
    if (progress.storyId) {
      const {storyId, slot} = progress;
      // Keep in-memory progress even if this browser cannot write the save.
      void Promise.resolve()
        .then(() => this.ensureSaveSlotStore()?.markSceneCompleted(storyId, sceneId, slot))
        .catch((error: unknown) =>
          kamishibaiLog.warn('the completed scene could not be saved.', loggedError(error)),
        );
    }
  }

  playSceneAdvanceWarning() {
    const engine = (
      this.turboWarpHost.runtime as
        | {
            audioEngine?: {audioContext?: AudioContext; inputNode?: AudioNode};
          }
        | undefined
    )?.audioEngine;
    const audio = engine?.audioContext;
    const output = engine?.inputNode;
    const volume = this.playbackPreferences.getChannelFactor('effects');
    if (!audio || !output || !volume || audio.state === 'closed') return;
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.setValueAtTime(440, now);
    oscillator.frequency.exponentialRampToValueAtTime(300, now + 0.11);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume * 0.12, now + 0.01);
    gain.gain.linearRampToValueAtTime(0, now + 0.11);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(now);
    oscillator.stop(now + 0.11);
  }

  /**
   * The saves this story can play from, newest first. A save of another version of the story
   * (another source integrity) cannot be restored, so it is not offered.
   */
  async listSaveEntries(): Promise<ReadonlyArray<Dsl4SaveListEntry>> {
    const identity = this.currentSaveIdentity();
    const store = this.ensureSaveSlotStore();
    if (!identity || !store) return [];
    const saves = await store.list(identity.storyId);
    return saves
      .filter(({save}) => save.sourceIntegrity === identity.sourceIntegrity)
      .map(({slot, save, thumbnail}) => ({
        slot,
        savedAt: save.savedAt,
        sceneId: save.runtime.sceneId,
        actionIndex: save.runtime.actionIndex,
        finished: save.runtime.status === 'finished',
        thumbnail,
      }));
  }

  /**
   * A small JPEG of the stage canvas, for recognising a save in the list. It shows what the
   * renderer draws; DOM overlays such as speech bubbles and videos are not in the canvas. A stage
   * that cannot be pictured saves without one.
   */
  async captureStageThumbnail(): Promise<string | null> {
    const renderer = (this.Scratch.vm as {renderer?: unknown} | undefined)?.renderer as
      {requestSnapshot?(callback: (dataUrl: string) => void): void} | undefined;
    const document = globalThis.document;
    if (typeof renderer?.requestSnapshot !== 'function' || !document) return null;
    try {
      const snapshot = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Stage snapshot timed out')), 2000);
        renderer.requestSnapshot?.((dataUrl) => {
          clearTimeout(timer);
          resolve(dataUrl);
        });
      });
      const image = new Image();
      image.src = snapshot;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) return null;
      const width = 192;
      const height = Math.max(1, Math.round((width * image.naturalHeight) / image.naturalWidth));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.drawImage(image, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', 0.8);
    } catch (error) {
      kamishibaiLog.warn('the stage could not be pictured for a save.', loggedError(error));
      return null;
    }
  }

  async readSave(slot: string) {
    const identity = this.currentSaveIdentity();
    const store = this.ensureSaveSlotStore();
    if (!identity || !store) throw new Error('Saving is unavailable for this story.');
    const save = await store.get(identity.storyId, slot);
    if (!save) throw new Error('The save no longer exists.');
    // Loading a save returns the clear state to what it was when the save was written.
    if (productionFeatureFlags.dsl4CompletedSceneNavigation) {
      const progress = await store.getSaveSceneProgress(identity.storyId, slot);
      if (progress) {
        await store.restoreSceneProgress(identity.storyId, slot, progress);
        if (this.activeSceneProgress?.slot === slot) this.activeSceneProgress = null;
      }
    }
    return save;
  }

  /** On the title, offer the saved games (and "from the beginning") when this story has any. */
  async refreshTitleSaveOffer() {
    const generation = ++this.saveOfferGeneration;
    const shell = this.shell;
    const offered =
      shell !== null &&
      this.pendingStart?.shell === shell &&
      typeof this.pendingStart.startFromSave === 'function';
    let visible = false;
    if (offered) {
      try {
        visible = (await this.listSaveEntries()).length > 0;
      } catch (error) {
        kamishibaiLog.warn('saved games could not be read.', loggedError(error));
      }
    }
    if (generation !== this.saveOfferGeneration || this.shell !== shell) return;
    this.titleControls?.setSaveListVisible(visible && this.status === 'title');
  }

  ensureSaveList() {
    if (this.saveList) return this.saveList;
    const document = globalThis.document;
    if (!document || Array.isArray(document.scripts)) return null;
    try {
      this.saveList = createDsl4SaveList({
        document,
        mount: resolveRuntimeMount(this.Scratch),
        listSaves: () => this.listSaveEntries(),
        onLoad: (slot) => this.loadSave(slot),
        onDelete: (slot) => this.deleteSave(slot),
        onSave: () => this.saveCurrentStory(),
        canSave: () =>
          this.status === 'running' ||
          (this.status === 'title' &&
            this.shell?.runtimeHost.getState?.()?.runtime?.status === 'finished'),
        onExit: () => this.exitStory(),
        onClose: (context) => this.closeSaveList(context),
        onError: (error) => kamishibaiLog.warn('saved games failed.', loggedError(error)),
      });
    } catch (error) {
      kamishibaiLog.error('save-list failed.', loggedError(error));
      return null;
    }
    return this.saveList;
  }

  openSaveList(context: Dsl4SaveListContext) {
    const list = this.ensureSaveList();
    if (!list || list.isOpen()) return undefined;
    if (context === 'title' && this.status !== 'title') return undefined;
    if (context === 'playback' && (this.status !== 'running' || !this.shell)) return undefined;
    if (context === 'playback') this.pauseForSettings();
    return list.show({context, locale: this.titleLocale});
  }

  closeSaveList(context: Dsl4SaveListContext) {
    // From playback the settings stay open underneath; from the title the offer may have changed.
    if (context === 'title') void this.refreshTitleSaveOffer();
  }

  async deleteSave(slot: string) {
    const identity = this.currentSaveIdentity();
    const store = this.ensureSaveSlotStore();
    if (!identity || !store) throw new Error('Saving is unavailable for this story.');
    const active = this.activeSceneProgress;
    await store.delete(identity.storyId, slot);
    if (active?.storyId === identity.storyId && active.slot === slot) {
      const fallback = await this.readSceneProgress(active.shell, dsl4DefaultSaveSlot);
      if (this.activeSceneProgress === active) this.activeSceneProgress = fallback;
    }
  }

  /**
   * Save the point the story is paused at. The capture waits for a save point, records it, and
   * lets the story run on; the settings are still open, so the story is paused again for them.
   */
  async saveCurrentStory() {
    const shell = this.shell;
    const host = shell?.runtimeHost;
    const store = this.ensureSaveSlotStore();
    if (!shell || !host || typeof host.captureSave !== 'function' || !store)
      throw new Error('Saving is unavailable for this story.');
    await this.settingsPause?.paused;
    // Picture the stage while the story is still paused at the point being saved.
    const thumbnail = this.status === 'running' ? await this.captureStageThumbnail() : null;
    await this.releaseSettingsPause(shell);
    const progress = this.activeSceneProgress?.shell === shell ? this.activeSceneProgress : null;
    let save: unknown;
    try {
      save = await host.captureSave();
    } finally {
      if (this.shell === shell && this.playbackSettings?.getContext() === 'playback') {
        this.pauseForSettings();
      }
    }
    const savedOrder = (save as {runtime?: {sceneOrder?: {scenes?: unknown}}} | undefined)?.runtime
      ?.sceneOrder?.scenes;
    await store.put(newSaveSlotId(), save, {
      thumbnail,
      ...(progress ? {completedSceneIds: [...progress.completedSceneIds]} : {}),
      // The slot continues from the order this save holds.
      ...(Array.isArray(savedOrder) ? {sceneOrder: savedOrder as string[]} : {}),
    });
  }

  /**
   * Play from a save. On the title the story starts at the save point; while the story plays, the
   * save replaces the current point and the story continues from it.
   */
  async loadSave(slot: string) {
    if (this.status === 'title') this.playbackShake?.requestPermission();
    const shell = this.shell;
    const save = await this.readSave(slot);
    if (this.shell !== shell) return;
    if (this.status === 'title') {
      const pending = this.pendingStart;
      if (!pending || pending.shell !== this.shell || !pending.startFromSave)
        throw new Error('The story is not ready to start.');
      this.saveList?.hide();
      this.playbackSettings?.hide();
      this.noteCameraChoice();
      // The story runs on that promise until it ends; its failures go to the error indicator.
      this.startStoryOutsideOperations(() => pending.startFromSave?.(save, slot));
      return;
    }
    const host = shell?.runtimeHost;
    if (
      this.status !== 'running' ||
      !shell ||
      !host ||
      typeof host.restore !== 'function' ||
      typeof host.resumeFromSave !== 'function'
    )
      throw new Error('The story is not playing.');
    const progress = await this.readSceneProgress(shell, slot);
    if (this.shell !== shell) return;
    await this.releaseSettingsPause(shell);
    try {
      await host.restore(save);
    } catch (error) {
      // A rejected restore resumes the story where it was; keep it paused behind the settings.
      if (this.shell === shell && this.playbackSettings?.isOpen()) this.pauseForSettings();
      throw error;
    }
    if (this.shell !== shell) return;
    this.activeSceneProgress = progress;
    this.saveList?.hide();
    this.computeSettings?.hide();
    // Close without reporting: the restore already took over the pause the settings held.
    this.playbackSettings?.hide();
    const status = (host.getState?.() as {runtime?: {status?: unknown}} | undefined)?.runtime
      ?.status;
    if (status === 'paused') {
      // The running start keeps waiting, and settles when the restored story ends.
      void Promise.resolve(host.resumeFromSave()).catch((error: unknown) =>
        this.reportFailure(error, 'story-runtime'),
      );
    } else {
      // A save made at the end has nothing left to play: return to the title.
      this.exitRequestedShell = shell;
      host.stop?.('save-restore-finished');
    }
  }

  /** Stop the story and return to the title. */
  async exitStory() {
    const shell = this.shell;
    const host = shell?.runtimeHost;
    if (this.status !== 'running' || !shell || !host || typeof host.stop !== 'function')
      throw new Error('The story is not playing.');
    this.saveList?.hide();
    this.computeSettings?.hide();
    this.playbackSettings?.hide();
    // Stopping ends the paused generation, so nothing is left for the settings to resume.
    this.settingsPause = null;
    this.exitRequestedShell = shell;
    host.stop('user-exit');
  }

  ensureTitleControls() {
    if (this.titleControls) return this.titleControls;
    const document = globalThis.document;
    if (!document || Array.isArray(document.scripts)) return null;
    try {
      this.titleControls = createDsl4RuntimeTitleControls({
        document,
        mount: resolveRuntimeMount(this.Scratch),
        locales: {
          en: {
            website: 'Open Official Website',
            close: appShellLocales.en.ui.close,
            start: 'Start Kamishibai',
            config: 'Config',
          },
          ja: {
            website: '公式Webサイトを開く',
            close: appShellLocales.ja.ui.close,
            start: '紙芝居を始める',
            config: '設定',
          },
        },
        websiteIconUrl: officialWebsiteIcon,
        initialLocale: this.titleLocale,
        onWebsite: () => this.openOfficialWebsite(),
        onStart: () => this.closeTitle(),
        onClose: () => {
          this.showScratchTitle(this.titleLocale);
          this.openPlaybackSettings('title');
        },
        onConfig: () => this.openTitlePlaybackSettings(),
        onSaveList: () => this.openSaveList('title'),
        onError: (error) => this.reportFailure(error, 'title-controls'),
      });
    } catch (error) {
      kamishibaiLog.error('title-controls failed.', loggedError(error));
      return null;
    }
    return this.titleControls;
  }

  setTargetCostume(target: RuntimeEntryStageTarget | null | undefined, costumeName: string) {
    const costumes = target?.sprite?.costumes;
    const index = Array.isArray(costumes)
      ? costumes.findIndex((costume) => costume?.name === costumeName)
      : -1;
    if (index < 0 || typeof target?.setCostume !== 'function') {
      throw new Error(`The packaged title costume is unavailable: ${costumeName}`);
    }
    target.setCostume(index);
  }

  setStageCursor(cursor: string) {
    const canvas = this.Scratch?.vm?.renderer?.canvas;
    if (canvas?.style) canvas.style.cursor = cursor;
    const mount = resolveRuntimeMount(this.Scratch);
    if (mount?.style) mount.style.cursor = cursor;
  }

  hideAllDisplayTargets() {
    for (const target of this.turboWarpHost.spriteTargets() as RuntimeEntryStageTarget[]) {
      if (typeof target?.setVisible === 'function') target.setVisible(false);
    }
  }

  setAppScreenBackdrop(
    screen: Dsl4AppScreen,
    locale: RuntimeEntryLocale,
    {useCostumeFallback = true} = {},
  ) {
    // A screen shown now is no longer a start's held artwork.
    this.screenBackdropHold = null;
    const {extensionStorage} = this.turboWarpHost.runtime as {extensionStorage?: unknown};
    const url = readDsl4AppScreenBackdrop(extensionStorage, screen, locale);
    if (url) {
      const renderer = this.Scratch.vm.renderer;
      if (renderer) {
        this.appScreenBackdrop ??= createDsl4AppScreenBackdropSurface(renderer);
        this.appScreenBackdrop.show(screen, url);
      }
      return;
    }
    this.appScreenBackdrop?.hide();
    if (!useCostumeFallback) return;
    const stage = this.turboWarpHost.getStageTarget() as RuntimeEntryStageTarget | null;
    const name = screen === 'title' ? 'Title' : 'Menu';
    this.setTargetCostume(stage, locale === 'ja' ? name + 'Runtime' : name);
  }

  setScratchTitleBackdrop(locale: RuntimeEntryLocale) {
    this.setAppScreenBackdrop('title', locale);
  }

  showScratchTitle(locale: RuntimeEntryLocale, mode: Dsl4RuntimeTitleMode = 'launch') {
    this.previewShell?.setReloadVisible(false);
    this.shell?.hideTitle();
    this.setScratchTitleBackdrop(locale);
    const titleControls = this.ensureTitleControls();
    titleControls?.setStoryTitleScreen(
      (this.shell?.runtimeHost ?? this.previewLiveReload)?.getTitleScreen?.(),
    );
    titleControls?.show(locale, mode);
    void this.refreshTitleSaveOffer();
    this.ensureCameraPermissionGate(locale);
    this.setStageCursor('pointer');
  }

  async refreshReadyTitleScreen() {
    const controls = this.titleControls;
    if (!controls) return;
    controls.setStoryTitleScreen(
      readDsl4PackagedTitleScreen(this.frontend, this.packagedTitleProject()),
    );
    if (!this.hasAuthoringBlock('titleScreen') && !this.hasAuthoringBlock('recognition')) return;
    const stage = this.turboWarpHost.getStageTarget();
    try {
      const project = normalizeDsl4VmProjectSnapshot(JSON.parse(this.Scratch.vm.toJSON()));
      const title = await readDsl4EmbeddedBlockTitle(project, this.frontend, limits.maxSourceBytes);
      if (this.status === 'ready' && stage === this.turboWarpHost.getStageTarget()) {
        if (title.titleScreen !== undefined) controls.setStoryTitleScreen(title.titleScreen);
        this.blockStoryOffersCameraChoice = title.offersCameraChoice;
        if (title.offersCameraChoice) this.ensureCameraPermissionGate(this.titleLocale);
      }
    } catch {
      // Playback reports source errors with their block locations when it starts.
    }
  }

  /**
   * Offer the camera while the title is up, for a story that recognises poses.
   *
   * This is the only moment with both halves in hand: the person is looking at a title they have
   * to tap anyway, and `<usermedia>` needs a tap of its own to open the browser's prompt. By the
   * time the runtime host exists the title is gone, which is why the question is answered from
   * the packaged source here rather than from the parsed document later.
   *
   * It is attempted on every title and gives up quietly: the project may not be loaded yet on the
   * first one, and the next title tries again.
   */
  cameraControlsSource() {
    return readDsl4CameraControlsSource(this.turboWarpHost.runtime);
  }

  ensureStageCameraRotation() {
    if (!stageCameraRotationEnabledAtStartup) return;
    if (this.stageCameraRotation) {
      this.stageCameraRotation.sync();
    } else {
      this.stageCameraRotation = connectDsl4StageCameraRotation({
        runtime: this.turboWarpHost.runtime,
        canvas: this.Scratch.vm.renderer?.canvas as HTMLCanvasElement | null | undefined,
        onError: (error) => {
          kamishibaiLog.warn('stage camera rotation unavailable.', loggedError(error));
        },
      });
    }
  }

  disposeStageCameraRotation() {
    this.stageCameraRotation?.dispose();
    this.stageCameraRotation = null;
  }

  retryCameraPermissionGateAfterStack() {
    const generation = this.cameraTitleGeneration;
    queueMicrotask(() => {
      if (
        this.cameraTitleGeneration !== generation ||
        (this.status !== 'ready' && this.status !== 'title')
      )
        return;
      try {
        this.ensureCameraPermissionGate(this.titleLocale);
      } catch (error) {
        kamishibaiLog.warn('camera controls unavailable.', loggedError(error));
      }
    });
  }

  cameraPreviewControlOptions() {
    const source = this.cameraControlsSource();
    return {
      container: resolveRuntimeMount(this.Scratch),
      getPreviewRect: () => resolveCameraPreviewRect(this.Scratch),
      schedule: scheduleCameraPreviewControlFrame,
      labels: appShellCameraPreviewControlLabels[this.titleLocale],
      ...(source
        ? {
            createControls: (options: {
              port: unknown;
              labels: Readonly<Record<string, string>>;
              mirroring: string;
            }) => {
              const control = source.registerCameraControls!({
                port: options.port,
                mirroring: options.mirroring,
                owner: 'kamishibai-preview',
                cameraId: 'pose',
                locale: this.Scratch.translate?.language || this.titleLocale,
              });
              if (!control) throw new Error('Camera Source could not register preview controls');
              return control;
            },
          }
        : {}),
      onError: (error: unknown, context: Readonly<Record<string, string>>) => {
        kamishibaiLog.warn(
          `camera preview control ${context.operation} failed.`,
          loggedError(error),
        );
      },
    };
  }

  ensureCameraPermissionGate(locale: RuntimeEntryLocale) {
    if (!dsl4StandardProductionFeatureFlags.dsl4UserMediaPermissionGate) return;
    if (this.cameraControls) return;
    const document = globalThis.document;
    const mount = resolveRuntimeMount(this.Scratch);
    if (!document || !mount) return;
    if (this.offersCameraChoice()) {
      this.ensureCameraParticipationButton(locale, document, mount as Element);
      return;
    }
    if (!packagedStoryUsesPoseRecognition(this.frontend, this.packagedTitleProject())) return;
    this.ensureStageCameraRotation();
    const source = this.cameraControlsSource();
    if (source) {
      this.cameraControls = connectDsl4TitleCameraControls({
        source,
        locale: this.Scratch.translate?.language || locale,
        disposeFallback: () => this.disposeCameraPermissionGate(),
        onError: (error) => {
          kamishibaiLog.warn('camera controls unavailable.', loggedError(error));
        },
      });
      if (this.cameraControls) return;
    }
    if (this.cameraPermissionGate || !supportsDsl4UserMediaGate(globalThis)) return;
    const container = createCameraPermissionMount(document, mount as Element);
    this.cameraPermissionGate = createDsl4UserMediaGate({
      document,
      container,
      labels: appShellCameraPermissionLabels[locale],
      constraints: cameraPermissionConstraints,
      adopt: (stream: unknown) => this.cameraPermission.adopt(stream),
      onOutcome: (outcome: string, detail?: unknown) => {
        if (outcome === 'granted') return;
        // Declining is a choice, not a fault: the story runs, and recognition opens a camera for
        // itself when it needs one.
        // A cancel goes in as a plain entry, and only an error as a warning.
        const write = outcome === 'cancelled' ? kamishibaiLog.log : kamishibaiLog.warn;
        write(
          `camera permission ${outcome}.`,
          detail === undefined ? undefined : loggedError(detail),
        );
      },
    });
    this.cameraPermissionContainer = container;
  }

  /** Whether the story on the title can be played with or without a camera. */
  offersCameraChoice() {
    const prepared = this.shell?.runtimeHost ?? this.previewLiveReload;
    return (
      prepared?.offersCameraChoice?.() ??
      (this.blockStoryOffersCameraChoice ||
        packagedStoryOffersCameraChoice(this.frontend, this.packagedTitleProject()))
    );
  }

  ensureCameraParticipationButton(locale: RuntimeEntryLocale, document: Document, mount: Element) {
    if (this.cameraPermissionGate) return;
    this.ensureStageCameraRotation();
    // Each title asks again, so a camera left over from the last performance goes off here.
    this.cameraPermission.release();
    const container = createCameraPermissionMount(document, mount);
    // As wide as the Stage, so the button can take its size from it. Only the button takes clicks.
    Object.assign(container.style, {
      left: '0',
      right: '0',
      bottom: '1.5%',
      transform: 'none',
      display: 'block',
      containerType: 'inline-size',
      pointerEvents: 'none',
    });
    this.cameraPermissionGate = createDsl4CameraParticipationButton({
      document,
      container,
      labels: appShellCameraParticipationLabels[locale],
      openCamera: async () => {
        const {mediaDevices} = globalThis.navigator;
        if (typeof mediaDevices?.getUserMedia !== 'function') {
          throw new Error('This page cannot open a camera.');
        }
        return mediaDevices.getUserMedia({audio: false, ...cameraPermissionConstraints});
      },
      adopt: (stream) => this.cameraPermission.adopt(stream),
      release: () => this.cameraPermission.release(),
      onError: (error) => {
        kamishibaiLog.warn('camera participation unavailable.', loggedError(error));
      },
    });
    this.cameraPermissionContainer = container;
  }

  /**
   * Remember whether the camera is on as the viewer starts the story. Preparing the story closes
   * the title's camera, so by the time the run begins the camera itself no longer tells.
   */
  noteCameraChoice() {
    this.cameraChoice = readDsl4SharedPoseCameraRunning(this.turboWarpHost.runtime) === true;
  }

  packagedTitleProject() {
    // Read the small story component directly; serialising the VM would also copy every asset.
    const {extensionStorage} = this.turboWarpHost.runtime as {extensionStorage?: unknown};
    return {...createDsl4CameraProjectContext(this.turboWarpHost.targets()), extensionStorage};
  }

  readPackagedProject() {
    return normalizeDsl4VmProjectSnapshot(
      JSON.parse(
        // Editor diagnostics must refer to live block IDs, before TurboWarp's save optimization.
        DSL4_AUTHORING_PROFILE
          ? this.Scratch.vm.toJSON(undefined, {allowOptimization: false})
          : this.Scratch.vm.toJSON(),
      ),
    );
  }

  disposeCameraPermissionGate() {
    const gate = this.cameraPermissionGate;
    const container = this.cameraPermissionContainer;
    this.cameraPermissionGate = null;
    this.cameraPermissionContainer = null;
    gate?.dispose();
    container?.remove();
  }

  hideScratchTitle({keepBackdrop = false} = {}) {
    if (!keepBackdrop) {
      this.screenBackdropHold = null;
      this.appScreenBackdrop?.hide('title');
    }
    this.cameraTitleGeneration += 1;
    // A hidden title button keeps the focus it got from the click, and the story's keymap ignores
    // keys aimed at a button: Space would not advance the story the title just started.
    const focused = globalThis.document?.activeElement as HTMLElement | null | undefined;
    const titleElement = this.titleControls?.element as HTMLElement | undefined;
    if (focused && titleElement?.contains?.(focused)) focused.blur?.();
    this.titleControls?.hide();
    // The title is over, so the offer is too: asking from here on would ask over the story.
    this.disposeCameraPermissionGate();
    this.setStageCursor('auto');
  }

  /** Keep the title artwork up through a start; the token releases it. */
  holdScreenBackdrop() {
    const hold = {};
    this.screenBackdropHold = hold;
    return hold;
  }

  /** Whether a start is keeping the title artwork up. */
  isHoldingScreenBackdrop() {
    return this.screenBackdropHold !== null;
  }

  /** Take the held artwork away, if `hold` is still the start holding it. */
  releaseScreenBackdrop(hold: object | null) {
    if (hold === null || this.screenBackdropHold !== hold) return;
    this.screenBackdropHold = null;
    this.appScreenBackdrop?.hide();
  }

  enqueue(operation: () => unknown | Promise<unknown>, phase = 'operation') {
    this.operation = this.operation.then(operation, operation).catch((error: unknown) => {
      this.reportFailure(error, phase);
    });
    return this.operation;
  }

  /**
   * Begin a story without holding the operation queue for as long as the story lasts.
   *
   * `enqueue` serializes setup and teardown, and both the red stop button's teardown and the green
   * flag's restart are queued operations. A story awaited inside the queue therefore starves them
   * until it ends on its own: a replay, an opened story file and a
   * compute-mode change all left the stop button and the green flag dead that way. Starting a
   * story publishes `status`, hides the title and leaves only the run itself pending, so a caller
   * still observes a started story once this returns.
   */
  startStoryOutsideOperations(start: () => unknown) {
    const report = (error: unknown) => {
      if (this.status !== 'error') this.reportFailure(error, 'story-runtime');
    };
    try {
      void Promise.resolve(start()).catch(report);
    } catch (error) {
      report(error);
    }
  }

  /**
   * Offer `ending.next` to the host through the VM runtime event `KAMISHIBAI_NEXT_WORK`. A host
   * that can start another work calls `accept()` while handling the event, and later calls the
   * returned function only if the next work did not start. Resolves true while the host owns the
   * hand-off (this work is about to close) and false when this work should return to its title.
   */
  handOffToNextWork(next: string): Promise<boolean> {
    const runtime = this.Scratch.vm?.runtime as
      {emit?(name: string, payload: unknown): void} | undefined;
    if (typeof runtime?.emit !== 'function') return Promise.resolve(false);
    let failed: (() => void) | undefined;
    const failure = new Promise<void>((resolve) => {
      failed = resolve;
    });
    let accepted = false;
    try {
      runtime.emit('KAMISHIBAI_NEXT_WORK', {
        next,
        accept: () => {
          accepted = true;
          return () => failed?.();
        },
      });
    } catch {
      return Promise.resolve(false);
    }
    if (!accepted) return Promise.resolve(false);
    this.status = 'handoff';
    return failure.then(() => false);
  }

  reportFailure(failure: unknown, phase: string) {
    this.showFailure(failure, {phase});
    kamishibaiLog.error(`${phase} failed.`, loggedError(failure));
  }

  /** Only the editor has a workspace, so a viewer of the work is not told about its blocks. */
  async showUnusedBlocks(problems: readonly unknown[]) {
    if (!problems.length) return;
    const host = this.Scratch as unknown as Dsl4BlockErrorHost;
    const locale = this.titleLocale;
    const text = problems.map((problem) => describeDsl4UnusedBlocks(problem, locale)).join('\n\n');
    kamishibaiLog.warn('some blocks are not used.', text);
    const pending = this.pendingStart;
    const blocks = await host.gui?.getBlockly?.().catch(() => undefined);
    // Starting the story, or opening another one, makes the notice outdated.
    if (!blocks?.getMainWorkspace() || !pending || this.pendingStart !== pending) return;
    this.hideUnusedBlocks();
    const location = createDsl4BlockErrorLocation(host, problems[0]!, locale, blocks);
    const indicator = createDsl4RuntimeWarningIndicator({
      document: globalThis.document,
      mount: resolveRuntimeMount(this.Scratch),
    });
    this.unusedBlocksNotice = {indicator, location};
    indicator.show(
      {message: text},
      location?.canLocate
        ? {
            label: locale === 'ja' ? 'ブロックを見る' : 'Show the block',
            closeLabel: locale === 'ja' ? 'お知らせを閉じる' : 'Dismiss',
            run: () => void location.locate(() => this.unusedBlocksNotice?.location === location),
          }
        : undefined,
    );
  }

  hideUnusedBlocks() {
    const notice = this.unusedBlocksNotice;
    this.unusedBlocksNotice = null;
    notice?.location?.clearHighlight();
    notice?.indicator.dispose();
  }

  showSessionBackingWarning(warning: unknown) {
    const diagnostic = createDsl4SessionBackingWarningDiagnostic(warning, this.titleLocale);
    try {
      this.warningIndicator ??= createDsl4RuntimeWarningIndicator({
        document: globalThis.document,
        mount: resolveRuntimeMount(this.Scratch),
      });
      this.warningIndicator.show(diagnostic);
    } catch (indicatorError) {
      kamishibaiLog.error('warning indicator failed.', indicatorError);
    }
    kamishibaiLog.warn('session-binary-backing warning.', warning);
  }

  showSessionBackingFatal(failure: unknown) {
    const diagnostic = createDsl4SessionBackingFatalDiagnostic(failure, this.titleLocale);
    this.warningIndicator?.hide();
    this.reportFailure(diagnostic, 'session-binary-backing');
  }

  showFailure(failure: unknown, {returnToMenu = true, phase = ''} = {}) {
    this.previewShell?.setReloadVisible(false);
    const failureRecord = failure as RuntimeEntryFailureRecord | null | undefined;
    const message = String(failureRecord?.message ?? failure ?? 'DSL 4.0 story execution failed.');
    const code = typeof failureRecord?.code === 'string' ? failureRecord.code : '';
    const locale = this.titleLocale;
    const presentation = ++this.errorPresentation;
    const host = this.Scratch as unknown as Dsl4BlockErrorHost;
    this.blockErrorLocation?.clearHighlight();
    const details =
      typeof failure === 'object' && failure !== null ? (failure as Record<string, unknown>) : {};
    const failureContext =
      details.failureContext && typeof details.failureContext === 'object'
        ? (details.failureContext as Record<string, unknown>)
        : {causes: runtimeErrorCauses(failure)};
    const diagnostic = {...details, message, code, phase, failureContext};
    const located = this.runtimeBlockDiagnosticLocator?.(diagnostic) ?? diagnostic;
    this.blockErrorLocation = createDsl4BlockErrorLocation(host, located, locale);
    const title = isSourceDiagnostic(code)
      ? appShellLocales[locale].ui.invalidScript
      : runtimeErrorTitles[locale];
    this.status = 'error';
    this.lastError = message;
    this.hideScratchTitle();
    this.playbackSettings?.hide();
    this.sourceChooser?.hide();
    try {
      this.errorIndicator ??= createDsl4RuntimeErrorIndicator({
        document: globalThis.document,
        mount: resolveRuntimeMount(this.Scratch),
        initialLocale: locale,
        runtimeVersion: extensionVersion,
        locales: {
          en: {title: appShellLocales.en.ui.invalidScript},
          ja: {title: appShellLocales.ja.ui.invalidScript},
        },
        onReturnToMenu: () => {
          if (DSL4_AUTHORING_PROFILE && this.previewShell) this.showAuthoringTitle();
          else {
            // Leave a broken project alone until the viewer explicitly retries it.
            this.pendingStart = {shell: this.shell, start: () => this.startStory()};
            this.status = 'title';
            this.showScratchTitle(this.titleLocale);
          }
          this.errorPresentation += 1;
          this.blockErrorLocation?.clearHighlight();
          this.blockErrorLocation = null;
          const indicator = this.errorIndicator;
          this.errorIndicator = null;
          indicator?.dispose();
        },
        onLocateBlock: () => {
          const expected = this.errorPresentation;
          return (
            this.blockErrorLocation?.locate(() => expected === this.errorPresentation) ?? false
          );
        },
      });
      const render = () => {
        const location = this.blockErrorLocation;
        this.errorIndicator?.show(
          {...located, ...location, title},
          {returnToMenu, locateBlock: location?.canLocate === true},
        );
      };
      render();
      if (this.blockErrorLocation && host.gui?.getBlockly) {
        void host.gui
          .getBlockly()
          .then((blocks) => {
            if (presentation !== this.errorPresentation || this.status !== 'error') return;
            this.blockErrorLocation = createDsl4BlockErrorLocation(host, located, locale, blocks);
            render();
          })
          .catch(() => {
            // Keep the initial diagnostic if the editor's Blockly API is unavailable.
          });
      }
    } catch (indicatorError) {
      kamishibaiLog.error('error indicator failed.', indicatorError);
    }
  }

  async stop(reason: string, {keepScreenBackdrop = false} = {}) {
    this.hideUnusedBlocks();
    this.playbackShake?.setPlaying(false);
    this.computeSettings?.hide();
    // Stopping discards the paused generation, so closing the settings has nothing to resume.
    this.settingsPause = null;
    this.playbackSettings?.hide();
    this.saveList?.hide();
    this.exitRequestedShell = null;
    this.saveOfferGeneration += 1;
    this.titleControls?.setSaveListVisible(false);
    this.previewShell?.setReloadVisible(false);
    this.errorPresentation += 1;
    this.blockErrorLocation?.clearHighlight();
    this.blockErrorLocation = null;
    this.runtimeBlockDiagnosticLocator = null;
    this.pendingStart = null;
    this.fileInput?.remove?.();
    this.fileInput = null;
    // A replay keeps the title artwork up until the new story's first scene is set up.
    this.hideScratchTitle({keepBackdrop: keepScreenBackdrop});
    this.sourceChooser?.hide();
    const errorIndicator = this.errorIndicator;
    this.errorIndicator = null;
    errorIndicator?.dispose();
    const warningIndicator = this.warningIndicator;
    this.warningIndicator = null;
    warningIndicator?.dispose();
    const shell = this.shell;
    this.shell = null;
    this.storyRun = null;
    this.activeSceneProgress = null;
    this.binaryRuntimeSurface = null;
    this.disposeStageCameraRotation();
    // The page asked for this camera, so the page turns it off. Camera Source leaves the tracks of
    // an adopted stream alone, which is what keeps other readers alive while the story runs.
    this.cameraControls?.dispose();
    this.cameraControls = null;
    this.cameraPermission.release();
    this.previewNavigationSnackbar?.dispose();
    this.previewNavigationSnackbar = null;
    this.previewStoryCard?.clear();
    this.previewStoryCard = null;
    const previewShell = this.previewShell;
    const previewLiveReload = this.previewLiveReload;
    const previewDebugExecution = this.previewDebugExecution;
    const editorDebugSession = this.editorDebugSession;
    this.editorDebugSession = null;
    this.editorDebugExecution = null;
    this.previewShell = null;
    this.previewLiveReload = null;
    this.previewDebugExecution = null;
    this.previewGenerationComponents = null;
    this.previewHasCurrent = false;
    this.distributionBuildStatus = '';
    const failures = [];
    for (const dispose of [
      shell ? () => shell.dispose(reason) : null,
      previewShell ? () => previewShell.dispose() : null,
      previewLiveReload ? () => previewLiveReload.dispose() : null,
      previewDebugExecution ? () => previewDebugExecution.dispose() : null,
      editorDebugSession ? () => editorDebugSession.dispose() : null,
    ]) {
      if (!dispose) continue;
      try {
        await dispose();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) {
      throw new AggregateError(failures, 'DSL 4.0 runtime cleanup failed');
    }
    if (['running', 'starting', 'title', 'ending'].includes(this.status)) this.status = 'stopped';
  }

  async restart({
    projectOverride = null,
    showTitle = true,
    forceStory = false,
    returnToTitle = true,
    resume,
    previousLocalization,
    previousCaptionMode,
    keepScreenBackdrop = false,
  }: {
    projectOverride?: Readonly<Record<string, unknown>> | null;
    showTitle?: boolean;
    forceStory?: boolean;
    /** Go back to the title when the story ends. False leaves its last screen up. */
    returnToTitle?: boolean;
    resume?: {save: unknown; slot: string} | undefined;
    previousLocalization?: Dsl4PlaybackFeatures['localization'];
    previousCaptionMode?: Dsl4CaptionMode | undefined;
    /** Leave the title artwork up for the story about to start (a replay). */
    keepScreenBackdrop?: boolean;
  } = {}) {
    // A restart to the title puts the title artwork straight back, so stopping must not take the
    // artwork down meanwhile: the Stage would show the backdrop the work was saved with.
    await this.stop('project-restart', {keepScreenBackdrop: keepScreenBackdrop || showTitle});
    this.hideAllDisplayTargets();
    this.status = 'starting';
    this.lastError = '';
    this.storyReturnsToTitle = returnToTitle;

    const Scratch = this.Scratch;
    const turboWarpHost = this.turboWarpHost;
    let pointing = false;
    // Put the title backdrop back before preparing the new story, which may wait for assets or a URL.
    if (showTitle) this.setScratchTitleBackdrop(applicationLocale(Scratch));
    // A URL script is read again here, so playback never replays a cached remote copy.
    const sourceProject = await resolveKamishibaiDocumentSourceProject(
      (projectOverride ?? this.selectedProject ?? this.readPackagedProject()) as Record<
        string,
        unknown
      >,
      {
        // Playback uses the extension's own capability, which may expect its Scratch receiver.
        ...(typeof Scratch.fetch === 'function' ? {fetch: Scratch.fetch.bind(Scratch)} : {}),
        documentSourceEnabled: documentSourceEnabledAtStartup,
        replaceSource: (project, source) =>
          buildKamishibaiDocumentSourceProject(project, source, this.frontend),
      },
    );
    const unusedBlocks: unknown[] = [];
    const onUnusedBlocks = (problem: unknown) => void unusedBlocks.push(problem);
    assertKamishibaiDocumentSourceReady(sourceProject, {
      sourceFrontend: this.frontend,
      onUnusedBlocks,
    });
    const project = this.selectedProject
      ? sourceProject
      : await prepareDsl4EmbeddedBlockStoryProject(sourceProject, this.frontend, {
          ...limits,
          subtleCrypto: globalThis.crypto?.subtle,
          // The runtime host below allows the back commands, so a block story may use them.
          historyNavigationAvailable: productionFeatureFlags.dsl4CompletedSceneNavigation,
          onUnusedBlocks,
          onBlockSources: (sources) => {
            this.runtimeBlockDiagnosticLocator = createDsl4RuntimeBlockDiagnosticLocator(
              sources,
              this.Scratch as unknown as Dsl4BlockErrorHost,
            );
          },
        });
    const applicationMode =
      forceStory || this.selectedProject ? 'story' : packagedApplicationMode(project);
    this.titleLocale = applicationLocale(Scratch);
    if (applicationMode === 'menu') {
      if (!DSL4_AUTHORING_PROFILE) {
        throw new Error('The playback runtime cannot open a non-embedded authoring project.');
      }
      await this.initializeAuthoringTitle(project, {showTitle});
      return;
    }
    const loadRemoteAsset = createDsl4BrowserRemoteAssetLoader({
      maxBytes: limits.maxTotalAssetBytes,
    });
    let binaryRuntime = await createDsl4PackagedBinaryRuntimeBridge({
      project,
      sourceFrontend: this.frontend,
      ...limits,
      globalObject: globalThis,
      historyNavigationAvailable: productionFeatureFlags.dsl4CompletedSceneNavigation,
      localizedStoryEnabled: productionFeatureFlags.dsl4LocalizedStory,
      subtleCrypto: globalThis.crypto?.subtle,
    });
    let shell: RuntimeEntryAppShell;
    let naturallyFinished = false;
    let storyBackdropHold: object | null = null;
    const runStory = async (
      save?: unknown,
      slot = dsl4DefaultSaveSlot,
      position?: {sceneId: string; actionIndex: number},
    ) => {
      this.ensureStageCameraRotation();
      this.playbackShake?.requestPermission();
      this.pendingStart = null;
      this.hideUnusedBlocks();
      naturallyFinished = false;
      shell.hideTitle();
      // The title artwork stays until the first scene has set itself up (see onEvent).
      this.hideScratchTitle({keepBackdrop: true});
      storyBackdropHold = this.holdScreenBackdrop();
      this.status = 'starting';
      try {
        const progress = await this.readSceneProgress(shell, slot);
        if (this.shell !== shell) return;
        this.activeSceneProgress = progress;
        this.status = 'running';
        this.playbackShake?.setPlaying(true);
        const result = await shell.runtimeHost.start(
          save !== undefined
            ? {save}
            : position === undefined
              ? undefined
              : {
                  sceneId: position.sceneId,
                  actionIndex: position.actionIndex,
                  replayFromSceneStart: true,
                },
        );
        if (this.shell !== shell) return;
        if (result.status === 'failed') {
          if (this.status !== 'error') {
            this.reportFailure(
              result.diagnostic && typeof result.diagnostic === 'object'
                ? {...result.diagnostic, failureContext: result.failureContext}
                : (result.diagnostic ?? 'DSL 4.0 story execution failed.'),
              'story-runtime',
            );
          }
          return;
        }
        // Quitting from the saved games stops the story; return to the title without a card.
        const exited = result.status === 'stopped' && this.exitRequestedShell === shell;
        if (this.exitRequestedShell === shell) this.exitRequestedShell = null;
        if (result.status === 'finished' || exited) {
          this.playbackShake?.setPlaying(false);
          this.settingsPause = null;
          this.computeSettings?.hide();
          this.playbackSettings?.hide();
          this.saveList?.hide();
          this.status = 'ending';
          const ending =
            result.status === 'finished' && naturallyFinished
              ? shell.runtimeHost.getStoryEnding()
              : null;
          if (ending && !(await shell.showStoryEnding(ending, this.titleLocale))) return;
          if (this.shell !== shell) return;
          // A host that can start the next work takes over here and closes this one once the
          // next work has started. Without such a host, or if that start fails, go to the title.
          if (ending?.next && (await this.handOffToNextWork(ending.next))) return;
          if (this.shell !== shell) return;
          // A story started without the title menu keeps its last screen and reports 'finished'.
          // The green flag starts it again.
          if (result.status === 'finished' && !returnToTitle) {
            this.status = 'finished';
            return;
          }
          // Clear the stage but retain the finished session for saving and title settings.
          await shell.runtimeHost.prepareMenu();
          if (this.shell !== shell) return;
          const replay = async (resume?: {save: unknown; slot: string}) => {
            if (this.shell !== shell || this.status !== 'title') return;
            this.playbackShake?.requestPermission();
            this.pendingStart = null;
            this.hideScratchTitle({keepBackdrop: true});
            this.status = 'starting';
            await this.enqueue(() => {
              if (this.shell !== shell) return;
              const features = this.playbackFeatures();
              return this.restart({
                showTitle: false,
                forceStory: true,
                keepScreenBackdrop: true,
                resume,
                previousLocalization: features.localization,
                previousCaptionMode: features.captions?.getMode(),
              });
            }, 'story-replay');
            return this.storyRun;
          };
          this.pendingStart = {
            shell,
            start: () => replay(),
            startFromSave: (save, slot) => replay({save, slot}),
          };
          const {threads} = this.turboWarpHost.runtime as {threads?: unknown};
          this.threadsBeforeTitle = new WeakSet(
            Array.isArray(threads)
              ? threads.filter((item): item is object => typeof item === 'object' && item !== null)
              : [],
          );
          this.status = 'title';
          this.showScratchTitle(this.titleLocale);
          return;
        }
        this.status = result.status;
      } catch (error) {
        if (this.shell !== shell) return;
        if (this.status !== 'error') this.reportFailure(error, 'story-runtime');
      } finally {
        this.releaseScreenBackdrop(storyBackdropHold);
        if (this.shell === shell) this.playbackShake?.setPlaying(false);
      }
    };
    let started = false;
    const startRuntime = (
      save?: unknown,
      slot?: string,
      position?: {sceneId: string; actionIndex: number},
    ) => {
      if (started || this.shell !== shell) return;
      started = true;
      const completion = runStory(save, slot, position).finally(() => {
        if (this.storyRun === completion) this.storyRun = null;
      });
      this.storyRun = completion;
      return completion;
    };
    // Only the editor's authoring runtime pauses at `debugger`; a packaged run passes over it.
    const editorDebug =
      DSL4_AUTHORING_PROFILE && !binaryRuntime ? this.createEditorDebugExecution() : null;
    this.editorDebugSession = editorDebug;
    try {
      const shellCandidate = await createDsl4StandardAppShell({
        featureFlags: binaryRuntime
          ? {
              ...productionFeatureFlags,
              dsl4IndexedDBAssetSessionStore: binaryRuntime.sessionBackingEnabled,
            }
          : editorDebug
            ? {...productionFeatureFlags, dsl4EditorDebugger: true}
            : productionFeatureFlags,
        surface: binaryRuntime ? 'packager' : 'regularEditor',
        document: globalThis.document,
        mount: resolveRuntimeMount(Scratch),
        runtimeHostOptions: {
          runtimeVersion: extensionVersion,
          preferredStoryLanguages: readDsl4BrowserPreferredLanguages(globalThis.navigator),
          // Stories whose keymap goes back (history.previousAction and the other history
          // commands) run here too; before 4.0.40 only the Editor preview allowed them, and such a
          // story failed to start in a published work. The artifact still records whether its
          // keymap uses history, and a story without those commands runs as before.
          historyNavigationAvailable: productionFeatureFlags.dsl4CompletedSceneNavigation,
          historyLimits: dsl4PlaybackHistoryLimits,
          ...(editorDebug ? {debugExecution: editorDebug.coordinator} : {}),
          project,
          sourceFrontend: this.frontend,
          ...limits,
          ...(binaryRuntime
            ? {
                ...binaryRuntime.runtimeLimits,
                assetBundleFormat: binaryRuntime.assetBundleFormat,
                binaryEntryProvider: binaryRuntime.binaryEntryProvider,
                sessionBacking: binaryRuntime.sessionBacking,
                onSessionBackingWarning: (warning: unknown) =>
                  this.showSessionBackingWarning(warning),
                onSessionBackingFatalError: (failure: unknown) =>
                  this.showSessionBackingFatal(failure),
              }
            : {}),
          runtime: turboWarpHost.runtime,
          audioMixer: this.audioMixer,
          onEvent: (event: Readonly<Record<string, unknown>>) => {
            const positioned =
              event.type === 'action.start' || event.type === 'navigation.reposition';
            const point = positioned
              ? (event.details as {point?: unknown} | undefined)?.point
              : undefined;
            if (
              point !== undefined ||
              (pointing &&
                (positioned ||
                  [
                    'action.commit',
                    'action.cancel',
                    'scene.enter',
                    'runtime.stop',
                    'runtime.finish',
                    'runtime.fail',
                  ].includes(String(event.type))))
            ) {
              pointing = point !== undefined;
              const runtime = turboWarpHost.runtime as {emit?(name: string, data: unknown): void};
              runtime.emit?.(
                'KAMISHIBAI_GUIDE_POINT',
                pointing ? {path: event.actionPath, point} : null,
              );
            }
            if (dsl4RuntimeEventReleasesAppScreen(event)) {
              this.releaseScreenBackdrop(storyBackdropHold);
            }
            if (event.type === 'runtime.finish') {
              const details = event.details as {natural?: boolean} | undefined;
              naturallyFinished = details?.natural === true;
            }
          },
          ...(productionFeatureFlags.dsl4CompletedSceneNavigation
            ? {
                sceneProgress: {
                  hasCompleted: (sceneId: string) => {
                    const progress = this.activeSceneProgress;
                    return (
                      progress !== null &&
                      progress.shell === shell &&
                      progress.completedSceneIds.has(sceneId)
                    );
                  },
                  complete: (sceneId: string) => this.recordCompletedScene(shell, sceneId),
                  previousVisits: () => {
                    const progress = this.activeSceneProgress;
                    return progress?.shell === shell ? progress.lastVisits : [];
                  },
                  recordVisits: (visits: readonly string[]) =>
                    this.recordLastSceneVisits(shell, visits),
                  onBlocked: () => this.playSceneAdvanceWarning(),
                  sceneOrder: () => {
                    const progress = this.activeSceneProgress;
                    return progress !== null && progress.shell === shell
                      ? [...progress.sceneOrder]
                      : [];
                  },
                },
              }
            : {}),
          skipOverride: () => this.playbackPreferences.getSkipOverride(),
          readCameraParticipation: () => this.cameraChoice,
          onInputError(error: unknown, {command}: {command: string}) {
            kamishibaiLog.warn(`playback command ${command} failed.`, loggedError(error));
          },
          createHostPort: async ({runtimeHost}: {runtimeHost: unknown}) =>
            createDsl4TurboWarpTransitionPort({runtimeHost}),
          ...this.tmComputeOptions(),
          tmPoseRuntime: createDsl4ProjectTMRuntime({
            runtime: resolveBundledTMRuntime(),
            globalObject: globalThis,
            project,
          }),
          setLoading() {},
          loadRemoteAsset,
          subtleCrypto: globalThis.crypto?.subtle,
          // The renderer is the host's; the DOM around it is the shell's. Without these a story
          // that declares `preview.controls` is refused at startup, which is what happened to
          // every such story before 4.0.0-rc.18: the options existed only in tests.
          cameraPreviewControls: this.cameraPreviewControlOptions(),
          createObjectURL: (blob: Blob) => URL.createObjectURL(blob),
          revokeObjectURL: (url: string) => URL.revokeObjectURL(url),
        },
      });
      if (!shellCandidate.ok || !shellCandidate.runtimeHost) {
        const message = shellCandidate.diagnostics[0]?.message;
        throw Object.assign(
          new Error(
            message === undefined || message === null
              ? 'The packaged DSL 4.0 story is invalid.'
              : String(message),
          ),
          shellCandidate.diagnostics[0],
        );
      }
      shell = shellCandidate as RuntimeEntryAppShell;
      const features = shell.runtimeHost.getPlaybackFeatures?.();
      copyDsl4LocalizedPlaybackSelection(previousLocalization, features?.localization);
      if (previousCaptionMode !== undefined) features?.captions?.setMode(previousCaptionMode);
    } catch (error) {
      if (binaryRuntime) {
        try {
          await binaryRuntime.binaryEntryProvider.release();
        } catch (releaseError) {
          throw new AggregateError(
            [error, releaseError],
            'Packaged DSL 4.0 startup and entry source release failed',
          );
        } finally {
          binaryRuntime = null;
        }
      }
      throw error;
    }
    shell.runtimeHost.attach(globalThis.document);
    const stageCanvas = Scratch.vm.renderer?.canvas;
    if (
      stageCanvas &&
      (productionFeatureFlags.dsl4SpeechAdvanceTypewriter ||
        productionFeatureFlags.dsl4StageEdgeDoubleTap ||
        productionFeatureFlags.dsl4PlaybackNavigationBoundaries)
    ) {
      shell.runtimeHost.attachStagePointer?.(stageCanvas);
    }

    this.shell = shell;
    this.applyKeyBindings();
    this.binaryRuntimeSurface = binaryRuntime?.surface ?? null;
    // A direct link from the page's URL starts the story at its target, or refuses it on the title.
    const deepLinkLabel = takeInitialDeepLinkLabel();
    let deepLinkRefused = false;
    if (deepLinkLabel !== null && applicationMode === 'story') {
      const decision = await this.decideDeepLink(shell, deepLinkLabel);
      if (this.shell !== shell) return;
      if (decision.ok) {
        this.pendingStart = null;
        this.startStoryOutsideOperations(() =>
          startRuntime(undefined, dsl4DefaultSaveSlot, {
            sceneId: decision.sceneId,
            actionIndex: decision.actionIndex,
          }),
        );
        return;
      }
      deepLinkRefused = true;
    }
    const startAfterTitle = () => startRuntime(resume?.save, resume?.slot);
    if (showTitle) {
      this.pendingStart = {
        shell,
        start: startAfterTitle,
        startFromSave: (save: unknown, slot: string) => startRuntime(save, slot),
      };
      this.status = 'title';
      this.showScratchTitle(this.titleLocale);
    } else {
      this.startStoryOutsideOperations(startAfterTitle);
    }
    void this.showUnusedBlocks(unusedBlocks);
    if (deepLinkRefused) showDsl4DeepLinkRefusal(this.titleLocale);
  }

  /** Decide a direct link from the viewer's clear state on this slot and the story's stable ids. */
  async decideDeepLink(shell: RuntimeEntryAppShell, label: string) {
    const host = shell.runtimeHost;
    const targets = host.getDeepLinkTargets?.().targets ?? new Map();
    const progress = await this.readSceneProgress(shell, dsl4DefaultSaveSlot);
    const completed = progress?.completedSceneIds ?? new Set<string>();
    const visited = new Set<string>([
      ...(progress?.lastVisits ?? []),
      ...(progress?.sceneOrder ?? []),
      ...completed,
    ]);
    return resolveDsl4DeepLink({
      label,
      targets,
      unrestricted: host.getControlProfile?.() === 'tutorial',
      progress: {
        hasCompleted: (sceneId) => completed.has(sceneId),
        hasStarted: (sceneId) => visited.has(sceneId),
      },
    });
  }
}

export type {KamishibaiDsl4RuntimeExtension};

if (DSL4_AUTHORING_PROFILE) {
  installDsl4RuntimeAuthoringProfile(KamishibaiDsl4RuntimeExtension, {
    actionMacrosEnabled: productionFeatureFlags.dsl4ActionMacros,
    narrativeControlEnabled: productionFeatureFlags.dsl4NarrativeControl,
    localizedStoryEnabled: productionFeatureFlags.dsl4LocalizedStory,
    runtimeVersion: extensionVersion,
    playbackRuntime: DSL4_PLAYBACK_RUNTIME,
    limits,
    resolveRuntimeMount,
    resolveBundledTMRuntime,
    loggedError,
    log: kamishibaiLog,
    createRemoteAssetLoader: createDsl4BrowserRemoteAssetLoader as (options: object) => unknown,
    createProjectTMRuntime: createDsl4ProjectTMRuntime as unknown as (options: object) => unknown,
    createTransitionPort: createDsl4TurboWarpTransitionPort as unknown as (
      options: object,
    ) => Promise<unknown>,
  });
}

try {
  if (!Scratch?.extensions?.unsandboxed) {
    throw new Error('Kamishibai DSL 4.0 Runtime must run unsandboxed.');
  }
  teachableMachineRuntime();
  Scratch.extensions.register(new KamishibaiDsl4RuntimeExtension(Scratch));
} catch (error) {
  kamishibaiLog.error('extension-bootstrap failed.', loggedError(error));
  throw error;
}
