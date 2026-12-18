import {dsl4StandardProductionFeatureFlags as standard} from '../dsl4/feature-flags.js';
export {serializeDsl4CanonicalDocument} from '../dsl4/canonical-document.js';
import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {canonicalizeDsl4Source} from '../dsl4/source-canonicalizer.js';
import {formatDsl4DiagnosticClipboard} from '../dsl4/diagnostic-projection.js';
import {createDsl4SourceGraphFrontend} from '../dsl4/source-graph-frontend.js';
import {Dsl4SourceGraphError} from '../dsl4/source-graph.js';
import {
  dsl4SourceDeclaresIncludes,
  dsl4SourceDeclaresLocalization,
} from '../dsl4/source-include-detection.js';
import {deepFreeze} from '../dsl4/story-document.js';
import type {Dsl4SourceFrontend} from '../dsl4/source-frontend.js';
import {loadDsl4BuildSourceGraph} from './dsl4-source-graph.js';
import {Sb3BuilderError} from './errors.js';

const textDecoder = new TextDecoder('utf-8', {fatal: true});
const textEncoder = new TextEncoder();

export class Dsl4ValidationInternalError extends Error {
  code: string;
  exitCode: number;

  constructor(message: string, options: {cause?: unknown} = {}) {
    super(message, {cause: options.cause});
    this.name = 'Dsl4ValidationInternalError';
    this.code = 'K4-VALIDATE-INTERNAL-001';
    this.exitCode = 2;
  }
}

function sourceDiagnostic(code: string, message: string, sourceId: string) {
  return deepFreeze({
    version: 1,
    code,
    severity: 'error',
    message,
    sourceId,
    range: {
      start: {line: 1, column: 1, offset: 0},
      end: {line: 1, column: 1, offset: 0},
    },
    path: '$',
    related: [],
  });
}

function sourceFailure(sourceId: string, diagnostic: ReturnType<typeof sourceDiagnostic>) {
  return deepFreeze({
    version: 1,
    ok: false,
    sourceId,
    byteLength: null,
    diagnostics: [diagnostic],
  });
}

function graphDiagnostic(error: Dsl4SourceGraphError, fallbackSourceId: string) {
  const diagnostic = sourceDiagnostic(
    error.code,
    error.message,
    error.sourceId ?? fallbackSourceId,
  );
  return {
    ...diagnostic,
    ...(error.range ? {range: error.range} : {}),
    related: error.related.flatMap((location) => {
      if (
        !location ||
        typeof location !== 'object' ||
        !('sourceId' in location) ||
        typeof location.sourceId !== 'string' ||
        !('range' in location) ||
        !location.range
      )
        return [];
      return [
        {
          sourceId: location.sourceId,
          range: location.range,
          path: 'path' in location && typeof location.path === 'string' ? location.path : '$',
          message:
            'message' in location && typeof location.message === 'string'
              ? location.message
              : 'Related declaration',
        },
      ];
    }),
  };
}

/** Validate disk source through the production DSL 4.0 frontend. */
export async function validateDsl4SourceFile({
  input,
  sourceFrontend,
  maxSourceBytes,
  sourceId = 'main',
  localizedStoryEnabled = standard.dsl4LocalizedStory,
  actionMacrosEnabled = standard.dsl4ActionMacros,
}: {
  input: string | URL;
  sourceFrontend: Dsl4SourceFrontend;
  maxSourceBytes: number;
  sourceId?: string;
  localizedStoryEnabled?: boolean;
  actionMacrosEnabled?: boolean;
}) {
  if (!(typeof input === 'string' || input instanceof URL)) {
    throw new TypeError('input must be a filesystem path or file URL');
  }
  if (!sourceFrontend || typeof sourceFrontend.parse !== 'function') {
    throw new TypeError('sourceFrontend must provide parse');
  }
  if (!Number.isSafeInteger(maxSourceBytes) || maxSourceBytes < 1) {
    throw new TypeError('maxSourceBytes must be a positive safe integer');
  }
  if (typeof sourceId !== 'string' || sourceId.length === 0) {
    throw new TypeError('sourceId must be a non-empty string');
  }
  if (typeof localizedStoryEnabled !== 'boolean') {
    throw new TypeError('localizedStoryEnabled must be boolean');
  }
  if (typeof actionMacrosEnabled !== 'boolean') {
    throw new TypeError('actionMacrosEnabled must be boolean');
  }

  const maxRawBytes =
    maxSourceBytes > (Number.MAX_SAFE_INTEGER - 3) / 2
      ? Number.MAX_SAFE_INTEGER
      : maxSourceBytes * 2 + 3;
  let sourceState;
  try {
    sourceState = await stat(input);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return sourceFailure(
        sourceId,
        sourceDiagnostic('K4-SOURCE-MISSING', 'DSL 4.0 source is missing', sourceId),
      );
    }
    throw new Dsl4ValidationInternalError('Could not read the DSL 4.0 source', {cause: error});
  }
  if (!sourceState.isFile()) {
    throw new Dsl4ValidationInternalError('DSL 4.0 source is not a regular file');
  }

  // Canonicalization can remove at most one BOM and one byte per CRLF pair.
  if (sourceState.size > maxRawBytes) {
    return sourceFailure(
      sourceId,
      sourceDiagnostic(
        'K4-SOURCE-TOO-LARGE',
        `Canonical DSL 4.0 source exceeds ${maxSourceBytes} bytes`,
        sourceId,
      ),
    );
  }

  let bytes;
  try {
    bytes = await readFile(input);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return sourceFailure(
        sourceId,
        sourceDiagnostic('K4-SOURCE-MISSING', 'DSL 4.0 source is missing', sourceId),
      );
    }
    throw new Dsl4ValidationInternalError('Could not read the DSL 4.0 source', {cause: error});
  }
  if (bytes.byteLength > maxRawBytes) {
    return sourceFailure(
      sourceId,
      sourceDiagnostic(
        'K4-SOURCE-TOO-LARGE',
        `Canonical DSL 4.0 source exceeds ${maxSourceBytes} bytes`,
        sourceId,
      ),
    );
  }

  let decoded;
  try {
    decoded = textDecoder.decode(bytes);
  } catch {
    return sourceFailure(
      sourceId,
      sourceDiagnostic('K4-SOURCE-UTF8-001', 'DSL 4.0 source is not valid UTF-8', sourceId),
    );
  }
  const canonicalSource = canonicalizeDsl4Source(decoded);
  const byteLength = textEncoder.encode(canonicalSource).byteLength;
  if (byteLength > maxSourceBytes) {
    return sourceFailure(
      sourceId,
      sourceDiagnostic(
        'K4-SOURCE-TOO-LARGE',
        `Canonical DSL 4.0 source exceeds ${maxSourceBytes} bytes`,
        sourceId,
      ),
    );
  }

  let parsed;
  try {
    if (
      (localizedStoryEnabled && dsl4SourceDeclaresLocalization(canonicalSource)) ||
      dsl4SourceDeclaresIncludes(canonicalSource)
    ) {
      const inputPath = typeof input === 'string' ? input : fileURLToPath(input);
      const graph = await loadDsl4BuildSourceGraph(
        path.dirname(inputPath),
        {manifest: {path: path.basename(inputPath)}, descriptor: {text: canonicalSource}},
        {limits: {maxSourceBytes}, localizedStoryEnabled},
      );
      parsed = createDsl4SourceGraphFrontend(sourceFrontend).parse(graph, {
        sourceId,
        maxComposedSourceBytes: maxSourceBytes,
      });
    } else {
      parsed = sourceFrontend.parse(canonicalSource, {sourceId});
    }
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.ok !== 'boolean' ||
      !Array.isArray(parsed.diagnostics) ||
      (parsed.ok && (!parsed.storyDocument || typeof parsed.storyDocument !== 'object'))
    ) {
      throw new TypeError('source frontend returned an invalid result');
    }
  } catch (error) {
    if (error instanceof Sb3BuilderError && error.cause instanceof Dsl4SourceGraphError) {
      return deepFreeze({
        version: 1,
        ok: false,
        sourceId,
        byteLength,
        canonicalSource,
        diagnostics: [graphDiagnostic(error.cause, sourceId)],
      });
    }
    throw new Dsl4ValidationInternalError('DSL 4.0 source validation failed internally', {
      cause: error,
    });
  }
  return deepFreeze({
    version: 1,
    ok: parsed.ok,
    sourceId,
    byteLength,
    canonicalSource,
    diagnostics: parsed.diagnostics,
    ...(parsed.ok ? {storyDocument: parsed.storyDocument} : {}),
  });
}

export function formatDsl4Diagnostic(diagnostic: Record<string, unknown>, displaySource: string) {
  const primary = formatDsl4DiagnosticClipboard({...diagnostic, displayName: displaySource});
  const related: unknown[] = Array.isArray(diagnostic.related) ? diagnostic.related : [];
  return [
    primary,
    ...related.flatMap((location) => {
      if (
        !location ||
        typeof location !== 'object' ||
        !('sourceId' in location) ||
        typeof location.sourceId !== 'string' ||
        !('range' in location) ||
        !location.range ||
        typeof location.range !== 'object' ||
        !('start' in location.range)
      )
        return [];
      const {start} = location.range;
      if (!start || typeof start !== 'object' || !('line' in start) || !('column' in start))
        return [];
      const source = location.sourceId === diagnostic.sourceId ? displaySource : location.sourceId;
      const message =
        'message' in location && typeof location.message === 'string'
          ? location.message
          : 'Related declaration';
      return [`  ${source}:${Number(start.line)}:${Number(start.column)}: ${message}`];
    }),
  ].join('\n');
}

export function serializeDsl4ValidationResult(
  result: Awaited<ReturnType<typeof validateDsl4SourceFile>>,
) {
  return `${JSON.stringify({
    version: 1,
    ok: result.ok,
    sourceId: result.sourceId,
    byteLength: result.byteLength,
    diagnostics: result.diagnostics,
  })}\n`;
}
