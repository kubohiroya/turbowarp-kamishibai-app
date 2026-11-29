import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

function git(root: string, ...args: string[]) {
  return execFileSync('git', args, {cwd: root});
}

/** The trusted base's first-parent history records the source tree that froze this version. */
export async function resolveDsl4FrozenReleaseCommit(
  root: string,
  referenceSha: string,
  metadataPath: string,
) {
  assert.match(
    referenceSha,
    /^[0-9a-f]{40}$/u,
    'Use a full Git commit SHA for the release reference.',
  );
  const current = await readFile(path.join(root, metadataPath));
  const reference = git(root, 'show', referenceSha + ':' + metadataPath);
  assert(
    current.equals(reference),
    'The frozen release metadata differs from the trusted reference.',
  );
  assert.equal(
    git(root, 'rev-parse', '--is-shallow-repository').toString().trim(),
    'false',
    'Full Git history is needed to find the frozen release source.',
  );
  const commit = git(
    root,
    'log',
    '-1',
    '--first-parent',
    '--format=%H',
    referenceSha,
    '--',
    metadataPath,
  )
    .toString()
    .trim();
  assert.match(commit, /^[0-9a-f]{40}$/u, 'The frozen release source is missing from Git history.');
  return commit;
}

/** Rebuild with the frozen source, generated inputs, and lockfile in an isolated workspace. */
export async function verifyDsl4FrozenReleaseReference(
  root: string,
  referenceSha: string,
  metadataPath: string,
) {
  const commit = await resolveDsl4FrozenReleaseCommit(root, referenceSha, metadataPath);
  const directory = await mkdtemp(path.join(tmpdir(), 'dsl4-frozen-release-'));
  const worktree = path.join(directory, 'source');
  let checkedOut = false;
  try {
    process.stdout.write('Verifying the frozen SB3 from Git commit ' + commit + '\n');
    git(root, 'worktree', 'add', '--detach', worktree, commit);
    checkedOut = true;
    const options = {cwd: worktree, stdio: 'inherit' as const};
    execFileSync('pnpm', ['install', '--frozen-lockfile'], options);
    execFileSync('pnpm', ['release:dsl4:check'], options);
  } finally {
    if (checkedOut) git(root, 'worktree', 'remove', '--force', worktree);
    await rm(directory, {recursive: true, force: true});
  }
}
