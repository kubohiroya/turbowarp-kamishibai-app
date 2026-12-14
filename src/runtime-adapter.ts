import {fromByteArray} from 'base64-js';
import {readSb3, serializeSb3} from './builder/sb3-core.js';
import {
  assertDsl4RuntimeCarrier,
  dsl4RuntimeContractKey,
  isDsl4StableVersion,
  parseDsl4RuntimeContract,
  type Dsl4RuntimeContract,
} from './dsl4/runtime-contract.js';
import {
  Dsl4PlaybackRuntimeError,
  fetchDsl4PlaybackRuntime,
  type Dsl4PlaybackRuntimeSite,
} from './dsl4/platform/playback-runtime-remote.js';
import {
  publishedDsl4RuntimeSites,
  publishedRuntimeUrl,
} from './dsl4/platform/published-runtime-selection.js';

export type Dsl4RuntimeAdapterOptions = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** A private, host-controlled cache. Pass null to turn off persistence. */
  cache?: Pick<Cache, 'match' | 'put' | 'keys'> | null;
  offline?: boolean;
};

const cacheName = 'kamishibai-dsl4-verified-playback-v1';

async function openCache() {
  try {
    return await globalThis.caches?.open(cacheName);
  } catch {
    return undefined;
  }
}

function supports(source: string, contract: Dsl4RuntimeContract, version: string) {
  const header = source.slice(0, 4096).split('\n// Bundled extensions:')[0]!.split(/\r?\n/u);
  const field = (key: string, expected: string) => {
    const matches = header.filter((line) => line.startsWith('// ' + key + ':'));
    return matches.length === 1 && matches[0] === '// ' + key + ': ' + expected;
  };
  if (
    header[0] !== '// Name: Kamishibai DSL 4.0 Runtime' ||
    !field('ID', contract.extensionId) ||
    !field('Version', version) ||
    !field('Package', '@kubohiroya/turbowarp-kamishibai-app')
  )
    return false;
  // Older 4.0 runtimes also expose markers inside the bundle, as checked by the builder.
  const capabilities = new Set(
    Array.from(
      source.matchAll(/\/\/ Kamishibai capabilities: ([a-z0-9-]+)/gu),
      (match) => match[1],
    ),
  );
  return contract.requiredCapabilities.every((name) => capabilities.has(name));
}

type Runtime = {site: Dsl4PlaybackRuntimeSite; bytes: Uint8Array};

async function verify(
  site: Dsl4PlaybackRuntimeSite,
  response: Response,
  contract: Dsl4RuntimeContract,
) {
  if (site.size > 16 * 1024 * 1024)
    throw new Dsl4PlaybackRuntimeError('Playback runtime is too large');
  const source = await fetchDsl4PlaybackRuntime(site, {
    fetch: async () => response.clone(),
    subtleCrypto: globalThis.crypto?.subtle,
  });
  if (!supports(source, contract, site.version)) return null;
  return {site, bytes: new Uint8Array(await response.arrayBuffer())};
}

/** Offline discovery never takes a URL, digest or cache key from the work. */
async function offlineRuntime(
  contract: Dsl4RuntimeContract,
  cache: Dsl4RuntimeAdapterOptions['cache'],
  signal?: AbortSignal,
): Promise<Runtime> {
  const candidates = [];
  for (const request of (await cache?.keys()) ?? []) {
    const version = request.url.split('@').at(-1)?.split('/')[0];
    if (
      !isDsl4StableVersion(version) ||
      request.url !== publishedRuntimeUrl(version) ||
      (contract.version !== 'latest-compatible' && contract.version !== version)
    )
      continue;
    candidates.push({url: request.url, version});
  }
  candidates.sort((a, b) => Number(b.version.slice(4)) - Number(a.version.slice(4)));
  for (const candidate of candidates) {
    signal?.throwIfAborted();
    const response = await cache?.match(candidate.url);
    if (!response) continue;
    const sha256 = response.headers.get('x-runtime-sha256') ?? '';
    const size = Number(response.headers.get('x-runtime-size'));
    const runtime = await verify({...candidate, sha256, size}, response, contract);
    if (runtime) return runtime;
  }
  throw new Dsl4PlaybackRuntimeError(
    'Offline: no verified compatible DSL 4.0 runtime is cached. Connect once before playback.',
  );
}

async function resolve(
  contract: Dsl4RuntimeContract,
  options: Dsl4RuntimeAdapterOptions,
): Promise<Runtime> {
  const {signal} = options;
  const cache = options.cache === undefined ? await openCache() : options.cache;
  const request = options.fetch ?? globalThis.fetch;
  if (options.offline || typeof request !== 'function')
    return offlineRuntime(contract, cache, signal);
  // Only network failures may use offline discovery. A bad listing or digest is fatal.
  let unavailable = false;
  const fetchImpl: typeof fetch = async (input, init) => {
    try {
      return await request(input, init);
    } catch (error) {
      unavailable = true;
      throw error;
    }
  };
  const range = contract.version === 'latest-compatible' ? '4.0.x' : contract.version;
  try {
    for await (const site of publishedDsl4RuntimeSites(range, {
      fetch: fetchImpl,
      ...(signal ? {signal} : {}),
    })) {
      signal?.throwIfAborted();
      const cached = await cache?.match(site.url).catch(() => undefined);
      const response =
        cached ??
        (await fetchImpl(site.url, {
          credentials: 'omit',
          redirect: 'error',
          signal: signal ?? null,
        }));
      const runtime = await verify(site, response, contract);
      if (!runtime) continue;
      signal?.throwIfAborted();
      if (cache && !cached) {
        const entry = new Response(runtime.bytes, {
          headers: {'x-runtime-sha256': site.sha256, 'x-runtime-size': String(site.size)},
        });
        // Quota limits must not prevent verified online playback.
        await cache.put(site.url, entry).catch(() => {});
      }
      return runtime;
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (!unavailable) throw error;
    return offlineRuntime(contract, cache, signal);
  }
  throw new Dsl4PlaybackRuntimeError(
    'No compatible published stable DSL 4.0 runtime for ' + contract.version,
  );
}

/** Resolve once per playback, retaining private bytes even when a VM mutates its input. */
export async function createDsl4PlaybackSession(
  input: Uint8Array,
  options: Dsl4RuntimeAdapterOptions = {},
) {
  options.signal?.throwIfAborted();
  const {archive, project} = readSb3(input);
  let bytes = new Uint8Array(input);
  let runtime: Dsl4PlaybackRuntimeSite | null = null;
  if (Object.hasOwn(project, dsl4RuntimeContractKey)) {
    const contract = parseDsl4RuntimeContract(project[dsl4RuntimeContractKey]);
    assertDsl4RuntimeCarrier(project, Object.keys(archive));
    const resolved = await resolve(contract, options);
    options.signal?.throwIfAborted();
    runtime = Object.freeze(resolved.site);
    delete project[dsl4RuntimeContractKey];
    project.extensionURLs ??= {};
    project.extensionURLs[contract.extensionId] =
      'data:text/javascript;base64,' + fromByteArray(resolved.bytes);
    bytes = serializeSb3(archive, project);
  }
  return Object.freeze({
    runtime,
    projectBytes: () => bytes.slice(),
    loadProject: <T>(host: {loadProject(project: Uint8Array): T}) =>
      host.loadProject(bytes.slice()),
  });
}
