import {
  dsl4StoryUsesPoseCycles,
  dsl4PoseCycleRuntimeCapability,
  dsl4PoseCycleRuntimeCode,
  dsl4PoseCycleRuntimeMessage,
} from '../dsl4/pose-cycle.js';
import {
  dsl4StoryPresentationRuntimeCapability,
  dsl4StoryPresentationRuntimeCode,
  dsl4StoryPresentationRuntimeMessage,
  dsl4UsesSharedStoryPresentation,
} from '../dsl4/story-presentation-capability.js';
import {
  dsl4FirstNarrationStoryPath,
  dsl4NarrationRuntimeCapability,
} from '../dsl4/narration-capability.js';
import {dsl4ActionMacrosRuntimeCapability} from '../dsl4/action-macros.js';
import {dsl4RequiredTextInterpolationRuntimeCapability} from '../dsl4/text-interpolation.js';
import {
  dsl4FirstPresentationEffectStoryPath,
  dsl4HasPresentationEffectsRuntime,
  dsl4PresentationEffectsRuntimeCapability,
  dsl4HasRuntimeCapability,
} from '../dsl4/presentation-effects-gate.js';
import {
  createDsl4EmbeddedAssetBundle,
  Dsl4AssetBundleError,
} from '../dsl4/asset-bundle-descriptor.js';
import {
  createDsl4BinaryEntryAssetBundle,
  Dsl4BinaryEntryError,
} from '../dsl4/binary-entry-provider.js';
import {createDsl4BlockSourceGraph} from '../dsl4/block-source-export.js';
import {createDsl4RuntimeArtifactDescriptor} from '../dsl4/runtime-artifact-descriptor.js';
import {
  loadDsl4BinaryEntryRuntimeComponent,
  loadDsl4RuntimeComponent,
} from '../dsl4/runtime-artifact-loader.js';
import {
  createDsl4EmbeddedSourceDescriptor,
  Dsl4SourceDescriptorError,
} from '../dsl4/source-descriptor.js';
import type {Dsl4SourceFrontend} from '../dsl4/source-frontend.js';
import {Dsl4SourceGraphError, dsl4SourceGraphDefaultLimits} from '../dsl4/source-graph.js';
import {
  dsl4SourceDeclaresIncludes,
  dsl4SourceDeclaresMacros,
  dsl4SourceDeclaresLocalization,
} from '../dsl4/source-include-detection.js';
import {createDsl4SourceGraphFrontend} from '../dsl4/source-graph-frontend.js';
import {deepFreeze, dsl4RequiredTitleScreenRuntimeCapability} from '../dsl4/story-document.js';
import {
  dsl4InvalidatedRecognitionPreloadCapability,
  hasDsl4InvalidatedRecognitionMetadata,
  dsl4OptionalCameraRuntimeCapability,
  dsl4OptionalCameraRuntimeCode,
  dsl4OptionalCameraRuntimeMessage,
  isDsl4CameraOptional,
  dsl4PoseDimOthersRuntimeCapability,
  dsl4PoseDimOthersRuntimeCode,
  dsl4PoseDimOthersRuntimeMessage,
  usesDsl4PoseDimOthers,
} from '../dsl4/recognition-actions.js';
import type {Dsl4SubtleCrypto} from '../dsl4/subtle-crypto.js';
import {
  Dsl4BlockSourceError,
  extractDsl4BlockSourcesFromProject,
} from '../dsl4/turbowarp-yaml-json-block-source.js';
import {
  Dsl4AssetDistributionError,
  resolveDsl4AssetDistributionProfile,
  validateDsl4AssetDistributionConfig,
  validateDsl4AssetDistributionLock,
} from '../dsl4/asset-distribution-profile.js';
import {loadDsl4ExternalSource} from './dsl4-external-source-core.js';
import {loadDsl4LocalAssetSnapshot} from './dsl4-local-assets-core.js';
import {loadDsl4ProjectJson} from './dsl4-project-json-core.js';
import {loadDsl4BuildSourceGraph} from './dsl4-source-graph-core.js';
import {resolveDsl4BuildSourceLimits} from './dsl4-source-limits.js';
import {embedDsl4BinaryEntryRuntimeComponentInSb3} from './dsl4-binary-entry-sb3.js';
import {resolveDsl4BuildFeatureFlags} from './dsl4-build-feature-flags.js';
import {embedDsl4PackagedRuntimeComponentInSb3} from './dsl4-source.js';
import {Sb3BuilderError} from './errors.js';
import type {Dsl4FileSystem} from './file-system.js';
import {
  convertDsl4ProjectToCompiledProfile,
  type Dsl4DistributionProfile,
  dsl4DistributionProfiles,
} from './dsl4-compiled-profile.js';
import {decodeDsl4JavaScriptDataUrl} from './portable-bytes.js';
import type {Dsl4PathOperations} from './portable-path.js';
import {
  type Dsl4RuntimeBinding,
  dsl4PlaybackCapabilities,
  isDsl4RuntimeVersionPolicy,
  assertDsl4RuntimeCarrier,
  dsl4PlaybackExtensionId,
  dsl4RuntimeContractKey,
  parseDsl4RuntimeContract,
} from '../dsl4/runtime-contract.js';
import {readSb3, serializeSb3} from './sb3-core.js';
import {Dsl4CompiledStoryError} from '../dsl4/compiled-story-artifact.js';
import {
  createEmbeddedYamlSourceGraphRecord,
  bindDsl4LocalizedSource,
  graphDocumentId,
} from '../dsl4/embedded-yaml-source-graph.js';
import {readReference, encodeReference} from '@kubohiroya/turbowarp-document-source';
import {
  installEmbeddedYamlMarker,
  installEmbeddedYamlRootMarker,
} from '@kubohiroya/turbowarp-document-data/document-source';
import {
  dsl4EmbeddedYamlHatOpcode,
  dsl4BundledEmbeddedYamlHatOpcode,
  dsl4EmbeddedYamlRootOpcode,
  dsl4BundledEmbeddedYamlRootOpcode,
  kamishibaiEmbeddedYamlProviderId,
} from '../dsl4/embedded-yaml-identity.js';

export class Dsl4BuildError extends Sb3BuilderError {
  readonly diagnostics: Readonly<readonly unknown[]>;

  constructor(
    message: string,
    details: {
      stage: string;
      code: string;
      diagnostics?: readonly unknown[];
      cause?: unknown;
    },
  ) {
    super(message, details);
    this.name = 'Dsl4BuildError';
    this.diagnostics = deepFreeze(structuredClone(details.diagnostics ?? []));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown, name: string) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${name} must be a non-empty string`);
  }
  return value;
}

/**
 * The three producers that reach here do not share one diagnostic type yet: the source frontend
 * emits `Dsl4Diagnostic`, while the artifact descriptor and verifier emit a shape whose `range` may
 * be null. Only the code and the message are read, so this accepts the common surface until the two
 * shapes are unified.
 */
function failDiagnostics(
  diagnostics: readonly Readonly<{code?: string; message?: string}>[],
  stage: string,
): never {
  const first = diagnostics[0];
  throw new Dsl4BuildError(first?.message ?? 'DSL 4.0 build validation failed', {
    stage,
    code: first?.code ?? 'K4-BUILD-VALIDATION-001',
    diagnostics,
  });
}

async function loadDsl4BlockSourceFromSb3(
  baseSb3Bytes: Uint8Array,
  {
    maxSourceBytes,
    subtleCrypto,
  }: {maxSourceBytes: number; subtleCrypto?: Dsl4SubtleCrypto | undefined},
) {
  let blockSourceSet;
  try {
    const {project} = readSb3(baseSb3Bytes);
    blockSourceSet = extractDsl4BlockSourcesFromProject(project);
  } catch (error) {
    if (error instanceof Dsl4BlockSourceError) {
      throw new Dsl4BuildError(error.message, {
        stage: 'dsl4-block-source',
        code: error.code,
        cause: error,
      });
    }
    throw error;
  }
  const text = blockSourceSet.sources[blockSourceSet.entryPath];
  if (typeof text !== 'string') {
    throw new Dsl4BuildError('Root block DSL source is missing', {
      stage: 'dsl4-block-source',
      code: 'K4-BLOCK-SOURCE-MISSING-001',
    });
  }
  try {
    const descriptor = await createDsl4EmbeddedSourceDescriptor(text, {
      sourceId: blockSourceSet.entryPath,
      displayName: blockSourceSet.entryPath,
      maxSourceBytes,
      subtleCrypto,
    });
    return {
      manifest: {path: blockSourceSet.entryPath},
      descriptor,
      blockSourceSet,
    };
  } catch (error) {
    if (error instanceof Dsl4SourceDescriptorError) {
      throw new Dsl4BuildError(error.message, {
        stage: 'dsl4-block-source',
        code: error.code,
        cause: error,
      });
    }
    throw error;
  }
}

async function createDsl4VirtualBlockSourceGraph(
  blockSourceSet: Readonly<{
    entryPath: string;
    sources: Readonly<Record<string, string>>;
  }>,
  limits: Partial<{
    maxSourceFiles: number;
    maxSourceBytes: number;
    maxTotalSourceBytes: number;
    maxIncludeDepth: number;
  }>,
) {
  try {
    return await createDsl4BlockSourceGraph(blockSourceSet, limits);
  } catch (error) {
    if (error instanceof Dsl4SourceGraphError) {
      throw new Dsl4BuildError(error.message, {
        stage: 'dsl4-block-source-graph',
        code: error.code,
        cause: error,
      });
    }
    throw error;
  }
}

/** The frontend parse result this build reads, whether it came through the graph or a single source. */
interface Dsl4BuildParseResult {
  readonly ok: boolean;
  readonly canonicalSource: string;
  readonly usesActionMacros?: true;
  readonly storyDocument: Readonly<Record<string, unknown>> & {
    readonly sourceOrigins?: unknown;
  };
  readonly diagnostics: readonly Readonly<{
    code?: string;
    message?: string;
  }>[];
}

/**
 * Build one DSL 4.0 runtime component in memory.
 *
 * Everything the build reads goes through `fileSystem` (or `readSource` and `readAssetFile`) and
 * `path`, so this module runs in a browser as well. Node callers use `dsl4-build.js`, which passes
 * `node:fs/promises` and `node:path` when the caller gives neither.
 */
export async function buildDsl4RuntimeComponent(options: {
  baseSb3Bytes: Uint8Array;
  projectRoot: string;
  sourceManifest?: unknown;
  sourceFrontend: Dsl4SourceFrontend;
  controlProfile: string;
  channel: 'bundled' | 'unbundled';
  runtimeBinding?: Dsl4RuntimeBinding;
  runtimeVersion?: string;
  maxSourceBytes: number;
  maxAssetFileBytes: number;
  maxAssetFiles: number;
  maxTotalAssetBytes: number;
  featureFlags?: unknown;
  maxSourceFiles?: number;
  maxTotalSourceBytes?: number;
  maxIncludeDepth?: number;
  historyNavigationAvailable?: boolean;
  replaceExisting?: boolean;
  subtleCrypto?: Dsl4SubtleCrypto | undefined;
  fileSystem?: Dsl4FileSystem | undefined;
  /** Path operations for `projectRoot` and the files below it; POSIX when omitted. */
  path?: Dsl4PathOperations | undefined;
  readSource?: ((filePath: string, limit: number) => Promise<Uint8Array>) | undefined;
  readAssetFile?: ((filePath: string, limit: number) => Promise<Uint8Array>) | undefined;
  assetConfig?: string;
  assetLock?: string;
  assetProfile?: string;
  maxAssetConfigBytes?: number;
  maxAssetLockBytes?: number;
  runtimeExtensionSource?: string;
  /** Internal: the loopback browser runs its own opt-in runtime rather than the packaged runner. */
  localPreviewRuntime?: boolean;
  /**
   * PoseNet model data to store with the work: a descriptor, or a function that picks one once the
   * asset profile is known (`network: 'forbidden'` builds must embed the model data).
   */
  poseNetBundle?: unknown | ((context: {network: 'allowed' | 'forbidden'}) => Promise<unknown>);
  /**
   * The Teachable Machine runtime to store with the work, or a function that picks it once the
   * asset profile is known. Only a `network: 'forbidden'` build carries it; other works load the
   * runtime from the Kamishibai site.
   */
  tmRuntime?: unknown | ((context: {network: 'allowed' | 'forbidden'}) => Promise<unknown>);
  /** `source` (default) keeps the YAML; `compiled` stores only the validated Story IR. */
  distributionProfile?: Dsl4DistributionProfile;
  /** Opt-in raw file storage for local embedded-document editing; never synthesizes legacy originals. */
  embeddedSourceDocuments?: boolean;
  /**
   * Declare the work finished. Until an author seals it, a half-finished work keeps its unpinned
   * remote sources open so an opener can complete it; sealing fixes them and makes a later change
   * an error. Sources the author pinned with `integrity` are fixed either way.
   */
  sealAssetSources?: boolean;
}) {
  if (!isRecord(options)) throw new TypeError('DSL 4.0 build options are required');
  const {
    baseSb3Bytes,
    projectRoot,
    sourceManifest,
    sourceFrontend,
    controlProfile,
    channel,
    maxSourceBytes,
    maxAssetFileBytes,
    maxAssetFiles,
    maxTotalAssetBytes,
    featureFlags: inputFeatureFlags = {},
    maxSourceFiles,
    maxTotalSourceBytes,
    maxIncludeDepth,
    historyNavigationAvailable = false,
    replaceExisting = false,
    subtleCrypto = globalThis.crypto?.subtle,
    fileSystem,
    path,
    readSource,
    readAssetFile,
    assetConfig,
    assetLock,
    assetProfile,
    maxAssetConfigBytes,
    maxAssetLockBytes,
    runtimeExtensionSource,
    runtimeBinding = 'embedded',
    runtimeVersion,
    localPreviewRuntime = false,
    poseNetBundle,
    tmRuntime,
    distributionProfile = 'source',
    sealAssetSources = false,
    embeddedSourceDocuments = false,
  } = options;
  if (typeof embeddedSourceDocuments !== 'boolean')
    throw new TypeError('embeddedSourceDocuments must be boolean');
  if (embeddedSourceDocuments && distributionProfile !== 'source')
    throw new TypeError('Embedded source documents require the source distribution profile.');
  if (!dsl4DistributionProfiles.includes(distributionProfile)) {
    throw new TypeError(`distributionProfile must be ${dsl4DistributionProfiles.join(' or ')}`);
  }
  if (!(baseSb3Bytes instanceof Uint8Array)) {
    throw new TypeError('baseSb3Bytes must be a Buffer or Uint8Array');
  }
  if (!sourceFrontend || typeof sourceFrontend.parse !== 'function') {
    throw new TypeError('sourceFrontend must provide parse');
  }
  nonEmptyString(controlProfile, 'controlProfile');
  nonEmptyString(channel, 'channel');
  if (
    (runtimeBinding !== 'embedded' && runtimeBinding !== 'remote-cacheable') ||
    (runtimeVersion !== undefined &&
      (runtimeBinding !== 'remote-cacheable' || !isDsl4RuntimeVersionPolicy(runtimeVersion))) ||
    (runtimeBinding === 'remote-cacheable' && (channel !== 'bundled' || localPreviewRuntime))
  ) {
    throw new Dsl4BuildError(
      'Remote runtime binding requires the bundled channel and a remote-cacheable version policy.',
      {
        stage: 'dsl4-runtime-binding',
        code: 'K4-RUNTIME-BINDING-001',
      },
    );
  }
  const buildFeatureFlags = resolveDsl4BuildFeatureFlags(inputFeatureFlags);
  const featureFlags = embeddedSourceDocuments
    ? Object.freeze({...buildFeatureFlags.runtimeFeatureFlags, dsl4Runtime: true})
    : buildFeatureFlags.runtimeFeatureFlags;
  const usesBlockSource = sourceManifest === undefined || sourceManifest === null;
  if (embeddedSourceDocuments && usesBlockSource)
    throw new TypeError(
      'Original source files are required; legacy block sources do not retain them.',
    );
  // Every entry is read under the per-file limit; the graph limits apply once it names others.
  const maxSourceFileBytes = resolveDsl4BuildSourceLimits({
    sourceIncludesEnabled: false,
    maxSourceBytes,
  }).maxSourceFileBytes;

  // Preserve editable macro definitions and language tracks only for stories that use them.
  const captureMacros =
    !usesBlockSource && distributionProfile === 'source' && featureFlags.dsl4ActionMacros;
  const allowLocalizedGraph = !usesBlockSource && featureFlags.dsl4LocalizedStory;
  let blockSourceSet = null;
  const source = usesBlockSource
    ? await loadDsl4BlockSourceFromSb3(baseSb3Bytes, {
        maxSourceBytes: maxSourceFileBytes,
        subtleCrypto,
      })
    : await loadDsl4ExternalSource(projectRoot, sourceManifest, {
        maxSourceBytes: maxSourceFileBytes,
        subtleCrypto,
        fileSystem,
        path,
        preserveOriginalSource:
          embeddedSourceDocuments || allowLocalizedGraph || captureMacros || localPreviewRuntime,
        ...(readSource === undefined ? {} : {readSource}),
      });
  if (usesBlockSource) {
    blockSourceSet = (
      source as {
        blockSourceSet: Readonly<{
          entryPath: string;
          sources: Readonly<Record<string, string>>;
        }>;
      }
    ).blockSourceSet;
  }
  // A source that declares `include` is composed with what it names; any other source is built on
  // its own, so its packaged text stays the authored text. Block sources and embedded source
  // documents are always read as a graph.
  const declaresLocalization = dsl4SourceDeclaresLocalization(source.descriptor.text);
  const retainSourceGraph =
    embeddedSourceDocuments ||
    ((allowLocalizedGraph || localPreviewRuntime) && declaresLocalization);
  const sourceGraphEnabled =
    usesBlockSource ||
    retainSourceGraph ||
    declaresLocalization ||
    dsl4SourceDeclaresIncludes(source.descriptor.text) ||
    (captureMacros && dsl4SourceDeclaresMacros(source.descriptor.text));
  const sourceLimits = resolveDsl4BuildSourceLimits({
    sourceIncludesEnabled: sourceGraphEnabled,
    maxSourceBytes,
    maxTotalSourceBytes:
      maxTotalSourceBytes ??
      (sourceGraphEnabled
        ? Math.max(maxSourceFileBytes, dsl4SourceGraphDefaultLimits.maxTotalSourceBytes)
        : undefined),
  });
  let parsed: Dsl4BuildParseResult;
  let sourceDescriptor = source.descriptor;
  let sourceDocuments: Awaited<ReturnType<typeof createEmbeddedYamlSourceGraphRecord>> | undefined;
  if (sourceGraphEnabled) {
    const graphLimits = {
      maxSourceBytes: sourceLimits.maxSourceFileBytes,
      maxTotalSourceBytes: sourceLimits.maxSourceGraphBytes,
      ...(maxSourceFiles === undefined ? {} : {maxSourceFiles}),
      ...(maxIncludeDepth === undefined ? {} : {maxIncludeDepth}),
    };
    const sourceGraph = blockSourceSet
      ? await createDsl4VirtualBlockSourceGraph(blockSourceSet, graphLimits)
      : await loadDsl4BuildSourceGraph(projectRoot, source, {
          limits: graphLimits,
          preserveOriginalSources: retainSourceGraph || captureMacros,
          localizedStoryEnabled: featureFlags.dsl4LocalizedStory,
          fileSystem,
          path,
          readSource,
        });
    const graphFrontend = createDsl4SourceGraphFrontend(sourceFrontend);
    parsed = graphFrontend.parse(sourceGraph, {
      project: readSb3(baseSb3Bytes).project,
      featureFlags,
      sourceId: source.descriptor.sourceId,
      maxComposedSourceBytes: sourceLimits.maxComposedSourceBytes,
    }) as unknown as Dsl4BuildParseResult;
    if (retainSourceGraph || (captureMacros && parsed.ok && parsed.usesActionMacros)) {
      const originals = 'originalSources' in sourceGraph ? sourceGraph.originalSources : undefined;
      if (!originals) throw new TypeError('The build did not capture the original source files.');
      sourceDocuments = await createEmbeddedYamlSourceGraphRecord(
        {
          entryPath: sourceGraph.entryPath,
          sources: originals as Readonly<Record<string, string>>,
        },
        {subtleCrypto, localizedStoryEnabled: featureFlags.dsl4LocalizedStory},
      );
    }
    if (parsed.ok) {
      try {
        sourceDescriptor = await createDsl4EmbeddedSourceDescriptor(
          bindDsl4LocalizedSource(parsed.canonicalSource, parsed.storyDocument, sourceDocuments),
          {
            sourceId: source.descriptor.sourceId,
            displayName: source.descriptor.displayName,
            maxSourceBytes: sourceLimits.maxPackagedSourceBytes,
            ...(source.descriptor.cacheIdentity
              ? {cacheIdentity: source.descriptor.cacheIdentity}
              : {}),
            ...(parsed.storyDocument.sourceOrigins
              ? {sourceOrigins: parsed.storyDocument.sourceOrigins}
              : {}),
            subtleCrypto,
          },
        );
      } catch (error) {
        if (error instanceof Dsl4SourceDescriptorError) {
          throw new Dsl4BuildError(error.message, {
            stage: 'dsl4-source-compose',
            code: error.code,
            cause: error,
          });
        }
        throw error;
      }
    }
  } else {
    parsed = sourceFrontend.parse(source.descriptor.text, {
      project: readSb3(baseSb3Bytes).project,
      sourceId: source.descriptor.sourceId,
    }) as unknown as Dsl4BuildParseResult;
  }
  if (!parsed.ok) failDiagnostics(parsed.diagnostics, 'dsl4-parse');
  // A story that parses can still be close to a source limit: hand those warnings to the caller.
  const warnings = deepFreeze(structuredClone([...parsed.diagnostics]));
  let storyDocument = parsed.storyDocument;
  const needsPoseCycles = dsl4StoryUsesPoseCycles(storyDocument);
  if (needsPoseCycles && !featureFlags.dsl4PoseCycles) {
    throw new Dsl4BuildError('Pose cycles are disabled by the dsl4PoseCycles feature flag.', {
      stage: 'dsl4-runtime-capability',
      code: 'K4-POSE-CYCLE-FLAG-001',
    });
  }
  let usesLabels = false;
  let usesPoseGuides = false;
  if (storyDocument.localization) {
    const base = readSb3(baseSb3Bytes).project;
    const extensionId =
      channel === 'bundled' ? 'kubohiroyakamishibai4' : 'kubohiroyakamishibairuntime4';
    const url = isRecord(base.extensionURLs) ? base.extensionURLs[extensionId] : undefined;
    const baseRuntime = decodeDsl4JavaScriptDataUrl(url) ?? '';
    const capable = (runtimeExtensionSource ?? baseRuntime).includes(
      '// Kamishibai capabilities: localized-story-v1',
    );
    const tracks = isRecord(storyDocument.localization)
      ? storyDocument.localization.tracks
      : undefined;
    usesLabels =
      isRecord(tracks) &&
      Object.values(tracks).some(
        (track) =>
          isRecord(track) && isRecord(track.labels) && Object.keys(track.labels).length > 0,
      );
    const supportsLabels = (runtimeExtensionSource ?? baseRuntime).includes(
      '// Kamishibai capabilities: localized-labels-v1',
    );
    usesPoseGuides =
      isRecord(tracks) &&
      Object.values(tracks).some(
        (track) =>
          isRecord(track) && isRecord(track.poseGuides) && Object.keys(track.poseGuides).length > 0,
      );
    const supportsPoseGuides = (runtimeExtensionSource ?? baseRuntime).includes(
      '// Kamishibai capabilities: localized-pose-guides-v1',
    );
    if (
      !sourceDocuments ||
      !featureFlags.dsl4LocalizedStory ||
      (!localPreviewRuntime &&
        (!capable || (usesLabels && !supportsLabels) || (usesPoseGuides && !supportsPoseGuides)))
    ) {
      throw new Dsl4BuildError(
        'Localized playback requires embedded language documents and a matching opt-in runtime.',
        {stage: 'dsl4-runtime-capability', code: 'K4-LOCALIZATION-RUNTIME'},
      );
    }
  }
  const needsSharedPresentation = dsl4UsesSharedStoryPresentation(storyDocument);
  const needsNarration = dsl4FirstNarrationStoryPath(storyDocument) !== null;
  const needsPresentationEffects = dsl4FirstPresentationEffectStoryPath(storyDocument) !== null;
  const textInterpolationCapability = dsl4RequiredTextInterpolationRuntimeCapability(storyDocument);
  const titleScreenCapability = dsl4RequiredTitleScreenRuntimeCapability(storyDocument.titleScreen);
  const needsOptionalCamera = isDsl4CameraOptional(storyDocument);
  const needsPoseDimOthers = usesDsl4PoseDimOthers(storyDocument);
  const needsMacroSource = parsed.usesActionMacros && distributionProfile === 'source';
  if (
    (needsPoseCycles ||
      needsSharedPresentation ||
      needsNarration ||
      needsPresentationEffects ||
      textInterpolationCapability ||
      titleScreenCapability ||
      needsOptionalCamera ||
      needsPoseDimOthers ||
      needsMacroSource) &&
    !localPreviewRuntime
  ) {
    const project = readSb3(baseSb3Bytes).project;
    const runtimeUrl = isRecord(project.extensionURLs)
      ? project.extensionURLs[
          channel === 'bundled' ? 'kubohiroyakamishibai4' : 'kubohiroyakamishibairuntime4'
        ]
      : undefined;
    if (
      needsPoseCycles &&
      !dsl4HasRuntimeCapability(runtimeExtensionSource, runtimeUrl, dsl4PoseCycleRuntimeCapability)
    ) {
      throw new Dsl4BuildError(dsl4PoseCycleRuntimeMessage, {
        stage: 'dsl4-runtime-capability',
        code: dsl4PoseCycleRuntimeCode,
      });
    }
    if (
      needsSharedPresentation &&
      !dsl4HasRuntimeCapability(
        runtimeExtensionSource,
        runtimeUrl,
        dsl4StoryPresentationRuntimeCapability,
      )
    ) {
      throw new Dsl4BuildError(dsl4StoryPresentationRuntimeMessage, {
        stage: 'dsl4-runtime-capability',
        code: dsl4StoryPresentationRuntimeCode,
      });
    }
    if (
      needsNarration &&
      !dsl4HasRuntimeCapability(runtimeExtensionSource, runtimeUrl, dsl4NarrationRuntimeCapability)
    ) {
      throw new Dsl4BuildError('Narration requires a compatible Kamishibai playback runtime.', {
        stage: 'dsl4-runtime-capability',
        code: 'K4-NARRATION-RUNTIME-001',
      });
    }
    if (
      needsMacroSource &&
      !dsl4HasRuntimeCapability(
        runtimeExtensionSource,
        runtimeUrl,
        dsl4ActionMacrosRuntimeCapability,
      )
    ) {
      throw new Dsl4BuildError(
        'Source playback of action macros requires an opt-in runtime. Use --distribution-profile compiled with a Standard runtime.',
        {stage: 'dsl4-runtime-capability', code: 'K4-MACRO-RUNTIME-001'},
      );
    }
    if (
      needsPresentationEffects &&
      !dsl4HasPresentationEffectsRuntime(runtimeExtensionSource, runtimeUrl)
    ) {
      throw new Dsl4BuildError(
        'Actor animation and presentation effects require a current Kamishibai playback runtime.',
        {stage: 'dsl4-runtime-capability', code: 'K4-PRESENTATION-EFFECTS-RUNTIME-001'},
      );
    }
    if (
      textInterpolationCapability &&
      !dsl4HasRuntimeCapability(runtimeExtensionSource, runtimeUrl, textInterpolationCapability)
    ) {
      throw new Dsl4BuildError(
        'Text interpolation requires a current Kamishibai playback runtime.',
        {stage: 'dsl4-runtime-capability', code: 'K4-TEXT-INTERPOLATION-RUNTIME-001'},
      );
    }
    if (
      needsOptionalCamera &&
      !dsl4HasRuntimeCapability(
        runtimeExtensionSource,
        runtimeUrl,
        dsl4OptionalCameraRuntimeCapability,
      )
    ) {
      throw new Dsl4BuildError(dsl4OptionalCameraRuntimeMessage, {
        stage: 'dsl4-runtime-capability',
        code: dsl4OptionalCameraRuntimeCode,
      });
    }
    if (
      needsPoseDimOthers &&
      !dsl4HasRuntimeCapability(
        runtimeExtensionSource,
        runtimeUrl,
        dsl4PoseDimOthersRuntimeCapability,
      )
    ) {
      throw new Dsl4BuildError(dsl4PoseDimOthersRuntimeMessage, {
        stage: 'dsl4-runtime-capability',
        code: dsl4PoseDimOthersRuntimeCode,
      });
    }
    if (
      titleScreenCapability &&
      !dsl4HasRuntimeCapability(runtimeExtensionSource, runtimeUrl, titleScreenCapability)
    ) {
      throw new Dsl4BuildError('Story title information requires a current Kamishibai runtime.', {
        stage: 'dsl4-runtime-capability',
        code: 'K4-TITLE-SCREEN-RUNTIME-001',
      });
    }
  }

  if (sealAssetSources) {
    storyDocument = {
      ...storyDocument,
      metadata: {
        ...(isRecord(storyDocument.metadata) ? storyDocument.metadata : {}),
        sealedAssetSources: true,
      },
    } as typeof storyDocument;
  }
  const needsNarrativeControl =
    isRecord(storyDocument.metadata) && storyDocument.metadata.narrativeControl === true;
  if (needsNarrativeControl) {
    const base = readSb3(baseSb3Bytes).project;
    const urls = isRecord(base.extensionURLs) ? Object.values(base.extensionURLs) : [];
    const marker = '// Kamishibai capabilities: narrative-control-v1';
    const capable =
      runtimeExtensionSource?.includes(marker) ||
      urls.some((url) => decodeDsl4JavaScriptDataUrl(url)?.includes(marker));
    if (!featureFlags.dsl4NarrativeControl || !capable)
      throw new Dsl4BuildError(
        'Narrative controls require the explicit feature flag and a matching development runtime bundle.',
        {stage: 'dsl4-runtime-capability', code: 'K4-NARRATIVE-RUNTIME-001'},
      );
  }
  const needsInvalidateSource =
    isRecord(storyDocument.metadata) && storyDocument.metadata.invalidateSource === true;
  if (needsInvalidateSource) {
    const project = readSb3(baseSb3Bytes).project;
    const marker = '// Kamishibai capabilities: invalidate-source-v1';
    const urls = isRecord(project.extensionURLs) ? Object.values(project.extensionURLs) : [];
    if (
      !runtimeExtensionSource?.includes(marker) &&
      !urls.some((url) => decodeDsl4JavaScriptDataUrl(url)?.includes(marker))
    )
      throw new Dsl4BuildError('Invalidation sections require a matching source parser runtime.', {
        stage: 'dsl4-runtime-capability',
        code: 'K4-INVALIDATE-RUNTIME-001',
      });
  }
  const needsInvalidatedRecognition = hasDsl4InvalidatedRecognitionMetadata(storyDocument);
  if (needsInvalidatedRecognition) {
    const project = readSb3(baseSb3Bytes).project;
    const urls = isRecord(project.extensionURLs) ? Object.values(project.extensionURLs) : [];
    const capable =
      runtimeExtensionSource !== undefined
        ? runtimeExtensionSource.includes(dsl4InvalidatedRecognitionPreloadCapability)
        : urls.some((url) =>
            decodeDsl4JavaScriptDataUrl(url)?.includes(dsl4InvalidatedRecognitionPreloadCapability),
          );
    if (!capable)
      throw new Dsl4BuildError(
        'Invalidated recognition requires a runtime that suppresses model preloading.',
        {
          stage: 'dsl4-runtime-capability',
          code: 'K4-INVALIDATE-PRELOAD-RUNTIME-001',
        },
      );
  }
  let assetDistribution;
  if (assetConfig !== undefined || assetLock !== undefined || assetProfile !== undefined) {
    if (
      typeof assetConfig !== 'string' ||
      typeof assetLock !== 'string' ||
      typeof assetProfile !== 'string'
    ) {
      throw new TypeError('assetConfig, assetLock, and assetProfile must be provided together');
    }
    if (maxAssetConfigBytes === undefined || maxAssetLockBytes === undefined) {
      throw new TypeError(
        'maxAssetConfigBytes and maxAssetLockBytes are required with asset distribution',
      );
    }
    try {
      const [configInput, lockInput] = await Promise.all([
        loadDsl4ProjectJson({
          projectRoot,
          inputPath: assetConfig,
          maxBytes: maxAssetConfigBytes,
          label: 'asset distribution config',
          code: 'K4-ASSET-PROFILE-001',
          fileSystem,
          path,
        }),
        loadDsl4ProjectJson({
          projectRoot,
          inputPath: assetLock,
          maxBytes: maxAssetLockBytes,
          label: 'asset distribution lock',
          code: 'K4-ASSET-LOCK-001',
          fileSystem,
          path,
        }),
      ]);
      assetDistribution = resolveDsl4AssetDistributionProfile(
        storyDocument,
        validateDsl4AssetDistributionConfig(configInput),
        validateDsl4AssetDistributionLock(lockInput),
        assetProfile,
      );
      storyDocument = assetDistribution.storyDocument;
    } catch (error) {
      if (error instanceof Dsl4AssetDistributionError) {
        throw new Dsl4BuildError(error.message, {
          stage: 'dsl4-asset-distribution',
          code: error.code,
          cause: error,
        });
      }
      throw error;
    }
  }

  const resolvedPoseNetBundle =
    typeof poseNetBundle === 'function'
      ? await (poseNetBundle as (context: {network: 'allowed' | 'forbidden'}) => Promise<unknown>)({
          network: assetDistribution?.network ?? 'allowed',
        })
      : poseNetBundle;
  const resolvedTMRuntime =
    typeof tmRuntime === 'function'
      ? await (tmRuntime as (context: {network: 'allowed' | 'forbidden'}) => Promise<unknown>)({
          network: assetDistribution?.network ?? 'allowed',
        })
      : tmRuntime;

  const snapshot = await loadDsl4LocalAssetSnapshot(projectRoot, storyDocument, {
    maxFileBytes: maxAssetFileBytes,
    maxFiles: maxAssetFiles,
    maxTotalBytes: maxTotalAssetBytes,
    subtleCrypto,
    fileSystem,
    path,
    readFile: readAssetFile,
  });
  let assetBundle;
  try {
    assetBundle = buildFeatureFlags.dsl4RootBinaryEntryPackaging
      ? await createDsl4BinaryEntryAssetBundle(storyDocument, snapshot, {
          maxFiles: maxAssetFiles,
          maxFileBytes: maxAssetFileBytes,
          maxTotalBytes: maxTotalAssetBytes,
          subtleCrypto,
        })
      : await createDsl4EmbeddedAssetBundle(storyDocument, snapshot, {
          maxFiles: maxAssetFiles,
          maxTotalBytes: maxTotalAssetBytes,
          subtleCrypto,
        });
  } catch (error) {
    if (
      error instanceof Dsl4AssetBundleError ||
      error instanceof Dsl4BinaryEntryError ||
      error instanceof Dsl4SourceDescriptorError
    ) {
      throw new Dsl4BuildError(error.message, {
        stage: 'dsl4-asset-bundle',
        code: error.code,
        cause: error,
      });
    }
    throw error;
  }

  const artifactResult = await createDsl4RuntimeArtifactDescriptor(
    storyDocument,
    sourceDescriptor,
    controlProfile,
    {
      maxSourceBytes: sourceLimits.maxPackagedSourceBytes,
      historyNavigationAvailable,
      subtleCrypto,
    },
  );
  if (!artifactResult.ok) failDiagnostics(artifactResult.diagnostics, 'dsl4-artifact');
  const artifactSuccess = artifactResult as unknown as {
    artifact: Readonly<Record<string, unknown>>;
  };
  const runtimeArtifact = artifactSuccess.artifact;
  const componentOptions = {
    channel,
    maxSourceBytes: sourceLimits.maxPackagedSourceBytes,
    maxAssetFiles,
    maxTotalAssetBytes,
    historyNavigationAvailable,
    replaceExisting,
    subtleCrypto,
    ...(assetDistribution === undefined ? {} : {assetDistribution}),
    ...(runtimeExtensionSource === undefined ? {} : {runtimeExtensionSource}),
    ...(resolvedPoseNetBundle === undefined ? {} : {poseNetBundle: resolvedPoseNetBundle}),
    ...(resolvedTMRuntime === undefined ? {} : {tmRuntime: resolvedTMRuntime}),
  };
  let embedded = buildFeatureFlags.dsl4RootBinaryEntryPackaging
    ? await embedDsl4BinaryEntryRuntimeComponentInSb3(
        baseSb3Bytes,
        storyDocument,
        sourceDescriptor,
        runtimeArtifact,
        assetBundle as Awaited<ReturnType<typeof createDsl4BinaryEntryAssetBundle>>,
        {...componentOptions, maxAssetFileBytes},
      )
    : await embedDsl4PackagedRuntimeComponentInSb3(
        baseSb3Bytes,
        storyDocument,
        sourceDescriptor,
        runtimeArtifact,
        assetBundle,
        componentOptions,
      );

  if (sourceDocuments) {
    const project = structuredClone(embedded.project) as Record<string, unknown>;
    const storage = project.extensionStorage as Record<string, unknown>;
    const component =
      channel === 'unbundled'
        ? (storage.kubohiroyakamishibairuntime4 as Record<string, unknown>)
        : ((
            (storage.kubohiroyakamishibai4 as Record<string, unknown>).components as Record<
              string,
              unknown
            >
          ).kubohiroyakamishibairuntime4 as Record<string, unknown>);
    component.sourceDocuments = sourceDocuments;
    const entryReference = {
      providerId: kamishibaiEmbeddedYamlProviderId,
      documentId: graphDocumentId(sourceDocuments, sourceDocuments.entryPath),
    };
    // The base embedder creates a single-file marker; retain its identity when adopting a graph.
    for (const target of Array.isArray(project.targets) ? project.targets : []) {
      if (!isRecord(target) || !isRecord(target.blocks)) continue;
      for (const block of Object.values(target.blocks)) {
        if (
          !isRecord(block) ||
          ![dsl4EmbeddedYamlHatOpcode, dsl4BundledEmbeddedYamlHatOpcode].includes(
            String(block.opcode),
          )
        )
          continue;
        const reference = readReference(block, {blocks: target.blocks});
        if (
          reference.providerId !== kamishibaiEmbeddedYamlProviderId ||
          reference.documentId !== 'story'
        )
          continue;
        if (block.next !== null)
          throw new TypeError(
            'An existing document body must be reflected before adopting raw source files',
          );
        block.fields = {DOCUMENT: [encodeReference(entryReference), null]};
        block.inputs = {};
      }
    }
    installEmbeddedYamlRootMarker(project, {
      opcode:
        channel === 'unbundled' ? dsl4EmbeddedYamlRootOpcode : dsl4BundledEmbeddedYamlRootOpcode,
      version: '4.0',
      reference: entryReference,
      x: 40,
      y: -120,
    });
    for (const [index, sourcePath] of Object.keys(sourceDocuments.files).entries()) {
      installEmbeddedYamlMarker(project, {
        opcode:
          channel === 'unbundled' ? dsl4EmbeddedYamlHatOpcode : dsl4BundledEmbeddedYamlHatOpcode,
        reference: {
          providerId: kamishibaiEmbeddedYamlProviderId,
          documentId: graphDocumentId(sourceDocuments, sourcePath),
        },
        x: 40 + index * 360,
        y: 40,
      });
    }
    const {archive} = readSb3(embedded.bytes);
    embedded = {...embedded, project, bytes: serializeSb3(archive, project)};
  }

  const loadComponent = buildFeatureFlags.dsl4RootBinaryEntryPackaging
    ? loadDsl4BinaryEntryRuntimeComponent
    : loadDsl4RuntimeComponent;
  const loadOptions = {
    maxSourceBytes: sourceLimits.maxPackagedSourceBytes,
    maxAssetFiles,
    maxAssetFileBytes,
    maxTotalAssetBytes,
    historyNavigationAvailable,
    localizedStoryEnabled: featureFlags.dsl4LocalizedStory,
    subtleCrypto,
  };
  const verified = await loadComponent(embedded.project, sourceFrontend, loadOptions);
  if (!verified.ok) failDiagnostics(verified.diagnostics, 'dsl4-verify');
  // Derive requirements from the same story predicates as the embedded capability checks.
  // Strip the implementation only after validating the original component.
  function detachRuntime(project: Record<string, unknown>, archive: Record<string, Uint8Array>) {
    const urls = project.extensionURLs;
    if (
      !isRecord(urls) ||
      typeof urls[dsl4PlaybackExtensionId] !== 'string' ||
      Object.hasOwn(project, dsl4RuntimeContractKey)
    ) {
      throw new Dsl4BuildError('Expected a Standard bundled DSL 4.0 base with one runtime URL.', {
        stage: 'dsl4-runtime-binding',
        code: 'K4-RUNTIME-BINDING-002',
      });
    }
    const requirements = [
      ...dsl4PlaybackCapabilities,
      needsPoseCycles && dsl4PoseCycleRuntimeCapability,
      needsSharedPresentation && dsl4StoryPresentationRuntimeCapability,
      needsNarration && dsl4NarrationRuntimeCapability,
      needsPresentationEffects && dsl4PresentationEffectsRuntimeCapability,
      textInterpolationCapability,
      titleScreenCapability,
      needsOptionalCamera && dsl4OptionalCameraRuntimeCapability,
      needsPoseDimOthers && dsl4PoseDimOthersRuntimeCapability,
      needsMacroSource && dsl4ActionMacrosRuntimeCapability,
      storyDocument.localization && 'localized-story-v1',
      usesLabels && 'localized-labels-v1',
      usesPoseGuides && 'localized-pose-guides-v1',
      needsNarrativeControl && 'narrative-control-v1',
      needsInvalidateSource && 'invalidate-source-v1',
      needsInvalidatedRecognition && dsl4InvalidatedRecognitionPreloadCapability,
    ]
      .filter((name): name is string => typeof name === 'string')
      .map((name) => name.replace('// Kamishibai capabilities: ', ''));
    delete urls[dsl4PlaybackExtensionId];
    assertDsl4RuntimeCarrier(project, Object.keys(archive));
    project[dsl4RuntimeContractKey] = parseDsl4RuntimeContract({
      schemaVersion: 1,
      dsl: '4.0',
      extensionId: dsl4PlaybackExtensionId,
      binding: runtimeBinding,
      version: runtimeVersion ?? 'latest-compatible',
      requiredCapabilities: requirements,
    });
  }
  if (distributionProfile === 'source') {
    if (runtimeBinding === 'remote-cacheable') {
      const {archive, project} = readSb3(embedded.bytes);
      detachRuntime(project, archive);
      embedded = {...embedded, project, bytes: serializeSb3(archive, project)};
    }
    return Object.freeze({
      bytes: embedded.bytes,
      project: deepFreeze(embedded.project),
      runtimeComponent: verified,
      warnings,
    });
  }
  // Compile only what the source build already verified, then verify the compiled form again.
  const {archive} = readSb3(embedded.bytes);
  const compiledProject = structuredClone(embedded.project) as Record<string, unknown>;
  try {
    await convertDsl4ProjectToCompiledProfile(compiledProject, {
      sourceFrontend,
      maxSourceBytes: sourceLimits.maxPackagedSourceBytes,
      localizedStoryEnabled: featureFlags.dsl4LocalizedStory,
      historyNavigationAvailable,
      subtleCrypto,
    });
  } catch (error) {
    if (error instanceof Dsl4CompiledStoryError || error instanceof Dsl4SourceDescriptorError) {
      throw new Dsl4BuildError(error.message, {
        stage: 'dsl4-compile',
        code: error.code,
        cause: error,
      });
    }
    throw error;
  }
  const compiledComponent = await loadComponent(compiledProject, sourceFrontend, loadOptions);
  if (!compiledComponent.ok) failDiagnostics(compiledComponent.diagnostics, 'dsl4-compile');
  if (runtimeBinding === 'remote-cacheable') detachRuntime(compiledProject, archive);
  return Object.freeze({
    bytes: serializeSb3(archive, compiledProject),
    project: deepFreeze(compiledProject),
    runtimeComponent: compiledComponent,
    warnings,
  });
}
