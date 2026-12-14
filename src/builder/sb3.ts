import {configureEmbeddedScript} from './embedded-script.js';
import {Sb3BuilderError, toAssetError} from './errors.js';
import {md5} from './hash.js';
import {readSb3, serializeSb3 as serializeSb3Bytes} from './sb3-core.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Sb3BuilderError(message, {stage: 'build-sb3'});
}

export {readSb3} from './sb3-core.js';

/** Serialize an SB3 archive (see `sb3-core.js`); Node callers receive a `Buffer`. */
export function serializeSb3(
  archive: Record<string, Uint8Array>,
  project: Record<string, unknown>,
) {
  const bytes = serializeSb3Bytes(archive, project);
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function findTarget(project: Record<string, unknown>, targetName: string) {
  const targets = project.targets as Record<string, unknown>[];
  const matches = targets.filter((target) =>
    targetName === '@stage'
      ? target.isStage === true
      : target.isStage !== true && target.name === targetName,
  );
  const [target] = matches;
  assert(
    matches.length === 1 && target,
    `SB3 target must resolve exactly once: ${targetName} (found ${matches.length}).`,
  );
  return target;
}

export function buildSb3Archive(
  baseArchiveBytes: Buffer | Uint8Array,
  resolvedAssets: import('./assets.js').ResolvedAsset[],
  options: {
    profile: 'editor' | 'player';
    scriptBytes: Buffer | Uint8Array;
    maxEmbeddedScriptBytes?: number;
  },
) {
  const {archive, project: baseProject} = readSb3(baseArchiveBytes);
  const project = structuredClone(baseProject);
  configureEmbeddedScript(
    project,
    options.profile,
    options.scriptBytes,
    options.maxEmbeddedScriptBytes,
  );
  const mappings = [];
  for (const resolved of resolvedAssets) {
    const {contents, entry} = resolved;
    try {
      const target = findTarget(project, entry.target);
      const collectionName =
        entry.kind === 'backdrop' || entry.kind === 'costume' ? 'costumes' : 'sounds';
      const collection = (target[collectionName] ?? []) as Record<string, unknown>[];
      assert(
        Array.isArray(collection),
        `Target ${entry.target} ${collectionName} must be an array.`,
      );
      if (collection.some((asset) => asset?.name === entry.sb3Name)) {
        throw new Error(
          `SB3 asset name already exists at ${entry.target}/${collectionName}: ${entry.sb3Name}`,
        );
      }
      const assetId = md5(contents);
      const filename = `${assetId}.${entry.dataFormat}`;
      const existingContents = archive[filename];
      if (existingContents && Buffer.compare(Buffer.from(existingContents), contents) !== 0) {
        throw new Error(`SB3 archive filename collision: ${filename}`);
      }
      archive[filename] = new Uint8Array(contents);
      let projectAsset;
      if (collectionName === 'costumes') {
        projectAsset = {
          name: entry.sb3Name,
          bitmapResolution: entry.metadata.bitmapResolution as number,
          dataFormat: entry.dataFormat,
          assetId,
          md5ext: filename,
          rotationCenterX: entry.metadata.rotationCenterX as number,
          rotationCenterY: entry.metadata.rotationCenterY as number,
        };
      } else {
        projectAsset = {
          name: entry.sb3Name,
          assetId,
          dataFormat: entry.dataFormat,
          format: entry.metadata.format as string,
          rate: entry.metadata.rate as number,
          sampleCount: entry.metadata.sampleCount as number,
          md5ext: filename,
        };
      }
      collection.push(projectAsset);
      target[collectionName] = collection;
      mappings.push({
        assetId,
        filename,
        kind: entry.kind,
        name: entry.name,
        sb3Name: entry.sb3Name,
        target: entry.target,
      });
    } catch (error) {
      throw toAssetError(error, {assetName: entry.name, inputUri: entry.uri, stage: 'build-sb3'});
    }
  }
  const bytes = serializeSb3(archive, project);
  return {bytes, mappings, project};
}
