import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'vitest';
import {parse} from 'yaml';

import {verifyPagesReleaseHistory} from '../scripts/verify-pages-release-history.ts';

const sb3 = 'downloads/kamishibai-4.0.82.sb3';
const seriesSb3 = 'downloads/kamishibai-3.2.sb3';
const player = 'player/index.html';
const playerAsset = 'player/assets/audio data.bin';
const page = 'index.html';
const files = new Map([
  [sb3, 'SB3 bytes'],
  [seriesSb3, 'series SB3 bytes'],
  [player, 'Player'],
  [playerAsset, 'asset'],
  [page, 'top page'],
]);
const response = (body: string, status = 200) =>
  new Response(new TextEncoder().encode(body), {status});
const filenameForUrl = (url: string) => {
  const filename = decodeURIComponent(new URL(url).pathname).replace(/^\/app\//u, '');
  return filename.endsWith('/') ? filename + 'index.html' : filename;
};
const request = async (url: string) => {
  const contents = files.get(filenameForUrl(url));
  return contents === undefined ? response('missing', 404) : response(contents);
};

async function fixture(run: (context: {repository: string; commit: string}) => Promise<void>) {
  const repository = await mkdtemp(path.join(os.tmpdir(), 'pages-public-verification-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, {cwd: repository, encoding: 'utf8'}).trim();
  try {
    git('init', '--initial-branch=gh-pages');
    for (const [filename, contents] of files) {
      await mkdir(path.dirname(path.join(repository, filename)), {recursive: true});
      await writeFile(path.join(repository, filename), contents);
    }
    git('add', '.');
    git(
      '-c',
      'user.name=Pages Test',
      '-c',
      'user.email=pages@example.invalid',
      'commit',
      '-m',
      'publication',
    );
    await run({repository, commit: git('rev-parse', 'HEAD')});
  } finally {
    await rm(repository, {recursive: true, force: true});
  }
}

test('checks the SB3s, the canonical Player URL and its assets, and nothing else', async () => {
  await fixture(async ({repository, commit}) => {
    const report = await verifyPagesReleaseHistory({
      repository,
      commit,
      baseUrl: 'https://example.invalid/app/',
      request,
    });
    assert.equal(report.success, true);
    assert.deepEqual(
      report.records.map((record) => record.path),
      [seriesSb3, sb3, playerAsset, player],
    );
    assert.ok(report.records.some((record) => record.url.endsWith('/app/player/')));
    assert.ok(report.records.some((record) => record.url.endsWith('/assets/audio%20data.bin')));
  });
});

test.each(['missing', 'size', 'hash'])('fails for a public %s mismatch', async (failure) => {
  await fixture(async ({repository, commit}) => {
    const report = await verifyPagesReleaseHistory({
      repository,
      commit,
      baseUrl: 'https://example.invalid/app/',
      maxAttempts: 1,
      request: async (url) =>
        filenameForUrl(url) === sb3
          ? response(failure === 'size' ? 'short' : 'SB3 bytez', failure === 'missing' ? 404 : 200)
          : request(url),
    });
    assert.equal(report.success, false);
    assert.equal(report.records.filter((record) => record.errors.length > 0).length, 1);
    assert.match(
      report.records.find((record) => record.path === sb3)!.errors.join(' '),
      failure === 'missing' ? /HTTP 404/u : failure === 'size' ? /byte size/u : /SHA-256/u,
    );
  });
});

test('retries a transient CDN response and retains the final matching hash', async () => {
  await fixture(async ({repository, commit}) => {
    let attempts = 0;
    const report = await verifyPagesReleaseHistory({
      repository,
      commit,
      baseUrl: 'https://example.invalid/app/',
      retryDelayMs: 0,
      request: async (url) =>
        filenameForUrl(url) === sb3 && ++attempts === 1 ? response('pending', 404) : request(url),
    });
    assert.equal(report.success, true);
    assert.equal(report.records.find((record) => record.path === sb3)?.attempts, 2);
  });
});

test('handles Pages build events with the commit, build time and read-only permissions', async () => {
  const workflow = parse(
    await readFile(
      new URL('../.github/workflows/pages-release-history.yml', import.meta.url),
      'utf8',
    ),
  );
  assert.ok(Object.hasOwn(workflow.on, 'page_build'));
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'));
  assert.deepEqual(workflow.permissions, {contents: 'read', pages: 'read', deployments: 'read'});
  const job = workflow.jobs['verify-public-artifacts'];
  assert.ok(job.if.includes("github.event.build.status == 'built'"));
  const verification = job.steps.find(
    (step: {run?: string}) => step.run === 'node scripts/verify-pages-release-history.ts',
  );
  assert.equal(verification.env.PAGES_DEPLOYED_SHA, '${{ github.event.build.commit }}');
  assert.equal(verification.env.PAGES_BUILD_CREATED_AT, '${{ github.event.build.created_at }}');
  assert.equal(
    job.steps.find((step: {uses?: string}) => step.uses === 'actions/upload-artifact@v7').if,
    'always()',
  );
});
