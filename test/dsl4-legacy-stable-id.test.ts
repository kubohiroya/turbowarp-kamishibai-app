import assert from 'node:assert/strict';
import {test} from 'vitest';

import {createDsl4TestProductionSourceFrontend} from './helpers/dsl4-test-frontend.ts';

const frontend = createDsl4TestProductionSourceFrontend({
  narrativeControlEnabled: true,
  actionMacrosEnabled: true,
});

type ParsedAction = {command: string; args: Record<string, unknown>; anchor?: string};

function parse(source: string) {
  return frontend.parse(source, {sourceId: 'story.kamishibai.yaml'});
}

function actions(result: ReturnType<typeof parse>): ParsedAction[] {
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  const [scene] = result.storyDocument.scenes as {actions: ParsedAction[]}[];
  return scene!.actions;
}

function codes(result: ReturnType<typeof parse>) {
  return result.diagnostics.map(({code, severity}) => `${severity}:${code}`);
}

test('reads a stableId written before the rename as the action anchor, with a warning', () => {
  const result = parse(`kamishibai: '4.0'
scenes:
  opening:
    - wait:
        stableId: pause
        seconds: 1
`);
  const [wait] = actions(result);
  assert.equal(wait!.anchor, 'pause');
  assert.equal(Object.hasOwn(wait!.args, 'stableId'), false);
  assert.deepEqual(codes(result), ['warning:K4-STABLE-ID-DEPRECATED-001']);
  assert.equal(result.diagnostics[0]!.path, '$["scenes"]["opening"][0]["wait"]["stableId"]');
  assert.equal(result.diagnostics[0]!.range.start.line, 5);
});

test('a stableId is checked for duplicates like the anchor it is read as', () => {
  const result = parse(`kamishibai: '4.0'
scenes:
  opening:
    - wait:
        stableId: same
        seconds: 1
    - wait:
        anchor: same
        seconds: 2
`);
  assert.equal(result.ok, false);
  assert.ok(codes(result).includes('error:K4-ANCHOR-001'), JSON.stringify(codes(result)));
});

test('refuses an action that sets both stableId and anchor', () => {
  const result = parse(`kamishibai: '4.0'
scenes:
  opening:
    - wait:
        stableId: old
        anchor: new
        seconds: 1
`);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['error:K4-STABLE-ID-CONFLICT-001']);
});

test('drops a stableId inside repeat, where an anchor would name every iteration', () => {
  const result = parse(`kamishibai: '4.0'
scenes:
  opening:
    - repeat:
        times: 2
        do:
          - wait:
              stableId: pause
              seconds: 1
`);
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  assert.equal(
    actions(result).some(({anchor}) => anchor !== undefined),
    false,
  );
  assert.deepEqual(codes(result), ['warning:K4-STABLE-ID-DROPPED-001']);
});

test('drops a stableId inside a macro body, which every call expands', () => {
  const result = parse(`kamishibai: '4.0'
macros:
  rest:
    params: {}
    actions:
      - wait:
          stableId: pause
          seconds: 1
scenes:
  opening:
    - include:
        macro: rest
    - include:
        macro: rest
`);
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  assert.equal(
    actions(result).some(({anchor}) => anchor !== undefined),
    false,
  );
  assert.deepEqual(codes(result), ['warning:K4-STABLE-ID-DROPPED-001']);
});

test('the schema accepts stableId as a deprecated spelling of anchor', async () => {
  const {dsl4TestSchema} = await import('./helpers/dsl4-test-frontend.ts');
  const wait = dsl4TestSchema.$defs.waitArgs.oneOf[1].properties;
  assert.deepEqual(wait.stableId.$ref, wait.anchor.$ref);
  assert.equal(wait.stableId.deprecated, true);
});
