import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'vitest';

import {createDsl4ProductionSourceFrontend} from '../src/builder/index.js';
import {createDsl4RuntimeController} from '../src/dsl4/index.js';
import {createDsl4RuntimeStateExpressionComposition} from '../src/dsl4/runtime-variable-surface.js';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';
import {requireRecord} from './helpers/require-value.ts';
import {thrown} from './helpers/thrown-error.ts';

type Variables = Readonly<Record<string, string | number | boolean>>;

/** A stand-in for the Runtime Expression value evaluator, for the expressions these tests use. */
function evaluateValue(expression: string, variables: Variables) {
  switch (expression) {
    case 'score + 1':
      return Number(variables.score) + 1;
    case 'score * 2':
      return Number(variables.score) * 2;
    case '"Hi " + name':
      return `Hi ${String(variables.name)}`;
    case 'score > 2':
      return Number(variables.score) > 2;
    default:
      throw Object.assign(new Error('unexpected expression'), {
        code: 'RUNTIME_EXPRESSION_UNKNOWN_VARIABLE',
      });
  }
}

function parse(scene: string, variables = 'variables: {score: 1, name: Taro, done: false}\n') {
  return dsl4TestSourceFrontend.parse(
    `kamishibai: '4.0'
${variables}scenes:
  opening:
${scene}
  ending: []
`,
    {sourceId: 'expressions.kamishibai.yaml'},
  );
}

function storyOf(result: ReturnType<typeof parse>) {
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.storyDocument as Readonly<Record<string, unknown>>;
}

function codes(result: ReturnType<typeof parse>) {
  return result.diagnostics.map((diagnostic) => thrown(diagnostic).code);
}

test('setVariable takes either a value or an expression, not both and not neither', () => {
  storyOf(parse(`    - setVariable: {name: score, expression: score + 1}`));
  for (const args of ['{name: score, value: 2, expression: score + 1}', '{name: score}']) {
    const result = parse(`    - setVariable: ${args}`);
    assert.equal(result.ok, false, args);
    assert.ok(
      codes(result).some((code) => String(code).startsWith('K4-SCHEMA')),
      `${args}: ${String(codes(result))}`,
    );
  }
});

test('an expression is evaluated against the variables the action started with', async () => {
  const story = storyOf(
    parse(`    - setVariable: {name: score, expression: score + 1}
    - setVariable: {name: score, expression: score * 2}
    - setVariable: {name: name, expression: '"Hi " + name'}
    - setVariable: {name: done, expression: score > 2}
    - goto: ending`),
  );
  const seen: unknown[] = [];
  const controller = createDsl4RuntimeController({
    storyDocument: story,
    port: {},
    evaluateValue(expression, variables) {
      seen.push([expression, variables.score]);
      return evaluateValue(expression, variables);
    },
  });
  await controller.start();
  assert.equal(controller.getState().status, 'finished');
  const {score, name, done} = requireRecord(controller.getState().variables, 'the variables');
  assert.deepEqual({score, name, done}, {score: 4, name: 'Hi Taro', done: true});
  // Each action commits before the next starts, so the second expression sees score 2.
  assert.deepEqual(seen.slice(0, 2), [
    ['score + 1', 1],
    ['score * 2', 2],
  ]);
});

test('an expression whose value has another type fails the action and writes nothing', async () => {
  const story = storyOf(parse(`    - setVariable: {name: name, expression: score + 1}`));
  const controller = createDsl4RuntimeController({storyDocument: story, port: {}, evaluateValue});
  await controller.start();
  assert.equal(controller.getState().status, 'failed');
  assert.equal(
    requireRecord(controller.getState().diagnostic, 'the diagnostic').code,
    'K4-VARIABLE-WRITE-TYPE',
  );
  assert.equal(requireRecord(controller.getState().variables, 'the variables').name, 'Taro');
});

test('an expression failure is reported as a runtime expression diagnostic', async () => {
  const story = storyOf(parse(`    - setVariable: {name: score, expression: missing + 1}`));
  const controller = createDsl4RuntimeController({storyDocument: story, port: {}, evaluateValue});
  await controller.start();
  assert.equal(controller.getState().status, 'failed');
  assert.equal(
    requireRecord(controller.getState().diagnostic, 'the diagnostic').code,
    'K4-EXPRESSION-VARIABLE-UNKNOWN',
  );
});

test('without a value evaluator an expression fails instead of writing a guess', async () => {
  const story = storyOf(parse(`    - setVariable: {name: score, expression: score + 1}`));
  const controller = createDsl4RuntimeController({storyDocument: story, port: {}});
  await controller.start();
  assert.equal(controller.getState().status, 'failed');
  assert.equal(
    requireRecord(controller.getState().diagnostic, 'the diagnostic').code,
    'K4-RUNTIME-PORT-001',
  );
});

test('a choice option may assign an expression, evaluated only when it is selected', async () => {
  const story = storyOf(
    parse(`    - choice:
        options:
          up:
            scene: ending
            key: KeyA
            variables:
              - setVariable: {name: score, expression: score * 2}
          down:
            scene: ending
            key: KeyB
            variables:
              - setVariable: {name: score, expression: missing + 1}`),
  );
  const controller = createDsl4RuntimeController({
    storyDocument: story,
    port: {keyInputToChangeScene: async () => 'KeyA'},
    evaluateValue,
  });
  await controller.start();
  assert.equal(controller.getState().status, 'finished');
  assert.equal(requireRecord(controller.getState().variables, 'the variables').score, 2);
});

test('expression syntax is checked when the source is parsed, at the authored path', async () => {
  const schema = JSON.parse(
    await readFile(new URL('../schema/dsl-4.schema.json', import.meta.url), 'utf8'),
  );
  const validated: string[] = [];
  const frontend = createDsl4ProductionSourceFrontend(schema, {
    runtimeStateExpressionsEnabled: false,
    createRuntimeExpressionComposition() {
      return {
        validateConditionSyntax(expression: string) {
          validated.push(expression);
          return expression.includes('=') && !expression.includes('==')
            ? {ok: false, code: 'CONDITION_SYNTAX_ERROR', position: 6}
            : {ok: true};
        },
        releaseAll() {},
      };
    },
  });
  const result = frontend.parse(`kamishibai: '4.0'
variables: {score: 1}
scenes:
  opening:
    - setVariable: {name: score, expression: score = 1}
    - choice:
        options:
          up:
            scene: ending
            key: KeyA
            variables:
              - setVariable: {name: score, expression: score + 1}
  ending: []
`);
  assert.deepEqual(validated, ['score = 1', 'score + 1']);
  assert.deepEqual(
    result.diagnostics.map(({code, path}) => [code, path]),
    [['K4-EXPRESSION-SYNTAX-001', '$.scenes.opening[0].setVariable.expression']],
  );
});

test('the runtime-state adapter evaluates values only when its composition can', () => {
  const calls: unknown[] = [];
  const base = {
    validateConditionSyntax: () => ({ok: true}),
    evaluateCondition: () => true,
    releaseAll() {},
  };
  const withoutValues = createDsl4RuntimeStateExpressionComposition({
    composition: base,
    enabled: true,
  });
  assert.equal('evaluateValue' in withoutValues, false);

  const withValues = createDsl4RuntimeStateExpressionComposition({
    composition: {
      ...base,
      evaluateValue(expression: string, variables: Variables) {
        calls.push([expression, variables]);
        return 7;
      },
    },
    enabled: false,
  }) as unknown as {evaluateValue(expression: string, variables: Variables): unknown};
  assert.equal(withValues.evaluateValue('score + 1', {score: 6}), 7);
  assert.deepEqual(calls, [['score + 1', {score: 6}]]);
});
