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

import {resolveDsl4FeatureFlags} from './feature-flags.js';
import type {Dsl4Diagnostic, Dsl4SourceFrontend, ParseResult} from './source-frontend.js';
import {dsl4NamedSourceSections, dsl4SingletonSourceSections} from './source-graph.js';
import {createStoryDocument, deepFreeze, sourceRangeForNode} from './story-document.js';
import type {SourceRange} from './story-document.js';
import {encodeDsl4StoryPathSegment} from './story-path.js';

const namedDeclarationNamespaces = new Set(dsl4NamedSourceSections);
const singletonDeclarationNames = new Set(dsl4SingletonSourceSections);
const allowedTopLevelKeys = new Set([
  'include',
  'kamishibai',
  ...namedDeclarationNamespaces,
  ...singletonDeclarationNames,
]);
const trackTopLevelKeys = new Set(['include', 'lines']);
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
  trackSources?: Readonly<Record<string, readonly string[]>>;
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
  if (
    input.trackSources !== undefined &&
    (!isRecord(input.trackSources) ||
      Object.values(input.trackSources).some(
        (paths) =>
          !Array.isArray(paths) ||
          paths.some((sourcePath) => sourcePath === input.entryPath || !nodes.has(sourcePath)),
      ))
  ) {
    throw new TypeError('Source Graph language tracks must reference discovered source nodes');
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
function parseGraphNode(
  node: Dsl4SourceGraphNode,
  allowedKeys: ReadonlySet<string>,
): Dsl4ParsedGraphNode {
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
    if (!allowedKeys.has(pair.key.value)) {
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

interface GraphOrigin {
  sourceId: string;
  range: SourceRange;
}

function storyPointer(segments: readonly (string | number)[]) {
  return '/' + segments.map((segment) => encodeDsl4StoryPathSegment(String(segment))).join('/');
}

function composeLocalizedTracks(
  composed: Record<string, unknown>,
  graph: Dsl4SourceGraphView,
  parsedNodes: ReadonlyMap<string, Dsl4ComposableGraphNode>,
  diagnostics: Dsl4Diagnostic[],
) {
  const origins = new Map<string, GraphOrigin>();
  if (!isRecord(composed.localization) || !isRecord(composed.localization.tracks)) return origins;
  const tracks = composed.localization.tracks;
  for (const [language, paths] of Object.entries(graph.trackSources ?? {})) {
    if (!Object.hasOwn(tracks, language) || typeof tracks[language] !== 'string') continue;
    const linesByScene: Record<string, Record<string, unknown>> = Object.create(null);
    for (const sourcePath of paths) {
      const parsed = parsedNodes.get(sourcePath)!;
      if (!Object.hasOwn(parsed.raw, 'lines')) continue;
      const scopes = parsed.raw.lines;
      if (!isRecord(scopes)) {
        diagnostics.push(
          diagnostic(
            'K4-LOCALIZATION-LINES-001',
            `Language ${language} lines must be a mapping`,
            sourcePath,
            '$.lines',
            parsed.document.getIn(['lines'], true),
            parsed.lineCounter,
          ),
        );
        continue;
      }
      for (const [sceneId, lines] of Object.entries(scopes)) {
        const scenePath = ['lines', sceneId];
        if (!sceneId || !isRecord(lines)) {
          diagnostics.push(
            diagnostic(
              'K4-LOCALIZATION-LINES-001',
              sceneId
                ? `Language ${language}, scene ${sceneId} lines must be a mapping`
                : `Language ${language} contains an empty scene ID`,
              sourcePath,
              sceneId ? storyPointer(scenePath) : '$.lines',
              parsed.document.getIn(scenePath, true),
              parsed.lineCounter,
            ),
          );
          continue;
        }
        const targetLines = (linesByScene[sceneId] ??= Object.create(null));
        for (const [lineId, line] of Object.entries(lines)) {
          const sourceSegments = [...scenePath, lineId];
          const composedPath = storyPointer([
            'localization',
            'tracks',
            language,
            ...sourceSegments,
          ]);
          const lineNode = parsed.document.getIn(sourceSegments, true);
          const previous = origins.get(composedPath);
          if (previous) {
            diagnostics.push({
              ...diagnostic(
                'K4-LOCALIZATION-LINE-DUPLICATE',
                `Language ${language}, line ${sceneId}/${lineId} is declared more than once`,
                sourcePath,
                storyPointer(sourceSegments),
                lineNode,
                parsed.lineCounter,
              ),
              related: [
                {
                  ...previous,
                  message: 'First line declaration',
                  path: storyPointer(sourceSegments),
                },
              ],
            });
            continue;
          }
          targetLines[lineId] = structuredClone(line);
          origins.set(composedPath, {
            sourceId: sourcePath,
            range: sourceRangeForNode(lineNode, parsed.lineCounter),
          });
          for (const field of ['subtitle', 'voiceAsset']) {
            const fieldNode = parsed.document.getIn([...sourceSegments, field], true);
            if (fieldNode)
              origins.set(`${composedPath}/${field}`, {
                sourceId: sourcePath,
                range: sourceRangeForNode(fieldNode, parsed.lineCounter),
              });
          }
        }
      }
    }
    tracks[language] = {lines: linesByScene};
  }
  return origins;
}

function composeRawStory(
  graph: Dsl4SourceGraphView,
  parsedNodes: ReadonlyMap<string, Dsl4ComposableGraphNode>,
) {
  const composed: Record<string, unknown> = {};
  const diagnostics: Dsl4Diagnostic[] = [];
  const trackFiles = new Set(Object.values(graph.trackSources ?? {}).flat());
  const assetPaths = new Map<string, Dsl4SourceGraphAssetFile>(
    graph.assetFiles.map((asset) => [`${asset.sourcePath}\0${asset.assetId}`, asset]),
  );

  for (const sourcePath of graph.discoveryOrder) {
    if (trackFiles.has(sourcePath)) continue;
    const parsed = parsedNodes.get(sourcePath);
    // Every discovery path was parsed into this map before composition began.
    if (!parsed) continue;
    const raw = parsed.raw;
    for (const [name, value] of Object.entries(raw)) {
      if (name === 'include') continue;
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
        for (const [id, declaration] of Object.entries(value)) {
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
  const localizationOrigins = composeLocalizedTracks(composed, graph, parsedNodes, diagnostics);
  return {composed, diagnostics, localizationOrigins};
}

function projectStoryOrigins(
  graph: Dsl4SourceGraphView,
  parsedNodes: ReadonlyMap<string, Dsl4ComposableGraphNode>,
  storyDocument: Dsl4ComposedStoryDocument,
  artifactSourceId: string,
  localizationOrigins: ReadonlyMap<string, GraphOrigin>,
) {
  const trackFiles = new Set(Object.values(graph.trackSources ?? {}).flat());
  const knownOrigins: Record<string, {sourceId: string; range: unknown}> = {};
  for (const sourcePath of graph.discoveryOrder) {
    if (trackFiles.has(sourcePath)) continue;
    const parsed = parsedNodes.get(sourcePath);
    // Every discovery path was parsed into this map before composition began.
    if (!parsed) continue;
    const raw = parsed.raw;
    const partialStory = {
      ...raw,
      scenes: isRecord(raw.scenes) ? raw.scenes : {},
    } as Record<string, unknown>;
    delete partialStory.include;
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

  for (const [path, origin] of localizationOrigins) knownOrigins[path] = origin;
  const rootOrigin = knownOrigins['/'];
  if ((storyDocument.metadata as Record<string, unknown> | undefined)?.narrativeControl === true) {
    for (const scene of storyDocument.scenes) {
      const declaration = graph.declarations.find(
        (entry) => entry.namespace === 'scenes' && entry.name === scene.id,
      );
      const parsed = parsedNodes.get(declaration?.sourcePath ?? graph.entryPath);
      if (!parsed) continue;
      for (const action of scene.actions) {
        const narrative = (action as unknown as Record<string, unknown>).narrative as
          import('./narrative-control.js').NarrativeOrigin | undefined;
        if (!narrative) continue;
        const range = sourceRangeForNode(
          parsed.document.getIn(narrative.path, true),
          parsed.lineCounter,
        );
        for (const path of Object.keys(storyDocument.sourceMap as Record<string, unknown>)) {
          if (path === action.id || path.startsWith(`${action.id}/`))
            knownOrigins[path] = {sourceId: declaration?.sourcePath ?? graph.entryPath, range};
        }
      }
    }
  }
  const sourceMap: Record<string, unknown> = {};
  const sourceOrigins: Record<string, unknown> = {};
  for (const [storyPath, generatedRange] of Object.entries(
    storyDocument.sourceMap as Record<string, unknown>,
  )) {
    const origin = knownOrigins[storyPath] ?? rootOrigin;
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
  localizationOrigins: ReadonlyMap<string, GraphOrigin>,
) {
  const declarationOrigins = new Map<string, Dsl4SourceGraphDeclaration>(
    graph.declarations.map((declaration) => [
      `${declaration.namespace}\0${declaration.name}`,
      declaration,
    ]),
  );
  function projectLocation(value: Pick<Dsl4Diagnostic, 'path' | 'range'>) {
    const segments = value.path?.startsWith('/')
      ? jsonPointerSegments(value.path)
      : jsonPathSegments(value.path ?? '$');
    if (segments[0] === 'localization') {
      for (let length = segments.length; length >= 6; length -= 1) {
        const original = localizationOrigins.get(storyPointer(segments.slice(0, length)));
        if (original) return original;
      }
    }
    const section = segments[0];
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
      sourceId,
      range:
        parsed?.lineCounter && node
          ? sourceRangeForNode(node, parsed.lineCounter)
          : (declaration?.range ?? value.range),
    };
  }
  return input.diagnostics.map((diagnostic) => ({
    ...diagnostic,
    ...projectLocation(diagnostic),
    related: diagnostic.related.map((location) =>
      isRecord(location) && typeof location.path === 'string'
        ? {
            ...location,
            ...projectLocation({range: diagnostic.range, ...location, path: location.path}),
          }
        : location,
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
      const trackFiles = new Set(Object.values(graph.trackSources ?? {}).flat());
      for (const sourcePath of discoveryOrder) {
        const parsed = parseGraphNode(
          nodes.get(sourcePath) as Dsl4SourceGraphNode,
          trackFiles.has(sourcePath) ? trackTopLevelKeys : allowedTopLevelKeys,
        );
        parsedNodes.set(sourcePath, parsed);
        sourceDiagnostics.push(...parsed.diagnostics);
      }
      if (sourceDiagnostics.length > 0) {
        return deepFreeze({
          ok: false,
          canonicalSource: '',
          diagnostics: sortDiagnostics(sourceDiagnostics, discoveryOrder),
        });
      }

      const composed = composeRawStory(graph, composableNodes);
      if (composed.diagnostics.length > 0) {
        return deepFreeze({
          ok: false,
          canonicalSource: '',
          diagnostics: sortDiagnostics(composed.diagnostics, discoveryOrder),
        });
      }
      const effectiveSource = stringify(composed.composed, {lineWidth: 0});
      const composedSourceBytes = textEncoder.encode(effectiveSource).byteLength;
      if (composedSourceBytes > Number(maxComposedSourceBytes)) {
        const entry = parsedNodes.get(graph.entryPath) as Dsl4ComposableGraphNode;
        return deepFreeze({
          ok: false,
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
      const parsed = sourceFrontend.parse(effectiveSource, {sourceId: artifactSourceId, project});
      if (!parsed.ok) {
        return deepFreeze({
          ...parsed,
          diagnostics: sortDiagnostics(
            projectDiagnostics(graph, composableNodes, parsed, composed.localizationOrigins),
            discoveryOrder,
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
          composed.localizationOrigins,
        ),
      });
    },
  });
}
