import type {Dsl4RuntimeBinding} from '../dsl4/runtime-contract.js';
import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {dsl4StandardProductionFeatureFlags} from '../dsl4/feature-flags.js';
import {resolveDsl4BaseSb3} from './dsl4-bundled-base.js';
import {buildDsl4RuntimeComponentFile} from './dsl4-build-output.js';
import {dsl4CliDefaultLimits} from './dsl4-cli-default-limits.js';
import type {Dsl4ImageTargetReport} from './dsl4-image-targets.js';
import {createDsl4ProductionSourceFrontend} from './dsl4-source-frontend.js';

const dsl4SchemaUrl = new URL('../../schema/dsl-4.schema.json', import.meta.url);

/** What {@link buildDsl4Story} needs: a DSL 4.0 script, optional image folders, and an output. */
export interface BuildDsl4StoryOptions {
  /** Folder that holds the script and the files it includes. */
  readonly projectRoot: string;
  /** Script path relative to `projectRoot`. Omit it when the folder has one project source. */
  readonly source?: string;
  /** The `.sb3` file to write. It is replaced atomically. */
  readonly output: string;
  /** Control profile from the script's `controls.keymaps`, for example `production`. */
  readonly controlProfile: string;
  /** Folder whose subfolders become sprites; their images become costumes. */
  readonly sprites?: string;
  /** Folder whose images become Stage backdrops. */
  readonly backdrops?: string;
  /** Resolution of the added PNG/JPEG images: 2 for images drawn at double size. Default 1. */
  readonly bitmapResolution?: 1 | 2;
  /** Base SB3 with the Kamishibai runtime. Default: the base bundled with this package. */
  readonly baseSb3?: string;
  /**
   * Replace the runtime component the base already carries. Default: true for the bundled base,
   * false for a base you pass, as in the CLI's `--replace-existing`.
   */
  readonly replaceExisting?: boolean;
  /** `bundled` (default) embeds the runtime; `unbundled` loads it from the Kamishibai site. */
  readonly channel?: 'bundled' | 'unbundled';
  /** Only use remote binding with a host that resolves the contract before loading the SB3. */
  readonly runtimeBinding?: Dsl4RuntimeBinding;
  /** An exact stable 4.0 version or latest-compatible. Only valid for remote binding. */
  readonly runtimeVersion?: string;
}

/** The result of {@link buildDsl4Story}. */
export interface BuildDsl4StoryResult {
  /** Absolute path of the written `.sb3`. */
  readonly outputPath: string;
  /** The sprites, costumes and backdrops added from the image folders, when any were given. */
  readonly imageTargets?: Dsl4ImageTargetReport;
}

/**
 * Build a playable Kamishibai SB3 in one call from a DSL 4.0 script and image folders, with the
 * same defaults as `turbowarp-kamishibai build-dsl4`: the Standard production source frontend,
 * the CLI's default limits, and the base SB3 bundled with this package when `baseSb3` is omitted.
 */
export async function buildDsl4Story(
  options: BuildDsl4StoryOptions,
): Promise<BuildDsl4StoryResult> {
  const imageTargets =
    options.sprites === undefined && options.backdrops === undefined
      ? undefined
      : {
          ...(options.sprites === undefined ? {} : {sprites: path.resolve(options.sprites)}),
          ...(options.backdrops === undefined ? {} : {backdrops: path.resolve(options.backdrops)}),
          bitmapResolution: options.bitmapResolution ?? 1,
        };
  if (imageTargets === undefined && options.bitmapResolution !== undefined) {
    throw new TypeError('bitmapResolution requires sprites or backdrops');
  }
  const baseSb3 = resolveDsl4BaseSb3(
    options.baseSb3 === undefined ? undefined : path.resolve(options.baseSb3),
  );
  const schema = JSON.parse(await readFile(dsl4SchemaUrl, 'utf8'));
  const narrativeControlEnabled = dsl4StandardProductionFeatureFlags.dsl4NarrativeControl;
  const result = await buildDsl4RuntimeComponentFile({
    baseSb3,
    ...(imageTargets === undefined ? {} : {imageTargets}),
    projectRoot: path.resolve(options.projectRoot),
    ...(options.source === undefined ? {} : {source: options.source}),
    output: path.resolve(options.output),
    controlProfile: options.controlProfile,
    channel: options.channel ?? 'bundled',
    ...(options.runtimeBinding === undefined ? {} : {runtimeBinding: options.runtimeBinding}),
    ...(options.runtimeVersion === undefined ? {} : {runtimeVersion: options.runtimeVersion}),
    maxSourceBytes: dsl4CliDefaultLimits.maxSourceBytes,
    maxAssetFileBytes: dsl4CliDefaultLimits.maxAssetFileBytes,
    maxAssetFiles: dsl4CliDefaultLimits.maxAssetFiles,
    maxTotalAssetBytes: dsl4CliDefaultLimits.maxTotalAssetBytes,
    featureFlags: {dsl4NarrativeControl: narrativeControlEnabled, dsl4ActionMacros: false},
    replaceExisting: options.replaceExisting ?? options.baseSb3 === undefined,
    sourceFrontend: createDsl4ProductionSourceFrontend(schema, {
      actionMacrosEnabled: false,
      narrativeControlEnabled,
      limits: {maxCanonicalSourceBytes: dsl4CliDefaultLimits.maxSourceBytes},
    }),
  });
  return Object.freeze({
    outputPath: result.outputPath,
    ...(result.imageTargets === undefined ? {} : {imageTargets: result.imageTargets}),
  });
}
