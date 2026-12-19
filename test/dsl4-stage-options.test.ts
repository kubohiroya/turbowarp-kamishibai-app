import assert from 'node:assert/strict';
import {test} from 'vitest';
import {installStageOptions} from '../src/builder/dsl4-stage-options.js';
import {dsl4TestSourceFrontend as frontend} from './helpers/dsl4-test-frontend.ts';

function parse(options: string) {
  return frontend.parse(`kamishibai: '4.0'
assets:
  face: {kind: costume, target: guide, name: smile}
actors: {guide: face}
${options}
scenes:
  first: []
`);
}

function build(options: string) {
  const parsed = parse(options);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const config = {text: 'Notes\n{"turbo":true,"width":640} // _twconfig_\nEnd'};
  const project = {targets: [{isStage: true, comments: {config}}]};
  installStageOptions(project, parsed.storyDocument);
  const [header, line, trailer] = config.text.split('\n');
  assert.equal(header, 'Notes');
  assert.equal(trailer, 'End');
  assert.ok(line?.endsWith(' // _twconfig_'));
  return JSON.parse(line!.split(' // _twconfig_')[0]!);
}

test('stage and chat are independent and preserve other TurboWarp options', () => {
  const saved = {turbo: true, width: 640};
  assert.deepEqual(build(''), saved);
  const stage = build('stage: {mode: short}');
  assert.deepEqual(stage, {
    turbo: true,
    width: 480,
    height: 360,
    plusStage: {width: 480, height: 360, mode: 'short', fit: 'contain', backdrop: 'original'},
  });
  const chat = build('presentation: {layout: chat, history: false}');
  assert.deepEqual(chat, {
    ...saved,
    plusPresentation: {
      layout: 'chat',
      history: false,
      speakers: [{target: 'guide', name: 'guide', side: 'left'}],
    },
  });
  const both = build(`stage: {width: 360, height: 640}
presentation:
  layout: chat
  speakers:
    guide: {name: Alice, side: right}`);
  assert.equal(both.plusStage.mode, 'fixed');
  assert.deepEqual(both.plusPresentation.speakers, [
    {target: 'guide', name: 'Alice', side: 'right'},
  ]);
  assert.equal(both.plusPresentation.history, true);
});

test('invalid options report the failing declaration before packaging', () => {
  for (const source of [
    'stage: {width: 0}',
    'stage: {mode: auto}',
    'stage: {height: 2.5}',
    'presentation: {layout: wrong}',
    'presentation: {layout: chat, history: 7}',
    'presentation: {layout: chat, speakers: {guide: {side: middle}}}',
    'presentation: {layout: chat, speakers: {nobody: {side: left}}}',
  ]) {
    const result = parse(source);
    assert.equal(result.ok, false, source);
    if (!result.ok)
      assert.match(JSON.stringify(result.diagnostics), new RegExp(source.split(':')[0]!));
  }
});

test('do not erase a malformed comment or replace an unrelated comment with the same id', () => {
  const comments: Record<string, {text: string}> = {'plus-stage-options': {text: 'keep'}};
  const project = {targets: [{isStage: true, comments}]};
  installStageOptions(project, {stage: {mode: 'short'}});
  assert.equal(comments['plus-stage-options']!.text, 'keep');
  assert.equal(Object.keys(comments).length, 2);
  installStageOptions(project, {stage: {mode: 'height'}});
  assert.equal(Object.keys(comments).length, 2);
  comments['plus-stage-options-']!.text = 'oops // _twconfig_';
  assert.throws(() => installStageOptions(project, {stage: {}}), /Invalid JSON/);
});
