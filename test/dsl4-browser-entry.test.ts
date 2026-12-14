import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {builtinModules} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {deflateSync} from 'node:zlib';
import {test} from 'vitest';

import {build as bundleModules} from 'esbuild';
import {strToU8, zipSync} from 'fflate';

import {runCli} from '../src/builder/cli.js';
import {addDsl4ImageTargets} from '../src/builder/dsl4-image-targets.js';
import {createDsl4MemoryFileSystem} from '../src/builder/dsl4-memory-file-system.js';
import {addDsl4ImageTargetFiles} from '../src/builder/dsl4-image-targets-core.js';
import {dsl4PosixPath, normalizeDsl4PosixPath} from '../src/builder/portable-path.js';
import {dsl4Md5Hex} from '../src/builder/portable-md5.js';
import {captureWrites, cliResult} from './helpers/cli-command.ts';
import {requireString} from './helpers/require-value.ts';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const browserEntry = path.join(repositoryRoot, 'src', 'browser', 'index.ts');
const narrativePlaybackRuntime = path.join(
  repositoryRoot,
  'src',
  'builder',
  'generated',
  'dsl4-narrative-playback-runtime-extension.js',
);
const builtins = new Set(builtinModules.map((name) => name.replace(/^node:/u, '')));

/** Bundle the browser entry for a browser, failing on any Node built-in or Vite import. */
async function bundleBrowserEntry(options: {banner?: string} = {}) {
  return bundleModules({
    absWorkingDir: repositoryRoot,
    entryPoints: [browserEntry],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    metafile: true,
    logLevel: 'silent',
    ...(options.banner === undefined ? {} : {banner: {js: options.banner}}),
    plugins: [
      {
        name: 'browser-entry-boundary',
        setup(build) {
          build.onResolve({filter: /.*/}, (args) => {
            assert(
              !args.path.startsWith('node:') && !builtins.has(args.path),
              `${args.importer}: Node dependency ${args.path}`,
            );
            assert.notEqual(args.path, 'vite', `${args.importer}: Vite dependency`);
            return undefined;
          });
        },
      },
    ],
  });
}

test('bundles the browser entry for the browser without Node built-ins or Vite', async () => {
  const bundled = await bundleBrowserEntry();
  const inputs = Object.keys(bundled.metafile.inputs);
  assert(inputs.some((input) => input.endsWith('src/builder/dsl4-build-core.ts')));
  for (const input of inputs) {
    assert.doesNotMatch(input, /node_modules\/vite\//u);
    // The Node wrappers supply `node:fs` and `node:path`; the browser entry must not reach them.
    assert.doesNotMatch(
      input,
      /src\/builder\/(?:dsl4-build|dsl4-external-source|dsl4-source-graph|dsl4-local-assets|dsl4-asset-audit|sb3|hash)\.ts$/u,
    );
  }
});

test('follows node:path/posix and node:crypto MD5 exactly', () => {
  const parts = ['', '.', '..', 'a', 'b', '/', '//', 'a/', '/a', 'a/../b', './x', 'x/./y/'];
  const more = ['../..', '.hidden', 'f.txt', 'f.tar.gz', 'dir/', 'a//b', '...', '..a', 'a..'];
  const pieces = [...parts, ...more];
  let seed = 1;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed;
  };
  const pick = () => pieces[next() % pieces.length]!;
  for (let round = 0; round < 3000; round += 1) {
    const segments = Array.from({length: 1 + (next() % 4)}, () =>
      next() % 2 ? pick() : `${pick()}/${pick()}`,
    );
    const [first = '', second = ''] = segments;
    const context = JSON.stringify(segments);
    assert.equal(dsl4PosixPath.resolve('/', ...segments), path.posix.resolve('/', ...segments));
    assert.equal(dsl4PosixPath.join(...segments), path.posix.join(...segments), context);
    assert.equal(
      dsl4PosixPath.relative(`/${first}`, `/${second}`),
      path.posix.relative(`/${first}`, `/${second}`),
      context,
    );
    assert.equal(normalizeDsl4PosixPath(first), path.posix.normalize(first), context);
    assert.equal(dsl4PosixPath.basename(first), path.posix.basename(first), context);
    assert.equal(dsl4PosixPath.extname(first), path.posix.extname(first), context);
    assert.equal(dsl4PosixPath.dirname(first), path.posix.dirname(first), context);
    assert.equal(dsl4PosixPath.isAbsolute(first), path.posix.isAbsolute(first), context);
  }
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 70_000]) {
    const bytes = randomBytes(length);
    assert.equal(dsl4Md5Hex(bytes), createHash('md5').update(bytes).digest('hex'));
  }
  assert.equal(dsl4Md5Hex('紙芝居'), createHash('md5').update('紙芝居').digest('hex'));
});

test('serves files and folders from memory like node:fs/promises', async () => {
  const fileSystem = createDsl4MemoryFileSystem(
    new Map<string, string | Uint8Array>([
      ['/project/story.yml', 'kamishibai: "4.0"\n'],
      ['project/images/a.svg', new Uint8Array([1, 2, 3])],
    ]),
  );
  assert.equal(await fileSystem.realpath('/project/./images/../story.yml'), '/project/story.yml');
  assert.equal((await fileSystem.lstat('/project')).isDirectory(), true);
  assert.equal((await fileSystem.lstat('/project/images/a.svg')).size, 3);
  assert.deepEqual(
    (await fileSystem.readdir('/project', {withFileTypes: true})).map((entry) => [
      entry.name,
      entry.isDirectory(),
    ]),
    [
      ['images', true],
      ['story.yml', false],
    ],
  );
  const handle = await fileSystem.open('/project/images/a.svg', 'r');
  const chunk = new Uint8Array(2);
  assert.equal((await handle.read(chunk, 0, 2, null)).bytesRead, 2);
  assert.equal((await handle.read(chunk, 0, 2, null)).bytesRead, 1);
  assert.equal((await handle.read(chunk, 0, 2, null)).bytesRead, 0);
  await handle.close();
  await assert.rejects(fileSystem.realpath('/project/missing.yml'), {code: 'ENOENT'});
  assert.throws(
    () => createDsl4MemoryFileSystem({'/a': 'file', '/a/b': 'below a file'}),
    /also a folder/u,
  );
});

function crc32(bytes: Uint8Array) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(
    Array.from({length: height}, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3)])),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function svg(width: number, height: number) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`;
}

/** A Standard-runtime base with only the Stage, as an editor saves it before any sprite exists. */
function standardBaseSb3() {
  const project = {
    targets: [
      {
        isStage: true,
        name: 'Stage',
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {start: {opcode: 'event_whenflagclicked', next: null, parent: null}},
        comments: {},
        currentCostume: 0,
        costumes: [],
        sounds: [],
        layerOrder: 0,
        volume: 100,
      },
    ],
    monitors: [],
    extensions: ['kubohiroyakamishibai4'],
    extensionURLs: {kubohiroyakamishibai4: 'data:text/javascript;base64,YXV0aG9yaW5n'},
    extensionStorage: {},
  };
  return zipSync({'project.json': strToU8(`${JSON.stringify(project)}\n`)});
}

const story = `
kamishibai: '4.0'
assets:
  OpeningImage:
    kind: backdrop
    file: opening.svg
    loading: lazy
controls:
  keymaps:
    production:
      Space: navigation.nextAction
scenes:
  opening:
    - stage: OpeningImage
`;

/** The project folder, keyed by path below the project root. */
const projectFiles = (): Record<string, Uint8Array> => ({
  'story.k4.yml': strToU8(story),
  'opening.svg': strToU8(svg(480, 360)),
  'sprites/Cat/1 sit.svg': strToU8(svg(40, 30)),
  'sprites/Cat/10 run.png': png(12, 8),
  'sprites/Cat/2 walk.png': png(10, 6),
  'sprites/Cat/notes.txt': strToU8('not an image'),
  'sprites/Dog/bark.svg': strToU8(svg(20, 20)),
  'backdrops/Sky.svg': strToU8(svg(480, 360)),
});

test('builds the same SB3 from files in memory, without Buffer, as build-dsl4 from folders', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dsl4-browser-entry-'));
  try {
    const projectRoot = path.join(directory, 'project');
    for (const [filePath, bytes] of Object.entries(projectFiles())) {
      const target = path.join(projectRoot, ...filePath.split('/'));
      await mkdir(path.dirname(target), {recursive: true});
      await writeFile(target, bytes);
    }
    const baseSb3Path = path.join(directory, 'base.sb3');
    await writeFile(baseSb3Path, standardBaseSb3());
    const output = path.join(directory, 'dist', 'story.sb3');
    await mkdir(path.dirname(output));
    const cliRun = await runCli(
      [
        'build-dsl4',
        '--base',
        baseSb3Path,
        '--project-root',
        projectRoot,
        '--output',
        output,
        '--control-profile',
        'production',
        '--channel',
        'bundled',
        '--sprites',
        path.join(projectRoot, 'sprites'),
        '--backdrops',
        path.join(projectRoot, 'backdrops'),
        '--bitmap-resolution',
        '2',
      ],
      {stdout: captureWrites()},
    );
    const cliBytes = await readFile(
      requireString(cliResult(cliRun, 'the CLI build').outputPath, 'the CLI output'),
    );

    // Shadow the global so any `Buffer` the browser graph still touched would throw.
    const bundled = await bundleBrowserEntry({banner: 'const Buffer = undefined;'});
    const modulePath = path.join(directory, 'browser-entry.mjs');
    await writeFile(modulePath, requireBundleText(bundled));
    const browser = (await import(
      pathToFileURL(modulePath).href
    )) as typeof import('../src/browser/index.ts');

    const files = projectFiles();
    const fileSystem = browser.createDsl4MemoryFileSystem(
      Object.fromEntries(
        Object.entries(files).map(([filePath, bytes]) => [`/project/${filePath}`, bytes]),
      ),
    );
    const below = (folder: string) =>
      new Map(
        Object.entries(files)
          .filter(([filePath]) => filePath.startsWith(`${folder}/`))
          .map(([filePath, bytes]) => [filePath.slice(folder.length + 1), bytes]),
      );
    const composed = browser.addDsl4ImageTargetFiles(standardBaseSb3(), {
      sprites: below('sprites'),
      backdrops: below('backdrops'),
      bitmapResolution: 2,
    });
    assert.deepEqual(browser.formatDsl4ImageTargetReport(composed.report), [
      'Added sprite Cat: 1 sit, 2 walk, 10 run',
      'Added sprite Dog: bark',
      'Added Stage backdrops: Sky',
    ]);
    const built = await browser.buildDsl4RuntimeComponent({
      baseSb3Bytes: composed.bytes,
      projectRoot: '/project',
      sourceManifest: {formatVersion: 1, mode: 'external', sourceId: 'main', path: 'story.k4.yml'},
      sourceFrontend: browser.createDsl4ProductionSourceFrontend(browser.dsl4Schema, {
        actionMacrosEnabled: false,
        narrativeControlEnabled: true,
        localizedStoryEnabled: false,
        limits: {maxCanonicalSourceBytes: browser.dsl4BuildDefaultLimits.maxSourceBytes},
      }),
      controlProfile: 'production',
      channel: 'bundled',
      ...browser.dsl4BuildDefaultLimits,
      featureFlags: {dsl4NarrativeControl: true, dsl4ActionMacros: false},
      runtimeExtensionSource: await readFile(narrativePlaybackRuntime, 'utf8'),
      poseNetBundle: async () => browser.createDsl4PoseNetRemoteDescriptor(),
      fileSystem,
    });
    assert(!Buffer.isBuffer(built.bytes));
    assert.equal(Buffer.from(built.bytes).equals(cliBytes), true);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

function requireBundleText(bundled: Awaited<ReturnType<typeof bundleBrowserEntry>>) {
  const [file] = bundled.outputFiles ?? [];
  assert(file, 'the browser bundle');
  return file.text;
}

test('adds the same costumes from memory as from image folders', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dsl4-browser-images-'));
  try {
    for (const [filePath, bytes] of Object.entries(projectFiles())) {
      const target = path.join(directory, ...filePath.split('/'));
      await mkdir(path.dirname(target), {recursive: true});
      await writeFile(target, bytes);
    }
    const fromFolders = await addDsl4ImageTargets(standardBaseSb3(), {
      sprites: path.join(directory, 'sprites'),
      backdrops: path.join(directory, 'backdrops'),
      bitmapResolution: 1,
    });
    const files = projectFiles();
    const fromMemory = addDsl4ImageTargetFiles(standardBaseSb3(), {
      sprites: Object.fromEntries(
        Object.entries(files)
          .filter(([filePath]) => filePath.startsWith('sprites/'))
          .map(([filePath, bytes]) => [filePath.slice('sprites/'.length), bytes]),
      ),
      backdrops: {'Sky.svg': files['backdrops/Sky.svg']!, 'notes.txt': new Uint8Array()},
      bitmapResolution: 1,
    });
    assert.deepEqual(fromMemory.report, fromFolders.report);
    assert.equal(Buffer.from(fromMemory.bytes).equals(fromFolders.bytes), true);
    assert.throws(
      () =>
        addDsl4ImageTargetFiles(standardBaseSb3(), {
          sprites: {'Empty/readme.txt': new Uint8Array()},
          bitmapResolution: 1,
        }),
      /Sprite folder sprites\/Empty has no images/u,
    );
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});
