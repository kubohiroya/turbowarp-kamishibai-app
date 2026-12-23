import assert from 'node:assert/strict';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {dsl4StandardProductionFeatureFlags} from '../../dist/dsl4/feature-flags.js';
import {fixedZipTimestamp} from '../../dist/builder/constants.js';

const runtimeBundleId = 'kubohiroyakamishibai4';

/** State what the bundled runtime can do in its header, which sb3-toolchain writes without it. */
export function addRuntimeBundleCapabilities(
  source: string | Uint8Array,
  {
    narrativeControlEnabled = dsl4StandardProductionFeatureFlags.dsl4NarrativeControl,
    actionMacrosEnabled = dsl4StandardProductionFeatureFlags.dsl4ActionMacros,
  } = {},
) {
  const capabilities = [
    'simple-speech-v1',
    'direct-story-start-v1',
    ...(actionMacrosEnabled ? ['action-macros-v1'] : []),
    ...(narrativeControlEnabled
      ? ['narrative-control-v1', 'invalidate-source-v1', 'invalidate-model-preload-v1']
      : []),
  ];
  const text = typeof source === 'string' ? source : strFromU8(source);
  return Buffer.from(
    text
      .replace(/^ +(?=\t)/gmu, '')
      .replace(
        '\n// ID:',
        `\n${capabilities.map((name) => `// Kamishibai capabilities: ${name}\n`).join('')}// ID:`,
      ),
  );
}

/**
 * Embed the same runtime bytes the npm package publishes.
 *
 * TurboWarp Plus opens a project without a question only when its extension is an official release,
 * byte for byte. sb3-toolchain bundles the archive's runtime by itself, so without this step the
 * Standard base differed from the published file by its capability comments alone.
 */
export function embedPublishedRuntimeBundle(archive: Uint8Array) {
  const entries = unzipSync(archive);
  const projectEntry = entries['project.json'];
  assert(projectEntry, 'The archive has no project.json.');
  const project = JSON.parse(strFromU8(projectEntry)) as {
    extensionURLs?: Record<string, string>;
  };
  const url = project.extensionURLs?.[runtimeBundleId];
  if (url === undefined) return archive;
  const [prefix, encoded] = url.split(',', 2);
  assert(prefix?.endsWith(';base64') && encoded, 'The runtime bundle must be base64 encoded.');
  const published = addRuntimeBundleCapabilities(Buffer.from(encoded, 'base64'));
  project.extensionURLs![runtimeBundleId] = `${prefix},${published.toString('base64')}`;
  entries['project.json'] = strToU8(`${JSON.stringify(project)}\n`);
  return zipSync(entries, {level: 6, mtime: fixedZipTimestamp});
}
