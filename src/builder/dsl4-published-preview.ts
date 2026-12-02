import {loadPublishedDsl4Runtime} from '../dsl4/platform/published-runtime-selection.js';
import {readSb3, serializeSb3} from './sb3.js';

const runtimeId = 'kubohiroyakamishibai4';

/** Prepare a transient development project from a published bundled DSL 4.0 SB3. */
export async function preparePublishedDsl4PreviewProject(
  input: Uint8Array,
  range: string,
  options?: {fetch?: typeof fetch; signal?: AbortSignal},
) {
  const {archive, project} = readSb3(input);
  const current: unknown = project.extensionURLs?.[runtimeId];
  if (
    !Array.isArray(project.extensions) ||
    !project.extensions.includes(runtimeId) ||
    typeof current !== 'string' ||
    !current.startsWith('data:text/javascript') ||
    Object.keys(archive).some((entry) => entry.endsWith('extension-manifest.json'))
  ) {
    throw new Error('The development player needs a bundled DSL 4.0 playback SB3');
  }
  const {site, bytes} = await loadPublishedDsl4Runtime(range, options);
  project.extensionURLs[runtimeId] =
    `data:text/javascript;base64,${Buffer.from(bytes).toString('base64')}`;
  return {site, bytes: serializeSb3(archive, project)};
}
