import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';

import {dsl4MaxZipEntries} from '../dsl4/asset-count-limit.js';
import {fixedZipTimestamp} from './constants.js';
import {Sb3BuilderError} from './errors.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Sb3BuilderError(message, {stage: 'build-sb3'});
}

function validateArchiveEntryName(entryName: string) {
  assert(
    entryName.length > 0 && !entryName.includes('\0'),
    `Unsafe empty or NUL ZIP entry: ${JSON.stringify(entryName)}`,
  );
  assert(!entryName.includes('\\'), `ZIP entry uses a backslash: ${JSON.stringify(entryName)}`);
  assert(
    !entryName.startsWith('/') && !/^[A-Za-z]:/u.test(entryName),
    `ZIP entry is absolute: ${JSON.stringify(entryName)}`,
  );
  const parts = entryName.replace(/\/$/u, '').split('/');
  assert(
    parts.every((part) => part && part !== '.' && part !== '..'),
    `ZIP entry has an unsafe path segment: ${JSON.stringify(entryName)}`,
  );
}

export function readSb3(archiveBytes: Uint8Array) {
  let archive;
  try {
    archive = unzipSync(new Uint8Array(archiveBytes));
  } catch (error) {
    throw new Sb3BuilderError('Base SB3 is not a valid ZIP archive.', {
      stage: 'read-base-sb3',
      cause: error,
    });
  }
  const entries = Object.entries(archive);
  assert(entries.length > 0, 'Base SB3 is empty.');
  for (const [entryName] of entries) validateArchiveEntryName(entryName);
  const projectEntry = archive['project.json'];
  assert(projectEntry, 'Base SB3 does not contain project.json.');
  let project;
  try {
    project = JSON.parse(strFromU8(projectEntry));
  } catch (error) {
    throw new Sb3BuilderError('Base SB3 project.json is invalid JSON.', {
      stage: 'read-base-sb3',
      cause: error,
    });
  }
  assert(
    project && typeof project === 'object' && !Array.isArray(project),
    'Base SB3 project.json must be an object.',
  );
  assert(Array.isArray(project.targets), 'Base SB3 project.json targets must be an array.');
  return {archive, project};
}

/** Serialize an SB3 archive with deterministic entry order and timestamps, without `Buffer`. */
export function serializeSb3(
  archive: Record<string, Uint8Array>,
  project: Record<string, unknown>,
) {
  const outputArchive = {...archive, 'project.json': strToU8(`${JSON.stringify(project)}\n`)};
  const orderedEntries = Object.fromEntries(
    Object.entries(outputArchive)
      .filter(([entryName]) => !entryName.endsWith('/'))
      .sort(([left], [right]) => {
        if (left === 'project.json') return -1;
        if (right === 'project.json') return 1;
        return left.localeCompare(right, 'en');
      }),
  );
  assert(
    Object.keys(orderedEntries).length <= dsl4MaxZipEntries,
    `An SB3 can contain at most ${dsl4MaxZipEntries} files.`,
  );
  return zipSync(orderedEntries, {level: 6, mtime: fixedZipTimestamp});
}
