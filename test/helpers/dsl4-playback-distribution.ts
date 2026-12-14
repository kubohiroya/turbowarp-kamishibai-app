import {createHash} from 'node:crypto';

const name = '@kubohiroya/turbowarp-kamishibai-app';
const file = '/dist/builder/generated/dsl4-narrative-playback-runtime-extension.js';

/** Simulate the two trusted services without resolving real releases in CI. */
export function playbackDistribution(files: Map<string, string>) {
  const downloads: string[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (init?.redirect !== 'error' || init.credentials !== 'omit')
      throw new Error('Unexpected request policy');
    if (url.hostname === 'api.github.com') {
      return Response.json([
        ...Array.from(files.keys(), (version) => ({
          tag_name: 'v' + version,
          draft: false,
          prerelease: false,
        })),
        {tag_name: 'v4.0.9998', draft: true, prerelease: false},
        {tag_name: 'v4.0.9999', draft: false, prerelease: true},
      ]);
    }
    const version = url.pathname.split('@').at(-1)?.split('/')[0] ?? '';
    const source = files.get(version);
    if (!source) throw new Error('Unexpected release ' + version);
    if (
      url.href ===
      'https://data.jsdelivr.com/v1/packages/npm/' + name + '@' + version + '?structure=flat'
    ) {
      return Response.json({
        name,
        version,
        files: [
          {
            name: file,
            size: Buffer.byteLength(source),
            hash: createHash('sha256').update(source).digest('base64'),
          },
        ],
      });
    }
    if (url.href !== 'https://cdn.jsdelivr.net/npm/' + name + '@' + version + file)
      throw new Error('Unexpected URL ' + url.href);
    downloads.push(version);
    return new Response(source);
  };
  return {fetch, downloads};
}
