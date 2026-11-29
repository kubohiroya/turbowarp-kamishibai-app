import {readFile, writeFile} from 'node:fs/promises';
import {extname, resolve} from 'node:path';

import {readSb3, serializeSb3} from '../../dist/builder/sb3.js';
import {createDsl4RuntimeBundleSource} from './dsl4-downloadable-release.ts';

const [input, output, profile, ...extra] = process.argv.slice(2);
if (
  !input ||
  !output ||
  extname(input) !== '.sb3' ||
  extname(output) !== '.sb3' ||
  resolve(input) === resolve(output) ||
  (profile !== 'authoring' && profile !== 'playback') ||
  extra.length
) {
  throw new TypeError(
    'Usage: node scripts/sb3/create-localized-dsl4-base.ts INPUT.sb3 OUTPUT.sb3 authoring|playback',
  );
}

const {archive, project} = readSb3(await readFile(input));
const id = 'kubohiroyakamishibai4';
if (
  !Array.isArray(project.extensions) ||
  !project.extensions.includes(id) ||
  typeof project.extensionURLs?.[id] !== 'string'
) {
  throw new Error('INPUT.sb3 must be a Standard DSL 4.0 project with the bundled runtime.');
}

const runtime = await createDsl4RuntimeBundleSource({profile, localizedStoryEnabled: true});
project.extensionURLs[id] = 'data:text/javascript;base64,' + runtime.toString('base64');
await writeFile(output, serializeSb3(archive, project), {flag: 'wx'});
