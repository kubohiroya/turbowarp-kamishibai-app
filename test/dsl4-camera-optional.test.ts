import assert from 'node:assert/strict';
import {test, vi} from 'vitest';

import {createDsl4CameraParticipationButton} from '../src/dsl4/platform/camera-participation-button.js';
import {
  createDsl4CameraParticipation,
  readDsl4SharedPoseCameraRunning,
} from '../src/dsl4/platform/camera-participation.js';
import {createDsl4RuntimeController} from '../src/dsl4/runtime-controller.js';
import {deferred} from './helpers/async-test-helpers.ts';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';
import {createFakeDocument, type FakeElement} from './helpers/fake-dom.ts';

function source({camera = '  camera: optional\n', actions = ''} = {}) {
  return `kamishibai: '4.0'
assets:
  Cheer: sound
  HeroIdle: costume:Hero
  HeroHelp: costume:Hero
  RescuePose:
    kind: recognitionModel
    file: pose-models/rescue
actors:
  Hero: HeroIdle
recognition:
${camera}  navigation:
    allowSkip: false
scenes:
  first:
    recognitionModel: RescuePose
    actions:
${actions}
  second:
    - wait: 0.1
`;
}

const poseActions = `      - Hero.pose:
          steps:
            - {pose: help, skin: HeroHelp, sound: Cheer}
            - {pose: stand}`;

function parse(text: string) {
  const result = dsl4TestSourceFrontend.parse(text);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  if (!result.ok) throw new Error('unreachable');
  return result.storyDocument;
}

const codes = (text: string) =>
  dsl4TestSourceFrontend.parse(text).diagnostics.map(({code}) => code);

test('accepts required and optional cameras and leaves an omitted one out of the story', () => {
  const recognition = (text: string) => parse(text).recognition as Record<string, unknown>;
  assert.equal(recognition(source({actions: poseActions})).camera, 'optional');
  assert.equal(
    recognition(source({camera: '  camera: required\n', actions: poseActions})).camera,
    'required',
  );
  assert.equal(
    Object.hasOwn(recognition(source({camera: '', actions: poseActions})), 'camera'),
    false,
  );
  assert.ok(codes(source({camera: '  camera: never\n', actions: poseActions})).length > 0);
});

test('refuses routes that only a camera can take while the camera is optional', () => {
  const route = `      - poseInputToChangeScene:
          help: second`;
  assert.deepEqual(codes(source({actions: route})), ['K4-CAMERA-OPTIONAL-001']);
  assert.deepEqual(codes(source({camera: '', actions: route})), []);

  // Every choice option already needs an input besides its pose, so a pose may be offered there.
  const choice = `      - choice:
          options:
            rescue: {scene: second, pose: help, key: KeyR}`;
  assert.deepEqual(codes(source({actions: choice})), []);
});

function controllerFixture(
  text: string,
  waitForPose: () => unknown,
  prepare: (payload: Readonly<Record<string, unknown>>) => unknown = () => undefined,
) {
  const calls: unknown[] = [];
  const controller = createDsl4RuntimeController({
    storyDocument: parse(text),
    port: {
      setSkin: async ({skin}: Readonly<Record<string, unknown>>) => void calls.push(['skin', skin]),
      bgm: async ({sound}: Readonly<Record<string, unknown>>) => void calls.push(['sound', sound]),
      wait: async () => {},
      waitForPose: async () => {
        calls.push(['pose']);
        return waitForPose();
      },
    },
    assetLifecycle: {
      prepare,
      async setLoading() {},
      async releaseAssets() {},
      async release() {},
    },
  });
  const unavailable = () =>
    (controller.getTrace() as readonly {type: string; details: unknown}[])
      .filter(({type}) => type === 'pose.step.unavailable')
      .map(({details}) => details);
  return {calls, controller, unavailable};
}

test('passes each pose step without its sound while recognition is unavailable', async () => {
  const fixture = controllerFixture(source({actions: poseActions}), () => ({
    outcome: 'unavailable',
    reason: 'declined',
  }));
  assert.equal((await fixture.controller.start()).status, 'finished');
  assert.deepEqual(fixture.calls, [['skin', 'HeroHelp'], ['pose'], ['pose']]);
  assert.deepEqual(fixture.unavailable(), [
    {stepIndex: 0, reason: 'declined'},
    {stepIndex: 1, reason: 'declined'},
  ]);
});

test('goes on without a recognition model only while the camera is optional', async () => {
  const prepare = async ({assetIds}: Readonly<Record<string, unknown>>) => {
    if ((assetIds as string[]).includes('RescuePose')) throw new Error('model offline');
  };
  const optional = controllerFixture(source({actions: poseActions}), () => undefined, prepare);
  assert.equal((await optional.controller.start()).status, 'finished');
  assert.deepEqual(optional.calls, [['skin', 'HeroHelp']]);
  assert.deepEqual(optional.unavailable()[0], {
    stepIndex: 0,
    reason: 'model',
    message: 'model offline',
  });

  const required = controllerFixture(
    source({camera: '', actions: poseActions}),
    () => undefined,
    prepare,
  );
  assert.equal((await required.controller.start()).status, 'failed');
});

test('holds one choice per run and tells a disconnection from switching cameras', async () => {
  let joined = false;
  let running: boolean | null = true;
  let time = 0;
  const lost: unknown[] = [];
  const participation = createDsl4CameraParticipation({
    readJoined: () => joined,
    isCameraRunning: () => running,
    onUnavailable: (error) => lost.push(error),
    now: () => time,
  });
  const start = vi.fn(async () => true);
  participation.begin();
  joined = true;
  assert.equal(participation.getUnavailableReason(), 'declined', 'joining midway is not offered');
  assert.equal(await participation.startCamera(start), false);
  assert.equal(start.mock.calls.length, 0);

  participation.begin();
  assert.equal(await participation.startCamera(start), true);
  running = false;
  assert.equal(participation.getUnavailableReason(), null);
  time = 1900;
  assert.equal(participation.getUnavailableReason(), null);
  running = true;
  assert.equal(participation.getUnavailableReason(), null);
  running = false;
  time = 3000;
  assert.equal(participation.getUnavailableReason(), null, 'the grace period starts again');
  time = 5000;
  assert.equal(participation.getUnavailableReason(), 'camera');
  running = true;
  assert.equal(participation.getUnavailableReason(), 'camera');
  assert.equal(lost.length, 1);

  participation.begin();
  await assert.rejects(
    participation.startCamera(async () => {
      throw new Error('denied');
    }),
    /denied/u,
  );
  assert.equal(participation.getUnavailableReason(), 'camera');
  assert.equal(lost.length, 2);
});

test('reads the shared pose camera and answers null without Camera Source', () => {
  const isCameraRunning = vi.fn(() => true);
  assert.equal(
    readDsl4SharedPoseCameraRunning({ext_kubohiroyacamerasource: {isCameraRunning}}),
    true,
  );
  assert.deepEqual(isCameraRunning.mock.calls, [[{CAMERA_ID: 'pose'}]]);
  assert.equal(readDsl4SharedPoseCameraRunning({}), null);
  assert.equal(readDsl4SharedPoseCameraRunning(null), null);
});

test('drops a camera that arrives after the viewer cancelled or the title closed', async () => {
  const document = createFakeDocument();
  const container = document.createElement('div');
  const track = {stop: vi.fn()};
  let answer = deferred<{getTracks(): (typeof track)[]}>();
  const adopt = vi.fn(async () => {});
  const release = vi.fn();
  const errors: unknown[] = [];
  const control = createDsl4CameraParticipationButton({
    document: document as unknown as Document,
    container: container as unknown as {append(...nodes: Node[]): void},
    labels: {join: 'join', starting: 'starting', joined: 'joined', unavailable: 'unavailable'},
    openCamera: () => answer.promise,
    adopt,
    release,
    onError: (error) => errors.push(error),
  });
  const root = container.children[0] as FakeElement;
  const [button, status] = root.children as [FakeElement, FakeElement];
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  button.click();
  assert.equal(button.textContent, 'starting');
  button.click();
  assert.equal(button.textContent, 'join');
  answer.resolve({getTracks: () => [track]});
  await settle();
  assert.equal(track.stop.mock.calls.length, 1);
  assert.equal(adopt.mock.calls.length, 0);
  assert.equal(button.textContent, 'join');

  answer = deferred();
  button.click();
  answer.reject(new Error('denied'));
  await settle();
  assert.equal(status.textContent, 'unavailable');
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(errors.length, 1);

  answer = deferred();
  button.click();
  control.dispose();
  answer.resolve({getTracks: () => [track]});
  await settle();
  assert.equal(track.stop.mock.calls.length, 2);
  assert.equal(container.children.length, 0);
});
