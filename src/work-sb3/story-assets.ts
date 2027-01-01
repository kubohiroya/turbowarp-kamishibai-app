import {webcrypto} from 'node:crypto';

import {zipSync} from 'fflate';

import {
  createDsl4EmbeddedAssetBundle,
  validateDsl4EmbeddedAssetBundle,
} from '../dsl4/asset-bundle-descriptor.js';
import {createDsl4BlockSourceGraph} from '../dsl4/block-source-export.js';
import {definitionRecord as record} from '../dsl4/definition-references.js';
import {extractDsl4BlockSourcesFromProject} from '../dsl4/turbowarp-yaml-json-block-source.js';
import {openSb3, projectEntry, runtimeComponent, zipOptions, type WorkProject} from './project.js';
import {parseGraph} from './story-source.js';

type Bundle = Record<string, unknown>;
interface RetainedAsset {
  id: string;
  kind: unknown;
  loading: unknown;
  target?: unknown;
  bitmapResolution?: unknown;
  source: {type: string; inputPath?: unknown; name?: unknown};
}

const limits = {
  maxFiles: 4096,
  maxTotalBytes: 256 * 1024 * 1024,
  subtleCrypto: webcrypto.subtle,
} as Parameters<typeof validateDsl4EmbeddedAssetBundle>[2];

const optional = (asset: {target?: unknown; bitmapResolution?: unknown}) => ({
  ...(asset.target === undefined ? {} : {target: asset.target}),
  ...(asset.bitmapResolution === undefined ? {} : {bitmapResolution: asset.bitmapResolution}),
});

/**
 * Rebuild an asset bundle for the declarations the blocks hold now, keeping the files it carries.
 * With `allowMissingFiles`, a bundle that lacks a declared file is returned as it is: the base of a
 * story has no files until the story is built on it.
 */
export async function alignAssetBundle(
  project: WorkProject,
  previous: Bundle,
  {allowMissingFiles = false}: {allowMissingFiles?: boolean} = {},
): Promise<Bundle> {
  const graph = await createDsl4BlockSourceGraph(extractDsl4BlockSourcesFromProject(project));
  const {storyDocument: story} = parseGraph(graph, project);
  const retained = new Map(
    ((record(previous.manifest).assets ?? []) as RetainedAsset[]).map((asset) => [asset.id, asset]),
  );
  const declared = Object.entries(record(story.assets)).map(
    ([id, asset]) => [id, record(asset)] as const,
  );
  if (declared.some(([id, asset]) => typeof asset.file === 'string' && !retained.has(id))) {
    if (!allowMissingFiles) throw new Error('The asset bundle lacks a file the blocks declare.');
    return previous;
  }
  const snapshot = await validateDsl4EmbeddedAssetBundle(
    {
      kind: 'StoryDocument',
      version: '4.0',
      assets: Object.fromEntries(
        [...retained].map(([id, asset]) => [
          id,
          {
            kind: asset.kind,
            loading: asset.loading,
            ...optional(asset),
            ...(asset.source.type === 'file'
              ? {file: asset.source.inputPath}
              : asset.source.type === 'remote'
                ? {delivery: 'remote', source: asset.source}
                : {name: asset.source.name}),
          },
        ]),
      ),
    },
    previous,
    limits,
  );
  const manifest = {
    formatVersion: 1,
    assets: declared
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([id, asset]) =>
        typeof asset.file === 'string'
          ? retained.get(id)
          : {
              id,
              kind: asset.kind,
              loading: asset.loading,
              ...optional(asset),
              source:
                asset.delivery === 'remote'
                  ? {type: 'remote', ...record(asset.source)}
                  : {type: 'project', name: asset.name},
            },
      ),
  };
  return createDsl4EmbeddedAssetBundle(story, {manifest, getFile: snapshot.getFile}, limits);
}

/**
 * Give block scripts the files of their story. `author-block-dsl` writes the blocks only; the files
 * are in the SB3 that `build-dsl4` made from the same story.
 */
export async function installStoryAssets(
  archive: Uint8Array,
  storyArchive: Uint8Array,
): Promise<Buffer> {
  const {files, project} = openSb3(archive);
  const story = runtimeComponent(openSb3(storyArchive).project);
  if (!story?.assets) throw new Error('The built story must embed its assets.');
  const component = runtimeComponent(project);
  if (!component) throw new Error('The block scripts must contain the Kamishibai runtime.');
  component.assets = await alignAssetBundle(project, record(story.assets));
  files['project.json'] = projectEntry(project);
  return Buffer.from(zipSync(files, zipOptions));
}
