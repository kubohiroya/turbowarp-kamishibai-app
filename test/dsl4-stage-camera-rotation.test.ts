import assert from 'node:assert/strict';
import {test, vi} from 'vitest';

import {cameraSourceRuntimeKey} from '@kubohiroya/turbowarp-camera-source/runtime';
import {connectDsl4StageCameraRotation} from '../src/dsl4/platform/stage-camera-rotation.js';

function stage(initialAngle: string, canCapture = true) {
  let angle = initialAngle;
  const getPropertyValue = vi.fn(() => angle);
  const orientation = new EventTarget();
  const browser = Object.assign(new EventTarget(), {
    screen: {orientation},
    getComputedStyle: () => ({getPropertyValue}),
  });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: {defaultView: browser},
    ...(canCapture ? {captureStream: vi.fn()} : {}),
  });
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    browser,
    orientation,
    getPropertyValue,
    setAngle(next: string) {
      angle = next;
    },
  };
}

test('the shared pose camera gets the inverse CSS rotation before acquisition and as it changes', () => {
  const host = stage('90deg');
  const camera = {acquireCamera: vi.fn(), setCameraFrameRotation: vi.fn()};
  const onError = vi.fn();
  const connection = connectDsl4StageCameraRotation({
    runtime: {[cameraSourceRuntimeKey]: camera},
    canvas: host.canvas,
    onError,
  });
  assert.ok(connection);
  assert.deepEqual(camera.setCameraFrameRotation.mock.calls, [['pose', 270]]);
  assert.equal(camera.setCameraFrameRotation.mock.contexts[0], camera);
  assert.deepEqual(host.getPropertyValue.mock.calls.at(-1), ['--dsl4-stage-rotation']);

  host.setAngle('-90deg');
  host.orientation.dispatchEvent(new Event('change'));
  host.browser.dispatchEvent(new Event('orientationchange'));
  host.setAngle('180deg');
  host.canvas.dispatchEvent(new Event('dsl4-stage-rotation-change'));
  host.setAngle('45deg');
  host.browser.dispatchEvent(new Event('resize'));
  host.setAngle('0deg');
  connection.sync();
  connection.dispose();
  host.setAngle('90deg');
  host.orientation.dispatchEvent(new Event('change'));
  host.browser.dispatchEvent(new Event('orientationchange'));
  host.browser.dispatchEvent(new Event('resize'));
  host.canvas.dispatchEvent(new Event('dsl4-stage-rotation-change'));
  connection.sync();
  connection.dispose();
  assert.deepEqual(camera.setCameraFrameRotation.mock.calls, [
    ['pose', 270],
    ['pose', 90],
    ['pose', 180],
    ['pose', 0],
    ['pose', null],
  ]);
  assert.equal(onError.mock.calls.length, 0);
});

test('older Camera Source and a failed early registration preserve ordinary camera startup', () => {
  const host = stage('');
  const onError = vi.fn();
  const camera = {acquireCamera: vi.fn()};
  const runtime = {[cameraSourceRuntimeKey]: camera};
  assert.equal(connectDsl4StageCameraRotation({runtime, canvas: host.canvas, onError}), null);
  assert.equal(host.getPropertyValue.mock.calls.length, 0);

  const failure = new Error('camera already active');
  const setCameraFrameRotation = vi.fn().mockImplementationOnce(() => {
    throw failure;
  });
  Object.assign(camera, {setCameraFrameRotation});
  const connection = connectDsl4StageCameraRotation({runtime, canvas: host.canvas, onError});
  assert.ok(connection);
  assert.deepEqual(onError.mock.calls, [[failure]]);
  connection.sync();
  connection.dispose();
  assert.deepEqual(setCameraFrameRotation.mock.calls, [
    ['pose', 0],
    ['pose', 0],
    ['pose', null],
  ]);
});

test('a browser without canvas video capture keeps ordinary camera startup', () => {
  const host = stage('90deg', false);
  const camera = {acquireCamera: vi.fn(), setCameraFrameRotation: vi.fn()};
  assert.equal(
    connectDsl4StageCameraRotation({
      runtime: {[cameraSourceRuntimeKey]: camera},
      canvas: host.canvas,
      onError: vi.fn(),
    }),
    null,
  );
  assert.equal(camera.setCameraFrameRotation.mock.calls.length, 0);
});
