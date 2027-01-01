import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {afterAll, beforeAll, test} from 'vitest';

import {authorDsl4BlockSourceSb3} from '../src/builder/dsl4-block-source-author.js';
import {
  unwrapDsl4AuthoredRuntimeSource,
  wrapDsl4AuthoredRuntimeSource,
} from '../src/builder/dsl4-catalog-extensions.js';
import {md5} from '../src/builder/hash.js';
import {createDsl4EmbeddedAssetBundle} from '../src/dsl4/asset-bundle-descriptor.js';
import {extractDsl4BlockSourcesFromProject} from '../src/dsl4/turbowarp-yaml-json-block-source.js';
import {
  assertEmbeddedDocuments,
  assertStoryBlocks,
  attachDocumentSettings,
  composeStorySource,
  describeStory,
  embedBlockDocuments,
  installReturnToTitle,
  installStoryAssets,
  placeSettingsHatsInSb3,
  readExportedStory,
  simplifyBlocks,
  type WorkProject,
} from '../src/work-sb3/index.js';
import {dsl4TestSourceFrontend} from './helpers/dsl4-test-frontend.ts';

const svg = (color: string) =>
  strToU8(
    `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><path fill="${color}" d="M0 0h4v4H0z"/></svg>`,
  );
const night = svg('#012');
const runtime =
  '// ID: kubohiroyakamishibai4\n// Kamishibai capabilities: narrative-control-v1\n// Kamishibai capabilities: simple-speech-v1\n(function(Scratch){})(Scratch);\n';
const source = `kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: navigation.nextAction
assets:
  night:
    kind: backdrop
    file: assets/night.svg
  evening:
    kind: backdrop
    name: dusk
scenes:
  opening:
    - stage: evening
    - wait: 1
    - stage: night
`;

let directory: string;
let emptyBundle: unknown;
beforeAll(async () => {
  const parsed = dsl4TestSourceFrontend.parse(
    "kamishibai: '4.0'\nscenes:\n  opening:\n    - wait: 1\n",
  );
  assert(parsed.ok);
  emptyBundle = await createDsl4EmbeddedAssetBundle(
    parsed.storyDocument,
    {manifest: {formatVersion: 1, assets: []}, getFile: () => new Uint8Array()},
    {maxFiles: 10, maxTotalBytes: 4096},
  );
  directory = await mkdtemp(path.join(tmpdir(), 'work-sb3-story-'));
  await mkdir(path.join(directory, 'assets'));
  await writeFile(path.join(directory, 'assets/night.svg'), night);
});
afterAll(() => rm(directory, {recursive: true, force: true}));

/** A base in the shape of the App's own: a Stage with one backdrop and the title at launch. */
function base(): Uint8Array {
  const dusk = svg('#940');
  const assetId = md5(Buffer.from(dusk));
  const costume = {
    name: 'dusk',
    assetId,
    dataFormat: 'svg',
    md5ext: `${assetId}.svg`,
    bitmapResolution: 1,
    rotationCenterX: 2,
    rotationCenterY: 2,
  };
  const block = {inputs: {}, fields: {}, shadow: false};
  const project = {
    targets: [
      {
        isStage: true,
        name: 'Stage',
        variables: {},
        lists: {},
        broadcasts: {},
        comments: {},
        costumes: [costume],
        sounds: [],
        blocks: {
          flag: {
            ...block,
            opcode: 'event_whenflagclicked',
            next: 'title',
            parent: null,
            topLevel: true,
            x: 0,
            y: 0,
          },
          title: {
            ...block,
            opcode: 'kubohiroyakamishibai4_kubohiroyakamishibairuntime4__showTitle',
            next: null,
            parent: 'flag',
            topLevel: false,
          },
        },
      },
    ],
    monitors: [],
    extensions: ['kubohiroyakamishibai4'],
    extensionStorage: {
      kubohiroyakamishibai4: {
        components: {
          kubohiroyakamishibairuntime4: {
            source: {sourceId: 'story', displayName: 'story.k4.yml'},
            artifact: {controlProfile: 'production'},
            application: {mode: 'story'},
            assets: emptyBundle,
          },
        },
      },
    },
    extensionURLs: {
      kubohiroyakamishibai4: `data:text/javascript;base64,${Buffer.from(runtime).toString('base64')}`,
    },
  };
  return zipSync({'project.json': strToU8(JSON.stringify(project)), [costume.md5ext]: dusk});
}

function authored(sourceText = source): Uint8Array {
  const result = authorDsl4BlockSourceSb3({
    baseBytes: base(),
    sourceText,
    sourceFrontend: dsl4TestSourceFrontend,
    narrativeRuntimeSource: runtime,
  });
  assert(result.ok, JSON.stringify(result));
  return result.bytes;
}
const projectOf = (archive: Uint8Array) =>
  JSON.parse(strFromU8(unzipSync(archive)['project.json']!)) as WorkProject;
function changed(archive: Uint8Array, change: (project: WorkProject) => void): Uint8Array {
  const files = unzipSync(archive);
  const project = projectOf(archive);
  change(project);
  return zipSync({...files, 'project.json': strToU8(JSON.stringify(project))});
}
/** The story as an author opens it, with its files in the project. */
async function editable(): Promise<Buffer> {
  const {archive} = await simplifyBlocks(authored(), {assetRoot: directory});
  return embedBlockDocuments(attachDocumentSettings(archive), {entryFile: 'story.k4.yml'});
}
const readBlocks = (archive: Uint8Array) => {
  const {entryPath, sources} = extractDsl4BlockSourcesFromProject(projectOf(archive));
  return sources[entryPath]!;
};
const settingsHat = (project: WorkProject) =>
  Object.values(project.targets[0]!.blocks).find(({opcode}) =>
    opcode?.endsWith('__embeddedYamlConfig'),
  )!;

test('simplifyBlocks moves files into the project and leaves out what the App supplies', async () => {
  const input = authored();
  const result = await simplifyBlocks(input, {assetRoot: directory});
  assert.deepEqual([result.materialized, result.omitted], [1, 3]);
  const text = readBlocks(result.archive);
  assert.doesNotMatch(text, /assets:/u);
  assert.match(text, /stage: dusk/u);
  const costumes = projectOf(result.archive).targets[0]!.costumes as {
    name: string;
    md5ext: string;
  }[];
  const stored = costumes.find(({name}) => name === 'night');
  assert(stored);
  assert.deepEqual(unzipSync(result.archive)[stored.md5ext], night);
  assert.equal(
    await describeStory(text, result.archive, directory),
    await describeStory(source, input, directory),
  );
  assert.deepEqual((await simplifyBlocks(input, {assetRoot: directory})).archive, result.archive);
  const again = await simplifyBlocks(result.archive, {assetRoot: directory});
  assert.deepEqual([again.materialized, again.omitted], [0, 0]);
  assert.deepEqual(again.archive, result.archive);
});

test('simplifyBlocks returns an SB3 that the App did not author unchanged', async () => {
  const input = changed(authored(), (project) => {
    delete project.extensionURLs;
  });
  const result = await simplifyBlocks(input, {assetRoot: directory});
  assert.deepEqual(new Uint8Array(result.archive), new Uint8Array(input));
});

test('embedBlockDocuments makes an editable story that assertStoryBlocks compares', async () => {
  const archive = await editable();
  await assertStoryBlocks(archive, source, {storyDirectory: directory});
  await assert.rejects(
    assertStoryBlocks(archive, source.replace('wait: 1', 'wait: 2'), {storyDirectory: directory}),
    /do not hold the same story/u,
  );
  const loose = changed(archive, (project) => {
    const {blocks} = project.targets[0]!;
    const definition = blocks[String(settingsHat(project).next)]!;
    blocks.loose = {...structuredClone(definition), next: null, parent: null, topLevel: true};
  });
  await assert.rejects(
    assertStoryBlocks(loose, source, {storyDirectory: directory}),
    /loose on Stage is not connected/u,
  );
});

test('assertEmbeddedDocuments refuses settings outside their hat and a second root', async () => {
  const archive = await editable();
  assertEmbeddedDocuments(projectOf(archive));
  const check = (change: (project: WorkProject) => void, message: RegExp) => {
    const project = projectOf(archive);
    change(project);
    assert.throws(() => assertEmbeddedDocuments(project), message);
  };
  check((project) => {
    settingsHat(project).next = null;
  }, /must hold settings/u);
  check((project) => {
    const {blocks} = project.targets[0]!;
    const script = Object.values(blocks).find(({opcode}) => opcode?.endsWith('__embeddedYaml'))!;
    blocks.moved = {...structuredClone(blocks[String(settingsHat(project).next)]!), next: null};
    script.next = 'moved';
  }, /must be under the settings hat/u);
  check((project) => {
    const {blocks} = project.targets[0]!;
    const root = Object.values(blocks).find(({opcode}) => opcode?.endsWith('embeddedYamlRoot'))!;
    blocks.second = structuredClone(root);
  }, /must have one root/u);
  assert.throws(() => assertEmbeddedDocuments(projectOf(authored())), /must have one root/u);
});

test('composeStorySource and readExportedStory put included documents into one story', async () => {
  const files = {
    'main.k4.yml': "kamishibai: '4.0'\ninclude: scenes.k4.yml\n",
    'scenes.k4.yml': 'scenes:\n  opening:\n    - wait: 1\n',
  };
  const composed = await composeStorySource(files['main.k4.yml'], {
    entryPath: 'main.k4.yml',
    files,
  });
  assert.match(composed, /opening:/u);
  await writeFile(path.join(directory, 'scenes.k4.yml'), files['scenes.k4.yml']);
  assert.equal(await composeStorySource(files['main.k4.yml'], directory), composed);
  assert.equal(await composeStorySource(source, directory), source);

  const outputPath = path.join(directory, 'export.zip');
  await writeFile(
    outputPath,
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => [`story/${name}`, strToU8(text)]),
      ),
    ),
  );
  const report = {
    kind: 'package',
    entryFilename: 'main.k4.yml',
    outputPath,
    files: Object.keys(files).map((name) => ({path: `story/${name}`})),
  };
  assert.equal(await readExportedStory(JSON.stringify(report)), composed);
});

test('installReturnToTitle reuses the title command of the base once', () => {
  const installed = installReturnToTitle(base());
  const [stage] = projectOf(installed).targets;
  const hat = Object.values(stage!.blocks).find(
    ({opcode}) => opcode === 'event_whenbroadcastreceived',
  )!;
  assert.match(stage!.blocks[String(hat.next)]!.opcode!, /__showTitle$/u);
  assert.equal(installReturnToTitle(installed), installed);
  const untitled = changed(base(), (project) => {
    project.targets[0]!.blocks.flag!.next = null;
  });
  assert.throws(() => installReturnToTitle(untitled), /must show the title/u);
});

test('placeSettingsHatsInSb3 moves scripts only and refuses Stage comments', async () => {
  assert.deepEqual(new Uint8Array(placeSettingsHatsInSb3(base())), base());
  const archive = await editable();
  const withoutPlaces = (project: WorkProject) =>
    Object.values(project.targets[0]!.blocks).map(({x: _x, y: _y, ...block}) => block);
  const placed = placeSettingsHatsInSb3(archive);
  assert.deepEqual(withoutPlaces(projectOf(placed)), withoutPlaces(projectOf(archive)));
  const commented = changed(archive, (project) => {
    project.targets[0]!.comments = {note: {blockId: null}};
  });
  assert.throws(() => placeSettingsHatsInSb3(commented), /comments cannot be moved/u);
});

test('unwrapDsl4AuthoredRuntimeSource takes back only what the wrapper wrote', () => {
  const wrapped = wrapDsl4AuthoredRuntimeSource(runtime);
  assert.equal(unwrapDsl4AuthoredRuntimeSource(wrapped), runtime);
  assert.throws(() => unwrapDsl4AuthoredRuntimeSource(runtime), /not a runtime/u);
  assert.throws(
    () =>
      unwrapDsl4AuthoredRuntimeSource(wrapped.replace('configurable: true', 'configurable: false')),
    /not a runtime/u,
  );
});

test('installStoryAssets needs every file the blocks declare', async () => {
  const input = authored();
  await assert.rejects(installStoryAssets(input, input), /lacks a file the blocks declare/u);
  const {archive} = await simplifyBlocks(input, {assetRoot: directory});
  const installed = projectOf(await installStoryAssets(archive, archive));
  assert.deepEqual(installed.extensionStorage, projectOf(archive).extensionStorage);
});
