import type {Dsl4FileSystem} from './file-system.js';

/** Byte-for-byte equality without `Buffer#equals`. */
export function dsl4BytesEqual(left: Uint8Array, right: Uint8Array) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

/** A copy of `bytes` that owns its own memory, as `Buffer.from(bytes)` gave. */
export function copyDsl4Bytes(bytes: Uint8Array) {
  return new Uint8Array(bytes);
}

/**
 * Read at most `limit + 1` bytes through an injected file handle.
 *
 * Reading one byte past the limit is how the caller learns the file is too large; `onOverflow` then
 * throws the caller's own error.
 */
export async function readDsl4BoundedFile(
  filePath: string,
  limit: number,
  fileSystem: Pick<Dsl4FileSystem, 'open'>,
  onOverflow: () => never,
) {
  const handle = await fileSystem.open(filePath, 'r');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size <= limit) {
      const chunk = new Uint8Array(Math.min(64 * 1024, limit - size + 1));
      const result = await handle.read(chunk, 0, chunk.length, null);
      if (result.bytesRead === 0) break;
      chunks.push(chunk.subarray(0, result.bytesRead));
      size += result.bytesRead;
    }
  } finally {
    await handle.close();
  }
  if (size > limit) onOverflow();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Decode base64 to bytes without `Buffer`, accepting the URL-safe alphabet as `Buffer` does. */
export function decodeDsl4Base64(text: string) {
  const binary = atob(
    text
      .replaceAll('-', '+')
      .replaceAll('_', '/')
      .replace(/[^A-Za-z0-9+/]/gu, ''),
  );
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** The text of a `data:text/javascript;base64,` URL, or `undefined` for any other value. */
export function decodeDsl4JavaScriptDataUrl(url: unknown) {
  if (typeof url !== 'string' || !url.startsWith('data:text/javascript;base64,')) return undefined;
  return new TextDecoder().decode(decodeDsl4Base64(url.slice(url.indexOf(',') + 1)));
}
