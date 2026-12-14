import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {deflateSync} from 'node:zlib';
import {test} from 'vitest';

import {strToU8, zipSync} from 'fflate';

import {parseCliArguments, runCli, usage} from '../src/builder/cli.js';
import {buildDsl4Story} from '../src/builder/index.js';
import {addDsl4ImageTargets} from '../src/builder/dsl4-image-targets.js';
import {runDsl4LocalPreviewCommand} from '../src/builder/dsl4-local-preview-command.js';
import {readSb3} from '../src/builder/sb3.js';
import {captureWrites, parsedOptions} from './helpers/cli-command.ts';

interface Costume {
  name: string;
  dataFormat: string;
  bitmapResolution: number;
  md5ext: string;
  rotationCenterX: number;
  rotationCenterY: number;
}

interface Target {
  isStage: boolean;
  name: string;
  costumes: Costume[];
  layerOrder?: number;
}

function svg(width: number, height: number, fill: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`;
}

function crc32(bytes: Buffer) {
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

function baseSb3(extraTargets: Record<string, unknown>[] = []) {
  const project = {
    targets: [
      {
        isStage: true,
        name: 'Stage',
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {},
        costumes: [],
        sounds: [],
        layerOrder: 0,
      },
      ...extraTargets,
    ],
    monitors: [],
    extensions: [],
    meta: {semver: '3.0.0'},
  };
  return Buffer.from(zipSync({'project.json': strToU8(JSON.stringify(project))}));
}

async function withImages<T>(callback: (directory: string) => Promise<T>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'dsl4-image-targets-'));
  try {
    await mkdir(path.join(directory, 'sprites', 'Taro'), {recursive: true});
    await mkdir(path.join(directory, 'sprites', 'Hanako'), {recursive: true});
    await mkdir(path.join(directory, 'stage'));
    await writeFile(path.join(directory, 'sprites', 'Taro', 'pose10.svg'), svg(40, 60, 'red'));
    await writeFile(path.join(directory, 'sprites', 'Taro', 'pose2.svg'), svg(40, 60, 'blue'));
    await writeFile(path.join(directory, 'sprites', 'Taro', 'notes.txt'), 'ignored');
    await writeFile(path.join(directory, 'sprites', 'Hanako', 'normal.png'), png(30, 50));
    await writeFile(path.join(directory, 'stage', 'Forest.png'), png(480, 360));
    return await callback(directory);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
}

function targetsOf(bytes: Buffer) {
  const {archive, project} = readSb3(bytes);
  return {archive, targets: project.targets as Target[]};
}

test('adds sprite folders as sprites and the backdrop folder to the Stage', async () => {
  await withImages(async (directory) => {
    const {bytes, report} = await addDsl4ImageTargets(baseSb3(), {
      sprites: path.join(directory, 'sprites'),
      backdrops: path.join(directory, 'stage'),
      bitmapResolution: 2,
    });
    const {archive, targets} = targetsOf(bytes);
    assert.deepEqual(
      targets.map((target) => [target.name, target.costumes.map((costume) => costume.name)]),
      [
        ['Stage', ['Forest']],
        ['Hanako', ['normal']],
        ['Taro', ['pose2', 'pose10']],
      ],
    );
    const [, hanako, taro] = targets;
    assert.equal(taro?.costumes[0]?.dataFormat, 'svg');
    assert.equal(taro?.costumes[0]?.bitmapResolution, 1);
    assert.deepEqual(
      [taro?.costumes[0]?.rotationCenterX, taro?.costumes[0]?.rotationCenterY],
      [20, 30],
    );
    assert.equal(hanako?.costumes[0]?.bitmapResolution, 2);
    assert.deepEqual(
      [hanako?.costumes[0]?.rotationCenterX, hanako?.costumes[0]?.rotationCenterY],
      [15, 25],
    );
    for (const costume of targets.flatMap((target) => target.costumes)) {
      assert.ok(archive[costume.md5ext], `missing ${costume.md5ext}`);
    }
    assert.deepEqual(report, {
      sprites: [
        {name: 'Hanako', created: true, costumes: ['normal']},
        {name: 'Taro', created: true, costumes: ['pose2', 'pose10']},
      ],
      backdrops: ['Forest'],
    });
  });
});

test('adds costumes to a sprite the base already has and rejects a repeated name', async () => {
  await withImages(async (directory) => {
    const existing = {
      isStage: false,
      name: 'Taro',
      variables: {},
      lists: {},
      broadcasts: {},
      blocks: {},
      costumes: [{name: 'base', dataFormat: 'svg', md5ext: 'x.svg'}],
      sounds: [],
      layerOrder: 1,
    };
    const {bytes, report} = await addDsl4ImageTargets(baseSb3([existing]), {
      sprites: path.join(directory, 'sprites'),
      bitmapResolution: 1,
    });
    const taro = targetsOf(bytes).targets.find((target) => target.name === 'Taro');
    assert.deepEqual(
      taro?.costumes.map((costume) => costume.name),
      ['base', 'pose2', 'pose10'],
    );
    assert.equal(report.sprites.find((sprite) => sprite.name === 'Taro')?.created, false);

    await assert.rejects(
      addDsl4ImageTargets(bytes, {sprites: path.join(directory, 'sprites'), bitmapResolution: 1}),
      /Sprite Hanako already has a costume named normal/u,
    );
  });
});

test('rejects an unreadable image and an empty sprite folder', async () => {
  await withImages(async (directory) => {
    await writeFile(path.join(directory, 'stage', 'Broken.png'), 'not a png');
    await assert.rejects(
      addDsl4ImageTargets(baseSb3(), {
        backdrops: path.join(directory, 'stage'),
        bitmapResolution: 1,
      }),
      /Cannot read the image size of Broken\.png/u,
    );
    await mkdir(path.join(directory, 'sprites', 'Empty'));
    await assert.rejects(
      addDsl4ImageTargets(baseSb3(), {
        sprites: path.join(directory, 'sprites'),
        bitmapResolution: 1,
      }),
      /has no images/u,
    );
  });
});

test('parses the build-dsl4 image options', () => {
  const required = [
    'build-dsl4',
    '--base',
    'base.sb3',
    '--project-root',
    'work',
    '--output',
    'dist/story.sb3',
    '--control-profile',
    'production',
    '--channel',
    'bundled',
  ];
  assert.equal(parsedOptions(parseCliArguments(required), 'build-dsl4').imageTargets, undefined);
  const parsed = parsedOptions(
    parseCliArguments([
      ...required,
      '--sprites',
      'work/sprites',
      '--backdrops',
      'work/stage',
      '--bitmap-resolution',
      '2',
    ]),
    'build-dsl4',
  );
  assert.deepEqual(parsed.imageTargets, {
    sprites: path.resolve('work/sprites'),
    backdrops: path.resolve('work/stage'),
    bitmapResolution: 2,
  });
  assert.throws(
    () => parseCliArguments([...required, '--bitmap-resolution', '2']),
    /--bitmap-resolution requires --sprites or --backdrops/u,
  );
  assert.throws(
    () => parseCliArguments([...required, '--sprites', 'work', '--bitmap-resolution', '3']),
    /--bitmap-resolution must be 1 or 2/u,
  );
  assert.match(usage(), /--sprites DIR/u);
});

test('build-dsl4 builds a story that uses the added costumes and backdrops', async () => {
  await withImages(async (directory) => {
    await writeFile(path.join(directory, 'base.sb3'), baseSb3());
    await writeFile(
      path.join(directory, 'story.k4.yml'),
      `kamishibai: '4.0'
assets:
  pose2: costume:Taro
  normal: costume:Hanako
  Forest: backdrop
actors:
  Taro: pose2
  Hanako: normal
controls:
  keymaps:
    production:
      Space: navigation.nextAction
scenes:
  opening:
    - stage: Forest
    - Taro.say: {text: hello, seconds: 1}
`,
    );
    const output = path.join(directory, 'dist', 'story.sb3');
    const stdout = captureWrites();
    await runCli(
      [
        'build-dsl4',
        '--base',
        path.join(directory, 'base.sb3'),
        '--project-root',
        directory,
        '--source',
        'story.k4.yml',
        '--sprites',
        path.join(directory, 'sprites'),
        '--backdrops',
        path.join(directory, 'stage'),
        '--output',
        output,
        '--control-profile',
        'production',
        '--channel',
        'bundled',
      ],
      {stdout},
    );
    assert.match(stdout.text, /Added sprite Taro: pose2, pose10/u);
    assert.match(stdout.text, /Added Stage backdrops: Forest/u);
    const {targets} = targetsOf(await readFile(output));
    assert.deepEqual(
      targets.map((target) => target.name),
      ['Stage', 'Hanako', 'Taro'],
    );
  });
});

test('buildDsl4Story builds the same story through the package API', async () => {
  await withImages(async (directory) => {
    await writeFile(path.join(directory, 'base.sb3'), baseSb3());
    await writeFile(
      path.join(directory, 'story.k4.yml'),
      `kamishibai: '4.0'
assets:
  pose2: costume:Taro
  Forest: backdrop
actors:
  Taro: pose2
controls:
  keymaps:
    production:
      Space: navigation.nextAction
scenes:
  opening:
    - stage: Forest
    - Taro.say: {text: hello, seconds: 1}
`,
    );
    const result = await buildDsl4Story({
      baseSb3: path.join(directory, 'base.sb3'),
      projectRoot: directory,
      source: 'story.k4.yml',
      sprites: path.join(directory, 'sprites'),
      backdrops: path.join(directory, 'stage'),
      output: path.join(directory, 'dist', 'story.sb3'),
      controlProfile: 'production',
    });
    assert.equal(result.outputPath, path.join(directory, 'dist', 'story.sb3'));
    assert.deepEqual(result.imageTargets?.backdrops, ['Forest']);
    assert.deepEqual(
      targetsOf(await readFile(result.outputPath)).targets.map((target) => target.name),
      ['Stage', 'Hanako', 'Taro'],
    );
    await assert.rejects(
      buildDsl4Story({
        projectRoot: directory,
        output: path.join(directory, 'dist', 'other.sb3'),
        controlProfile: 'production',
        bitmapResolution: 2,
      }),
      /bitmapResolution requires sprites or backdrops/u,
    );
  });
});

test('parses the preview-dsl4 image options', () => {
  const parsed = parsedOptions(
    parseCliArguments([
      'preview-dsl4',
      '--watch',
      '--base',
      'base.sb3',
      '--project-root',
      'work',
      '--control-profile',
      'production',
      '--channel',
      'bundled',
      '--sprites',
      'work/sprites',
      '--backdrops',
      'work/stage',
    ]),
    'preview-dsl4',
  );
  assert.deepEqual(parsed.imageTargets, {
    sprites: path.resolve('work/sprites'),
    backdrops: path.resolve('work/stage'),
    bitmapResolution: 1,
  });
});

test('preview-dsl4 builds its runtime from the base with the added images', async () => {
  await withImages(async (directory) => {
    const signalTarget = new EventEmitter();
    const origin = 'http://127.0.0.1:45123';
    let onEvent: ((event: {type: string}) => void) | undefined;
    let runtimeBase: Uint8Array | undefined;
    const stdout = captureWrites();
    const result = await runDsl4LocalPreviewCommand(
      {
        ...parsedOptions(
          parseCliArguments([
            'preview-dsl4',
            '--watch',
            '--base',
            path.join(directory, 'base.sb3'),
            '--project-root',
            directory,
            '--control-profile',
            'production',
            '--channel',
            'bundled',
            '--sprites',
            path.join(directory, 'sprites'),
            '--backdrops',
            path.join(directory, 'stage'),
          ]),
          'preview-dsl4',
        ),
        sourceFrontend: {parse() {}},
      },
      {
        signalTarget,
        readyTimeoutMs: 100,
        stdout,
        stderr: captureWrites(),
        async resolveProjectSource() {
          return {
            manifest: {formatVersion: 1, mode: 'external', sourceId: 'main', path: 'story.k4.yml'},
            manifestPath: null,
            manifestFilename: null,
            manifestExists: false,
          };
        },
        async readFile() {
          return baseSb3();
        },
        async buildRuntime(options: {baseSb3Bytes: Uint8Array}) {
          runtimeBase = Uint8Array.from(options.baseSb3Bytes);
          return {bytes: Uint8Array.of(1, 2, 3)};
        },
        async buildBrowserBundle() {
          return Uint8Array.of(4, 5, 6);
        },
        createHost(options: {onEvent(event: {type: string}): void}) {
          onEvent = options.onEvent;
          return {
            start: async () => ({origin, browserRuntimeReady: false}),
            getLaunchUrl: () => `${origin}/#${'A'.repeat(43)}`,
            getSnapshot: () => ({origin, browserRuntimeReady: true}),
            async dispose() {},
          };
        },
        async openBrowser() {
          queueMicrotask(() => onEvent?.({type: 'local-preview.runtime-ready'}));
          setImmediate(() => signalTarget.emit('SIGINT'));
        },
      },
    );
    assert.deepEqual(result, {exitCode: 0, reason: 'signal', signal: 'SIGINT'});
    assert.match(stdout.text, /Added sprite Taro: pose2, pose10\nAdded Stage backdrops: Forest\n/u);
    const {targets} = targetsOf(Buffer.from(runtimeBase ?? []));
    assert.deepEqual(
      targets.map((target) => target.name),
      ['Stage', 'Hanako', 'Taro'],
    );
  });
});
