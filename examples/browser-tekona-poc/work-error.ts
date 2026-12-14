/**
 * Worker からページへエラーを渡す形。`postMessage` は Error の独自プロパティを落とすので、
 * `name`・`code`・`stage`・`diagnostics`（Dsl4BuildError の位置つき診断）を値として送り、ページで付け直す。
 */
export interface WorkErrorRecord {
  readonly name: string;
  readonly message: string;
  readonly code: string | null;
  readonly stage: string | null;
  readonly diagnostics: readonly unknown[] | null;
}

/** エラーで付け直す項目。`diagnostics` は Dsl4BuildError だけが持つ。 */
export type WorkError = Error & {
  readonly code: string | null;
  readonly stage: string | null;
  readonly diagnostics: readonly unknown[] | null;
};

export function describeWorkError(error: unknown): WorkErrorRecord {
  const failure = (typeof error === 'object' && error !== null ? error : {}) as {
    name?: unknown;
    message?: unknown;
    code?: unknown;
    stage?: unknown;
    diagnostics?: unknown;
  };
  let diagnostics: readonly unknown[] | null = null;
  if (Array.isArray(failure.diagnostics)) {
    try {
      diagnostics = structuredClone(failure.diagnostics) as unknown[];
    } catch {
      diagnostics = JSON.parse(JSON.stringify(failure.diagnostics)) as unknown[];
    }
  }
  return {
    name: typeof failure.name === 'string' ? failure.name : 'Error',
    message: typeof failure.message === 'string' ? failure.message : String(error),
    code: typeof failure.code === 'string' ? failure.code : null,
    stage: typeof failure.stage === 'string' ? failure.stage : null,
    diagnostics,
  };
}

export function restoreWorkError(record: WorkErrorRecord): WorkError {
  if (record.name === 'AbortError') return new DOMException(record.message, 'AbortError') as never;
  return Object.assign(new Error(record.message), {
    name: record.name,
    code: record.code,
    stage: record.stage,
    diagnostics: record.diagnostics,
  });
}
