import {createHash} from 'node:crypto';

/** The npm package every release publishes, and the CDN that serves its files to browsers. */
export const dsl4RuntimePackageName = '@kubohiroya/turbowarp-kamishibai-app';
const packageCdnUrl = 'https://cdn.jsdelivr.net/npm/';

/**
 * The runtime bundles a release serves, by the profile that builds them, as paths in its npm package.
 *
 * Both are project-independent: one release always builds the same bytes, and npm keeps each
 * release's package unchanged. So the CDN copy of the package is the versioned URL a distributed SB3
 * or an editor points at, and the Pages site carries only the current release. The block-authoring
 * extension (`kubohiroyakamishibaiauthoring4`) carries the block definitions of one project, so its
 * bytes belong to that work and are not published here.
 */
export const dsl4RuntimePackagePaths = Object.freeze({
  playback: 'dist/builder/generated/dsl4-narrative-playback-runtime-extension.js',
  authoring: 'dist/builder/generated/dsl4-narrative-authoring-runtime-extension.js',
});

export type Dsl4RuntimeSiteProfile = keyof typeof dsl4RuntimePackagePaths;

function releaseVersion(version: string) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new TypeError(`Invalid release version: ${version}`);
  }
  return version;
}

/** The CDN URL of one runtime bundle of a release. */
export function dsl4RuntimeUrl(version: string, profile: Dsl4RuntimeSiteProfile = 'playback') {
  const file = dsl4RuntimePackagePaths[profile];
  if (file === undefined) {
    throw new TypeError(`Unknown DSL 4.0 runtime profile: ${String(profile)}`);
  }
  return `${packageCdnUrl}${dsl4RuntimePackageName}@${releaseVersion(version)}/${file}`;
}

/** The URL, digest and size a caller needs to point an SB3 at one published runtime bundle. */
export function dsl4RuntimeSiteEntry(
  version: string,
  profile: Dsl4RuntimeSiteProfile,
  source: Uint8Array,
) {
  return {
    profile,
    url: dsl4RuntimeUrl(version, profile),
    sha256: createHash('sha256').update(source).digest('hex'),
    size: source.byteLength,
  };
}

/**
 * What the authoring runtime records about the playback runtime of the same release: a work built
 * in the editor fetches these bytes from the CDN and carries them instead of the authoring runtime.
 */
export function dsl4PlaybackRuntimeSite(version: string, source: Uint8Array) {
  const {url, sha256, size} = dsl4RuntimeSiteEntry(version, 'playback', source);
  return {version, url, sha256, size};
}
