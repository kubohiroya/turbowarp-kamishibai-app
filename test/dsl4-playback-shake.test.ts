import assert from 'node:assert/strict';
import {test, vi} from 'vitest';

import {createDsl4PlaybackShake} from '../src/dsl4/platform/playback-shake.js';
import {requireDefined} from './helpers/require-value.ts';

function fixture({
  requestPermission,
  supported = true,
  secure = true,
}: {
  requestPermission?: () => Promise<PermissionState>;
  supported?: boolean;
  secure?: boolean;
} = {}) {
  const userActivation = {isActive: false};
  const document = {visibilityState: 'visible'};
  const view = Object.assign(new EventTarget(), {
    isSecureContext: secure,
    DeviceMotionEvent: supported ? Object.assign(class {}, {requestPermission}) : undefined,
    document,
    navigator: {userActivation},
  });
  let canOpen = true;
  const onShake = vi.fn();
  const detector = createDsl4PlaybackShake({
    view: view as unknown as Window,
    canOpen: () => canOpen,
    onShake,
  });
  function motion(timeStamp: number, linearX: number | null, gravityX?: number, gravityZ = 9.81) {
    const event = Object.assign(new Event('devicemotion'), {
      acceleration: {x: linearX, y: null, z: null},
      accelerationIncludingGravity:
        gravityX === undefined ? null : {x: gravityX, y: 0, z: gravityZ},
    });
    Object.defineProperty(event, 'timeStamp', {value: timeStamp});
    view.dispatchEvent(event);
  }
  function shake(time: number) {
    for (const [index, peak] of [18, -18, 18].entries()) motion(time + index * 70, peak);
  }
  return {
    detector,
    motion,
    shake,
    onShake,
    document,
    userActivation,
    setCanOpen(value: boolean) {
      canOpen = value;
    },
  };
}

test('requires three opposing acceleration peaks and waits for quiet before rearming', () => {
  const {detector, motion, shake, onShake} = fixture();
  requireDefined(detector, 'a motion listener').setPlaying(true);
  motion(0, 0);
  motion(70, 3);
  motion(140, -3);
  motion(300, 18);
  motion(360, -18);
  assert.equal(onShake.mock.calls.length, 0);
  shake(1_100);
  assert.equal(onShake.mock.calls.length, 1);

  shake(1_310);
  shake(1_520);
  assert.equal(onShake.mock.calls.length, 1);
  shake(2_100);
  assert.equal(onShake.mock.calls.length, 2);
});

test('uses gravity-inclusive data when needed and rejects tilting at constant gravity', () => {
  const {detector, motion, onShake} = fixture();
  requireDefined(detector, 'a motion listener').setPlaying(true);
  motion(0, null, 0);
  for (const [index, direction] of [1, -1, 1, -1, 1].entries()) {
    motion(75 + index * 75, null, direction * 9.81, 0);
  }
  assert.equal(onShake.mock.calls.length, 0);

  motion(1_000, null, 0);
  motion(1_075, null, 21);
  motion(1_150, null, -21);
  motion(1_225, null, 21);
  assert.equal(onShake.mock.calls.length, 1);
});

test('only listens during playback and ignores hidden pages or blocked settings shortcuts', () => {
  const {detector, document, motion, onShake, setCanOpen, shake} = fixture();
  const input = requireDefined(detector, 'a motion listener');
  shake(0);
  input.setPlaying(true);
  document.visibilityState = 'hidden';
  shake(300);
  document.visibilityState = 'visible';
  setCanOpen(false);
  shake(600);
  setCanOpen(true);
  motion(820, -18);
  motion(890, 18);
  input.setPlaying(false);
  input.setPlaying(true);
  motion(960, -18);
  assert.equal(onShake.mock.calls.length, 0);
  shake(1_700);
  input.setPlaying(false);
  shake(2_500);
  assert.equal(onShake.mock.calls.length, 1);
  input.setPlaying(true);
  shake(3_500);
  assert.equal(onShake.mock.calls.length, 2);
});

test('requests permission in user activation and starts listening after a grant', async () => {
  const requestPermission = vi.fn(async () => 'granted' as const);
  const {detector, onShake, shake, userActivation} = fixture({requestPermission});
  const input = requireDefined(detector, 'a motion listener');
  input.setPlaying(true);
  input.requestPermission();
  shake(0);
  assert.equal(requestPermission.mock.calls.length, 0);
  assert.equal(onShake.mock.calls.length, 0);
  userActivation.isActive = true;
  input.requestPermission();
  input.requestPermission();
  await Promise.resolve();
  shake(1_000);
  assert.equal(requestPermission.mock.calls.length, 1);
  assert.equal(onShake.mock.calls.length, 1);
});

test('keeps the sensor inactive when denied, unsupported, or outside a secure context', async () => {
  assert.equal(fixture({supported: false}).detector, undefined);
  assert.equal(fixture({secure: false}).detector, undefined);
  const requestPermission = vi.fn(async () => 'denied' as const);
  const {detector, onShake, shake, userActivation} = fixture({requestPermission});
  const input = requireDefined(detector, 'a motion listener');
  userActivation.isActive = true;
  input.requestPermission();
  await Promise.resolve();
  input.setPlaying(true);
  input.requestPermission();
  shake(1_000);
  assert.equal(requestPermission.mock.calls.length, 1);
  assert.equal(onShake.mock.calls.length, 0);
});
