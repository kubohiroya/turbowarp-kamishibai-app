import {createHash} from 'node:crypto';
import {strToU8, zipSync} from 'fflate';
import {describe, expect, it} from 'vitest';

import {preparePublishedDsl4PreviewProject} from '../src/builder/dsl4-published-preview.js';
import {readSb3} from '../src/builder/sb3.js';
import {
  loadPublishedDsl4Runtime,
  resolvePublishedDsl4Runtime,
} from '../src/dsl4/platform/published-runtime-selection.js';

const extension = 'kubohiroyakamishibai4';
const pages = 'https://kubohiroya.github.io/turbowarp-kamishibai-app/runtime/';
const api = 'https://api.github.com/repos/kubohiroya/turbowarp-kamishibai-app/releases';
const source = '// verified app\n';
const version = '4.0.71';
const file = 'kamishibai-playback.js';
const url = `${pages}${version}/${file}`;
const site = {
  version,
  url,
  sha256: createHash('sha256').update(source).digest('hex'),
  size: source.length,
};
const manifest = {version, extension, runtimes: [{...site, profile: 'playback', file}]};
const release = (tag_name: string, prerelease = false, draft = false) => ({
  tag_name,
  prerelease,
  draft,
});
const range = '>=4.0.71 <4.1.0';

function replies(runtime = source) {
  const requests: string[] = [];
  const fetch = async (input: Parameters<typeof globalThis.fetch>[0]) => {
    const uri = String(input);
    requests.push(uri);
    if (uri === `${api}?per_page=100`) {
      return Response.json(
        [release('v4.0.71'), release('v4.0.74', true), release('v4.0.75', false, true)],
        {
          headers: {
            Link: `<https://api.github.com/repositories/1234/releases?per_page=100&page=2>; rel="next"`,
          },
        },
      );
    }
    if (uri === `${api}?per_page=100&page=2`)
      return Response.json([release('v4.0.72'), release('v4.1.0'), release('v4.0.70')]);
    if (uri === `${pages}4.0.72/manifest.json`) return new Response(null, {status: 404});
    if (uri === `${pages}4.0.71/manifest.json`) return Response.json(manifest);
    if (uri === url) return new Response(runtime);
    throw new Error(`Unexpected URL: ${uri}`);
  };
  return {requests, fetch};
}

describe('published development runtime', () => {
  it('uses ordered stable releases and skips a Release that has no Pages manifest yet', async () => {
    const {fetch, requests} = replies();
    expect(await resolvePublishedDsl4Runtime(range, {fetch})).toEqual(site);
    expect(requests.slice(2)).toEqual([
      `${pages}4.0.72/manifest.json`,
      `${pages}4.0.71/manifest.json`,
    ]);
    await expect(resolvePublishedDsl4Runtime('4.0.72', {fetch})).rejects.toThrow(
      /No published stable App version/u,
    );
  });

  it('rejects runtime bytes whose SHA-256 differs', async () => {
    await expect(
      loadPublishedDsl4Runtime(range, replies(source.replace('verified', 'modified'))),
    ).rejects.toThrow(/digest/u);
  });

  it('replaces only the playback extension in the in-memory preview project', async () => {
    const project = {
      targets: [{isStage: true}],
      extensions: [extension, 'other'],
      extensionURLs: {[extension]: 'data:text/javascript;base64,ZXhpc3Rpbmc=', other: 'data:other'},
    };
    const input = zipSync({
      'project.json': strToU8(JSON.stringify(project)),
      'asset.svg': strToU8('asset'),
    });
    const next = await preparePublishedDsl4PreviewProject(input, range, replies());
    const result = readSb3(next.bytes);
    expect(next.site).toEqual(site);
    expect(result.project).toEqual({
      ...project,
      extensionURLs: {
        ...project.extensionURLs,
        [extension]: `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`,
      },
    });
    expect(result.archive['asset.svg']).toEqual(strToU8('asset'));
    expect(readSb3(input).project).toEqual(project);
  });
});
