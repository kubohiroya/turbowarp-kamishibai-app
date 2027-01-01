import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

import {createEmbeddedYamlMarker} from '@kubohiroya/turbowarp-document-data/document-source';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {test} from 'vitest';

import {createDsl4EmbeddedAssetBundle} from '../src/dsl4/asset-bundle-descriptor.js';
import {
  composeGraphComponent,
  createEmbeddedYamlSourceGraphRecord,
} from '../src/dsl4/embedded-yaml-source-graph.js';
import {installDsl4EmbeddedYamlRoot} from '../src/dsl4/embedded-yaml-hat.js';
import {
  dsl4BundledEmbeddedYamlConfigHatOpcode,
  dsl4BundledEmbeddedYamlHatOpcode,
} from '../src/dsl4/embedded-yaml-identity.js';
import {
  maximumStackedRows,
  placeKamishibaiSettingsHat,
  settingsWidth,
} from '../src/dsl4/embedded-yaml-settings-hat.js';
import {createDsl4ProductionSourceFrontend} from '../src/dsl4/production-source-frontend.js';
import schema from '../schema/dsl-4.schema.json' with {type: 'json'};
import {
  assertShownAsBlocks,
  estimateSize,
  placeSettingsHats,
  showScriptAsBlocks,
  type EmbeddedStoryProject,
  type LayoutBlock,
  type PlaceSettingsHatsOptions,
} from '../src/work-sb3/index.js';

const prefix = 'kubohiroyakamishibai4_kubohiroyakamishibairuntime4__';

/** A Stage with a flag script, one document of `rows` settings and other scripts beside them. */
function stage(rows: number): Record<string, LayoutBlock> {
  const hat = (opcode: string, document: string, next: string | null, x: number, y: number) => ({
    opcode,
    fields: {DOCUMENT: [document, null]},
    next,
    topLevel: true,
    x,
    y,
  });
  const blocks: Record<string, LayoutBlock> = {
    flag: {opcode: 'event_whenflagclicked', next: null, topLevel: true, x: 48, y: 64},
    settings: hat(dsl4BundledEmbeddedYamlConfigHatOpcode, 'main', rows ? 'row0' : null, 48, 200),
    other: hat(dsl4BundledEmbeddedYamlHatOpcode, 'scene', 'line', 48, 1000),
    line: {opcode: `${prefix}say`, parent: 'other', next: null},
    script: hat(dsl4BundledEmbeddedYamlHatOpcode, 'main', null, 1000, 64),
    last: {opcode: 'event_whenstageclicked', next: null, topLevel: true, x: 1000, y: 300},
  };
  for (let index = 0; index < rows; index++)
    blocks[`row${index}`] = {
      opcode: `${prefix}asset`,
      parent: index ? `row${index - 1}` : 'settings',
      next: index + 1 < rows ? `row${index + 1}` : null,
    };
  return blocks;
}

const place = (blocks: Record<string, LayoutBlock>, options?: PlaceSettingsHatsOptions) =>
  placeSettingsHats(
    blocks,
    (id) => estimateSize(blocks, id),
    (id) => ({x: blocks[id]!.x!, y: blocks[id]!.y!}),
    options,
  );

test('placeSettingsHats chooses the side the App itself chooses for a new settings hat', () => {
  for (const rows of [1, maximumStackedRows, maximumStackedRows + 1]) {
    const placed = place(stage(rows))!;
    assert.deepEqual(Object.keys(placed).sort(), ['flag', 'last', 'other', 'script', 'settings']);
    // The App's own placement of the same pair, without other scripts nearby.
    const pair = stage(rows);
    for (const id of ['flag', 'other', 'last']) delete pair[id];
    placeKamishibaiSettingsHat(pair, 'script', 'settings');
    const beside = pair.script!.x !== pair.settings!.x;
    assert.equal(beside, rows > maximumStackedRows);
    if (beside)
      assert.deepEqual(placed.script, {
        x: placed.settings!.x + settingsWidth,
        y: placed.settings!.y,
      });
    else {
      assert.equal(placed.script!.x, placed.settings!.x);
      assert(placed.script!.y > placed.settings!.y && placed.script!.y < placed.other!.y);
    }
  }
});

test('an arm of a C block counts as one more settings row', () => {
  const blocks = stage(maximumStackedRows - 1);
  blocks.row0!.inputs = {SUBSTACK: [2, 'inner']};
  blocks.inner = {opcode: `${prefix}asset`, parent: 'row0', next: null};
  const placed = place(blocks)!;
  assert.equal(placed.script!.x, placed.settings!.x + settingsWidth);
});

test('columnGap moves the following columns only', () => {
  const standard = place(stage(1))!;
  const wide = place(stage(1), {columnGap: 192})!;
  assert.equal(wide.last!.x - standard.last!.x, 96);
  assert.deepEqual({...wide, last: null}, {...standard, last: null});
});

test('inputLabelWidth applies to every input without a block, nested ones included', () => {
  const blocks: Record<string, LayoutBlock> = {
    actor: {opcode: 'a', inputs: {X: [1, [4, '']], Y: [1, [4, '']], SUBSTACK: [2, 'inner']}},
    inner: {opcode: 'b', inputs: {A: [1, [10, 'あa']], B: [1, [10, '']], C: [1, [10, '']]}},
  };
  assert.deepEqual(estimateSize(blocks, 'actor'), {width: 240 + 120 + 27 + 64, height: 168});
  assert.deepEqual(estimateSize(blocks, 'actor', {inputLabelWidth: 60}), {
    width: 240 + 180 + 27 + 64,
    height: 168,
  });
});

test('a project without settings hats keeps its layout', () => {
  const blocks = stage(0);
  delete blocks.settings;
  assert.equal(place(blocks), undefined);
});

const main = `kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: navigation.nextAction
`;
const scenes = `# keep this comment
scenes:
  opening:
    - wait: 1
`;

/** An SB3 in the form `build-dsl4 --embedded-source-documents` writes: every document as YAML. */
async function embeddedSb3(files: Record<string, string>): Promise<Uint8Array> {
  const entryPath = 'main.k4.yml';
  const graph = await createEmbeddedYamlSourceGraphRecord({entryPath, files});
  const frontend = createDsl4ProductionSourceFrontend(schema, {localizedStoryEnabled: true});
  const parsed = frontend.parse("kamishibai: '4.0'\nscenes:\n  initial:\n    - wait: 0\n", {
    sourceId: 'story',
  });
  assert(parsed.ok);
  const assets = await createDsl4EmbeddedAssetBundle(
    parsed.storyDocument,
    {manifest: {formatVersion: 1, assets: []}, getFile: () => new Uint8Array()},
    {maxFiles: 10, maxTotalBytes: 4096},
  );
  const component = await composeGraphComponent(
    {
      source: {sourceId: 'story', displayName: entryPath},
      artifact: {controlProfile: 'production'},
      application: {mode: 'story'},
      assets,
    },
    graph,
    frontend,
    {localizedStoryEnabled: true},
  );
  const project = {
    targets: [
      {
        isStage: true,
        name: 'Stage',
        blocks: Object.fromEntries(
          Object.keys(files).map((path, index) => [
            `document${index}`,
            createEmbeddedYamlMarker({
              opcode: dsl4BundledEmbeddedYamlHatOpcode,
              reference: {providerId: 'kamishibai-dsl4', documentId: `file:${path}`},
              x: 32,
              y: 32 + index * 300,
            }),
          ]),
        ),
        comments: {},
      },
    ],
    extensionStorage: {
      kubohiroyakamishibai4: {components: {kubohiroyakamishibairuntime4: component}},
    },
  };
  installDsl4EmbeddedYamlRoot(project, {channel: 'bundled'});
  return zipSync({
    'project.json': strToU8(JSON.stringify(project)),
    'asset.svg': strToU8('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
}
const projectOf = (archive: Uint8Array) =>
  JSON.parse(strFromU8(unzipSync(archive)['project.json']!)) as EmbeddedStoryProject;
const storyOf = (project: EmbeddedStoryProject) => {
  const {editorViews, ...story} = project.extensionStorage!.kubohiroyakamishibai4!.components!
    .kubohiroyakamishibairuntime4 as Record<string, unknown> & {
    editorViews?: {views: Record<string, {activeKind: string}>};
  };
  return {editorViews, story};
};

for (const [label, files] of [
  ['one document', {'main.k4.yml': main + scenes}],
  [
    'several documents',
    {'main.k4.yml': `${main}include: scenes.k4.yml\n`, 'scenes.k4.yml': scenes},
  ],
] as const)
  test(`showScriptAsBlocks opens a story of ${label} as blocks and keeps its YAML`, async () => {
    const input = await embeddedSb3(files);
    assert.throws(() => assertShownAsBlocks(projectOf(input)), /must open as blocks/u);
    const output = await showScriptAsBlocks(input);
    const project = projectOf(output);
    assertShownAsBlocks(project);
    assert.deepEqual(storyOf(project).story, storyOf(projectOf(input)).story);
    assert.deepEqual(unzipSync(output)['asset.svg'], unzipSync(input)['asset.svg']);
    assert.deepEqual(await showScriptAsBlocks(input), output);
  });

test('showScriptAsBlocks lets a work reject the result but not change it', async () => {
  const input = await embeddedSb3({'main.k4.yml': main + scenes});
  const expected = await showScriptAsBlocks(input);
  const output = await showScriptAsBlocks(input, {
    verify(project) {
      assertShownAsBlocks(project);
      project.targets = [];
    },
  });
  assert.deepEqual(output, expected);
  await assert.rejects(
    showScriptAsBlocks(input, {
      verify() {
        throw new Error('Not this work.');
      },
    }),
    /Not this work/u,
  );
});

test('assertShownAsBlocks rejects a document left as YAML or without connected blocks', async () => {
  const shown = projectOf(
    await showScriptAsBlocks(await embeddedSb3({'main.k4.yml': main + scenes})),
  );
  const yaml = structuredClone(shown);
  Object.values(storyOf(yaml).editorViews!.views)[0]!.activeKind = 'source';
  assert.throws(() => assertShownAsBlocks(yaml), /must open as blocks/u);
  const empty = structuredClone(shown);
  for (const {blocks} of empty.targets)
    for (const block of Object.values(blocks)) if (block.topLevel) block.next = null;
  assert.throws(() => assertShownAsBlocks(empty), /must have blocks on the Stage/u);
});

test('showScriptAsBlocks rejects an SB3 without an embedded story', async () => {
  const archive = zipSync({'project.json': strToU8(JSON.stringify({targets: []}))});
  await assert.rejects(showScriptAsBlocks(archive), /must embed its source documents/u);
  await assert.rejects(showScriptAsBlocks(zipSync({})), /must contain project\.json/u);
});

test('the package publishes the work-sb3 entry', async () => {
  const {exports} = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  ) as {exports: Record<string, unknown>};
  assert.deepEqual(exports['./work-sb3'], {
    types: './dist/work-sb3/index.d.ts',
    import: './dist/work-sb3/index.js',
  });
});
