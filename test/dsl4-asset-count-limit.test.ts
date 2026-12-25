import assert from 'node:assert/strict';
import {test} from 'vitest';

import {
  dsl4BrowserRuntimeComponentDefaults,
  dsl4BrowserRuntimeComponentMaximums,
} from '../src/builder/dsl4-browser-runtime-component.js';
import {serializeSb3} from '../src/builder/sb3-core.js';
import {dsl4MaxZipEntries} from '../src/dsl4/asset-count-limit.js';
import {dsl4BrowserDistributionBuildDefaults} from '../src/dsl4/platform/browser-distribution-build.js';
import {
  collectDsl4BrowserDroppedFiles,
  dsl4BrowserStorySelectionDefaults,
} from '../src/dsl4/platform/browser-story-file-loader.js';
import {dsl4PackagedBinaryRuntimeMaximums} from '../src/dsl4/platform/packaged-binary-runtime.js';

test('every step from a build to playback allows the same number of files', () => {
  for (const limit of [
    dsl4BrowserStorySelectionDefaults.maxEntries,
    dsl4BrowserDistributionBuildDefaults.maxArchiveEntries,
    dsl4BrowserRuntimeComponentDefaults.maxArchiveEntries,
    dsl4BrowserRuntimeComponentMaximums.maxArchiveEntries,
    dsl4PackagedBinaryRuntimeMaximums.maxArchiveEntries,
  ]) {
    assert.equal(limit, dsl4MaxZipEntries);
  }
});

test('refuses to write an SB3 whose file count a ZIP cannot record', () => {
  const files = Object.fromEntries(
    Array.from({length: dsl4MaxZipEntries}, (_, index) => [`${index}.svg`, new Uint8Array(0)]),
  );
  // project.json is one more.
  assert.throws(() => serializeSb3(files, {targets: []}), /at most 65534 files/u);
});

test('a wrongly dropped huge folder stops instead of being walked forever', async () => {
  const file = {kind: 'file', name: 'x', getFile: async () => ({})};
  let read = 0;
  const directory = {
    kind: 'directory',
    name: 'home',
    async *entries() {
      while (true) {
        read += 1;
        yield [`${read}`, file];
      }
    },
  };
  await assert.rejects(
    collectDsl4BrowserDroppedFiles({items: [{getAsFileSystemHandle: async () => directory}]}),
    /exceeds the 65534 entry limit/u,
  );
  assert.ok(read <= dsl4MaxZipEntries);
});
