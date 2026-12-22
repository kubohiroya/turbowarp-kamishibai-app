import {
  dsl4StoryUsesPoseCycles,
  dsl4PoseCycleRuntimeCapability,
  dsl4PoseCycleRuntimeCode,
  dsl4PoseCycleRuntimeMessage,
} from '../dsl4/pose-cycle.js';
import {installDsl4AppScreenBackdrops} from '../dsl4/app-screen-backdrops.js';
import {
  dsl4StoryPresentationRuntimeCapability,
  dsl4StoryPresentationRuntimeCode,
  dsl4StoryPresentationRuntimeMessage,
  dsl4UsesSharedStoryPresentation,
} from '../dsl4/story-presentation-capability.js';
import {
  dsl4AuthoringBlockName,
  dsl4SettingsActorsRuntimeCapability,
  dsl4UnifiedDeclarationsRuntimeCapability,
  isDsl4ConfigBlockSourceHat,
  isDsl4LabeledBlockSourceHat,
} from '../dsl4/block-source-shared.js';
import {
  dsl4RequiredTextInterpolationRuntimeCapability,
  dsl4TextFormattingBlocksRuntimeCapability,
  dsl4TextFormattingRuntimeCapability,
} from '../dsl4/text-interpolation.js';
import {
  dsl4StoryAssignsExpression,
  dsl4VariableExpressionRuntimeCapability,
} from '../dsl4/core-action-block-codec.js';
import {
  dsl4FirstPresentationEffectStoryPath,
  dsl4HasPresentationEffectsRuntime,
  dsl4HasRuntimeCapability,
} from '../dsl4/presentation-effects-gate.js';
import {
  dsl4FirstNarrationStoryPath,
  dsl4NarrationRuntimeCapability,
} from '../dsl4/narration-capability.js';
import {readDsl4SectionAuthoringState} from '../dsl4/block-source-section-state.js';
import type {Dsl4SectionAuthoringState} from '../dsl4/block-source-section-state.js';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {parse} from 'yaml';
import {readSb3} from './sb3.js';
import {definitionRecord} from '../dsl4/definition-references.js';
import {findDsl4NarrativeControlPath, hasDsl4Invalidation} from '../dsl4/narrative-control.js';
import {dsl4ActionMacrosRuntimeCapability, findDsl4ActionMacroPath} from '../dsl4/action-macros.js';
import {
  dsl4InvalidatedRecognitionPreloadCapability,
  hasDsl4InvalidatedRecognitionMetadata,
} from '../dsl4/recognition-actions.js';

import {canonicalizeDsl4Source} from '../dsl4/source-canonicalizer.js';
import {dsl4RequiredTitleScreenRuntimeCapability} from '../dsl4/story-document.js';
import {
  dsl4BlockSourceBundleExtensionId,
  Dsl4BlockSourceError,
  dsl4BlockSourceRuntimeExtensionId,
  extractDsl4BlockSourcesFromProject,
} from '../dsl4/turbowarp-yaml-json-block-source.js';
import {
  createDsl4StructuredBlockSourceDeclaration,
  dsl4BlockAuthoringExtensionId,
  dsl4BlockAuthoringDefaultFeatureFlags,
} from '../dsl4/structured-block-source.js';
import {createDsl4SourceGraphFrontend} from '../dsl4/source-graph-frontend.js';
import {createDsl4BlockSourceGraph} from '../dsl4/block-source-export.js';
import {dsl4StandardProductionFeatureFlags} from '../dsl4/feature-flags.js';
import {dsl4IncludeEntriesFromEdges, resolveDsl4IncludePath} from '../dsl4/source-graph.js';
import {
  dsl4ActionFragmentsRuntimeCapability,
  hasDsl4ActionFragmentInclude,
  rewriteDsl4ActionFragmentIncludes,
} from '../dsl4/action-fragments.js';
import type {createDsl4SourceGraph} from '../dsl4/source-graph.js';
import type {Dsl4IncludeEntry} from '../dsl4/source-include-entries.js';
import {serializeDsl4CanonicalDocument} from './dsl4-validate.js';

import {fixedZipTimestamp} from './constants.js';
import {
  createDsl4BlockAuthoringProjectExtensionSource,
  wrapDsl4AuthoredRuntimeSource,
} from './dsl4-catalog-extensions.js';
import {Sb3BuilderError} from './errors.js';

/** The block ids one declaration takes. Ids only have to be unique inside their own target. */
const hatBlockId = 'dsl4SourceHat';

export class Dsl4BlockSourceAuthorError extends Sb3BuilderError {
  constructor(message: string, details: {code?: string; cause?: unknown} = {}) {
    super(message, {
      stage: 'dsl4-block-source-author',
      ...(details.code === undefined ? {} : {code: details.code}),
      ...(details.cause === undefined ? {} : {cause: details.cause}),
    });
    this.name = 'Dsl4BlockSourceAuthorError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string, code?: string): never {
  throw new Dsl4BlockSourceAuthorError(message, code === undefined ? {} : {code});
}

/**
 * Which opcode form the base project's own extension uses.
 *
 * The runtime ships as a member of the bundle in a released base, and as its own extension in a
 * development one. Reading it off the project keeps the written blocks resolvable in the editor
 * instead of guessing a form that only the reader would accept.
 */
function opcodeFormForProject(project: Record<string, unknown>): 'runtime' | 'bundle' {
  const declared = new Set<string>([
    ...(Array.isArray(project.extensions)
      ? project.extensions.filter((id) => typeof id === 'string')
      : []),
    ...(isRecord(project.extensionURLs) ? Object.keys(project.extensionURLs) : []),
  ]);
  if (declared.has(dsl4BlockSourceBundleExtensionId)) return 'bundle';
  if (declared.has(dsl4BlockSourceRuntimeExtensionId)) return 'runtime';
  return fail(
    `Base SB3 must load ${dsl4BlockSourceBundleExtensionId} or ${dsl4BlockSourceRuntimeExtensionId} so the written blocks resolve`,
    'K4-BLOCK-AUTHOR-EXTENSION-001',
  );
}

function stageOf(project: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(project.targets)) fail('Base SB3 project must contain targets');
  const stages = project.targets.filter((target) => isRecord(target) && target.isStage === true);
  if (stages.length !== 1) fail('Base SB3 project must contain exactly one Stage');
  return stages[0] as Record<string, unknown>;
}

interface AuthoringModule {
  sectionState?: Dsl4SectionAuthoringState | undefined;
  source: Record<string, unknown>;
  label: string;
  includeLabels: readonly Dsl4IncludeEntry[];
}

/** Remove retired declarations from an embedded base extension's public registration. */
function removeRetiredSourceBlocks(url: unknown): unknown {
  const prefix = 'data:text/javascript;base64,';
  if (typeof url !== 'string' || !url.startsWith(prefix)) {
    fail(
      'Base runtime extension must be embedded as a JavaScript data URL',
      'K4-BLOCK-AUTHOR-EXTENSION-001',
    );
  }
  const source = Buffer.from(url.slice(prefix.length), 'base64').toString('utf8');
  return prefix + Buffer.from(wrapDsl4AuthoredRuntimeSource(source)).toString('base64');
}

/**
 * Modules whose definitions always apply. The settings hats of every module are read into the root,
 * even for a module a "use this part" section leaves out, so actors of any other module must stay
 * under that module's own hat.
 */
function alwaysIncludedLabels(modules: readonly AuthoringModule[]): ReadonlySet<string> {
  const byLabel = new Map(modules.map((module) => [module.label, module]));
  const reached = new Set<string>(['']);
  for (const label of reached) {
    for (const entry of byLabel.get(label)?.includeLabels ?? []) {
      if (typeof entry === 'string') reached.add(entry);
    }
  }
  return reached;
}

/** Whether a restored block graph holds an actor under a settings hat. */
function hasActorInSettings(blocks: Record<string, unknown>): boolean {
  const pending = Object.values(blocks).flatMap((block) =>
    isRecord(block) && isDsl4ConfigBlockSourceHat(block.opcode) ? [block.next] : [],
  );
  for (const id of pending) {
    const block = typeof id === 'string' ? blocks[id] : undefined;
    if (!isRecord(block)) continue;
    if (dsl4AuthoringBlockName(block.opcode) === 'actor') return true;
    const branch = isRecord(block.inputs) ? block.inputs.SUBSTACK : undefined;
    pending.push(block.next, Array.isArray(branch) ? branch[1] : undefined);
  }
  return false;
}

/** Install inert declarations in a copy of the base; never replace existing authoring work. */
function writeAuthoredProject(
  baseBytes: Uint8Array,
  modules: readonly AuthoringModule[],
  sourceSections: boolean = dsl4BlockAuthoringDefaultFeatureFlags.sourceSections,
  narrativeRuntimeSource?: string,
  invalidatedRecognition = false,
  presentationEffects = false,
  textInterpolationCapability?: string,
  variableExpressions = false,
  narration = false,
  sharedPresentation = false,
  poseCycles = false,
) {
  const archive = unzipSync(baseBytes);
  const projectEntry = archive['project.json'];
  if (!projectEntry) fail('Base SB3 must contain project.json');
  const project = JSON.parse(strFromU8(projectEntry)) as Record<string, unknown>;
  const form = opcodeFormForProject(project);
  const runtimeExtensionId =
    form === 'bundle' ? dsl4BlockSourceBundleExtensionId : dsl4BlockSourceRuntimeExtensionId;
  const usesActionMacros = modules.some((module) => findDsl4ActionMacroPath(module.source));
  const baseSupportsMacros =
    usesActionMacros &&
    dsl4HasRuntimeCapability(
      undefined,
      definitionRecord(project.extensionURLs)[runtimeExtensionId],
      dsl4ActionMacrosRuntimeCapability,
    );
  if (narrativeRuntimeSource !== undefined && !baseSupportsMacros) {
    if (
      form !== 'bundle' ||
      !narrativeRuntimeSource.includes('// Kamishibai capabilities: narrative-control-v1')
    )
      fail('Narrative authoring requires a matching Standard runner', 'K4-NARRATIVE-RUNTIME-001');
    project.extensionURLs = {
      ...(project.extensionURLs as Record<string, unknown>),
      [dsl4BlockSourceBundleExtensionId]:
        'data:text/javascript;base64,' + Buffer.from(narrativeRuntimeSource).toString('base64'),
    };
  }
  const narrativeControlEnabled =
    narrativeRuntimeSource !== undefined ||
    modules.some((module) => findDsl4NarrativeControlPath(module.source) !== undefined);
  if (narrativeControlEnabled) {
    const urls = isRecord(project.extensionURLs) ? Object.values(project.extensionURLs) : [];
    if (
      !urls.some(
        (url) =>
          typeof url === 'string' &&
          url.startsWith('data:text/javascript;base64,') &&
          Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
            .toString('utf8')
            .includes('// Kamishibai capabilities: narrative-control-v1'),
      )
    )
      fail(
        'A narrative block story requires a matching development runner',
        'K4-NARRATIVE-RUNTIME-001',
      );
  }
  if (modules.some((module) => hasDsl4Invalidation(module.source))) {
    const url = definitionRecord(project.extensionURLs)[
      form === 'bundle' ? dsl4BlockSourceBundleExtensionId : dsl4BlockSourceRuntimeExtensionId
    ];
    if (
      typeof url !== 'string' ||
      !url.startsWith('data:text/javascript;base64,') ||
      !Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
        .toString('utf8')
        .includes('// Kamishibai capabilities: invalidate-source-v1')
    )
      fail(
        'Invalidation sections require a matching source parser runtime',
        'K4-INVALIDATE-RUNTIME-001',
      );
  }
  if (
    modules.some(({source}) => Array.isArray(source.actions)) &&
    !dsl4HasRuntimeCapability(
      undefined,
      definitionRecord(project.extensionURLs)[runtimeExtensionId],
      dsl4ActionFragmentsRuntimeCapability,
    )
  )
    fail(
      'Action fragments require a Kamishibai authoring runtime that reads them',
      'K4-FRAGMENT-RUNTIME-001',
    );
  const stage = stageOf(project);
  const runtimeUrl = definitionRecord(project.extensionURLs)[
    form === 'bundle' ? dsl4BlockSourceBundleExtensionId : dsl4BlockSourceRuntimeExtensionId
  ];
  if (
    modules.some(({source}) => {
      const capability = dsl4RequiredTitleScreenRuntimeCapability(source.titleScreen);
      return capability && !dsl4HasRuntimeCapability(undefined, runtimeUrl, capability);
    })
  ) {
    fail(
      'Story title information requires a current Kamishibai authoring runtime.',
      'K4-TITLE-SCREEN-RUNTIME-001',
    );
  }
  if (
    poseCycles &&
    !dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4PoseCycleRuntimeCapability)
  ) {
    fail(dsl4PoseCycleRuntimeMessage, dsl4PoseCycleRuntimeCode);
  }
  if (
    sharedPresentation &&
    !dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4StoryPresentationRuntimeCapability)
  ) {
    fail(dsl4StoryPresentationRuntimeMessage, dsl4StoryPresentationRuntimeCode);
  }
  if (
    narration &&
    !dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4NarrationRuntimeCapability)
  ) {
    fail(
      'Narration requires a compatible Kamishibai authoring runtime.',
      'K4-NARRATION-RUNTIME-001',
    );
  }
  if (presentationEffects && !dsl4HasPresentationEffectsRuntime(undefined, runtimeUrl)) {
    fail(
      'Actor animation and presentation effects require a current Kamishibai authoring runtime.',
      'K4-PRESENTATION-EFFECTS-RUNTIME-001',
    );
  }
  if (
    textInterpolationCapability &&
    !dsl4HasRuntimeCapability(undefined, runtimeUrl, textInterpolationCapability)
  ) {
    fail(
      'Text interpolation requires a current Kamishibai authoring runtime.',
      'K4-TEXT-INTERPOLATION-RUNTIME-001',
    );
  }
  // Formatted text is written with the number and true/false reporters, which a runtime must define.
  if (
    textInterpolationCapability === dsl4TextFormattingRuntimeCapability &&
    !dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4TextFormattingBlocksRuntimeCapability)
  ) {
    fail(
      'Formatted numbers and true/false text in blocks require a current Kamishibai authoring runtime.',
      'K4-TEXT-INTERPOLATION-RUNTIME-001',
    );
  }
  if (
    variableExpressions &&
    !dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4VariableExpressionRuntimeCapability)
  ) {
    fail(
      'Setting a variable from an expression requires a current Kamishibai authoring runtime.',
      'K4-VARIABLE-EXPRESSION-RUNTIME-001',
    );
  }
  if (
    invalidatedRecognition &&
    (typeof runtimeUrl !== 'string' ||
      !runtimeUrl.startsWith('data:text/javascript;base64,') ||
      !Buffer.from(runtimeUrl.slice(runtimeUrl.indexOf(',') + 1), 'base64')
        .toString('utf8')
        .includes(dsl4InvalidatedRecognitionPreloadCapability))
  )
    fail(
      'Invalidated recognition requires a runtime that suppresses model preloading.',
      'K4-INVALIDATE-PRELOAD-RUNTIME-001',
    );
  // A current runtime defines the declarations itself; an older base keeps the retired extension.
  const declarations =
    (!usesActionMacros ||
      dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4ActionMacrosRuntimeCapability)) &&
    dsl4HasRuntimeCapability(undefined, runtimeUrl, dsl4UnifiedDeclarationsRuntimeCapability)
      ? 'unified'
      : 'legacy';
  const simpleSpeech =
    typeof runtimeUrl === 'string' &&
    runtimeUrl.startsWith('data:text/javascript;base64,') &&
    Buffer.from(runtimeUrl.slice(runtimeUrl.indexOf(',') + 1), 'base64')
      .toString('utf8')
      .includes('// Kamishibai capabilities: simple-speech-v1');
  for (const target of project.targets as Record<string, unknown>[]) {
    const existing = isRecord(target.blocks) ? target.blocks : {};
    for (const [blockId, block] of Object.entries(existing)) {
      if (
        isRecord(block) &&
        typeof block.opcode === 'string' &&
        block.opcode.endsWith('whenDsl4Source')
      ) {
        fail(
          'Base SB3 contains a removed source hat; use a base without a block script',
          'K4-BLOCK-SOURCE-REMOVED-001',
        );
      }
      if (
        isRecord(block) &&
        typeof block.opcode === 'string' &&
        (isDsl4LabeledBlockSourceHat(block.opcode) || isDsl4ConfigBlockSourceHat(block.opcode))
      ) {
        fail(
          `${target.name === stage.name ? 'Stage' : 'Target'} already declares a DSL source in block ${blockId}`,
          'K4-BLOCK-AUTHOR-DUPLICATE-001',
        );
      }
    }
  }
  const blocks = isRecord(stage.blocks) ? {...stage.blocks} : {};
  const startX = Math.max(
    40,
    ...Object.values(blocks).flatMap((block) =>
      isRecord(block) &&
      block.topLevel === true &&
      typeof block.x === 'number' &&
      Number.isFinite(block.x)
        ? [block.x + 900]
        : [],
    ),
  );
  const settingsActors = dsl4HasRuntimeCapability(
    undefined,
    runtimeUrl,
    dsl4SettingsActorsRuntimeCapability,
  );
  const alwaysIncluded = alwaysIncludedLabels(modules);
  for (const [index, module] of modules.entries()) {
    const hatId = index === 0 ? hatBlockId : `${hatBlockId}${index}`;
    let declaration;
    try {
      declaration = createDsl4StructuredBlockSourceDeclaration({
        ...module,
        version: modules[0]?.source.kamishibai ?? '4.0',
        form,
        simpleSpeech,
        declarations,
        actorsInSettings: settingsActors && alwaysIncluded.has(module.label),
        hatId,
        idPrefix: index === 0 ? 'dsl4SourceBlock' : `dsl4Module${index}Block`,
      });
    } catch (error) {
      if (error instanceof Dsl4BlockSourceError) {
        throw new Dsl4BlockSourceAuthorError(error.message, {code: error.code, cause: error});
      }
      throw error;
    }
    if (!settingsActors && hasActorInSettings(declaration)) {
      fail(
        'Actors under the settings hat require a current Kamishibai authoring runtime.',
        'K4-SETTINGS-ACTORS-RUNTIME-001',
      );
    }
    for (const [blockId, block] of Object.entries(declaration)) {
      if (Object.hasOwn(blocks, blockId)) {
        fail(`Base SB3 already uses block id ${blockId}`, 'K4-BLOCK-AUTHOR-DUPLICATE-001');
      }
      blocks[blockId] = block;
    }
    for (const block of Object.values(declaration)) {
      if (block.topLevel) block.x = startX + index * 1800 + (block.x ?? 40) - 40;
    }
  }
  const legacyDeclarations = declarations === 'legacy';
  const authoredProject = {
    ...project,
    extensions: [
      ...new Set([
        ...(Array.isArray(project.extensions) ? project.extensions : []),
        ...(legacyDeclarations ? [dsl4BlockAuthoringExtensionId] : []),
      ]),
    ],
    extensionURLs: {
      ...Object.fromEntries(
        Object.entries(isRecord(project.extensionURLs) ? project.extensionURLs : {}).map(
          ([id, url]) => [
            id,
            id === dsl4BlockSourceBundleExtensionId || id === dsl4BlockSourceRuntimeExtensionId
              ? removeRetiredSourceBlocks(url)
              : url,
          ],
        ),
      ),
      ...(legacyDeclarations
        ? {
            [dsl4BlockAuthoringExtensionId]: `data:text/javascript;base64,${Buffer.from(
              createDsl4BlockAuthoringProjectExtensionSource(form, {
                sourceSections,
                narrativeControlEnabled,
                actionMacrosEnabled: usesActionMacros,
              }),
            ).toString('base64')}`,
          }
        : {}),
    },
    targets: (project.targets as Record<string, unknown>[]).map((target) =>
      target === stage ? {...stage, blocks} : target,
    ),
  };
  return {archive, authoredProject, form};
}

function serializeAuthoredProject(prepared: ReturnType<typeof writeAuthoredProject>) {
  const entries = {
    ...prepared.archive,
    'project.json': strToU8(`${JSON.stringify(prepared.authoredProject)}\n`),
  };
  const ordered = Object.fromEntries(
    Object.entries(entries).sort(([left], [right]) => (left < right ? -1 : 1)),
  );
  return Buffer.from(zipSync(ordered, {level: 6, mtime: fixedZipTimestamp}));
}

/** Write one validated standalone story. Graph callers use the asynchronous graph author below. */
export function authorDsl4BlockSourceSb3({
  baseBytes,
  sourceText,
  sourceFrontend,
  sourceId = 'main',
  sourceSections = dsl4BlockAuthoringDefaultFeatureFlags.sourceSections,
  narrativeRuntimeSource,
}: {
  baseBytes: Uint8Array;
  sourceText: string;
  sourceFrontend: import('../dsl4/source-frontend.js').Dsl4SourceFrontend;
  sourceId?: string;
  sourceSections?: boolean;
  narrativeRuntimeSource?: string;
}) {
  const canonicalSource = canonicalizeDsl4Source(sourceText);
  if (
    /^(?:include|invalidate):/mu.test(canonicalSource) ||
    hasDsl4ActionFragmentInclude(parse(canonicalSource))
  ) {
    fail(
      'A story with includes requires authorDsl4BlockSourceGraphSb3 or the author-block-dsl CLI',
      'K4-BLOCK-AUTHOR-INCLUDE-001',
    );
  }
  const parsed = sourceFrontend.parse(canonicalSource, {
    sourceId,
    project: readSb3(baseBytes).project,
  });
  if (!parsed.ok) return {ok: false as const, diagnostics: parsed.diagnostics};
  const prepared = writeAuthoredProject(
    baseBytes,
    [
      {
        source: parse(canonicalSource) as Record<string, unknown>,
        sectionState: readDsl4SectionAuthoringState(canonicalSource),
        label: '',
        includeLabels: [],
      },
    ],
    sourceSections,
    narrativeRuntimeSource,
    hasDsl4InvalidatedRecognitionMetadata((parsed as {storyDocument?: unknown}).storyDocument),
    dsl4FirstPresentationEffectStoryPath((parsed as {storyDocument?: unknown}).storyDocument) !==
      null,
    dsl4RequiredTextInterpolationRuntimeCapability(
      (parsed as {storyDocument?: unknown}).storyDocument,
    ),
    dsl4StoryAssignsExpression((parsed as {storyDocument?: unknown}).storyDocument),
    dsl4FirstNarrationStoryPath((parsed as {storyDocument?: unknown}).storyDocument) !== null,
    dsl4UsesSharedStoryPresentation((parsed as {storyDocument?: unknown}).storyDocument),
    dsl4StoryUsesPoseCycles(parsed.storyDocument),
  );
  if (isRecord(parsed.storyDocument))
    installDsl4AppScreenBackdrops(prepared.authoredProject, prepared.archive, parsed.storyDocument);
  const readBack = extractDsl4BlockSourcesFromProject(prepared.authoredProject);
  const reparsed = sourceFrontend.parse(readBack.sources[readBack.entryPath] ?? '', {
    sourceId,
    project: prepared.authoredProject,
  });
  if (
    !reparsed.ok ||
    serializeDsl4CanonicalDocument(reparsed) !== serializeDsl4CanonicalDocument(parsed)
  ) {
    fail(
      'The written declaration did not read back as its own source',
      'K4-BLOCK-AUTHOR-ROUNDTRIP-001',
    );
  }
  return {
    ok: true as const,
    bytes: serializeAuthoredProject(prepared),
    sourcePath: readBack.entryPath,
    opcodeForm: prepared.form,
    diagnostics: parsed.diagnostics,
  };
}

/** Author the validated include graph without flattening module declarations or references. */
export async function authorDsl4BlockSourceGraphSb3({
  baseBytes,
  sourceGraph,
  sourceFrontend,
  sourceId = 'main',
  sourceSections = dsl4BlockAuthoringDefaultFeatureFlags.sourceSections,
  narrativeRuntimeSource,
}: {
  baseBytes: Uint8Array;
  sourceGraph: Awaited<ReturnType<typeof createDsl4SourceGraph>>;
  sourceFrontend: import('../dsl4/source-frontend.js').Dsl4SourceFrontend;
  sourceId?: string;
  sourceSections?: boolean;
  narrativeRuntimeSource?: string;
}) {
  const graphFrontend = createDsl4SourceGraphFrontend(sourceFrontend);
  const parseOptions = {
    project: readSb3(baseBytes).project,
    featureFlags: dsl4StandardProductionFeatureFlags,
    sourceId,
    maxComposedSourceBytes: sourceGraph.limits.maxTotalSourceBytes,
  };
  const parsed = graphFrontend.parse(sourceGraph, parseOptions);
  if (!parsed.ok) return {ok: false as const, diagnostics: parsed.diagnostics};
  // Sources kept only by OFF include sections are written too, so turning a section on in the
  // editor finds its documents.
  const retainedNodes = sourceGraph.retainedNodes ?? [];
  const sourcePaths = [
    ...sourceGraph.discoveryOrder,
    ...retainedNodes.map((node) => node.sourcePath),
  ];
  const modules = sourcePaths.map((sourcePath): AuthoringModule => {
    const node = [...sourceGraph.nodes, ...retainedNodes].find(
      (candidate) => candidate?.sourcePath === sourcePath,
    )!;
    const sectionState = readDsl4SectionAuthoringState(node.canonicalSource);
    const source = parse(node.canonicalSource) as Record<string, unknown>;
    delete source.include;
    delete source.invalidate;
    // A fragment include names its document by the label the block script gives that document.
    rewriteDsl4ActionFragmentIncludes(source, (specifier) =>
      resolveDsl4IncludePath(sourcePath, specifier),
    );
    // All authored modules live at the virtual root. Keep file references rooted at the same
    // project directory rather than changing their meaning when nested modules are exported.
    for (const asset of sourceGraph.assetFiles) {
      if (
        !isRecord(asset) ||
        asset.sourcePath !== sourcePath ||
        typeof asset.assetId !== 'string' ||
        !isRecord(source.assets)
      )
        continue;
      const value = source.assets[asset.assetId];
      if (isRecord(value)) value.file = asset.path;
    }
    return {
      source,
      sectionState,
      label: sourcePath === sourceGraph.entryPath ? '' : sourcePath,
      includeLabels: dsl4IncludeEntriesFromEdges(node.includes),
    };
  });
  const prepared = writeAuthoredProject(
    baseBytes,
    modules,
    sourceSections,
    narrativeRuntimeSource,
    hasDsl4InvalidatedRecognitionMetadata((parsed as {storyDocument?: unknown}).storyDocument),
    dsl4FirstPresentationEffectStoryPath((parsed as {storyDocument?: unknown}).storyDocument) !==
      null,
    dsl4RequiredTextInterpolationRuntimeCapability(
      (parsed as {storyDocument?: unknown}).storyDocument,
    ),
    dsl4StoryAssignsExpression((parsed as {storyDocument?: unknown}).storyDocument),
    dsl4FirstNarrationStoryPath((parsed as {storyDocument?: unknown}).storyDocument) !== null,
    dsl4UsesSharedStoryPresentation((parsed as {storyDocument?: unknown}).storyDocument),
    dsl4StoryUsesPoseCycles(parsed.storyDocument),
  );
  if (isRecord(parsed.storyDocument))
    installDsl4AppScreenBackdrops(prepared.authoredProject, prepared.archive, parsed.storyDocument);
  const readBack = extractDsl4BlockSourcesFromProject(prepared.authoredProject);
  const graph = await createDsl4BlockSourceGraph(readBack, sourceGraph.limits);
  const reparsed = graphFrontend.parse(graph, parseOptions);
  // Reparse the composed YAML for semantic comparison: graph origins intentionally use the
  // original paths on input and the generated module paths on output.
  if (
    !reparsed.ok ||
    serializeDsl4CanonicalDocument(
      sourceFrontend.parse(reparsed.canonicalSource, {sourceId, project: prepared.authoredProject}),
    ) !==
      serializeDsl4CanonicalDocument(
        sourceFrontend.parse(parsed.canonicalSource, {sourceId, project: prepared.authoredProject}),
      )
  ) {
    fail(
      'The written include declarations did not read back as their composed source',
      'K4-BLOCK-AUTHOR-ROUNDTRIP-001',
    );
  }
  return {
    ok: true as const,
    bytes: serializeAuthoredProject(prepared),
    sourcePath: readBack.entryPath,
    opcodeForm: prepared.form,
    diagnostics: parsed.diagnostics,
  };
}
