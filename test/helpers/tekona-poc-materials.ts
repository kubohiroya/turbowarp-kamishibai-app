import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateSync} from 'node:zlib';

import {strToU8, zipSync} from 'fflate';

import {addDsl4ImageTargetFiles} from '@kubohiroya/turbowarp-kamishibai-app/browser';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
export const tekonaPocRoot = path.join(repositoryRoot, 'examples', 'browser-tekona-poc');
const storyRoot = path.join(tekonaPocRoot, 'story');
export const tekonaPocStoryPath = 'tekona-poc.k4.yml';
export const narrativePlaybackRuntimePath = path.join(
  repositoryRoot,
  'src',
  'builder',
  'generated',
  'dsl4-narrative-playback-runtime-extension.js',
);

/** A base with only the Stage and a stand-in runtime, which every build replaces. */
function emptyBaseSb3() {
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

async function filesBelow(folder: string): Promise<Record<string, Uint8Array>> {
  const entries = await readdir(folder, {recursive: true, withFileTypes: true});
  const files: Record<string, Uint8Array> = {};
  for (const entry of entries.filter((item) => item.isFile())) {
    const absolute = path.join(entry.parentPath, entry.name);
    files[path.relative(folder, absolute).split(path.sep).join('/')] = new Uint8Array(
      await readFile(absolute),
    );
  }
  return files;
}

/**
 * The materials of the PoC: a base SB3 that already holds Tekona and the two suitors with their
 * stand, kime and rejected costumes (as `tekona-workshop-4.0.sb3` does for the real story), the
 * script, the selectable suitors and the playback runtime.
 */
export async function loadTekonaPocMaterials(options: {baseSb3Bytes?: Uint8Array} = {}) {
  const composed = addDsl4ImageTargetFiles(options.baseSb3Bytes ?? emptyBaseSb3(), {
    sprites: await filesBelow(path.join(storyRoot, 'sprites')),
    backdrops: await filesBelow(path.join(storyRoot, 'backdrops')),
    bitmapResolution: 1,
  });
  const suitors = JSON.parse(await readFile(path.join(storyRoot, 'suitors.json'), 'utf8')) as {
    suitors: {id: string; sprite: string; kimeAsset: string; sceneIds: string[]}[];
  };
  return {
    baseSb3Bytes: composed.bytes,
    storyText: await readFile(path.join(storyRoot, tekonaPocStoryPath), 'utf8'),
    storyPath: tekonaPocStoryPath,
    runtimeExtensionSource: await readFile(narrativePlaybackRuntimePath, 'utf8'),
    suitors: suitors.suitors,
  };
}

function crc32(bytes: Uint8Array) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

/** A filled RGB PNG, as stick-figure-draw exports one (720×720 there). */
export function solidPng(width: number, height: number, rgb: readonly [number, number, number]) {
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
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({length: width}, () => rgb).flat()),
  ]);
  const rows = Buffer.concat(Array.from({length: height}, () => row));
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
