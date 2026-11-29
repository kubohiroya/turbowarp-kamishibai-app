import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'vitest';

import {createDsl4AssetDependencyIndex} from '../src/dsl4/asset-dependency-index.js';
import {createDsl4CompiledStoryArtifact} from '../src/dsl4/compiled-story-artifact.js';
import {computeDsl4Sha256Integrity} from '../src/dsl4/source-descriptor.js';
import {createDsl4SourceGraph} from '../src/dsl4/source-graph.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {dsl4SourceDeclaresIncludes} from '../src/dsl4/source-include-detection.js';
import {createDsl4StoryLanguageSelection} from '../src/dsl4/story-language-selection.js';
import type {Dsl4StoryLocalization} from '../src/dsl4/story-localization.js';
import {
  createDsl4TestSourceFrontend,
  dsl4TestSourceFrontend,
} from './helpers/dsl4-test-frontend.js';

const entryPath = 'story.k4.yml';
const entry = `kamishibai: '4.0'
actors: {Narrator: narrator}
assets:
  narrator: costume:Narrator
  arrivalJa: {kind: sound, file: arrival-ja.mp3}
  finalEn: {kind: sound, file: final-en.mp3, retention: scene}
localization:
  default: ja
  tracks:
    ja: tracks/ja.k4.yml
    en: tracks/en.k4.yml
scenes:
  opening:
    - Narrator.say: {lineId: arrival, waitFor: advance, stableId: openingArrival}
    - Narrator.say: {lineId: after, seconds: 1}
    - Narrator.say: {text: Shared, seconds: 1}
  ending:
    - Narrator.say: {lineId: arrival, seconds: 1}
`;
const jaOpening = 'lines: {opening: {arrival: {subtitle: 日本語, voiceAsset: arrivalJa}}}';
const jaRest = `lines:
  opening:
    after: {subtitle: 続き, voiceAsset: null}
  ending:
    arrival: {subtitle: おわり, voiceAsset: null}
`;
const en = `lines:
  opening:
    arrival: {subtitle: Once upon a time, voiceAsset: null}
    after: {subtitle: Afterward, voiceAsset: null}
  ending:
    arrival: {subtitle: null, voiceAsset: finalEn}
`;
const files = {
  [entryPath]: entry,
  'tracks/ja.k4.yml': 'include: [ja/opening.k4.yml, ja/rest.k4.yml]',
  'tracks/ja/opening.k4.yml': jaOpening,
  'tracks/ja/rest.k4.yml': jaRest,
  'tracks/en.k4.yml': en,
};

async function sourceGraph(overrides: Record<string, string> = {}) {
  const sources = new Map(Object.entries({...files, ...overrides}));
  return createDsl4SourceGraph(entryPath, {
    readSource(path) {
      const source = sources.get(path);
      if (source === undefined) throw new Error(`Missing fixture ${path}`);
      return source;
    },
  });
}

function parse(graph: Awaited<ReturnType<typeof sourceGraph>>, frontend = dsl4TestSourceFrontend) {
  return createDsl4SourceGraphFrontend(frontend).parse(graph, {
    maxComposedSourceBytes: 1024 * 1024,
  });
}

test('selects defaults in browser language order for each kind of story track', () => {
  const track = (subtitle: string | null, voiceAsset: string | null) => ({
    lines: {opening: {greeting: {subtitle, voiceAsset}}},
  });
  const story = {
    localization: {
      default: 'ja',
      tracks: {
        ja: track('こんにちは', null),
        en: track('Hello', null),
        'en-GB': track('Hello there', null),
        'fr-FR': track(null, 'greetingFr'),
      },
    },
  };
  const choices = createDsl4StoryLanguageSelection(story, ['EN-gb', 'fr']);
  assert.ok(choices);
  assert.deepEqual(choices.getStoryLanguages(), {
    subtitleLanguages: ['ja', 'en', 'en-GB'],
    audioLanguages: ['fr-FR'],
    subtitleLanguage: 'en-GB',
    audioLanguage: 'fr-FR',
  });
  assert.deepEqual(choices.resolveLine('opening', 'greeting'), {
    subtitle: 'Hello there',
    voiceAsset: 'greetingFr',
  });
  assert.equal(choices.setStoryLanguage('subtitle', null), true);
  assert.equal(choices.getStoryLanguages().subtitleLanguage, null);
  assert.equal(choices.getStoryLanguages().audioLanguage, 'fr-FR');

  const generic = createDsl4StoryLanguageSelection(story, ['en-US', 'fr-FR']);
  assert.equal(generic?.getStoryLanguages().subtitleLanguage, 'en');
  const fallback = createDsl4StoryLanguageSelection(story, ['de-DE', 'fr-CA']);
  assert.equal(fallback?.getStoryLanguages().subtitleLanguage, 'ja');
  assert.equal(fallback?.getStoryLanguages().audioLanguage, null);
});

test('composes language-scoped includes and retains the selected line ID through source and compiled data', async () => {
  assert.equal(dsl4SourceDeclaresIncludes(entry), true);
  const graph = await sourceGraph();
  assert.deepEqual(graph.trackSources?.ja, [
    'tracks/ja.k4.yml',
    'tracks/ja/opening.k4.yml',
    'tracks/ja/rest.k4.yml',
  ]);
  const result = parse(graph);
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  const story = result.storyDocument;
  const localization = story.localization as Dsl4StoryLocalization;
  assert.deepEqual(localization.tracks.ja?.lines.opening, {
    arrival: {subtitle: '日本語', voiceAsset: 'arrivalJa'},
    after: {subtitle: '続き', voiceAsset: null},
  });
  assert.deepEqual(localization.tracks.en?.lines.ending?.arrival, {
    subtitle: null,
    voiceAsset: 'finalEn',
  });
  assert.equal(
    (story.sourceOrigins as Record<string, {sourceId: string}>)[
      '/localization/tracks/ja/lines/opening/arrival/voiceAsset'
    ]?.sourceId,
    'tracks/ja/opening.k4.yml',
  );
  const scenes = story.scenes as {actions: {args: unknown; stableId?: string}[]}[];
  assert.deepEqual(scenes[0]?.actions[0]?.args, {lineId: 'arrival', waitFor: 'advance'});
  assert.equal(scenes[0]?.actions[0]?.stableId, 'openingArrival');
  assert.deepEqual(scenes[0]?.actions[2]?.args, {text: 'Shared', seconds: 1});
  assert.deepEqual(scenes[1]?.actions[0]?.args, {lineId: 'arrival', seconds: 1});
  assert.equal(dsl4SourceDeclaresIncludes(result.canonicalSource), false);
  const packaged = dsl4TestSourceFrontend.parse(result.canonicalSource);
  assert.ok(packaged.ok, JSON.stringify(packaged.diagnostics));
  assert.deepEqual(packaged.storyDocument.localization, localization);
  const compiled = await createDsl4CompiledStoryArtifact(story, {
    sourceIntegrity: await computeDsl4Sha256Integrity(
      new TextEncoder().encode(result.canonicalSource),
    ),
  });
  assert.deepEqual(compiled.story.localization, localization);

  const dependencies = createDsl4AssetDependencyIndex(story);
  assert.deepEqual(dependencies.startup, ['narrator']);
  assert.deepEqual(dependencies.scenes.opening?.background, ['arrivalJa']);
  assert.deepEqual(dependencies.scenes.ending?.background, ['finalEn']);
  assert.deepEqual(dependencies.scenes.ending?.sceneRetained, ['finalEn']);
  assert.deepEqual(dependencies.scenes.ending?.lazy, []);
});

test('reports duplicate manuscript lines at both source documents within the same language', async () => {
  const result = parse(
    await sourceGraph({
      'tracks/ja/rest.k4.yml': jaRest.replace('    after:', '    arrival:'),
    }),
  );
  assert.equal(result.ok, false);
  const issue = result.diagnostics.find(({code}) => code === 'K4-LOCALIZATION-LINE-DUPLICATE');
  assert.equal(issue?.sourceId, 'tracks/ja/rest.k4.yml');
  assert.match(issue?.message ?? '', /ja.*opening\/arrival/);
  assert.equal((issue?.related[0] as {sourceId: string}).sourceId, 'tracks/ja/opening.k4.yml');
});

test('points missing lines at the say and unknown or mistyped recordings at their manuscript', async () => {
  const result = parse(
    await sourceGraph({
      'tracks/ja/opening.k4.yml': jaOpening.replace('arrivalJa', 'missingVoice'),
      'tracks/en.k4.yml': en
        .replace('    after: {subtitle: Afterward, voiceAsset: null}\n', '')
        .replace('finalEn}', 'narrator}'),
    }),
  );
  assert.equal(result.ok, false);
  assert.deepEqual(
    result.diagnostics.map(({code, sourceId}) => [code, sourceId]),
    [
      ['K4-LOCALIZATION-LINE-MISSING', entryPath],
      ['K4-LOCALIZATION-VOICE-KIND', 'tracks/en.k4.yml'],
      ['K4-LOCALIZATION-VOICE-UNKNOWN', 'tracks/ja/opening.k4.yml'],
    ],
  );
  assert.ok(result.diagnostics.every(({message}) => /(?:ja|en).*\//u.test(message)));
});

test('validates literal line IDs before expanding narrative actions and detects duplicates across arms', async () => {
  const narrativeControlSchema = JSON.parse(
    await readFile(
      new URL('../schema/dsl-4-narrative-control.schema.json', import.meta.url),
      'utf8',
    ),
  );
  const frontend = createDsl4TestSourceFrontend({
    narrativeControlEnabled: true,
    narrativeControlSchema,
  });
  const repeated = entry.replace(
    '    - Narrator.say: {lineId: arrival, waitFor: advance, stableId: openingArrival}',
    `    - repeat:
        times: 2
        do:
          - Narrator.say: {lineId: arrival, waitFor: advance, stableId: openingArrival}`,
  );
  const valid = parse(await sourceGraph({[entryPath]: repeated}), frontend);
  assert.ok(valid.ok, JSON.stringify(valid.diagnostics));
  const actions = (valid.storyDocument.scenes as {actions: {args: {lineId?: string}}[]}[])[0]
    ?.actions;
  assert.equal(actions?.filter(({args}) => args.lineId === 'arrival').length, 2);

  const duplicate = entry.replace(
    '    - Narrator.say: {text: Shared, seconds: 1}',
    `    - if:
        condition: true
        then:
          - Narrator.say: {lineId: arrival, waitFor: advance}`,
  );
  const invalid = parse(await sourceGraph({[entryPath]: duplicate}), frontend);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.diagnostics[0]?.code, 'K4-LOCALIZATION-SAY-DUPLICATE');
  assert.equal(invalid.diagnostics[0]?.related.length, 1);
});

test('keeps common settings while routing relative language paths through existing graph limits', async () => {
  const withSettings = entry.replace(
    'localization:',
    `presentation: {transitions: {scene: 0}}
audio: {bgm: {transition: 0}}
bubbleClosePolicies:
  timed: {seconds: 1}
localization:`,
  );
  const result = parse(await sourceGraph({[entryPath]: withSettings}));
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  assert.ok(result.storyDocument.presentation);
  assert.ok(result.storyDocument.audio);
  assert.ok((result.storyDocument.bubbleClosePolicies as Record<string, unknown>).timed);

  await assert.rejects(sourceGraph({'tracks/ja.k4.yml': 'include: ../../escape.k4.yml'}), {
    code: 'K4-SOURCE-PATH-001',
    sourcePath: 'tracks/ja.k4.yml',
  });
  await assert.rejects(sourceGraph({'tracks/ja.k4.yml': 'include: ja.k4.yml'}), {
    code: 'K4-INCLUDE-CYCLE',
    sourcePath: 'tracks/ja.k4.yml',
  });
  await assert.rejects(sourceGraph({'tracks/ja.k4.yml': 'include: missing.k4.yml'}), {
    code: 'K4-INCLUDE-READ-001',
    sourcePath: 'tracks/missing.k4.yml',
  });
});
