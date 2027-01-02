import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFile, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {compare} from 'semver';

import {remoteSha, type Run} from './assert-current-release.ts';
import {deploySite} from './deploy-site.ts';
import {
  createReleaseManifest,
  describeFile,
  releaseManifestFilename,
  type PagesReleaseManifest,
} from './pages-release-manifest.ts';
import {releasePagesCommitMessage} from './request-pages-build.ts';

/**
 * Publish a release to Pages from a verified local checkout, before npm.
 *
 *   verify   run the full validation here and remember the exact tree it passed
 *   build    build the site from the locally rebuilt frozen SB3; publishes nothing
 *   publish  build, push to gh-pages and wait until the public files match
 *
 * The Release workflow runs the other two, so what went out first is checked independently:
 *
 *   confirm-release <sb3>  before npm: this release's files equal the ones already on Pages
 *   confirm-site           before deploying: skip a site that is already live, byte for byte
 */
const root = fileURLToPath(new URL('../', import.meta.url));
const siteDirectory = path.join(root, 'site-dist');
const verifiedPath = path.join(root, 'tmp/pages-first/verified.json');
const publicUrl = 'https://kubohiroya.github.io/turbowarp-kamishibai-app/';
const releaseSb3 = /^downloads\/kamishibai-(4\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.sb3$/u;

const git: Run = (args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'});

/** The version a Pages snapshot carries, read from its file names so older snapshots answer too. */
export function pagesVersion(files: readonly string[]) {
  const versions = files.flatMap((file) => releaseSb3.exec(file)?.[1] ?? []);
  assert(versions.length <= 1, 'Pages carries more than one current release.');
  return versions[0] ?? null;
}

/** A published version is never replaced, and an older one never covers a newer one. */
export function comparePagesVersion(version: string, live: string | null) {
  if (live === null) return 'older';
  const order = compare(live, version);
  assert(order <= 0, `Pages already carries the newer ${live}; refusing to publish ${version}.`);
  return order === 0 ? 'same' : 'older';
}

/** Where two snapshots differ. An empty result means they are the same, byte for byte. */
export function differingFiles(
  expected: ReadonlyMap<string, string>,
  actual: ReadonlyMap<string, string>,
) {
  return [...new Set([...expected.keys(), ...actual.keys()])]
    .filter((file) => expected.get(file) !== actual.get(file))
    .sort();
}

/** The checkout must be exactly the release commit that is main now, and its tree verified here. */
export function assertPagesFirstSource({
  run = git,
  version,
  requested,
  verifiedTree,
}: {
  run?: Run;
  version: string;
  requested: string;
  verifiedTree: string | null;
}) {
  assert.equal(run(['status', '--porcelain']).trim(), '', 'The checkout has uncommitted changes.');
  assert.equal(requested, version, 'The release request names another version.');
  const sha = run(['rev-parse', 'HEAD']).trim();
  assert.equal(remoteSha(run, 'refs/heads/main'), sha, 'The checkout is not the current main.');
  const tree = run(['rev-parse', 'HEAD^{tree}']).trim();
  assert.equal(
    verifiedTree,
    tree,
    'This tree has not passed the full validation here; run `node scripts/pages-first.ts verify`.',
  );
  return sha;
}

/** Git's own identity for a blob, so a directory can be compared with a commit without a checkout. */
const blobId = (bytes: Uint8Array) =>
  createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex');

async function directorySnapshot(directory: string) {
  const entries = await readdir(directory, {recursive: true, withFileTypes: true});
  const files = entries.filter((entry) => entry.isFile());
  return new Map(
    await Promise.all(
      files.map(async (entry): Promise<[string, string]> => {
        const file = path.join(entry.parentPath, entry.name);
        const name = path.relative(directory, file).split(path.sep).join('/');
        return [name, blobId(await readFile(file))];
      }),
    ),
  );
}

function pagesSnapshot() {
  // Only a checkout that is already shallow may fetch shallowly: in a full clone, `--depth` would
  // cut the history of gh-pages that is already there.
  const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  git([
    'fetch',
    '--quiet',
    '--no-tags',
    ...(shallow ? ['--depth=1'] : []),
    'origin',
    'refs/heads/gh-pages',
  ]);
  const commit = git(['rev-parse', 'FETCH_HEAD']).trim();
  const files = new Map(
    git(['ls-tree', '-rz', '--full-tree', commit])
      .split('\0')
      .filter(Boolean)
      .map((row): [string, string] => {
        const separator = row.indexOf('\t');
        return [row.slice(separator + 1), row.slice(0, separator).split(' ')[2]!];
      }),
  );
  return {commit, files};
}

async function readJson(file: string) {
  return JSON.parse(await readFile(path.join(root, file), 'utf8')) as {version: string};
}

async function readVerifiedTree() {
  try {
    return (JSON.parse(await readFile(verifiedPath, 'utf8')) as {tree: string}).tree;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function execute(command: string, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: {...process.env, ...env},
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(' ')} failed.`);
}

async function verify() {
  assert.equal(
    git(['status', '--porcelain']).trim(),
    '',
    'Commit the release before verifying it.',
  );
  const tree = git(['rev-parse', 'HEAD^{tree}']).trim();
  await rm(verifiedPath, {force: true});
  execute('pnpm', ['verify:full']);
  assert.equal(git(['status', '--porcelain']).trim(), '', 'The validation changed tracked files.');
  assert.equal(git(['rev-parse', 'HEAD^{tree}']).trim(), tree, 'The checkout moved meanwhile.');
  await mkdir(path.dirname(verifiedPath), {recursive: true});
  await writeFile(verifiedPath, `${JSON.stringify({tree})}\n`);
  console.log(`Verified the tree ${tree}.`);
}

async function build() {
  const staged = path.join(root, 'tmp/pages-first/release');
  await rm(staged, {recursive: true, force: true});
  execute('pnpm', ['build:lib']);
  execute(process.execPath, ['scripts/sb3/dsl4-published-assets.ts', 'stage', staged]);
  execute('pnpm', ['build:site'], {KAMISHIBAI_LOCAL_RELEASE: staged});
  assert.equal(git(['status', '--porcelain']).trim(), '', 'The build changed tracked files.');
}

/** Wait until the public URLs serve the files the manifest names. */
export async function waitForPublicRelease(
  manifest: PagesReleaseManifest,
  {
    request = fetch,
    sleep = () => setTimeout(5_000),
    attempts = 60,
  }: {request?: typeof fetch; sleep?: () => Promise<unknown>; attempts?: number} = {},
) {
  const wanted = [
    describeFile(releaseManifestFilename, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)),
    manifest.sb3,
    ...manifest.runtimes,
  ];
  let waiting = wanted;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const served = await Promise.all(
      waiting.map(async (file) => {
        // The CDN keeps answers for ten minutes; the query asks for this release's own copy.
        const url = `${publicUrl}${file.path}?v=${file.sha256.slice(0, 16)}-${attempt}`;
        try {
          const response = await request(url, {cache: 'no-store'});
          if (!response.ok) return false;
          const actual = describeFile(file.path, new Uint8Array(await response.arrayBuffer()));
          return actual.sha256 === file.sha256;
        } catch {
          return false;
        }
      }),
    );
    waiting = waiting.filter((_, index) => !served[index]);
    if (waiting.length === 0) return;
    if (attempt + 1 < attempts) await sleep();
  }
  throw new Error(`Pages does not serve: ${waiting.map((file) => file.path).join(', ')}`);
}

async function publish() {
  const {version} = await readJson('package.json');
  const source = {
    version,
    requested: (await readJson('.github/release-request.json')).version,
    verifiedTree: await readVerifiedTree(),
  };
  const sha = assertPagesFirstSource(source);
  comparePagesVersion(version, pagesVersion([...pagesSnapshot().files.keys()]));
  await build();
  const site = await directorySnapshot(siteDirectory);
  const manifest = JSON.parse(
    await readFile(path.join(siteDirectory, releaseManifestFilename), 'utf8'),
  ) as PagesReleaseManifest;
  assert.equal(manifest.version, version);

  // Ask again right before the push: the build takes long enough for main or Pages to move.
  assertPagesFirstSource(source);
  const live = pagesSnapshot();
  if (comparePagesVersion(version, pagesVersion([...live.files.keys()])) === 'same') {
    const different = differingFiles(site, live.files);
    assert.equal(
      different.length,
      0,
      `Pages already carries ${version} with other files: ${different.join(', ')}`,
    );
    console.log(`Pages already carries this exact ${version}.`);
  } else {
    await deploySite(siteDirectory, {message: releasePagesCommitMessage(sha)});
    console.log(`Pushed ${version} to gh-pages; the previous snapshot is ${live.commit}.`);
  }
  await waitForPublicRelease(manifest);
  console.log(`${version} is live at ${publicUrl}`);
}

/** Before npm: whatever Pages already serves for this version must be what this build produced. */
async function confirmRelease(sb3Path: string) {
  const {version} = await readJson('package.json');
  const live = pagesSnapshot();
  if (comparePagesVersion(version, pagesVersion([...live.files.keys()])) === 'older') {
    console.log(`Pages does not carry ${version} yet; there is nothing to compare.`);
    return;
  }
  const {manifest, runtimes} = await createReleaseManifest(version, await readFile(sb3Path));
  const expected = new Map([
    [manifest.sb3.path, blobId(await readFile(sb3Path))],
    ...runtimes.map(({file, bytes}): [string, string] => [file, blobId(bytes)]),
  ]);
  const different = [...expected].flatMap(([file, id]) =>
    live.files.get(file) === id ? [] : [file],
  );
  assert.equal(
    different.length,
    0,
    `Pages serves ${version} with files this build does not reproduce: ${different.join(', ')}`,
  );
  console.log(`Pages serves the ${expected.size} release files this build produced.`);
}

async function confirmSite() {
  const {version} = await readJson('package.json');
  const live = pagesSnapshot();
  let deploy = true;
  if (comparePagesVersion(version, pagesVersion([...live.files.keys()])) === 'same') {
    const different = differingFiles(await directorySnapshot(siteDirectory), live.files);
    assert.equal(
      different.length,
      0,
      `Pages already carries ${version} with other files: ${different.join(', ')}`,
    );
    deploy = false;
  }
  console.log(deploy ? `${version} is not on Pages yet.` : `${version} is already on Pages.`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `deploy=${deploy}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, argument] = process.argv.slice(2);
  if (command === 'verify') await verify();
  else if (command === 'build') await build();
  else if (command === 'publish') await publish();
  else if (command === 'confirm-release' && argument) await confirmRelease(argument);
  else if (command === 'confirm-site') await confirmSite();
  else throw new Error('Usage: pages-first.ts <verify|build|publish|confirm-release|confirm-site>');
}
