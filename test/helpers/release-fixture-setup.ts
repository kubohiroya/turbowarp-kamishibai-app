import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {TestProject} from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    releaseFixtureDirectory: string;
  }
}

/** Share files only within this run, never between checkouts, jobs or Node versions. */
export default async function setup(project: TestProject) {
  const directory = await mkdtemp(path.join(tmpdir(), 'kamishibai-fixture-'));
  const run = path.join(directory, 'run');
  await mkdir(run);
  project.provide('releaseFixtureDirectory', run);
  project.onTestsRerun(async () => {
    await rm(run, {recursive: true, force: true});
    await mkdir(run);
  });
  return () => rm(directory, {recursive: true, force: true});
}
