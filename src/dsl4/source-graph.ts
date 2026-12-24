import {isAlias, isMap, isPair, isScalar, isSeq, LineCounter, parseAllDocuments, visit} from 'yaml';

import {Dsl4ActionFragmentError, forEachDsl4ActionFragmentInclude} from './action-fragments.js';
import {
  canonicalizeDsl4LocalizedLocale,
  dsl4LocalizedPoseGuideFields,
  isDsl4LocalizedLineId,
  isDsl4LocalizedPoseGuideField,
  isDsl4LocalizedPoseName,
} from './localized-story.js';
import type {
  Dsl4LocalizedLabels,
  Dsl4LocalizedLine,
  Dsl4LocalizedPoseGuides,
} from './localized-story.js';
import {canonicalizeDsl4Source} from './source-canonicalizer.js';
import {dsl4SourceFilenameSuffixes, hasDsl4SourceFilenameSuffix} from './source-filename.js';
import {deepFreeze, sourceRangeForNode} from './story-document.js';
import {
  Dsl4IncludeEntriesError,
  placeDsl4IncludeSections,
  readDsl4IncludeSectionDeclaration,
} from './source-include-entries.js';
import type {
  Dsl4IncludeEntry,
  Dsl4IncludeSection,
  Dsl4IncludeSectionDeclaration,
} from './source-include-entries.js';
import {Dsl4StoryConstantError, readDsl4StoryConstants} from './story-constants.js';
import type {SourceRange} from './story-document.js';
import {encodeDsl4StoryPathSegment} from './story-path.js';

const namedDeclarationNamespaces = Object.freeze([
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
const singletonDeclarationNames = Object.freeze([
  'titleScreen',
  'ending',
  'stage',
  'presentation',
  'cover',
  'loading',
  'recognition',
  'controls',
  'viewport',
]);
const textDecoder = new TextDecoder('utf-8', {fatal: true});
const textEncoder = new TextEncoder();
const forbiddenMappingKeys = new Set(['__proto__', 'constructor', 'prototype']);

export const dsl4SourceGraphDefaultLimits = deepFreeze({
  maxSourceFiles: 64,
  maxSourceBytes: 1024 * 1024,
  maxTotalSourceBytes: 4 * 1024 * 1024,
  maxIncludeDepth: 32,
});

export class Dsl4SourceGraphError extends Error {
  readonly code: string;
  readonly sourceId: string | null;
  readonly sourcePath: string | null;
  readonly range: Readonly<SourceRange> | null;
  readonly related: readonly unknown[];
  readonly cycle: readonly string[];

  constructor(
    code: string,
    message: string,
    details: {
      sourceId?: string;
      sourcePath?: string;
      range?: SourceRange | undefined;
      related?: readonly unknown[];
      cycle?: readonly string[];
      cause?: unknown;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : {cause: details.cause});
    this.name = 'Dsl4SourceGraphError';
    this.code = code;
    this.sourceId = details.sourceId ?? null;
    this.sourcePath = details.sourcePath ?? null;
    this.range = details.range ? deepFreeze(structuredClone(details.range)) : null;
    this.related = deepFreeze(structuredClone(details.related ?? []));
    this.cycle = deepFreeze([...(details.cycle ?? [])]);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(
  code: string,
  message: string,
  details?: ConstructorParameters<typeof Dsl4SourceGraphError>[2],
): never {
  throw new Dsl4SourceGraphError(code, message, details);
}

function positiveSafeInteger(value: unknown, name: string) {
  if (!Number.isSafeInteger(value) || Number(value) < 1) {
    throw new TypeError(`${name} must be a positive safe integer`);
  }
  return Number(value);
}

function resolveLimits(input: unknown) {
  if (input !== undefined && !isRecord(input)) {
    throw new TypeError('DSL 4.0 Source Graph limits must be an object');
  }
  const limits = {
    ...dsl4SourceGraphDefaultLimits,
    ...(input as Record<string, unknown>),
  };
  const unknown = Object.keys(limits).filter(
    (key) => !Object.hasOwn(dsl4SourceGraphDefaultLimits, key),
  );
  if (unknown.length > 0) {
    throw new TypeError(`Unknown DSL 4.0 Source Graph limit: ${unknown.sort().join(', ')}`);
  }
  return deepFreeze({
    maxSourceFiles: positiveSafeInteger(limits.maxSourceFiles, 'maxSourceFiles'),
    maxSourceBytes: positiveSafeInteger(limits.maxSourceBytes, 'maxSourceBytes'),
    maxTotalSourceBytes: positiveSafeInteger(limits.maxTotalSourceBytes, 'maxTotalSourceBytes'),
    maxIncludeDepth: positiveSafeInteger(limits.maxIncludeDepth, 'maxIncludeDepth'),
  });
}

function pathText(value: unknown, name: string) {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0')) {
    fail('K4-SOURCE-PATH-001', `${name} must be a non-empty string without NUL`);
  }
  if (
    value.includes('\\') ||
    value.startsWith('/') ||
    /^[A-Za-z]:/u.test(value) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value)
  ) {
    fail('K4-SOURCE-PATH-001', `${name} must be a local POSIX relative path`);
  }
  return value;
}

function resolveSegments(baseSegments: readonly string[], reference: string, name: string) {
  const value = pathText(reference, name);
  const resolved = [...baseSegments];
  for (const segment of value.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (resolved.length === 0) {
        fail('K4-SOURCE-PATH-001', `${name} must not escape the project root`);
      }
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  if (resolved.length === 0) {
    fail('K4-SOURCE-PATH-001', `${name} must resolve to a project file`);
  }
  return resolved;
}

function sourceDirectorySegments(sourcePath: string) {
  const segments = resolveSegments([], sourcePath, 'sourcePath');
  segments.pop();
  return segments;
}

function requireSourceSuffix(sourcePath: string) {
  if (!hasDsl4SourceFilenameSuffix(sourcePath)) {
    fail(
      'K4-INCLUDE-PATH-001',
      `DSL source path must end with one of: ${dsl4SourceFilenameSuffixes.join(', ')}`,
      {sourceId: sourcePath, sourcePath},
    );
  }
  return sourcePath;
}

/** Resolve an include target relative to the source which declares it. */
export function resolveDsl4IncludePath(sourcePath: string, includePath: string) {
  const source = requireSourceSuffix(resolveSegments([], sourcePath, 'sourcePath').join('/'));
  const resolved = resolveSegments(
    sourceDirectorySegments(source),
    includePath,
    'include path',
  ).join('/');
  return requireSourceSuffix(resolved);
}

/** Resolve a local asset reference relative to the source which declares the asset. */
export function resolveDsl4SourceRelativeAssetPath(sourcePath: string, assetPath: string) {
  const source = requireSourceSuffix(resolveSegments([], sourcePath, 'sourcePath').join('/'));
  return resolveSegments(sourceDirectorySegments(source), assetPath, 'asset path').join('/');
}

function decodeSource(value: unknown, sourcePath: string, maxSourceBytes: number) {
  const byteLength =
    typeof value === 'string'
      ? textEncoder.encode(value).length
      : value instanceof Uint8Array
        ? value.byteLength
        : fail('K4-INCLUDE-READ-001', 'Source loader must return a string or Uint8Array', {
            sourceId: sourcePath,
            sourcePath,
          });
  if (byteLength > maxSourceBytes) {
    fail(
      'K4-SOURCE-SIZE-001',
      `Included source is ${byteLength} bytes and exceeds the ${maxSourceBytes} byte limit`,
      {sourceId: sourcePath, sourcePath},
    );
  }
  let text;
  try {
    text =
      typeof value === 'string'
        ? value
        : value instanceof Uint8Array
          ? textDecoder.decode(value)
          : '';
  } catch (error) {
    if (error instanceof Dsl4SourceGraphError) throw error;
    fail('K4-SOURCE-UTF8-001', 'Included source is not valid UTF-8', {
      sourceId: sourcePath,
      sourcePath,
      cause: error,
    });
  }
  const canonicalSource = canonicalizeDsl4Source(text);
  return {canonicalSource, byteLength};
}

function failDuplicateLocalizedEntry(
  locale: string,
  sceneId: string,
  id: string,
  kind: 'line' | 'label' | 'pose guide',
  current: Pick<Dsl4LocalizedLineOrigin, 'sourceId' | 'range'>,
  previous: Pick<Dsl4LocalizedLineOrigin, 'sourceId' | 'range'>,
): never {
  fail(
    `K4-LOCALIZATION-${kind.toUpperCase().replace(' ', '-')}-DUPLICATE`,
    `Language ${locale}: ${kind} ${encodeDsl4StoryPathSegment(sceneId)}/${id} is declared more than once`,
    {
      sourceId: current.sourceId,
      sourcePath: current.sourceId,
      range: current.range,
      related: [
        {
          message: `First declaration of the localized ${kind}`,
          sourceId: previous.sourceId,
          sourcePath: previous.sourceId,
          range: previous.range,
        },
      ],
    },
  );
}

function parseSourceDocument(canonicalSource: string, sourcePath: string, locale?: string) {
  const lineCounter = new LineCounter();
  const documents = parseAllDocuments(canonicalSource, {
    lineCounter,
    prettyErrors: false,
    strict: true,
    uniqueKeys: true,
    version: '1.2',
  });
  const document = documents[0];
  const yamlIssue = documents.flatMap((item) => [...item.errors, ...item.warnings])[0];
  if (locale && document && yamlIssue?.code === 'DUPLICATE_KEY') {
    // Retain both declaration ranges for a repeated translation key.
    for (const kind of ['line', 'label'] as const) {
      const lines = document.get(`${kind}s`, true);
      if (!isMap(lines)) continue;
      for (const {key, value} of lines.items) {
        if (!isScalar(key) || typeof key.value !== 'string' || !key.value || !isMap(value))
          continue;
        const firstLines = new Map<string, SourceRange>();
        for (const {key: lineKey} of value.items) {
          if (!isScalar(lineKey) || typeof lineKey.value !== 'string') continue;
          const range = sourceRangeForNode(lineKey, lineCounter);
          const first = firstLines.get(lineKey.value);
          if (first && range.start.offset === yamlIssue.pos[0]) {
            failDuplicateLocalizedEntry(
              locale,
              key.value,
              lineKey.value,
              kind,
              {sourceId: sourcePath, range},
              {sourceId: sourcePath, range: first},
            );
          }
          if (!first) firstLines.set(lineKey.value, range);
        }
      }
    }
  }
  if (yamlIssue || documents.length !== 1 || !document) {
    const range = yamlIssue?.pos
      ? sourceRangeForNode({range: yamlIssue.pos}, lineCounter)
      : sourceRangeForNode(document?.contents, lineCounter);
    fail(
      'K4-INCLUDE-YAML-001',
      yamlIssue?.message ?? 'Included source must contain exactly one YAML document',
      {sourceId: sourcePath, sourcePath, range},
    );
  }
  if (!isMap(document.contents)) {
    fail('K4-INCLUDE-SOURCE-001', 'Included source must be a top-level mapping', {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(document.contents, lineCounter),
    });
  }
  return {document, lineCounter};
}

/**
 * Discover only include edges. Declaration indexing and asset path resolution intentionally run
 * after cycle validation.
 */
function inspectIncludes(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
) {
  const includes: Dsl4SourceGraphEdge[] = [];
  const includeNode = document.get('include', true);
  const includeItems =
    includeNode === undefined ? [] : isSeq(includeNode) ? includeNode.items : [includeNode];
  const invalid = (node: unknown, message: string): never =>
    fail('K4-INCLUDE-001', message, {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(node ?? includeNode, lineCounter),
    });
  const plain: {specifier: string; node: unknown}[] = [];
  for (const node of includeItems) {
    if (!isScalar(node) || typeof node.value !== 'string' || node.value.length === 0)
      invalid(node, 'include must be a source path or a sequence of source paths');
    plain.push({specifier: (node as {value: string}).value, node});
  }
  // A top-level invalidate is the YAML form of "use this part" around includeBlocks.
  const sectionNode = document.get('invalidate', true);
  const sections: {declaration: Dsl4IncludeSectionDeclaration; nodes: unknown[]}[] = [];
  if (sectionNode !== undefined) {
    if (!isSeq(sectionNode) || sectionNode.items.length === 0)
      invalid(sectionNode, 'Top-level invalidate must be a non-empty sequence');
    for (const item of (sectionNode as {items: unknown[]}).items) {
      let declaration: Dsl4IncludeSectionDeclaration;
      try {
        declaration = readDsl4IncludeSectionDeclaration(
          isMap(item) ? item.toJS(document, {maxAliasCount: 0}) : item,
        );
      } catch (error) {
        if (!(error instanceof Dsl4IncludeEntriesError)) throw error;
        return invalid(item, error.message);
      }
      const pathsNode = (item as {getIn(path: unknown[], keep: true): unknown}).getIn(
        ['then', 'include'],
        true,
      );
      sections.push({
        declaration,
        nodes: isSeq(pathsNode) ? pathsNode.items : [pathsNode],
      });
    }
  }
  let placed;
  try {
    placed = placeDsl4IncludeSections(
      plain.map(({specifier}) => specifier),
      sections.map(({declaration}) => declaration),
    );
  } catch (error) {
    if (!(error instanceof Dsl4IncludeEntriesError)) throw error;
    return invalid(sectionNode, error.message);
  }
  // A constant condition reads the value this source declares in its own `constants`.
  let constants: Readonly<Record<string, unknown>> | undefined;
  const conditionOf = (condition: Dsl4IncludeSection['condition']): boolean => {
    if (typeof condition === 'boolean') return condition;
    try {
      constants ??= readDsl4StoryConstants(document.toJS({maxAliasCount: 0}));
    } catch (error) {
      if (!(error instanceof Dsl4StoryConstantError)) throw error;
      return invalid(document.get('constants', true), error.message);
    }
    const value = constants[condition.constant];
    if (typeof value !== 'boolean')
      invalid(
        sectionNode,
        value === undefined
          ? `invalidate condition names a constant this source does not declare: ${condition.constant}`
          : `Story constant ${condition.constant} must be a boolean to switch includes`,
      );
    return value as boolean;
  };
  const sectionAt = new Map(placed.sectionOrder.map((entry, written) => [entry, written]));
  let plainIndex = 0;
  placed.entries.forEach((entry, index) => {
    if (typeof entry === 'string') {
      const {node} = plain[plainIndex++]!;
      includes.push(resolveSourceEdge(sourcePath, entry, sourceRangeForNode(node, lineCounter)));
      return;
    }
    const {nodes} = sections[sectionAt.get(index)!]!;
    entry.paths.forEach((path, sectionIndex) => {
      includes.push({
        ...resolveSourceEdge(
          sourcePath,
          path,
          sourceRangeForNode(nodes[sectionIndex] ?? sectionNode, lineCounter),
        ),
        section: {
          entry: index,
          index: sectionIndex,
          enabled: conditionOf(entry.condition),
          ...(typeof entry.condition === 'boolean' ? {} : {constant: entry.condition.constant}),
        },
      });
    });
  });
  return deepFreeze(includes);
}

/**
 * Discover the action fragments a source includes where an action goes. They join the include
 * graph, so missing files, cycles and the depth limit are diagnosed as they are for documents.
 */
function inspectFragmentIncludes(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
) {
  const edges: Dsl4SourceGraphEdge[] = [];
  const range = (path: readonly (string | number)[]) => {
    for (let end = path.length; end >= 0; end--) {
      const node = document.getIn(path.slice(0, end), true);
      if (node) return sourceRangeForNode(node, lineCounter);
    }
    return sourceRangeForNode(document.contents, lineCounter);
  };
  let source: unknown;
  try {
    source = document.toJS({maxAliasCount: 0});
  } catch {
    // Aliases are not DSL YAML; the composing frontend reports them with their location.
    return edges;
  }
  try {
    forEachDsl4ActionFragmentInclude(source, (specifier, path) => {
      edges.push({...resolveSourceEdge(sourcePath, specifier, range(path)), fragment: true});
    });
  } catch (error) {
    if (!(error instanceof Dsl4ActionFragmentError)) throw error;
    fail(error.code, error.message, {sourceId: sourcePath, sourcePath, range: range(error.path)});
  }
  return edges;
}

/** Whether a source is an action fragment: a document that holds a top-level `actions`. */
function isActionFragmentSource({document}: ReturnType<typeof parseSourceDocument>) {
  return document.has('actions');
}

/** Group a source's include edges back into include entries, by resolved path. */
export function dsl4IncludeEntriesFromEdges(
  edges: readonly Dsl4SourceGraphEdge[],
): Dsl4IncludeEntry[] {
  const entries: Dsl4IncludeEntry[] = [];
  let section:
    {entry: number; condition: Dsl4IncludeSection['condition']; paths: string[]} | undefined;
  for (const edge of edges) {
    // Action fragments are written where an action goes, not in the document's include list.
    if (edge.fragment) continue;
    if (!edge.section) {
      section = undefined;
      entries.push(edge.path);
    } else if (section?.entry === edge.section.entry) {
      section.paths.push(edge.path);
    } else {
      section = {
        entry: edge.section.entry,
        condition:
          edge.section.constant === undefined
            ? edge.section.enabled
            : {constant: edge.section.constant},
        paths: [edge.path],
      };
      entries.push(section);
    }
  }
  return entries.map((entry) =>
    typeof entry === 'string' ? entry : {condition: entry.condition, paths: entry.paths},
  );
}

/** Whether an include edge is composed: a plain path, or a path in an ON section. */
export function isDsl4SourceGraphEdgeEnabled(edge: Dsl4SourceGraphEdge) {
  return edge.section?.enabled !== false;
}

function resolveSourceEdge(sourcePath: string, specifier: string, range: SourceRange) {
  let targetPath;
  try {
    targetPath = resolveDsl4IncludePath(sourcePath, specifier);
  } catch (error) {
    if (!(error instanceof Dsl4SourceGraphError)) throw error;
    fail(error.code, error.message, {sourceId: sourcePath, sourcePath, range, cause: error});
  }
  return {specifier, path: targetPath, sourceId: targetPath, range};
}

/** Track files do not pass through the common story's restricted YAML frontend. */
function validateLocalizedYaml(
  node: Parameters<typeof visit>[0],
  sourcePath: string,
  lineCounter: LineCounter,
) {
  const invalid = (code: string, message: string, at: unknown): never =>
    fail(code, message, {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(at, lineCounter),
    });
  visit(node, (_key, value) => {
    const yamlNode = value as {anchor?: unknown; tag?: unknown; key?: {value?: unknown}};
    if (isAlias(value) || yamlNode?.anchor) {
      invalid('K4-YAML-003', 'YAML aliases and anchors are not supported', value);
    }
    if (yamlNode?.tag) invalid('K4-YAML-005', 'Custom YAML tags are not supported', value);
    if (!isPair(value)) return;
    const key = String(yamlNode.key?.value);
    if (key === '<<') invalid('K4-YAML-004', 'YAML merge keys are not supported', value.key);
    if (forbiddenMappingKeys.has(key)) {
      invalid('K4-YAML-006', `Mapping key ${key} is not supported`, value.key);
    }
  });
}

function inspectLocalization(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
  entry: string,
  enabled: boolean,
) {
  const node = document.get('localization', true);
  if (node === undefined) return undefined;
  const invalid = (message: string, at: unknown = node, code = 'K4-LOCALIZATION-001'): never =>
    fail(code, message, {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(at, lineCounter),
    });
  if (!enabled)
    invalid('Localized stories require dsl4LocalizedStory', node, 'K4-LOCALIZATION-DISABLED');
  if (sourcePath !== entry) invalid('localization must be declared in the common entry source');
  if (!isMap(node)) return invalid('localization must be a mapping');
  validateLocalizedYaml(node, sourcePath, lineCounter);
  for (const {key} of node.items) {
    if (!isScalar(key) || !['default', 'tracks'].includes(String(key.value))) {
      invalid('localization accepts only default and tracks', key);
    }
  }
  const defaultNode = node.get('default', true);
  const defaultLocale =
    isScalar(defaultNode) && typeof defaultNode.value === 'string'
      ? canonicalizeDsl4LocalizedLocale(defaultNode.value)
      : undefined;
  if (defaultLocale === undefined) {
    return invalid('localization.default must be a valid language tag', defaultNode ?? node);
  }
  const tracksNode = node.get('tracks', true);
  if (!isMap(tracksNode) || tracksNode.items.length === 0) {
    return invalid(
      'localization.tracks must be a non-empty mapping of language tags to source paths',
      tracksNode ?? node,
    );
  }
  const tracks = new Map<string, Dsl4SourceGraphEdge>();
  for (const {key, value} of tracksNode.items) {
    const locale =
      isScalar(key) && typeof key.value === 'string'
        ? canonicalizeDsl4LocalizedLocale(key.value)
        : undefined;
    if (locale === undefined) {
      return invalid('localization.tracks keys must be valid language tags', key ?? tracksNode);
    }
    if (tracks.has(locale)) invalid(`Language ${locale} is declared more than once`, key);
    if (!isScalar(value) || typeof value.value !== 'string' || value.value.length === 0) {
      return invalid(`Language ${locale} must refer to a source path`, value ?? key);
    }
    tracks.set(
      locale,
      resolveSourceEdge(sourcePath, value.value, sourceRangeForNode(value, lineCounter)),
    );
  }
  if (!tracks.has(defaultLocale))
    invalid(
      `Default language ${defaultLocale} is not declared in localization.tracks`,
      defaultNode,
    );
  return {default: defaultLocale, tracks};
}

function inspectLocalizedLines(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
  locale: string,
) {
  const invalid = (message: string, node: unknown): never =>
    fail('K4-LOCALIZATION-TRACK-001', `Language ${locale}: ${message}`, {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(node, lineCounter),
    });
  if (!isMap(document.contents)) return invalid('Track must be a mapping', document.contents);
  for (const {key} of document.contents.items) {
    if (
      !isScalar(key) ||
      !['include', 'lines', 'labels', 'poseGuides'].includes(String(key.value))
    ) {
      invalid('Track documents accept only include, lines, labels and poseGuides', key);
    }
  }
  const lines = document.get('lines', true);
  if (
    lines === undefined &&
    ['include', 'labels', 'poseGuides'].some((section) => document.has(section))
  )
    return [];
  if (!isMap(lines))
    return invalid('Track lines must be a mapping of scene IDs', lines ?? document.contents);
  const inspected: {
    sceneId: string;
    id: string;
    value: Dsl4LocalizedLine;
    origin: Dsl4LocalizedLineOrigin;
  }[] = [];
  for (const {key: scene, value: sceneLines} of lines.items) {
    if (!isScalar(scene) || typeof scene.value !== 'string' || scene.value.length === 0) {
      return invalid('Expected a literal scene ID', scene ?? lines);
    }
    const sceneId = scene.value;
    if (!isMap(sceneLines))
      return invalid(`Scene ${sceneId} must contain a mapping of line IDs`, sceneLines ?? scene);
    for (const {key, value} of sceneLines.items) {
      if (!isScalar(key) || typeof key.value !== 'string' || !isDsl4LocalizedLineId(key.value)) {
        return invalid(`Scene ${sceneId} requires literal line IDs`, key ?? sceneLines);
      }
      const lineId = key.value;
      const fullId = `${encodeDsl4StoryPathSegment(sceneId)}/${lineId}`;
      if (!isMap(value)) return invalid(`Line ${fullId} must be a mapping`, value ?? key);
      for (const {key: field} of value.items) {
        if (!isScalar(field) || !['subtitle', 'voiceAsset'].includes(String(field.value))) {
          invalid(`Line ${fullId} accepts only subtitle and voiceAsset`, field ?? value);
        }
      }
      const subtitle = value.get('subtitle', true);
      const voiceAsset = value.get('voiceAsset', true);
      if (!isScalar(subtitle) || (subtitle.value !== null && typeof subtitle.value !== 'string')) {
        return invalid(`Line ${fullId} requires subtitle to be text or null`, subtitle ?? value);
      }
      if (
        !isScalar(voiceAsset) ||
        (voiceAsset.value !== null &&
          (typeof voiceAsset.value !== 'string' || voiceAsset.value.length === 0))
      ) {
        return invalid(
          `Line ${fullId} requires voiceAsset to be an asset ID or null`,
          voiceAsset ?? value,
        );
      }
      inspected.push({
        sceneId,
        id: lineId,
        value: {subtitle: subtitle.value, voiceAsset: voiceAsset.value},
        origin: {
          sourceId: sourcePath,
          range: sourceRangeForNode(key, lineCounter),
          subtitleRange: sourceRangeForNode(subtitle, lineCounter),
          voiceAssetRange: sourceRangeForNode(voiceAsset, lineCounter),
        },
      });
    }
  }
  return inspected;
}

function inspectLocalizedLabels(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
  locale: string,
) {
  const invalid = (message: string, node: unknown): never =>
    fail('K4-LOCALIZATION-LABEL-INVALID', `Language ${locale}: ${message}`, {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(node, lineCounter),
    });
  const labels = document.get('labels', true);
  const inspected: {
    sceneId: string;
    id: string;
    value: string;
    origin: {sourceId: string; range: SourceRange};
  }[] = [];
  if (labels === undefined) return inspected;
  if (!isMap(labels)) return invalid('Track labels must be a mapping of scene IDs', labels);
  for (const {key: scene, value: entries} of labels.items) {
    if (!isScalar(scene) || typeof scene.value !== 'string' || !scene.value)
      return invalid('Expected a literal scene ID', scene ?? labels);
    const sceneId = scene.value;
    if (!isMap(entries))
      return invalid(`Scene ${sceneId} must contain a mapping of label IDs`, entries ?? scene);
    for (const {key, value} of entries.items) {
      if (!isScalar(key) || typeof key.value !== 'string' || !isDsl4LocalizedLineId(key.value))
        return invalid(`Scene ${sceneId} requires literal label IDs`, key ?? entries);
      const id = key.value;
      if (!isScalar(value) || typeof value.value !== 'string' || !value.value.trim())
        return invalid(
          `Label ${encodeDsl4StoryPathSegment(sceneId)}/${id} requires non-empty text`,
          value ?? key,
        );
      inspected.push({
        sceneId,
        id,
        value: value.value,
        origin: {sourceId: sourcePath, range: sourceRangeForNode(key, lineCounter)},
      });
    }
  }
  return inspected;
}

/** Each entry is one text of one pose: the pose takes the scene's place, the field the ID's. */
function inspectLocalizedPoseGuides(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
  locale: string,
) {
  const invalid = (message: string, node: unknown): never =>
    fail('K4-LOCALIZATION-POSE-GUIDE-INVALID', `Language ${locale}: ${message}`, {
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(node, lineCounter),
    });
  const guides = document.get('poseGuides', true);
  const inspected: {
    sceneId: string;
    id: string;
    value: string;
    origin: {sourceId: string; range: SourceRange};
  }[] = [];
  if (guides === undefined) return inspected;
  if (!isMap(guides)) return invalid('Track poseGuides must be a mapping of pose names', guides);
  for (const {key: pose, value: entries} of guides.items) {
    if (!isScalar(pose) || typeof pose.value !== 'string' || !isDsl4LocalizedPoseName(pose.value))
      return invalid('Expected a literal pose name', pose ?? guides);
    const name = JSON.stringify(pose.value);
    if (!isMap(entries) || entries.items.length === 0)
      return invalid(`Pose ${name} must contain a mapping of guide texts`, entries ?? pose);
    for (const {key, value} of entries.items) {
      if (!isScalar(key) || !isDsl4LocalizedPoseGuideField(String(key.value)))
        return invalid(
          `Pose ${name} accepts only ${dsl4LocalizedPoseGuideFields.join(', ')}`,
          key ?? entries,
        );
      const id = String(key.value);
      if (!isScalar(value) || typeof value.value !== 'string' || !value.value.trim())
        return invalid(`Pose ${name} requires non-empty text for ${id}`, value ?? key);
      inspected.push({
        sceneId: pose.value,
        id,
        value: value.value,
        origin: {sourceId: sourcePath, range: sourceRangeForNode(key, lineCounter)},
      });
    }
  }
  return inspected;
}

/** Index declarations and resolve asset paths only after the complete include graph is acyclic. */
function inspectDeclarations(
  {document, lineCounter}: ReturnType<typeof parseSourceDocument>,
  sourcePath: string,
) {
  const declarations: {
    namespace: string;
    name: string;
    sourceId: string;
    sourcePath: string;
    range: import('./story-document.js').SourceRange;
  }[] = [];
  for (const namespace of namedDeclarationNamespaces) {
    const namespaceNode = document.get(namespace, true);
    if (!isMap(namespaceNode)) continue;
    for (const pair of namespaceNode.items) {
      if (!isScalar(pair.key) || typeof pair.key.value !== 'string') continue;
      declarations.push({
        namespace,
        name: pair.key.value,
        sourceId: sourcePath,
        sourcePath,
        range: sourceRangeForNode(pair.key, lineCounter),
      });
    }
  }
  for (const name of singletonDeclarationNames) {
    const node = document.get(name, true);
    if (node === undefined) continue;
    declarations.push({
      namespace: '$singleton',
      name,
      sourceId: sourcePath,
      sourcePath,
      range: sourceRangeForNode(node, lineCounter),
    });
  }

  const assetFiles: {
    assetId: string;
    sourceId: string;
    sourcePath: string;
    reference: string;
    path: string;
    range: import('./story-document.js').SourceRange;
  }[] = [];
  const assetsNode = document.get('assets', true);
  if (isMap(assetsNode)) {
    for (const pair of assetsNode.items) {
      if (!isScalar(pair.key) || typeof pair.key.value !== 'string' || !isMap(pair.value)) continue;
      const fileNode = pair.value.get('file', true);
      if (!isScalar(fileNode) || typeof fileNode.value !== 'string') continue;
      let resolvedPath;
      try {
        resolvedPath = resolveDsl4SourceRelativeAssetPath(sourcePath, fileNode.value);
      } catch (error) {
        if (!(error instanceof Dsl4SourceGraphError)) throw error;
        fail(error.code, error.message, {
          sourceId: sourcePath,
          sourcePath,
          range: sourceRangeForNode(fileNode, lineCounter),
          cause: error,
        });
      }
      assetFiles.push({
        assetId: pair.key.value,
        sourceId: sourcePath,
        sourcePath,
        reference: fileNode.value,
        path: resolvedPath,
        range: sourceRangeForNode(fileNode, lineCounter),
      });
    }
  }

  return deepFreeze({declarations, assetFiles});
}

/** One declaration a source contributes, and the location the duplicate check reports. */
export interface Dsl4SourceGraphDeclaration {
  readonly namespace: string;
  readonly name: string;
  readonly sourceId: string;
  readonly sourcePath: string;
  readonly range?: SourceRange;
}

export interface Dsl4SourceGraphEdge {
  readonly specifier: string;
  readonly path: string;
  readonly sourceId: string;
  readonly range: SourceRange;
  /**
   * Present when the source includes an action fragment where an action goes
   * (`include: {actions: …}`) rather than listing a document in its top-level `include`.
   */
  readonly fragment?: true;
  /**
   * Present when the path is listed in a top-level `invalidate` section. An OFF section's file
   * is read and kept (see `retainedNodes`), but it is not composed. `entry` is the position in the
   * composition order after placing sections by `after`.
   */
  readonly section?: {
    readonly entry: number;
    readonly index: number;
    readonly enabled: boolean;
    /** The story constant the section's condition names, if any. */
    readonly constant?: string;
  };
}

export interface Dsl4LocalizedLineOrigin {
  readonly sourceId: string;
  readonly range: SourceRange;
  readonly subtitleRange: SourceRange;
  readonly voiceAssetRange: SourceRange;
}

export interface Dsl4LocalizedTrackGraph {
  readonly entryPath: string;
  readonly entryRange: SourceRange;
  readonly declarationRange: SourceRange;
  readonly sourcePaths: readonly string[];
  readonly lines: Readonly<Record<string, Readonly<Record<string, Dsl4LocalizedLine>>>>;
  readonly origins: Readonly<Record<string, Readonly<Record<string, Dsl4LocalizedLineOrigin>>>>;
  readonly labels?: Dsl4LocalizedLabels;
  readonly labelOrigins?: Readonly<
    Record<string, Readonly<Record<string, Pick<Dsl4LocalizedLineOrigin, 'sourceId' | 'range'>>>>
  >;
  readonly poseGuides?: Dsl4LocalizedPoseGuides;
  /** Where each text of a pose's guide was written. */
  readonly poseGuideOrigins?: Readonly<
    Record<string, Readonly<Record<string, Pick<Dsl4LocalizedLineOrigin, 'sourceId' | 'range'>>>>
  >;
}

export interface Dsl4LocalizationGraph {
  readonly default: string;
  readonly tracks: Readonly<Record<string, Dsl4LocalizedTrackGraph>>;
  readonly nodes: readonly Dsl4SourceGraphNode[];
}

/**
 * One discovered source. Declarations and asset files are attached in a second pass, so they are
 * optional until that pass has run.
 */
export interface Dsl4SourceGraphNode extends Readonly<Record<string, unknown>> {
  readonly sourceId: string;
  readonly sourcePath: string;
  readonly baseDirectory: string;
  readonly canonicalSource: string;
  readonly byteLength: number;
  readonly includes: readonly Dsl4SourceGraphEdge[];
  readonly declarations?: readonly Dsl4SourceGraphDeclaration[];
  readonly assetFiles?: readonly unknown[];
}

function orderSources(
  entry: string,
  getNode: (path: string) => Dsl4SourceGraphNode | undefined,
  parent?: string,
  edgeFilter: (edge: Dsl4SourceGraphEdge) => boolean = isDsl4SourceGraphEdgeEnabled,
) {
  const visitState = new Map<string, 'visiting' | 'visited'>();
  const stack: string[] = [];
  const order: string[] = [];
  const depths = new Map<string, number>();
  if (parent !== undefined) {
    stack.push(parent);
    visitState.set(parent, 'visiting');
  }
  function visit(sourcePath: string): number {
    if (visitState.get(sourcePath) === 'visited') return depths.get(sourcePath) ?? 0;
    if (visitState.get(sourcePath) === 'visiting') {
      const cycle = [...stack.slice(stack.indexOf(sourcePath)), sourcePath];
      fail('K4-INCLUDE-CYCLE', `DSL include cycle: ${cycle.join(' -> ')}`, {
        sourceId: sourcePath,
        sourcePath,
        cycle,
      });
    }
    visitState.set(sourcePath, 'visiting');
    stack.push(sourcePath);
    let depth = 0;
    for (const edge of getNode(sourcePath)?.includes ?? [])
      if (edgeFilter(edge)) depth = Math.max(depth, 1 + visit(edge.path));
    stack.pop();
    visitState.set(sourcePath, 'visited');
    depths.set(sourcePath, depth);
    order.push(sourcePath);
    return depth;
  }
  return {includeDepth: visit(entry) + (parent === undefined ? 0 : 1), order};
}

function mergeLocalizedEntries<V, O extends {sourceId: string; range: SourceRange}>(
  locale: string,
  kind: 'line' | 'label' | 'pose guide',
  sourcePaths: readonly string[],
  getEntries: (path: string) => readonly {sceneId: string; id: string; value: V; origin: O}[],
) {
  const scenes = new Map<string, Map<string, {value: V; origin: O}>>();
  for (const sourcePath of sourcePaths) {
    for (const item of getEntries(sourcePath)) {
      let scene = scenes.get(item.sceneId);
      if (!scene) {
        scene = new Map();
        scenes.set(item.sceneId, scene);
      }
      const previous = scene.get(item.id);
      if (previous) {
        failDuplicateLocalizedEntry(
          locale,
          item.sceneId,
          item.id,
          kind,
          item.origin,
          previous.origin,
        );
      }
      scene.set(item.id, item);
    }
  }
  const map = <T>(select: (item: {value: V; origin: O}) => T) =>
    Object.fromEntries(
      Array.from(scenes, ([sceneId, scene]) => [
        sceneId,
        Object.fromEntries(Array.from(scene, ([id, item]) => [id, select(item)])),
      ]),
    );
  return {values: map((item) => item.value), origins: map((item) => item.origin)};
}

/**
 * Discover and validate one immutable DSL 4.0 Source Graph without loading assets or performing
 * schema, semantic, or runtime work.
 */
export async function createDsl4SourceGraph(
  entryPath: string,
  {
    readSource,
    limits: inputLimits,
    localizedStoryEnabled = false,
  }: {
    readSource?: (
      sourcePath: string,
      maxSourceBytes: number,
    ) => Promise<string | Uint8Array> | string | Uint8Array;
    limits?: Partial<typeof dsl4SourceGraphDefaultLimits> | undefined;
    localizedStoryEnabled?: boolean;
  } = {},
) {
  if (typeof readSource !== 'function') throw new TypeError('readSource must be a function');
  const read = readSource;
  if (typeof localizedStoryEnabled !== 'boolean')
    throw new TypeError('localizedStoryEnabled must be boolean');
  const limits = resolveLimits(inputLimits);
  const entry = requireSourceSuffix(resolveSegments([], entryPath, 'entryPath').join('/'));
  const loadedSources = new Map<
    string,
    {node: Dsl4SourceGraphNode; parsed: ReturnType<typeof parseSourceDocument>}
  >();
  const validatedTrackSources = new Set<string>();
  let totalSourceBytes = 0;
  type TrackReference = {sourcePath: string; range: SourceRange; locale: string};

  async function loadSource(sourcePath: string, referencedFrom?: TrackReference) {
    const existing = loadedSources.get(sourcePath);
    if (existing) return existing;
    if (loadedSources.size >= limits.maxSourceFiles) {
      fail('K4-INCLUDE-LIMIT-001', `Source Graph exceeds the ${limits.maxSourceFiles} file limit`, {
        sourceId: sourcePath,
        sourcePath,
      });
    }
    let loaded;
    try {
      loaded = await read(sourcePath, limits.maxSourceBytes);
    } catch (error) {
      const related = referencedFrom
        ? [
            {
              message: `Language ${referencedFrom.locale} reference to this localized source`,
              sourceId: referencedFrom.sourcePath,
              ...referencedFrom,
            },
          ]
        : undefined;
      if (error instanceof Dsl4SourceGraphError) {
        if (related === undefined) throw error;
        fail(error.code, error.message, {
          sourceId: error.sourceId ?? sourcePath,
          sourcePath: error.sourcePath ?? sourcePath,
          range: error.range ?? undefined,
          related: [...error.related, ...related],
          cycle: error.cycle,
          cause: error,
        });
      }
      fail('K4-INCLUDE-READ-001', 'Included source could not be read', {
        sourceId: sourcePath,
        sourcePath,
        ...(related && {related}),
        cause: error,
      });
    }
    const decoded = decodeSource(loaded, sourcePath, limits.maxSourceBytes);
    totalSourceBytes += decoded.byteLength;
    if (totalSourceBytes > limits.maxTotalSourceBytes) {
      fail(
        'K4-INCLUDE-LIMIT-001',
        `Source Graph exceeds the ${limits.maxTotalSourceBytes} total byte limit`,
        {sourceId: sourcePath, sourcePath},
      );
    }
    const parsed = parseSourceDocument(decoded.canonicalSource, sourcePath, referencedFrom?.locale);
    if (referencedFrom) {
      validateLocalizedYaml(parsed.document, sourcePath, parsed.lineCounter);
      validatedTrackSources.add(sourcePath);
    }
    const includes = [
      ...inspectIncludes(parsed, sourcePath),
      ...(referencedFrom ? [] : inspectFragmentIncludes(parsed, sourcePath)),
    ];
    const baseSegments = sourceDirectorySegments(sourcePath);
    const source = {
      parsed,
      node: deepFreeze({
        sourceId: sourcePath,
        sourcePath,
        baseDirectory: baseSegments.join('/'),
        canonicalSource: decoded.canonicalSource,
        byteLength: decoded.byteLength,
        includes,
      }),
    };
    loadedSources.set(sourcePath, source);
    return source;
  }

  /**
   * Load every source reachable from `startPath` in breadth-first order. The story follows OFF
   * include sections too, so their files are validated and kept for editing; localized tracks do
   * not.
   */
  async function discoverSources(
    startPath: string,
    trackReference?: TrackReference,
    followDisabled = false,
  ) {
    const scheduled = new Set([startPath]);
    const queue = [{path: startPath, referencedFrom: trackReference}];
    for (const {path, referencedFrom} of queue) {
      const source = await loadSource(path, referencedFrom);
      if (trackReference && !validatedTrackSources.has(path)) {
        validateLocalizedYaml(source.parsed.document, path, source.parsed.lineCounter);
        validatedTrackSources.add(path);
      }
      for (const edge of source.node.includes) {
        if (!followDisabled && !isDsl4SourceGraphEdgeEnabled(edge)) continue;
        if (scheduled.has(edge.path)) continue;
        scheduled.add(edge.path);
        queue.push({
          path: edge.path,
          referencedFrom: trackReference
            ? {sourcePath: path, range: edge.range, locale: trackReference.locale}
            : undefined,
        });
      }
    }
    return [...scheduled];
  }

  /**
   * A fragment holds only `actions` and is reached only where an action goes; a document listed
   * in `include` is never a fragment. The entry is a story, not a fragment.
   */
  function validateActionFragments(sourcePaths: readonly string[]) {
    for (const sourcePath of sourcePaths) {
      const {parsed, node} = loadedSources.get(sourcePath)!;
      if (isActionFragmentSource(parsed)) {
        const {document, lineCounter} = parsed;
        if (sourcePath === entry)
          fail('K4-FRAGMENT-SOURCE-001', 'The entry source cannot be an action fragment', {
            sourceId: sourcePath,
            sourcePath,
            range: sourceRangeForNode(document.get('actions', true), lineCounter),
          });
        const other = (document.contents as {items: {key: unknown}[]}).items.find(
          ({key}) => !isScalar(key) || key.value !== 'actions',
        );
        if (other)
          fail(
            'K4-FRAGMENT-SOURCE-001',
            'An action fragment holds only actions; declare everything else in another document',
            {sourceId: sourcePath, sourcePath, range: sourceRangeForNode(other.key, lineCounter)},
          );
        const actions = document.get('actions', true);
        if (
          !isSeq(actions) ||
          actions.items.some((item) => !isMap(item) || item.items.length !== 1)
        )
          fail('K4-FRAGMENT-SOURCE-001', 'actions must be a sequence of actions', {
            sourceId: sourcePath,
            sourcePath,
            range: sourceRangeForNode(actions, lineCounter),
          });
      }
      for (const edge of node.includes) {
        const target = loadedSources.get(edge.path);
        if (!target) continue;
        const fragment = isActionFragmentSource(target.parsed);
        if (edge.fragment && !fragment)
          fail(
            'K4-FRAGMENT-INCLUDE-002',
            `include: {actions: …} names ${edge.path}, which is not an action fragment (a document with only actions)`,
            {sourceId: sourcePath, sourcePath, range: edge.range},
          );
        if (!edge.fragment && fragment)
          fail(
            'K4-FRAGMENT-INCLUDE-002',
            `${edge.path} is an action fragment; include it where an action goes with include: {actions: …}`,
            {sourceId: sourcePath, sourcePath, range: edge.range},
          );
      }
    }
  }

  function validateDepth(includeDepth: number) {
    if (includeDepth > limits.maxIncludeDepth) {
      fail(
        'K4-INCLUDE-LIMIT-001',
        `Source Graph include depth ${includeDepth} exceeds the ${limits.maxIncludeDepth} limit`,
        {sourceId: entry, sourcePath: entry},
      );
    }
  }

  const root = await loadSource(entry);
  const localizationDeclaration = inspectLocalization(
    root.parsed,
    entry,
    entry,
    localizedStoryEnabled,
  );
  const retainedDiscoveryOrder = await discoverSources(entry, undefined, true);
  validateActionFragments(retainedDiscoveryOrder);
  const getNode = (path: string) => loadedSources.get(path)?.node;
  // Turning a section on must not create a cycle or exceed the depth limit, so check both with
  // every edge; the composed order and depth follow the composed edges only.
  validateDepth(orderSources(entry, getNode, undefined, () => true).includeDepth);
  const {includeDepth, order} = orderSources(entry, getNode);
  validateDepth(includeDepth);
  const discoveryOrder = composedDiscoveryOrder(entry, getNode);
  const composedPaths = new Set(discoveryOrder);
  const retainedPaths = retainedDiscoveryOrder.filter((path) => !composedPaths.has(path));

  const discovered = new Map(
    discoveryOrder.map((sourcePath) => {
      const source = loadedSources.get(sourcePath)!;
      if (sourcePath !== entry)
        inspectLocalization(source.parsed, sourcePath, entry, localizedStoryEnabled);
      return [
        sourcePath,
        deepFreeze({...source.node, ...inspectDeclarations(source.parsed, sourcePath)}),
      ];
    }),
  );

  let localization: Dsl4LocalizationGraph | undefined;
  if (localizationDeclaration) {
    const tracks = new Map<string, Dsl4LocalizedTrackGraph>();
    const trackNodes = new Map<string, Dsl4SourceGraphNode>();
    const linesByPath = new Map<string, ReturnType<typeof inspectLocalizedLines>>();
    const labelsByPath = new Map<string, ReturnType<typeof inspectLocalizedLabels>>();
    const poseGuidesByPath = new Map<string, ReturnType<typeof inspectLocalizedPoseGuides>>();
    for (const [locale, edge] of localizationDeclaration.tracks) {
      const sourcePaths = await discoverSources(edge.path, {
        sourcePath: entry,
        range: edge.range,
        locale,
      });
      validateDepth(orderSources(edge.path, getNode, entry).includeDepth);
      const trackEntry = loadedSources.get(edge.path)!.parsed;
      const merged = mergeLocalizedEntries(locale, 'line', sourcePaths, (path) => {
        const source = loadedSources.get(path)!;
        trackNodes.set(path, source.node);
        const cached = linesByPath.get(path);
        if (cached) return cached;
        const lines = inspectLocalizedLines(source.parsed, path, locale);
        linesByPath.set(path, lines);
        return lines;
      });
      const labels = mergeLocalizedEntries(locale, 'label', sourcePaths, (path) => {
        const cached = labelsByPath.get(path);
        if (cached) return cached;
        const entries = inspectLocalizedLabels(loadedSources.get(path)!.parsed, path, locale);
        labelsByPath.set(path, entries);
        return entries;
      });
      const poseGuides = mergeLocalizedEntries(locale, 'pose guide', sourcePaths, (path) => {
        const cached = poseGuidesByPath.get(path);
        if (cached) return cached;
        const entries = inspectLocalizedPoseGuides(loadedSources.get(path)!.parsed, path, locale);
        poseGuidesByPath.set(path, entries);
        return entries;
      });
      tracks.set(locale, {
        entryPath: edge.path,
        entryRange: sourceRangeForNode(trackEntry.document.contents, trackEntry.lineCounter),
        declarationRange: edge.range,
        sourcePaths,
        lines: merged.values,
        origins: merged.origins,
        ...(Object.keys(labels.values).length
          ? {labels: labels.values, labelOrigins: labels.origins}
          : {}),
        ...(Object.keys(poseGuides.values).length
          ? {poseGuides: poseGuides.values, poseGuideOrigins: poseGuides.origins}
          : {}),
      });
    }
    localization = {
      default: localizationDeclaration.default,
      tracks: Object.fromEntries(tracks),
      nodes: [...trackNodes.values()],
    };
  }

  const declarationIndex: Map<string, Dsl4SourceGraphDeclaration> = new Map();
  for (const node of discovered.values()) {
    for (const declaration of node.declarations ?? []) {
      const key = `${declaration.namespace}\0${declaration.name}`;
      const previous = declarationIndex.get(key);
      if (previous) {
        const label =
          declaration.namespace === '$singleton'
            ? declaration.name
            : `${declaration.namespace}.${declaration.name}`;
        fail('K4-DECLARATION-DUPLICATE', `${label} is declared more than once`, {
          sourceId: declaration.sourceId,
          sourcePath: declaration.sourcePath,
          range: declaration.range,
          related: [previous],
        });
      }
      declarationIndex.set(key, declaration);
    }
  }

  const nodes = order.map((sourcePath) => discovered.get(sourcePath));
  // Sources reachable only through OFF include sections. They are parsed but not composed, and
  // their declarations do not enter the index; writers keep them so the section can be turned on.
  const retainedNodes = retainedPaths.map((sourcePath) => loadedSources.get(sourcePath)!.node);
  return deepFreeze({
    formatVersion: 1,
    entryPath: entry,
    discoveryOrder,
    order,
    sourceCount: nodes.length,
    totalSourceBytes: nodes.reduce((sum, node) => sum + (node?.byteLength ?? 0), 0),
    includeDepth,
    nodes,
    declarations: [...declarationIndex.values()],
    assetFiles: nodes.flatMap((node) => node?.assetFiles ?? []),
    limits,
    ...(localization === undefined ? {} : {localization}),
    ...(retainedNodes.length ? {retainedNodes} : {}),
  });
}

/** The breadth-first order of the sources composed from `entry`, as discovery visits them. */
function composedDiscoveryOrder(
  entry: string,
  getNode: (path: string) => Dsl4SourceGraphNode | undefined,
) {
  const scheduled = new Set([entry]);
  const queue = [entry];
  for (const path of queue) {
    for (const edge of getNode(path)?.includes ?? []) {
      if (!isDsl4SourceGraphEdgeEnabled(edge) || scheduled.has(edge.path)) continue;
      scheduled.add(edge.path);
      queue.push(edge.path);
    }
  }
  return queue;
}
