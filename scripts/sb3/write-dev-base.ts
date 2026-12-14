/**
 * Write the kamishibai base SB3 of this checkout, for trying a runtime that is not released yet.
 *
 *   pnpm sb3:dev-base
 *   pnpm sb3:dev-base --output tmp/kamishibai-dev-base.sb3
 *
 * Without --output it writes the base that `build-dsl4` and `preview-dsl4` use when `--base` is
 * omitted (dist/builder/generated/dsl4-standard-base.sb3). `pnpm run build:lib` clears dist/, so run
 * this again after rebuilding. A published package carries its own frozen base already.
 */
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseArgs} from 'node:util';

import {createKamishibaiSb3} from './build.ts';
import {createDsl4ReleaseSourceFiles} from './dsl4-downloadable-release.ts';

const {values} = parseArgs({options: {output: {type: 'string'}}});
const {dsl4BundledBaseSb3Path} = await import('../../dist/builder/dsl4-bundled-base.js');
const outputPath = path.resolve(values.output ?? dsl4BundledBaseSb3Path);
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
