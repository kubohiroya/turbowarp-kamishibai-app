import assert from 'node:assert/strict';
import {test} from 'vitest';
import {createDsl4TurboWarpStageActorTouchSource} from '../src/dsl4/platform/turbowarp-stage-actor-touch-source.js';

test('reports only primary in-stage clicks on the topmost named actor and unsubscribes', () => {
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 480,
    clientHeight: 360,
    getBoundingClientRect: () => ({left: 10, top: 20, width: 960, height: 720}),
  });
  const stage = {isStage: true, drawableID: 0};
  const hero = {isStage: false, drawableID: 7, isOriginal: true, getName: () => 'Hero'};
  const duplicate = {...hero, drawableID: 8};
  const clone = {
    isStage: false,
    isOriginal: false,
    drawableID: 9,
    getName: () => 'Template',
    lookupVariableByNameAndType: () => ({value: 'Other'}),
  };
  const targets = [stage, hero, clone];
  let hit = 7;
  let picks = 0;
  const renderer = {
    canvas,
    pick(x: number, y: number) {
      assert.equal(this, renderer);
      assert.deepEqual([x, y], [50, 75]);
      picks++;
      return hit;
    },
  };
  const source = createDsl4TurboWarpStageActorTouchSource({renderer, targets});
  assert(source);
  const events: unknown[] = [];
  const unsubscribe = source.subscribeActorTouchCandidate((value) => events.push(value));
  const down = (properties = {}) =>
    canvas.dispatchEvent(
      Object.assign(new Event('pointerdown'), {
        isPrimary: true,
        button: 0,
        clientX: 110,
        clientY: 170,
        ...properties,
      }),
    );
  down({isPrimary: false});
  down({button: 2});
  down({clientX: 9});
  assert.equal(picks, 0);
  down();
  targets.push(duplicate);
  down();
  hit = 0;
  down();
  hit = 9;
  down();
  unsubscribe();
  down();
  assert.equal(picks, 4);
  assert.deepEqual(
    events.map((event) => {
      const {timestamp, ...rest} = event as {timestamp: number};
      assert(Number.isFinite(timestamp));
      return rest;
    }),
    [
      {version: 1, actorId: 'Hero', primaryButton: true, topmost: true, actorNameUnique: true},
      {version: 1, actorId: 'Hero', primaryButton: true, topmost: true, actorNameUnique: false},
      {version: 1, actorId: 'Other', primaryButton: true, topmost: true, actorNameUnique: true},
    ],
  );
});

test('does not advertise actor touch for a host without a pickable canvas', () => {
  assert.equal(createDsl4TurboWarpStageActorTouchSource({renderer: {pick() {}}}), undefined);
});
