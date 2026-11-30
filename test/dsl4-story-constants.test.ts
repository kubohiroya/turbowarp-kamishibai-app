import assert from 'node:assert/strict';
import {test} from 'vitest';
import {parse, stringify} from 'yaml';

import {createDsl4SourceGraph} from '../src/dsl4/source-graph.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {resolveDsl4StoryConstants} from '../src/dsl4/story-constants.js';
import {collectDsl4BooleanConstantsFromTargets} from '../src/dsl4/story-constant-blocks.js';
import {
  createDsl4StructuredBlockSourceDeclaration,
  readDsl4StructuredBlockSource,
} from '../src/dsl4/structured-block-source.js';
import {createDsl4TestProductionSourceFrontend} from './helpers/dsl4-test-frontend.ts';

const frontend = createDsl4TestProductionSourceFrontend({narrativeControlEnabled: true});

type Story = {scenes: {id: string; actions: Record<string, unknown>[]}[]};
function story(source: unknown) {
  const result = frontend.parse(stringify(source), {sourceId: 'constants'});
  assert(result.ok, JSON.stringify(result.diagnostics));
  return result.storyDocument as unknown as Story;
}
function failure(source: unknown) {
  const result = frontend.parse(stringify(source), {sourceId: 'constants'});
  assert.equal(result.ok, false);
  return result.diagnostics[0]!;
}
const waits = (document: Story) =>
  document.scenes[0]!.actions.map(
    (action) => (action as {command?: string; args?: {seconds?: number}}).args?.seconds,
  ).filter((value) => value !== undefined && value !== 0);

test('a boolean constant switches an invalidate section in place of a literal', () => {
  for (const enabled of [false, true]) {
    const document = story({
      kamishibai: '4.0',
      constants: {useRyoshi: enabled},
      scenes: {
        opening: [{invalidate: {condition: {constant: 'useRyoshi'}, then: [{wait: 7}]}}, {wait: 3}],
      },
    });
    assert.deepEqual(waits(document), enabled ? [7, 3] : [3]);
  }
});

test('an OFF section keeps its draft unresolved, and constants feed if conditions', () => {
  const document = story({
    kamishibai: '4.0',
    constants: {useRyoshi: false, rounds: 2, ready: true},
    scenes: {
      opening: [
        // The OFF draft may name a constant that does not exist yet.
        {invalidate: {condition: {constant: 'useRyoshi'}, then: [{wait: {constant: 'later'}}]}},
        {if: {condition: {constant: 'ready'}, then: [{wait: 5}], else: [{wait: 6}]}},
        {
          if: {
            condition: {compare: {left: {constant: 'rounds'}, operator: '==', right: 2}},
            then: [{wait: 8}],
          },
        },
      ],
    },
  });
  assert(waits(document).includes(5));
});

test('dialogue expressions take constants and fold to text when no variable remains', () => {
  const resolved = resolveDsl4StoryConstants({
    kamishibai: '4.0',
    constants: {suitor: '入江の漁師', moved: true},
    variables: {score: 1},
    scenes: {
      opening: [
        {'Narration.setText': {text: {interpolate: {join: [{constant: 'suitor'}, 'の場面']}}}},
        {
          'Narration.setText': {
            text: {interpolate: {join: [{constant: 'moved'}, {variable: 'score'}]}},
          },
        },
      ],
    },
  }) as {scenes: {opening: Record<string, {text: unknown}>[]}};
  assert.equal(resolved.scenes.opening[0]!['Narration.setText']!.text, '入江の漁師の場面');
  assert.deepEqual(resolved.scenes.opening[1]!['Narration.setText']!.text, {
    interpolate: {join: ['true', {variable: 'score'}]},
  });
});

test('a constant read by a number or boolean node stays a raw value and is not formatted early', () => {
  const resolved = resolveDsl4StoryConstants({
    kamishibai: '4.0',
    constants: {price: 1200.5, open: true},
    scenes: {
      opening: [
        {
          'Narration.setText': {
            text: {
              interpolate: {
                join: [
                  {number: {constant: 'price'}, grouping: true},
                  {boolean: {constant: 'open'}, true: ' 営業中', false: ' 休業'},
                ],
              },
            },
          },
        },
      ],
    },
  }) as {scenes: {opening: Record<string, {text: unknown}>[]}};
  // The number is formatted at playback in the playback language, so the expression is kept.
  assert.deepEqual(resolved.scenes.opening[0]!['Narration.setText']!.text, {
    interpolate: {
      join: [
        {number: 1200.5, grouping: true},
        {boolean: true, true: ' 営業中', false: ' 休業'},
      ],
    },
  });
});

test("an expression that is one constant becomes that constant's text", () => {
  const resolved = resolveDsl4StoryConstants({
    kamishibai: '4.0',
    constants: {line: 'こんにちは', count: 3},
    scenes: {
      opening: [
        {'Narration.setText': {text: {interpolate: {constant: 'line'}}, style: 'narration'}},
        {'Narration.say': {text: {interpolate: {constant: 'count'}}}},
      ],
    },
  }) as {scenes: {opening: Record<string, {text: unknown}>[]}};
  assert.equal(resolved.scenes.opening[0]!['Narration.setText']!.text, 'こんにちは');
  assert.equal(resolved.scenes.opening[1]!['Narration.say']!.text, '3');
});

test('constants report unknown names, wrong types and bare top-level references', () => {
  assert.match(
    failure({
      kamishibai: '4.0',
      scenes: {opening: [{invalidate: {condition: {constant: 'missing'}, then: []}}]},
    }).message,
    /Unknown story constant: missing/u,
  );
  const wrongType = failure({
    kamishibai: '4.0',
    constants: {name: 'text'},
    scenes: {opening: [{invalidate: {condition: {constant: 'name'}, then: []}}]},
  });
  assert.equal(wrongType.code, 'K4-CONSTANT-001');
  assert.match(wrongType.message, /must be a boolean/u);
  assert.match(
    failure({
      kamishibai: '4.0',
      constants: {seconds: 2},
      scenes: {opening: [{wait: {constant: 'seconds'}}]},
    }).message,
    /text expression/u,
  );
});

test('a top-level include section takes a boolean constant of the same source', async () => {
  for (const enabled of [false, true]) {
    const files: Record<string, string> = {
      'main.k4.yml': stringify({
        kamishibai: '4.0',
        constants: {useRyoshi: enabled},
        include: ['well.k4.yml', 'haru.k4.yml'],
        invalidate: [
          {
            condition: {constant: 'useRyoshi'},
            after: 'well.k4.yml',
            then: {include: ['ryoshi.k4.yml']},
          },
        ],
      }),
      'well.k4.yml': 'scenes:\n  well:\n    - wait: 1\n',
      'haru.k4.yml': 'scenes:\n  haru:\n    - wait: 1\n',
      'ryoshi.k4.yml': 'scenes:\n  ryoshi:\n    - wait: 1\n',
    };
    const graph = await createDsl4SourceGraph('main.k4.yml', {readSource: (p) => files[p]!});
    const parsed = createDsl4SourceGraphFrontend(frontend).parse(graph, {
      featureFlags: {dsl4Runtime: true},
      maxComposedSourceBytes: 1024 * 1024,
    });
    assert(parsed.ok, JSON.stringify(parsed.diagnostics));
    assert.deepEqual(
      (parsed.storyDocument as unknown as Story).scenes.map(({id}) => id),
      enabled ? ['well', 'ryoshi', 'haru'] : ['well', 'haru'],
    );
  }
  const undeclared = {
    'main.k4.yml': stringify({
      kamishibai: '4.0',
      include: ['well.k4.yml'],
      invalidate: [{condition: {constant: 'useRyoshi'}, then: {include: ['ryoshi.k4.yml']}}],
    }),
    'well.k4.yml': 'scenes:\n  well:\n    - wait: 1\n',
    'ryoshi.k4.yml': 'scenes:\n  ryoshi:\n    - wait: 1\n',
  } as Record<string, string>;
  await assert.rejects(
    createDsl4SourceGraph('main.k4.yml', {readSource: (p) => undeclared[p]!}),
    /does not declare: useRyoshi/u,
  );
});

test('blocks keep constant definitions, constant sections and constant reporters', () => {
  const source = {
    kamishibai: '4.0',
    constants: {useRyoshi: false, suitor: '漁師'},
    variables: {score: 0},
    scenes: {
      opening: [
        {invalidate: {condition: {constant: 'useRyoshi'}, then: [{wait: 7}]}},
        {if: {condition: {constant: 'useRyoshi'}, then: [{wait: 1}], else: []}},
        {'Narration.setText': {text: {interpolate: {join: [{constant: 'suitor'}, '!']}}}},
      ],
    },
  };
  const blocks = createDsl4StructuredBlockSourceDeclaration({
    source,
    form: 'runtime',
    hatId: 'hat',
    simpleSpeech: false,
  });
  const section = Object.values(blocks).find((b) => b.opcode.endsWith('_useSection'))!;
  assert.deepEqual(section.fields.ENABLED, ['constant:useRyoshi', null]);
  assert.equal(Object.values(blocks).filter((b) => b.opcode.endsWith('_constant')).length, 2);
  assert(Object.values(blocks).some((b) => b.opcode.endsWith('_narrativeConstant')));
  const output = readDsl4StructuredBlockSource(blocks, 'hat', (input) => {
    assert(Array.isArray(input) && Array.isArray(input[1]));
    return input[1][1];
  });
  assert.deepEqual(parse(output), source);
});

test('the section menu lists boolean constant definitions of the project', () => {
  const targets = [
    {
      blocks: {
        _blocks: {
          a: {
            opcode: 'kubohiroyakamishibairuntime4_constant',
            inputs: {NAME: {block: 'an'}, VALUE: {block: 'av'}},
          },
          an: {opcode: 'text', fields: {TEXT: {value: 'useRyoshi'}}},
          av: {opcode: 'text', fields: {TEXT: {value: 'false'}}},
          b: {
            opcode: 'kubohiroyakamishibairuntime4_constant',
            inputs: {NAME: {block: 'bn'}, VALUE: {block: 'bv'}},
          },
          bn: {opcode: 'text', fields: {TEXT: {value: 'suitor'}}},
          bv: {opcode: 'text', fields: {TEXT: {value: '"漁師"'}}},
        },
      },
    },
  ];
  assert.deepEqual(collectDsl4BooleanConstantsFromTargets(targets), {useRyoshi: false});
});
