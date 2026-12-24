import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  LineCounter,
  parseAllDocuments,
  stringify,
  visit,
} from 'yaml';

import {
  Dsl4ActionFragmentError,
  expandDsl4ActionFragments,
  hasDsl4ActionFragmentInclude,
} from './action-fragments.js';
import type {Dsl4ActionFragmentOrigin} from './action-fragments.js';
import {resolveDsl4FeatureFlags} from './feature-flags.js';
import {resolveDsl4IncludePath} from './source-graph.js';
import type {Dsl4Diagnostic, Dsl4SourceFrontend, ParseResult} from './source-frontend.js';
import {createStoryDocument, deepFreeze, sourceRangeForNode} from './story-document.js';
import type {SourceRange} from './story-document.js';
import type {Dsl4LocalizationGraph} from './source-graph.js';

const namedDeclarationNamespaces = new Set([
  'assets',
  'actors',
  'textStyles',
  'inlineStyles',
  'bubbleStyles',
  'variables',
  'constants',
  'macros',
  'branches',
  'scenes',
]);
const singletonDeclarationNames = new Set([
  'titleScreen',
  'ending',
  'stage',
  'presentation',
  'cover',
  'loading',
  'recognition',
  'controls',
  'viewport',
  'localization',
]);
const allowedTopLevelKeys = new Set([
  'include',
  // An action fragment's body; composition puts it where the fragment is included.
  'actions',
  // Top-level invalidate holds includes behind "use this part"; the Source Graph reads it.
  'invalidate',
  'kamishibai',
  ...namedDeclarationNamespaces,
  ...singletonDeclarationNames,
]);
const forbiddenMappingKeys = new Set(['__proto__', 'constructor', 'prototype']);
const textEncoder = new TextEncoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function jsonPointerSegments(pointer: string) {
  if (!pointer || pointer === '$') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'))
    .map((segment) => (/^(?:0|[1-9][0-9]*)$/u.test(segment) ? Number(segment) : segment));
}

function jsonPathSegments(path: string) {
  const segments: (string | number)[] = [];
  for (const match of path.matchAll(/([^[.\]]+)|\[([0-9]+)\]|\["((?:[^"\\]|\\.)*)"\]/gu)) {
    const value = match[1] ?? match[2] ?? JSON.parse(`"${match[3]}"`);
    if (value === '$') continue;
    segments.push(match[2] === undefined ? value : Number(value));
  }
  return segments;
}

/** Where each composed action came from, for the scenes and macros that include fragments. */
class Dsl4FragmentOrigins {
  readonly #origins = new Map<string, Dsl4ActionFragmentOrigin>();
  static key(path: readonly (string | number)[]) {
    return path.map(String).join('\u0000');
  }
  set(path: readonly (string | number)[], origin: Dsl4ActionFragmentOrigin) {
    this.#origins.set(Dsl4FragmentOrigins.key(path), origin);
  }
  get size() {
    return this.#origins.size;
  }
  /** The document and in-document path of a composed path, through its longest recorded prefix. */
  locate(path: readonly (string | number)[]) {
    for (let end = path.length; end > 0; end--) {
      const origin = this.#origins.get(Dsl4FragmentOrigins.key(path.slice(0, end)));
      if (origin) return {sourceId: origin.sourcePath, path: [...origin.path, ...path.slice(end)]};
    }
    return undefined;
  }
}

/**
 * The include graph as this frontend composes from it.
 *
 * `createDsl4SourceGraph` builds and validates it; the four members named here are what composition
 * and diagnostic re-anchoring read. The declarations and asset files carry where each name was
 * written, which is how a diagnostic reported against the composed story is pointed back at the
 * source file that declared the thing it is about.
 */
interface Dsl4SourceGraphDeclaration {
  namespace: string;
  name: string;
  sourceId: string;
  sourcePath: string;
  range: SourceRange;
}

interface Dsl4SourceGraphAssetFile {
  assetId: string;
  sourceId: string;
  sourcePath: string;
  reference: string;
  path: string;
  range: SourceRange;
}

interface Dsl4SourceGraphView {
  entryPath: string;
  discoveryOrder: readonly string[];
  order: readonly string[];
  declarations: readonly Dsl4SourceGraphDeclaration[];
  assetFiles: readonly Dsl4SourceGraphAssetFile[];
  localization?: Dsl4LocalizationGraph;
}

/** One node of the graph, as discovery hands it over for reparsing. */
interface Dsl4SourceGraphNode {
  sourcePath: string;
  canonicalSource: string;
}

/**
 * A node that reparsed cleanly. Composition runs only on these, because the frontend returns the
 * collected source diagnostics before it composes.
 */
interface Dsl4ComposableGraphNode {
  ok: true;
  diagnostics: Dsl4Diagnostic[];
  document: import('yaml').Document.Parsed;
  lineCounter: LineCounter;
  raw: Record<string, unknown>;
}

/** A node that did not, and carries the diagnostics saying why. */
interface Dsl4UnparsedGraphNode {
  ok: false;
  diagnostics: Dsl4Diagnostic[];
  document: import('yaml').Document.Parsed | undefined;
  lineCounter: LineCounter;
  raw: null;
}

type Dsl4ParsedGraphNode = Dsl4ComposableGraphNode | Dsl4UnparsedGraphNode;

function nodeAtPath(document: import('yaml').Document, segments: readonly (string | number)[]) {
  for (let length = segments.length; length >= 0; length -= 1) {
    const node = length === 0 ? document.contents : document.getIn(segments.slice(0, length), true);
    if (node) return node;
  }
  return document.contents;
}

function diagnostic(
  code: string,
  message: string,
  sourceId: string,
  path: string,
  node: unknown,
  lineCounter: import('yaml').LineCounter,
): Dsl4Diagnostic {
  return {
    version: 1,
    code,
    severity: 'error',
    message,
    sourceId,
    range: sourceRangeForNode(node, lineCounter),
    path,
    related: [],
  };
}

function sortDiagnostics(diagnostics: readonly Dsl4Diagnostic[], sourceOrder: readonly string[]) {
  const order = new Map(sourceOrder.map((sourceId, index) => [sourceId, index]));
  return deepFreeze(
    [...diagnostics].sort(
      (left, right) =>
        (order.get(left.sourceId) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(right.sourceId) ?? Number.MAX_SAFE_INTEGER) ||
        left.range.start.offset - right.range.start.offset ||
        (left.code < right.code ? -1 : left.code > right.code ? 1 : 0),
    ),
  );
}

function validateSourceGraph(input: unknown) {
  if (
    !isRecord(input) ||
    input.formatVersion !== 1 ||
    typeof input.entryPath !== 'string' ||
    !Array.isArray(input.discoveryOrder) ||
    !Array.isArray(input.order) ||
    !Array.isArray(input.nodes) ||
    !Array.isArray(input.declarations) ||
    !Array.isArray(input.assetFiles)
  ) {
    throw new TypeError('A validated DSL 4.0 Source Graph is required');
  }
  const sourceCount = typeof input.sourceCount === 'number' ? input.sourceCount : Number.NaN;
  if (
    !Number.isSafeInteger(sourceCount) ||
    sourceCount < 1 ||
    input.nodes.length !== sourceCount ||
    input.discoveryOrder.length !== sourceCount ||
    input.order.length !== sourceCount
  ) {
    throw new TypeError('Source Graph topology counts must match');
  }
  if (input.discoveryOrder[0] !== input.entryPath) {
    throw new TypeError('Source Graph discovery order must start with the entry path');
  }
  const nodes = new Map();
  for (const value of input.nodes) {
    if (
      !isRecord(value) ||
      typeof value.sourcePath !== 'string' ||
      value.sourceId !== value.sourcePath ||
      typeof value.canonicalSource !== 'string' ||
      nodes.has(value.sourcePath)
    ) {
      throw new TypeError('Source Graph nodes must have unique paths and canonical source text');
    }
    nodes.set(value.sourcePath, value);
  }
  const topologyOrders = [
    {name: 'discovery order', values: input.discoveryOrder as unknown[]},
    {name: 'dependency order', values: input.order as unknown[]},
  ];
  for (const {name, values} of topologyOrders) {
    if (
      new Set(values).size !== nodes.size ||
      values.some((sourcePath) => typeof sourcePath !== 'string' || !nodes.has(sourcePath))
    ) {
      throw new TypeError(`Source Graph ${name} must reference every source node exactly once`);
    }
  }
  return {
    graph: input as unknown as Dsl4SourceGraphView,
    nodes,
    discoveryOrder: input.discoveryOrder as string[],
  };
}

/** The StoryDocument members this projection rewrites: its scenes and their action ranges. */
interface Dsl4ComposedStoryDocument extends Readonly<Record<string, unknown>> {
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly scenes: readonly Dsl4ComposedScene[];
}

interface Dsl4ComposedScene extends Readonly<Record<string, unknown>> {
  readonly id: string;
  readonly actions: readonly Dsl4ComposedAction[];
}

interface Dsl4ComposedAction extends Readonly<Record<string, unknown>> {
  readonly id: string;
  readonly sourceRange?: unknown;
}

/**
 * Reparse one graph node for composition. Source Graph discovery has already bounded bytes and
 * rejected YAML syntax errors; this pass enforces the DSL restricted-YAML policy per source.
 */
function parseGraphNode(node: Dsl4SourceGraphNode): Dsl4ParsedGraphNode {
  const sourceId = node.sourcePath;
  const lineCounter = new LineCounter();
  const documents = parseAllDocuments(node.canonicalSource, {
    lineCounter,
    prettyErrors: false,
    strict: true,
    uniqueKeys: true,
    version: '1.2',
  });
  const document = documents[0];
  const diagnostics: Dsl4Diagnostic[] = [];
  if (documents.length !== 1 || !document || !isMap(document.contents)) {
    diagnostics.push(
      diagnostic(
        'K4-INCLUDE-SOURCE-001',
        'Included source must contain one top-level mapping',
        sourceId,
        '$',
        document?.contents,
        lineCounter,
      ),
    );
    return {ok: false, diagnostics, document, lineCounter, raw: null};
  }

  visit(document, (_key, value) => {
    // `visit` hands back every YAML node kind; this reads the few members the checks below need.
    const yamlNode = value as {
      anchor?: unknown;
      tag?: unknown;
      key?: {value?: unknown} | null;
    };
    if (isAlias(value) || yamlNode?.anchor) {
      diagnostics.push(
        diagnostic(
          'K4-YAML-003',
          'YAML aliases and anchors are not supported',
          sourceId,
          '$',
          value,
          lineCounter,
        ),
      );
    }
    if (isPair(value) && yamlNode.key?.value === '<<') {
      diagnostics.push(
        diagnostic(
          'K4-YAML-004',
          'YAML merge keys are not supported',
          sourceId,
          '$',
          value,
          lineCounter,
        ),
      );
    }
    if (yamlNode?.tag) {
      diagnostics.push(
        diagnostic(
          'K4-YAML-005',
          'Custom YAML tags are not supported',
          sourceId,
          '$',
          value,
          lineCounter,
        ),
      );
    }
    if (isPair(value) && forbiddenMappingKeys.has(String(yamlNode.key?.value))) {
      diagnostics.push(
        diagnostic(
          'K4-YAML-006',
          `Mapping key ${String(yamlNode.key?.value)} is not supported`,
          sourceId,
          '$',
          value,
          lineCounter,
        ),
      );
    }
  });

  for (const pair of document.contents.items) {
    if (!isScalar(pair.key) || typeof pair.key.value !== 'string') {
      diagnostics.push(
        diagnostic(
          'K4-YAML-001',
          'Top-level mapping keys must be strings',
          sourceId,
          '$',
          pair.key,
          lineCounter,
        ),
      );
      continue;
    }
    if (!allowedTopLevelKeys.has(pair.key.value)) {
      diagnostics.push(
        diagnostic(
          'K4-SCHEMA-UNKNOWN-KEY',
          `Unknown top-level key ${pair.key.value}`,
          sourceId,
          '$',
          pair.key,
          lineCounter,
        ),
      );
    }
  }
  if (diagnostics.length > 0) {
    return {ok: false, diagnostics, document, lineCounter, raw: null};
  }
  return {
    ok: true,
    diagnostics,
    document,
    lineCounter,
    raw: document.toJS({maxAliasCount: 0}) as Record<string, unknown>,
  };
}

function composeRawStory(
  graph: Dsl4SourceGraphView,
  parsedNodes: ReadonlyMap<string, Dsl4ComposableGraphNode>,
) {
  const composed: Record<string, unknown> = {};
  const diagnostics: Dsl4Diagnostic[] = [];
  const assetPaths = new Map<string, Dsl4SourceGraphAssetFile>(
    graph.assetFiles.map((asset) => [`${asset.sourcePath}\0${asset.assetId}`, asset]),
  );

  const origins = new Dsl4FragmentOrigins();
  /** Expand the fragments one scene or macro includes; diagnose a fragment that cannot be read. */
  function expandDeclaration(sourcePath: string, namespace: string, id: string, value: unknown) {
    const wrapped = {[namespace]: {[id]: value}};
    if (!hasDsl4ActionFragmentInclude(wrapped)) return value;
    const long = isRecord(value);
    const body = long ? value.actions : value;
    if (!Array.isArray(body)) return value;
    const path = [namespace, id, ...(long || namespace === 'macros' ? ['actions'] : [])];
    const actions = expandDsl4ActionFragments(body, {
      sourcePath,
      bodyPath: path,
      composedPath: path,
      resolve(specifier, from, at) {
        const fragmentPath = resolveDsl4IncludePath(from, specifier);
        const fragment = parsedNodes.get(fragmentPath)?.raw.actions;
        if (!Array.isArray(fragment))
          throw new Dsl4ActionFragmentError(
            'K4-FRAGMENT-INCLUDE-002',
            `include: {actions: …} names ${fragmentPath}, which is not an action fragment`,
            at,
          );
        // Each inclusion is its own copy; shared objects would be written as YAML aliases.
        return {sourcePath: fragmentPath, actions: structuredClone(fragment)};
      },
      onOrigin: (at, origin) => origins.set(at, origin),
    });
    return long ? {...value, actions} : actions;
  }

  for (const sourcePath of graph.discoveryOrder) {
    const parsed = parsedNodes.get(sourcePath);
    // Every discovery path was parsed into this map before composition began.
    if (!parsed) continue;
    const raw = parsed.raw;
    for (const [name, value] of Object.entries(raw)) {
      // A fragment's actions are composed where it is included, not as a declaration.
      if (name === 'include' || name === 'invalidate' || name === 'actions') continue;
      if (name === 'kamishibai') {
        if (sourcePath !== graph.entryPath) {
          diagnostics.push(
            diagnostic(
              'K4-INCLUDE-ROOT-ONLY',
              'kamishibai may only be declared by the entry source',
              sourcePath,
              '$.kamishibai',
              parsed.document.getIn(['kamishibai'], true),
              parsed.lineCounter,
            ),
          );
        } else {
          composed.kamishibai = structuredClone(value);
        }
        continue;
      }
      if (namedDeclarationNamespaces.has(name)) {
        if (!isRecord(value)) {
          diagnostics.push(
            diagnostic(
              'K4-INCLUDE-COMPOSITION-001',
              `${name} must be a mapping in every source fragment`,
              sourcePath,
              `$.${name}`,
              parsed.document.getIn([name], true),
              parsed.lineCounter,
            ),
          );
          continue;
        }
        const target = (composed[name] ?? {}) as Record<string, unknown>;
        composed[name] = target;
        for (const [id, written] of Object.entries(value)) {
          let declaration: unknown = written;
          if (name === 'scenes' || name === 'macros') {
            try {
              declaration = expandDeclaration(sourcePath, name, id, written);
            } catch (error) {
              if (!(error instanceof Dsl4ActionFragmentError)) throw error;
              const located = origins.locate(error.path);
              const at = located?.path ?? error.path;
              const origin = parsedNodes.get(located?.sourceId ?? sourcePath) ?? parsed;
              diagnostics.push(
                diagnostic(
                  error.code,
                  error.message,
                  located?.sourceId ?? sourcePath,
                  `$.${at.join('.')}`,
                  nodeAtPath(origin.document, at),
                  origin.lineCounter,
                ),
              );
              continue;
            }
          }
          const cloned = structuredClone(declaration) as Record<string, unknown>;
          if (name === 'assets' && isRecord(cloned) && typeof cloned.file === 'string') {
            const resolved = assetPaths.get(`${sourcePath}\0${id}`);
            if (resolved) cloned.file = resolved.path;
          }
          target[id] = cloned;
        }
        continue;
      }
      if (singletonDeclarationNames.has(name)) {
        composed[name] = structuredClone(value);
      }
    }
  }
  return {composed, diagnostics, origins};
}

function projectStoryOrigins(
  graph: Dsl4SourceGraphView,
  parsedNodes: ReadonlyMap<string, Dsl4ComposableGraphNode>,
  storyDocument: Dsl4ComposedStoryDocument,
  artifactSourceId: string,
  fragmentOrigins: Dsl4FragmentOrigins,
) {
  type StoryOrigin = {sourceId: string; range: unknown};
  const knownOrigins: Record<string, StoryOrigin> = {};
  for (const sourcePath of graph.discoveryOrder) {
    const parsed = parsedNodes.get(sourcePath);
    // Every discovery path was parsed into this map before composition began.
    if (!parsed) continue;
    const raw = parsed.raw;
    const partialStory = {
      ...raw,
      scenes: isRecord(raw.scenes) ? raw.scenes : {},
    } as Record<string, unknown>;
    delete partialStory.include;
    delete partialStory.invalidate;
    delete partialStory.actions;
    const partial = createStoryDocument(
      partialStory,
      parsed.document,
      parsed.lineCounter,
      sourcePath,
    );
    for (const [storyPath, range] of Object.entries(partial.sourceMap as Record<string, unknown>)) {
      if (storyPath === '/' && sourcePath !== graph.entryPath) continue;
      knownOrigins[storyPath] = {sourceId: sourcePath, range};
    }
  }

  const rootOrigin = knownOrigins['/'];
  const actionOrigins = new Map<string, StoryOrigin & {order: number}>();
  const sceneSources = new Map<string, string>();
  for (const declaration of graph.declarations) {
    if (declaration.namespace === 'scenes' && !sceneSources.has(declaration.name))
      sceneSources.set(declaration.name, declaration.sourcePath);
  }
  let order = 0;
  for (const scene of storyDocument.scenes) {
    const sceneSourceId = sceneSources.get(scene.id) ?? graph.entryPath;
    const sceneSource = parsedNodes.get(sceneSourceId);
    if (!sceneSource) continue;
    // A scene that includes fragments has a composed action list; read its raw form for paths.
    const written = (sceneSource.raw.scenes as Record<string, unknown> | undefined)?.[scene.id];
    const scenePath = ['scenes', scene.id, ...(isRecord(written) ? ['actions'] : [])];
    for (const [index, action] of scene.actions.entries()) {
      const narrative = (action as unknown as Record<string, unknown>).narrative as
        import('./narrative-control.js').NarrativeOrigin | undefined;
      const composedPath = narrative
        ? (narrative.callPath ?? narrative.path)
        : fragmentOrigins.size
          ? [...scenePath, index]
          : undefined;
      if (!composedPath) continue;
      const located = fragmentOrigins.locate(composedPath);
      if (!located && !narrative) continue;
      const sourceId = located?.sourceId ?? sceneSourceId;
      const parsed = parsedNodes.get(sourceId) ?? sceneSource;
      const range = sourceRangeForNode(
        parsed.document.getIn(located?.path ?? composedPath, true),
        parsed.lineCounter,
      );
      actionOrigins.set(action.id, {sourceId, range, order: order++});
    }
  }
  const sourceMap: Record<string, unknown> = {};
  const sourceOrigins: Record<string, unknown> = {};
  for (const [storyPath, generatedRange] of Object.entries(
    storyDocument.sourceMap as Record<string, unknown>,
  )) {
    let origin = knownOrigins[storyPath] ?? rootOrigin;
    let latestOrder = -1;
    // Check exact path segments and preserve traversal order when action prefixes overlap.
    for (
      let end = storyPath.length;
      actionOrigins.size > 0 && end > 0;
      end = storyPath.lastIndexOf('/', end - 1)
    ) {
      const actionOrigin = actionOrigins.get(storyPath.slice(0, end));
      if (actionOrigin && actionOrigin.order > latestOrder) {
        origin = actionOrigin;
        latestOrder = actionOrigin.order;
      }
    }
    sourceMap[storyPath] = origin?.range ?? generatedRange;
    sourceOrigins[storyPath] = {
      sourceId: origin?.sourceId ?? graph.entryPath,
      range: origin?.range ?? generatedRange,
    };
  }

  const scenes = storyDocument.scenes.map((scene) => ({
    ...scene,
    actions: scene.actions.map((action) => ({
      ...action,
      sourceRange: sourceMap[action.id] ?? action.sourceRange,
    })),
  }));
  return deepFreeze({
    ...storyDocument,
    metadata: {...storyDocument.metadata, sourceId: artifactSourceId},
    scenes,
    sourceMap,
    sourceOrigins,
  });
}

function projectDiagnostics(
  graph: Dsl4SourceGraphView,
  parsedNodes: ReadonlyMap<string, Dsl4ComposableGraphNode>,
  input: Readonly<{diagnostics: readonly Dsl4Diagnostic[]}>,
  artifactSourceId: string,
  fragmentOrigins: Dsl4FragmentOrigins,
) {
  const declarationOrigins = new Map<string, Dsl4SourceGraphDeclaration>(
    graph.declarations.map((declaration) => [
      `${declaration.namespace}\0${declaration.name}`,
      declaration,
    ]),
  );
  function projectLocation<T extends {sourceId: string; path: string; range: SourceRange}>(
    value: T,
  ): T {
    if (value.sourceId !== artifactSourceId) return value;
    const segments = value.path?.startsWith('/')
      ? jsonPointerSegments(value.path)
      : jsonPathSegments(value.path ?? '$');
    const section = segments[0];
    // Track diagnostics already use the original source path and range.
    if (
      graph.localization &&
      (section === 'lines' || section === 'labels' || section === 'poseGuides')
    )
      return value;
    const fragment = fragmentOrigins.locate(segments);
    if (fragment) {
      const parsed = parsedNodes.get(fragment.sourceId);
      const node = parsed?.document ? nodeAtPath(parsed.document, fragment.path) : null;
      if (parsed && node)
        return {
          ...value,
          sourceId: fragment.sourceId,
          range: sourceRangeForNode(node, parsed.lineCounter),
        };
    }
    const name = segments[1];
    const declaration =
      typeof section === 'string' &&
      namedDeclarationNamespaces.has(section) &&
      typeof name === 'string'
        ? declarationOrigins.get(`${section}\0${name}`)
        : typeof section === 'string' && singletonDeclarationNames.has(section)
          ? declarationOrigins.get(`$singleton\0${section}`)
          : null;
    const sourceId = declaration?.sourceId ?? graph.entryPath;
    const parsed = parsedNodes.get(sourceId);
    const node = parsed?.document ? nodeAtPath(parsed.document, segments) : null;
    return {
      ...value,
      sourceId,
      range:
        parsed?.lineCounter && node
          ? sourceRangeForNode(node, parsed.lineCounter)
          : (declaration?.range ?? value.range),
    };
  }
  return input.diagnostics.map((value) => ({
    ...projectLocation(value),
    related: value.related.map((related) =>
      isRecord(related) &&
      typeof related.sourceId === 'string' &&
      typeof related.path === 'string' &&
      isRecord(related.range)
        ? projectLocation(related as {sourceId: string; path: string; range: SourceRange})
        : related,
    ),
  }));
}

/** Add graph composition in front of the existing canonical single-source frontend. */
export function createDsl4SourceGraphFrontend(sourceFrontend: Dsl4SourceFrontend) {
  if (!sourceFrontend || typeof sourceFrontend.parse !== 'function') {
    throw new TypeError('sourceFrontend must provide parse');
  }
  return Object.freeze({
    parse(
      inputGraph: unknown,
      {
        featureFlags: inputFeatureFlags = {},
        sourceId,
        maxComposedSourceBytes,
        project,
      }: {
        featureFlags?: unknown;
        sourceId?: string;
        maxComposedSourceBytes?: number;
        project?: unknown;
      } = {},
    ): ParseResult {
      resolveDsl4FeatureFlags(inputFeatureFlags);
      if (!Number.isSafeInteger(maxComposedSourceBytes) || Number(maxComposedSourceBytes) < 1) {
        throw new TypeError('maxComposedSourceBytes must be a positive safe integer');
      }
      const {graph, nodes, discoveryOrder} = validateSourceGraph(inputGraph);
      const artifactSourceId = sourceId ?? graph.entryPath;
      if (
        typeof artifactSourceId !== 'string' ||
        artifactSourceId.length === 0 ||
        artifactSourceId.includes('\0')
      ) {
        throw new TypeError('sourceId must be a non-empty string without NUL');
      }
      const parsedNodes: Map<string, Dsl4ParsedGraphNode> = new Map();
      // Composition below runs only after `sourceDiagnostics` has been returned, so by then every
      // node in this map parsed cleanly.
      const composableNodes = parsedNodes as ReadonlyMap<string, Dsl4ComposableGraphNode>;
      const sourceDiagnostics: Dsl4Diagnostic[] = [];
      for (const sourcePath of discoveryOrder) {
        const parsed = parseGraphNode(nodes.get(sourcePath) as Dsl4SourceGraphNode);
        parsedNodes.set(sourcePath, parsed);
        sourceDiagnostics.push(...parsed.diagnostics);
      }
      if (sourceDiagnostics.length > 0) {
        return deepFreeze({
          ok: false as const,
          canonicalSource: '',
          diagnostics: sortDiagnostics(sourceDiagnostics, discoveryOrder),
        });
      }

      const composed = composeRawStory(graph, composableNodes);
      if (composed.diagnostics.length > 0) {
        return deepFreeze({
          ok: false as const,
          canonicalSource: '',
          diagnostics: sortDiagnostics(composed.diagnostics, discoveryOrder),
        });
      }
      const effectiveSource = stringify(composed.composed, {lineWidth: 0});
      const composedSourceBytes = textEncoder.encode(effectiveSource).byteLength;
      if (composedSourceBytes > Number(maxComposedSourceBytes)) {
        const entry = parsedNodes.get(graph.entryPath) as Dsl4ComposableGraphNode;
        return deepFreeze({
          ok: false as const,
          canonicalSource: effectiveSource,
          diagnostics: [
            diagnostic(
              'K4-SOURCE-LIMIT-BYTES-001',
              `Composed canonical source is ${composedSourceBytes} bytes and exceeds the ${maxComposedSourceBytes} byte limit`,
              graph.entryPath,
              '$',
              entry.document.contents,
              entry.lineCounter,
            ),
          ],
        });
      }
      const parsed = sourceFrontend.parse(effectiveSource, {
        sourceId: artifactSourceId,
        project,
        ...(graph.localization ? {localization: graph.localization} : {}),
      });
      if (!parsed.ok) {
        return deepFreeze({
          ...parsed,
          diagnostics: sortDiagnostics(
            projectDiagnostics(graph, composableNodes, parsed, artifactSourceId, composed.origins),
            [
              ...discoveryOrder,
              ...(graph.localization?.nodes.map(({sourcePath}) => sourcePath) ?? []),
            ],
          ),
        });
      }
      return deepFreeze({
        ...parsed,
        storyDocument: projectStoryOrigins(
          graph,
          composableNodes,
          // The single-source frontend already validated the document it returns on `ok`.
          parsed.storyDocument as unknown as Dsl4ComposedStoryDocument,
          artifactSourceId,
          composed.origins,
        ),
      });
    },
  });
}
