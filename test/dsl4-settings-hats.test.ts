import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {describe, test} from 'vitest';
import {encodeSourceDocumentReference} from '@kubohiroya/turbowarp-document-data/composition';
import {parse} from 'yaml';
import schema from '../schema/dsl-4.schema.json' with {type: 'json'};
import {createDsl4ProductionSourceFrontend} from '../src/builder/dsl4-source-frontend.js';
import {createDsl4EmbeddedAssetBundle} from '../src/dsl4/asset-bundle-descriptor.js';
import {
  dsl4RuntimePaletteDeclarations,
  dsl4RuntimePaletteGroups,
  dsl4RuntimeTranslations,
  withDsl4PaletteGroups,
} from '../src/dsl4/block-palette-i18n.js';
import {canonicalDsl4AuthoringOpcode} from '../src/dsl4/block-source-shared.js';
import {convertDsl4ProjectToCompiledProfile} from '../src/dsl4/compiled-project.js';
import {replaceGraphDocumentSource} from '../src/dsl4/embedded-yaml-graph-provider.js';
import {buildKamishibaiGraphDocumentViewCandidate} from '../src/dsl4/embedded-yaml-graph-views.js';
import {
  createDsl4EmbeddedYamlConfigHatDefinition,
  createDsl4EmbeddedYamlHatDefinition,
  createDsl4EmbeddedYamlRootDefinition,
} from '../src/dsl4/embedded-yaml-hat.js';
import {
  dsl4BundledEmbeddedYamlConfigHatOpcode as paletteHat,
  dsl4BundledEmbeddedYamlHatOpcode as documentHat,
} from '../src/dsl4/embedded-yaml-identity.js';
import {
  extractEmbeddedYamlDocumentSources,
  migrateDsl4LegacyBlockProject,
} from '../src/dsl4/embedded-yaml-migration.js';
import {readEmbeddedYamlSourceGraphRecord} from '../src/dsl4/embedded-yaml-source-graph.js';
import {assertKamishibaiDocumentSourceReady} from '../src/dsl4/embedded-yaml-view-state.js';
import {
  hasDsl4EmbeddedBlockStory,
  prepareDsl4EmbeddedBlockStoryProject,
} from '../src/dsl4/platform/embedded-block-story.js';
import {createRuntimeErrorPresentation} from '../src/dsl4/platform/runtime-error-presentation.js';
import {describeDsl4UnusedBlocks} from '../src/dsl4/platform/unused-blocks-notice.js';
import {createDsl4RuntimeArtifactDescriptor} from '../src/dsl4/runtime-artifact-descriptor.js';
import {loadDsl4RuntimeArtifact} from '../src/dsl4/runtime-artifact-loader.js';
import {createDsl4EmbeddedSourceDescriptor} from '../src/dsl4/source-descriptor.js';
import {
  createDsl4BlockAuthoringInfo,
  createDsl4StructuredBlockSourceDeclaration,
} from '../src/dsl4/structured-block-source.js';
import {extractDsl4BlockSourcesFromProject} from '../src/dsl4/turbowarp-yaml-json-block-source.js';

interface Block extends Record<string, unknown> {
  opcode: string;
  next: string | null;
  parent: string | null;
  inputs: Record<string, unknown[]>;
  fields: Record<string, unknown[]>;
}
interface Project extends Record<string, unknown> {
  targets: {
    name: string;
    isStage: boolean;
    blocks: Record<string, Block>;
    comments: Record<string, Record<string, unknown>>;
  }[];
  extensionStorage: {
    kubohiroyakamishibai4: {
      components: {kubohiroyakamishibairuntime4: Record<string, unknown>};
    };
  };
}

const bundle = 'kubohiroyakamishibai4_kubohiroyakamishibairuntime4__';
const blockHat = `${bundle}kamishibaiConfig`;
const storyHat = `${bundle}kamishibai`;
const defaultDocument = encodeSourceDocumentReference({
  providerId: 'kamishibai-dsl4',
  documentId: 'story',
});
const frontend = createDsl4ProductionSourceFrontend(schema);
const limits = {
  maxSourceBytes: 1 << 20,
  maxAssetFiles: 10,
  maxTotalAssetBytes: 1 << 20,
  subtleCrypto: webcrypto.subtle as never,
};
const controls = {keymaps: {production: {Space: 'navigation.nextAction'}}};
const minimal = {kamishibai: '4.0', controls, scenes: {stub: []}};

async function component() {
  const text = JSON.stringify(minimal);
  const parsed = frontend.parse(text);
  assert(parsed.ok);
  const source = await createDsl4EmbeddedSourceDescriptor(text, {
    sourceId: 'main',
    displayName: 'old.k4.yml',
    maxSourceBytes: limits.maxSourceBytes,
  });
  const artifact = await createDsl4RuntimeArtifactDescriptor(
    parsed.storyDocument,
    source,
    'production',
    limits,
  );
  assert(artifact.ok);
  const assets = await createDsl4EmbeddedAssetBundle(
    parsed.storyDocument,
    {
      manifest: {formatVersion: 1, assets: []},
      getFile: () => {
        throw Error('No file');
      },
    },
    {maxFiles: 10, maxTotalBytes: 4096},
  );
  return {
    source,
    artifact: (artifact as unknown as {artifact: unknown}).artifact,
    assets,
    application: {mode: 'story'},
  };
}

/** A block script work with its own settings, a module and a sprite. */
async function blockWork(): Promise<Project> {
  const declaration = (
    label: string,
    source: Record<string, unknown>,
    includeLabels: string[] = [],
  ) =>
    createDsl4StructuredBlockSourceDeclaration({
      source,
      label,
      includeLabels,
      hatId: label || 'main',
      idPrefix: `${label || 'main'}-`,
      form: 'bundle',
      simpleSpeech: false,
      textSafeLiterals: true,
    }) as unknown as Record<string, Block>;
  return {
    targets: [
      {
        name: 'Stage',
        isStage: true,
        comments: {},
        blocks: {
          ...declaration(
            '',
            {controls, variables: {score: 1}, scenes: {opening: [{goto: 'ending'}]}},
            ['part'],
          ),
          ...declaration('part', {scenes: {ending: [{wait: 0}]}}),
        },
      },
      {name: 'Hero', isStage: false, comments: {}, blocks: {}},
    ],
    extensionStorage: {
      kubohiroyakamishibai4: {
        components: {kubohiroyakamishibairuntime4: await component()},
      },
    },
  };
}
const embeddedWork = async () =>
  structuredClone(
    (await migrateDsl4LegacyBlockProject(await blockWork(), {sourceFrontend: frontend})).project,
  ) as Project;

/** Place a settings hat the way the palette creates it, with setting rows below it. */
function place(
  project: Project,
  rows: readonly (readonly [string, Record<string, unknown>])[],
  {
    id = 'placed',
    target = 0,
    opcode = paletteHat,
    document = defaultDocument,
    label = '',
    section,
  }: {
    id?: string;
    target?: number;
    opcode?: string;
    document?: string;
    label?: string;
    section?: 'on' | 'off';
  } = {},
) {
  const blocks = project.targets[target]!.blocks;
  const common = {shadow: false, topLevel: false, fields: {}, inputs: {}};
  blocks[id] = {
    ...common,
    opcode,
    parent: null,
    next: null,
    topLevel: true,
    x: 900,
    y: 40,
    ...(opcode === blockHat || opcode === storyHat
      ? {
          inputs: {
            ...(opcode === storyHat ? {VERSION: [1, [10, '4.0']]} : {}),
            LABEL: [1, [10, label]],
          },
        }
      : {fields: {DOCUMENT: [document, null]}}),
  };
  let parent = id;
  if (section) {
    blocks[`${id}-section`] = {
      ...common,
      opcode: `${bundle}useSection`,
      parent,
      next: null,
      fields: {ENABLED: [section, null]},
      inputs: {SUBSTACK: [2, `${id}-0`]},
    };
    blocks[id]!.next = parent = `${id}-section`;
  }
  rows.forEach(([name, inputs], index) => {
    const row = `${id}-${index}`;
    blocks[row] = {
      ...common,
      opcode: `${bundle}${name}`,
      parent,
      next: null,
      inputs: Object.fromEntries(
        Object.entries(inputs).map(([key, value]) => [
          key,
          [
            1,
            [10, ['NAME', 'LABEL', 'SCENE'].includes(key) ? String(value) : JSON.stringify(value)],
          ],
        ]),
      ),
    };
    if (!(section && index === 0)) blocks[parent]!.next = row;
    parent = row;
  });
  return project;
}
const title = (text: string) => ['titleScreen', {VALUE: {title: text}}] as const;
const variable = (name: string, value: unknown) =>
  ['variable', {NAME: name, VALUE: value}] as const;
const scene = (name: string) => ['scene', {SCENE: name, PROPERTIES: {}}] as const;
const include = (label: string) => ['includeBlocks', {LABEL: label}] as const;

/** Compile the block script the way a green flag does and return its story. */
async function play(project: Project) {
  assertKamishibaiDocumentSourceReady(project, {sourceFrontend: frontend});
  assert.equal(hasDsl4EmbeddedBlockStory(project), true);
  const before = structuredClone(project);
  const prepared = (await prepareDsl4EmbeddedBlockStoryProject(
    project,
    frontend,
    limits,
  )) as Project;
  assert.deepEqual(project, before);
  const {source} =
    prepared.extensionStorage.kubohiroyakamishibai4.components.kubohiroyakamishibairuntime4;
  return parse((source as {text: string}).text) as Record<string, Record<string, unknown>>;
}

/** Play the way the runtime does, which leaves out blocks that never fitted and hears of them. */
async function playToViewer(project: Project) {
  const notes: string[] = [];
  const onUnusedBlocks = (problem: unknown) =>
    void notes.push(describeDsl4UnusedBlocks(problem, 'ja'));
  assertKamishibaiDocumentSourceReady(project, {sourceFrontend: frontend, onUnusedBlocks});
  const prepared = (await prepareDsl4EmbeddedBlockStoryProject(project, frontend, {
    ...limits,
    onUnusedBlocks,
  })) as Project;
  // The step that starts playback, which checks the prepared story against the project.
  const loaded = await loadDsl4RuntimeArtifact(prepared, frontend, {
    maxSourceBytes: limits.maxSourceBytes,
    subtleCrypto: limits.subtleCrypto,
  });
  assert.deepEqual(loaded.diagnostics, []);
  const {source} =
    prepared.extensionStorage.kubohiroyakamishibai4.components.kubohiroyakamishibairuntime4;
  const story = parse((source as {text: string}).text) as Record<string, Record<string, unknown>>;
  return {story, notes};
}

const graphOf = (project: Project) =>
  readEmbeddedYamlSourceGraphRecord(
    project.extensionStorage.kubohiroyakamishibai4.components.kubohiroyakamishibairuntime4
      .sourceDocuments,
  );
async function convert(
  project: Project,
  direction: 'from-source' | 'to-source',
  path = 'story.k4.yml',
  kind = 'schema-blocks',
) {
  const result = await buildKamishibaiGraphDocumentViewCandidate(
    {
      project,
      source: graphOf(project).files[path]!.source,
      reference: {providerId: 'kamishibai-dsl4', documentId: `file:${path}`},
      request: {kind, direction},
    } as never,
    {
      frontend,
      replaceSource: (value: never, id: never, source: never, related: never) =>
        replaceGraphDocumentSource(value, id, source, frontend, false, related),
    } as never,
  );
  return result.project as unknown as Project;
}
/** Apply the visible blocks to the story and check that it can then be played. */
async function reflect(project: Project, path = 'story.k4.yml') {
  const before = structuredClone(project);
  assert.throws(() => assertKamishibaiDocumentSourceReady(project), {
    code: 'K4-SOURCE-VIEW-UNAPPLIED',
  });
  const converted = await convert(project, 'to-source', path);
  assert.deepEqual(project, before);
  assertKamishibaiDocumentSourceReady(converted);
  assert.equal(
    converted.targets.some((target) =>
      Object.values(target.blocks).some(
        ({opcode, next}) => (opcode === paletteHat || opcode === blockHat) && next === null,
      ),
    ),
    false,
  );
  return Object.fromEntries(
    Object.entries(graphOf(converted).files).map(([name, file]) => [name, parse(file.source)]),
  ) as Record<string, Record<string, Record<string, unknown>>>;
}
function presented(run: () => unknown) {
  try {
    run();
  } catch (error) {
    const {code, message, cause} = error as Error & {code: string};
    return createRuntimeErrorPresentation({code, message, cause}, 'ja');
  }
  assert.fail('The project was accepted');
}

describe("the palette's settings hat in a block script work", () => {
  test('applies beside the existing settings, without changing the saved work', async () => {
    const story = await play(place(await blockWork(), [title('題名'), variable('extra', 2)]));
    assert.equal(story.titleScreen!.title, '題名');
    assert.deepEqual(story.variables, {score: 1, extra: 2});
  });

  test('applies whatever document it names, also when the name is blank', async () => {
    for (const document of [
      '',
      ' ',
      encodeSourceDocumentReference({
        providerId: 'kamishibai-dsl4',
        documentId: 'file:gone.k4.yml',
      }),
    ])
      assert.equal(
        (await play(place(await blockWork(), [title('題名')], {document}))).titleScreen!.title,
        '題名',
      );
  });

  test('applies without a kamishibaiConfig, from a sprite, and from several hats', async () => {
    const work = await blockWork();
    const stage = work.targets[0]!.blocks;
    const config = Object.entries(stage).find(([, block]) => block.opcode === blockHat)!;
    // Leave the story's own settings under the story hat, as an older work does.
    let tail = config[1].next!;
    while (stage[tail]!.next) tail = stage[tail]!.next!;
    stage[tail]!.next = stage.main!.next;
    stage[stage.main!.next!]!.parent = tail;
    stage.main!.next = config[1].next;
    stage[config[1].next!]!.parent = 'main';
    delete stage[config[0]];
    place(work, [title('題名')], {target: 1});
    place(work, [variable('a', 1)], {id: 'second'});
    place(work, [variable('b', 2)], {id: 'third', target: 1});
    const story = await play(work);
    assert.equal(story.titleScreen!.title, '題名');
    assert.deepEqual(story.variables, {score: 1, a: 1, b: 2});
  });

  test('keeps "use this part" on and off', async () => {
    for (const section of ['on', 'off'] as const) {
      const work = place(await blockWork(), [title('題名')], {section});
      const extracted = extractDsl4BlockSourcesFromProject(work);
      const source = parse(extracted.sources[extracted.entryPath]!) as Record<string, unknown>;
      assert.deepEqual(source.titleScreen, section === 'on' ? {title: '題名'} : undefined);
    }
  });

  test('ignores detached rows and an empty hat', async () => {
    const work = place(await blockWork(), [title('題名')]);
    Object.assign(work.targets[0]!.blocks['placed-0']!, {parent: null, topLevel: true});
    work.targets[0]!.blocks.placed!.next = null;
    assert.equal((await play(work)).titleScreen, undefined);
  });

  test('keeps playing without settings that do not fit, and tells the author why', async () => {
    const before = await play(await blockWork());
    for (const [rows, expected] of [
      [[variable('score', 2), title('題名')], /同じ設定が2か所にあります/u],
      [[scene('lost')], /「紙芝居の設定」に置けないブロックがあります/u],
      [[['titleScreen', {VALUE: {nope: 1}}]], /「紙芝居の設定」は使っていません/u],
    ] as const)
      for (const target of [0, 1]) {
        const work = place(await blockWork(), rows, {target});
        await assert.rejects(play(work));
        const {story, notes} = await playToViewer(work);
        assert.deepEqual(story, before);
        assert.equal(notes.length, 1);
        assert.match(notes[0]!, /^パレットから置いた「紙芝居の設定」は使っていません。/u);
        assert.match(notes[0]!, expected);
      }
    // Settings that fit are used, so there is nothing to tell.
    const fitting = await playToViewer(place(await blockWork(), [title('題名')]));
    assert.equal(fitting.story.titleScreen!.title, '題名');
    assert.deepEqual(fitting.notes, []);
  });

  test('still stops when the story cannot be played without those settings either', async () => {
    const work = await blockWork();
    work.targets[0]!.blocks = {};
    place(work, [scene('opening')], {id: 'start', opcode: storyHat, label: 'night.k4.yml'});
    place(work, [scene('lost')]);
    await assert.rejects(playToViewer(work), {code: 'K4-BLOCK-SOURCE-MISSING-001'});
  });

  test('names a repeated setting, and its block, in plain Japanese', async () => {
    const work = place(await blockWork(), [variable('score', 2)], {target: 1});
    assert.throws(() => extractDsl4BlockSourcesFromProject(work), {
      code: 'K4-BLOCK-SOURCE-GRAPH-001',
      targetName: 'Hero',
      blockId: 'placed-0',
    });
    const {title: heading, recovery} = presented(() => extractDsl4BlockSourcesFromProject(work));
    assert.equal(heading, '同じ設定が2か所にあります');
    assert.match(recovery, /1つだけ残し/u);
  });

  test('says that a scene does not belong below the settings', async () => {
    const work = place(await blockWork(), [scene('lost')]);
    assert.equal(
      presented(() => extractDsl4BlockSourcesFromProject(work)).title,
      '「紙芝居の設定」に置けないブロックがあります',
    );
  });

  test('asks for a story when the work has none yet', async () => {
    for (const opcode of [paletteHat, blockHat]) {
      const work = await blockWork();
      work.targets[0]!.blocks = {};
      place(work, [title('題名')], {opcode});
      await assert.rejects(play(work), {code: 'K4-BLOCK-SOURCE-MISSING-001'});
      const {title: heading, recovery} = presented(() => extractDsl4BlockSourcesFromProject(work));
      assert.equal(heading, '「紙芝居の設定」を使う台本がありません');
      assert.match(recovery, /「台本の骨組み」から「紙芝居 4\.0」/u);
    }
    const unused = await blockWork();
    unused.targets[0]!.blocks = {};
    assert.equal(hasDsl4EmbeddedBlockStory(place(unused, [])), false);
  });

  test('migrates to the settings hat of the entry document', async () => {
    for (const target of [0, 1]) {
      const work = place(await blockWork(), [title('題名'), variable('extra', 2)], {target});
      const {project} = await migrateDsl4LegacyBlockProject(work, {sourceFrontend: frontend});
      const {sources} = await extractEmbeddedYamlDocumentSources(project, frontend);
      const story = parse(sources['story.k4.yml']!) as Record<string, unknown>;
      assert.deepEqual(story.titleScreen, {title: '題名'});
      assert.deepEqual(story.variables, {score: 1, extra: 2});
      const all = (project as Project).targets.flatMap(({blocks}) => Object.values(blocks));
      assert.equal(all.filter(({opcode}) => opcode === paletteHat).length, 1);
      assert.equal(
        all.some(({opcode}) => canonicalDsl4AuthoringOpcode(opcode).endsWith('_kamishibaiConfig')),
        false,
      );
    }
  });
});

describe('a settings hat in an embedded YAML work', () => {
  test('applies either hat, from the Stage or a sprite, beside the existing settings', async () => {
    for (const opcode of [paletteHat, blockHat])
      for (const target of [0, 1]) {
        const files = await reflect(
          place(await embeddedWork(), [title('題名'), variable('extra', 2)], {opcode, target}),
        );
        assert.equal(files['story.k4.yml']!.titleScreen!.title, '題名');
        assert.deepEqual(files['story.k4.yml']!.variables, {score: 1, extra: 2});
      }
  });

  test('gives the settings to the document the hat names, and to the entry without a name', async () => {
    const path = Object.keys(graphOf(await embeddedWork()).files).find(
      (name) => name !== 'story.k4.yml',
    )!;
    const document = encodeSourceDocumentReference({
      providerId: 'kamishibai-dsl4',
      documentId: `file:${path}`,
    });
    for (const options of [{document}, {opcode: blockHat, label: path}]) {
      const files = await reflect(
        place(await embeddedWork(), [variable('extra', 2)], options),
        path,
      );
      assert.deepEqual(files[path]!.variables, {extra: 2});
      assert.deepEqual(files['story.k4.yml']!.variables, {score: 1});
    }
    const blank = await reflect(
      place(await embeddedWork(), [variable('extra', 2)], {document: ''}),
    );
    assert.deepEqual(blank['story.k4.yml']!.variables, {score: 1, extra: 2});
  });

  test('joins both kinds of hat', async () => {
    const work = place(await embeddedWork(), [title('題名')]);
    place(work, [variable('extra', 2)], {id: 'second', opcode: blockHat});
    const files = await reflect(work);
    assert.equal(files['story.k4.yml']!.titleScreen!.title, '題名');
    assert.deepEqual(files['story.k4.yml']!.variables, {score: 1, extra: 2});
  });

  test('plays an empty hat of either kind without another step', async () => {
    for (const opcode of [paletteHat, blockHat, storyHat]) {
      const work = place(await embeddedWork(), [], {opcode});
      assertKamishibaiDocumentSourceReady(work);
      assert.equal(hasDsl4EmbeddedBlockStory(work), false);
    }
  });

  test('refuses a repeated setting and an unknown document in plain Japanese', async () => {
    const repeated = place(await embeddedWork(), [variable('score', 2)]);
    assert.equal(
      presented(() => assertKamishibaiDocumentSourceReady(repeated)).title,
      '同じ設定が2か所にあります',
    );
    const unknown = place(await embeddedWork(), [title('題名')], {opcode: blockHat, label: 'ない'});
    assert.equal(
      presented(() => assertKamishibaiDocumentSourceReady(unknown)).title,
      '「紙芝居の設定」が指す台本がありません',
    );
  });

  test('refuses settings of a story shown as YAML until it is shown as script blocks', async () => {
    const yaml = await convert(await embeddedWork(), 'to-source');
    const yamlBlocks = await convert(yaml, 'from-source', 'story.k4.yml', 'yaml-blocks');
    for (const shown of [yaml, yamlBlocks]) {
      const work = place(structuredClone(shown), [title('題名')]);
      const {title: heading, recovery} = presented(() => assertKamishibaiDocumentSourceReady(work));
      assert.equal(heading, '「紙芝居の設定」が台本に入っていません');
      assert.match(recovery, /「ブロック表示」に切り替え/u);
      await assert.rejects(extractEmbeddedYamlDocumentSources(work, frontend), {
        code: 'K4-SETTINGS-HAT-VIEW-001',
      });
      await assert.rejects(
        (async () =>
          convertDsl4ProjectToCompiledProfile(structuredClone(work), {
            sourceFrontend: frontend,
            maxSourceBytes: limits.maxSourceBytes,
          } as never))(),
        {code: 'K4-SETTINGS-HAT-VIEW-001'},
      );
      // Showing the script blocks connects the settings, which are then applied as usual.
      const files = await reflect(await convert(work, 'from-source'));
      assert.equal(files['story.k4.yml']!.titleScreen!.title, '題名');
      assert.deepEqual(files['story.k4.yml']!.variables, {score: 1});
    }
  });

  test('counts a block script settings hat as part of an already migrated work', async () => {
    const work = place(await embeddedWork(), [title('題名')], {opcode: blockHat});
    const {report} = await migrateDsl4LegacyBlockProject(work, {sourceFrontend: frontend});
    assert.equal(report.status, 'already-migrated');
  });
});

describe('a story hat and an include block from the palette', () => {
  const heading = (work: Project) => presented(() => extractDsl4BlockSourcesFromProject(work));
  /** Connect rows below the last block of the first script. */
  function extend(work: Project, id: string) {
    const blocks = work.targets[0]!.blocks;
    let tail = 'main';
    while (blocks[tail]!.next) tail = blocks[tail]!.next!;
    blocks[tail]!.next = blocks[id]!.next;
    blocks[blocks[id]!.next!]!.parent = tail;
    delete blocks[id];
    return work;
  }

  test('share the palette with one settings hat, before the embedded YAML blocks', () => {
    const document = [
      createDsl4EmbeddedYamlRootDefinition({HAT: 'hat'}),
      createDsl4EmbeddedYamlHatDefinition({HAT: 'hat'}),
      createDsl4EmbeddedYamlConfigHatDefinition({HAT: 'hat'}),
    ];
    const {blocks} = withDsl4PaletteGroups(
      {
        blocks: [
          ...document,
          ...dsl4RuntimePaletteDeclarations(
            createDsl4BlockAuthoringInfo({sourceSections: true}).blocks,
          ),
        ],
      },
      dsl4RuntimePaletteGroups,
    );
    const visible = (blocks as {opcode: string; hideFromPalette?: boolean}[])
      .filter(({hideFromPalette}) => !hideFromPalette)
      .map(({opcode}) => opcode);
    assert.deepEqual(visible.slice(0, 9), [
      'kamishibai',
      'embeddedYamlConfig',
      'scene',
      'includeBlocks',
      'actionFragment',
      'includeActions',
      'useSection',
      'embeddedYamlRoot',
      'embeddedYaml',
    ]);
    assert.equal(visible.includes('kamishibaiConfig'), false);
    const texts = dsl4RuntimeTranslations.ja!.blocks!;
    assert.equal(texts.kamishibai, '紙芝居 [VERSION] [LABEL]');
    assert.equal(texts.embeddedYaml, 'DSL文書 [DOCUMENT]');
  });

  test('starts a new block script on an empty stage', async () => {
    const work = await blockWork();
    work.targets[0]!.blocks = {};
    place(work, [title('題名')]);
    place(work, [scene('opening')], {id: 'start', opcode: storyHat});
    const story = await play(work);
    assert.equal(story.titleScreen!.title, '題名');
    assert.deepEqual(Object.keys(story.scenes!), ['opening']);
  });

  test('includes a second script by its name', async () => {
    const work = place(await blockWork(), [scene('night')], {
      id: 'second',
      opcode: storyHat,
      label: 'night.k4.yml',
    });
    assert.deepEqual(Object.keys((await play(work)).scenes!), ['opening', 'ending']);
    extend(place(work, [include('night.k4.yml')]), 'placed');
    assert.deepEqual(Object.keys((await play(work)).scenes!).sort(), [
      'ending',
      'night',
      'opening',
    ]);
  });

  test('says in plain Japanese what to do with a blank or repeated name', async () => {
    const blank = place(await blockWork(), [], {id: 'a', opcode: storyHat});
    assert.throws(() => extractDsl4BlockSourcesFromProject(blank), {blockId: 'a'});
    assert.equal(heading(blank).title, '名前のない「紙芝居 4.0」が2つあります');
    const sprite = place(await blockWork(), [scene('night')], {target: 1, opcode: storyHat});
    await assert.rejects(play(sprite), (error: Error & {code: string; targetName: string}) => {
      assert.equal(error.targetName, 'Hero');
      const {code, message, cause} = error;
      assert.equal(
        createRuntimeErrorPresentation({code, message, cause}, 'ja').title,
        '名前のない「紙芝居 4.0」が2つあります',
      );
      return true;
    });
    const repeated = place(await blockWork(), [], {opcode: storyHat, label: 'part'});
    assert.equal(heading(repeated).title, '同じ名前の「紙芝居 4.0」が2つあります');
    const named = await blockWork();
    named.targets[0]!.blocks = {};
    place(named, [scene('night')], {opcode: storyHat, label: 'night.k4.yml'});
    assert.equal(heading(named).title, '台本の始まりの「紙芝居 4.0」がありません');
  });

  test('says in plain Japanese why an include adds nothing', async () => {
    for (const [label, expected] of [
      ['', '「ブロックを取り込む」の名前が空です'],
      ['night', '取り込む「紙芝居 4.0」が見つかりません'],
    ] as const)
      assert.equal(
        heading(extend(place(await blockWork(), [include(label)]), 'placed')).title,
        expected,
      );
    const cycle = await blockWork();
    place(cycle, [include('b')], {id: 'x', opcode: storyHat, label: 'a'});
    place(cycle, [include('a')], {id: 'y', opcode: storyHat, label: 'b'});
    assert.equal(heading(cycle).title, '「ブロックを取り込む」が輪になっています');
  });

  test('plays the same script as before beside unused story blocks, with a note', async () => {
    const before = await play(await blockWork());
    const sprite = place(await blockWork(), [scene('night')], {target: 1, opcode: storyHat});
    const unnamed = await playToViewer(sprite);
    assert.deepEqual(unnamed.story, before);
    assert.match(
      unnamed.notes.join(),
      /^スプライトにある名前のない「紙芝居 4\.0」は使っていません。/u,
    );
    const mixed = place(await embeddedWork(), [scene('night')], {opcode: storyHat});
    const {story, notes} = await playToViewer(mixed);
    assert.deepEqual(Object.keys(story.scenes!), ['night']);
    assert.match(
      notes.join(),
      /^「紙芝居 4\.0」の台本を上演します。「DSL文書」の台本は使っていません。/u,
    );
    // Without a script to start with, no release has played such a work.
    await assert.rejects(
      playToViewer(
        place(await embeddedWork(), [scene('night')], {opcode: storyHat, label: 'night.k4.yml'}),
      ),
      {code: 'K4-STORY-HAT-MIXED-001'},
    );
  });

  test('refuses to build or migrate a work with two kinds of story', async () => {
    for (const label of ['', 'night.k4.yml']) {
      const work = place(await embeddedWork(), [scene('night')], {opcode: storyHat, label});
      assert.equal(
        presented(() => assertKamishibaiDocumentSourceReady(work)).title,
        '台本の始まりが2種類あります',
      );
    }
  });

  test('names an include block of the other kind of story', async () => {
    const script = extend(place(await blockWork(), [['embeddedYamlInclude', {}]]), 'placed');
    const documents = await embeddedWork();
    const blocks = documents.targets[0]!.blocks;
    const hat = Object.entries(blocks).find(([, block]) => block.opcode === documentHat)![0];
    place(documents, [include('part')]);
    blocks['placed-0']!.next = blocks[hat]!.next;
    blocks[blocks[hat]!.next!]!.parent = 'placed-0';
    blocks[hat]!.next = 'placed-0';
    blocks['placed-0']!.parent = hat;
    delete blocks.placed;
    for (const work of [script, documents])
      assert.equal(
        presented(() => assertKamishibaiDocumentSourceReady(work)).title,
        'この台本では使えない取り込みブロックです',
      );
  });
});
