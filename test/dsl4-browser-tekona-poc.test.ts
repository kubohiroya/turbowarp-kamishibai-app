import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {builtinModules} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {afterAll, beforeAll, test} from 'vitest';

import {build as bundleModules} from 'esbuild';
import {parse} from 'yaml';

import {readSb3} from '../src/builder/sb3-core.js';
import {loadTekonaPocMaterials, solidPng, tekonaPocRoot} from './helpers/tekona-poc-materials.ts';

type Adapter = typeof import('../examples/browser-tekona-poc/build-work-sb3.ts');

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const builtins = new Set(builtinModules.map((name) => name.replace(/^node:/u, '')));
const modelUrl = 'https://teachablemachine.withgoogle.com/models/ws40-sato/';
let directory = '';
let adapter: Adapter;
let materials: Awaited<ReturnType<typeof loadTekonaPocMaterials>>;

/**
 * Bundle the adapter the way an application bundles it for a page or a Web Worker: the package's
 * `./browser` entry, `yaml` and `fflate`, and nothing from Node. `Buffer` is shadowed so any use
 * would throw.
 */
beforeAll(async () => {
  const bundled = await bundleModules({
    absWorkingDir: repositoryRoot,
    entryPoints: [path.join(tekonaPocRoot, 'build-work-sb3.ts')],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    logLevel: 'silent',
    banner: {js: 'const Buffer = undefined;'},
    plugins: [
      {
        name: 'browser-boundary',
        setup(build) {
          build.onResolve({filter: /^@kubohiroya\/turbowarp-kamishibai-app\/browser$/}, () => ({
            path: path.join(repositoryRoot, 'src', 'browser', 'index.ts'),
          }));
          build.onResolve({filter: /.*/}, (args) => {
            assert(
              !args.path.startsWith('node:') && !builtins.has(args.path),
              `${args.importer}: Node dependency ${args.path}`,
            );
            return undefined;
          });
        },
      },
    ],
  });
  const [file] = bundled.outputFiles;
  assert(file);
  directory = await mkdtemp(path.join(os.tmpdir(), 'dsl4-tekona-poc-'));
  const modulePath = path.join(directory, 'build-work-sb3.mjs');
  await writeFile(modulePath, file.text);
  adapter = (await import(pathToFileURL(modulePath).href)) as Adapter;
  materials = await loadTekonaPocMaterials();
});

afterAll(async () => {
  if (directory) await rm(directory, {recursive: true, force: true});
});

interface StoryAction {
  invalidate?: {condition: unknown; then: unknown[]};
}

/** The script the work carries, as the runtime reads it. */
function storyOf(bytes: Uint8Array) {
  const {project} = readSb3(bytes);
  const storage = project.extensionStorage as {
    kubohiroyakamishibai4: {components: {kubohiroyakamishibairuntime4: {source: {text: string}}}};
  };
  const text = storage.kubohiroyakamishibai4.components.kubohiroyakamishibairuntime4.source.text;
  const story = parse(text) as {
    assets: Record<string, {name?: string; source?: {url: string}}>;
    scenes: Record<string, {actions: StoryAction[]}>;
  };
  const recognition = (scene: string) =>
    story.scenes[scene]!.actions.filter((action) => action.invalidate).map((action) => {
      const [step] = action.invalidate!.then as Record<string, {steps: {pose: string}[]}>[];
      const [[, pose]] = Object.entries(step!) as [[string, {steps: {pose: string}[]}]];
      return `${pose.steps[0]!.pose}:${String(action.invalidate!.condition)}`;
    });
  return {project, text, story, recognition};
}

function costumes(bytes: Uint8Array, sprite: string) {
  const {project} = readSb3(bytes);
  const target = (project.targets as {name: string; costumes: Record<string, unknown>[]}[]).find(
    (item) => item.name === sprite,
  );
  assert(target, sprite);
  return target.costumes;
}

const md5 = (bytes: Uint8Array) => createHash('md5').update(bytes).digest('hex');

test('builds the scene of one suitor with a new kime PNG and a two-class model', async () => {
  const kimePng = solidPng(72, 72, [230, 80, 40]);
  const buildWorkSb3 = adapter.createBuildWorkSb3(materials);
  const bytes = await buildWorkSb3({
    suitorId: 'sato',
    kimePng: new Blob([kimePng], {type: 'image/png'}),
    modelUrl: modelUrl.slice(0, -1),
    mode: 'scene',
  });
  const {story, recognition} = storyOf(bytes);
  assert.deepEqual(Object.keys(story.scenes), ['sato']);
  // Only the kime of the chosen suitor waits for a pose; the rejected section stays off.
  assert.deepEqual(recognition('sato'), ['kime:true', 'rejected:false']);
  assert.equal(story.assets.SatoPose!.source!.url, modelUrl);
  assert.equal(story.assets['sato-kime']!.name, 'kime-ws');
  const added = costumes(bytes, 'Sato').find((costume) => costume.name === 'kime-ws');
  assert.deepEqual(
    {
      dataFormat: added?.dataFormat,
      bitmapResolution: added?.bitmapResolution,
      assetId: added?.assetId,
    },
    {dataFormat: 'png', bitmapResolution: 2, assetId: md5(kimePng)},
  );
  assert.deepEqual(readSb3(bytes).archive[`${md5(kimePng)}.png`], kimePng);
});

test('keeps every scene and leaves the other suitors without recognition in the full story', async () => {
  const buildWorkSb3 = adapter.createBuildWorkSb3(materials);
  const bytes = await buildWorkSb3({
    suitorId: 'sato',
    kimePng: solidPng(8, 8, [0, 0, 0]),
    modelUrl,
    mode: 'full',
  });
  const {story, recognition, text} = storyOf(bytes);
  assert.deepEqual(Object.keys(story.scenes), ['opening', 'sato', 'kokufu']);
  assert.deepEqual(recognition('sato'), ['kime:true', 'rejected:false']);
  assert.deepEqual(recognition('kokufu'), ['kime:false', 'rejected:false']);
  assert.notEqual(story.assets.KokufuPose!.source!.url, modelUrl);
  // The script keeps its comments, so an editor opening it sees the authored text.
  assert.match(text, /^# 手児奈ワークショップ/u);

  // Without a model URL nothing waits for a pose, and without an image the kime costume stays.
  const unrecognized = await buildWorkSb3({suitorId: 'kokufu', mode: 'full'});
  const plain = storyOf(unrecognized);
  assert.deepEqual(plain.recognition('kokufu'), ['kime:false', 'rejected:false']);
  assert.equal(plain.story.assets['kokufu-kime']!.name, 'kime');
  assert.deepEqual(
    costumes(unrecognized, 'Kokufu').map((costume) => costume.name),
    ['kime', 'rejected', 'stand'],
  );
});

test('saves a work and builds it again from the saved SB3 to the same bytes', async () => {
  const buildWorkSb3 = adapter.createBuildWorkSb3(materials);
  const request = {
    suitorId: 'sato',
    kimePng: solidPng(16, 16, [10, 120, 200]),
    modelUrl,
    mode: 'scene',
  } as const;
  const saved = await buildWorkSb3(request);
  // Reopening needs only the saved SB3: it holds the kime costume, and its script names it.
  const reopened = adapter.createBuildWorkSb3({...materials, baseSb3Bytes: saved});
  const {text} = storyOf(saved);
  const rebuilt = await adapter.createBuildWorkSb3({
    ...materials,
    baseSb3Bytes: saved,
    storyText: text,
  })({suitorId: 'sato', modelUrl, mode: 'scene'});
  assert.deepEqual(rebuilt, saved);
  await assert.rejects(reopened(request), /Sprite Sato already has a costume named kime-ws/u);

  // The editable work keeps the script as embedded YAML documents that the editor opens.
  const editable = await buildWorkSb3({...request, editable: true});
  const hats = (readSb3(editable).project.targets as {blocks: Record<string, {opcode?: string}>}[])
    .flatMap((target) => Object.values(target.blocks))
    .map((block) => block.opcode)
    .filter((opcode) => opcode?.includes('embeddedYaml'));
  assert(hats.length > 0, 'embedded YAML documents');
  assert.deepEqual(storyOf(editable).recognition('sato'), ['kime:true', 'rejected:false']);
});

test('reports a wrong request and stops when it is aborted', async () => {
  const buildWorkSb3 = adapter.createBuildWorkSb3(materials);
  const code = (error: unknown) => (error as {code?: string}).code;
  await assert.rejects(buildWorkSb3({suitorId: 'nobody', mode: 'full'}), (error) => {
    return code(error) === 'unknown-suitor';
  });
  await assert.rejects(
    buildWorkSb3({suitorId: 'sato', kimePng: new Uint8Array([1, 2, 3]), mode: 'full'}),
    (error) => code(error) === 'not-png',
  );
  await assert.rejects(
    buildWorkSb3({suitorId: 'sato', modelUrl: 'http://example.com/model/', mode: 'full'}),
    (error) => code(error) === 'invalid-model-url',
  );
  // A script the builder rejects surfaces as the builder's own error with its diagnostics.
  await assert.rejects(
    adapter.createBuildWorkSb3({
      ...materials,
      storyText: materials.storyText.replace('Tekona.show', 'Nobody.show'),
    })({suitorId: 'sato', mode: 'scene'}),
    (error) => (error as Error).name === 'Dsl4BuildError',
  );

  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    buildWorkSb3({suitorId: 'sato', mode: 'full', signal: aborted.signal}),
    (error) => (error as Error).name === 'AbortError',
  );
  // The builder takes no signal: an abort during the build lets it finish, and the adapter checks
  // the signal right after and rejects instead of returning the bytes. The reason is the cause.
  const later = new AbortController();
  const running = buildWorkSb3({suitorId: 'sato', modelUrl, mode: 'full', signal: later.signal});
  const reason = new Error('the participant closed the page');
  later.abort(reason);
  await assert.rejects(
    running,
    (error) => (error as Error).name === 'AbortError' && (error as Error).cause === reason,
  );
});

test('gives every scene that waits for kime the model URL, appended to the path', async () => {
  const encore = `  encore:
    recognitionModel: KokufuPose
    actions:
      - invalidate:
          condition: false
          then:
            - Sato.pose:
                steps:
                  - pose: kime
                    skin: sato-kime
`;
  const sato = {id: 'sato', sprite: 'Sato', kimeAsset: 'sato-kime', sceneIds: ['sato', 'encore']};
  const story = parse(
    adapter.prepareWorkStory(`${materials.storyText.trimEnd()}\n${encore}`, sato, {
      modelUrl,
      mode: 'full',
      kimeCostumeName: null,
    }),
  ) as {
    assets: Record<string, {source?: {url: string}}>;
    scenes: Record<string, {actions: {invalidate?: {condition: unknown}}[]}>;
  };
  assert.equal(story.scenes.encore!.actions[0]!.invalidate!.condition, true);
  assert.equal(story.assets.SatoPose!.source!.url, modelUrl);
  assert.equal(story.assets.KokufuPose!.source!.url, modelUrl);

  // A share link keeps its query, gets the slash at the end of its path and loses its fragment,
  // which DSL 4.0 does not allow in a remote URL.
  const bytes = await adapter.createBuildWorkSb3(materials)({
    suitorId: 'sato',
    modelUrl: 'https://teachablemachine.withgoogle.com/models/ws40-sato?v=2#top',
    mode: 'scene',
  });
  assert.equal(
    storyOf(bytes).story.assets.SatoPose!.source!.url,
    'https://teachablemachine.withgoogle.com/models/ws40-sato/?v=2',
  );
});

test('carries the builder diagnostics from a worker to the page', async () => {
  const {describeWorkError, restoreWorkError} =
    await import('../examples/browser-tekona-poc/work-error.ts');
  const failure = await adapter
    .createBuildWorkSb3({
      ...materials,
      storyText: materials.storyText.replace('Tekona.show', 'Nobody.show'),
    })({suitorId: 'sato', mode: 'scene'})
    .then(
      () => assert.fail('the build should fail'),
      (error: unknown) => error as Error & {code: string; stage: string; diagnostics: unknown[]},
    );
  assert(failure.diagnostics.length > 0);
  // postMessage copies the record with the structured clone algorithm.
  const restored = restoreWorkError(structuredClone(describeWorkError(failure)));
  assert.deepEqual(
    {
      name: restored.name,
      message: restored.message,
      code: restored.code,
      stage: restored.stage,
      diagnostics: restored.diagnostics,
    },
    {
      name: 'Dsl4BuildError',
      message: failure.message,
      code: failure.code,
      stage: failure.stage,
      diagnostics: failure.diagnostics,
    },
  );
  const aborted = restoreWorkError(describeWorkError(new DOMException('stop', 'AbortError')));
  assert.equal(aborted.name, 'AbortError');
});
