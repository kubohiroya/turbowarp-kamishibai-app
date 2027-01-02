import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe, it} from 'vitest';

import {
  assertPagesFirstSource,
  comparePagesVersion,
  differingFiles,
  pagesVersion,
  waitForPublicRelease,
} from '../scripts/pages-first.ts';
import {writeReleaseManifest} from '../scripts/pages-release-manifest.ts';
import {prepareLocalRecord} from '../scripts/sb3/dsl4-published-assets.ts';
import {dsl4RuntimePackagePaths} from '../scripts/sb3/playback-runtime-site.ts';

const sha = 'a'.repeat(40);
const tree = 'b'.repeat(40);
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function repository({status = '', main = sha} = {}) {
  return (args: string[]) => {
    const command = args.join(' ');
    if (command === 'status --porcelain') return status;
    if (command === 'rev-parse HEAD') return `${sha}\n`;
    if (command === 'rev-parse HEAD^{tree}') return `${tree}\n`;
    if (command === 'ls-remote origin refs/heads/main') return `${main}\trefs/heads/main\n`;
    throw new Error(`Unexpected git ${command}`);
  };
}

describe('publishing a release to Pages before npm', () => {
  it('accepts only the clean current main whose tree passed the full validation', () => {
    const source = {version: '4.0.9', requested: '4.0.9', verifiedTree: tree};
    assert.equal(assertPagesFirstSource({run: repository(), ...source}), sha);
    assert.throws(
      () => assertPagesFirstSource({run: repository({status: ' M package.json'}), ...source}),
      /uncommitted/u,
    );
    assert.throws(
      () => assertPagesFirstSource({run: repository({main: 'c'.repeat(40)}), ...source}),
      /not the current main/u,
    );
    for (const verifiedTree of [null, 'c'.repeat(40)]) {
      assert.throws(
        () => assertPagesFirstSource({run: repository(), ...source, verifiedTree}),
        /full validation/u,
      );
    }
    assert.throws(
      () => assertPagesFirstSource({run: repository(), ...source, requested: '4.0.8'}),
      /another version/u,
    );
  });

  it('never covers a newer release and recognizes the same one', () => {
    const files = ['downloads/kamishibai-3.2.sb3', 'downloads/kamishibai-4.0.9.sb3', 'index.html'];
    assert.equal(pagesVersion(files), '4.0.9');
    assert.equal(pagesVersion(['downloads/kamishibai-3.2.sb3']), null);
    assert.throws(() => pagesVersion([...files, 'downloads/kamishibai-4.0.10.sb3']), /more than/u);
    assert.equal(comparePagesVersion('4.0.10', '4.0.9'), 'older');
    assert.equal(comparePagesVersion('4.0.10', null), 'older');
    assert.equal(comparePagesVersion('4.0.10', '4.0.10'), 'same');
    assert.throws(() => comparePagesVersion('4.0.9', '4.0.10'), /newer 4\.0\.10/u);
  });

  it('reports changed, missing and extra files', () => {
    const local = new Map([
      ['same', '1'],
      ['changed', '1'],
      ['missing', '1'],
    ]);
    const live = new Map([
      ['same', '1'],
      ['changed', '2'],
      ['extra', '1'],
    ]);
    assert.deepEqual(differingFiles(local, live), ['changed', 'extra', 'missing']);
    assert.deepEqual(differingFiles(local, new Map(local)), []);
  });

  it('describes a release that is not on GitHub yet only with its frozen bytes', () => {
    const archive = Buffer.from('frozen SB3');
    const source = {
      series: '4.0',
      version: '4.0.9',
      channel: 'latest',
      buildDate: '2027-01-01',
      state: 'frozen',
      sourceIdentity: `sha256:${'a'.repeat(64)}`,
      artifact: {
        filename: 'kamishibai-4.0.9.sb3',
        url: 'https://github.com/kubohiroya/turbowarp-kamishibai-app/releases/download/v4.0.9/kamishibai-4.0.9.sb3',
        size: archive.length,
        sha256: hash(archive),
      },
      publication: {pages: {recommended: true}},
    };
    assert.equal(prepareLocalRecord(source, archive).state, 'published');
    assert.equal(source.state, 'frozen');
    assert.throws(() => prepareLocalRecord(source, Buffer.from('frozen SB4')), /differs/u);
    assert.throws(() => prepareLocalRecord(source, Buffer.from('short')), /size/u);
    assert.throws(
      () => prepareLocalRecord({...source, state: 'candidate'}, archive),
      /Only a frozen/u,
    );
  });

  it('serves the runtimes with a manifest and waits until the public bytes match', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'pages-first-'));
    try {
      const site = path.join(directory, 'site');
      await mkdir(path.join(site, 'downloads'), {recursive: true});
      await writeFile(path.join(site, 'downloads/kamishibai-4.0.9.sb3'), 'SB3');
      for (const file of Object.values(dsl4RuntimePackagePaths)) {
        await mkdir(path.dirname(path.join(directory, file)), {recursive: true});
        await writeFile(path.join(directory, file), file);
      }
      const manifest = await writeReleaseManifest(
        site,
        {version: '4.0.9', filename: 'kamishibai-4.0.9.sb3'},
        directory,
      );
      assert.equal(manifest.runtimes.length, 2);
      for (const runtime of manifest.runtimes) {
        assert.match(runtime.path, /^runtime\/4\.0\.9\/dsl4-narrative-[a-z-]+\.js$/u);
        assert.equal(hash(await readFile(path.join(site, runtime.path))), runtime.sha256);
      }

      let round = 0;
      const request = (async (input: string) => {
        const file = new URL(input).pathname.replace('/turbowarp-kamishibai-app/', '');
        if (round === 0) return new Response('not found', {status: 404});
        if (round === 1 && file.endsWith('.sb3')) return new Response('old');
        return new Response(new Uint8Array(await readFile(path.join(site, file))));
      }) as typeof fetch;
      const sleep = async () => void (round += 1);
      await waitForPublicRelease(manifest, {request, sleep});
      assert.equal(round, 2);

      round = 0;
      await assert.rejects(
        waitForPublicRelease(manifest, {request, sleep: async () => {}, attempts: 2}),
        /does not serve: release\.json/u,
      );
    } finally {
      await rm(directory, {recursive: true, force: true});
    }
  });
});
