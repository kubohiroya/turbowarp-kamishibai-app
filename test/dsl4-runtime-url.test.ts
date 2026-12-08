import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'vitest';

import {
  dsl4PlaybackRuntimeSite,
  dsl4RuntimePackagePaths,
  dsl4RuntimeSiteEntry,
  dsl4RuntimeUrl,
} from '../scripts/sb3/playback-runtime-site.ts';

const cdn = 'https://cdn.jsdelivr.net/npm/';
const at = (version: string) => ['@kubohiroya/turbowarp-kamishibai-app', version].join('@');
const playback = 'dist/builder/generated/dsl4-narrative-playback-runtime-extension.js';
const authoring = 'dist/builder/generated/dsl4-narrative-authoring-runtime-extension.js';

test('names the npm CDN URL of each published runtime profile', () => {
  assert.equal(dsl4RuntimeUrl('4.0.12'), `${cdn}${at('4.0.12')}/${playback}`);
  assert.equal(dsl4RuntimeUrl('4.0.12', 'authoring'), `${cdn}${at('4.0.12')}/${authoring}`);
  assert.throws(() => dsl4RuntimeUrl('4.0'), /Invalid release version/u);
  assert.throws(
    () => dsl4RuntimeUrl('4.0.12', 'editor' as 'playback'),
    /Unknown DSL 4\.0 runtime profile/u,
  );
});

test('points at files the npm package carries', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  ) as {files: string[]};
  for (const file of Object.values(dsl4RuntimePackagePaths)) {
    assert(
      manifest.files.some(
        (entry) => file === entry || file.startsWith(`${entry.replace(/\/$/u, '')}/`),
      ),
      `${file} is not in the npm package`,
    );
  }
});

test('records the playback runtime the CDN serves for a release', () => {
  const bytes = Buffer.from('再生');
  assert.deepEqual(dsl4PlaybackRuntimeSite('4.0.10', bytes), {
    version: '4.0.10',
    url: `${cdn}${at('4.0.10')}/${playback}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.byteLength,
  });
  assert.deepEqual(dsl4RuntimeSiteEntry('4.0.10', 'authoring', bytes), {
    profile: 'authoring',
    url: `${cdn}${at('4.0.10')}/${authoring}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.byteLength,
  });
});
