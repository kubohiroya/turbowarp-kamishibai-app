/**
 * The `fs.Stats` members the builder reads.
 *
 * These types are structural so the browser entry does not depend on `node:fs` types; `node:fs`
 * values satisfy them as they are.
 */
export interface Dsl4FileStats {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

/** The `fs.promises.FileHandle` members the builder reads. */
export interface Dsl4FileHandle {
  read(
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number | null,
  ): Promise<{bytesRead: number}>;
  close(): Promise<void>;
}

/** The `fs.Dirent` members the builder reads. */
export interface Dsl4DirectoryEntry {
  readonly name: string;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

/**
 * The `node:fs/promises` surface the builder takes by injection.
 *
 * Every builder entry point accepts a `fileSystem` so the suites can substitute a fake, the
 * production callers pass `node:fs/promises` itself, and a browser passes a file system kept in
 * memory. Only these four operations are used, and the options each one is called with are fixed,
 * so the signatures are narrower than the platform's overloaded ones. Sites that need fewer
 * operations name them with `Pick`, which keeps the validation each entry point performs and its
 * declared type in step.
 */
export interface Dsl4FileSystem {
  realpath(path: string): Promise<string>;
  lstat(path: string): Promise<Dsl4FileStats>;
  open(path: string, flags: string): Promise<Dsl4FileHandle>;
  readdir(path: string, options: {withFileTypes: true}): Promise<Dsl4DirectoryEntry[]>;
}

/**
 * The `fs.watch` handle surface the preview watchers take by injection.
 *
 * Every change event reaches the watchers through the listener passed to the watch factory, so the
 * handle itself is only used to observe failures and to close the watch.
 */
export interface Dsl4FileWatcher {
  on(event: 'error', listener: (error: unknown) => void): unknown;
  close(): void;
}
