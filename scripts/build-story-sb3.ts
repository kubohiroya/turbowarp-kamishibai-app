/**
 * Build a kamishibai SB3 from a DSL 4 story, sprite costume images, and Stage backdrop images.
 *
 *   node scripts/build-story-sb3.ts --story work/story.k4.yml \
 *     --sprites work/sprites --backdrops work/stage --output dist/story.sb3
 *
 * Steps:
 *   1. Take the base SB3 (`--base`), or build the current release base in memory.
 *   2. Add one sprite per image folder (folder name = sprite name, file stem = costume name)
 *      and every image of the backdrop folder to the Stage (file stem = backdrop name).
 *   3. Run `build-dsl4` with the story's folder as the project root.
 *
 * Run `pnpm run build:lib` once beforehand; this script reads the built CLI from dist/.
 */
import {spawnSync} from 'node:child_process';
import {mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

import {createDeterministicSb3, importSb3} from '@kubohiroya/sb3-toolchain';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.svg']);

const usage = `Usage:
  node scripts/build-story-sb3.ts --story STORY.k4.yml --output OUT.sb3 \\
    [--sprites DIR] [--sprite NAME=DIR ...] [--backdrops DIR] \\
    [--base BASE.sb3] [--bitmap-resolution 1|2] [--save-base BASE_OUT.sb3] \\
    [-- extra build-dsl4 options]

  --story              DSL 4 story. Its folder becomes build-dsl4's --project-root.
  --sprites DIR        Each subfolder of DIR becomes a sprite named after the folder;
                       its images become the costumes, named after the file stem.
  --sprite NAME=DIR    Adds one sprite NAME with the images of DIR. Repeatable.
  --backdrops DIR      Images of DIR become Stage backdrops, named after the file stem.
  --base BASE.sb3      Base SB3 carrying the kamishibai runtime. Default: the current
                       release base, built from this checkout (takes a while).
  --bitmap-resolution  1 (default) or 2, for PNG/JPEG images drawn at double resolution.
  --save-base FILE     Also write the base SB3 with the added sprites and backdrops.
  --output OUT.sb3     The SB3 to write.

Images: .png .jpg .jpeg .svg, sorted by name (natural order); the first is the initial costume.
Declare one asset per costume or backdrop in the story. The asset ID is the costume or
backdrop name; use the long form when two sprites share a costume name:

  assets:
    normal: costume:Taro                                   # costume "normal" of sprite Taro
    smile: costume:Taro
    HanakoNormal: {kind: costume, target: Hanako, name: normal}
    Forest: backdrop                                       # Stage backdrop "Forest"
  actors:
    Taro: normal
    Hanako: HanakoNormal

Notes:
  - Sprite names must match the actor names of the story.
  - Run \`pnpm run build:lib\` first (\`pnpm story:sb3\` does it): the script runs dist/.
  - A --base that already holds a sprite or backdrop of the same name fails to compose.
  - build-dsl4 does not check that a costume:SPRITE asset names an existing costume;
    a wrong name stops playback with SOURCE_ASSET_NOT_FOUND.

See docs/build-story-sb3.ja.md.`;

interface ImageEntry {
  name: string;
  file: string;
  width: number;
  height: number;
}

function fail(message: string): never {
  console.error(message);
  console.error(`\n${usage}`);
  process.exit(2);
}

const naturalOrder = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});

function svgSize(text: string) {
  const root = /<svg\b[^>]*>/iu.exec(text)?.[0] ?? '';
  const attribute = (name: string) =>
    new RegExp(`\\s${name}\\s*=\\s*["']\\s*([0-9.]+)(?:px)?\\s*["']`, 'iu').exec(root)?.[1];
  const width = Number(attribute('width'));
  const height = Number(attribute('height'));
  if (width > 0 && height > 0) return {width, height};
  const viewBox = /\sviewBox\s*=\s*["']([^"']+)["']/iu
    .exec(root)?.[1]
    ?.trim()
    .split(/[\s,]+/u);
  if (viewBox?.length === 4) {
    const [, , w, h] = viewBox.map(Number);
    if (w && h && w > 0 && h > 0) return {width: w, height: h};
  }
  return null;
}

function pngSize(bytes: Buffer) {
  if (bytes.length < 24 || bytes.toString('latin1', 1, 4) !== 'PNG') return null;
  return {width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20)};
}

function jpegSize(bytes: Buffer) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1] ?? 0;
    const length = bytes.readUInt16BE(offset + 2);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      return {height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7)};
    }
    offset += 2 + length;
  }
  return null;
}

async function imageSize(file: string) {
  const bytes = await readFile(file);
  const extension = path.extname(file).toLowerCase();
  const size =
    extension === '.svg'
      ? svgSize(bytes.toString('utf8'))
      : extension === '.png'
        ? pngSize(bytes)
        : jpegSize(bytes);
  if (!size) fail(`Cannot read the image size of ${file}`);
  return size;
}

async function readImages(directory: string): Promise<ImageEntry[]> {
  const resolved = path.resolve(directory);
  const entries = await readdir(resolved, {withFileTypes: true}).catch(() =>
    fail(`Cannot read folder ${directory}`),
  );
  const files = entries
    .filter(
      (entry) => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()),
    )
    .map((entry) => entry.name)
    .sort(naturalOrder.compare);
  const images: ImageEntry[] = [];
  const names = new Set<string>();
  for (const fileName of files) {
    const name = path.basename(fileName, path.extname(fileName));
    if (names.has(name)) fail(`Two images in ${directory} share the name ${name}`);
    names.add(name);
    const file = path.join(resolved, fileName);
    images.push({name, file, ...(await imageSize(file))});
  }
  return images;
}

/** Quote a YAML scalar as a JSON string, which YAML 1.2 reads the same way. */
const q = (value: string) => JSON.stringify(value);

function projectAssetsYaml(
  manifestDirectory: string,
  sprites: ReadonlyMap<string, ImageEntry[]>,
  backdrops: readonly ImageEntry[],
  bitmapResolution: number,
) {
  const lines = ['formatVersion: 1', ''];
  if (sprites.size > 0) {
    lines.push('sprites:');
    let layerOrder = 1;
    for (const name of sprites.keys()) {
      lines.push(
        `  ${q(name)}:`,
        `    layerOrder: ${layerOrder++}`,
        '    visible: false',
        '    x: 0',
        '    y: 0',
        '    size: 100',
        '    direction: 90',
        '    draggable: false',
        '    rotationStyle: all around',
        '    volume: 100',
      );
    }
    lines.push('');
  }
  lines.push('assets:');
  const image = (id: string, kind: string, entry: ImageEntry, target?: string) => {
    const resolution = path.extname(entry.file).toLowerCase() === '.svg' ? 1 : bitmapResolution;
    lines.push(
      `  ${q(id)}:`,
      `    kind: ${kind}`,
      ...(target === undefined ? [] : [`    target: ${q(target)}`]),
      `    name: ${q(entry.name)}`,
      `    file: ${q(path.relative(manifestDirectory, entry.file).split(path.sep).join('/'))}`,
      `    bitmapResolution: ${resolution}`,
      `    rotationCenterX: ${Math.round(entry.width / 2)}`,
      `    rotationCenterY: ${Math.round(entry.height / 2)}`,
    );
  };
  for (const [sprite, costumes] of sprites) {
    for (const costume of costumes) image(`${sprite}/${costume.name}`, 'costume', costume, sprite);
  }
  for (const backdrop of backdrops) image(`Stage/${backdrop.name}`, 'backdrop', backdrop);
  return `${lines.join('\n')}\n`;
}

async function releaseBase(outputPath: string) {
  console.log('Building the release base SB3 from this checkout…');
  const [{createKamishibaiSb3}, {createDsl4ReleaseSourceFiles}] = await Promise.all([
    import('./sb3/build.ts'),
    import('./sb3/dsl4-downloadable-release.ts'),
  ]);
  const sourceDirectory = path.join(path.dirname(outputPath), 'release-source');
  const {mkdir} = await import('node:fs/promises');
  for (const [relativePath, contents] of await createDsl4ReleaseSourceFiles()) {
    const target = path.join(sourceDirectory, relativePath);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, contents);
  }
  const release = await createKamishibaiSb3({sourceDirectory});
  await writeFile(outputPath, release.archive);
}

async function main() {
  const separator = process.argv.indexOf('--');
  const ownArguments = separator === -1 ? process.argv.slice(2) : process.argv.slice(2, separator);
  const passThrough = separator === -1 ? [] : process.argv.slice(separator + 1);
  let values;
  try {
    ({values} = parseArgs({
      args: ownArguments,
      options: {
        story: {type: 'string'},
        output: {type: 'string'},
        sprites: {type: 'string'},
        sprite: {type: 'string', multiple: true},
        backdrops: {type: 'string'},
        base: {type: 'string'},
        'bitmap-resolution': {type: 'string', default: '1'},
        'save-base': {type: 'string'},
        help: {type: 'boolean', short: 'h'},
      },
    }));
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  if (values.help) {
    console.log(usage);
    return;
  }
  if (!values.story) fail('--story is required');
  if (!values.output) fail('--output is required');
  const bitmapResolution = Number(values['bitmap-resolution']);
  if (bitmapResolution !== 1 && bitmapResolution !== 2) fail('--bitmap-resolution must be 1 or 2');

  const sprites = new Map<string, ImageEntry[]>();
  const addSprite = async (name: string, directory: string) => {
    if (sprites.has(name)) fail(`Sprite ${name} is given twice`);
    const images = await readImages(directory);
    if (images.length === 0) fail(`Sprite folder ${directory} has no images`);
    sprites.set(name, images);
  };
  if (values.sprites) {
    const root = path.resolve(values.sprites);
    const folders = (await readdir(root, {withFileTypes: true}))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort(naturalOrder.compare);
    for (const folder of folders) await addSprite(folder, path.join(root, folder));
  }
  for (const spec of values.sprite ?? []) {
    const index = spec.indexOf('=');
    if (index < 1) fail(`--sprite expects NAME=DIR, got ${spec}`);
    await addSprite(spec.slice(0, index), spec.slice(index + 1));
  }
  const backdrops = values.backdrops ? await readImages(values.backdrops) : [];

  const storyPath = path.resolve(values.story);
  if (!(await stat(storyPath).catch(() => null))?.isFile()) fail(`Story ${values.story} not found`);
  const outputPath = path.resolve(values.output);

  const work = await mkdtemp(path.join(tmpdir(), 'kamishibai-story-sb3-'));
  try {
    const basePath = values.base ? path.resolve(values.base) : path.join(work, 'release-base.sb3');
    if (!values.base) await releaseBase(basePath);

    let storyBasePath = basePath;
    if (sprites.size > 0 || backdrops.length > 0) {
      const baseSource = path.join(work, 'base-source');
      await importSb3({inputPath: basePath, outputDirectory: baseSource});
      const manifestPath = path.join(work, 'project-assets.yml');
      await writeFile(manifestPath, projectAssetsYaml(work, sprites, backdrops, bitmapResolution));
      const allowedAssetRoots = [
        ...new Set([...sprites.values(), backdrops].flat().map(({file}) => path.dirname(file))),
      ];
      const composed = await createDeterministicSb3(baseSource, {
        allowedAssetRoots,
        projectAssetsPath: manifestPath,
      });
      storyBasePath = path.join(work, 'story-base.sb3');
      await writeFile(storyBasePath, composed.archive);
      for (const [name, costumes] of sprites) {
        console.log(`Sprite ${name}: ${costumes.map(({name: costume}) => costume).join(', ')}`);
      }
      if (backdrops.length > 0) {
        console.log(`Stage backdrops: ${backdrops.map(({name}) => name).join(', ')}`);
      }
    }
    if (values['save-base']) {
      await writeFile(path.resolve(values['save-base']), await readFile(storyBasePath));
    }

    const result = spawnSync(
      process.execPath,
      [
        path.join(repositoryRoot, 'bin/turbowarp-kamishibai.mjs'),
        'build-dsl4',
        '--base',
        storyBasePath,
        '--project-root',
        path.dirname(storyPath),
        '--source',
        path.basename(storyPath),
        '--output',
        outputPath,
        '--control-profile',
        'production',
        '--channel',
        'bundled',
        '--replace-existing',
        ...passThrough,
      ],
      {stdio: 'inherit'},
    );
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      return;
    }
    console.log(`Wrote ${outputPath}`);
  } finally {
    await rm(work, {recursive: true, force: true});
  }
}

await main();
