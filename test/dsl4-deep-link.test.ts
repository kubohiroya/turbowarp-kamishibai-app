import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  collectDsl4DeepLinkTargets,
  resolveDsl4DeepLink,
  type Dsl4DeepLinkProgress,
} from '../src/dsl4/deep-link.js';

// Scenes as the normalized story exposes them: the stableId sits on the action itself.
const scenes = [
  {
    id: 'opening',
    actions: [
      {kind: 'Action', command: 'wait', args: {seconds: 1}, stableId: 'intro'},
      {kind: 'Action', command: 'say', args: {}},
      {kind: 'Action', command: 'say', args: {}, stableId: 'bow'},
    ],
  },
  {
    id: 'middle',
    actions: [
      {kind: 'Action', command: 'wait', args: {seconds: 1}},
      {kind: 'Action', command: 'wait', args: {seconds: 2}, stableId: 'second'},
    ],
  },
  {id: 'ending', actions: []},
];

function progress({
  completed = [],
  started = [],
}: {
  completed?: string[];
  started?: string[];
}): Dsl4DeepLinkProgress {
  return {
    hasCompleted: (sceneId) => completed.includes(sceneId),
    hasStarted: (sceneId) => started.includes(sceneId) || completed.includes(sceneId),
  };
}

const {targets, problems} = collectDsl4DeepLinkTargets(scenes);

test('stableId values index their scene and action without problems', () => {
  assert.deepEqual(problems, []);
  assert.deepEqual(
    [...targets.entries()],
    [
      ['intro', {sceneId: 'opening', actionIndex: 0}],
      ['bow', {sceneId: 'opening', actionIndex: 2}],
      ['second', {sceneId: 'middle', actionIndex: 1}],
    ],
  );
});

test('a duplicated stableId is reported and not indexed', () => {
  const duplicated = collectDsl4DeepLinkTargets([
    {id: 'a', actions: [{command: 'wait', args: {seconds: 1}, stableId: 'same'}]},
    {id: 'b', actions: [{command: 'wait', args: {seconds: 1}, stableId: 'same'}]},
  ]);
  assert.equal(duplicated.problems.length, 1);
  assert.ok(duplicated.problems[0]!.includes('"same"'));
  assert.equal(duplicated.targets.has('same'), false);
});

test('a cleared scene opens at any of its actions', () => {
  assert.deepEqual(
    resolveDsl4DeepLink({label: 'bow', targets, progress: progress({completed: ['opening']})}),
    {ok: true, sceneId: 'opening', actionIndex: 2},
  );
});

test('a started, uncleared scene opens only at its first action', () => {
  const at = (label: string) =>
    resolveDsl4DeepLink({label, targets, progress: progress({started: ['opening']})});
  assert.deepEqual(at('intro'), {ok: true, sceneId: 'opening', actionIndex: 0});
  assert.deepEqual(at('bow'), {ok: false, code: 'not-cleared', label: 'bow'});
});

test('an unstarted, uncleared scene cannot be entered by a direct link', () => {
  for (const label of ['intro', 'second']) {
    assert.deepEqual(resolveDsl4DeepLink({label, targets, progress: progress({})}), {
      ok: false,
      code: 'not-cleared',
      label,
    });
  }
});

test('the tutorial profile opens any label without progress', () => {
  assert.deepEqual(
    resolveDsl4DeepLink({label: 'second', targets, unrestricted: true, progress: progress({})}),
    {ok: true, sceneId: 'middle', actionIndex: 1},
  );
});

test('an unknown label is refused', () => {
  assert.deepEqual(
    resolveDsl4DeepLink({label: 'nope', targets, progress: progress({completed: ['opening']})}),
    {ok: false, code: 'unknown-label', label: 'nope'},
  );
});
