import {rcompare, satisfies, valid, validRange} from 'semver';

import {fetchDsl4PlaybackRuntime, type Dsl4PlaybackRuntimeSite} from './playback-runtime-remote.js';

const releasesApi = 'https://api.github.com/repos/kubohiroya/turbowarp-kamishibai-app/releases';
const packageName = '@kubohiroya/turbowarp-kamishibai-app';
// npm keeps every release's package unchanged, and this CDN serves its files to browsers. Its data
// API lists each file's SHA-256 and size, which the fetched bytes are then checked against.
const packageCdn = 'https://cdn.jsdelivr.net/npm/';
const packageFiles = 'https://data.jsdelivr.com/v1/packages/npm/';
const filenames = {
  playback: 'dist/builder/generated/dsl4-narrative-playback-runtime-extension.js',
  authoring: 'dist/builder/generated/dsl4-narrative-authoring-runtime-extension.js',
} as const;
type RuntimeProfile = keyof typeof filenames;

function base64ToHex(value: string) {
  if (!/^[A-Za-z0-9+/]{43}=$/u.test(value)) return null;
  return Array.from(atob(value), (character) =>
    character.charCodeAt(0).toString(16).padStart(2, '0'),
  ).join('');
}

/** The package at one exact version, as the CDN and its data API name it. */
function packageAt(version: string) {
  return [packageName, version].join('@');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function publishedVersions(range: string, fetchImpl: typeof fetch, signal?: AbortSignal) {
  const versions = new Set<string>();
  const endpoint = new URL(releasesApi);
  endpoint.searchParams.set('per_page', '100');
  let url = endpoint;
  const visited = new Set<string>();
  for (;;) {
    if (visited.has(url.href)) throw new Error('GitHub Releases pagination repeated a page');
    visited.add(url.href);
    const response: Response = await fetchImpl(url, {
      headers: {Accept: 'application/vnd.github+json'},
      credentials: 'omit',
      redirect: 'error',
      signal: signal ?? null,
    });
    if (!response.ok) throw new Error(`GitHub Releases returned HTTP ${response.status}`);
    const releases: unknown = await response.json();
    if (!Array.isArray(releases)) throw new Error('Invalid GitHub Releases response');
    for (const item of releases) {
      const release = asRecord(item);
      if (release?.draft !== false || release.prerelease !== false) continue;
      const tag = release.tag_name;
      if (typeof tag !== 'string' || !tag.startsWith('v')) continue;
      const version = tag.slice(1);
      if (version === valid(version) && satisfies(version, range)) versions.add(version);
    }
    const next: string | undefined = response.headers
      .get('link')
      ?.match(/<([^>]+)>\s*;\s*rel="next"/u)?.[1];
    if (!next) break;
    const link = new URL(next);
    const page = link.searchParams.get('page');
    if (
      link.origin !== endpoint.origin ||
      link.username ||
      link.password ||
      (link.pathname !== endpoint.pathname &&
        !/^\/repositories\/\d+\/releases$/u.test(link.pathname)) ||
      page === null ||
      !/^[1-9]\d*$/u.test(page)
    ) {
      throw new Error('Invalid GitHub Releases pagination URL');
    }
    url = new URL(endpoint);
    url.searchParams.set('page', page);
  }
  return [...versions].sort(rcompare);
}

/** Visit trusted stable releases in descending order, fetching listings only as needed. */
export async function* publishedDsl4RuntimeSites(
  range: string,
  {
    profile = 'playback',
    fetch: fetchImpl = globalThis.fetch,
    signal,
  }: {profile?: RuntimeProfile; fetch?: typeof fetch; signal?: AbortSignal} = {},
): AsyncGenerator<Dsl4PlaybackRuntimeSite> {
  if (!range.trim() || validRange(range) === null) {
    throw new Error(`Invalid paper theater App version range: ${range}`);
  }
  const filename = filenames[profile];
  if (!filename) throw new Error(`Unknown paper theater runtime profile: ${profile}`);
  const versions = await publishedVersions(range, fetchImpl, signal);
  for (const version of versions) {
    const listing = new URL(packageAt(version), packageFiles);
    listing.searchParams.set('structure', 'flat');
    const response = await fetchImpl(listing, {
      credentials: 'omit',
      redirect: 'error',
      signal: signal ?? null,
    });
    // A GitHub Release becomes public before its npm package.
    if (response.status === 404) continue;
    if (!response.ok) {
      throw new Error(`App ${version} package listing returned HTTP ${response.status}`);
    }
    const listed = asRecord(await response.json());
    if (
      listed?.name !== packageName ||
      listed.version !== version ||
      !Array.isArray(listed.files)
    ) {
      throw new Error(`Invalid package listing for App ${version}`);
    }
    const entries = listed.files.map(asRecord).filter((entry) => entry?.name === `/${filename}`);
    if (entries.length === 0) continue;
    const [entry] = entries;
    const sha256 = typeof entry?.hash === 'string' ? base64ToHex(entry.hash) : null;
    if (
      entries.length !== 1 ||
      sha256 === null ||
      typeof entry?.size !== 'number' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 1
    ) {
      throw new Error(`Invalid ${profile} runtime entry for App ${version}`);
    }
    const url = publishedRuntimeUrl(version, profile);
    yield {version, url, sha256, size: entry.size};
  }
}

export function publishedRuntimeUrl(version: string, profile: RuntimeProfile = 'playback') {
  return new URL(`${packageAt(version)}/${filenames[profile]}`, packageCdn).href;
}

export async function resolvePublishedDsl4Runtime(
  range: string,
  options: {profile?: RuntimeProfile; fetch?: typeof fetch; signal?: AbortSignal} = {},
): Promise<Dsl4PlaybackRuntimeSite> {
  const profile = options.profile ?? 'playback';
  for await (const site of publishedDsl4RuntimeSites(range, options)) return site;
  throw new Error(`No published stable App version has a ${profile} runtime matching ${range}`);
}

/** Keep the resolved exact identity alongside the existing byte verification. */
export async function loadPublishedDsl4Runtime(
  range: string,
  options: {fetch?: typeof fetch; signal?: AbortSignal} = {},
) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const site = await resolvePublishedDsl4Runtime(range, options);
  const response = await fetchImpl(site.url, {
    credentials: 'omit',
    redirect: 'error',
    signal: options.signal ?? null,
  });
  // The existing verifier checks the same response while the preview retains its exact bytes.
  await fetchDsl4PlaybackRuntime(site, {
    fetch: async () => (response.ok ? response.clone() : response),
    subtleCrypto: globalThis.crypto.subtle,
  });
  return {site, bytes: new Uint8Array(await response.arrayBuffer())};
}
