import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'vitest';

import schema from '../schema/dsl-4.schema.json' with {type: 'json'};
import {runCli} from '../src/builder/cli.js';
import {createDsl4ProductionSourceFrontend} from '../src/dsl4/production-source-frontend.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {createDsl4SourceGraph} from '../src/dsl4/source-graph.js';
import {captureWrites, cliResult} from './helpers/cli-command.ts';
import {requireArray, requireRecord} from './helpers/require-value.ts';

const fixture = new URL('./fixtures/dsl4/localized/', import.meta.url);
const frontend = createDsl4ProductionSourceFrontend(schema, {localizedStoryEnabled: true});
const graphFrontend = createDsl4SourceGraphFrontend(frontend);

const graphOptions = {
  featureFlags: {dsl4LocalizedStory: true},
  maxComposedSourceBytes: 1024 * 1024,
};

test('validate-dsl4 composes split tracks with scene-scoped IDs and honors explicit opt-out', async () => {
  const input = fileURLToPath(new URL('story.k4.yml', fixture));
  const args = ['validate-dsl4', '--input', input];
  const disabledOutput = captureWrites();
  const disabled = cliResult(
    await runCli([...args, '--no-localized-story'], {
      stdout: captureWrites(),
      stderr: disabledOutput,
    }),
    'validation with the flag off',
  );
  assert.equal(disabled.exitCode, 1);
  assert.match(disabledOutput.text, /K4-LOCALIZATION-DISABLED/u);

  const stdout = captureWrites();
  const stderr = captureWrites();
  const enabled = cliResult(
    await runCli([...args, '--format', 'canonical-json'], {stdout, stderr}),
    'validation with the flag on',
  );
  assert.equal(enabled.exitCode, 0, stderr.text);
  const story = requireRecord(
    requireRecord(JSON.parse(stdout.text), 'canonical result').storyDocument,
    'canonical story',
  );
  const localization = requireRecord(story.localization, 'localization');
  assert.equal(localization.default, 'ja');
  assert.deepEqual(requireRecord(localization.tracks, 'tracks').en, {
    lines: {
      opening: {
        arrival: {subtitle: 'Once upon a time…', voiceAsset: 'arrivalEn'},
        refrain: {subtitle: 'Listen closely.', voiceAsset: null},
      },
      beach: {arrival: {subtitle: 'By the sea.', voiceAsset: null}},
    },
  });
  const opening = requireRecord(requireArray(story.scenes, 'scenes')[0], 'opening');
  const speeches = requireArray(opening.actions, 'opening actions')
    .map((action) => requireRecord(action, 'action'))
    .filter((action) => action.command === 'say');
  assert.deepEqual(
    speeches.map((action) => requireRecord(action.args, 'args').lineId),
    [undefined, 'arrival', 'refrain', 'refrain'],
  );
  assert.equal(speeches[1]?.stableId, 'storyStart');
});

test('retains caption presentation when composing a multilingual story', async () => {
  const graph = await createDsl4SourceGraph('story.k4.yml', {
    localizedStoryEnabled: true,
    readSource: async (sourcePath) => {
      const text = await readFile(new URL(sourcePath, fixture), 'utf8');
      if (sourcePath !== 'story.k4.yml') return text;
      return text + '\npresentation: {captions: {modes: [bubble, bottom], default: bottom}}\n';
    },
  });
  const parsed = graphFrontend.parse(graph, {...graphOptions, sourceId: 'main'});
  assert.equal(parsed.ok, true, JSON.stringify(parsed.diagnostics));
  assert.deepEqual(parsed.storyDocument?.presentation, {
    captions: {modes: ['bubble', 'bottom'], default: 'bottom'},
  });
});

test('a bad voice reference points at the included language file', async () => {
  const sourceGraph = await createDsl4SourceGraph('story.k4.yml', {
    localizedStoryEnabled: true,
    readSource: async (sourcePath) => {
      const text = await readFile(new URL(sourcePath, fixture), 'utf8');
      return sourcePath === 'tracks/en/opening.k4.yml'
        ? text.replace('voiceAsset: arrivalEn', 'voiceAsset: NarratorSkin')
        : text;
    },
  });
  const parsed = graphFrontend.parse(sourceGraph, {...graphOptions, sourceId: 'main'});
  assert.equal(parsed.ok, false);
  const diagnostic = parsed.diagnostics.find(({code}) => code === 'K4-LOCALIZATION-VOICE-KIND');
  assert.equal(diagnostic?.sourceId, 'tracks/en/opening.k4.yml');
  assert.equal(diagnostic?.range.start.line, 3);
  assert.match(diagnostic?.message ?? '', /en.*opening\/arrival/u);
});

test('the validation CLI reports both source locations for duplicate lines', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'dsl4-localized-duplicate-'));
  const input = path.join(directory, 'story.k4.yml');
  const lines = 'lines:\n  opening:\n    arrival: {subtitle: Hello, voiceAsset: null}\n';
  try {
    await Promise.all([
      writeFile(
        input,
        "kamishibai: '4.0'\nlocalization: {default: en, tracks: {en: en.k4.yml}}\nscenes: {opening: [{wait: 1}]}\n",
      ),
      writeFile(path.join(directory, 'en.k4.yml'), `include: second.k4.yml\n${lines}`),
      writeFile(path.join(directory, 'second.k4.yml'), lines),
    ]);
    const stderr = captureWrites();
    const result = cliResult(
      await runCli(['validate-dsl4', '--input', input, '--localized-story'], {
        stderr,
        stdout: captureWrites(),
      }),
      'duplicate validation',
    );
    assert.equal(result.exitCode, 1);
    assert.match(stderr.text, /second\.k4\.yml:3:5: error \[K4-LOCALIZATION-LINE-DUPLICATE\]/u);
    assert.match(stderr.text, /en\.k4\.yml:4:5: First declaration/u);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test('opting in leaves the canonical document for an existing monolingual fixture unchanged', async () => {
  const input = fileURLToPath(
    new URL('./fixtures/dsl4/valid/comprehensive.kamishibai.yaml', import.meta.url),
  );
  const args = ['validate-dsl4', '--input', input, '--format', 'canonical-json'];
  const off = captureWrites();
  const on = captureWrites();
  const stderr = captureWrites();
  const legacy = cliResult(await runCli(args, {stdout: off, stderr}), 'legacy validation');
  assert.equal(legacy.exitCode, 0, stderr.text);
  assert.equal(
    cliResult(
      await runCli([...args, '--localized-story'], {stdout: on, stderr}),
      'monolingual validation with the flag on',
    ).exitCode,
    0,
    stderr.text,
  );
  assert.equal(on.text, off.text);
});

test('a choice option label with labelId is a localized label like setText.labelId', async () => {
  const choices = new URL('./fixtures/dsl4/localized-choices/', import.meta.url);
  const story = (await readFile(new URL('story.k4.yml', choices), 'utf8')).replace(
    `    - StairsLabel.setText: {labelId: takeStairs, style: ChoiceLabel}
    - ShoreLabel.setText: {labelId: followShore, style: ChoiceLabel}
    - touchInputToChangeScene:
        routes: {StairsChoice: chooseStairs, ShoreChoice: chooseShore}
`,
    `    - choice:
        options:
          stairs:
            scene: chooseStairs
            touch: StairsChoice
            label: {actor: StairsLabel, labelId: takeStairs, style: ChoiceLabel}
          shore:
            scene: chooseShore
            touch: ShoreChoice
            label: {actor: ShoreLabel, labelId: followShore, style: ChoiceLabel}
`,
  );
  assert.match(story, /label: \{actor: StairsLabel/u);
  const load = (trackText?: string) =>
    createDsl4SourceGraph('story.k4.yml', {
      localizedStoryEnabled: true,
      readSource: (filename) =>
        filename === 'story.k4.yml'
          ? Promise.resolve(story)
          : trackText !== undefined && filename === 'tracks/ja/crossroads.k4.yml'
            ? Promise.resolve(trackText)
            : readFile(new URL(filename, choices), 'utf8'),
    });
  const accepted = graphFrontend.parse(await load(), {...graphOptions, sourceId: 'main'});
  assert.deepEqual(
    accepted.diagnostics.map(({code}) => code),
    [],
  );

  const track = await readFile(new URL('tracks/ja/crossroads.k4.yml', choices), 'utf8');
  const missing = graphFrontend.parse(
    await load(track.replace('    followShore: 水辺へ進む', '    unused: 未参照')),
    {...graphOptions, sourceId: 'main'},
  );
  assert.deepEqual(missing.diagnostics.map(({code}) => code).sort(), [
    'K4-LOCALIZATION-LABEL-MISSING',
    'K4-LOCALIZATION-LABEL-UNKNOWN',
  ]);
});

test('reports localized choice labels with track and common-script locations', async () => {
  const choices = new URL('./fixtures/dsl4/localized-choices/', import.meta.url);
  const sourcePath = 'tracks/ja/crossroads.k4.yml';
  const original = await readFile(new URL(sourcePath, choices), 'utf8');
  const load = (text: string) =>
    createDsl4SourceGraph('story.k4.yml', {
      localizedStoryEnabled: true,
      readSource: (filename) =>
        filename === sourcePath
          ? Promise.resolve(text)
          : readFile(new URL(filename, choices), 'utf8'),
    });
  const graph = await load(original.replace('    followShore: 水辺へ進む', '    unused: 未参照'));
  const result = graphFrontend.parse(graph, {...graphOptions, sourceId: 'main'});
  const missing = result.diagnostics.find(({code}) => code === 'K4-LOCALIZATION-LABEL-MISSING');
  const unused = result.diagnostics.find(({code}) => code === 'K4-LOCALIZATION-LABEL-UNKNOWN');
  assert.match(missing?.message ?? '', /ja.*crossroads\/followShore/u);
  assert.equal(
    requireRecord(missing?.related[0], 'common-script reference').sourceId,
    'story.k4.yml',
  );
  assert.equal(unused?.sourceId, sourcePath);
  assert.equal(unused?.range.start.line, 4);

  await assert.rejects(load(original.replace('水辺へ進む', "''")), {
    code: 'K4-LOCALIZATION-LABEL-INVALID',
    message: /ja.*crossroads\/followShore/u,
  });
  await assert.rejects(load(original + '    takeStairs: 石段へ\n'), {
    code: 'K4-LOCALIZATION-LABEL-DUPLICATE',
    message: /ja.*crossroads\/takeStairs/u,
  });
  await assert.rejects(
    createDsl4SourceGraph('story.k4.yml', {
      localizedStoryEnabled: true,
      readSource: (filename) =>
        filename === 'tracks/ja.k4.yml'
          ? Promise.resolve(
              'include: ja/crossroads.k4.yml\nlabels: {crossroads: {takeStairs: 石段へ}}\n',
            )
          : readFile(new URL(filename, choices), 'utf8'),
    }),
    {
      code: 'K4-LOCALIZATION-LABEL-DUPLICATE',
      message: /ja.*crossroads\/takeStairs/u,
    },
  );
});
