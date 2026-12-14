import {Sb3BuilderError} from './errors.js';
import {dsl4Md5Hex} from './portable-md5.js';
import {readSb3, serializeSb3} from './sb3-core.js';

/**
 * Turning images into Scratch costumes, without a file system.
 *
 * `build-dsl4` reads its image folders on Node (`dsl4-image-targets.js`); a browser passes the same
 * files from memory to {@link addDsl4ImageTargetFiles}. Both add them to the base SB3 here, so a
 * folder and its files in memory give the same SB3.
 */
export interface Dsl4ImageTargetReport {
  readonly sprites: readonly {
    readonly name: string;
    readonly created: boolean;
    readonly costumes: readonly string[];
  }[];
  readonly backdrops: readonly string[];
}

export interface Dsl4ImageFile {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly dataFormat: 'png' | 'jpg' | 'svg';
  readonly width: number;
  readonly height: number;
}

/** Image files keyed by their path, as a `Map` or a plain object. */
export type Dsl4ImageFileSet =
  ReadonlyMap<string, Uint8Array> | Readonly<Record<string, Uint8Array>>;

/** The image folders of `build-dsl4`, given as files in memory. */
export interface Dsl4ImageTargetFiles {
  /**
   * The files of the `sprites` folder, keyed `<sprite>/<file name>`. Each sprite gets the images
   * under its name as costumes, and is created when the base has no sprite of that name.
   */
  readonly sprites?: Dsl4ImageFileSet | undefined;
  /** The files of the `backdrops` folder, keyed by file name; they become Stage backdrops. */
  readonly backdrops?: Dsl4ImageFileSet | undefined;
  readonly bitmapResolution: 1 | 2;
}

type Target = Record<string, unknown> & {costumes: Record<string, unknown>[]};

const imageFormats = new Map<string, Dsl4ImageFile['dataFormat']>([
  ['.png', 'png'],
  ['.jpg', 'jpg'],
  ['.jpeg', 'jpg'],
  ['.svg', 'svg'],
]);

const naturalOrder = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});

function fail(message: string, code: string, cause?: unknown): never {
  throw new Sb3BuilderError(message, {stage: 'dsl4-image-targets', code, cause});
}

function extension(fileName: string) {
  const dot = fileName.lastIndexOf('.');
  return dot <= 0 ? '' : fileName.slice(dot).toLowerCase();
}

/** Whether `fileName` names an image this module turns into a costume. */
export function isDsl4ImageFileName(fileName: string) {
  return imageFormats.has(extension(fileName));
}

/** Sort file or folder names the way the image folders are read: natural order. */
export function sortDsl4ImageNames(names: readonly string[]) {
  return [...names].sort(naturalOrder.compare);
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

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function pngSize(bytes: Uint8Array) {
  if (bytes.length < 24 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    return undefined;
  }
  return {width: view(bytes).getUint32(16), height: view(bytes).getUint32(20)};
}

function jpegSize(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  const data = view(bytes);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return undefined;
    const marker = bytes[offset + 1] ?? 0;
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) {
      return {height: data.getUint16(offset + 5), width: data.getUint16(offset + 7)};
    }
    offset += 2 + data.getUint16(offset + 2);
  }
  return undefined;
}

/**
 * Turn the image files of one folder into costumes, in natural file-name order. Files that are not
 * PNG, JPEG or SVG are skipped; `location` names the folder in error messages.
 */
export function decodeDsl4ImageFiles(
  files: Iterable<readonly [fileName: string, bytes: Uint8Array]>,
  location: string,
): Dsl4ImageFile[] {
  const byName = new Map<string, Uint8Array>();
  for (const [fileName, bytes] of files) {
    if (isDsl4ImageFileName(fileName)) byName.set(fileName, bytes);
  }
  const images: Dsl4ImageFile[] = [];
  const names = new Set<string>();
  for (const fileName of sortDsl4ImageNames([...byName.keys()])) {
    const fileExtension = extension(fileName);
    const name = fileName.slice(0, fileName.length - fileExtension.length);
    if (names.has(name)) {
      fail(`Two images in ${location} share the name ${name}`, 'K4-IMAGE-NAME-001');
    }
    names.add(name);
    const dataFormat = imageFormats.get(fileExtension) ?? 'png';
    const bytes = new Uint8Array(byName.get(fileName)!);
    const size =
      dataFormat === 'svg'
        ? svgSize(new TextDecoder().decode(bytes))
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
  images: readonly Dsl4ImageFile[],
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
    const assetId = dsl4Md5Hex(image.bytes);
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

/**
 * Add decoded sprite and backdrop images to a base SB3. Each sprite's images must already be in
 * costume order; an empty sprite is an error, so the caller can say which folder was empty.
 */
export function addDsl4DecodedImageTargets(
  baseSb3Bytes: Uint8Array,
  {
    sprites,
    backdrops,
    bitmapResolution,
  }: {
    sprites: readonly {name: string; images: readonly Dsl4ImageFile[]; location: string}[];
    backdrops: readonly Dsl4ImageFile[];
    bitmapResolution: 1 | 2;
  },
): {bytes: Uint8Array; report: Dsl4ImageTargetReport} {
  const {archive, project} = readSb3(baseSb3Bytes);
  const targets = project.targets as Target[];
  const stage = targets.find((target) => target.isStage === true);
  if (!stage || !Array.isArray(stage.costumes)) {
    fail('Base SB3 has no Stage target', 'K4-IMAGE-TARGET-001');
  }
  const report: Dsl4ImageTargetReport['sprites'][number][] = [];
  for (const {name, images, location} of sprites) {
    if (images.length === 0) fail(`Sprite folder ${location} has no images`, 'K4-IMAGE-FOLDER-002');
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
    addCostumes(target, images, archive, bitmapResolution, `Sprite ${name}`);
    report.push({name, created, costumes: images.map((image) => image.name)});
  }
  addCostumes(stage, backdrops, archive, bitmapResolution, 'The Stage');
  return {
    bytes: serializeSb3(archive, project),
    report: {sprites: report, backdrops: backdrops.map((image) => image.name)},
  };
}

function entries(files: Dsl4ImageFileSet | undefined): [string, Uint8Array][] {
  if (files === undefined) return [];
  const list = files instanceof Map ? [...files.entries()] : Object.entries(files);
  for (const [filePath, bytes] of list) {
    if (typeof filePath !== 'string' || !(bytes instanceof Uint8Array)) {
      throw new TypeError('Image files must map each path to a Uint8Array');
    }
  }
  return list as [string, Uint8Array][];
}

/**
 * Add images held in memory to a base SB3 as sprite costumes and Stage backdrops.
 *
 * The files follow the image folders of `build-dsl4 --sprites --backdrops`: a sprite key is
 * `<sprite>/<file name>` and a backdrop key is a file name. As with the folders, a file that is not
 * an image, a deeper path and a sprite name starting with `.` are skipped.
 */
export function addDsl4ImageTargetFiles(
  baseSb3Bytes: Uint8Array,
  imageTargets: Dsl4ImageTargetFiles,
): {bytes: Uint8Array; report: Dsl4ImageTargetReport} {
  if (!(baseSb3Bytes instanceof Uint8Array)) {
    throw new TypeError('baseSb3Bytes must be a Uint8Array');
  }
  if (imageTargets.bitmapResolution !== 1 && imageTargets.bitmapResolution !== 2) {
    throw new TypeError('bitmapResolution must be 1 or 2');
  }
  const spriteFiles = new Map<string, [string, Uint8Array][]>();
  for (const [filePath, bytes] of entries(imageTargets.sprites)) {
    const segments = filePath.split('/');
    const [spriteName, fileName] = segments;
    if (segments.length !== 2 || !spriteName || !fileName || spriteName.startsWith('.')) continue;
    const files = spriteFiles.get(spriteName) ?? [];
    files.push([fileName, bytes]);
    spriteFiles.set(spriteName, files);
  }
  const backdropFiles = entries(imageTargets.backdrops).filter(
    ([filePath]) => filePath.length > 0 && !filePath.includes('/'),
  );
  return addDsl4DecodedImageTargets(baseSb3Bytes, {
    sprites: sortDsl4ImageNames([...spriteFiles.keys()]).map((name) => ({
      name,
      images: decodeDsl4ImageFiles(spriteFiles.get(name)!, `sprites/${name}`),
      location: `sprites/${name}`,
    })),
    backdrops: decodeDsl4ImageFiles(backdropFiles, 'backdrops'),
    bitmapResolution: imageTargets.bitmapResolution,
  });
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
