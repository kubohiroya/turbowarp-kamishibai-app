import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {findHtmlFiles, installSiteHeaders} from './site-headers.ts';

import {renderSiteVersion} from './site-version.ts';
import {buildReleasePlayer} from './build-release-player.ts';
import {preparePublishedSite} from './sb3/dsl4-published-assets.ts';
import {writeReleaseManifest} from './pages-release-manifest.ts';
import {writePoseNetSiteAssets} from './sb3/posenet-site-assets.ts';
import {writeTMRuntimeSiteAssets} from './sb3/tm-runtime-site-assets.ts';

const localRelease = await preparePublishedSite();
const {recommendedDownload, renderDownloadCards} = await import('./download-catalog.ts');
const {buildDownloadableReleaseSb3, downloadableReleases} =
  await import('./sb3/downloadable-releases.ts');
const {verifyBuild} = await import('./verify-build.ts');

const source = new URL('../site/', import.meta.url);
const output = new URL('../site-dist/', import.meta.url);
const outputPath = fileURLToPath(output);
const siteIndexPath = path.join(outputPath, 'index.html');
const downloadIndexPath = path.join(outputPath, 'downloads', 'index.html');
const faviconPath = path.join(outputPath, 'favicon.png');
async function prepareOutputDirectory() {
  await rm(output, {recursive: true, force: true});
  await mkdir(output, {recursive: true});
  await cp(source, output, {recursive: true});
}

async function renderSiteMetadata() {
  const [sourceHtml, downloadHtml] = await Promise.all([
    readFile(siteIndexPath, 'utf8'),
    readFile(downloadIndexPath, 'utf8'),
  ]);
  await Promise.all([
    writeFile(siteIndexPath, renderSiteVersion(sourceHtml, recommendedDownload?.version)),
    writeFile(downloadIndexPath, renderDownloadCards(downloadHtml)),
  ]);
}

async function addFaviconLinks() {
  const htmlFiles = await findHtmlFiles(outputPath);
  let addedCount = 0;

  for (const htmlFile of htmlFiles) {
    const sourceHtml = await readFile(htmlFile, 'utf8');
    const relativePath = path
      .relative(path.dirname(htmlFile), faviconPath)
      .split(path.sep)
      .join('/');
    const faviconLink = `<link rel="icon" type="image/png" sizes="256x256" href="${relativePath}">`;
    if (sourceHtml.includes(faviconLink)) {
      continue;
    }
    const updatedHtml = sourceHtml.replace(/<head(?:\s[^>]*)?>/iu, `$&\n  ${faviconLink}`);

    if (updatedHtml === sourceHtml) {
      throw new Error(`Cannot add a favicon link because ${htmlFile} does not contain <head>.`);
    }
    await writeFile(htmlFile, updatedHtml);
    addedCount += 1;
  }

  console.log(`Added favicon links to ${addedCount} of ${htmlFiles.length} HTML file(s).`);
}

await prepareOutputDirectory();
await installSiteHeaders(fileURLToPath(source), outputPath);
await renderSiteMetadata();
console.log(
  `Published PoseNet model files: ${JSON.stringify(await writePoseNetSiteAssets(outputPath))}`,
);
console.log(
  `Published Teachable Machine runtimes: ${JSON.stringify(await writeTMRuntimeSiteAssets(outputPath))}`,
);
const releaseBuilds = await Promise.all(
  downloadableReleases.map(async (release) => {
    const build = await buildDownloadableReleaseSb3(release, {
      outputPath: path.join(outputPath, 'downloads', release.filename),
      ...(release.url === localRelease?.url
        ? {
            fetchImpl: async () => ({
              ok: true,
              status: 200,
              arrayBuffer: async () => new Uint8Array(localRelease.archive).buffer,
            }),
          }
        : {}),
    });
    console.log(`Downloaded verified ${release.series} SB3: ${build.outputPath}`);
    return {release, titleBuildMetadata: build.titleBuildMetadata};
  }),
);
await addFaviconLinks();
await verifyBuild({releaseBuilds});
// Standalone players own their document and must not receive the site's header or styles.
// The site carries only the current release; earlier ones stay on their GitHub Releases.
for (const release of downloadableReleases.filter(({series}) => series === '4.0')) {
  const player = await buildReleasePlayer(
    path.join(outputPath, 'downloads', release.filename),
    path.join(outputPath, 'player', 'index.html'),
  );
  console.log(`Packaged release HTML: ${JSON.stringify(player)}`);
  const manifest = await writeReleaseManifest(outputPath, release);
  console.log(`Published runtimes: ${JSON.stringify(manifest.runtimes)}`);
}
console.log('Built GitHub Pages content in site-dist/');
