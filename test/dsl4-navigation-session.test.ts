import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'vitest';
import {fileURLToPath} from 'node:url';

import {
  createDsl4InputArbitration,
  createDsl4NavigationSession,
  createDsl4SourceFrontend,
} from '../src/dsl4/index.js';
import type {Dsl4SaveDataV1} from '../src/dsl4/save-data.js';
import {thrown} from './helpers/thrown-error.ts';
import {deferred} from './helpers/async-test-helpers.ts';
import {requireSession, type RuntimeSessionMembers} from './helpers/result-outcome.ts';
import {requireArray, requireDefined, requireRecord} from './helpers/require-value.ts';

/** The runtime and history members these cases read out of one session state. */
interface SceneVisit {
  sceneId: string;
  visitId: number;
}

interface HistoryState {
  sceneVisits: SceneVisit[];
  actionEntries: unknown[];
}

interface RuntimeState extends Record<string, unknown> {
  status: string;
  sceneId?: string;
  actionPath?: string | null;
  variables: Record<string, unknown>;
}

/** Read the runtime execution state one session publishes. */
function runtimeStateOf(state: Record<string, unknown>): RuntimeState {
  return requireRecord(state.runtime, 'the runtime state') as unknown as RuntimeState;
}

/** Read the history the session publishes for a case that drives scene navigation. */
function historyOf(state: Record<string, unknown>): HistoryState {
  return requireRecord(state.history, 'the navigation history') as unknown as HistoryState;
}

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const schema = JSON.parse(
  await readFile(path.join(projectRoot, 'schema', 'dsl-4.schema.json'), 'utf8'),
);
const frontend = createDsl4SourceFrontend(schema);

function parseStory(source: string) {
  const result = frontend.parse(source, {sourceId: 'session-test.kamishibai.yaml'});
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.storyDocument;
}

function keyEvent(code: string) {
  const counters = {preventDefault: 0, stopPropagation: 0};
  return {
    code,
    defaultPrevented: false,
    repeat: false,
    preventDefault() {
      counters.preventDefault += 1;
      this.defaultPrevented = true;
    },
    stopPropagation() {
      counters.stopPropagation += 1;
    },
    counters,
  };
}

function pointerEvent(pointerType = 'touch') {
  const counters = {preventDefault: 0, stopPropagation: 0};
  return {
    pointerType,
    isPrimary: true,
    button: 0,
    defaultPrevented: false,
    target: null,
    preventDefault() {
      counters.preventDefault += 1;
      this.defaultPrevented = true;
    },
    stopPropagation() {
      counters.stopPropagation += 1;
    },
    counters,
  };
}

async function waitFor(predicate: () => unknown, message: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  assert.fail(message);
}

const controls = `
controls:
  keymaps:
    development:
      Space: navigation.nextAction
      ArrowLeft: history.previousAction
      ArrowUp: history.previousScene
      ArrowDown: history.nextScene
    production:
      Space: navigation.nextAction
`;

test('exposes active TurboWarp action invocation without creating a second controller', async () => {
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - broadcastMessageAndWait: receiver
`);
  const opened: {session?: RuntimeSessionMembers} = {};
  let nestedResult;
  const contexts: unknown[] = [];
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    broadcastMessageAndWaitEnabled: true,
    port: {
      async broadcastMessageAndWait(_payload: unknown, context: unknown) {
        contexts.push(context);
        nestedResult = await requireDefined(opened.session, 'the navigation session').invokeAction({
          command: 'wait',
          target: null,
          args: {seconds: 0},
        });
      },
      async wait(_payload: unknown, context: unknown) {
        contexts.push(context);
      },
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  opened.session = requireSession(created);

  await requireSession(created).start();

  assert.deepEqual(nestedResult, {outcome: 'completed'});
  assert.equal(contexts.length, 2);
  assert.equal(contexts[0], contexts[1]);
  requireSession(created).dispose();
  await assert.rejects(
    requireSession(created).invokeAction({command: 'wait', target: null, args: {seconds: 0}}),
    (error) => thrown(error).code === 'K4-NAVIGATION-DISPOSED',
  );
});

test('history-free profile creates no history state and dispatches only its selected keymap', async () => {
  const pending = deferred<void>();
  let stageCalls = 0;
  const story = parseStory(`
kamishibai: '4.0'
${controls}
assets:
  Beach: backdrop
scenes:
  opening:
    - wait: 1
    - stage: Beach
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    port: {
      wait: () => pending.promise,
      stage: async () => stageCalls++,
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const session = requireSession(created);
  const staleRun = session.start();
  assert.equal(session.getState().historyEnabled, false);
  assert.equal(session.getState().history, null);

  const arrow = keyEvent('ArrowLeft');
  assert.equal(session.handleKeyDown(arrow), false);
  assert.deepEqual(arrow.counters, {preventDefault: 0, stopPropagation: 0});
  const inactive = requireRecord(
    session.dispatchCommand('history.previousAction'),
    'the command result',
  );
  assert.equal(inactive.ok, false);
  assert.equal(
    requireRecord(requireArray(inactive.diagnostics, 'its diagnostics')[0], 'its first diagnostic')
      .code,
    'K4-KEYMAP-COMMAND-INACTIVE',
  );

  const space = keyEvent('Space');
  assert.equal(session.handleKeyDown(space), true);
  await session.whenInputIdle();
  await waitFor(() => stageCalls === 1, 'selected nextAction did not advance the runtime');
  assert.deepEqual(space.counters, {preventDefault: 1, stopPropagation: 1});
  assert.equal(session.getState().history, null);
  pending.resolve();
  await staleRun;
});

test('wires story key priority and pointer suppression through one navigation adapter', async () => {
  const pending = deferred<void>();
  const calls: unknown[][] = [];
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 1
`);
  const inputArbitration = {
    shouldDeferNavigationKey(context: {code: string; historyPaused: boolean}) {
      calls.push(['key', context]);
      return context.code === 'Space' && !context.historyPaused;
    },
    arbitrateNavigationPointer(context: unknown) {
      calls.push(['pointer', context]);
      return 'suppress';
    },
    cancelNavigationPointer(context: unknown) {
      calls.push(['cancel', context]);
    },
  };
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    port: {wait: () => pending.promise},
    speechAdvanceTypewriterEnabled: true,
    inputArbitration,
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const run = requireSession(created).start();

  const key = keyEvent('Space');
  assert.equal(requireSession(created).handleKeyDown(key), false);
  assert.deepEqual(key.counters, {preventDefault: 0, stopPropagation: 0});
  const pointer = pointerEvent();
  assert.equal(requireSession(created).handlePointerUp(pointer), true);
  assert.deepEqual(pointer.counters, {preventDefault: 1, stopPropagation: 1});
  assert.equal(
    requireSession(created).handlePointerCancel({pointerType: 'touch', isPrimary: true}),
    false,
  );
  assert.deepEqual(calls, [
    ['key', {code: 'Space', historyPaused: false}],
    ['pointer', {pointerType: 'touch', historyPaused: false}],
    ['cancel', {pointerType: 'touch'}],
  ]);

  requireSession(created).stop('test-cleanup');
  pending.resolve();
  await run;
  requireSession(created).dispose();
});

test('lets a different navigation key cancel an active story key action exactly once', async () => {
  const arbitration = createDsl4InputArbitration();
  let cancellations = 0;
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - keyInputToChangeScene:
        ArrowRight: chosen
    - wait: 0
  chosen: []
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    inputArbitration: arbitration,
    port: {
      keyInputToChangeScene(payload: {codes: string[]}, context: {signal: AbortSignal}) {
        const token = arbitration.beginStoryInput('key', payload.codes);
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener(
            'abort',
            () => {
              cancellations += 1;
              arbitration.finishStoryInput(token);
              const error = new Error('story key wait cancelled');
              error.name = 'AbortError';
              reject(error);
            },
            {once: true},
          );
        });
      },
      wait: async () => {},
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const run = requireSession(created).start();
  await waitFor(
    () => arbitration.getState().activeStoryInputKind === 'key',
    'story key wait did not start',
  );

  const storyKey = keyEvent('ArrowRight');
  assert.equal(requireSession(created).handleKeyDown(storyKey), false);
  assert.deepEqual(storyKey.counters, {preventDefault: 0, stopPropagation: 0});
  const navigationKey = keyEvent('Space');
  assert.equal(requireSession(created).handleKeyDown(navigationKey), true);
  assert.deepEqual(navigationKey.counters, {preventDefault: 1, stopPropagation: 1});
  await requireSession(created).whenInputIdle();
  assert.equal(cancellations, 1);
  await run;
  await requireSession(created).getRunPromise();
  assert.equal(runtimeStateOf(requireSession(created).getState()).status, 'finished');
  assert.equal(cancellations, 1);
  assert.equal(arbitration.getState().activeStoryInputKind, null);
  requireSession(created).dispose();
  arbitration.dispose();
});

test('reports an unchanged command when pose policy refuses nextAction', async () => {
  const cleanup = deferred<void>();
  let aborted = false;
  const story = parseStory(`
kamishibai: '4.0'
${controls}
assets:
  Tick: sound
  Charge: sound
  HeroIdle: costume:Hero
  RescuePose:
    kind: recognitionModel
    file: pose-models/rescue
actors:
  Hero: HeroIdle
recognition:
  idleSound: Tick
  chargeSound: Charge
  navigation:
    allowSkip: false
scenes:
  rescue:
    recognitionModel: RescuePose
    actions:
      - Hero.pose:
          steps:
            - pose: help
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    poseNavigationPolicyEnabled: true,
    port: {
      waitForPose: (_payload: unknown, context: {signal: AbortSignal}) =>
        new Promise((resolve) => {
          context.signal.addEventListener(
            'abort',
            () => {
              aborted = true;
              void cleanup.promise.then(resolve);
            },
            {once: true},
          );
        }),
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const run = requireSession(created).start();

  const initialKey = keyEvent('Space');
  assert.equal(requireSession(created).handleKeyDown(initialKey), false);
  assert.deepEqual(initialKey.counters, {preventDefault: 0, stopPropagation: 0});
  const repeatKey = keyEvent('Space');
  repeatKey.repeat = true;
  assert.equal(requireSession(created).handleKeyDown(repeatKey), false);
  assert.deepEqual(repeatKey.counters, {preventDefault: 0, stopPropagation: 0});
  await requireSession(created).whenInputIdle();

  const result = requireRecord(
    requireSession(created).dispatchCommand('navigation.nextAction'),
    'the command result',
  );
  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
  assert.equal(aborted, false);
  assert.equal(runtimeStateOf(requireSession(created).getState()).status, 'running');

  requireSession(created).stop('test-cleanup');
  cleanup.resolve();
  await run;
});

test('reproduces the 3.2 rehearsal key contexts from a production YAML profile', async () => {
  const poseCleanups = [deferred(), deferred()];
  const finalWait = deferred<void>();
  const calls: unknown[][] = [];
  let poseIndex = 0;
  const story = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: rehearsal.skipPose
      ArrowRight: rehearsal.skipAction
      ArrowDown: rehearsal.skipScene
assets:
  HeroIdle: costume:Hero
  RescuePose:
    kind: recognitionModel
    file: pose-models/rescue
actors: {Hero: HeroIdle}
recognition:
  navigation: {allowSkip: true}
scenes:
  rescue:
    recognitionModel: RescuePose
    actions:
      - Hero.pose:
          steps:
            - {pose: first}
            - {pose: second}
      - wait: 30
      - wait: 30
  ending:
    - wait: 30
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    port: {
      waitForPose({stepIndex}: {stepIndex: number}, context: {signal: AbortSignal}) {
        poseIndex = stepIndex;
        calls.push(['pose', stepIndex]);
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener(
            'abort',
            () => {
              calls.push(['pose-abort', stepIndex]);
              void requireDefined(poseCleanups[stepIndex], 'the pose cleanup gate').promise.then(
                () => {
                  calls.push(['pose-cleanup', stepIndex]);
                  const error = new Error('pose cancelled');
                  error.name = 'AbortError';
                  reject(error);
                },
              );
            },
            {once: true},
          );
        });
      },
      wait({seconds}: {seconds: number}, context: {signal: AbortSignal}) {
        calls.push(['wait', seconds]);
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener(
            'abort',
            () => {
              calls.push(['wait-abort', seconds]);
              const error = new Error('wait cancelled');
              error.name = 'AbortError';
              reject(error);
            },
            {once: true},
          );
          void finalWait.promise.then(() => {});
        });
      },
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const session = requireSession(created);
  const initialRun = session.start();
  await waitFor(() => calls.some(([type]) => type === 'pose'), 'first pose did not start');

  const space = keyEvent('Space');
  assert.equal(session.handleKeyDown(space), true);
  assert.deepEqual(space.counters, {preventDefault: 1, stopPropagation: 1});
  assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), false);
  assert.equal(session.handleKeyDown(keyEvent('ArrowDown')), false);
  requireDefined(poseCleanups[0], 'the pose cleanup gate').resolve();
  await waitFor(() => poseIndex === 1, 'Space did not continue to the next pose step');

  const right = keyEvent('ArrowRight');
  assert.equal(session.handleKeyDown(right), true);
  assert.equal(session.handleKeyDown(keyEvent('ArrowDown')), false);
  requireDefined(poseCleanups[1], 'the pose cleanup gate').resolve();
  await waitFor(
    () => calls.some(([type]) => type === 'wait'),
    'ArrowRight did not finish the pose action',
  );
  assert.equal(runtimeStateOf(session.getState()).actionPath, '/scenes/rescue/actions/1');

  const down = keyEvent('ArrowDown');
  assert.equal(session.handleKeyDown(down), true);
  await waitFor(
    () => runtimeStateOf(session.getState()).sceneId === 'ending',
    'ArrowDown did not enter the next scene',
  );
  assert.equal(runtimeStateOf(session.getState()).actionPath, '/scenes/ending/actions/0');
  assert.equal(session.handleKeyDown(keyEvent('Space')), false);
  assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), true);

  session.stop('test-cleanup');
  await Promise.allSettled([initialRun, session.getRunPromise()]);
});

test('preserves mixed history and nextAction arrival order while pose policy is enabled', async () => {
  async function runOrder(codes: string[]) {
    const waits: ReturnType<typeof deferred<void>>[] = [];
    const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 1
    - wait: 1
    - wait: 1
`);
    const created = createDsl4NavigationSession({
      storyDocument: story,
      controlProfile: 'development',
      historyNavigationAvailable: true,
      historyLimits: {maxActionEntries: 10, maxSceneVisits: 10},
      poseNavigationPolicyEnabled: true,
      port: {
        wait(_payload: unknown, context: {signal: AbortSignal}) {
          const pending = deferred<void>();
          context.signal.addEventListener(
            'abort',
            () => {
              const error = new Error('wait cancelled');
              error.name = 'AbortError';
              pending.reject(error);
            },
            {once: true},
          );
          waits.push(pending);
          return pending.promise;
        },
      },
    });
    assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
    const session = requireSession(created);
    const initialRun = session.start();
    await waitFor(() => waits.length === 1, 'first wait did not start');
    for (const expectedWaits of [2, 3]) {
      requireDefined(waits[expectedWaits - 2], 'the pending wait').resolve();
      await waitFor(() => waits.length === expectedWaits, 'next wait did not start');
    }

    for (const code of codes) assert.equal(session.handleKeyDown(keyEvent(code)), true);
    await session.whenInputIdle();
    await Promise.resolve();
    const state = runtimeStateOf(session.getState());

    const activeRun = session.getRunPromise();
    session.stop('test-cleanup');
    await Promise.allSettled([initialRun, activeRun]);
    session.dispose();
    return state;
  }

  const historyThenNext = await runOrder(['ArrowLeft', 'Space']);
  assert.equal(historyThenNext.status, 'running', JSON.stringify(historyThenNext));
  // ArrowLeft restarts the in-progress third action, so Space resumes that same action.
  assert.equal(historyThenNext.actionPath, '/scenes/opening/actions/2');

  const nextThenHistory = await runOrder(['Space', 'ArrowLeft']);
  assert.equal(nextThenHistory.status, 'paused');
  assert.equal(nextThenHistory.actionPath, '/scenes/opening/actions/1');
});

test('passes a planned action and variable snapshot through the public session start', async () => {
  const calls: unknown[][] = [];
  const story = parseStory(`
kamishibai: '4.0'
${controls}
variables:
  score: 1
scenes:
  opening:
    - wait: 1
    - wait: 2
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    port: {
      wait: async (payload: {seconds: number}, context: {getVariable(name: string): unknown}) =>
        calls.push([payload.seconds, context.getVariable('score')]),
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));

  const state = await requireSession(created).start({
    sceneId: 'opening',
    actionIndex: 1,
    variables: {score: 9},
  });
  assert.equal(state.status, 'finished');
  assert.deepEqual(calls, [[2, 9]]);
  assert.equal(requireSession(created).getState().history, null);
});

test('exposes the runtime quiesce gate with the startup-fixed core action policy', async () => {
  const cleanup = deferred<void>();
  let calls = 0;
  let aborted = false;
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 1
    - wait: 2
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    port: {
      wait(_payload: unknown, context: {signal: AbortSignal}) {
        calls += 1;
        if (calls > 1) return Promise.resolve();
        return new Promise((_resolve, reject) => {
          context.signal.addEventListener(
            'abort',
            () => {
              aborted = true;
              cleanup.promise.then(() => {
                const error = new Error('cancelled');
                error.name = 'AbortError';
                reject(error);
              });
            },
            {once: true},
          );
        });
      },
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const initialRun = requireSession(created).start();
  await waitFor(() => calls === 1, 'first action did not start');
  const quiesced = requireSession(created).quiesce({candidateId: 9});
  assert.equal(aborted, true);
  cleanup.resolve();

  const token = requireRecord(await quiesced, 'the quiesce token');
  assert.equal(token.resumeMode, 'replay-action');
  assert.equal(token.storyPath, '/scenes/opening/actions/0');
  await initialRun;
  await requireSession(created).resumeQuiesce(9);
  await requireSession(created).getRunPromise();
  assert.equal(calls, 3);
  assert.equal(runtimeStateOf(requireSession(created).getState()).status, 'finished');
  requireSession(created).dispose();
});

test('history profile requires availability and explicit finite limits', () => {
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening: []
`);
  const unavailable = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'development',
    port: {},
  });
  assert.equal(unavailable.ok, false);
  assert.equal(
    requireDefined(unavailable.diagnostics[0], 'the first diagnostic').code,
    'K4-KEYMAP-HISTORY-UNAVAILABLE',
  );

  const noLimits = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'development',
    historyNavigationAvailable: true,
    port: {},
  });
  assert.equal(noLimits.ok, false);
  assert.equal(
    requireDefined(noLimits.diagnostics[0], 'the first diagnostic').code,
    'K4-HISTORY-LIMIT-CONFIG-001',
  );
});

test('integrates chronological scene navigation, future truncation, and non-retroactive variables', async () => {
  const waits: ReturnType<typeof deferred<void>>[] = [];
  let presentationState = 'initial';
  let backdropVisible = true;
  const story = parseStory(`
kamishibai: '4.0'
${controls}
variables:
  score: 1
scenes:
  opening:
    - wait: 1
    - goto: middle
  middle:
    - wait: 1
    - goto: ending
  ending:
    - wait: 1
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'development',
    historyNavigationAvailable: true,
    historyLimits: {maxActionEntries: 20, maxSceneVisits: 20},
    port: {
      hideSceneActors() {
        presentationState = 'hidden';
      },
      hideSceneBackdrop() {
        backdropVisible = false;
      },
      wait: (
        _payload: unknown,
        context: {
          getVariable(name: string): unknown;
          setVariable(name: string, value: unknown): unknown;
        },
      ) => {
        const nextScore = Number(context.getVariable('score')) + 1;
        context.setVariable('score', nextScore);
        presentationState = `wait-${nextScore}`;
        backdropVisible = true;
        const pending = deferred<void>();
        waits.push(pending);
        return pending.promise;
      },
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));
  const session = requireSession(created);
  session.start();
  await waitFor(() => waits.length === 1, 'opening wait did not start');

  for (const expectedWaitCount of [2, 3]) {
    assert.equal(session.handleKeyDown(keyEvent('Space')), true);
    await session.whenInputIdle();
    await waitFor(() => waits.length === expectedWaitCount, 'next scene wait did not start');
  }
  assert.deepEqual(
    historyOf(session.getState()).sceneVisits.map(({sceneId}) => sceneId),
    ['opening', 'middle', 'ending'],
  );
  assert.equal(runtimeStateOf(session.getState()).variables.score, 4);
  assert.equal(presentationState, 'wait-4');

  const historyKeys: [string, string][] = [
    ['ArrowUp', 'ending'],
    ['ArrowUp', 'middle'],
    ['ArrowUp', 'opening'],
    ['ArrowDown', 'middle'],
    ['ArrowDown', 'ending'],
    ['ArrowDown', 'ending'],
    ['ArrowUp', 'middle'],
  ];
  for (const [code, expectedScene] of historyKeys) {
    session.handleKeyDown(keyEvent(code));
    await session.whenInputIdle();
    assert.equal(runtimeStateOf(session.getState()).status, 'paused');
    assert.equal(runtimeStateOf(session.getState()).sceneId, expectedScene);
    assert.equal(runtimeStateOf(session.getState()).variables.score, 4);
    assert.equal(presentationState, 'hidden');
    assert.equal(backdropVisible, false);
  }

  session.handleKeyDown(keyEvent('Space'));
  await session.whenInputIdle();
  await waitFor(() => waits.length === 4, 'history destination action did not resume');
  assert.equal(runtimeStateOf(session.getState()).sceneId, 'middle');
  assert.equal(runtimeStateOf(session.getState()).variables.score, 5);
  assert.deepEqual(
    historyOf(session.getState()).sceneVisits.map(({sceneId}) => sceneId),
    ['opening', 'middle'],
  );

  session.handleKeyDown(keyEvent('Space'));
  await session.whenInputIdle();
  await waitFor(() => waits.length === 5, 'new future scene did not execute');
  const current = session.getState();
  assert.equal(runtimeStateOf(current).sceneId, 'ending');
  assert.equal(runtimeStateOf(current).variables.score, 6);
  assert.deepEqual(
    historyOf(current).sceneVisits.map(({sceneId}) => sceneId),
    ['opening', 'middle', 'ending'],
  );
  assert.deepEqual(
    historyOf(current).sceneVisits.map(({visitId}) => visitId),
    [1, 2, 4],
  );

  session.stop('test-complete');
  const stopped = session.getState();
  assert.equal(historyOf(stopped).actionEntries.length, 0);
  assert.equal(historyOf(stopped).sceneVisits.length, 0);
  for (const wait of waits) wait.resolve();
});

test('next-scene keys stay at the final scene without finishing or restarting playback', async () => {
  const pending = deferred<void>();
  let signal: AbortSignal | undefined;
  const events: string[] = [];
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument: parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      ArrowDown: navigation.nextScene
scenes:
  opening: []
  ending:
    - wait: 60
`),
      controlProfile: 'production',
      port: {
        wait(_payload: unknown, context: {signal: AbortSignal}) {
          signal = context.signal;
          return pending.promise;
        },
      },
      onEvent(event) {
        events.push(String(event.type));
      },
    }),
  );
  const run = session.start();
  await waitFor(() => signal !== undefined, 'the final scene did not start');
  const before = runtimeStateOf(session.getState());
  for (let count = 0; count < 3; count += 1) {
    assert.equal(session.handleKeyDown(keyEvent('ArrowDown')), true);
    await session.whenInputIdle();
    assert.deepEqual(runtimeStateOf(session.getState()), before);
  }
  assert.equal(signal?.aborted, false);
  assert.equal(events.includes('runtime.finish'), false);
  pending.resolve();
  await run;
  assert.equal(runtimeStateOf(session.getState()).status, 'finished');
  session.handleKeyDown(keyEvent('ArrowDown'));
  await session.whenInputIdle();
  assert.equal(runtimeStateOf(session.getState()).sceneId, 'ending');
  assert.equal(events.filter((type) => type === 'scene.enter').length, 2);
  session.dispose();
});

test('can reposition from a finished runtime and releases input and history on dispose', async () => {
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 0
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'development',
    historyNavigationAvailable: true,
    historyLimits: {maxActionEntries: 10, maxSceneVisits: 10},
    port: {wait: async () => {}},
  });
  const session = requireSession(created);
  await session.start();
  assert.equal(runtimeStateOf(session.getState()).status, 'finished');
  const moved = requireRecord(
    session.dispatchCommand('history.previousAction'),
    'the command result',
  );
  assert.equal(moved.ok, true);
  assert.equal(runtimeStateOf(session.getState()).status, 'paused');
  assert.equal(runtimeStateOf(session.getState()).actionPath, '/scenes/opening/actions/0');

  session.dispose();
  assert.equal(session.getState().disposed, true);
  assert.equal(historyOf(session.getState()).actionEntries.length, 0);
  assert.equal(session.handleKeyDown(keyEvent('ArrowLeft')), false);
});

test('history limit failure stops the runtime without partially recording the next visit', async () => {
  const pending = deferred<void>();
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 1
    - goto: ending
  ending: []
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'development',
    historyNavigationAvailable: true,
    historyLimits: {maxActionEntries: 10, maxSceneVisits: 1},
    port: {wait: () => pending.promise},
  });
  const session = requireSession(created);
  const staleRun = session.start();
  session.handleKeyDown(keyEvent('Space'));
  await session.whenInputIdle();
  await waitFor(() => session.getState().diagnostic !== null, 'history limit did not fail closed');
  const failed = session.getState();
  assert.equal(runtimeStateOf(failed).status, 'stopped');
  assert.equal(
    requireRecord(failed.diagnostic, 'the session diagnostic').code,
    'K4-HISTORY-LIMIT-001',
  );
  assert.deepEqual(
    historyOf(failed).sceneVisits.map(({sceneId}) => sceneId),
    ['opening'],
  );
  pending.resolve();
  await staleRun;
});

test.each([
  ['navigation.nextAction', 'navigation.nextScene'],
  ['rehearsal.skipAction', 'rehearsal.skipScene'],
])(
  'protects first viewing from %s and %s, including rebound keys',
  async (nextAction, nextScene) => {
    const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      ArrowRight: ${nextAction}
      ArrowDown: ${nextScene}
scenes:
  opening:
    - wait: 1
    - wait: 2
  ending:
    - wait: 3
`);
    const waits: ReturnType<typeof deferred<void>>[] = [];
    const completed = new Set<string>();
    let warnings = 0;
    function createSession() {
      const created = createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        poseNavigationPolicyEnabled: true,
        sceneProgress: {
          hasCompleted: (sceneId) => completed.has(sceneId),
          complete: (sceneId) => completed.add(sceneId),
          onBlocked: () => warnings++,
        },
        port: {
          wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
            const pending = deferred<void>();
            signal.addEventListener('abort', () => pending.resolve(), {once: true});
            waits.push(pending);
            return pending.promise;
          },
        },
      });
      return requireSession(created) as RuntimeSessionMembers & {
        setKeyBindings(bindings: Readonly<Record<string, string>>): void;
      };
    }

    const first = createSession();
    const firstRun = first.start();
    await waitFor(() => waits.length === 1, 'first action did not start');
    for (const code of ['ArrowRight', 'ArrowDown']) {
      const key = keyEvent(code);
      assert.equal(first.handleKeyDown(key), true);
      assert.deepEqual(key.counters, {preventDefault: 1, stopPropagation: 1});
    }
    const heldKey = keyEvent('ArrowRight');
    heldKey.repeat = true;
    assert.equal(first.handleKeyDown(heldKey), true);
    await first.whenInputIdle();
    assert.equal(warnings, 2);
    assert.equal(waits.length, 1);
    assert.equal(runtimeStateOf(first.getState()).actionPath, '/scenes/opening/actions/0');
    assert.deepEqual([...completed], []);

    requireDefined(waits[0], 'the first action').resolve();
    await waitFor(() => waits.length === 2, 'second action did not start');
    assert.deepEqual([...completed], []);
    requireDefined(waits[1], 'the second action').resolve();
    await waitFor(() => waits.length === 3, 'ending did not start');
    assert.deepEqual([...completed], ['opening']);
    first.stop('test-cleanup');
    await firstRun;
    await first.dispose();

    const replay = createSession();
    replay.setKeyBindings({[nextAction]: 'KeyF', [nextScene]: 'KeyG'});
    const replayRun = replay.start();
    await waitFor(() => waits.length === 4, 'replayed scene did not start');
    assert.equal(replay.handleKeyDown(keyEvent('ArrowRight')), false);
    assert.equal(replay.handleKeyDown(keyEvent('ArrowDown')), false);
    assert.equal(replay.handleKeyDown(keyEvent('KeyF')), true);
    await waitFor(() => waits.length === 5, 'rebound next action did not advance');
    assert.equal(runtimeStateOf(replay.getState()).actionPath, '/scenes/opening/actions/1');
    assert.equal(replay.handleKeyDown(keyEvent('KeyG')), true);
    await waitFor(() => waits.length === 6, 'rebound next scene did not advance');
    assert.equal(runtimeStateOf(replay.getState()).sceneId, 'ending');
    assert.equal(warnings, 2);

    assert.equal(replay.handleKeyDown(keyEvent('KeyG')), true);
    await replay.whenInputIdle();
    assert.equal(warnings, 3);
    assert.equal(runtimeStateOf(replay.getState()).status, 'running');
    assert.deepEqual([...completed], ['opening']);

    const endingRun = replay.getRunPromise();
    requireDefined(waits[5], 'the ending action').resolve();
    await Promise.all([replayRun, endingRun]);
    assert.deepEqual([...completed], ['opening', 'ending']);
    await replay.dispose();
  },
);

test('tutorial navigation can skip actions and scenes before a first viewing', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    tutorial:
      ArrowRight: navigation.nextAction
      ArrowDown: navigation.nextScene
scenes:
  opening:
    - wait: 1
    - wait: 2
  ending:
    - wait: 3
`);
  let waits = 0;
  let blocked = 0;
  const completed: string[] = [];
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'tutorial',
      sceneProgress: {
        hasCompleted: () => false,
        complete: (id) => completed.push(id),
        onBlocked: () => blocked++,
      },
      port: {
        wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
          waits++;
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
      },
    }),
  );
  const run = session.start();
  try {
    await waitFor(() => waits === 1, 'opening did not start');
    assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), true);
    await waitFor(() => waits === 2, 'first action was blocked');
    assert.deepEqual(completed, []);
    assert.equal(session.handleKeyDown(keyEvent('ArrowDown')), true);
    await waitFor(() => waits === 3, 'next scene was blocked');
    assert.equal(runtimeStateOf(session.getState()).sceneId, 'ending');
    assert.equal(blocked, 0);
    assert.deepEqual(completed, []);
  } finally {
    session.stop('test-cleanup');
    await run;
    await session.dispose();
  }
});

test('default navigation keeps recent history without stopping playback at its bounds', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
scenes:
  opening:
    - wait: 0
    - wait: 0
    - wait: 0
  middle:
    - wait: 0
  ending:
    - wait: 1
`);
  const ending = deferred<void>();
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'production',
      defaultNavigationKeysEnabled: true,
      historyLimits: {maxActionEntries: 2, maxSceneVisits: 2},
      port: {
        wait({seconds}: Record<string, unknown>, {signal}: {signal: AbortSignal}) {
          if (seconds === 0) return;
          signal.addEventListener('abort', () => ending.resolve(), {once: true});
          return ending.promise;
        },
      },
    }),
  );
  const running = session.start();
  await waitFor(
    () => runtimeStateOf(session.getState()).sceneId === 'ending',
    'ending did not start',
  );
  assert.equal(session.getState().diagnostic, null);
  assert.deepEqual(
    historyOf(session.getState()).sceneVisits.map(({sceneId}) => sceneId),
    ['middle', 'ending'],
  );
  assert.equal(session.handleKeyDown(keyEvent('ArrowUp')), true);
  await session.whenInputIdle();
  assert.equal(session.handleKeyDown(keyEvent('ArrowUp')), true);
  await session.whenInputIdle();
  assert.equal(runtimeStateOf(session.getState()).sceneId, 'middle');
  await session.dispose();
  await running;
});

test('captures a checkpoint from the new playback path after default rewind and resume', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
scenes:
  opening:
    - wait: 0
  ending:
    - wait: 1
`);
  const created = createDsl4NavigationSession({
    storyDocument,
    controlProfile: 'production',
    defaultNavigationKeysEnabled: true,
    saveIdentity: {storyId: 'rewind', sourceIntegrity: `sha256-${'a'.repeat(43)}=`},
    port: {
      wait({seconds}: Record<string, unknown>, {signal}: {signal: AbortSignal}) {
        if (seconds === 0) return;
        return new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), {once: true}),
        );
      },
    },
  });
  const session = requireSession(created);
  const running = session.start();
  await waitFor(
    () => runtimeStateOf(session.getState()).sceneId === 'ending',
    'ending did not start',
  );
  for (const code of ['ArrowUp', 'ArrowUp', 'ArrowRight']) {
    assert.equal(session.handleKeyDown(keyEvent(code)), true);
    await session.whenInputIdle();
  }
  await waitFor(
    () => runtimeStateOf(session.getState()).sceneId === 'ending',
    'ending did not replay',
  );
  assert(typeof session.captureSave === 'function');
  const save = (await session.captureSave()) as Dsl4SaveDataV1;
  assert.deepEqual(
    save.runtime.history.sceneVisits.map(({sceneId}) => sceneId),
    ['opening', 'ending'],
  );
  assert.deepEqual(
    save.runtime.history.actionEntries.map(({actionPath}) => actionPath),
    ['/scenes/opening/actions/0'],
  );
  await session.dispose();
  await running;
});

test('accepts authored speech input during first viewing while mapped forward keys are blocked', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      ArrowRight: navigation.nextAction
      ArrowDown: navigation.nextScene
assets:
  HeroIdle: costume:Hero
actors: {Hero: HeroIdle}
scenes:
  opening:
    - Hero.say: {text: first, waitFor: advance}
    - Hero.say: {text: second, waitFor: advance}
`);
  const completed: string[] = [];
  let warnings = 0;
  let speechActions = 0;
  const created = createDsl4NavigationSession({
    storyDocument,
    controlProfile: 'production',
    speechAdvanceTypewriterEnabled: true,
    sceneProgress: {
      hasCompleted: (sceneId) => completed.includes(sceneId),
      complete: (sceneId) => completed.push(sceneId),
      onBlocked: () => warnings++,
    },
    port: {
      async say(
        _payload: unknown,
        context: {createAdvanceWait: () => {promise: Promise<unknown>}},
      ) {
        const advance = context.createAdvanceWait();
        speechActions += 1;
        const outcome = requireRecord(await advance.promise, 'the speech advance outcome');
        assert.equal(outcome.outcome, 'advance');
      },
    },
  });
  const session = requireSession(created);
  const run = session.start();
  await waitFor(() => speechActions === 1, 'first speech did not start');

  assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), true);
  assert.equal(session.handleKeyDown(keyEvent('ArrowDown')), true);
  await session.whenInputIdle();
  assert.equal(warnings, 2);
  assert.equal(speechActions, 1);
  assert.deepEqual(completed, []);

  assert.equal(session.handleKeyDown(keyEvent('Space')), true);
  await waitFor(() => speechActions === 2, 'unmapped speech key did not advance');
  assert.equal(session.handlePointerUp(pointerEvent()), true);
  assert.equal((await run).status, 'finished');
  assert.deepEqual(completed, ['opening']);
  assert.equal(warnings, 2);
  await session.dispose();
});

test('reports the destination of accepted navigation keys after playback moves', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      ArrowRight: navigation.nextAction
      ArrowLeft: history.previousAction
      ArrowDown: navigation.nextScene
      ArrowUp: history.previousScene
scenes:
  opening:
    - wait: 1
    - wait: 2
    - wait: 3
  ending:
    - wait: 4
`);
  const shown: unknown[] = [];
  let active = 0;
  let unlocked = false;
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'production',
      historyNavigationAvailable: true,
      historyLimits: {maxActionEntries: 20, maxSceneVisits: 10},
      playbackNavigationBoundariesEnabled: true,
      playbackTextNavigationEnabled: true,
      sceneProgress: {
        hasCompleted: () => unlocked,
        complete() {},
        onBlocked() {},
      },
      onEvent(event) {
        if (event.type === 'navigation.input') shown.push(event.details);
      },
      port: {
        wait({seconds}: {seconds: number}, {signal}: {signal: AbortSignal}) {
          active = seconds;
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
      },
    }),
  );
  const running = session.start();
  await waitFor(() => active === 1, 'the first action did not start');
  assert.deepEqual(shown, []);
  async function press(code: string) {
    assert.equal(session.handleKeyDown(keyEvent(code)), true);
    await session.whenInputIdle();
  }
  await press('ArrowRight');
  assert.deepEqual(shown, [], 'A blocked key must not announce a move.');
  await press('ArrowLeft');
  await press('ArrowLeft');
  assert.equal(shown.length, 1, 'Rewinding an already paused first action does not move.');
  unlocked = true;
  for (const code of [
    'ArrowRight',
    'ArrowRight',
    'ArrowLeft',
    'ArrowLeft',
    'ArrowDown',
    'ArrowUp',
  ]) {
    await press(code);
  }
  assert.deepEqual(shown, [
    {
      direction: 'back',
      movement: 'actionStart',
      sceneNumber: 1,
      actionNumber: 1,
      actionCommand: 'wait',
    },
    {
      direction: 'forward',
      movement: 'action',
      sceneNumber: 1,
      actionNumber: 2,
      actionCommand: 'wait',
    },
    {
      direction: 'forward',
      movement: 'action',
      sceneNumber: 1,
      actionNumber: 3,
      actionCommand: 'wait',
    },
    {
      direction: 'back',
      movement: 'action',
      sceneNumber: 1,
      actionNumber: 2,
      actionCommand: 'wait',
    },
    {direction: 'back', movement: 'action', sceneNumber: 1, actionNumber: 1, actionCommand: 'wait'},
    {
      direction: 'forward',
      movement: 'scene',
      sceneNumber: 2,
      actionNumber: 1,
      actionCommand: 'wait',
    },
    {direction: 'back', movement: 'scene', sceneNumber: 1, actionNumber: 1, actionCommand: 'wait'},
  ]);
  await session.dispose();
  await running;
});

test('records authored scene transitions only after playback from the scene start', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 0
    - goto: ending
  ending: []
`);
  const completed = new Set<string>();
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'production',
      sceneProgress: {
        hasCompleted: (sceneId) => completed.has(sceneId),
        complete: (sceneId) => completed.add(sceneId),
        onBlocked: () => assert.fail('no skip was requested'),
      },
      port: {wait: async () => {}},
    }),
  );

  assert.equal((await session.start({sceneId: 'opening', actionIndex: 1})).status, 'finished');
  assert.deepEqual([...completed], ['ending']);
  assert.equal((await session.start()).status, 'finished');
  assert.deepEqual([...completed], ['ending', 'opening']);
  await session.dispose();
});

test('restores scene completion eligibility only when the checkpoint includes the played prefix', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 1
    - wait: 2
`);
  const completed: string[] = [];
  const saveIdentity = {storyId: 'scene-progress', sourceIntegrity: `sha256-${'a'.repeat(43)}=`};
  function createSession(
    wait: (payload: {seconds: number}, context: {signal: AbortSignal}) => unknown,
    trackProgress = true,
  ) {
    return requireSession(
      createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        saveIdentity,
        structuredDataIntegrationEnabled: true,
        ...(trackProgress
          ? {
              sceneProgress: {
                hasCompleted: (sceneId) => completed.includes(sceneId),
                complete: (sceneId) => completed.push(sceneId),
                onBlocked: () => assert.fail('no skip was requested'),
              },
            }
          : {}),
        port: {wait},
      }),
    ) as RuntimeSessionMembers & {
      captureSave(): Promise<{runtime: {actionIndex: number}}>;
      restore(save: unknown): Promise<unknown>;
      resumeFromSave(): Promise<Readonly<Record<string, unknown>>>;
    };
  }

  for (const playedPrefix of [false, true]) {
    let currentAction = 0;
    const source = createSession(({seconds}, {signal}) => {
      currentAction = seconds;
      if (playedPrefix && seconds === 1) return;
      return new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), {once: true}),
      );
    }, false);
    const run = source.start();
    if (!playedPrefix) {
      await waitFor(() => currentAction === 1, 'the first action did not start');
      source.dispatchCommand('navigation.nextAction');
    }
    await waitFor(() => currentAction === 2, 'the action at the checkpoint did not start');
    const save = await source.captureSave();
    assert.equal(save.runtime.actionIndex, 1);
    await source.dispose();
    await run;
    assert.deepEqual(completed, []);

    const resumedActions: number[] = [];
    const restored = createSession(({seconds}) => resumedActions.push(seconds));
    await restored.restore(save);
    assert.equal((await restored.resumeFromSave()).status, 'finished');
    assert.deepEqual(resumedActions, [2]);
    assert.deepEqual(completed, playedPrefix ? ['opening'] : []);
    await restored.dispose();
  }
});

test('rewind restores the completed presentation and resumes the pending action without restoring variables', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
variables: {score: 0}
scenes:
  opening:
    - wait: 1
    - changeVariable: {name: score, by: 1}
    - wait: 30
`);
  let visible = 0;
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'production',
      defaultNavigationKeysEnabled: true,
      playbackNavigationBoundariesEnabled: true,
      port: {
        wait({seconds}: {seconds: number}, {signal}: {signal: AbortSignal}) {
          visible = seconds;
          if (seconds < 30) return;
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
        capturePresentationState() {
          return {visible};
        },
        prepareRestorePresentation(presentation: {visible: number}) {
          const original = visible;
          return {
            commit() {
              visible = presentation.visible;
            },
            rollback() {
              visible = original;
            },
            finalize() {},
          };
        },
      },
    }),
  );
  const running = session.start();
  await waitFor(() => visible === 30, 'the third action did not start');

  for (const expectedPosition of [2, 1]) {
    assert(session.handleKeyDown(keyEvent('ArrowLeft')));
    await session.whenInputIdle();
    const state = runtimeStateOf(session.getState());
    assert.equal(state.status, 'paused');
    assert.equal(state.actionIndex, expectedPosition);
    assert.equal(state.variables.score, 1);
    assert.equal(visible, 1);
  }
  assert(typeof session.resumePlayback === 'function');
  await session.resumePlayback();
  await waitFor(() => visible === 30, 'the third action did not replay');
  assert.equal(runtimeStateOf(session.getState()).variables.score, 2);
  await session.dispose();
  await running;
});

test('scene advance finishes the tail, uses the saved visit occurrence, and preserves pause', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
variables: {score: 0}
assets:
  HeroIdle: costume:Hero
  HeroReady: costume:Hero
  StepSound: sound
  Model: {kind: recognitionModel, file: models/pose}
actors:
  Hero: HeroIdle
scenes:
  opening:
    recognitionModel: Model
    actions:
      - wait: 30
      - Hero.moveTo: {x: 25, y: 30, seconds: 3}
      - changeVariable: {name: score, by: 1}
      - Hero.pose:
          steps:
            - {pose: ready, skin: HeroReady, sound: StepSound}
      - choice:
          options:
            ordinary: {scene: normal, key: KeyO}
            late:
              scene: normal
              key: KeyL
              variables:
                - changeVariable: {name: score, by: 3}
          timeout: {seconds: 60, option: late}
  alternate:
    - wait: 31
    - changeVariable: {name: score, by: 2}
    - goto: opening
  normal: []
  ending:
    - wait: 32
`);
  const calls: unknown[] = [];
  let visited: readonly string[] = [];
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'production',
      defaultNavigationKeysEnabled: true,
      playbackNavigationBoundariesEnabled: true,
      sceneProgress: {
        hasCompleted: () => true,
        complete() {},
        onBlocked: () => assert.fail('visited scenes may be advanced'),
        previousVisits: () => ['opening', 'alternate', 'opening', 'ending'],
        recordVisits: (scenes) => {
          visited = scenes;
        },
      },
      onEvent(event) {
        if (event.type === 'pose.step.timeout') calls.push('pose timeout');
      },
      port: {
        wait({seconds}: {seconds: number}, {signal}: {signal: AbortSignal}) {
          calls.push(seconds);
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
        moveTo(payload: unknown) {
          calls.push(payload);
        },
        setSkin(payload: unknown) {
          calls.push(payload);
        },
        waitForPose() {
          assert.fail('fast-forward must not wait for pose recognition');
        },
        bgm() {
          assert.fail('fast-forward must not play the success cue');
        },
      },
    }),
  );
  const running = session.start();
  await waitFor(() => calls.includes(30), 'opening did not start');
  assert(session.handleKeyDown(keyEvent('ArrowDown')));
  await session.whenInputIdle();
  assert.equal(runtimeStateOf(session.getState()).sceneId, 'alternate');
  assert.equal(runtimeStateOf(session.getState()).status, 'running');
  assert.deepEqual(calls, [
    30,
    {target: 'Hero', x: 25, y: 30, seconds: 0},
    {target: 'Hero', skin: 'HeroReady'},
    'pose timeout',
    31,
  ]);

  assert(session.handleKeyDown(keyEvent('ArrowUp')));
  await session.whenInputIdle();
  assert.equal(runtimeStateOf(session.getState()).sceneId, 'alternate');
  assert.equal(runtimeStateOf(session.getState()).status, 'paused');
  for (const sceneId of ['opening', 'ending']) {
    assert(session.handleKeyDown(keyEvent('ArrowDown')));
    await session.whenInputIdle();
    const state = runtimeStateOf(session.getState());
    assert.equal(state.status, 'paused');
    assert.equal(state.sceneId, sceneId);
    assert.equal(state.actionIndex, 0);
  }
  assert.deepEqual(visited, ['opening', 'alternate', 'opening', 'ending']);
  assert.equal(runtimeStateOf(session.getState()).variables.score, 10);
  assert(!calls.includes(32));
  assert(session.handleKeyDown(keyEvent('ArrowRight')));
  await session.whenInputIdle();
  assert.equal(runtimeStateOf(session.getState()).status, 'paused');
  assert(!calls.includes(32));
  assert(session.handleKeyDown(keyEvent('Space')));
  await session.whenInputIdle();
  await waitFor(() => calls.includes(32), 'the ending action did not start');
  await session.dispose();
  await running;
});

test('advancing a running action applies its endpoint before starting the next action once', async () => {
  const storyDocument = parseStory(`
kamishibai: '4.0'
assets:
  HeroIdle: costume:Hero
actors:
  Hero: HeroIdle
scenes:
  opening:
    - Hero.moveTo: {x: 75, y: 45, seconds: 3}
    - wait: 20
`);
  const calls: unknown[] = [];
  let location = 0;
  const session = requireSession(
    createDsl4NavigationSession({
      storyDocument,
      controlProfile: 'production',
      defaultNavigationKeysEnabled: true,
      playbackNavigationBoundariesEnabled: true,
      port: {
        moveTo({x, seconds}: {x: number; seconds: number}, {signal}: {signal: AbortSignal}) {
          calls.push(seconds);
          if (seconds === 0) {
            location = x;
            return;
          }
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
        wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
          calls.push(location);
          return new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), {once: true}),
          );
        },
      },
    }),
  );
  const run = session.start();
  await waitFor(() => calls.length === 1, 'the move did not start');
  assert(session.handleKeyDown(keyEvent('ArrowRight')));
  await session.whenInputIdle();
  assert.deepEqual(calls, [3, 0, 75]);
  assert.equal(runtimeStateOf(session.getState()).status, 'running');
  assert.equal(runtimeStateOf(session.getState()).actionIndex, 1);
  await session.dispose();
  await run;
});

test.each([
  ['navigation.nextAction', false],
  ['navigation.nextAction', true],
  ['rehearsal.skipAction', false],
  ['rehearsal.skipAction', true],
] as const)(
  'a heading set right before a line is not a stop of its own with %s (structured data %s)',
  async (forwardCommand, structuredDataIntegrationEnabled) => {
    const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      ArrowRight: ${forwardCommand}
      ArrowLeft: history.previousAction
assets:
  HeroIdle: costume:Hero
  Plate: costume:Heading
actors: {Hero: HeroIdle, Heading: Plate}
textStyles: {body: {}}
scenes:
  opening:
    - Heading.setText: {text: heading 1, style: body}
    - Hero.say: {text: first, waitFor: advance}
    - Hero.say: {text: second, waitFor: advance}
  ending:
    - Heading.setText: {text: heading 2, style: body}
    - Hero.say: {text: third, waitFor: advance}
    - Heading.setText: {text: caption, style: body}
    - wait: 2
`);
    const session = requireSession(
      createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        historyNavigationAvailable: true,
        historyLimits: {maxActionEntries: 20, maxSceneVisits: 10},
        playbackNavigationBoundariesEnabled: true,
        playbackTextNavigationEnabled: true,
        speechAdvanceTypewriterEnabled: true,
        structuredDataIntegrationEnabled,
        port: {
          say(_args: unknown, context: {signal: AbortSignal; previewNavigationText?: boolean}) {
            if (context.previewNavigationText) return;
            return new Promise<void>((resolve) =>
              context.signal.addEventListener('abort', () => resolve(), {once: true}),
            );
          },
          setText() {},
          wait(_args: unknown, {signal}: {signal: AbortSignal}) {
            return new Promise<void>((resolve) =>
              signal.addEventListener('abort', () => resolve(), {once: true}),
            );
          },
        },
      }),
    );
    const running = session.start();
    const at = () => runtimeStateOf(session.getState()).actionPath;
    async function press(code: string) {
      assert.equal(session.handleKeyDown(keyEvent(code)), true);
      await session.whenInputIdle();
      return at();
    }

    try {
      await waitFor(() => at() === '/scenes/opening/actions/1', 'first line did not start');
      assert.equal(await press('ArrowRight'), '/scenes/opening/actions/2');
      await press('ArrowRight');
      await waitFor(() => at() === '/scenes/ending/actions/1', 'third line did not start');
      assert.equal(await press('ArrowLeft'), '/scenes/opening/actions/2');
      assert.equal(await press('ArrowLeft'), '/scenes/opening/actions/1');
      assert.equal(await press('ArrowRight'), '/scenes/opening/actions/2');
      assert.equal(await press('ArrowRight'), '/scenes/ending/actions/1');
      // The caption is followed by a wait, so the player reads it on its own.
      assert.equal(await press('ArrowRight'), '/scenes/ending/actions/2');
      assert.equal(await press('ArrowLeft'), '/scenes/ending/actions/1');
    } finally {
      await session.dispose();
      await running;
    }
  },
);

test.each(['navigation.nextAction', 'rehearsal.skipAction'])(
  'one playback key moves between readable text and commits intervening state with %s',
  async (forwardCommand) => {
    const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      ArrowRight: ${forwardCommand}
      ArrowLeft: history.previousAction
assets:
  HeroIdle: costume:Hero
actors: {Hero: HeroIdle}
textStyles: {body: {}}
variables: {score: 0}
scenes:
  opening:
    - Hero.say: {text: first, waitFor: advance}
    - changeVariable: {name: score, by: 2}
    - wait: 1
    - Hero.setText: {text: second, style: body}
    - wait: 2
  ending:
    - changeVariable: {name: score, by: 3}
    - wait: 3
    - Hero.say: {text: third, waitFor: advance}
`);
    const moves: Readonly<Record<string, unknown>>[] = [];
    const rendered: string[] = [];
    const waits: number[] = [];
    let completed = true;
    const session = requireSession(
      createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        historyNavigationAvailable: true,
        historyLimits: {maxActionEntries: 20, maxSceneVisits: 10},
        playbackNavigationBoundariesEnabled: true,
        playbackTextNavigationEnabled: true,
        speechAdvanceTypewriterEnabled: true,
        sceneProgress: {
          hasCompleted: () => completed,
          complete() {},
          onBlocked() {},
        },
        onEvent(event) {
          if (event.type === 'navigation.input')
            moves.push(requireRecord(event.details, 'navigation feedback'));
        },
        port: {
          say(
            {text}: {text: string},
            context: {signal: AbortSignal; previewNavigationText?: boolean},
          ) {
            rendered.push(text);
            if (context.previewNavigationText) return;
            return new Promise<void>((resolve) =>
              context.signal.addEventListener('abort', () => resolve(), {once: true}),
            );
          },
          setText() {
            rendered.push('second');
          },
          wait({seconds}: {seconds: number}, {signal}: {signal: AbortSignal}) {
            waits.push(seconds);
            return new Promise<void>((resolve) =>
              signal.addEventListener('abort', () => resolve(), {once: true}),
            );
          },
        },
      }),
    );
    const running = session.start();
    async function press(code: string) {
      assert.equal(session.handleKeyDown(keyEvent(code)), true);
      await session.whenInputIdle();
    }

    try {
      await waitFor(() => rendered.includes('first'), 'first line did not start');
      await press('ArrowRight');
      await waitFor(() => waits.includes(2), 'the wait after the subtitle did not start');
      assert.deepEqual(rendered, ['first', 'second']);
      assert.deepEqual(waits, [2]);
      assert.equal(runtimeStateOf(session.getState()).variables.score, 2);
      await press('ArrowRight');
      assert.deepEqual(rendered, ['first', 'second', 'third']);
      assert.equal(runtimeStateOf(session.getState()).variables.score, 5);
      await press('ArrowLeft');
      assert.equal(rendered.at(-1), 'second');
      assert.equal(runtimeStateOf(session.getState()).status, 'paused');
      await press('ArrowLeft');
      assert.equal(rendered.at(-1), 'first');
      await press('ArrowLeft');
      completed = false;
      await press('ArrowRight');
      assert.equal(rendered.at(-1), 'second');
      assert.equal(waits.filter((seconds) => seconds === 2).length, 1);
      assert.equal(runtimeStateOf(session.getState()).status, 'paused');
      await press('ArrowLeft');
      assert.equal(rendered.at(-1), 'first', 'the subtitle still being displayed is excluded');
      assert.deepEqual(
        moves.map(({direction, sceneNumber, actionCommand, text}) => [
          direction,
          sceneNumber,
          actionCommand,
          text,
        ]),
        [
          ['forward', 1, 'setText', 'second'],
          ['forward', 2, 'say', 'third'],
          ['back', 1, 'setText', 'second'],
          ['back', 1, 'say', 'first'],
          ['forward', 1, 'setText', 'second'],
          ['back', 1, 'say', 'first'],
        ],
      );
    } finally {
      await session.dispose();
      await running;
    }
  },
);

test.each([false, true])(
  'arrow keys stop at both story ends with text navigation %s',
  async (textNavigation) => {
    const storyDocument = parseStory(`
kamishibai: '4.0'
assets:
  HeroIdle: costume:Hero
actors: {Hero: HeroIdle}
scenes:
  opening:
    - ${textNavigation ? 'Hero.say: {text: first, waitFor: advance}' : 'wait: 1'}
  ending:
    - ${textNavigation ? 'Hero.say: {text: last, waitFor: advance}' : 'wait: 2'}
${textNavigation ? '    - goto: opening' : ''}
`);
    const started: Array<string | number> = [];
    const moves: unknown[] = [];
    function waitUntilAborted(signal: AbortSignal) {
      return new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => resolve(), {once: true});
      });
    }
    const session = requireSession(
      createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        defaultNavigationKeysEnabled: true,
        playbackNavigationBoundariesEnabled: true,
        playbackTextNavigationEnabled: textNavigation,
        speechAdvanceTypewriterEnabled: true,
        sceneProgress: {
          hasCompleted: () => true,
          complete() {},
          onBlocked() {},
          sceneOrder: () => ['opening', 'ending'],
          previousVisits: () => ['opening', 'ending', 'opening'],
        },
        onEvent(event) {
          if (event.type === 'navigation.input') moves.push(event.details);
        },
        port: {
          wait({seconds}: {seconds: number}, {signal}: {signal: AbortSignal}) {
            started.push(seconds);
            return waitUntilAborted(signal);
          },
          say({text}: {text: string}, {signal}: {signal: AbortSignal}) {
            started.push(text);
            return waitUntilAborted(signal);
          },
        },
      }),
    );
    async function press(code: string) {
      assert(session.handleKeyDown(keyEvent(code)));
      await session.whenInputIdle();
      return runtimeStateOf(session.getState());
    }
    const first = textNavigation ? 'first' : 1;
    const last = textNavigation ? 'last' : 2;
    const running = session.start();
    try {
      await waitFor(() => started.at(-1) === first, 'opening did not start');
      await press('ArrowUp');
      const opening = runtimeStateOf(session.getState());
      assert.equal(opening.status, 'paused');
      const openingMoves = moves.length;
      for (const key of ['ArrowUp', 'ArrowLeft']) {
        assert.deepEqual(await press(key), opening);
      }
      assert.equal(moves.length, openingMoves);

      assert(typeof session.resumePlayback === 'function');
      await session.resumePlayback();
      await waitFor(
        () => started.at(-1) === first && started.length === 2,
        'opening did not resume',
      );
      const stepToEnding = textNavigation ? 'ArrowRight' : 'ArrowDown';
      assert.equal((await press(stepToEnding)).sceneId, 'ending');
      await waitFor(() => started.at(-1) === last, 'ending did not start');
      const ending = runtimeStateOf(session.getState());
      assert.equal(ending.status, 'running');
      const endingMoves = moves.length;
      const endingStarts = started.length;
      for (const key of ['ArrowRight', 'ArrowDown']) {
        assert.deepEqual(await press(key), ending);
      }
      assert.equal(moves.length, endingMoves);
      assert.equal(started.length, endingStarts);

      assert.equal((await press('ArrowUp')).sceneId, 'ending');
      assert.equal((await press('ArrowUp')).sceneId, 'opening');
    } finally {
      await session.dispose();
      await running;
    }
  },
);

test('a start at a later action replays its scene to that action and pauses before running it', async () => {
  const calls: number[] = [];
  const story = parseStory(`
kamishibai: '4.0'
${controls}
scenes:
  opening:
    - wait: 1
    - wait: 2
    - wait: 3
`);
  const created = createDsl4NavigationSession({
    storyDocument: story,
    controlProfile: 'production',
    port: {
      wait: async (payload: {seconds: number}) => {
        calls.push(payload.seconds);
      },
    },
  });
  assert.equal(created.ok, true, JSON.stringify(created.diagnostics));

  const state = await requireSession(created).start({
    sceneId: 'opening',
    actionIndex: 2,
    replayFromSceneStart: true,
  });
  assert.equal(state.status, 'paused');
  const runtime = requireRecord(requireSession(created).getState().runtime, 'runtime');
  assert.equal(runtime.actionIndex, 2);
  assert.equal(runtime.sceneId, 'opening');
  // The action before the target ran (the replay does not wait on timed actions), the target did not.
  assert.equal(calls.includes(3), false);
});

test.each([true, false])(
  'the guide panel button skips a pose in an unseen scene only when the story allows it (%s)',
  async (allowSkip) => {
    const storyDocument = parseStory(`
kamishibai: '4.0'
controls: {keymaps: {production: {Space: navigation.nextAction}}}
assets:
  HeroIdle: costume:Hero
  RescuePose: {kind: recognitionModel, file: pose-models/rescue}
actors: {Hero: HeroIdle}
recognition:
  navigation: {allowSkip: ${allowSkip}}
scenes:
  rescue:
    recognitionModel: RescuePose
    actions:
      - Hero.pose: {steps: [{pose: first}, {pose: second}]}
      - wait: 30
`);
    const poses: string[] = [];
    let waits = 0;
    let blocked = 0;
    const untilAbort = (signal: AbortSignal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => reject(Object.assign(new Error('cancelled'), {name: 'AbortError'})),
          {once: true},
        );
      });
    const session = requireSession(
      createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        poseNavigationPolicyEnabled: true,
        sceneProgress: {hasCompleted: () => false, complete() {}, onBlocked: () => blocked++},
        port: {
          waitForPose({pose}: {pose: string}, {signal}: {signal: AbortSignal}) {
            poses.push(pose);
            return untilAbort(signal);
          },
          wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
            waits += 1;
            return untilAbort(signal);
          },
        },
      }),
    ) as RuntimeSessionMembers & {skipPose(): boolean};
    const run = session.start();
    await waitFor(() => poses.length === 1, 'the first pose did not start');

    session.handleKeyDown(keyEvent('Space'));
    await session.whenInputIdle();
    assert.equal(blocked, 1, 'a key still cannot rush a first viewing');
    assert.deepEqual(poses, ['first']);

    assert.equal(session.skipPose(), allowSkip);
    if (allowSkip) {
      await waitFor(() => poses.length === 2, 'the second pose did not start');
      assert.equal(session.skipPose(), true);
      await waitFor(() => waits === 1, 'the action after the poses did not start');
      assert.equal(session.skipPose(), false, 'the button does nothing outside a pose');
      assert.equal(waits, 1);
    }
    session.stop('test-cleanup');
    await run;
    await session.dispose();
    assert.equal(session.skipPose(), false);
  },
);

test.each([false, true])(
  'standard ArrowRight advances only the allowed pose step before text navigation (seen: %s)',
  async (seen) => {
    const storyDocument = parseStory(`
kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: rehearsal.skipPose
      ArrowRight: rehearsal.skipAction
      ArrowDown: rehearsal.skipScene
assets:
  HeroIdle: costume:Hero
  RescuePose: {kind: recognitionModel, file: pose-models/rescue}
actors: {Hero: HeroIdle}
recognition:
  navigation: {allowSkip: true}
scenes:
  rescue:
    recognitionModel: RescuePose
    actions:
      - Hero.pose: {steps: [{pose: first}, {pose: second}]}
      - wait: 30
      - Hero.say: {text: Thanks, seconds: 1}
`);
    const poses: string[] = [];
    let override: boolean | null = null;
    let blocked = 0;
    let waits = 0;
    const events: string[] = [];
    const untilAbort = (signal: AbortSignal) =>
      new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), {once: true}),
      );
    const session = requireSession(
      createDsl4NavigationSession({
        storyDocument,
        controlProfile: 'production',
        defaultNavigationKeysEnabled: true,
        playbackNavigationBoundariesEnabled: true,
        playbackTextNavigationEnabled: true,
        poseNavigationPolicyEnabled: true,
        skipOverride: () => override,
        sceneProgress: {hasCompleted: () => seen, complete() {}, onBlocked: () => blocked++},
        onEvent: (event) => events.push(String(event.type)),
        port: {
          waitForPose({pose}: {pose: string}, {signal}: {signal: AbortSignal}) {
            poses.push(pose);
            return untilAbort(signal);
          },
          wait(_payload: unknown, {signal}: {signal: AbortSignal}) {
            waits++;
            return untilAbort(signal);
          },
        },
      }),
    );
    const run = session.start();
    try {
      await waitFor(() => poses.length === 1, 'first pose did not start');
      if (!seen) {
        session.handleKeyDown(keyEvent('ArrowDown'));
        await session.whenInputIdle();
        assert.equal(blocked, 1);
      }
      const before = blocked;
      assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), true);
      // A second press during the same step's cleanup must not queue a skip for the next one.
      assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), false);
      await session.whenInputIdle();
      await waitFor(() => poses.length === 2, 'ArrowRight did not advance the first pose');
      assert.deepEqual(poses, ['first', 'second']);
      assert.equal(blocked, before);
      assert.equal(waits, 0);
      const held = keyEvent('ArrowRight');
      held.repeat = true;
      assert.equal(session.handleKeyDown(held), true);
      await session.whenInputIdle();
      override = false;
      assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), false);
      await session.whenInputIdle();
      assert.equal(events.filter((type) => type === 'pose.step.skip').length, 1);
      override = true;
      assert.equal(session.handleKeyDown(keyEvent('ArrowRight')), true);
      await session.whenInputIdle();
      await waitFor(() => waits === 1, 'the wait before the next speech was skipped');
      assert.equal(events.filter((type) => type === 'pose.step.skip').length, 2);
      assert.equal(events.includes('action.cancel'), false);
      if (!seen) {
        session.handleKeyDown(keyEvent('ArrowRight'));
        await session.whenInputIdle();
        assert.equal(blocked, before + 1);
        assert.equal(runtimeStateOf(session.getState()).actionIndex, 1);
      }
    } finally {
      session.stop('test-cleanup');
      await run;
      await session.dispose();
    }
  },
);
