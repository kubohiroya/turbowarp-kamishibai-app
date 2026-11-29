import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {assertReleaseCommitOnMain, remoteSha, type Run} from './assert-current-release.ts';

const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;

/** A release whose artifact is settled. `candidate` bytes can still be replaced, so it is not one. */
const settledStates = new Set(['frozen', 'published']);

/**
 * Whether a published release may have its Pages published now.
 *
 * Pages is the last stage of a release and the one a concurrent version cut stops: the next cut
 * reaches main within the quarter hour a release run takes often enough that three of the ten runs
 * before this was written ended with npm published and Pages skipped, each recovered by hand. The
 * guard in `assertCurrentRelease` is right to stop those runs — main carrying a newer cut means the
 * tag no longer describes what main publishes — but it leaves no way to finish the stage afterwards,
 * and the versioned playback runtime a work built in that release fetches stays a 404 until someone
 * deploys the site by hand.
 *
 * This is that way, for one published release at a time. It does not ask whether main still matches
 * the release; it asks whether publishing this release's site is still the right thing to do:
 *
 *   - the checkout is the tag, and the tag's own commit still carries this version's package;
 *   - the release's artifact is settled, so the site describes bytes that cannot change;
 *   - the release commit is still on main, in any lineage sense: a tag cut from an abandoned branch
 *     never publishes;
 *   - npm serves this version as `latest`, which `npm publish` itself moves. So this is the newest
 *     published release, and its site cannot bury a newer one. A release that never reached npm,
 *     and an older one whose Pages were skipped for good, are both refused here;
 *   - the GitHub Release carries the SB3 the frozen record names, byte for byte, so the site links
 *     to the artifact the source froze.
 */
export function assertPublishablePages({
  tag = process.env.PAGES_RELEASE_TAG,
  repository = process.env.GITHUB_REPOSITORY,
  git = (args: string[]) => execFileSync('git', args, {encoding: 'utf8'}),
  npm = (args: string[]) => execFileSync('npm', args, {encoding: 'utf8'}),
  gh = (args: string[]) => execFileSync('gh', args, {encoding: 'utf8'}),
  readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as unknown,
}: {
  tag?: string;
  repository?: string;
  git?: Run;
  npm?: Run;
  gh?: Run;
  readJson?: (file: string) => unknown;
} = {}) {
  assert(tag && /^v[0-9A-Za-z.-]+$/u.test(tag), 'A release tag is required.');
  const version = tag.slice(1);
  assert.match(version, versionPattern, `The tag ${tag} does not name a release version.`);
  assert(repository?.includes('/'), 'A repository is required.');

  const sha = remoteSha(git, `refs/tags/${tag}^{}`);
  assert(sha && /^[a-f0-9]{40}$/u.test(sha), `The tag ${tag} does not name a commit.`);
  assert.equal(git(['rev-parse', 'HEAD']).trim(), sha, `The checkout is not ${tag}.`);

  const manifest = readJson('package.json') as {name?: unknown; version?: unknown};
  assert.equal(manifest.version, version, `The checkout's package is not ${version}.`);
  const name = manifest.name;
  assert(typeof name === 'string' && name.length > 0, 'The package has no name.');

  const record = readJson(`release-metadata/${version}.json`) as {
    state?: unknown;
    version?: unknown;
    artifact?: {filename?: unknown; sha256?: unknown};
  };
  assert.equal(record.version, version, `The release record is not ${version}.`);
  assert(
    typeof record.state === 'string' && settledStates.has(record.state),
    `The release record of ${version} is ${String(record.state)}, not a settled artifact.`,
  );
  const filename = record.artifact?.filename;
  const sha256 = record.artifact?.sha256;
  assert(typeof filename === 'string' && typeof sha256 === 'string', 'The record has no artifact.');

  const head = assertReleaseCommitOnMain({sha, git});

  const distTags = JSON.parse(
    npm(['view', name, 'dist-tags', '--json', '--prefer-online']),
  ) as Record<string, string>;
  assert.equal(
    distTags.latest,
    version,
    `npm serves ${String(distTags.latest)} as latest, so ${version} is not the newest published release.`,
  );

  const release = JSON.parse(gh(['api', `repos/${repository}/releases/tags/${tag}`])) as {
    draft?: unknown;
    assets?: {name?: unknown; digest?: unknown}[];
  };
  assert.equal(release.draft, false, `The release ${tag} is a draft.`);
  const asset = (release.assets ?? []).find((candidate) => candidate.name === filename);
  assert(asset, `The release ${tag} does not carry ${filename}.`);
  assert.equal(
    asset.digest,
    `sha256:${sha256}`,
    `The attached ${filename} differs from the frozen record of ${version}.`,
  );

  return {version, sha, head, name};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {version, sha, head} = assertPublishablePages();
  console.log(
    head === sha
      ? `Release ${version} (${sha}) is the newest published release and the current main.`
      : `Release ${version} (${sha}) is the newest published release and is still on main (${head}).`,
  );
}
