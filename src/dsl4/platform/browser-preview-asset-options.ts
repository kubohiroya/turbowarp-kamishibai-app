import {dsl4AssetReloadProtocolCapabilities} from '../asset-reload-protocol.js';
import {createDsl4EmbeddedAssetBundle} from '../asset-bundle-descriptor.js';
import {computeDsl4Sha256Integrity} from '../source-descriptor.js';
import type {createDsl4BrowserAssetReloadPipeline} from '../browser-asset-reload-pipeline.js';

type Pipeline = Parameters<typeof createDsl4BrowserAssetReloadPipeline>[0];
type Component = Readonly<Record<string, unknown>>;

// The browser decodes local files without playing audio or requesting microphone access.
function mediaInspectors() {
  if (typeof Image !== 'function' || typeof OfflineAudioContext !== 'function') return undefined;
  return {
    async inspectImage(bytes: Uint8Array, {mediaType}: {mediaType: string}) {
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type: mediaType}));
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return {width: image.naturalWidth, height: image.naturalHeight};
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    async inspectAudio(bytes: Uint8Array) {
      const context = new OfflineAudioContext(1, 1, 48000);
      const buffer = await context.decodeAudioData(new Uint8Array(bytes).buffer);
      return {
        durationSeconds: buffer.duration,
        channels: buffer.numberOfChannels,
        sampleRate: buffer.sampleRate,
      };
    },
  };
}

/** Attach asset-only updates to the same source generation and restart boundary as script edits. */
export async function createDsl4AuthoringAssetOptions({
  runtimeVersion,
  maxFiles,
  maxTotalBytes,
  generations,
  restart,
  inspectors = mediaInspectors(),
}: {
  runtimeVersion: string;
  maxFiles: number;
  maxTotalBytes: number;
  generations: WeakMap<object, Component>;
  restart: (choice: 'storyStart' | 'currentScene') => unknown;
  inspectors?: ReturnType<typeof mediaInspectors>;
}) {
  if (!inspectors || !globalThis.crypto?.subtle) return undefined;
  const structuralFingerprint = await computeDsl4Sha256Integrity(
    new TextEncoder().encode(JSON.stringify([runtimeVersion, maxFiles, maxTotalBytes])),
    globalThis.crypto.subtle,
  );
  const restartGeneration = (request: Readonly<Record<string, unknown>>) =>
    restart(request.actualAnchor === 'scene' ? 'currentScene' : 'storyStart');
  const prepareGeneration: Pipeline['prepareGeneration'] = async ({summary, provider, signal}) => {
    const document = provider.storyDocument as Component;
    const previous = generations.get(document);
    const kind = (summary.classification as {kind: string}).kind;
    // The source coordinator owns initial loads and changes that also touch the script.
    if (kind !== 'asset-live-reload') {
      return {activate: () => ({sourceOwned: true}), rollback() {}, release() {}};
    }
    if (!previous || typeof provider.getFile !== 'function')
      throw new TypeError('The asset revision has no matching source generation');
    const files = new Map<string, Uint8Array>();
    const read = provider.getFile as (id: string, path: string) => Uint8Array;
    const assetBundle = await createDsl4EmbeddedAssetBundle(
      document,
      {
        manifest: provider.manifest,
        getFile(id, path) {
          const bytes = read(id, path);
          files.set(id + '\0' + path, bytes);
          return bytes;
        },
      },
      {maxFiles, maxTotalBytes, subtleCrypto: globalThis.crypto.subtle},
    );
    const replacement = Object.freeze({
      ...previous,
      assetBundle,
      getAssetFile(id: string, path: string) {
        const bytes = files.get(id + '\0' + path);
        if (!bytes) throw new TypeError('Missing asset in the active preview generation');
        return new Uint8Array(bytes);
      },
    });
    return {
      async activate({request}: {request: Readonly<Record<string, unknown>>}) {
        if (signal.aborted || generations.get(document) !== previous)
          throw new TypeError('The asset revision is stale');
        generations.set(document, replacement);
        await restartGeneration(request);
        return {actualAnchor: request.actualAnchor};
      },
      rollback() {
        if (generations.get(document) === replacement) generations.set(document, previous);
      },
      // An active session owns its immutable copy until the session releases it.
      release() {},
    };
  };
  return {
    structuralFingerprint,
    // The built-in authoring runner hosts both endpoints of this local protocol.
    negotiatedCapabilities: dsl4AssetReloadProtocolCapabilities,
    adapterOptions: {...inspectors, maxFiles, maxFileBytes: maxTotalBytes, maxTotalBytes},
    prepareGeneration,
    restartGeneration,
  };
}
