import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'vitest';
import {parseCliArguments, runCli} from '../src/builder/cli.js';
import {readSb3, serializeSb3} from '../src/builder/sb3-core.js';
import {createDsl4PlaybackSession, type Dsl4RuntimeAdapterOptions} from '../src/runtime-adapter.js';
import {
  dsl4PlaybackExtensionId as id,
  parseDsl4RuntimeContract,
} from '../src/dsl4/runtime-contract.js';
import {captureWrites} from './helpers/cli-command.ts';
import {playbackDistribution} from './helpers/dsl4-playback-distribution.ts';

const requiredCapabilities = ['direct-story-start-v1', 'simple-speech-v1', 'narration-v1'];
const contract = {
  schemaVersion: 1,
  dsl: '4.0',
  extensionId: id,
  binding: 'remote-cacheable',
  version: 'latest-compatible',
  requiredCapabilities,
};
function work(overrides: Record<string, unknown> = {}, fields: Record<string, unknown> = {}) {
  return serializeSb3(
    {},
    {targets: [], extensions: [id], kamishibaiRuntime: {...contract, ...overrides}, ...fields},
  );
}

function implementation(version: string, capabilities = requiredCapabilities) {
  return [
    '// Name: Kamishibai DSL 4.0 Runtime',
    '// ID: ' + id,
    '// Version: ' + version,
    '// Package: @kubohiroya/turbowarp-kamishibai-app',
    ...capabilities.map((name) => '// Kamishibai capabilities: ' + name),
    'throw new Error("the adapter must never execute this code");',
  ].join('\n');
}
function memoryCache() {
  const entries = new Map<string, Response>();
  const cache: NonNullable<Dsl4RuntimeAdapterOptions['cache']> = {
    keys: async () => Array.from(entries.keys(), (url) => new Request(url)),
    match: async (url) => entries.get(String(url))?.clone(),
    put: async (url, response) => {
      entries.set(String(url), response.clone());
    },
  };
  return {cache, entries};
}

test('the same work updates between sessions only, skips incompatible versions and honors exact pins', async () => {
  const input = work();
  const files = new Map(['4.0.9', '4.0.10-rc.1', '4.1.0'].map((v) => [v, implementation(v)]));
  const {fetch, downloads} = playbackDistribution(files);
  const {cache, entries} = memoryCache();
  const first = await createDsl4PlaybackSession(input, {fetch, cache});
  assert.equal(first.runtime?.version, '4.0.9');
  files.set('4.0.10', implementation('4.0.10'));
  files.set('4.0.11', implementation('4.0.11', requiredCapabilities.slice(0, 2)));
  const next = await createDsl4PlaybackSession(input, {fetch, cache});
  assert.equal(next.runtime?.version, '4.0.10');
  const pinned = work({version: '4.0.9'});
  assert.equal((await createDsl4PlaybackSession(pinned, {fetch, cache})).runtime?.version, '4.0.9');
  assert.deepEqual(downloads, ['4.0.9', '4.0.11', '4.0.10']);
  assert.equal(entries.size, 2);
  first.loadProject({
    loadProject(bytes) {
      bytes.fill(0);
    },
  });
  const bound = first.loadProject({
    loadProject(bytes) {
      return readSb3(bytes).project;
    },
  });
  assert.equal(bound.kamishibaiRuntime, undefined);
  assert.equal(
    bound.extensionURLs[id],
    'data:text/javascript;base64,' + Buffer.from(implementation('4.0.9')).toString('base64'),
  );
  assert.deepEqual(readSb3(input).project.kamishibaiRuntime, contract);
  const offline = {cache, offline: true};
  assert.equal((await createDsl4PlaybackSession(input, offline)).runtime?.version, '4.0.10');
  assert.equal((await createDsl4PlaybackSession(pinned, offline)).runtime?.version, '4.0.9');
  await assert.rejects(createDsl4PlaybackSession(work({version: '4.0.11'}), offline), /Offline/);
});

test('first offline load, transport failure, bad cache, invalid listing and cancellation', async () => {
  const {cache, entries} = memoryCache();
  const input = work();
  const disconnected = async () => {
    throw new TypeError('offline');
  };
  await assert.rejects(createDsl4PlaybackSession(input, {cache, fetch: disconnected}), /Offline/);
  const {fetch} = playbackDistribution(new Map([['4.0.8', implementation('4.0.8')]]));
  const session = await createDsl4PlaybackSession(input, {fetch, cache});
  assert.ok(session.runtime);
  assert.deepEqual(
    (await createDsl4PlaybackSession(input, {cache, fetch: disconnected})).runtime,
    session.runtime,
  );
  await assert.rejects(
    createDsl4PlaybackSession(input, {cache, fetch: async () => Response.json({})}),
    /Invalid GitHub/,
  );
  await assert.rejects(
    createDsl4PlaybackSession(input, {cache, fetch, signal: AbortSignal.abort()}),
    /abort/i,
  );
  const {url} = session.runtime;
  const original = entries.get(url);
  assert.ok(original);
  entries.set(url, new Response(implementation('4.0.7'), {headers: original.headers}));
  await assert.rejects(createDsl4PlaybackSession(input, {cache, offline: true}), /digest/);
  await assert.rejects(createDsl4PlaybackSession(input, {cache, fetch}), /digest/);
});

test('wrong identity, wrong digest, missing capabilities and wrong size cannot populate the cache', async () => {
  const {cache, entries} = memoryCache();
  const version = '4.0.5';
  const source = implementation(version);
  const files = new Map([[version, source]]);
  const {fetch} = playbackDistribution(files);
  for (const invalid of [
    source.replace(id, 'other'),
    implementation('4.0.6'),
    implementation(version, []),
  ]) {
    files.set(version, invalid);
    await assert.rejects(
      createDsl4PlaybackSession(work({version}), {cache, fetch}),
      /No compatible/,
    );
  }
  files.set(version, source);
  for (const invalid of ['short', source.replace('throw', 'THROW')]) {
    const corrupt: typeof fetch = async (input, init) =>
      String(input).startsWith('https://cdn.') ? new Response(invalid) : fetch(input, init);
    await assert.rejects(createDsl4PlaybackSession(work(), {cache, fetch: corrupt}), /size|digest/);
  }
  assert.equal(entries.size, 0);
});

test('rejects malformed contracts and competing carriers before any request, preserves legacy bytes', async () => {
  let requests = 0;
  const fetch = async () => {
    requests++;
    return new Response();
  };
  for (const invalid of [
    {url: 'https://example.org/app.js'},
    {version: '4.0.3-beta'},
    {extensionId: 'other'},
    {dsl: '4.1'},
    {requiredCapabilities: []},
  ]) {
    await assert.rejects(createDsl4PlaybackSession(work(invalid), {fetch}), /contract/);
  }
  for (const fields of [
    {extensionURLs: {[id]: 'data:application/javascript,foo'}},
    {turboWarpPlus: {}},
    {extensions: [id, id]},
  ]) {
    await assert.rejects(createDsl4PlaybackSession(work({}, fields), {fetch}), /declaration/);
  }
  const legacy = serializeSb3(
    {},
    {targets: [], extensions: [id], extensionURLs: {[id]: 'data:text/javascript,foo'}},
  );
  const session = await createDsl4PlaybackSession(legacy, {fetch});
  assert.equal(session.runtime, null);
  assert.deepEqual(session.projectBytes(), legacy);
  assert.equal(requests, 0);
});

test('build-dsl4 leaves the standard default intact and detaches source and compiled works on request', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'dsl4-binding-'));
  try {
    const base = path.join(root, 'base.sb3');
    const output = path.join(root, 'work.sb3');
    await writeFile(
      base,
      serializeSb3(
        {},
        {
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
          ],
          monitors: [],
          meta: {semver: '3.0.0'},
          extensions: [id],
          extensionURLs: {[id]: 'data:text/javascript,base'},
        },
      ),
    );
    await writeFile(
      path.join(root, 'story.k4.yml'),
      `kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: navigation.nextAction
scenes:
  intro:
    - narration: {text: 'Test', seconds: 5}
`,
    );
    const args = [
      'build-dsl4',
      '--base',
      base,
      '--project-root',
      root,
      '--source',
      'story.k4.yml',
      '--output',
      output,
      '--control-profile',
      'production',
      '--channel',
      'bundled',
    ];
    async function build(...flags: string[]) {
      await runCli([...args, ...flags], {stdout: captureWrites()});
      return readSb3(await readFile(output)).project;
    }
    const embedded = await build();
    assert.match(embedded.extensionURLs[id], /^data:/);
    assert.equal(embedded.kamishibaiRuntime, undefined);
    assert.deepEqual(await build('--runtime-binding', 'embedded'), embedded);
    const remote = ['--runtime-binding', 'remote-cacheable'];
    const source = await build(...remote);
    assert.deepEqual(parseDsl4RuntimeContract(source.kamishibaiRuntime), contract);
    assert.equal(source.extensionURLs[id], undefined);
    const compiled = await build(
      ...remote,
      '--distribution-profile',
      'compiled',
      '--runtime-version',
      '4.0.98',
    );
    assert.equal(compiled.kamishibaiRuntime.version, '4.0.98');
    assert.equal(compiled.extensionURLs[id], undefined);
    assert.throws(
      () => parseCliArguments([...args, '--runtime-version', '4.0.98']),
      /runtime-binding/,
    );
    assert.throws(
      () => parseCliArguments([...args, ...remote, '--runtime-version', '4.0.1-beta']),
      /runtime-binding/,
    );
    assert.throws(
      () => parseCliArguments([...args.slice(0, -1), 'unbundled', ...remote]),
      /runtime-binding/,
    );
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
