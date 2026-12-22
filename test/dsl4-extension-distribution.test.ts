import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'vitest';
import {strToU8, zipSync} from 'fflate';

import {parseExtensionManifest} from '@kubohiroya/turbowarp-extension-manifest';
import {
  API_MANIFEST,
  DISTRIBUTION_DESCRIPTOR,
  assertDistributionPackage,
  verifyExtensionDistribution,
} from '@kubohiroya/turbowarp-extension-manifest/distribution';

import {loadDsl4BrowserRuntimeComponent} from '../src/builder/index.js';
import {dsl4DistributionBundleFile} from '../scripts/extension-distribution.ts';
import {dsl4TestSubtleCrypto} from './helpers/dsl4-runtime-fixtures.ts';
import {dsl4TestProductionSourceFrontend} from './helpers/dsl4-test-frontend.ts';
import {okResult} from './helpers/result-outcome.ts';

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url));
const json = async (path: string) => JSON.parse((await read(path)).toString('utf8'));

/** A 4.0.35 release project, with the embedded runtime cut down to its header. */
const legacyProject = () => json('test/fixtures/dsl4/legacy-releases/4.0.35.project.json');

test('dist publishes the authored runtime as a verifiable extension package', async () => {
  const descriptor = await json(`dist/${DISTRIBUTION_DESCRIPTOR}`);
  const verified = await verifyExtensionDistribution(descriptor, {
    bundle: await read(`dist/${dsl4DistributionBundleFile}`),
    api: await read(`dist/${API_MANIFEST}`),
  });
  assert.equal(verified.distribution.id, 'kubohiroyakamishibai4');
  assert.equal(verified.distribution.bundle.file, dsl4DistributionBundleFile);
  assert.equal(verified.distribution.execution, 'unsandboxed');
  // The version is the package's own, so compatibility follows semver.
  const packageMetadata = await json('package.json');
  assert.equal(verified.distribution.version, packageMetadata.version);
  assertDistributionPackage(verified.distribution, packageMetadata);
  // The bundle is the runtime an authored SB3 carries.
  assert.deepEqual(
    await read(`dist/${dsl4DistributionBundleFile}`),
    await read('dist/extensions/kubohiroyakamishibai4/authored.js'),
  );
});

test('the API manifest keeps every block a 4.0.35 project uses', async () => {
  const manifest = parseExtensionManifest(await json(`dist/${API_MANIFEST}`));
  const published = new Set(manifest.blocks.map(({opcode}) => opcode));
  const prefix = 'kubohiroyakamishibai4_';
  const used = new Set<string>();
  for (const target of (await legacyProject()).targets)
    for (const block of Object.values(target.blocks as Record<string, {opcode?: string}>))
      if (block.opcode?.startsWith(prefix)) used.add(block.opcode.slice(prefix.length));
  assert.ok(used.size > 0);
  for (const opcode of used) assert.ok(published.has(opcode), `${opcode} is missing`);
});

test('the current runtime reads the component a 4.0.35 release saved', async () => {
  const projectBytes = new Uint8Array(
    zipSync({'project.json': strToU8(JSON.stringify(await legacyProject()))}),
  );
  const result = await loadDsl4BrowserRuntimeComponent({
    projectBytes,
    sourceFrontend: dsl4TestProductionSourceFrontend,
    maxSourceBytes: 16_384,
    maxAssetFiles: 16,
    maxTotalAssetBytes: 65_536,
    subtleCrypto: dsl4TestSubtleCrypto,
  });
  const loaded = okResult(result, 'the 4.0.35 component');
  assert.equal(loaded.channel, 'bundled');
  assert.equal((loaded.runtimeArtifact as {controlProfile: string}).controlProfile, 'production');
  assert.deepEqual(
    (loaded.storyDocument as {scenes: {id: string}[]}).scenes.map(({id}) => id),
    ['opening'],
  );
});

test('a 4.0.35 runtime names its package and version in its header', async () => {
  const url: string = (await legacyProject()).extensionURLs.kubohiroyakamishibai4;
  const header = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64').toString('utf8');
  // What an Editor reads, as text, to suggest where the latest compatible release comes from.
  assert.match(header, /^\/\/ ID: kubohiroyakamishibai4$/mu);
  assert.match(header, /^\/\/ Version: 4\.0\.35$/mu);
  assert.match(header, /^\/\/ Package: @kubohiroya\/turbowarp-kamishibai-app$/mu);
});
