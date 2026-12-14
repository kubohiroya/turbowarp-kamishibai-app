import type {
  Dsl4DirectoryEntry,
  Dsl4FileHandle,
  Dsl4FileStats,
  Dsl4FileSystem,
} from './file-system.js';
import {dsl4PosixPath} from './portable-path.js';

/** Files keyed by POSIX path, as a `Map` or a plain object. */
export type Dsl4MemoryFiles =
  ReadonlyMap<string, Uint8Array | string> | Readonly<Record<string, Uint8Array | string>>;

function missing(filePath: string, operation: string): never {
  const error = new Error(`ENOENT: no such file or directory, ${operation} '${filePath}'`);
  Object.assign(error, {code: 'ENOENT', path: filePath, syscall: operation});
  throw error;
}

function stats(kind: 'file' | 'directory', inode: number, size: number): Dsl4FileStats {
  return Object.freeze({
    dev: 1,
    ino: inode,
    size,
    mtimeMs: 0,
    ctimeMs: 0,
    isFile: () => kind === 'file',
    isDirectory: () => kind === 'directory',
    isSymbolicLink: () => false,
  });
}

/**
 * A read-only file system kept in memory, for running the builder in a browser.
 *
 * Keys are POSIX paths; a relative key is placed under `/`. Folders exist wherever a file is below
 * them. The files are copied once, so the builder's stable-read checks always see the same bytes, and
 * a string is stored as its UTF-8 bytes.
 */
export function createDsl4MemoryFileSystem(files: Dsl4MemoryFiles): Dsl4FileSystem {
  const list = files instanceof Map ? [...files.entries()] : Object.entries(files);
  const contents = new Map<string, Uint8Array>();
  const directories = new Map<string, Set<string>>([['/', new Set()]]);
  const inodes = new Map<string, number>();
  const inode = (filePath: string) => {
    if (!inodes.has(filePath)) inodes.set(filePath, inodes.size + 1);
    return inodes.get(filePath)!;
  };
  for (const [key, value] of list) {
    if (typeof key !== 'string' || key.length === 0 || key.includes('\0')) {
      throw new TypeError('Memory file paths must be non-empty strings without NUL');
    }
    if (typeof value !== 'string' && !(value instanceof Uint8Array)) {
      throw new TypeError(`Memory file ${key} must be a string or Uint8Array`);
    }
    const filePath = dsl4PosixPath.resolve('/', key);
    if (filePath === '/' || directories.has(filePath)) {
      throw new TypeError(`Memory file ${key} is also a folder`);
    }
    contents.set(
      filePath,
      typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value),
    );
    let child = filePath;
    for (let parent = dsl4PosixPath.dirname(child); ; parent = dsl4PosixPath.dirname(parent)) {
      if (contents.has(parent)) throw new TypeError(`Memory file ${parent} is also a folder`);
      const children = directories.get(parent) ?? new Set<string>();
      children.add(dsl4PosixPath.basename(child));
      directories.set(parent, children);
      if (parent === '/') break;
      child = parent;
    }
  }

  const lookup = (input: string) => dsl4PosixPath.resolve('/', input);

  return Object.freeze({
    async realpath(input: string) {
      const filePath = lookup(input);
      if (!contents.has(filePath) && !directories.has(filePath)) missing(input, 'realpath');
      return filePath;
    },
    async lstat(input: string) {
      const filePath = lookup(input);
      const bytes = contents.get(filePath);
      if (bytes) return stats('file', inode(filePath), bytes.byteLength);
      if (directories.has(filePath)) return stats('directory', inode(filePath), 0);
      return missing(input, 'lstat');
    },
    async open(input: string, flags: string): Promise<Dsl4FileHandle> {
      if (flags !== 'r') throw new TypeError('The memory file system is read-only');
      const filePath = lookup(input);
      const bytes = contents.get(filePath);
      if (!bytes) {
        if (directories.has(filePath)) {
          const error = new Error(`EISDIR: illegal operation on a directory, open '${input}'`);
          throw Object.assign(error, {code: 'EISDIR', path: input, syscall: 'open'});
        }
        return missing(input, 'open');
      }
      let cursor = 0;
      return {
        async read(buffer, offset, length, position) {
          const start = position ?? cursor;
          const chunk = bytes.subarray(start, Math.min(bytes.byteLength, start + length));
          buffer.set(chunk, offset);
          if (position === null) cursor += chunk.byteLength;
          return {bytesRead: chunk.byteLength};
        },
        async close() {},
      };
    },
    async readdir(input: string) {
      const filePath = lookup(input);
      const children = directories.get(filePath);
      if (!children) {
        if (contents.has(filePath)) {
          const error = new Error(`ENOTDIR: not a directory, scandir '${input}'`);
          throw Object.assign(error, {code: 'ENOTDIR', path: input, syscall: 'scandir'});
        }
        return missing(input, 'scandir');
      }
      return [...children].sort().map((name): Dsl4DirectoryEntry => {
        const directory = directories.has(dsl4PosixPath.join(filePath, name));
        return Object.freeze({
          name,
          isFile: () => !directory,
          isDirectory: () => directory,
          isSymbolicLink: () => false,
        });
      });
    },
  });
}
