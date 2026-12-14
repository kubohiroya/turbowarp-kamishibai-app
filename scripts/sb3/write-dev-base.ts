/**
 * Write the kamishibai base SB3 of this checkout, for trying a runtime that is not released yet.
 *
 *   pnpm sb3:dev-base --output tmp/kamishibai-dev-base.sb3
 *
 * A released runtime needs no such step: its kamishibai-4.0.x.sb3 from GitHub Releases or the
 * download page is the base that `build-dsl4 --base` takes.
 */
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {parseArgs} from 'node:util';

import {createKamishibaiSb3} from './build.ts';
import {createDsl4ReleaseSourceFiles} from './dsl4-downloadable-release.ts';

const {values} = parseArgs({options: {output: {type: 'string'}}});
if (!values.output) {
  console.error('Usage: pnpm sb3:dev-base --output BASE.sb3');
  process.exit(2);
}
const outputPath = path.resolve(values.output);
const sourceDirectory = await mkdtemp(path.join(tmpdir(), 'kamishibai-dev-base-'));
try {
  for (const [relativePath, contents] of await createDsl4ReleaseSourceFiles()) {
    const target = path.join(sourceDirectory, relativePath);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, contents);
  }
  const release = await createKamishibaiSb3({sourceDirectory});
  await mkdir(path.dirname(outputPath), {recursive: true});
  await writeFile(outputPath, release.archive);
  console.log(`Wrote ${outputPath}`);
} finally {
  await rm(sourceDirectory, {recursive: true, force: true});
}
