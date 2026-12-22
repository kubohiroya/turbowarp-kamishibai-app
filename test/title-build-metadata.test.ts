import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'vitest';
import {fileURLToPath} from 'node:url';

import {strToU8, zipSync} from 'fflate';

import {createKamishibaiSb3} from '../scripts/sb3/build.ts';
import {releaseSourceDirectory} from './helpers/release-fixture.ts';
import {
  readTitleBuildMetadataFromSb3,
  resolveTitleBuildMetadata,
  titleBuildDateEnvironmentVariable,
} from '../scripts/sb3/title-build-metadata.ts';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const releasePins = JSON.parse(
  await readFile(new URL('fixtures/dsl4/release-pins.json', import.meta.url), 'utf8'),
);

test('resolves the Title build date in Asia/Tokyo and accepts a reproducible override', () => {
  assert.deepEqual(
    resolveTitleBuildMetadata({
      environment: {},
      now: new Date('2026-07-30T15:01:00.000Z'),
      version: '7.8.9',
    }),
    {
      buildDate: '2026-07-31',
      label: 'Version 7.8.9 (2026/07/31)',
      version: '7.8.9',
    },
  );
  assert.equal(
    resolveTitleBuildMetadata({
      environment: {[titleBuildDateEnvironmentVariable]: '2026-07-19'},
      now: new Date('2026-07-31T00:00:00.000Z'),
      version: '7.8.9',
    }).label,
    'Version 7.8.9 (2026/07/19)',
  );
  assert.throws(
    () =>
      resolveTitleBuildMetadata({
        environment: {[titleBuildDateEnvironmentVariable]: '2026-02-29'},
        version: '7.8.9',
      }),
    /not a valid calendar date/u,
  );
});

test('stamps the transient current DSL 4 release source without a tracked app directory', async () => {
  const sourceDirectory = await releaseSourceDirectory();
  const built = await createKamishibaiSb3({
    buildDate: '2026-08-15',
    faviconPath: path.join(projectRoot, 'site/favicon.png'),
    packageJsonPath: path.join(projectRoot, 'package.json'),
    sourceDirectory,
    version: releasePins.release.version,
  });
  assert.deepEqual(readTitleBuildMetadataFromSb3(built.archive), {
    buildDate: '2026-08-15',
    label: `Version ${releasePins.release.version} (2026/08/15)`,
    version: releasePins.release.version,
  });
});

test('reads the version from published SB3s built with the Asset Manager opcodes', () => {
  for (const opcode of [
    'kubohiroyaassetmanager_setTextValue',
    'tmposebundle_kubohiroyaassetmanager__setTextValue',
  ]) {
    const archive = zipSync({
      'project.json': strToU8(
        JSON.stringify({
          targets: [
            {
              isStage: true,
              costumes: [{name: 'Title', dataFormat: 'svg', md5ext: 'title.svg'}],
              blocks: {
                version: {
                  opcode,
                  inputs: {
                    NAME: [1, [10, 'about.version']],
                    VALUE: [1, [10, 'Version 4.0.0-rc.12 (2026/09/01)']],
                  },
                },
              },
            },
          ],
        }),
      ),
      'title.svg': strToU8('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    assert.deepEqual(readTitleBuildMetadataFromSb3(archive), {
      buildDate: '2026-09-01',
      label: 'Version 4.0.0-rc.12 (2026/09/01)',
      version: '4.0.0-rc.12',
    });
  }
});
