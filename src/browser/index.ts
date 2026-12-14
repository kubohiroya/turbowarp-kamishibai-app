/**
 * Build DSL 4.0 SB3 files in a browser.
 *
 * Nothing reachable from this entry imports `node:*`, `vite` or the `Buffer` global, so an
 * application bundles it as it is. The build reads every file through the `fileSystem` it is given;
 * {@link createDsl4MemoryFileSystem} serves the story, its images and its sounds from memory.
 *
 * ```ts
 * const fileSystem = createDsl4MemoryFileSystem({'/project/story.yml': storyText, ...images});
 * const built = await buildDsl4RuntimeComponent({
 *   baseSb3Bytes,
 *   projectRoot: '/project',
 *   sourceManifest: {path: 'story.yml'},
 *   sourceFrontend: createDsl4ProductionSourceFrontend(dsl4Schema),
 *   controlProfile: 'keyboard-pointer',
 *   channel: 'bundled',
 *   ...dsl4BuildDefaultLimits,
 *   fileSystem,
 * });
 * ```
 */
import dsl4SchemaJson from '../../schema/dsl-4.schema.json' with {type: 'json'};

export {buildDsl4RuntimeComponent, Dsl4BuildError} from '../builder/dsl4-build-core.js';
export {
  ensureDsl4ExternalSourceCacheIdentity,
  parseDsl4ExternalSourceManifest,
  validateDsl4ExternalSourceManifest,
} from '../builder/dsl4-external-source-core.js';
export {createDsl4MemoryFileSystem} from '../builder/dsl4-memory-file-system.js';
export type {Dsl4MemoryFiles} from '../builder/dsl4-memory-file-system.js';
export {
  addDsl4ImageTargetFiles,
  formatDsl4ImageTargetReport,
} from '../builder/dsl4-image-targets-core.js';
export type {
  Dsl4ImageFileSet,
  Dsl4ImageTargetFiles,
  Dsl4ImageTargetReport,
} from '../builder/dsl4-image-targets-core.js';
export {Sb3BuilderError} from '../builder/errors.js';
export type {
  Dsl4DirectoryEntry,
  Dsl4FileHandle,
  Dsl4FileStats,
  Dsl4FileSystem,
} from '../builder/file-system.js';
export {dsl4PosixPath} from '../builder/portable-path.js';
export type {Dsl4PathOperations} from '../builder/portable-path.js';
export {readSb3, serializeSb3} from '../builder/sb3-core.js';
export {createDsl4ProductionSourceFrontend} from '../dsl4/production-source-frontend.js';
export {
  createDsl4PoseNetRemoteDescriptor,
  dsl4PoseNetRemoteBaseUrl,
} from '../dsl4/platform/posenet-remote.js';
export {dsl4CliDefaultLimits as dsl4BuildDefaultLimits} from '../builder/dsl4-cli-default-limits.js';

/** The DSL 4.0 JSON Schema that `createDsl4ProductionSourceFrontend` validates stories against. */
export const dsl4Schema: Readonly<Record<string, unknown>> = dsl4SchemaJson;
