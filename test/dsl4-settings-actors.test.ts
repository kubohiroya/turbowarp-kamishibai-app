import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {test} from 'vitest';
import {parse} from 'yaml';

import {
  authorDsl4BlockSourceGraphSb3,
  authorDsl4BlockSourceSb3,
} from '../src/builder/dsl4-block-source-author.js';
import {serializeDsl4CanonicalDocument} from '../src/builder/dsl4-validate.js';
import {createDsl4BlockSourceGraph} from '../src/dsl4/block-source-export.js';
import {
  dsl4AuthoringBlockName,
  dsl4SettingsActorsRuntimeCapability,
  dsl4UnifiedDeclarationsRuntimeCapability,
} from '../src/dsl4/block-source-shared.js';
import {readDsl4SectionAuthoringState} from '../src/dsl4/block-source-section-state.js';
import {prepareDsl4EmbeddedBlockStoryProject} from '../src/dsl4/platform/embedded-block-story.js';
import {loadDsl4RuntimeComponent} from '../src/dsl4/runtime-artifact-loader.js';
import {createDsl4SourceGraph} from '../src/dsl4/source-graph.js';
import {createDsl4SourceGraphFrontend} from '../src/dsl4/source-graph-frontend.js';
import {createDsl4StructuredBlockSourceDeclaration} from '../src/dsl4/structured-block-source.js';
import {extractDsl4BlockSourcesFromProject} from '../src/dsl4/turbowarp-yaml-json-block-source.js';
import {dsl4TestProductionSourceFrontend as frontend} from './helpers/dsl4-test-frontend.ts';
import {okResult} from './helpers/result-outcome.ts';
import {requireRecord} from './helpers/require-value.ts';

type Blocks = ReturnType<typeof createDsl4StructuredBlockSourceDeclaration>;
type Project = {targets: {isStage: boolean; name: string; blocks: Blocks}[]};

const source = {
  kamishibai: '4.0',
  controls: {keymaps: {production: {Space: 'navigation.nextAction'}}},
  assets: {
    Cover: {kind: 'backdrop', name: 'Menu'},
    HeroIdle: 'costume:Hero',
    FriendIdle: 'costume:Friend',
  },
  cover: {backdrop: 'Cover'},
  actors: {Hero: 'HeroIdle', Friend: 'FriendIdle'},
  scenes: {opening: [{wait: 1}]},
};
const text = `kamishibai: '4.0'
controls:
  keymaps:
    production: {Space: navigation.nextAction}
assets:
  Cover: {kind: backdrop, name: Menu}
  HeroIdle: costume:Hero
  FriendIdle: costume:Friend
cover: {backdrop: Cover}
actors: {Hero: HeroIdle, Friend: FriendIdle}
scenes:
  opening:
    - Hero.show: {skin: HeroIdle, x: 0, y: 0, scale: 100}
    - wait: 1
`;
const oldRuntime = `${dsl4UnifiedDeclarationsRuntimeCapability}\n// Kamishibai capabilities: invalidate-source-v1\n`;
const currentRuntime = `${oldRuntime}${dsl4SettingsActorsRuntimeCapability}\n`;

const declare = (actorsInSettings?: boolean) =>
  createDsl4StructuredBlockSourceDeclaration({
    source,
    form: 'bundle',
    hatId: 'root',
    ...(actorsInSettings === undefined ? {} : {actorsInSettings}),
  });
const stage = (blocks: Blocks): Project => ({targets: [{isStage: true, name: 'Stage', blocks}]});
const read = (project: Project) =>
  extractDsl4BlockSourcesFromProject(project).sources['Stage.k4.yml']!;
const name = (block: {opcode: string}) => dsl4AuthoringBlockName(block.opcode);
/** The hat that holds each actor, by actor name. */
function actorHats(blocks: Blocks) {
  const hats: Record<string, string> = {};
  for (const block of Object.values(blocks)) {
    if (name(block) !== 'actor') continue;
    let hat = block;
    while (hat.parent !== null) hat = blocks[hat.parent]!;
    const input = block.inputs.NAME as [number, [number, string]];
    const label = hat.inputs.LABEL as [number, [number, string]];
    hats[input[1][1]] = `${name(hat)}:${label[1][1]}`;
  }
  return hats;
}
function base(runtime: string) {
  return zipSync({
    'project.json': strToU8(
      JSON.stringify({
        targets: [{isStage: true, name: 'Stage', blocks: {}}],
        extensions: ['kubohiroyakamishibai4'],
        extensionURLs: {
          kubohiroyakamishibai4: `data:text/javascript;base64,${Buffer.from(runtime).toString('base64')}`,
        },
      }),
    ),
  });
}
const projectOf = (bytes: Uint8Array) =>
  JSON.parse(strFromU8(unzipSync(bytes)['project.json']!)) as Project;
function author(sourceText = text, runtime = currentRuntime) {
  const result = authorDsl4BlockSourceSb3({
    baseBytes: base(runtime),
    sourceText,
    sourceFrontend: frontend,
  });
  assert(result.ok, JSON.stringify(result.diagnostics));
  return projectOf(result.bytes);
}
const canonical = (sourceText: string) =>
  serializeDsl4CanonicalDocument(frontend.parse(sourceText, {sourceId: 'main'}));
/** Put one actor inside a "use this part" section. */
function wrapActor(blocks: Blocks, actor: string, mode: string) {
  const [id, block] = Object.entries(blocks).find(
    ([, candidate]) =>
      name(candidate) === 'actor' &&
      (candidate.inputs.NAME as [number, [number, string]])[1][1] === actor,
  )!;
  const parent = block.parent!;
  blocks.section = {
    opcode: 'kubohiroyakamishibaiauthoring4_useSection',
    next: block.next,
    parent,
    inputs: {SUBSTACK: [2, id]},
    fields: {ENABLED: [mode, null]},
    shadow: false,
    topLevel: false,
  };
  if (block.next) blocks[block.next]!.parent = 'section';
  blocks[parent]!.next = 'section';
  Object.assign(block, {parent: 'section', next: null});
}

test('reads actors from the settings hat and from the story hat as the same YAML', () => {
  const settings = declare();
  assert.deepEqual(actorHats(settings), {Hero: 'kamishibaiConfig:', Friend: 'kamishibaiConfig:'});
  const story = declare(false);
  assert.deepEqual(actorHats(story), {Hero: 'kamishibai:', Friend: 'kamishibai:'});
  assert.deepEqual(parse(read(stage(settings))), source);
  assert.equal(read(stage(settings)), read(stage(story)));
});

test('reports the same actor under both hats as a duplicate definition', () => {
  const blocks = declare();
  const actor = Object.values(blocks).find((block) => name(block) === 'actor')!;
  blocks.duplicate = {...structuredClone(actor), parent: 'root', next: blocks.root!.next};
  blocks[blocks.root!.next!]!.parent = 'duplicate';
  blocks.root!.next = 'duplicate';
  assert.throws(
    () => read(stage(blocks)),
    (error: unknown) => {
      assert(error instanceof Error && /Duplicate or overlapping/u.test(error.message));
      assert.equal((error as Error & {blockId: string}).blockId, 'duplicate');
      return true;
    },
  );
});

test('authors actors under the settings hat only for a runtime that reads them there', () => {
  const current = author();
  assert.deepEqual(actorHats(current.targets[0]!.blocks), {
    Hero: 'kamishibaiConfig:',
    Friend: 'kamishibaiConfig:',
  });
  const old = author(text, oldRuntime);
  assert.deepEqual(actorHats(old.targets[0]!.blocks), {
    Hero: 'kamishibai:',
    Friend: 'kamishibai:',
  });
  assert.equal(read(current), read(old));
  assert.equal(canonical(read(current)), canonical(text));
  assert.equal(read(author(read(current))), read(current));
});

test('keeps a disabled actor in the settings hat through export and regeneration', () => {
  const project = author();
  wrapActor(project.targets[0]!.blocks, 'Friend', 'off');
  const exported = read(project);
  assert.deepEqual(parse(exported).actors, {Hero: 'HeroIdle'});
  assert(readDsl4SectionAuthoringState(exported));

  const again = author(exported);
  assert.deepEqual(actorHats(again.targets[0]!.blocks), {
    Hero: 'kamishibaiConfig:',
    Friend: 'kamishibaiConfig:',
  });
  assert.deepEqual(parse(read(again)).actors, {Hero: 'HeroIdle'});
  const section = Object.values(again.targets[0]!.blocks).find(
    (block) => name(block) === 'useSection',
  )!;
  section.fields.ENABLED = ['on', null];
  assert.deepEqual(parse(read(again)).actors, source.actors);

  assert.throws(() => author(exported, oldRuntime), {code: 'K4-SETTINGS-ACTORS-RUNTIME-001'});
});

test('round-trips included actors without applying those of a section turned off', async () => {
  const files: Record<string, string> = {
    'main.k4.yml':
      "kamishibai: '4.0'\ninclude: [cast.k4.yml]\ninvalidate:\n  - condition: false\n    after: cast.k4.yml\n    then: {include: [extra.k4.yml]}\n" +
      'controls: {keymaps: {production: {Space: navigation.nextAction}}}\n' +
      'assets: {Cover: {kind: backdrop, name: Menu}, HeroIdle: costume:Hero, FriendIdle: costume:Friend, ExtraIdle: costume:Extra}\ncover: {backdrop: Cover}\n' +
      'actors: {Hero: HeroIdle}\nscenes:\n  opening:\n    - wait: 1\n',
    'cast.k4.yml': 'actors: {Friend: FriendIdle}\nscenes:\n  cast:\n    - wait: 1\n',
    'extra.k4.yml': 'actors: {Extra: ExtraIdle}\nscenes:\n  extra:\n    - wait: 1\n',
  };
  const graphFrontend = createDsl4SourceGraphFrontend(frontend);
  const parseOptions = {featureFlags: {dsl4Runtime: true}, maxComposedSourceBytes: 1024 * 1024};
  const compose = (graph: Parameters<typeof graphFrontend.parse>[0]) => {
    const parsed = graphFrontend.parse(graph, parseOptions);
    assert(parsed.ok, JSON.stringify(parsed.diagnostics));
    return parsed.canonicalSource;
  };
  const graph = await createDsl4SourceGraph('main.k4.yml', {
    readSource: (sourcePath) => files[sourcePath]!,
  });
  const authored = await authorDsl4BlockSourceGraphSb3({
    baseBytes: base(currentRuntime),
    sourceGraph: graph,
    sourceFrontend: frontend,
  });
  assert(authored.ok, JSON.stringify(authored.diagnostics));
  const project = projectOf(authored.bytes);
  assert.deepEqual(actorHats(project.targets[0]!.blocks), {
    Hero: 'kamishibaiConfig:',
    Friend: 'kamishibaiConfig:cast.k4.yml',
    Extra: 'kamishibai:extra.k4.yml',
  });
  const readBack = await createDsl4BlockSourceGraph(extractDsl4BlockSourcesFromProject(project));
  assert.equal(canonical(compose(readBack)), canonical(compose(graph)));

  const again = await authorDsl4BlockSourceGraphSb3({
    baseBytes: base(currentRuntime),
    sourceGraph: readBack,
    sourceFrontend: frontend,
  });
  assert(again.ok, JSON.stringify(again.diagnostics));
  const second = projectOf(again.bytes);
  assert.equal(
    canonical(
      compose(await createDsl4BlockSourceGraph(extractDsl4BlockSourcesFromProject(second))),
    ),
    canonical(compose(graph)),
  );
  // Turning the section on brings its actor in.
  const section = Object.values(second.targets[0]!.blocks).find(
    (block) => name(block) === 'useSection',
  )!;
  section.fields.ENABLED = ['on', null];
  const enabled = compose(
    await createDsl4BlockSourceGraph(extractDsl4BlockSourcesFromProject(second)),
  );
  assert.deepEqual(Object.keys(parse(enabled).actors).sort(), ['Extra', 'Friend', 'Hero']);
});

test('a runtime starts the same story from either placement', async () => {
  const options = {
    maxSourceBytes: 16384,
    maxAssetFiles: 10,
    maxTotalAssetBytes: 16384,
    subtleCrypto: webcrypto.subtle,
  };
  const stories = [];
  for (const runtime of [currentRuntime, oldRuntime]) {
    const input = author(text, runtime);
    Object.assign(input.targets[0]!, {
      costumes: [{name: 'Menu', assetId: 'menu', dataFormat: 'svg'}],
    });
    for (const actor of ['Hero', 'Friend'])
      input.targets.push({
        isStage: false,
        name: actor,
        blocks: {},
        ...{costumes: [{name: `${actor}Idle`, assetId: actor, dataFormat: 'svg'}]},
      });
    const prepared = await prepareDsl4EmbeddedBlockStoryProject(input, frontend, options);
    const loaded = okResult(
      await loadDsl4RuntimeComponent(prepared, frontend, options),
      'the compiled block component',
    );
    stories.push(requireRecord(loaded.storyDocument, 'the story'));
  }
  assert(JSON.stringify(stories[0]!.actors).includes('Hero'));
  assert.deepEqual(stories[0]!.actors, stories[1]!.actors);
  assert.deepEqual(stories[0]!.scenes, stories[1]!.scenes);
});
