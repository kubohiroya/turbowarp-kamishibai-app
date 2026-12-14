import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';

import {Sb3BuilderError} from './errors.js';
import {md5} from './hash.js';
import {readSb3, serializeSb3} from './sb3.js';

/**
 * Image folders that `build-dsl4` turns into Scratch costumes before it builds the story.
 *
 * Each subfolder of `sprites` adds its images as costumes of the sprite with the subfolder's name,
 * creating the sprite when the base has none. The `backdrops` folder adds its images to the Stage.
 * A costume or backdrop is named after its file name without the extension.
 */
export interface Dsl4ImageTargets {
  readonly sprites?: string | undefined;
  readonly backdrops?: string | undefined;
  readonly bitmapResolution: 1 | 2;
}

export interface Dsl4ImageTargetReport {
  readonly sprites: readonly {
    readonly name: string;
    readonly created: boolean;
    readonly costumes: readonly string[];
  }[];
  readonly backdrops: readonly string[];
}

interface ImageFile {
  readonly name: string;
  readonly bytes: Buffer;
  readonly dataFormat: 'png' | 'jpg' | 'svg';
  readonly width: number;
  readonly height: number;
}

type Target = Record<string, unknown> & {costumes: Record<string, unknown>[]};

const imageFormats = new Map<string, ImageFile['dataFormat']>([
  ['.png', 'png'],
  ['.jpg', 'jpg'],
  ['.jpeg', 'jpg'],
  ['.svg', 'svg'],
]);

const naturalOrder = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});

function fail(message: string, code: string, cause?: unknown): never {
  throw new Sb3BuilderError(message, {stage: 'dsl4-image-targets', code, cause});
}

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
    .split(/[\s,]+/u)
    .map(Number);
  if (viewBox?.length === 4) {
    const [, , boxWidth = 0, boxHeight = 0] = viewBox;
    if (boxWidth > 0 && boxHeight > 0) return {width: boxWidth, height: boxHeight};
  }
  return undefined;
}

function pngSize(bytes: Buffer) {
  if (bytes.length < 24 || bytes.toString('latin1', 1, 4) !== 'PNG') return undefined;
  return {width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20)};
}

function jpegSize(bytes: Buffer) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return undefined;
    const marker = bytes[offset + 1] ?? 0;
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) {
      return {height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7)};
    }
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  return undefined;
}

/** Read the images of one folder, sorted in natural file-name order. */
export async function readDsl4ImageFolder(directory: string): Promise<ImageFile[]> {
  let entries;
  try {
    entries = await readdir(directory, {withFileTypes: true});
  } catch (error) {
    fail(`Cannot read image folder ${directory}`, 'K4-IMAGE-FOLDER-001', error);
  }
  const fileNames = entries
    .filter((entry) => entry.isFile() && imageFormats.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => entry.name)
    .sort(naturalOrder.compare);
  const images: ImageFile[] = [];
  const names = new Set<string>();
  for (const fileName of fileNames) {
    const name = path.basename(fileName, path.extname(fileName));
    if (names.has(name)) {
      fail(`Two images in ${directory} share the name ${name}`, 'K4-IMAGE-NAME-001');
    }
    names.add(name);
    const dataFormat = imageFormats.get(path.extname(fileName).toLowerCase()) ?? 'png';
    const bytes = await readFile(path.join(directory, fileName));
    const size =
      dataFormat === 'svg'
        ? svgSize(bytes.toString('utf8'))
        : dataFormat === 'png'
          ? pngSize(bytes)
          : jpegSize(bytes);
    if (!size) fail(`Cannot read the image size of ${fileName}`, 'K4-IMAGE-SIZE-001');
    images.push({name, bytes, dataFormat, ...size});
  }
  return images;
}

function addCostumes(
  target: Target,
  images: readonly ImageFile[],
  archive: Record<string, Uint8Array>,
  bitmapResolution: 1 | 2,
  description: string,
) {
  const existing = new Set(target.costumes.map((costume) => costume.name));
  for (const image of images) {
    if (existing.has(image.name)) {
      fail(`${description} already has a costume named ${image.name}`, 'K4-IMAGE-NAME-002');
    }
    existing.add(image.name);
    const assetId = md5(image.bytes);
    const md5ext = `${assetId}.${image.dataFormat}`;
    archive[md5ext] = new Uint8Array(image.bytes);
    target.costumes.push({
      name: image.name,
      bitmapResolution: image.dataFormat === 'svg' ? 1 : bitmapResolution,
      dataFormat: image.dataFormat,
      assetId,
      md5ext,
      rotationCenterX: Math.round(image.width / 2),
      rotationCenterY: Math.round(image.height / 2),
    });
  }
}

async function readSpriteFolderNames(directory: string | undefined) {
  if (directory === undefined) return [];
  try {
    return (await readdir(directory, {withFileTypes: true}))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort(naturalOrder.compare);
  } catch (error) {
    fail(`Cannot read sprite folder ${directory}`, 'K4-IMAGE-FOLDER-001', error);
  }
}

/** Add the sprite and backdrop images to a base SB3 and return the new archive bytes. */
export async function addDsl4ImageTargets(
  baseSb3Bytes: Buffer | Uint8Array,
  imageTargets: Dsl4ImageTargets,
): Promise<{bytes: Buffer; report: Dsl4ImageTargetReport}> {
  const {archive, project} = readSb3(baseSb3Bytes);
  const targets = project.targets as Target[];
  const stage = targets.find((target) => target.isStage === true);
  if (!stage || !Array.isArray(stage.costumes)) {
    fail('Base SB3 has no Stage target', 'K4-IMAGE-TARGET-001');
  }
  const sprites: Dsl4ImageTargetReport['sprites'][number][] = [];
  for (const name of await readSpriteFolderNames(imageTargets.sprites)) {
    const directory = path.join(imageTargets.sprites ?? '', name);
    const images = await readDsl4ImageFolder(directory);
    if (images.length === 0)
      fail(`Sprite folder ${directory} has no images`, 'K4-IMAGE-FOLDER-002');
    let target = targets.find((candidate) => candidate.isStage !== true && candidate.name === name);
    const created = target === undefined;
    if (!target) {
      const layerOrder =
        Math.max(0, ...targets.map((candidate) => Number(candidate.layerOrder) || 0)) + 1;
      target = {
        isStage: false,
        name,
        variables: {},
        lists: {},
        broadcasts: {},
        blocks: {},
        comments: {},
        currentCostume: 0,
        costumes: [],
        sounds: [],
        volume: 100,
        layerOrder,
        visible: false,
        x: 0,
        y: 0,
        size: 100,
        direction: 90,
        draggable: false,
        rotationStyle: 'all around',
      };
      targets.push(target);
    }
    addCostumes(target, images, archive, imageTargets.bitmapResolution, `Sprite ${name}`);
    sprites.push({name, created, costumes: images.map((image) => image.name)});
  }
  const backdropImages =
    imageTargets.backdrops === undefined ? [] : await readDsl4ImageFolder(imageTargets.backdrops);
  addCostumes(stage, backdropImages, archive, imageTargets.bitmapResolution, 'The Stage');
  return {
    bytes: serializeSb3(archive, project),
    report: {sprites, backdrops: backdropImages.map((image) => image.name)},
  };
}

/** The lines `build-dsl4` and `preview-dsl4` print for what they added. */
export function formatDsl4ImageTargetReport(report: Dsl4ImageTargetReport | undefined): string[] {
  if (report === undefined) return [];
  return [
    ...report.sprites.map(
      (sprite) =>
        `${sprite.created ? 'Added sprite' : 'Added costumes to sprite'} ${sprite.name}: ${sprite.costumes.join(', ')}`,
    ),
    ...(report.backdrops.length > 0
      ? [`Added Stage backdrops: ${report.backdrops.join(', ')}`]
      : []),
  ];
}
