import assert from 'node:assert/strict';
import {test} from 'vitest';

import {assertPublishablePages} from '../scripts/assert-publishable-pages.ts';

const name = '@kubohiroya/turbowarp-kamishibai-app';
const version = '4.0.22';
const tag = `v${version}`;
const sha = 'a'.repeat(40);
const head = 'b'.repeat(40);
const digest = 'c'.repeat(64);
const repository = 'kubohiroya/turbowarp-kamishibai-app';

/** The tag's checkout as the guard sees it: main stands at `mainSha` and carries the release. */
function checkout({headSha = sha, mainSha = head, onMain = true} = {}) {
  return (args: string[]) => {
    const [command] = args;
    if (command === 'ls-remote')
      return `${args[2]!.startsWith('refs/tags/') ? sha : mainSha}\t${args[2]}\n`;
    if (command === 'rev-parse') {
      if (args[1] === '--is-shallow-repository') return 'false\n';
      return args[1] === 'HEAD' ? `${headSha}\n` : `${mainSha}\n`;
    }
    if (command === 'fetch') return '';
    if (command === 'merge-base') {
      if (!onMain) throw new Error('exit status 1');
      return '';
    }
    throw new Error(`Unexpected git ${args.join(' ')}`);
  };
}

function files({state = 'frozen', recordVersion = version as string | undefined} = {}) {
  return (file: string) =>
    file === 'package.json'
      ? {name, version}
      : {
          state,
          version: recordVersion,
          artifact: {filename: `kamishibai-${version}.sb3`, sha256: digest},
        };
}

const latest =
  (value = version) =>
  () =>
    JSON.stringify({latest: value, next: value});

const published =
  ({assetDigest = `sha256:${digest}`, draft = false} = {}) =>
  () =>
    JSON.stringify({
      draft,
      assets: [
        {
          name: `kubohiroya-turbowarp-kamishibai-app-${version}.tgz`,
          digest: `sha256:${'d'.repeat(64)}`,
        },
        {name: `kamishibai-${version}.sb3`, digest: assetDigest},
      ],
    });

function guard(overrides: Parameters<typeof assertPublishablePages>[0] = {}) {
  return assertPublishablePages({
    tag,
    repository,
    git: checkout(),
    npm: latest(),
    gh: published(),
    readJson: files(),
    ...overrides,
  });
}

test('a main that moved on to the next cut still publishes this release’s Pages', () => {
  // This is exactly the state release.yml refuses, and the reason this path exists.
  assert.deepEqual(guard(), {version, sha, head, name});
});

test('a release that is also the current main needs no history of its own', () => {
  assert.deepEqual(guard({git: checkout({mainSha: sha})}), {version, sha, head: sha, name});
});

test('an older release cannot bury the site of a newer published one', () => {
  assert.throws(
    () => guard({npm: latest('4.0.29')}),
    /npm serves 4\.0\.29 as latest, so 4\.0\.22 is not the newest published release/u,
  );
});

test('a release that never reached npm publishes nothing', () => {
  assert.throws(() => guard({npm: () => JSON.stringify({next: version})}), /not the newest/u);
});

test('a release commit that main no longer carries publishes nothing', () => {
  assert.throws(() => guard({git: checkout({onMain: false})}), /no longer on main/u);
});

test('a checkout of something other than the tag publishes nothing', () => {
  assert.throws(() => guard({git: checkout({headSha: head})}), /The checkout is not v4\.0\.22/u);
});

test('an artifact that is not settled publishes nothing', () => {
  assert.throws(() => guard({readJson: files({state: 'candidate'})}), /not a settled artifact/u);
});

test('an attached SB3 that differs from the frozen record publishes nothing', () => {
  assert.throws(
    () => guard({gh: published({assetDigest: `sha256:${'e'.repeat(64)}`})}),
    /differs from the frozen record of 4\.0\.22/u,
  );
});

test('a release missing its SB3 publishes nothing', () => {
  assert.throws(
    () => guard({gh: () => JSON.stringify({draft: false, assets: []})}),
    /does not carry kamishibai-4\.0\.22\.sb3/u,
  );
});

test('a draft release publishes nothing', () => {
  assert.throws(() => guard({gh: published({draft: true})}), /is a draft/u);
});

test('a record of another version publishes nothing', () => {
  assert.throws(
    () => guard({readJson: files({recordVersion: '4.0.21'})}),
    /The release record is not 4\.0\.22/u,
  );
});

test('a tag that does not name a release version publishes nothing', () => {
  assert.throws(() => guard({tag: 'v4.0'}), /does not name a release version/u);
});
