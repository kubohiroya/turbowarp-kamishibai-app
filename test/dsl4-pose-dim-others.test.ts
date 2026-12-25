import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  createDsl4PoseDimOthers,
  readDsl4PoseDimOthers,
} from '../src/dsl4/platform/pose-dim-others.js';
import {createDsl4PresentationSavePort} from '../src/dsl4/platform/presentation-save-port.js';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';

function cast(brightness: Readonly<Record<string, number>>) {
  const targets = new Map(
    Object.entries(brightness).map(([name, value]) => {
      const effects: Record<string, number> = {brightness: value, ghost: 0};
      return [
        name,
        {
          effects,
          setEffect(effect: string, next: number) {
            effects[effect] = next;
          },
        },
      ];
    }),
  );
  const dimmer = createDsl4PoseDimOthers({
    actors: Object.keys(brightness),
    brightness: -50,
    resolveActor(actorId) {
      const target = targets.get(actorId);
      if (!target) throw new Error(`missing ${actorId}`);
      return target;
    },
  });
  const levels = () => [...targets.values()].map(({effects}) => effects.brightness);
  return {targets, dimmer, levels};
}

test('darkens everyone but the actor awaited, and gives each brightness back', () => {
  const {dimmer, levels} = cast({Kichi: 0, Hachi: 10, Kuma: -80});
  dimmer.onPoseState({phase: 'waiting', target: 'Hachi'});
  assert.deepEqual(levels(), [-50, 10, -100]);
  dimmer.onPoseState({phase: 'charging', target: 'Hachi'});
  assert.deepEqual(levels(), [-50, 10, -100], 'repeated events do not darken further');
  dimmer.onPoseState({phase: 'waiting', target: 'Kichi'});
  assert.deepEqual(levels(), [0, -40, -100]);
  dimmer.onPoseState({phase: 'completed', target: 'Kichi'});
  assert.deepEqual(levels(), [0, 10, -80]);
  dimmer.onPoseState({phase: 'waiting', target: 'Kuma'});
  dimmer.onPoseState({phase: 'cancelled', target: 'Kuma'});
  assert.deepEqual(levels(), [0, 10, -80]);
  dimmer.onPoseState({phase: 'waiting', target: 'Kuma'});
  dimmer.dispose();
  assert.deepEqual(levels(), [0, 10, -80]);
});

test('an actor that has gone away does not keep the others from changing', () => {
  const {targets, dimmer, levels} = cast({Kichi: 0, Hachi: 0, Kuma: 0});
  targets.delete('Kichi');
  dimmer.onPoseState({phase: 'waiting', target: 'Kuma'});
  assert.deepEqual(levels(), [-50, 0]);
  targets.get('Hachi')!.setEffect = () => {
    throw new Error('gone');
  };
  dimmer.onPoseState({phase: 'completed', target: 'Kuma'});
});

test('a play saved while a pose is awaited keeps the brightness of the story', () => {
  const {targets, dimmer, levels} = cast({Kichi: 5, Hachi: 0});
  const port = createDsl4PresentationSavePort({
    targets: () => [...targets].map(([key, target]) => ({key, target})),
    video: () => null,
    readEffects: dimmer.readOwnEffects,
  });
  dimmer.onPoseState({phase: 'waiting', target: 'Hachi'});
  assert.deepEqual(levels(), [-45, 0]);
  const saved = JSON.stringify(port.capturePresentationState());
  assert.match(saved, /"brightness":5/u);
  assert.doesNotMatch(saved, /-45/u);
});

const source = (dimOthers: string) => `kamishibai: '4.0'
assets: {HeroIdle: costume:Hero, FriendIdle: costume:Friend}
actors: {Hero: HeroIdle, Friend: FriendIdle}
recognition: {feedback: {mode: presenter, dimOthers: ${dimOthers}}}
scenes: {opening: [{wait: 1}]}
`;

test('accepts the declared actors only, and darkens by half unless told otherwise', () => {
  const parse = (dimOthers: string) => dsl4TestSourceFrontend.parse(source(dimOthers));
  const accepted = parse('{actors: [Hero, Friend]}');
  assert.ok(accepted.ok, JSON.stringify(accepted.diagnostics));
  const {feedback} = accepted.storyDocument.recognition as {feedback: unknown};
  assert.deepEqual(readDsl4PoseDimOthers(feedback), {actors: ['Hero', 'Friend'], brightness: -50});
  assert.equal(readDsl4PoseDimOthers({mode: 'presenter'}), null);
  assert.deepEqual(
    parse('{actors: [Hero, Nobody]}').diagnostics.map(({code, range}) => [code, range.start.line]),
    [['K4-POSE-FEEDBACK-ACTOR-001', 4]],
  );
  for (const invalid of ['{actors: []}', '{brightness: -20}', '{actors: [Hero], brightness: 20}'])
    assert.equal(parse(invalid).ok, false, invalid);
});
