import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  createDsl4StageOverlayTransitionPort,
  createDsl4TurboWarpTransitionPort,
} from '../src/dsl4/platform/turbowarp-transition-port.js';
import {thrown} from './helpers/thrown-error.ts';

function clockFixture() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    timing: {
      now: () => now,
      scheduler: {
        setTimeout(callback: () => void) {
          const id = nextId++;
          timers.set(id, callback);
          return id;
        },
        clearTimeout(id: number) {
          timers.delete(id);
        },
      },
      frameMilliseconds: 50,
    },
    tick(milliseconds: number) {
      now += milliseconds;
      const callbacks = [...timers.values()];
      timers.clear();
      for (const callback of callbacks) callback();
    },
    pendingCount: () => timers.size,
  };
}

function fixture(initialBrightness = 0) {
  const clock = clockFixture();
  const calls: [string, number][] = [];
  const stage = {
    isStage: true,
    effects: {brightness: initialBrightness},
    setEffect(name: string, value: number) {
      calls.push([name, value]);
      (this.effects as Record<string, number>)[name] = value;
    },
  };
  const port = createDsl4TurboWarpTransitionPort({
    runtimeHost: {getStageTarget: () => stage},
    ...clock.timing,
  });
  return {...clock, calls, port, stage};
}

function overlayFixture() {
  const clock = clockFixture();
  const overlays = new Map<string, number>();
  const target = {animate: () => assert.fail('The opacity timeline owns rendering')};
  const port = createDsl4StageOverlayTransitionPort({
    getSurface: () => ({
      target,
      createOverlay(color) {
        return {
          target,
          setOpacity: (opacity) => overlays.set(color, opacity),
          dispose: () => overlays.delete(color),
        };
      },
    }),
    ...clock.timing,
  });
  return {...clock, port, overlays};
}

function context(controller = new AbortController()) {
  return {controller, value: {signal: controller.signal}};
}

test('renders every DSL 3.2 brightness transition to its exact endpoint', async () => {
  for (const [effect, initial, endpoint] of [
    ['fadeOut', 0, -100],
    ['fadeUp', -100, 0],
    ['fadeToWhite', 0, 100],
    ['fadeFromWhite', 100, 0],
  ] as const) {
    const current = fixture(initial);
    const operation = current.port.transition({effect, seconds: 1}, context().value);
    current.tick(500);
    assert.equal(current.stage.effects.brightness, initial + (endpoint - initial) * 0.5);
    current.tick(500);
    await operation;
    assert.equal(current.stage.effects.brightness, endpoint);
    assert.equal(current.pendingCount(), 0);
  }

  const reset = fixture(-65);
  await reset.port.transition({effect: 'reset', seconds: 0}, context().value);
  assert.equal(reset.stage.effects.brightness, 0);
});

test('commits the endpoint synchronously before an aborted transition rejects', async () => {
  const current = fixture();
  const active = context();
  const operation = current.port.transition({effect: 'fadeOut', seconds: 1}, active.value);
  current.tick(250);
  assert.equal(current.stage.effects.brightness, -25);

  active.controller.abort('rehearsal-next-action');
  assert.equal(current.stage.effects.brightness, -100);
  await assert.rejects(operation, (error) => thrown(error).name === 'AbortError');
  assert.equal(current.pendingCount(), 0);
});

test('rejects unsupported effects and malformed TurboWarp contracts', () => {
  const current = fixture();
  assert.throws(
    () => current.port.transition({effect: 'dissolve', seconds: 1}, context().value),
    /supported effect/u,
  );
  assert.throws(
    () => createDsl4TurboWarpTransitionPort({runtimeHost: {getStageTarget: () => null}}),
    /Stage target/u,
  );
  assert.throws(
    // `runtime` is not an option this factory takes; supplying it is what the case proves.
    () =>
      createDsl4TurboWarpTransitionPort({
        runtime: {getTargetForStage: () => ({})},
      } as unknown as Parameters<typeof createDsl4TurboWarpTransitionPort>[0]),
    /injected TurboWarp runtime host/u,
  );
  current.port.dispose();
  assert.throws(
    () => current.port.transition({effect: 'reset', seconds: 0}, context().value),
    /disposed/u,
  );
});

test('keeps black and white covers at the fade endpoint, then releases them over the next scene', async () => {
  for (const [out, up, hex, color] of [
    ['fadeOut', 'fadeUp', '#000000', 'black'],
    ['fadeToWhite', 'fadeFromWhite', '#ffffff', 'white'],
  ] as const) {
    const {port, overlays, tick, pendingCount} = overlayFixture();
    let completed = false;
    const fadeOut = port
      .transition({effect: out, seconds: 1, layer: 'overlay', holdSeconds: 0.25}, context().value)
      .then(() => (completed = true));

    tick(500);
    assert.deepEqual([...overlays], [[hex, 0.5]]);
    tick(500);
    assert.deepEqual([...overlays], [[hex, 1]]);
    tick(249);
    await Promise.resolve();
    assert.equal(completed, false);
    tick(1);
    await fadeOut;
    assert.deepEqual(port.capture(), {color, opacity: 1});
    assert.equal(pendingCount(), 0);

    const fadeIn = port.transition({effect: up, seconds: 1, layer: 'overlay'}, context().value);
    tick(500);
    assert.deepEqual([...overlays], [[hex, 0.5]]);
    tick(500);
    await fadeIn;
    assert.equal(overlays.size, 0);
    assert.equal(port.capture(), null);
  }
});

test('commits the cover on skip and validates, restores and releases its saved state', async () => {
  const {port, overlays, tick, pendingCount} = overlayFixture();
  const active = context();
  const fadeOut = port.transition(
    {effect: 'fadeToWhite', seconds: 1, layer: 'overlay', holdSeconds: 45},
    active.value,
  );
  tick(250);
  active.controller.abort('navigation.nextAction');
  assert.deepEqual(port.capture(), {color: 'white', opacity: 1});
  await assert.rejects(fadeOut, (error) => thrown(error).name === 'AbortError');
  assert.equal(pendingCount(), 0);

  const saved = port.validate(port.capture());
  await port.transition({effect: 'reset', layer: 'overlay', seconds: 0}, context().value);
  assert.equal(overlays.size, 0);
  port.apply(saved);
  assert.deepEqual([...overlays], [['#ffffff', 1]]);
  assert.throws(
    () => port.validate({color: 'white', opacity: 150}),
    /Invalid saved stage overlay/u,
  );
  port.dispose();
  assert.equal(overlays.size, 0);
  assert.equal(pendingCount(), 0);
});
