import assert from 'node:assert/strict';
import {Ajv2020} from 'ajv/dist/2020.js';
import {test} from 'vitest';

import schema from '../schema/dsl-4.schema.json' with {type: 'json'};
import editorSchema from '../schema/dsl-4-editor.schema.json' with {type: 'json'};
import {createDsl4LocalizedPlayback} from '../src/dsl4/localized-playback.js';
import {
  canonicalizeDsl4LocalizedLocale,
  isDsl4LocalizedLineId,
  normalizeDsl4LocalizedStory,
} from '../src/dsl4/localized-story.js';

const validators = new Ajv2020({strict: true}).addSchema(schema).addSchema(editorSchema);
const validateStory = validators.compile({$ref: schema.$id});
const validateTrack = validators.compile({$ref: `${schema.$id}#/$defs/localizedTrackDocument`});
const validateEditor = validators.compile({$ref: editorSchema.$id});

function storyWithAction(command: string, args: unknown) {
  return {
    kamishibai: '4.0',
    localization: {default: 'ja', tracks: {ja: 'tracks/ja.k4.yml'}},
    scenes: {opening: [{[`Narrator.${command}`]: args}]},
  };
}

test('localized say accepts a literal cue ID with legacy presentation arguments', () => {
  const directSpeech = {text: 'Hello', waitFor: 'advance'};
  const cue = {lineId: 'arrival', waitFor: 'advance', stableId: 'resume', styles: ['narration']};
  for (const [command, args] of [
    ['say', directSpeech],
    ['think', directSpeech],
    ['say', cue],
  ] as const) {
    const source = storyWithAction(command, args);
    assert.equal(validateStory(source), true, JSON.stringify(validateStory.errors));
    assert.equal(validateEditor(source), true, JSON.stringify(validateEditor.errors));
  }

  for (const source of [
    storyWithAction('say', {...cue, text: 'Hello'}),
    storyWithAction('say', {lineId: cue.lineId}),
    storyWithAction('say', {...cue, lineId: 'constructor'}),
    storyWithAction('think', cue),
    storyWithAction('setText', cue),
  ]) {
    assert.equal(validateStory(source), false);
    assert.equal(validateEditor(source), false);
  }
});

test('track documents support include-only indexes and explicit omissions', () => {
  assert.equal(validateTrack({include: ['en/opening.k4.yml', '../shared.kamishibai.yaml']}), true);
  const line = {subtitle: 'Hello', voiceAsset: null};
  assert.equal(validateTrack({lines: {opening: {arrival: line}}}), true);
  assert.equal(validateTrack({lines: {opening: {arrival: {...line, subtitle: null}}}}), true);
  for (const document of [
    {},
    {include: ['en/opening.txt']},
    {lines: {opening: {arrival: {subtitle: 'Hello'}}}},
    {lines: {opening: {arrival: {...line, subtitle: {interpolate: {variable: 'name'}}}}}},
    {lines: {opening: {arrival: {...line, voiceAsset: 'ja', text: 'Hello'}}}},
  ]) {
    assert.equal(validateTrack(document), false);
  }
});

test('editor typed narrative references do not broaden authored cue IDs', () => {
  const args = {lineId: 'arrival', seconds: {ref: 'round.number'}};
  const source = (speech: unknown) => ({
    kamishibai: '4.0',
    scenes: {opening: [{repeat: {as: 'round', times: 2, do: [{'Narrator.say': speech}]}}]},
  });
  assert.equal(validateEditor(source(args)), true, JSON.stringify(validateEditor.errors));
  assert.equal(validateEditor(source({...args, lineId: {ref: 'round.number'}})), false);
});

test('normalization copies localized lines and deeply freezes the runtime model', () => {
  const line = {subtitle: 'Hello', voiceAsset: null};
  const track = {lines: {opening: {arrival: line}}, entryPath: 'en.k4.yml'};
  const story = {default: 'en', tracks: {en: track}};
  const normalized = normalizeDsl4LocalizedStory(story);

  assert.deepEqual(normalized, {
    default: 'en',
    tracks: {en: {lines: {opening: {arrival: line}}}},
  });
  for (const value of [
    normalized,
    normalized.tracks,
    normalized.tracks.en,
    normalized.tracks.en?.lines,
    normalized.tracks.en?.lines.opening,
    normalized.tracks.en?.lines.opening?.arrival,
  ]) {
    assert.ok(value && Object.isFrozen(value));
  }
  line.subtitle = 'Edited independently';
  assert.equal(normalized.tracks.en?.lines.opening?.arrival?.subtitle, 'Hello');
  assert.equal(canonicalizeDsl4LocalizedLocale('en-us'), 'en-US');
  assert.equal(canonicalizeDsl4LocalizedLocale('en_US'), undefined);
  assert.equal(isDsl4LocalizedLineId('arrival-2'), true);
  assert.equal(isDsl4LocalizedLineId('__proto__'), false);
});

test('selects subtitle and audio defaults independently from browser preferences', () => {
  const track = (subtitle: string | null, voiceAsset: string | null) => ({
    lines: {opening: {arrival: {subtitle, voiceAsset}}},
  });
  const story = normalizeDsl4LocalizedStory({
    default: 'ja',
    tracks: {
      ja: track('こんにちは', 'greetingJa'),
      en: track('Hello', null),
      'en-GB': track('Hello there', null),
      fr: track(null, 'greetingFr'),
    },
  });
  assert.deepEqual(createDsl4LocalizedPlayback(story, ['en-gb', 'fr-FR']).getSelection(), {
    subtitle: 'en-GB',
    voiceAsset: 'fr',
  });
  assert.deepEqual(createDsl4LocalizedPlayback(story, ['en-US']).getSelection(), {
    subtitle: 'en',
    voiceAsset: 'ja',
  });
  assert.deepEqual(createDsl4LocalizedPlayback(story, ['de']).getSelection(), {
    subtitle: 'ja',
    voiceAsset: 'ja',
  });
});
