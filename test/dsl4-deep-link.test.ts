import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  resolveDsl4DeepLink,
  validateDsl4DeepLinkLabels,
  type Dsl4DeepLinkProgress,
} from '../src/dsl4/deep-link.js';

const scenes = [
  {id: 'opening', actions: [{wait: 1}, {say: {}}, {say: {}}]},
  {id: 'middle', actions: [{wait: 1}, {wait: 2}]},
  {id: 'ending', actions: []},
];

function progress({
  completed = [],
  started = [],
}: {completed?: string[]; started?: string[]}): Dsl4DeepLinkProgress {
  return {
    hasCompleted: (sceneId) => completed.includes(sceneId),
    hasStarted: (sceneId) => started.includes(sceneId) || completed.includes(sceneId),
  };
}

const labels = {
  intro: {scene: 'opening'},
  bow: {scene: 'opening', action: 2},
  second: {scene: 'middle', action: 1},
};

test('validation accepts scene and action labels within range', () => {
  assert.deepEqual(validateDsl4DeepLinkLabels(labels, scenes), []);
});

test('validation reports unknown scenes, out-of-range actions and bad names', () => {
  const problems = validateDsl4DeepLinkLabels(
    {
      missing: {scene: 'nowhere'},
      far: {scene: 'opening', action: 9},
      negative: {scene: 'opening', action: -1},
      'bad name': {scene: 'opening'},
      empty: {scene: 'ending'},
    },
    scenes,
  );
  assert.equal(problems.length, 5);
  assert.ok(problems.some((message) => message.includes('does not exist')));
  assert.ok(problems.some((message) => message.includes('out of range')));
  assert.ok(problems.some((message) => message.includes('non-negative integer')));
  assert.ok(problems.some((message) => message.includes('letters, digits')));
  assert.ok(problems.some((message) => message.includes('no actions')));
});

test('a cleared scene opens at any of its actions', () => {
  const decision = resolveDsl4DeepLink({
    label: 'bow',
    labels,
    progress: progress({completed: ['opening']}),
  });
  assert.deepEqual(decision, {ok: true, sceneId: 'opening', actionIndex: 2});
});

test('a started, uncleared scene opens only at its first action', () => {
  const at = (label: string) =>
    resolveDsl4DeepLink({label, labels, progress: progress({started: ['opening']})});
  assert.deepEqual(at('intro'), {ok: true, sceneId: 'opening', actionIndex: 0});
  assert.deepEqual(at('bow'), {ok: false, code: 'not-cleared', label: 'bow'});
});

test('an unstarted, uncleared scene cannot be entered by a direct link', () => {
  for (const label of ['intro', 'second']) {
    assert.deepEqual(resolveDsl4DeepLink({label, labels, progress: progress({})}), {
      ok: false,
      code: 'not-cleared',
      label,
    });
  }
});

test('the tutorial profile opens any label without progress', () => {
  assert.deepEqual(
    resolveDsl4DeepLink({label: 'second', labels, unrestricted: true, progress: progress({})}),
    {ok: true, sceneId: 'middle', actionIndex: 1},
  );
});

test('an unknown label is refused', () => {
  assert.deepEqual(
    resolveDsl4DeepLink({label: 'nope', labels, progress: progress({completed: ['opening']})}),
    {ok: false, code: 'unknown-label', label: 'nope'},
  );
});
