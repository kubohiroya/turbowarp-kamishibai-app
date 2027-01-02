import assert from 'node:assert/strict';
import {test} from 'vitest';

import {createDsl4RuntimeActionDispatcher} from '../src/dsl4/index.js';
import type {ActionContext} from '../src/dsl4/runtime-controller.js';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';
import {thrown} from './helpers/thrown-error.ts';

type Wait = {
  method: string;
  payload: Record<string, unknown>;
  signal: AbortSignal;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};

function choiceHarness() {
  const writes: unknown[] = [];
  const waits: Wait[] = [];
  const dispatcher = createDsl4RuntimeActionDispatcher({
    invokePort(method, payload, context) {
      return new Promise((resolve, reject) => {
        waits.push({method, payload, signal: context.signal, resolve, reject});
        context.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    },
    writeVariable(request) {
      writes.push(request);
      return {accepted: true, code: ''};
    },
    resolveBranch: async () => 'unused',
    resolveSpeechStyle: (_command, args) => args,
    getRecognitionModel: () => 'Model',
    poseSelectionRecognition: {scoreThreshold: 0.5},
    async dispatchPose() {},
  });
  return {dispatcher, waits, writes};
}

const options = {
  stairs: {scene: 'upstairs', key: 'KeyA', touch: 'StairsButton', pose: 'raiseRight'},
  door: {scene: 'outside', key: 'KeyB'},
};

function run(dispatcher: ReturnType<typeof choiceHarness>['dispatcher'], signal: AbortSignal) {
  return dispatcher.dispatch({command: 'choice', target: null, args: {options}, handler: 'core'}, {
    signal,
  } as ActionContext);
}

async function settle() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

function waitFor(waits: Wait[], method: string) {
  const wait = waits.find((entry) => entry.method === method);
  assert.ok(wait, `${method} wait was not started`);
  return wait;
}

test('a choice waits on every named input at once and the first one decides', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = run(dispatcher, new AbortController().signal);
  await settle();
  assert.deepEqual(
    waits.map(({method, payload}) => [method, payload.codes ?? payload.actors ?? payload.labels]),
    [
      ['keyInputToChangeScene', ['KeyA', 'KeyB']],
      ['touchInputToChangeScene', ['StairsButton']],
      ['poseInputToChangeScene', ['raiseRight']],
    ],
  );
  assert.equal(waitFor(waits, 'poseInputToChangeScene').payload.recognitionModel, 'Model');

  waitFor(waits, 'keyInputToChangeScene').resolve('KeyB');
  assert.deepEqual(await result, {sceneId: 'outside', reason: 'choice'});
  // The losing waits are aborted, so their input sources stop listening.
  assert.deepEqual(
    waits.map(({signal}) => signal.aborted),
    [true, true, true],
  );
});

test('touch and pose each select their option', async () => {
  for (const [method, selected] of [
    ['touchInputToChangeScene', 'StairsButton'],
    ['poseInputToChangeScene', 'raiseRight'],
  ] as const) {
    const {dispatcher, waits} = choiceHarness();
    const result = run(dispatcher, new AbortController().signal);
    await settle();
    waitFor(waits, method).resolve(selected);
    assert.deepEqual(await result, {sceneId: 'upstairs', reason: 'choice'});
  }
});

test('only the first selection commits; a later result is ignored', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = run(dispatcher, new AbortController().signal);
  await settle();
  waitFor(waits, 'poseInputToChangeScene').resolve('raiseRight');
  waitFor(waits, 'keyInputToChangeScene').resolve('KeyB');
  assert.deepEqual(await result, {sceneId: 'upstairs', reason: 'choice'});
});

test('a failed pose wait leaves key and touch waiting', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = run(dispatcher, new AbortController().signal);
  await settle();
  waitFor(waits, 'poseInputToChangeScene').reject(new Error('camera unavailable'));
  await settle();
  assert.equal(waitFor(waits, 'keyInputToChangeScene').signal.aborted, false);
  waitFor(waits, 'touchInputToChangeScene').resolve('StairsButton');
  assert.deepEqual(await result, {sceneId: 'upstairs', reason: 'choice'});
});

test('a failed key or touch wait fails the choice and stops the other waits', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = run(dispatcher, new AbortController().signal);
  await settle();
  waitFor(waits, 'touchInputToChangeScene').reject(new Error('touch source broke'));
  await assert.rejects(result, /touch source broke/u);
  assert.equal(waitFor(waits, 'keyInputToChangeScene').signal.aborted, true);
});

test('cancelling the action aborts every wait and rejects', async () => {
  const {dispatcher, waits} = choiceHarness();
  const action = new AbortController();
  const result = run(dispatcher, action.signal);
  await settle();
  action.abort();
  await assert.rejects(result, (error) => thrown(error).name === 'AbortError');
  assert.deepEqual(
    waits.map(({signal}) => signal.aborted),
    [true, true, true],
  );
});

test('an input value no option owns is rejected', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = run(dispatcher, new AbortController().signal);
  await settle();
  waitFor(waits, 'keyInputToChangeScene').resolve('KeyZ');
  await assert.rejects(result, (error) => thrown(error).code === 'K4-RUNTIME-RESULT-001');
});

function runWithTimeout(
  dispatcher: ReturnType<typeof choiceHarness>['dispatcher'],
  signal: AbortSignal,
) {
  return dispatcher.dispatch(
    {
      command: 'choice',
      target: null,
      args: {options, timeout: {seconds: 10, option: 'door'}},
      handler: 'core',
    },
    {signal} as ActionContext,
  );
}

test('a timeout waits alongside the inputs and selects its option when the seconds pass first', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = runWithTimeout(dispatcher, new AbortController().signal);
  await settle();
  assert.deepEqual(waitFor(waits, 'wait').payload, {seconds: 10});
  waitFor(waits, 'wait').resolve(undefined);
  assert.deepEqual(await result, {sceneId: 'outside', reason: 'choice'});
  // The input waits stop listening once the timeout has decided.
  assert.deepEqual(
    waits.map(({method, signal}) => [method, signal.aborted]),
    [
      ['keyInputToChangeScene', true],
      ['touchInputToChangeScene', true],
      ['poseInputToChangeScene', true],
      ['wait', true],
    ],
  );
});

test('an input before the timeout wins and stops the timer', async () => {
  const {dispatcher, waits} = choiceHarness();
  const result = runWithTimeout(dispatcher, new AbortController().signal);
  await settle();
  waitFor(waits, 'touchInputToChangeScene').resolve('StairsButton');
  assert.deepEqual(await result, {sceneId: 'upstairs', reason: 'choice'});
  assert.equal(waitFor(waits, 'wait').signal.aborted, true);
});

test('cancelling a choice with a timeout stops the timer without selecting', async () => {
  const {dispatcher, waits} = choiceHarness();
  const action = new AbortController();
  const result = runWithTimeout(dispatcher, action.signal);
  await settle();
  action.abort();
  await assert.rejects(result, (error) => thrown(error).name === 'AbortError');
  assert.equal(waitFor(waits, 'wait').signal.aborted, true);
});

test('the timeout option queues its variable updates as if it had been chosen', async () => {
  const writes: unknown[] = [];
  const waits: Wait[] = [];
  const dispatcher = createDsl4RuntimeActionDispatcher({
    invokePort(method, payload, context) {
      return new Promise((resolve, reject) => {
        waits.push({method, payload, signal: context.signal, resolve, reject});
      });
    },
    writeVariable(request) {
      writes.push(request);
      return {accepted: true, code: ''};
    },
    resolveBranch: async () => 'unused',
    resolveSpeechStyle: (_command, args) => args,
    getRecognitionModel: () => 'Model',
    poseSelectionRecognition: {scoreThreshold: 0.5},
    async dispatchPose() {},
  });
  const result = dispatcher.dispatch(
    {
      command: 'choice',
      target: null,
      args: {
        options: {
          stairs: {scene: 'upstairs', key: 'KeyA', variables: [{toggleVariable: 'brave'}]},
          wait: {scene: 'outside', key: 'KeyB', variables: [{toggleVariable: 'timid'}]},
        },
        timeout: {seconds: 3, option: 'wait'},
      },
      handler: 'core',
    },
    {signal: new AbortController().signal} as ActionContext,
  );
  await settle();
  waitFor(waits, 'wait').resolve(undefined);
  assert.deepEqual(await result, {sceneId: 'outside', reason: 'choice'});
  assert.deepEqual(writes, [{operation: 'toggle', name: 'timid'}]);
});

function parse(choice: string, extra = '') {
  return dsl4TestSourceFrontend.parse(
    `kamishibai: '4.0'
actors:
  StairsButton: StairsButton
assets:
  StairsButton: costume:StairsButton
${extra}scenes:
  opening:
    - choice:
${choice}
  upstairs: []
  outside: []
`,
    {sourceId: 'choice.kamishibai.yaml'},
  );
}

function codes(result: ReturnType<typeof parse>) {
  return result.diagnostics.map((error) => thrown(error).code);
}

test('a choice parses into one action with its options', () => {
  const result = parse(
    `        options:
          stairs: {scene: upstairs, key: KeyA, touch: StairsButton}
          door: {scene: outside, touch: StairsButton2}`.replace(
      ', touch: StairsButton2',
      ', key: KeyB',
    ),
  );
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  const story = result.storyDocument as {scenes: {actions: {command: string; args: unknown}[]}[]};
  assert.deepEqual(story.scenes[0]?.actions[0], {
    ...story.scenes[0]?.actions[0],
    command: 'choice',
    args: {
      options: {
        stairs: {scene: 'upstairs', key: 'KeyA', touch: 'StairsButton'},
        door: {scene: 'outside', key: 'KeyB'},
      },
    },
  });
});

test('an option may list variable updates, and only the core variable actions', () => {
  const accepted = parse(
    `        options:
          stairs:
            scene: upstairs
            key: KeyA
            variables:
              - changeVariable: {name: courage, by: 1}
              - toggleVariable: brave`,
    `variables:
  courage: 0
  brave: false
`,
  );
  assert.equal(accepted.ok, true, JSON.stringify(accepted.diagnostics));
  const rejected = parse(`        options:
          stairs:
            scene: upstairs
            key: KeyA
            variables:
              - StairsButton.hide: {}`);
  assert.equal(rejected.ok, false);
  assert.ok(
    codes(rejected).some((code) => String(code).startsWith('K4-SCHEMA')),
    String(codes(rejected)),
  );
});

test('every option needs a key or touch, so a pose-only option is rejected', () => {
  const result = parse(`        options:
          stairs: {scene: upstairs, pose: raiseRight}`);
  assert.equal(result.ok, false);
  assert.ok(
    codes(result).some((code) => String(code).startsWith('K4-SCHEMA')),
    String(codes(result)),
  );
});

test('two options may not share an input, and scenes and actors must exist', () => {
  const shared = parse(`        options:
          stairs: {scene: upstairs, key: KeyA}
          door: {scene: outside, key: KeyA}`);
  assert.ok(codes(shared).includes('K4-CHOICE-001'), String(codes(shared)));

  const unknown = parse(`        options:
          stairs: {scene: nowhere, touch: Ghost}`);
  assert.equal(codes(unknown).filter((code) => code === 'K4-REF-001').length, 2);
});

test('a timeout parses with its seconds and option, and must name an option of the choice', () => {
  const accepted = parse(`        options:
          stairs: {scene: upstairs, key: KeyA}
          door: {scene: outside, key: KeyB}
        timeout: {seconds: 10, option: door}`);
  assert.equal(accepted.ok, true, JSON.stringify(accepted.diagnostics));
  const story = accepted.storyDocument as {scenes: {actions: {args: unknown}[]}[]};
  assert.deepEqual((story.scenes[0]?.actions[0]?.args as {timeout: unknown}).timeout, {
    seconds: 10,
    option: 'door',
  });

  const unknownOption = parse(`        options:
          stairs: {scene: upstairs, key: KeyA}
        timeout: {seconds: 10, option: door}`);
  assert.ok(codes(unknownOption).includes('K4-CHOICE-002'), String(codes(unknownOption)));

  for (const timeout of ['{seconds: 0, option: stairs}', '{option: stairs}', '{seconds: 5}']) {
    const rejected = parse(`        options:
          stairs: {scene: upstairs, key: KeyA}
        timeout: ${timeout}`);
    assert.equal(rejected.ok, false, timeout);
    assert.ok(
      codes(rejected).some((code) => String(code).startsWith('K4-SCHEMA')),
      `${timeout}: ${String(codes(rejected))}`,
    );
  }
});

test('an option label draws on its actor or touch actor with a defined text style', () => {
  const styles = `textStyles:
  ChoiceLabel: {}
`;
  const accepted = parse(
    `        options:
          stairs:
            scene: upstairs
            key: KeyA
            touch: StairsButton
            label: {text: 階段をのぼる, style: ChoiceLabel}
          door:
            scene: outside
            key: KeyB
            label: {actor: StairsButton, text: [扉を開ける], style: ChoiceLabel}`,
    styles,
  );
  assert.equal(accepted.ok, true, JSON.stringify(accepted.diagnostics));

  const noActor = parse(
    `        options:
          door: {scene: outside, key: KeyB, label: {text: 扉, style: ChoiceLabel}}`,
    styles,
  );
  assert.ok(codes(noActor).includes('K4-CHOICE-003'), String(codes(noActor)));

  const unknown = parse(
    `        options:
          door: {scene: outside, key: KeyB, label: {actor: Ghost, text: 扉, style: Missing}}`,
    styles,
  );
  assert.equal(codes(unknown).filter((code) => code === 'K4-REF-001').length, 2);

  for (const label of ['{text: 扉}', '{style: ChoiceLabel}']) {
    const rejected = parse(
      `        options:
          door: {scene: outside, key: KeyB, touch: StairsButton, label: ${label}}`,
      styles,
    );
    assert.ok(
      codes(rejected).some((code) => String(code).startsWith('K4-SCHEMA')),
      `${label}: ${String(codes(rejected))}`,
    );
  }
});

test('a choice key may not collide with a navigation key', () => {
  const result = parse(
    `        options:
          stairs: {scene: upstairs, key: Space}`,
    `controls:
  keymaps:
    development:
      Space: navigation.nextAction
`,
  );
  assert.ok(codes(result).includes('K4-KEY-001'), String(codes(result)));
});

test('a choice with a pose needs the scene recognition model', () => {
  const result = parse(`        options:
          stairs: {scene: upstairs, key: KeyA, pose: raiseRight}`);
  assert.ok(codes(result).includes('K4-POSE-MODEL-001'), String(codes(result)));
});

test('only the selected option queues its variable updates, in source order', async () => {
  const writes: unknown[] = [];
  const waits: Wait[] = [];
  const dispatcher = createDsl4RuntimeActionDispatcher({
    invokePort(method, payload, context) {
      return new Promise((resolve, reject) => {
        waits.push({method, payload, signal: context.signal, resolve, reject});
      });
    },
    writeVariable(request) {
      writes.push(request);
      return {accepted: true, code: ''};
    },
    resolveBranch: async () => 'unused',
    resolveSpeechStyle: (_command, args) => args,
    getRecognitionModel: () => 'Model',
    poseSelectionRecognition: {scoreThreshold: 0.5},
    async dispatchPose() {},
  });
  const result = dispatcher.dispatch(
    {
      command: 'choice',
      target: null,
      args: {
        options: {
          stairs: {
            scene: 'upstairs',
            key: 'KeyA',
            variables: [
              {changeVariable: {name: 'courage', by: 1}},
              {setVariable: {name: 'path', value: 'stairs'}},
              {toggleVariable: 'brave'},
            ],
          },
          door: {scene: 'outside', key: 'KeyB', variables: [{toggleVariable: 'timid'}]},
        },
      },
      handler: 'core',
    },
    {signal: new AbortController().signal} as ActionContext,
  );
  await settle();
  assert.deepEqual(writes, []);
  waitFor(waits, 'keyInputToChangeScene').resolve('KeyA');
  assert.deepEqual(await result, {sceneId: 'upstairs', reason: 'choice'});
  assert.deepEqual(writes, [
    {operation: 'change', name: 'courage', value: 1},
    {operation: 'set', name: 'path', value: 'stairs'},
    {operation: 'toggle', name: 'brave'},
  ]);
});

test('option variable updates count as references to the declared variables', async () => {
  const {collectDsl4DefinitionReferences} = await import('../src/dsl4/definition-references.js');
  const {dsl4TestSchema} = await import('./helpers/dsl4-test-frontend.ts');
  const {references} = collectDsl4DefinitionReferences(
    {
      variables: {courage: 0, brave: false},
      scenes: {
        opening: [
          {
            choice: {
              options: {
                stairs: {
                  scene: 'upstairs',
                  key: 'KeyA',
                  variables: [
                    {setVariable: {name: 'courage', value: 1}},
                    {toggleVariable: 'brave'},
                  ],
                },
              },
            },
          },
        ],
      },
    },
    dsl4TestSchema,
  );
  assert.deepEqual(
    references
      .filter(({namespace}) => namespace === 'variables')
      .map(({name, path, access}) => [name, path.join('.'), access]),
    [
      ['courage', 'scenes.opening.0.choice.options.stairs.variables.0.setVariable.name', 'write'],
      ['brave', 'scenes.opening.0.choice.options.stairs.variables.1.toggleVariable', 'read'],
    ],
  );
});

test('option labels require the runtime capability for their text expression', async () => {
  const {
    dsl4RequiredTextInterpolationRuntimeCapability,
    dsl4TextFormattingRuntimeCapability,
    dsl4TextInterpolationRuntimeCapability,
  } = await import('../src/dsl4/text-interpolation.js');
  const choice = (text: unknown) => ({
    scenes: [
      {
        actions: [
          {
            command: 'choice',
            handler: 'core',
            args: {options: {door: {scene: 'outside', key: 'KeyB', label: {text, style: 'body'}}}},
          },
        ],
      },
    ],
  });
  assert.equal(
    dsl4RequiredTextInterpolationRuntimeCapability(choice({interpolate: {variable: 'score'}})),
    dsl4TextInterpolationRuntimeCapability,
  );
  assert.equal(
    dsl4RequiredTextInterpolationRuntimeCapability(choice({interpolate: {number: 1234}})),
    dsl4TextFormattingRuntimeCapability,
  );
  assert.equal(dsl4RequiredTextInterpolationRuntimeCapability(choice('plain')), undefined);
});

test('button, key, touch, pose and timeout in the same turn commit only one choice', async () => {
  const {dispatcher, waits, writes} = choiceHarness();
  const result = dispatcher.dispatch(
    {
      command: 'choice',
      target: null,
      handler: 'core',
      args: {
        options: {
          stairs: {
            ...options.stairs,
            button: {labelId: 'stairs'},
            variables: [{toggleVariable: 'brave'}],
          },
          door: {...options.door, variables: [{toggleVariable: 'timid'}]},
        },
        timeout: {seconds: 3, option: 'door'},
      },
    },
    {signal: new AbortController().signal} as ActionContext,
  );
  await settle();
  waitFor(waits, 'touchInputToChangeScene').resolve('StairsButton');
  waitFor(waits, 'keyInputToChangeScene').resolve('KeyB');
  waitFor(waits, 'choiceButtonInput').resolve('door');
  waitFor(waits, 'poseInputToChangeScene').resolve('raiseRight');
  waitFor(waits, 'wait').resolve(undefined);
  assert.deepEqual(await result, {sceneId: 'upstairs', reason: 'choice'});
  assert.deepEqual(writes, [{operation: 'toggle', name: 'brave'}]);
  assert(waits.every(({signal}) => signal.aborted));
});
