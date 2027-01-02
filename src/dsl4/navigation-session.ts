import {dsl4PlaybackCommands, normalizeDsl4PlaybackKeyBindings} from './playback-controls.js';
import {dsl4PlainTextFromContentRuns, normalizeDsl4ContentRuns} from './content-run.js';
import {evaluateDsl4TextInterpolation, isDsl4TextInterpolation} from './text-interpolation.js';
import {
  isPlaybackChoiceAction,
  isPlaybackTextAction,
  isPlaybackTextStop,
} from './playback-text-boundary.js';
import {createDsl4CaptionSelection} from './caption-mode.js';
import {resolveDsl4PlaybackFeatures} from './playback-features.js';
import {createDsl4SessionSavePort} from './session-save.js';
import type {Dsl4SaveIdentity, Dsl4SaveDataV1} from './save-data.js';
import type {Dsl4RestorePresentation} from './save-presentation.js';
import {createDsl4RetryableCleanup} from './retryable-cleanup.js';
import type {Dsl4RuntimePort} from './runtime-port.js';
import type {Dsl4AssetPreloadLifecycle} from './asset-preload-coordinator.js';
import {
  applyDsl4DefaultNavigationKeys,
  resolveDsl4ControlProfile,
} from './control-profile-resolver.js';
import {createDsl4ActionQuiesceResolver} from './action-quiesce.js';
import {createDsl4HistoryReducer} from './history-reducer.js';
import {appendDsl4SceneOrderList, isDsl4SceneOrderList} from './scene-order.js';
import {encodeDsl4StoryPathSegment} from './story-path.js';
import {createDsl4KamishibaiStructuredDataSession} from './kamishibai-structured-data.js';
import {createDsl4KeymapInputAdapter} from './keymap-input-adapter.js';
import {createDsl4LocalizedPlayback} from './localized-playback.js';
import type {Dsl4LocalizedStory} from './localized-story.js';
import {applyDsl4KeyBindings, type Dsl4KeyBindings} from './keymap-overrides.js';
import {createDsl4RuntimeController} from './runtime-controller.js';
import type {ActionContext, RuntimeEvent} from './runtime-controller.js';
import {deepFreeze, sourceOriginForStoryPath} from './story-document.js';

export type ResolvedControlProfile = Readonly<{
  ok: true;
  profile: string;
  keymap: Readonly<Record<string, string>>;
  canonicalKeymap: string;
  historyEnabled: boolean;
  diagnostics: ReadonlyArray<never>;
}>;

export type HistoryReducer = ReturnType<typeof createDsl4HistoryReducer>;

export type HistoryState = ReturnType<HistoryReducer['initialState']>;

export type RuntimeController = ReturnType<typeof createDsl4RuntimeController>;

export type SessionDiagnostic = ReturnType<typeof diagnostic>;

export interface Dsl4SceneProgress {
  hasCompleted(sceneId: string): boolean;
  complete(sceneId: string): void;
  onBlocked(): void;
  /**
   * The order in which this viewer finished scenes before the playback starts, oldest first. The
   * session appends what it finishes, keeps the order in saves and rewinds into it.
   */
  sceneOrder?(): readonly string[];
  previousVisits?(): readonly string[];
  recordVisits?(visits: readonly string[]): unknown;
}

const defaultHistoryLimits = Object.freeze({maxActionEntries: 4096, maxSceneVisits: 1024});

const sceneInputCommands = new Set([
  'branch',
  'choice',
  'keyInputToChangeScene',
  'touchInputToChangeScene',
  'poseInputToChangeScene',
  'imageInputToChangeScene',
]);

const forwardCommands = new Set([
  'navigation.nextAction',
  'navigation.nextScene',
  'history.nextScene',
  'rehearsal.skipPose',
  'rehearsal.skipAction',
  'rehearsal.skipScene',
]);

const inputMovement = new Map<string, 'forward' | 'back'>([
  ['playback.togglePause', 'forward'],
  ['navigation.nextAction', 'forward'],
  ['navigation.nextScene', 'forward'],
  ['history.nextScene', 'forward'],
  ['history.previousScene', 'back'],
  ['history.previousAction', 'back'],
  ['rehearsal.skipAction', 'forward'],
  ['rehearsal.skipScene', 'forward'],
]);
const textForwardCommands = new Set(['navigation.nextAction', 'rehearsal.skipAction']);
const sceneMovement = new Set([
  'navigation.nextScene',
  'history.nextScene',
  'history.previousScene',
  'rehearsal.skipScene',
]);

interface NavigationDebugExecution {
  beforeAction(
    action: Readonly<{
      command: string;
      sceneId: string;
      actionIndex: number;
      actionPath: string;
      signal: AbortSignal;
    }>,
  ): unknown;
  getState(): Readonly<{paused?: boolean}>;
}

interface NavigationInputArbitration {
  shouldDeferNavigationKey(context: Readonly<{code: string; historyPaused: boolean}>): boolean;
  arbitrateNavigationPointer(
    context: Readonly<{pointerType: string; historyPaused: boolean}>,
  ): 'allow' | 'defer' | 'suppress';
  cancelNavigationPointer(context: Readonly<{pointerType: string}>): unknown;
}

function diagnostic(
  storyDocument: Readonly<Record<string, unknown>>,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
) {
  const origin = sourceOriginForStoryPath(storyDocument);
  return deepFreeze({
    version: 1,
    code,
    severity: 'error',
    message,
    sourceId: origin.sourceId,
    range: origin.range,
    related: [],
    details,
  });
}

function creationFailure(
  storyDocument: Readonly<Record<string, unknown>>,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
) {
  return deepFreeze({ok: false, diagnostics: [diagnostic(storyDocument, code, message, details)]});
}

function historyFailure(result: unknown): {
  code: string;
  message: string;
  details: Record<string, unknown>;
} {
  return (result as {diagnostic: {code: string; message: string; details: Record<string, unknown>}})
    .diagnostic;
}

/**
 * Commands whose effect outlives the action and is not captured in a save: BGM keeps playing,
 * scene audio keeps its playbacks, setText leaves text drawn on an actor, loop keeps flipping
 * costumes, and a broadcast runs project scripts that may change anything. Restoring past one would
 * silently drop its effect, so the save needs a port that captures it. An author may mark a
 * broadcast `saveSafe` to declare that its scripts leave nothing to restore; restore never resends it.
 *
 * Speech, think bubbles, sounds and pose waits end with their action; a save taken during one
 * cancels and replays it (or waits for it to finish), so nothing of theirs is left to restore.
 */
const dsl4UncapturedEffectCommands = new Set(['bgm', 'audio', 'audioControl', 'setText', 'loop']);

function leavesUncapturedState(action: Readonly<Record<string, unknown>>) {
  if (action.handler === 'custom') return true;
  const command = String(action.command);
  // The author declares that the scripts this message starts leave nothing a save must restore.
  if (command === 'broadcastMessageAndWait')
    return (action.args as {saveSafe?: unknown} | undefined)?.saveSafe !== true;
  // A pose step's sound starts like BGM and keeps playing after the pose.
  if (command === 'pose') {
    const steps = (action.args as {steps?: unknown} | undefined)?.steps;
    return (
      !Array.isArray(steps) ||
      steps.some((step) => (step as {sound?: unknown} | null)?.sound !== undefined)
    );
  }
  // A choice with option labels draws them with setText, which a save does not capture.
  if (command === 'choice') {
    const options = (action.args as {options?: unknown} | undefined)?.options;
    return (
      typeof options === 'object' &&
      options !== null &&
      Object.values(options).some(
        (option) => (option as {label?: unknown} | null)?.label !== undefined,
      )
    );
  }
  return dsl4UncapturedEffectCommands.has(command);
}

export function createDsl4NavigationSession({
  storyDocument,
  controlProfile,
  historyNavigationAvailable = false,
  defaultNavigationKeysEnabled = false,
  stageEdgeDoubleTapEnabled = false,
  playbackNavigationBoundariesEnabled = false,
  playbackTextNavigationEnabled = false,
  historyLimits,
  port,
  debugExecution,
  skipOverride,
  sceneProgress,
  assetLifecycle,
  createAssetLifecycle,
  evaluateCondition,
  evaluateValue,
  onEvent,
  onInputError,
  structuredDataIntegrationEnabled = false,
  posePreviewMirroringEnabled = false,
  poseCyclesEnabled = true,
  cameraPreviewControlsEnabled = false,
  poseNavigationPolicyEnabled = false,
  speechAdvanceTypewriterEnabled = false,
  // Narration is on wherever its prerequisite, the speech-advance typewriter, is on.
  narrationEnabled = speechAdvanceTypewriterEnabled,
  turboWarpBubbleAdvancedPresentationEnabled = false,
  broadcastMessageAndWaitEnabled = false,
  crossfadeTransitionsEnabled = false,
  presentationEffectsEnabled = false,
  narrativeControlEnabled = false,
  localizedStoryEnabled = false,
  preferredStoryLanguages,
  inputArbitration,
  resolveActionQuiesceMode,
  actionRegistrySnapshot,
  quiesceTimeoutMs,
  saveIdentity,
  scheduleQuiesceTimeout,
}: {
  storyDocument: Readonly<Record<string, unknown>>;
  saveIdentity?: Dsl4SaveIdentity;
  controlProfile: string;
  historyNavigationAvailable?: boolean;
  defaultNavigationKeysEnabled?: boolean;
  stageEdgeDoubleTapEnabled?: boolean;
  playbackNavigationBoundariesEnabled?: boolean;
  playbackTextNavigationEnabled?: boolean;
  historyLimits?: {maxActionEntries: number; maxSceneVisits: number} | undefined;
  port: Dsl4RuntimePort;
  debugExecution?: NavigationDebugExecution | undefined;
  skipOverride?: (() => boolean | null) | undefined;
  sceneProgress?: Dsl4SceneProgress;
  assetLifecycle?: Dsl4AssetPreloadLifecycle;
  createAssetLifecycle?: () => Dsl4AssetPreloadLifecycle;
  evaluateCondition?: (
    expression: string,
    variables: Readonly<Record<string, string | number | boolean>>,
    context: Readonly<Record<string, unknown>>,
  ) => boolean | Promise<boolean>;
  evaluateValue?: (
    expression: string,
    variables: Readonly<Record<string, string | number | boolean>>,
    context: Readonly<Record<string, unknown>>,
  ) => unknown;
  onEvent?: (event: Readonly<Record<string, unknown>>) => void;
  onInputError?:
    ((error: unknown, context: Readonly<{command: string; code: string}>) => unknown) | undefined;
  structuredDataIntegrationEnabled?: boolean;
  posePreviewMirroringEnabled?: boolean;
  poseCyclesEnabled?: boolean;
  cameraPreviewControlsEnabled?: boolean;
  poseNavigationPolicyEnabled?: boolean;
  speechAdvanceTypewriterEnabled?: boolean;
  narrationEnabled?: boolean;
  turboWarpBubbleAdvancedPresentationEnabled?: boolean;
  broadcastMessageAndWaitEnabled?: boolean;
  crossfadeTransitionsEnabled?: boolean;
  presentationEffectsEnabled?: boolean;
  narrativeControlEnabled?: boolean;
  localizedStoryEnabled?: boolean;
  preferredStoryLanguages?: readonly string[] | undefined;
  inputArbitration?: unknown;
  resolveActionQuiesceMode?: (
    action: Readonly<Record<string, unknown>> | null,
  ) => 'finish-only' | 'cancel-replay-safe';
  actionRegistrySnapshot?: unknown;
  quiesceTimeoutMs?: number;
  scheduleQuiesceTimeout?: (callback: () => void, milliseconds: number) => () => void;
}) {
  if (
    sceneProgress !== undefined &&
    (!sceneProgress ||
      typeof sceneProgress.hasCompleted !== 'function' ||
      typeof sceneProgress.complete !== 'function' ||
      typeof sceneProgress.onBlocked !== 'function')
  ) {
    throw new TypeError('sceneProgress must provide hasCompleted, complete, and onBlocked');
  }
  if (typeof structuredDataIntegrationEnabled !== 'boolean') {
    throw new TypeError('structuredDataIntegrationEnabled must be boolean');
  }
  if (typeof posePreviewMirroringEnabled !== 'boolean') {
    throw new TypeError('posePreviewMirroringEnabled must be boolean');
  }
  if (typeof cameraPreviewControlsEnabled !== 'boolean') {
    throw new TypeError('cameraPreviewControlsEnabled must be boolean');
  }
  if (typeof poseNavigationPolicyEnabled !== 'boolean') {
    throw new TypeError('poseNavigationPolicyEnabled must be boolean');
  }
  if (typeof speechAdvanceTypewriterEnabled !== 'boolean') {
    throw new TypeError('speechAdvanceTypewriterEnabled must be boolean');
  }
  if (typeof turboWarpBubbleAdvancedPresentationEnabled !== 'boolean') {
    throw new TypeError('turboWarpBubbleAdvancedPresentationEnabled must be boolean');
  }
  if (turboWarpBubbleAdvancedPresentationEnabled && !speechAdvanceTypewriterEnabled) {
    throw new TypeError(
      'turboWarpBubbleAdvancedPresentationEnabled requires speechAdvanceTypewriterEnabled',
    );
  }
  if (typeof broadcastMessageAndWaitEnabled !== 'boolean') {
    throw new TypeError('broadcastMessageAndWaitEnabled must be boolean');
  }
  if (
    inputArbitration !== undefined &&
    (typeof inputArbitration !== 'object' ||
      inputArbitration === null ||
      typeof (inputArbitration as Record<string, unknown>).shouldDeferNavigationKey !==
        'function' ||
      typeof (inputArbitration as Record<string, unknown>).arbitrateNavigationPointer !==
        'function' ||
      typeof (inputArbitration as Record<string, unknown>).cancelNavigationPointer !== 'function')
  ) {
    throw new TypeError(
      'inputArbitration must provide key, pointer, and pointer cancellation arbitration',
    );
  }
  const arbitration = inputArbitration as NavigationInputArbitration | undefined;
  if (assetLifecycle !== undefined && createAssetLifecycle !== undefined) {
    throw new TypeError('Provide either assetLifecycle or createAssetLifecycle, not both');
  }
  if (createAssetLifecycle !== undefined && typeof createAssetLifecycle !== 'function') {
    throw new TypeError('createAssetLifecycle must be a function');
  }
  if (resolveActionQuiesceMode !== undefined && typeof resolveActionQuiesceMode !== 'function') {
    throw new TypeError('resolveActionQuiesceMode must be a function');
  }
  if (resolveActionQuiesceMode !== undefined && actionRegistrySnapshot !== undefined) {
    throw new TypeError('Provide resolveActionQuiesceMode or actionRegistrySnapshot, not both');
  }
  const actionQuiesceMode =
    resolveActionQuiesceMode ??
    createDsl4ActionQuiesceResolver(
      actionRegistrySnapshot === undefined ? undefined : {registrySnapshot: actionRegistrySnapshot},
    );
  const profileResult = resolveDsl4ControlProfile(storyDocument, controlProfile, {
    historyNavigationAvailable,
  });
  if (!profileResult.ok) return profileResult;
  const profile = profileResult as unknown as ResolvedControlProfile;
  const playbackKeymap = defaultNavigationKeysEnabled
    ? applyDsl4DefaultNavigationKeys(storyDocument, profile.profile, profile.keymap)
    : profile.keymap;
  const playbackCommands = new Set(
    defaultNavigationKeysEnabled ? dsl4PlaybackCommands : Object.values(playbackKeymap),
  );
  const historyEnabled =
    profile.historyEnabled ||
    (playbackNavigationBoundariesEnabled && playbackCommands.has('navigation.nextScene')) ||
    [...playbackCommands].some((command) => command.startsWith('history.'));
  const navigationHistoryLimits =
    historyLimits ?? (profile.historyEnabled ? undefined : defaultHistoryLimits);

  const localizedPlayback =
    localizedStoryEnabled && storyDocument.localization
      ? createDsl4LocalizedPlayback(
          storyDocument.localization as Dsl4LocalizedStory,
          preferredStoryLanguages,
        )
      : undefined;

  // Presentation the port owns, such as the pose guide, follows the same language selection.
  if (localizedPlayback && typeof port.bindLocalization === 'function')
    port.bindLocalization(localizedPlayback);

  const captionSelection = createDsl4CaptionSelection(storyDocument);
  let historyReducer: HistoryReducer | null = null;
  let historyState: HistoryState | null = null;
  const scenes = storyDocument.scenes as ReadonlyArray<Readonly<Record<string, unknown>>>;
  const textNavigationEnabled =
    playbackTextNavigationEnabled &&
    scenes.some(({actions}) =>
      (actions as readonly Readonly<Record<string, unknown>>[]).some(isPlaybackTextAction),
    );

  if (historyEnabled) {
    if (
      !navigationHistoryLimits ||
      !Number.isInteger(navigationHistoryLimits.maxActionEntries) ||
      navigationHistoryLimits.maxActionEntries < 1 ||
      !Number.isInteger(navigationHistoryLimits.maxSceneVisits) ||
      navigationHistoryLimits.maxSceneVisits < 1
    ) {
      return creationFailure(
        storyDocument,
        'K4-HISTORY-LIMIT-CONFIG-001',
        'History-enabled profiles require finite positive history limits',
      );
    }
    historyReducer = createDsl4HistoryReducer({
      ...navigationHistoryLimits,
      dropOldestOnLimit: !profile.historyEnabled,
      completedBoundaries: playbackNavigationBoundariesEnabled,
      ...(textNavigationEnabled
        ? {
            matchesPreviousText: (sceneId, actionIndex) => {
              const scene = scenes.find(({id}) => id === sceneId);
              const actions = scene?.actions as
                readonly Readonly<Record<string, unknown>>[] | undefined;
              return isPlaybackTextStop(actions, actionIndex);
            },
          }
        : {}),
    });
    historyState = historyReducer.initialState();
  }

  const resolvedAssetLifecycle = createAssetLifecycle ? createAssetLifecycle() : assetLifecycle;
  if (
    (createAssetLifecycle || resolvedAssetLifecycle !== undefined) &&
    (!resolvedAssetLifecycle ||
      typeof resolvedAssetLifecycle.prepare !== 'function' ||
      typeof resolvedAssetLifecycle.setLoading !== 'function' ||
      typeof resolvedAssetLifecycle.releaseAssets !== 'function' ||
      typeof resolvedAssetLifecycle.release !== 'function')
  ) {
    throw new TypeError(
      'asset lifecycle must provide prepare, setLoading, releaseAssets, and release methods',
    );
  }

  const saveHistoryReducer = createDsl4HistoryReducer(historyLimits ?? defaultHistoryLimits);
  let saveHistory = saveHistoryReducer.initialState();
  let saveHistoryError: unknown = null;
  let disposed = false;
  let sessionDiagnostic: SessionDiagnostic | null = null;
  let controller: RuntimeController;

  const presentations = new Map<number, Readonly<Record<string, unknown>>>();
  const maxPresentations =
    (navigationHistoryLimits?.maxActionEntries ?? 0) +
    (navigationHistoryLimits?.maxSceneVisits ?? 0);
  let presentationRestore: AbortController | null = null;
  let navigationOperation: Promise<unknown> | null = null;
  let pausedForNavigation = false;
  let previousVisits: readonly string[] = [];
  let currentVisits: readonly string[] = [];
  let visitsBeforeRewind: readonly string[] = [];
  const branchesSceneOrder =
    playbackNavigationBoundariesEnabled &&
    scenes.some((scene, index) =>
      (scene.actions as readonly Readonly<Record<string, unknown>>[]).some((action) => {
        const command = String(action.command);
        return (
          action.handler !== 'custom' &&
          (sceneInputCommands.has(command) ||
            (command === 'goto' &&
              (action.args as Readonly<{scene?: string}>).scene !== scenes[index + 1]?.id))
        );
      }),
    );

  function trackNavigation(operation: Promise<unknown>) {
    navigationOperation = operation;
    const clear = () => {
      if (navigationOperation === operation) navigationOperation = null;
    };
    void operation.then(clear, clear);
  }

  function rememberPresentation(event: Readonly<Record<string, unknown>>) {
    if (
      !playbackNavigationBoundariesEnabled ||
      typeof port.capturePresentationState !== 'function' ||
      typeof port.prepareRestorePresentation !== 'function'
    )
      return;
    try {
      const presented = port.capturePresentationState();
      if (typeof presented !== 'object' || presented === null || Array.isArray(presented)) return;
      presentations.set(Number(event.sequence), presented as Readonly<Record<string, unknown>>);
      if (presentations.size > maxPresentations) {
        const oldest = presentations.keys().next();
        if (!oldest.done) presentations.delete(oldest.value);
      }
    } catch {
      // A presentation snapshot is optional for a host and cannot stop live execution.
    }
  }

  // The finished-scene order of this viewer (see scene-order.ts). `listRewind` is set while
  // rewinding has gone past the oldest scene of the in-memory history into that order: `cursor` is
  // the order entry shown, and `saved` the in-memory history to return to.
  let sceneOrder: {scenes: string[]; historyStart: number} | null = null;
  let listRewind: {cursor: number; saved: HistoryState} | null = null;
  function loadSceneOrder() {
    listRewind = null;
    const loaded = sceneProgress?.sceneOrder?.();
    if (!isDsl4SceneOrderList(loaded)) {
      sceneOrder = sceneProgress?.sceneOrder ? {scenes: [], historyStart: 0} : null;
      return;
    }
    sceneOrder = {scenes: [...loaded], historyStart: loaded.length};
  }
  function recordSceneOrder(sceneId: string) {
    if (!sceneOrder) return;
    const scenes = appendDsl4SceneOrderList(sceneOrder.scenes, sceneId);
    const dropped = sceneOrder.scenes.length + 1 - scenes.length;
    sceneOrder = {scenes, historyStart: Math.max(0, sceneOrder.historyStart - dropped)};
  }

  function resetHistory() {
    saveHistory = saveHistoryReducer.initialState();
    saveHistoryError = null;
    if (historyReducer) historyState = historyReducer.initialState();
    presentationRestore?.abort();
    presentations.clear();
    const earlierVisits = sceneProgress?.previousVisits?.();
    previousVisits = isDsl4SceneOrderList(earlierVisits) ? [...earlierVisits] : [];
    currentVisits = [];
    visitsBeforeRewind = [];
    loadSceneOrder();
  }
  loadSceneOrder();

  function handleRuntimeEvent(event: RuntimeEvent & Readonly<Record<string, unknown>>) {
    if (playbackNavigationBoundariesEnabled) {
      if (
        (event.type === 'navigation.reposition' && event.details.transient !== true) ||
        event.type === 'navigation.pause'
      ) {
        pausedForNavigation = true;
      } else if (
        event.type === 'navigation.advanceScene' &&
        typeof event.details.paused === 'boolean'
      ) {
        pausedForNavigation = event.details.paused;
      } else if (
        [
          'runtime.start',
          'runtime.stop',
          'runtime.finish',
          'runtime.fail',
          'runtime.restore',
          'runtime.quiesce',
        ].includes(event.type) ||
        (event.type === 'runtime.resume' && event.details.transient !== true)
      ) {
        pausedForNavigation = false;
      }
    }
    if (
      playbackNavigationBoundariesEnabled &&
      event.type === 'scene.enter' &&
      typeof event.sceneId === 'string'
    ) {
      currentVisits = appendDsl4SceneOrderList(currentVisits, event.sceneId);
      try {
        sceneProgress?.recordVisits?.(currentVisits);
      } catch {
        // A progress observer cannot stop history recording.
      }
    }
    if (event.type === 'scene.enter' || event.type === 'action.commit') {
      const result = saveHistoryReducer.reduce(saveHistory, event);
      if (result.ok) saveHistory = result.state;
      else saveHistoryError = new TypeError('Checkpoint history limit or invariant violated');
    }
    if (
      historyReducer &&
      historyState &&
      (event.type === 'scene.enter' || event.type === 'action.commit')
    ) {
      const result = historyReducer.reduce(historyState, event);
      if (result.ok) {
        historyState = result.state;
        rememberPresentation(event);
      } else {
        const failure = historyFailure(result);
        sessionDiagnostic = diagnostic(
          storyDocument,
          failure.code,
          failure.message,
          failure.details,
        );
        controller?.stop('history-failure');
      }
    }
    onEvent?.(event);
  }

  const structuredDataIntegration = structuredDataIntegrationEnabled
    ? createDsl4KamishibaiStructuredDataSession({storyDocument})
    : null;
  try {
    controller = createDsl4RuntimeController({
      storyDocument,
      port,
      localizedPlayback,
      ...(captionSelection === undefined ? {} : {captionSelection}),
      ...(debugExecution === undefined ? {} : {debugExecution}),
      ...(skipOverride === undefined ? {} : {skipOverride}),
      ...(resolvedAssetLifecycle === undefined ? {} : {assetLifecycle: resolvedAssetLifecycle}),
      ...(evaluateCondition === undefined
        ? {}
        : {
            // The controller narrows the action context; the session holds the wider record type.
            evaluateCondition: evaluateCondition as unknown as (
              expression: string,
              variables: Readonly<Record<string, string | number | boolean>>,
              context: ActionContext,
            ) => boolean | Promise<boolean>,
          }),
      ...(evaluateValue === undefined
        ? {}
        : {
            evaluateValue: evaluateValue as unknown as (
              expression: string,
              variables: Readonly<Record<string, string | number | boolean>>,
              context: ActionContext,
            ) => unknown,
          }),
      onEvent: (event) =>
        handleRuntimeEvent(event as RuntimeEvent & Readonly<Record<string, unknown>>),
      ...(sceneProgress
        ? {
            onSceneCompleted: (sceneId: string) => {
              recordSceneOrder(sceneId);
              sceneProgress.complete(sceneId);
            },
          }
        : {}),
      ...(structuredDataIntegration
        ? {
            structuredDataIntegration,
            createRestoreStructuredDataIntegration: () =>
              createDsl4KamishibaiStructuredDataSession({storyDocument}),
          }
        : {}),
      posePreviewMirroringEnabled,
      poseCyclesEnabled,
      cameraPreviewControlsEnabled,
      poseNavigationPolicyEnabled,
      speechAdvanceTypewriterEnabled,
      narrationEnabled,
      turboWarpBubbleAdvancedPresentationEnabled,
      broadcastMessageAndWaitEnabled,
      crossfadeTransitionsEnabled,
      presentationEffectsEnabled,
      narrativeControlEnabled,
      ...(quiesceTimeoutMs === undefined ? {} : {quiesceTimeoutMs}),
      ...(scheduleQuiesceTimeout === undefined ? {} : {scheduleQuiesceTimeout}),
    });
  } catch (error) {
    structuredDataIntegration?.dispose();
    throw error;
  }

  // Tutorial authors opt into free navigation without granting credit for skipped work.
  const freeNavigation = controlProfile === 'tutorial';

  function sceneAdvanceBlocked(runtime = controller.getState()) {
    return (
      !freeNavigation &&
      sceneProgress !== undefined &&
      (runtime.status === 'running' || runtime.status === 'paused') &&
      typeof runtime.sceneId === 'string' &&
      !sceneProgress.hasCompleted(runtime.sceneId)
    );
  }

  // Standard playback maps the forward key to nextAction. While waiting for a pose it
  // advances one step, even on a first visit, without seeking to the next line of text.
  function isPoseStepForward(command: string) {
    return (
      defaultNavigationKeysEnabled &&
      command === 'navigation.nextAction' &&
      controller.isPoseNavigationAdvance(command)
    );
  }

  function blockedForwardCommand(command: string) {
    return (
      forwardCommands.has(command) &&
      !(
        (playbackNavigationBoundariesEnabled &&
          (command === 'navigation.nextAction' ||
            (textNavigationEnabled && textForwardCommands.has(command))) &&
          controller.getState().status === 'paused') ||
        (command === 'navigation.nextAction' && historyState?.mode === 'history')
      ) &&
      sceneAdvanceBlocked()
    );
  }

  function snapshot() {
    const runtime = controller.getState();
    return deepFreeze({
      controlProfile: profile.profile,
      keymap: profile.keymap,
      canonicalKeymap: profile.canonicalKeymap,
      historyEnabled,
      runtime,
      ...(sceneProgress ? {sceneAdvanceBlocked: sceneAdvanceBlocked(runtime)} : {}),
      history: historyState,
      diagnostic: sessionDiagnostic,
      disposed,
    });
  }

  function commandFailure(code: string, message: string) {
    return deepFreeze({
      ok: false,
      changed: false,
      state: snapshot(),
      diagnostics: [diagnostic(storyDocument, code, message)],
    });
  }

  /** Describe the runtime position a history command starts from, or null without one. */
  function historyCurrentPosition(state: Readonly<HistoryState>) {
    const runtime = controller.getState();
    if (typeof runtime.sceneId !== 'string' || !Number.isInteger(runtime.actionIndex)) return null;
    const actionIndex = Number(runtime.actionIndex);
    if (actionIndex < 0) return null;
    const actionPath = typeof runtime.actionPath === 'string' ? runtime.actionPath : null;
    const lastEntry = state.actionEntries.at(-1);
    const committed =
      lastEntry !== undefined &&
      lastEntry.visitId === state.currentVisitId &&
      lastEntry.actionPath === actionPath;
    return {
      sceneId: runtime.sceneId,
      actionIndex,
      actionPath,
      inProgress: runtime.status === 'running' && actionPath !== null && !committed,
    };
  }

  function displayedTextIndex(runtime: ReturnType<typeof controller.getState>) {
    if (runtime.status !== 'running') return undefined;
    const scene = scenes.find(({id}) => id === runtime.sceneId);
    const actions = scene?.actions as readonly Readonly<Record<string, unknown>>[] | undefined;
    if (!actions) return undefined;
    if (isPlaybackTextAction(actions[runtime.actionIndex])) return runtime.actionIndex;
    // A caption drawn by setText stays visible past the action, typically during a wait.
    const intervening = actions.slice(0, runtime.actionIndex + 1);
    const index = intervening.findLastIndex(isPlaybackTextAction);
    const caption = intervening[index];
    if (caption?.command !== 'setText') return undefined;
    const replaced = intervening
      .slice(index + 1)
      .some(
        (action) =>
          action.target === caption.target &&
          ['hide', 'show', 'setSkin', 'loop', 'setText'].includes(String(action.command)),
      );
    return replaced ? undefined : index;
  }

  function restoreBoundary(
    sceneId: string,
    actionIndex: number,
    command: string,
    showText = false,
  ) {
    const staleRun = controller.getRunPromise();
    controller.reposition(sceneId, {actionIndex, reason: command, textPreview: showText});
    if (
      !playbackNavigationBoundariesEnabled ||
      !historyState ||
      typeof port.prepareRestorePresentation !== 'function'
    ) {
      if (showText) trackNavigation(controller.previewRepositionedText());
      return;
    }
    const visit = historyState.sceneVisits[historyState.sceneVisitCursor];
    const prior = historyState.actionEntries[historyState.actionCursor - 1];
    const sequence =
      actionIndex > 0 && prior?.visitId === visit?.visitId
        ? prior?.committedSequence
        : visit?.enteredSequence;
    const presentation = presentations.get(Number(sequence));
    if (!presentation) {
      if (showText) trackNavigation(controller.previewRepositionedText());
      return;
    }
    const prepare = port.prepareRestorePresentation;
    const restore = new AbortController();
    presentationRestore = restore;
    trackNavigation(
      (async () => {
        let transaction: Dsl4RestorePresentation | undefined;
        let finalized = false;
        try {
          if (staleRun) await staleRun;
          if (restore.signal.aborted) return;
          await controller.prepareRepositionedScene(restore.signal);
          if (restore.signal.aborted) return;
          transaction = (await prepare(presentation, {
            signal: restore.signal,
            navigationPause: true,
          })) as Dsl4RestorePresentation;
          if (restore.signal.aborted) return;
          await transaction.commit();
          if (restore.signal.aborted) return;
          await transaction.finalize();
          finalized = true;
          if (!showText && actionIndex === 0 && !restore.signal.aborted) {
            controller.resetScenePresentation(command);
          }
          if (showText && !restore.signal.aborted) await controller.previewRepositionedText();
        } finally {
          if (presentationRestore === restore) presentationRestore = null;
          if (transaction && !finalized) await transaction.rollback();
        }
      })(),
    );
  }

  function resumeHistory() {
    if (!historyReducer || historyState?.mode !== 'history') return null;
    const result = historyReducer.reduce(historyState, {type: 'resume'});
    if (!result.ok) return historyFailure(result);
    historyState = result.state;
    if (
      (defaultNavigationKeysEnabled || playbackNavigationBoundariesEnabled) &&
      !saveHistoryError
    ) {
      saveHistory = historyState;
    }
    if (playbackNavigationBoundariesEnabled) {
      currentVisits = historyState.sceneVisits.map(({sceneId}) => String(sceneId));
      if (currentVisits.length) sceneProgress?.recordVisits?.(currentVisits);
    }
    if (listRewind && sceneOrder) {
      // Playing on from a scene of the order starts a new history at that entry.
      sceneOrder = {...sceneOrder, historyStart: listRewind.cursor};
      listRewind = null;
    }
    return null;
  }

  async function resumePlayback() {
    if (navigationOperation) await navigationOperation;
    if (disposed || persistence.isBusy() || controller.getState().status !== 'paused') return;
    const failure = resumeHistory();
    if (failure) throw new TypeError(failure.message);
    void controller.resume('navigation.resume');
  }

  function navigationSceneTarget(sceneId: string) {
    const sceneIndex = scenes.findIndex(({id}) => id === sceneId);
    if (sceneIndex < 0) return undefined;
    const visits = historyState?.sceneVisits
      .slice(0, historyState.sceneVisitCursor + 1)
      .map((visit) => String(visit.sceneId)) ?? [sceneId];
    if (branchesSceneOrder) {
      for (const order of [visitsBeforeRewind, previousVisits]) {
        const start = order.findIndex((_, index) =>
          visits.every((id, offset) => id === order[index + offset]),
        );
        const next = visits.length && start >= 0 ? order[start + visits.length] : undefined;
        if (sceneIndex === scenes.length - 1 && next === scenes[0]?.id) return undefined;
        if (scenes.some(({id}) => id === next)) return next;
      }
      return undefined;
    }
    return scenes[sceneIndex + 1]?.id as string | undefined;
  }

  function destinationText(
    sceneId: string,
    action: Readonly<Record<string, unknown>> | undefined,
    variables: unknown,
  ) {
    if (!action || !isPlaybackTextAction(action)) return undefined;
    const {labelId, lineId, text} = action.args as Readonly<Record<string, unknown>>;
    try {
      if (typeof lineId === 'string')
        return localizedPlayback?.resolveLine(sceneId, lineId).subtitle;
      if (typeof labelId === 'string') return localizedPlayback?.resolveLabel(sceneId, labelId);
      if (isDsl4TextInterpolation(text)) {
        const values = variables as Readonly<Record<string, unknown>>;
        return evaluateDsl4TextInterpolation(text, (name) => values[name], undefined, {
          locale: localizedPlayback?.getFormattingLocale(),
        });
      }
      return dsl4PlainTextFromContentRuns(normalizeDsl4ContentRuns(text));
    } catch {
      // The position remains available when the text cannot be resolved.
      return undefined;
    }
  }

  function dispatchInputCommand(command: string): unknown {
    if (navigationOperation) {
      return navigationOperation.then(
        () => dispatchInputCommand(command),
        () => dispatchInputCommand(command),
      );
    }
    const direction = inputMovement.get(command);
    const before = direction && onEvent ? controller.getState() : null;
    const beforeVisit = historyState?.currentVisitId;
    const result = dispatchCommand(command);
    // Dispatch may start an async move or restore its destination after this synchronous call.
    const operation = navigationOperation as Promise<unknown> | null;
    if (!direction || !before || !result.ok || !result.changed) return operation ?? result;

    const report = () => {
      const after = controller.getState();
      if (disposed || !after.sceneId || (after.status !== 'running' && after.status !== 'paused')) {
        return;
      }
      const changedScene =
        before.sceneId !== after.sceneId || beforeVisit !== historyState?.currentVisitId;
      const resumed =
        before.status === 'paused' &&
        after.status === 'running' &&
        (textForwardCommands.has(command) || command === 'playback.togglePause');
      const restarted =
        direction === 'back' && before.status === 'running' && after.status === 'paused';
      if (!changedScene && before.actionPath === after.actionPath && !resumed && !restarted) return;
      const sceneIndex = scenes.findIndex(({id}) => id === after.sceneId);
      const scene = scenes[sceneIndex];
      if (!scene) return;
      const actions = scene.actions as readonly Readonly<Record<string, unknown>>[];
      const action = actions[after.actionIndex];
      const textMovement =
        textNavigationEnabled &&
        (textForwardCommands.has(command) || command === 'history.previousAction') &&
        isPlaybackTextAction(action);
      const movement = textMovement
        ? 'action'
        : resumed
          ? 'resume'
          : changedScene
            ? 'scene'
            : sceneMovement.has(command)
              ? 'sceneStart'
              : restarted && before.actionPath === after.actionPath
                ? 'actionStart'
                : 'action';
      const text = textMovement
        ? destinationText(after.sceneId, action, after.variables)
        : undefined;
      try {
        onEvent?.(
          deepFreeze({
            type: 'navigation.input',
            sceneId: after.sceneId,
            actionPath: after.actionPath,
            details: {
              direction,
              movement,
              sceneNumber: sceneIndex + 1,
              actionNumber: after.actionIndex + 1,
              actionCommand: action?.command,
              ...(text ? {text} : {}),
            },
          }),
        );
      } catch {
        // Feedback cannot change how playback moves.
      }
    };
    // Edge double taps dispatch the same keyboard events and share this feedback path.
    if (operation)
      return operation.then((value) => {
        report();
        return value;
      });
    report();
    return result;
  }

  function dispatchCommand(command: string) {
    if (disposed) return commandFailure('K4-NAVIGATION-DISPOSED', 'Navigation session is disposed');
    if (persistence.isBusy()) return commandFailure('K4-SAVE-BUSY', 'A checkpoint is pending');
    if (navigationOperation) return commandFailure('K4-NAVIGATION-BUSY', 'Navigation is pending');
    if (!playbackCommands.has(command)) {
      return commandFailure(
        'K4-KEYMAP-COMMAND-INACTIVE',
        `Navigation command ${command} is not active in profile ${profile.profile}`,
      );
    }
    if (sessionDiagnostic) {
      return commandFailure(
        String(sessionDiagnostic.code),
        'Navigation session stopped after a history failure',
      );
    }

    if (isPoseStepForward(command)) {
      const changed = controller.canAdvance(command);
      if (changed) void controller.advance(command);
      return deepFreeze({ok: true, changed, state: snapshot(), diagnostics: []});
    }

    if (sceneProgress && blockedForwardCommand(command)) {
      try {
        sceneProgress.onBlocked();
      } catch {
        // Feedback cannot change the result of a blocked command.
      }
      return deepFreeze({ok: true, changed: false, state: snapshot(), diagnostics: []});
    }

    const runtime = controller.getState();
    const paused = runtime.status === 'paused';
    const unchanged = () =>
      deepFreeze({ok: true, changed: false, state: snapshot(), diagnostics: []});
    if (command === 'playback.togglePause') {
      if (paused) {
        const failure = resumeHistory();
        if (failure) return commandFailure(failure.code, failure.message);
        void controller.resume('navigation.resume');
      } else if (runtime.status === 'running') {
        const action = actionsByPath.get(String(runtime.actionPath)) ?? null;
        const mode = actionQuiesceMode(action);
        if (mode !== 'finish-only' && mode !== 'cancel-replay-safe')
          throw new TypeError('resolveActionQuiesceMode returned an invalid mode');
        trackNavigation(controller.pausePlayback(mode));
      } else {
        return unchanged();
      }
      return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
    }
    if (textNavigationEnabled && textForwardCommands.has(command)) {
      if (!paused && runtime.status !== 'running') return unchanged();
      if (!paused) {
        if (command === 'rehearsal.skipAction' && !controller.canRehearsalSkip(command))
          return unchanged();
        if (
          command === 'navigation.nextAction' &&
          poseNavigationPolicyEnabled &&
          !controller.canAdvance(command)
        )
          return unchanged();
      }
      const sceneIndex = scenes.findIndex(({id}) => id === runtime.sceneId);
      const actions = scenes[sceneIndex]?.actions as
        readonly Readonly<Record<string, unknown>>[] | undefined;
      if (!actions) return unchanged();
      const atChoice = isPlaybackChoiceAction(actions[runtime.actionIndex]);
      if (atChoice && !paused) return unchanged();
      const hasLaterText = actions.slice(runtime.actionIndex + 1).some(isPlaybackTextAction);
      const hasTextInAnotherScene =
        (sceneIndex < scenes.length - 1 ||
          navigationSceneTarget(String(runtime.sceneId)) !== undefined) &&
        scenes
          .slice(branchesSceneOrder ? 0 : sceneIndex + 1)
          .some(
            (scene) =>
              scene.id !== runtime.sceneId &&
              (scene.actions as readonly Readonly<Record<string, unknown>>[]).some(
                isPlaybackTextAction,
              ),
          );
      const hasTextDestination = !atChoice && (hasLaterText || hasTextInAnotherScene);
      if (!hasTextDestination) return unchanged();
      const failure = resumeHistory();
      if (failure) return commandFailure(failure.code, failure.message);
      trackNavigation(
        controller.fastForward(
          command,
          undefined,
          {
            canSkipScene: (sceneId) =>
              freeNavigation ||
              !sceneProgress ||
              (paused && sceneId === runtime.sceneId) ||
              sceneProgress.hasCompleted(sceneId),
          },
          paused,
        ),
      );
      return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
    }
    if (command === 'navigation.nextAction') {
      if (playbackNavigationBoundariesEnabled && paused) {
        const lastScene = scenes.at(-1);
        if (
          runtime.sceneId === lastScene?.id &&
          runtime.actionIndex >= (lastScene.actions as readonly unknown[]).length - 1
        )
          return unchanged();
        const failure = resumeHistory();
        if (failure) return commandFailure(failure.code, failure.message);
        trackNavigation(controller.fastForward(command, undefined, undefined, true));
      } else if (historyState?.mode === 'history') {
        const failure = resumeHistory();
        if (failure) return commandFailure(failure.code, failure.message);
        void controller.resume(command);
      } else {
        if (poseNavigationPolicyEnabled && !controller.canAdvance(command)) return unchanged();
        if (playbackNavigationBoundariesEnabled) {
          if (runtime.status !== 'running') return unchanged();
          const lastScene = scenes.at(-1);
          if (
            lastScene &&
            runtime.sceneId === lastScene.id &&
            runtime.actionIndex >= (lastScene.actions as readonly unknown[]).length - 1 &&
            navigationSceneTarget(String(runtime.sceneId)) === undefined
          )
            return unchanged();
          trackNavigation(controller.fastForward(command));
        } else {
          void controller.advance(command);
        }
      }
      return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
    }

    if (command === 'navigation.nextScene') {
      if (playbackNavigationBoundariesEnabled) {
        if ((!paused && runtime.status !== 'running') || typeof runtime.sceneId !== 'string')
          return unchanged();
        const target = navigationSceneTarget(runtime.sceneId);
        if (target === undefined) return unchanged();
        const failure = resumeHistory();
        if (failure) return commandFailure(failure.code, failure.message);
        trackNavigation(
          controller.fastForward(command, {sceneId: target, paused: paused && !freeNavigation}),
        );
        return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
      }
      if (defaultNavigationKeysEnabled && historyState?.mode === 'history') {
        command = 'history.nextScene';
      } else {
        void controller.advanceScene(command);
        return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
      }
    }

    if (
      command === 'rehearsal.skipPose' ||
      command === 'rehearsal.skipAction' ||
      command === 'rehearsal.skipScene'
    ) {
      if (!controller.canRehearsalSkip(command)) {
        return deepFreeze({ok: true, changed: false, state: snapshot(), diagnostics: []});
      }
      if (command === 'rehearsal.skipPose') {
        void controller.skipPose();
      } else if (playbackNavigationBoundariesEnabled) {
        if (command === 'rehearsal.skipAction') {
          trackNavigation(controller.fastForward(command));
        } else {
          if (typeof runtime.sceneId !== 'string') return unchanged();
          const target = navigationSceneTarget(runtime.sceneId);
          if (branchesSceneOrder && target === undefined) return unchanged();
          trackNavigation(
            controller.fastForward(command, {sceneId: target ?? null, paused: false}),
          );
        }
      } else if (command === 'rehearsal.skipAction') {
        void controller.skipAction();
      } else {
        void controller.skipScene();
      }
      return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
    }

    if (!historyReducer || !historyState) {
      return commandFailure(
        'K4-HISTORY-DISABLED',
        'History navigation is disabled for the selected profile',
      );
    }
    if (listRewind) return rewindInSceneOrder(command);
    const result = historyReducer.reduce(historyState, {
      type: command,
      current: historyCurrentPosition(historyState),
      previousSceneFromAnywhere: freeNavigation,
      ...(textNavigationEnabled && command === 'history.previousAction'
        ? {displayedTextIndex: displayedTextIndex(runtime)}
        : {}),
    });
    if (!result.ok) {
      const failure = historyFailure(result);
      return commandFailure(failure.code, failure.message);
    }
    const oldestVisit = historyState.sceneVisits[0];
    if (
      command === 'history.previousScene' &&
      !result.changed &&
      sceneOrder &&
      sceneOrder.historyStart > 0 &&
      oldestVisit &&
      oldestVisit.sceneId !== scenes[0]?.id
    ) {
      // A playback started partway through the story can still rewind into saved progress.
      listRewind = {cursor: sceneOrder.historyStart, saved: historyState};
      return rewindInSceneOrder(command);
    }
    if (
      playbackNavigationBoundariesEnabled &&
      historyState.mode === 'live' &&
      result.changed &&
      result.destination
    )
      visitsBeforeRewind = currentVisits;
    historyState = result.state;
    if (!result.changed || !result.destination) {
      return deepFreeze({ok: true, changed: false, state: snapshot(), diagnostics: []});
    }
    restoreBoundary(
      result.destination.sceneId,
      result.destination.actionIndex,
      command,
      textNavigationEnabled && command === 'history.previousAction',
    );
    // A tutorial opens on the destination's first prompt, after its scene setup has run.
    if (freeNavigation && command === 'history.previousScene') void resumePlayback();
    return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
  }

  /**
   * Move between scenes of the finished-scene order while `listRewind` is set. previousScene goes
   * to the entry before; nextScene goes to the entry after, and back into the in-memory history
   * past the last one. Entries whose scene is not in this story are passed over.
   */
  function rewindInSceneOrder(command: string) {
    const unchanged = () =>
      deepFreeze({ok: true, changed: false, state: snapshot(), diagnostics: []});
    if (!listRewind || !sceneOrder || !historyReducer || !historyState) return unchanged();
    if (command === 'history.previousAction') return unchanged();
    const known = new Set(scenes.map(({id}) => String(id)));
    const step = command === 'history.previousScene' ? -1 : 1;
    if (
      step === -1 &&
      listRewind.cursor < sceneOrder.historyStart &&
      sceneOrder.scenes[listRewind.cursor] === scenes[0]?.id
    )
      return unchanged();
    let cursor = listRewind.cursor + step;
    while (
      cursor >= 0 &&
      cursor < sceneOrder.historyStart &&
      !known.has(sceneOrder.scenes[cursor]!)
    )
      cursor += step;
    if (cursor < 0) {
      // Before the oldest entry there is nothing to go to; staying on a fresh entry is a no-op.
      if (listRewind.cursor >= sceneOrder.historyStart) listRewind = null;
      return unchanged();
    }
    if (cursor >= sceneOrder.historyStart) {
      // Back to the oldest scene of the in-memory history, at its start.
      const saved = listRewind.saved;
      listRewind = null;
      const visit = saved.sceneVisits[0];
      if (!visit) {
        historyState = saved;
        return unchanged();
      }
      historyState = deepFreeze({
        ...saved,
        mode: 'history',
        sceneVisitCursor: 0,
        actionCursor: Number(visit.firstActionHistoryIndex),
        currentVisitId: Number(visit.visitId),
      }) as HistoryState;
      restoreBoundary(String(visit.sceneId), 0, command);
      return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
    }
    const sceneId = sceneOrder.scenes[cursor]!;
    // A history of the one entry shown, paused at its start, so nextAction resumes from it as it
    // does for a scene of the in-memory history.
    const sequence = Math.max(0, listRewind.saved.lastSequence);
    const entered = historyReducer.reduce(historyReducer.initialState(), {
      type: 'scene.enter',
      sceneId,
      storyPath: `/scenes/${encodeDsl4StoryPathSegment(sceneId)}`,
      sequence,
    });
    const paused =
      entered.ok &&
      historyReducer.reduce(entered.state, {
        type: 'history.previousScene',
        current: {sceneId, actionIndex: 0, actionPath: null, inProgress: true},
      });
    if (!paused || !paused.ok) {
      const failure = historyFailure(paused || entered);
      return commandFailure(failure.code, failure.message);
    }
    historyState = paused.state;
    listRewind = {...listRewind, cursor};
    // Finished-scene records from an earlier session carry locations, not presentation snapshots.
    controller.reposition(sceneId, {actionIndex: 0, reason: command});
    return deepFreeze({ok: true, changed: true, state: snapshot(), diagnostics: []});
  }

  const inputAdapter = createDsl4KeymapInputAdapter({
    keymap: playbackKeymap,
    dispatchCommand: dispatchInputCommand,
    edgeDoubleTapEnabled: stageEdgeDoubleTapEnabled,
    ...(arbitration
      ? {
          shouldDeferKey({code}) {
            return arbitration.shouldDeferNavigationKey({
              code,
              historyPaused: historyState?.mode === 'history',
            });
          },
        }
      : {}),
    ...(speechAdvanceTypewriterEnabled || playbackNavigationBoundariesEnabled
      ? {
          consumePointer({pointerType}) {
            if (persistence.isBusy()) return false;
            if (pausedForNavigation && controller.getState().status === 'paused') {
              // Edge double taps dispatch their navigation key before this single-tap handler.
              void resumePlayback()
                .catch((error: unknown) =>
                  onInputError?.(error, {
                    command: 'navigation.resume',
                    code: `Pointer:${pointerType}`,
                  }),
                )
                .catch(() => {});
              return true;
            }
            return (
              speechAdvanceTypewriterEnabled &&
              controller.consumeAdvanceInput({kind: 'pointer', pointerType})
            );
          },
        }
      : {}),
    ...(speechAdvanceTypewriterEnabled
      ? {
          consumeAnyKey({code}): boolean {
            if (persistence.isBusy()) return false;
            // Mapped forward shortcuts use the playback policy. Other keys can answer a story prompt.
            const command = inputAdapter.getKeymap()[code];
            if (
              command !== undefined &&
              (command === 'playback.togglePause' ||
                (sceneProgress && forwardCommands.has(command)) ||
                (textNavigationEnabled &&
                  (textForwardCommands.has(command) || command === 'history.previousAction')) ||
                (defaultNavigationKeysEnabled &&
                  (command.startsWith('history.') || command === 'navigation.nextScene')))
            )
              return false;
            return controller.consumeAdvanceInput({kind: 'key', code});
          },
          ...(arbitration
            ? {
                arbitratePointer({pointerType}) {
                  return arbitration.arbitrateNavigationPointer({
                    pointerType,
                    historyPaused: historyState?.mode === 'history',
                  });
                },
                cancelPointer({pointerType}) {
                  arbitration.cancelNavigationPointer({pointerType});
                },
              }
            : {}),
        }
      : {}),
    shouldConsumeCommand(command) {
      if (navigationOperation) return true;
      if (isPoseStepForward(command)) return controller.canAdvance(command);
      if (sceneProgress && blockedForwardCommand(command)) return true;
      if (
        playbackNavigationBoundariesEnabled &&
        (command === 'navigation.nextAction' ||
          (textNavigationEnabled && textForwardCommands.has(command))) &&
        controller.getState().status === 'paused'
      )
        return true;
      if (command.startsWith('rehearsal.')) return controller.canRehearsalSkip(command);
      if (
        poseNavigationPolicyEnabled &&
        command === 'navigation.nextAction' &&
        !(historyReducer && historyState?.mode === 'history')
      ) {
        return controller.canAdvance(command);
      }
      if (poseNavigationPolicyEnabled) return true;
      return undefined;
    },
    dispatchImmediately: true,
    ...(onInputError === undefined ? {} : {onError: onInputError}),
  });

  const playbackFeatures = Object.freeze({
    ...resolveDsl4PlaybackFeatures(storyDocument),
    ...(captionSelection === undefined ? {} : {captions: captionSelection}),
    ...(localizedPlayback
      ? {localization: localizedPlayback, refreshLocalizedLabels: controller.refreshLocalizedLabels}
      : {}),
  });
  const actionsByPath = new Map(
    scenes.flatMap((scene) =>
      (scene.actions as ReadonlyArray<Readonly<Record<string, unknown>>>).map((action) => [
        action.id,
        action,
      ]),
    ),
  );

  function validateSavedHistory(save: Readonly<Dsl4SaveDataV1>) {
    if (controller.hasPendingRestoreCleanup())
      throw new TypeError('Structured restore cleanup is pending');
    controller.validateRestoreCheckpoint(save.runtime);
    const restored = saveHistoryReducer.restore(save.runtime.history);
    const scenes = new Set(
      (storyDocument.scenes as readonly {id: string}[]).map((scene) => scene.id),
    );
    for (const visit of restored.sceneVisits)
      if (!scenes.has(String(visit.sceneId))) throw new TypeError('Saved scene no longer exists');
    for (const entry of restored.actionEntries)
      if (!actionsByPath.has(entry.actionPath))
        throw new TypeError('Saved action no longer exists');
    if (restored.mode !== 'live') throw new TypeError('Save points require live execution history');
    if (restored.sceneVisits.at(-1)?.sceneId !== save.runtime.sceneId)
      throw new TypeError('Saved history position differs from runtime');
    const unsupported = restored.actionEntries
      .map((entry) => actionsByPath.get(entry.actionPath)!)
      .filter(leavesUncapturedState);
    if (unsupported.length && typeof port.validateSaveRestoreSupport !== 'function')
      throw new TypeError('This checkpoint requires an explicit presentation restore handler');
    if (typeof port.validateSaveRestoreSupport === 'function')
      port.validateSaveRestoreSupport(save, unsupported);
  }
  const persistence = createDsl4SessionSavePort({
    ...(saveIdentity === undefined ? {} : {identity: saveIdentity}),
    async quiesce(id) {
      const state = controller.getState();
      if (state.status === 'idle') return;
      const action =
        typeof state.actionPath === 'string' ? (actionsByPath.get(state.actionPath) ?? null) : null;
      const mode = action?.command === 'videoControl' ? 'finish-only' : actionQuiesceMode(action);
      if (mode !== 'finish-only' && mode !== 'cancel-replay-safe')
        throw new TypeError('Invalid checkpoint quiesce mode');
      await controller.quiesce({candidateId: id, mode, bounded: true});
    },
    resume(id) {
      if (controller.getState().status !== 'idle') return controller.resumeQuiesce(id);
    },
    capture() {
      if (saveHistoryError) throw saveHistoryError;
      if (historyState?.mode === 'history') throw new TypeError('Save points require live history');
      const runtime = controller.getState();
      if (runtime.status !== 'paused' && runtime.status !== 'finished')
        throw new TypeError('Runtime is not at a save point');
      if (typeof runtime.sceneId !== 'string') throw new TypeError('Save point has no scene');
      return {
        runtime: {
          sceneId: runtime.sceneId,
          actionIndex: runtime.actionIndex,
          variables: runtime.variables as Record<string, string | number | boolean>,
          status: runtime.status,
          history: saveHistory,
          ...(sceneOrder
            ? {sceneOrder: {scenes: [...sceneOrder.scenes], historyStart: sceneOrder.historyStart}}
            : {}),
        },
        presentation:
          typeof port.capturePresentationState === 'function'
            ? port.capturePresentationState()
            : {},
      };
    },
    validate: validateSavedHistory,
    prepare(save, signal) {
      const history = saveHistoryReducer.restore(save.runtime.history);
      const scene = sceneProgress ? scenes.find(({id}) => id === save.runtime.sceneId) : undefined;
      const actions = scene?.actions as
        ReadonlyArray<Readonly<Record<string, unknown>>> | undefined;
      const visit = history.sceneVisits.at(-1);
      let scenePrefixPlayed = false;
      if (actions && visit) {
        // A checkpoint can carry the natural action commits before the saved position.
        const committed = new Set(
          history.actionEntries
            .slice(Number(visit.firstActionHistoryIndex))
            .map(({actionPath}) => actionPath),
        );
        scenePrefixPlayed = actions
          .slice(0, save.runtime.actionIndex)
          .every(({id}) => committed.has(id));
      }
      return controller.prepareRestoreCheckpoint(
        save.runtime,
        signal,
        history.lastSequence + 1,
        scenePrefixPlayed,
      );
    },
    async preparePresentation(save, signal) {
      if (typeof port.prepareRestorePresentation === 'function')
        return (await port.prepareRestorePresentation(save.presentation, {
          signal,
        })) as Dsl4RestorePresentation;
      if (Object.keys(save.presentation).length)
        throw new TypeError('Presentation restore is unavailable');
      return {commit() {}, rollback() {}, finalize() {}};
    },
    adopt(save) {
      saveHistory = saveHistoryReducer.restore(save.runtime.history);
      saveHistoryError = null;
      if (historyReducer) historyState = historyReducer.restore(save.runtime.history);
      if (playbackNavigationBoundariesEnabled) {
        presentations.clear();
        const earlierVisits = sceneProgress?.previousVisits?.();
        previousVisits = isDsl4SceneOrderList(earlierVisits) ? [...earlierVisits] : [];
        currentVisits = saveHistory.sceneVisits.map(({sceneId}) => String(sceneId));
        visitsBeforeRewind = [];
      }
      listRewind = null;
      if (save.runtime.sceneOrder)
        sceneOrder = {
          scenes: [...save.runtime.sceneOrder.scenes],
          historyStart: save.runtime.sceneOrder.historyStart,
        };
      else if (sceneOrder)
        // A save made before the order was kept: the saved history alone is rewound.
        sceneOrder = {scenes: sceneOrder.scenes, historyStart: sceneOrder.scenes.length};
      sessionDiagnostic = null;
    },
    report(error) {
      try {
        onEvent?.({
          type: 'save.diagnostic',
          code:
            typeof (error as {code?: unknown})?.code === 'string'
              ? (error as {code: string}).code
              : 'K4-SAVE-RESTORE',
          message: error instanceof Error ? error.message : String(error),
        });
      } catch {
        /* Diagnostics cannot change checkpoint ownership. */
      }
    },
  });

  const cleanup = createDsl4RetryableCleanup({
    message: 'Navigation session disposal failed',
    parallel: true,
    steps: [
      () => inputAdapter.dispose(),
      () => persistence.dispose(),
      {run: () => controller.dispose(), isPending: () => controller.hasPendingRestoreCleanup()},
      () => resetHistory(),
    ],
  });
  const session = Object.freeze({
    captureSave: persistence.captureSave,
    exportSave: persistence.exportSave,
    restore: persistence.restore,
    /**
     * Apply the person's own keys to the commands available during playback.
     * Null restores the authored and default keys.
     */
    setKeyBindings(bindings: Dsl4KeyBindings | null) {
      inputAdapter.setKeymap(
        defaultNavigationKeysEnabled
          ? applyDsl4KeyBindings(
              playbackKeymap,
              normalizeDsl4PlaybackKeyBindings(bindings),
              dsl4PlaybackCommands,
            )
          : applyDsl4KeyBindings(playbackKeymap, bindings),
      );
    },
    /** The playback keymap before and after applying the person's bindings. */
    getKeymaps: () => deepFreeze({story: playbackKeymap, effective: inputAdapter.getKeymap()}),
    /** The story a save must belong to; null when this session cannot save. */
    getSaveIdentity: () => (saveIdentity === undefined ? null : deepFreeze({...saveIdentity})),
    /**
     * Continue playback from a restored save point. A restore leaves the story paused at the
     * saved action; this runs it from there, as the history `resume` does for a rewound story.
     */
    resumeFromSave() {
      if (disposed) return Promise.resolve(snapshot());
      if (persistence.isBusy()) return Promise.reject(new TypeError('A checkpoint is pending'));
      if (controller.getState().status !== 'paused')
        return Promise.reject(new TypeError('No restored save point to resume'));
      return controller.resume('save.resume');
    },
    async retrySaveCleanup() {
      await persistence.retrySaveCleanup();
      controller.retryRestoreCleanup();
    },
    start(
      options: {
        sceneId?: string;
        actionIndex?: number;
        variables?: Readonly<Record<string, string | number | boolean>>;
        preservePresentation?: boolean;
        replayFromSceneStart?: boolean;
      } = {},
    ) {
      if (disposed) return Promise.resolve(snapshot());
      if (persistence.isBusy()) return Promise.reject(new TypeError('A checkpoint is pending'));
      sessionDiagnostic = null;
      resetHistory();
      const {replayFromSceneStart = false, ...startOptions} = options;
      // A direct link reaches a later action by replaying its scene from the opening, as the
      // navigation commands do, instead of starting there with the earlier actions skipped.
      if (
        !replayFromSceneStart ||
        startOptions.sceneId === undefined ||
        (startOptions.actionIndex ?? 0) <= 0
      )
        return controller.start(startOptions);
      const replayTo = {sceneId: startOptions.sceneId, actionIndex: startOptions.actionIndex!};
      return controller.start({...startOptions, actionIndex: 0, replayTo});
    },
    stop(reason = 'stop') {
      if (persistence.isBusy() && !disposed) throw new TypeError('A checkpoint is pending');
      const state = controller.stop(reason);
      resetHistory();
      return state;
    },
    invokeAction(action: Readonly<Record<string, unknown>>) {
      if (disposed) {
        const error = new Error('Navigation session is disposed');
        Object.defineProperty(error, 'code', {value: 'K4-NAVIGATION-DISPOSED'});
        return Promise.reject(error);
      }
      if (persistence.isBusy()) return Promise.reject(new TypeError('A checkpoint is pending'));
      if (sessionDiagnostic) {
        const error = new Error('Navigation session stopped after a history failure');
        Object.defineProperty(error, 'code', {value: String(sessionDiagnostic.code)});
        return Promise.reject(error);
      }
      return controller.invokeAction(action);
    },
    queueVariableWrite(request: unknown) {
      if (disposed || persistence.isBusy())
        return deepFreeze({accepted: false, code: 'K4-VARIABLE-WRITE-INACTIVE'});
      if (sessionDiagnostic) {
        return deepFreeze({accepted: false, code: 'K4-VARIABLE-WRITE-INACTIVE'});
      }
      return controller.queueVariableWrite(request);
    },
    rejectActionInvocation(error: unknown) {
      if (disposed) return Promise.reject(new TypeError('Navigation session is disposed'));
      return controller.rejectActionInvocation(error);
    },
    dispatchCommand,
    /**
     * Finish the active pose step from the guide panel's own button. The button only shows where the
     * story allows skipping. Like standard nextAction, it can skip a step on a first visit.
     */
    skipPose() {
      if (disposed || persistence.isBusy() || navigationOperation || sessionDiagnostic)
        return false;
      if (!controller.canRehearsalSkip('rehearsal.skipPose')) return false;
      void controller.skipPose();
      return true;
    },
    resumePlayback,
    attach: inputAdapter.attach,
    attachStagePointer: inputAdapter.attachPointer,
    detach: inputAdapter.detach,
    detachStagePointer: inputAdapter.detachPointer,
    handleKeyDown: inputAdapter.handleKeyDown,
    handlePointerUp: inputAdapter.handlePointerUp,
    handlePointerCancel: inputAdapter.handlePointerCancel,
    whenInputIdle: inputAdapter.whenIdle,
    getState: snapshot,
    getRunPromise: controller.getRunPromise,
    quiesce({candidateId}: {candidateId: number}) {
      const runtime = controller.getState();
      const action =
        typeof runtime.actionPath === 'string'
          ? (actionsByPath.get(runtime.actionPath) ?? null)
          : null;
      const mode = actionQuiesceMode(action);
      if (mode !== 'finish-only' && mode !== 'cancel-replay-safe') {
        return Promise.reject(new TypeError('resolveActionQuiesceMode returned an invalid mode'));
      }
      return controller.quiesce({candidateId, mode});
    },
    resumeQuiesce(candidateId: number) {
      return controller.resumeQuiesce(candidateId);
    },
    getPlaybackFeatures: () => playbackFeatures,
    hasPendingCleanup: cleanup.hasPendingCleanup,
    dispose() {
      disposed = true;
      persistence.close();
      return cleanup.run();
    },
  });

  return deepFreeze({ok: true, session, diagnostics: []});
}
