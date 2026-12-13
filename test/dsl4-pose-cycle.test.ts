import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'vitest';
import {createDsl4PoseCycle} from '../src/dsl4/pose-cycle.js';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';

const manual = await readFile(new URL('../docs/dsl4-pose-cycles.ja.md', import.meta.url), 'utf8');
const source = manual.match(/```yaml\n([\s\S]*?)```/)![1]!;

test('the manual example parses as a cycle story', () => {
  const result = dsl4TestSourceFrontend.parse(source);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
});

for (const [name, replacement] of [
  ['one pose', 'poses: [A]'],
  ['four poses', 'poses: [A, B, C, D]'],
  ['duplicate poses', 'poses: [A, A]'],
  ['zero repetitions', 'count: 0'],
  ['fractional repetitions', 'count: 1.5'],
  ['unsafe repetitions', 'count: 9007199254740992'],
  ['zero hold', 'holdSeconds: 0'],
  ['gap equal to hold', 'maxGapSeconds: 0.15'],
  ['negative gap', 'maxGapSeconds: -1'],
] as const) {
  test(`rejects ${name}`, () => {
    const key = replacement.split(':')[0]!;
    const result = dsl4TestSourceFrontend.parse(
      source.replace(new RegExp(`${key}: [^\n]+`), replacement),
    );
    assert.equal(result.ok, false);
  });
}

test('rejects steps and cycle together', () => {
  const result = dsl4TestSourceFrontend.parse(
    source.replace('          cycle:', '          steps: [{pose: A}]\n          cycle:'),
  );
  assert.equal(result.ok, false);
});

test('uses the default hold when validating the maximum gap', () => {
  const result = dsl4TestSourceFrontend.parse(
    source
      .replace('            holdSeconds: 0.15\n', '')
      .replace('maxGapSeconds: 4', 'maxGapSeconds: 0.1'),
  );
  assert.equal(result.ok, false);
});

test('requires uninterrupted holding and accepts a transition exactly at the maximum gap', () => {
  const tracker = createDsl4PoseCycle({
    poses: ['A', 'B'],
    count: 1,
    maxGapSeconds: 1,
    holdSeconds: 0.1,
  });
  const sample = (time: number, actual: string) =>
    tracker.sample(time, (expected) => ({confidence: 0.9, matches: actual === expected}));
  sample(0, 'A');
  sample(100, 'A');
  sample(900, 'B');
  sample(950, 'other');
  sample(1000, 'B');
  assert.equal(sample(1100, 'B').progress, 0);
  assert.equal(sample(1200, 'A').pose, 'A');
  assert.equal(sample(1300, 'A').progress, 1);
});

test('a gap over the limit drops completed laps and the pending hold', () => {
  const tracker = createDsl4PoseCycle({
    poses: ['A', 'B'],
    count: 2,
    maxGapSeconds: 1,
    holdSeconds: 0.1,
  });
  const sample = (time: number, actual: string) =>
    tracker.sample(time, (expected) => ({confidence: 0.9, matches: actual === expected}));
  for (const [time, label] of [
    [0, 'A'],
    [100, 'A'],
    [200, 'B'],
    [300, 'B'],
    [400, 'A'],
  ] as const)
    sample(time, label);
  assert.equal(sample(500, 'A').progress, 0.5);
  sample(1500, 'B');
  const reset = sample(1501, 'B');
  assert.equal(reset.progress, 0);
  assert.equal(reset.pose, 'A');
  assert.equal(reset.matches, false);
  sample(1600, 'A');
  assert.equal(sample(1700, 'A').progress, 0);
  assert.equal(sample(1800, 'B').pose, 'B');
});
