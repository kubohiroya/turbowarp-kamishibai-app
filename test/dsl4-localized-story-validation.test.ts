import assert from 'node:assert/strict';
import {test} from 'vitest';
import {
  collectDsl4LocalizedSayLines,
  validateDsl4LocalizedTracks,
} from '../src/dsl4/localized-story-validation.js';
import {compileDsl4NarrativeSource} from '../src/dsl4/narrative-control.js';

const localization = {default: 'ja', tracks: {ja: 'ja.yml', en: 'en.yml'}};
const say = (lineId: string) => ({'Narrator.say': {lineId, waitFor: 'advance'}});

test('one authored line can be repeated, with the same local ID in a different scene', () => {
  const story = {
    kamishibai: '4.0',
    localization,
    scenes: {
      opening: [{repeat: {times: 2, do: [say('arrival')]}}],
      closing: {actions: [say('arrival'), {'Narrator.say': {text: 'Goodbye'}}]},
    },
  };

  assert.deepEqual(collectDsl4LocalizedSayLines(story), {
    labels: [],
    lines: [
      {
        sceneId: 'opening',
        lineId: 'arrival',
        path: ['scenes', 'opening', 0, 'repeat', 'do', 0, 'Narrator.say', 'lineId'],
      },
      {
        sceneId: 'closing',
        lineId: 'arrival',
        path: ['scenes', 'closing', 'actions', 0, 'Narrator.say', 'lineId'],
      },
    ],
    issues: [],
  });
  const compiled = compileDsl4NarrativeSource(story);
  const expanded = (compiled.story.scenes as {opening: Record<string, {lineId: string}>[]}).opening;
  assert.deepEqual(
    expanded.flatMap((action) => action['Narrator.say']?.lineId ?? []),
    ['arrival', 'arrival'],
  );
});

test('duplicates across authored branches and dynamic IDs point to the original say fields', () => {
  const story = {
    localization,
    scenes: {
      opening: [
        {if: {condition: true, then: [say('arrival')], else: [say('arrival')]}},
        {
          forEach: {
            as: 'row',
            items: [{lineId: 'farewell'}],
            do: [{'Narrator.say': {lineId: {ref: 'row.lineId'}}}],
          },
        },
        {'Narrator.say': {text: 'Hello', lineId: 'greeting'}},
      ],
    },
  };
  const {issues} = collectDsl4LocalizedSayLines(story);
  assert.deepEqual(
    issues.map(({code, path, previousPath}) => [code, path, previousPath]),
    [
      [
        'K4-LOCALIZATION-LINE-DUPLICATE',
        ['scenes', 'opening', 0, 'if', 'else', 0, 'Narrator.say', 'lineId'],
        ['scenes', 'opening', 0, 'if', 'then', 0, 'Narrator.say', 'lineId'],
      ],
      [
        'K4-LOCALIZATION-LINE-ID',
        ['scenes', 'opening', 1, 'forEach', 'do', 0, 'Narrator.say', 'lineId'],
        undefined,
      ],
      ['K4-LOCALIZATION-LINE-TEXT', ['scenes', 'opening', 2, 'Narrator.say', 'lineId'], undefined],
    ],
  );
});

test('track diagnostics identify the language, complete line ID and precise declaration field', () => {
  const {lines} = collectDsl4LocalizedSayLines({
    localization,
    scenes: {opening: [say('arrival'), say('farewell')]},
  });
  const tracks = {
    default: 'ja',
    tracks: {
      ja: {
        lines: {
          opening: {
            arrival: {subtitle: null, voiceAsset: 'arrivalJa'},
            farewell: {subtitle: 'またね', voiceAsset: null},
          },
        },
      },
      en: {
        lines: {
          opening: {
            farewell: {subtitle: 'Goodbye', voiceAsset: 'portrait'},
            old: {subtitle: null, voiceAsset: 'missingSound'},
          },
        },
      },
    },
  };
  const assets = {arrivalJa: 'sound:Narrator', portrait: {kind: 'image', file: 'portrait.png'}};
  const issues = validateDsl4LocalizedTracks(tracks, lines, assets);

  assert.deepEqual(
    issues.map(({code, locale, path, authoredPath}) => [code, locale, path, authoredPath]),
    [
      [
        'K4-LOCALIZATION-LINE-MISSING',
        'en',
        ['lines', 'opening', 'arrival'],
        ['scenes', 'opening', 0, 'Narrator.say', 'lineId'],
      ],
      [
        'K4-LOCALIZATION-VOICE-KIND',
        'en',
        ['lines', 'opening', 'farewell', 'voiceAsset'],
        undefined,
      ],
      ['K4-LOCALIZATION-LINE-UNKNOWN', 'en', ['lines', 'opening', 'old'], undefined],
      ['K4-LOCALIZATION-VOICE-UNKNOWN', 'en', ['lines', 'opening', 'old', 'voiceAsset'], undefined],
    ],
  );
  for (const issue of issues) assert.match(issue.message, /\ben\b.*"opening\//u);
  assert.deepEqual(validateDsl4LocalizedTracks(tracks, lines, assets, 1), issues.slice(0, 1));
});
