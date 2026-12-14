import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'vitest';

import {parseCliArguments, usage} from '../src/builder/cli.js';
import {dsl4BundledBaseSb3Path, resolveDsl4BaseSb3} from '../src/builder/dsl4-bundled-base.js';
import {parsedOptions} from './helpers/cli-command.ts';

test('the bundled base sits beside the packaged runtime bundles', () => {
  assert.equal(
    path.relative(path.resolve('src/builder'), dsl4BundledBaseSb3Path),
    path.join('generated', 'dsl4-standard-base.sb3'),
  );
});

test('an explicit base wins, and an omitted one falls back to the bundled base', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kamishibai-bundled-base-'));
  try {
    const bundledPath = path.join(directory, 'dsl4-standard-base.sb3');
    assert.equal(resolveDsl4BaseSb3('/work/base.sb3', {bundledPath}), '/work/base.sb3');
    assert.throws(
      () => resolveDsl4BaseSb3(undefined, {bundledPath}),
      /Missing required option: --base\. This installation carries no bundled base SB3.*pnpm sb3:dev-base/u,
    );
    await writeFile(bundledPath, 'sb3');
    assert.equal(resolveDsl4BaseSb3(undefined, {bundledPath}), bundledPath);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

const buildArguments = [
  'build-dsl4',
  '--project-root',
  'work',
  '--output',
  'dist/story.sb3',
  '--control-profile',
  'production',
  '--channel',
  'bundled',
];
const previewArguments = [
  'preview-dsl4',
  '--watch',
  '--project-root',
  'work',
  '--control-profile',
  'production',
  '--channel',
  'bundled',
];

test('build-dsl4 and preview-dsl4 take --base as optional', () => {
  for (const [arguments_, command] of [
    [buildArguments, 'build-dsl4'],
    [previewArguments, 'preview-dsl4'],
  ] as const) {
    const explicit = parsedOptions(
      parseCliArguments([...arguments_, '--base', 'base.sb3']),
      command,
    );
    assert.equal(explicit.baseSb3, path.resolve('base.sb3'));
    // A base the author supplies keeps its runtime component unless they authorize replacing it.
    assert.equal(explicit.replaceExisting, false);
    // The source tree carries no bundled base; only a packed or dev-base build does.
    assert.throws(
      () => parseCliArguments([...arguments_]),
      /Missing required option: --base\. This installation carries no bundled base SB3/u,
    );
  }
  assert.match(usage(), /build-dsl4 --project-root DIR/u);
  assert.match(usage(), /Defaults to the Standard\s+base bundled with this package/u);
});
