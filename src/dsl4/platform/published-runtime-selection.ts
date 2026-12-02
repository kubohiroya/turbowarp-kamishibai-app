import {rcompare, satisfies, valid, validRange} from 'semver';

import {fetchDsl4PlaybackRuntime, type Dsl4PlaybackRuntimeSite} from './playback-runtime-remote.js';

const releasesApi = 'https://api.github.com/repos/kubohiroya/turbowarp-kamishibai-app/releases';
const runtimeSite = 'https://kubohiroya.github.io/turbowarp-kamishibai-app/runtime/';
const extensionId = 'kubohiroyakamishibai4';
const filenames = {
  playback: 'kamishibai-playback.js',
  authoring: 'kamishibai-authoring.js',
} as const;
type RuntimeProfile = keyof typeof filenames;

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

/** Resolve a development range to the newest available, stable, exact runtime. */
export async function resolvePublishedDsl4Runtime(
  range: string,
  {
    profile = 'playback',
    fetch: fetchImpl = globalThis.fetch,
    signal,
  }: {profile?: RuntimeProfile; fetch?: typeof fetch; signal?: AbortSignal} = {},
): Promise<Dsl4PlaybackRuntimeSite> {
  if (!range.trim() || validRange(range) === null) {
    throw new Error(`Invalid paper theater App version range: ${range}`);
  }
  const filename = filenames[profile];
  if (!filename) throw new Error(`Unknown paper theater runtime profile: ${profile}`);
  const versions = await publishedVersions(range, fetchImpl, signal);
  for (const version of versions) {
    const base = new URL(`${version}/`, runtimeSite);
    const response = await fetchImpl(new URL('manifest.json', base), {
      credentials: 'omit',
      redirect: 'error',
      signal: signal ?? null,
    });
    // Release metadata can become public before its Pages deployment.
    if (response.status === 404) continue;
    if (!response.ok) {
      throw new Error(`App ${version} runtime manifest returned HTTP ${response.status}`);
    }
    const manifest = asRecord(await response.json());
    if (
      manifest?.version !== version ||
      manifest.extension !== extensionId ||
      !Array.isArray(manifest.runtimes)
    ) {
      throw new Error(`Invalid runtime manifest for App ${version}`);
    }
    const entries = manifest.runtimes.map(asRecord).filter((entry) => entry?.profile === profile);
    if (entries.length === 0) continue;
    const [entry] = entries;
    const url = new URL(filename, base).href;
    if (
      entries.length !== 1 ||
      entry?.file !== filename ||
      entry.url !== url ||
      typeof entry.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(entry.sha256) ||
      typeof entry.size !== 'number' ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 1
    ) {
      throw new Error(`Invalid ${profile} runtime entry for App ${version}`);
    }
    return {version, url, sha256: entry.sha256, size: entry.size};
  }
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
