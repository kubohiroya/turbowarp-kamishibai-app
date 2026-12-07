import assert from 'node:assert/strict';
import {beforeEach, test, vi} from 'vitest';

const calls = vi.hoisted(() => ({
  built: [] as {runtimeExtensionSource: string | undefined}[],
  saved: 0,
  fetchFailure: null as Error | null,
}));

vi.mock('../dist/dsl4/platform/browser-distribution-build.js', () => ({
  createDsl4BrowserDistributionFilename: () => 'story.sb3',
  requestDsl4BrowserDistributionSaveTarget: async () => ({method: 'download'}),
  createDsl4BrowserDistributionSb3: async (options: {runtimeExtensionSource?: string}) => {
    calls.built.push({runtimeExtensionSource: options.runtimeExtensionSource});
    return {bytes: new Uint8Array([1]), filename: 'story.sb3', delivery: {networkRequired: false}};
  },
  saveDsl4BrowserDistributionSb3: async () => {
    calls.saved += 1;
    return {method: 'download'};
  },
}));
vi.mock('../dist/dsl4/platform/browser-preview-runtime-component.js', () => ({
  createDsl4BrowserPreviewRuntimeComponent: async () => ({
    assetBundle: {integrity: 'assets'},
    storyDocument: {},
  }),
}));
vi.mock('../dist/dsl4/platform/playback-runtime-remote.js', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../dist/dsl4/platform/playback-runtime-remote.js')>();
  return {
    ...original,
    fetchDsl4PlaybackRuntime: async () => {
      if (calls.fetchFailure) throw calls.fetchFailure;
      return '// playback runtime';
    },
  };
});

const {installDsl4RuntimeAuthoringProfile} =
  await import('../scripts/sb3/dsl4-runtime-authoring-profile.ts');
const {Dsl4PlaybackRuntimeError} = await import('../dist/dsl4/platform/playback-runtime-remote.js');

class FakeRuntime {}
const warnings: unknown[][] = [];
installDsl4RuntimeAuthoringProfile(FakeRuntime as never, {
  runtimeVersion: '4.0.83',
  playbackRuntime: {
    version: '4.0.83',
    url: 'https://cdn.example/runtime.js',
    sha256: '0'.repeat(64),
    size: 1,
  },
  limits: {
    maxSourceBytes: 1,
    maxAssetFiles: 1,
    maxTotalAssetBytes: 1,
    maxSelectedEntries: 1,
    maxSelectedDirectoryDepth: 1,
  },
  resolveRuntimeMount: () => null,
  resolveBundledTMRuntime: () => null,
  loggedError: (failure) => failure as Error,
  log: {
    warn: (...args: unknown[]) => {
      warnings.push(args);
      return true;
    },
    error: () => true,
  },
  createRemoteAssetLoader: () => null,
  createProjectTMRuntime: () => null,
  createTransitionPort: async () => null,
});

function runtime() {
  const events: string[] = [];
  const failures: {failure: unknown; phase: string | undefined}[] = [];
  const prepared = {integrity: 'files', projectRoot: '/', sourceResult: {storyDocument: {}}};
  const instance = Object.assign(Object.create(FakeRuntime.prototype), {
    status: 'menu',
    titleLocale: 'ja',
    frontend: {},
    previewGenerationComponents: new Map(),
    previewShell: {
      getSnapshot: () => ({sourceDisplayName: 'story'}),
      prepareDistributionBuild: async () => prepared,
    },
    Scratch: {vm: {saveProjectSb3DontZip: async () => ({})}},
    ensureApplicationMenu: () => ({setBuildState: () => undefined}),
    setStageCursor: (cursor: string) => events.push(`cursor:${cursor}`),
    showScratchMenu: () => events.push('menu'),
    showFailure(failure: unknown, options: {phase?: string} = {}) {
      events.push('dialog');
      failures.push({failure, phase: options.phase});
      this.status = 'error';
    },
  }) as {
    status: string;
    buildDistributionSb3(): Promise<unknown>;
  };
  return {instance, events, failures};
}

beforeEach(() => {
  calls.built.length = 0;
  calls.saved = 0;
  calls.fetchFailure = null;
  warnings.length = 0;
});

test('a distribution build without the playback runtime is saved, then shown in the error dialog', async () => {
  calls.fetchFailure = new Dsl4PlaybackRuntimeError(
    'The playback runtime 4.0.83 could not be loaded',
  );
  const {instance, events, failures} = runtime();

  await instance.buildDistributionSb3();

  assert.deepEqual(calls.built, [{runtimeExtensionSource: undefined}]);
  assert.equal(calls.saved, 1);
  assert.deepEqual(events, ['cursor:wait', 'menu', 'cursor:pointer', 'dialog']);
  assert.equal(failures.length, 1);
  assert.equal(failures[0]!.failure, calls.fetchFailure);
  assert.equal((failures[0]!.failure as unknown as {code: string}).code, 'K4-PLAYBACK-RUNTIME-001');
  assert.equal(failures[0]!.phase, 'distribution-build');
  assert.equal(instance.status, 'error');
  assert.equal(warnings.length, 1);
});

test('a distribution build with the playback runtime shows no dialog', async () => {
  const {instance, events, failures} = runtime();

  await instance.buildDistributionSb3();

  assert.deepEqual(calls.built, [{runtimeExtensionSource: '// playback runtime'}]);
  assert.deepEqual(failures, []);
  assert.deepEqual(events, ['cursor:wait', 'menu', 'cursor:pointer']);
  assert.equal(instance.status, 'menu');
});
