import {parse as parseYaml} from 'yaml';

import type {Dsl4SourceFrontend} from '../source-frontend.js';
import {isDsl4CameraOptional} from '../recognition-actions.js';
import {storyUsesPoseRecognition} from './story-camera-lifecycle.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read only public target metadata needed by the canonical implicit-project resolver. */
export function createDsl4CameraProjectContext(targets: readonly unknown[]) {
  const collection = (target: Record<string, unknown>, method: string) => {
    const read = target[method];
    const value: unknown = typeof read === 'function' ? read.call(target) : [];
    return Array.isArray(value) ? value.filter(isRecord) : [];
  };
  return {
    targets: targets
      .filter(isRecord)
      .filter((target) => target.isOriginal !== false)
      .map((target) => {
        const name: unknown = typeof target.getName === 'function' ? target.getName() : undefined;
        return {
          name: typeof name === 'string' ? name : undefined,
          isStage: typeof target.isStage === 'boolean' ? target.isStage : undefined,
          costumes: collection(target, 'getCostumes').map((costume) => ({
            name: costume.name,
            bitmapResolution: costume.bitmapResolution === 2 ? 2 : 1,
          })),
          sounds: collection(target, 'getSounds').map((sound) => ({name: sound.name})),
          variables: Object.fromEntries(
            Object.entries(isRecord(target.variables) ? target.variables : {})
              .filter(
                ([, variable]) =>
                  isRecord(variable) &&
                  variable.type === '' &&
                  variable.name === 'actorName' &&
                  typeof variable.value === 'string',
              )
              .map(([id, variable]) => [id, ['actorName', (variable as {value: string}).value]]),
          ),
        };
      }),
  };
}

/** The runtime component a packaged DSL 4.0 artifact carries, wherever the writer put it. */
function packagedRuntimeComponent(project: unknown) {
  if (!isRecord(project) || !isRecord(project.extensionStorage)) return null;
  const storage = project.extensionStorage;
  const bundle = isRecord(storage.kubohiroyakamishibai4) ? storage.kubohiroyakamishibai4 : null;
  const components = bundle && isRecord(bundle.components) ? bundle.components : null;
  const fromBundle = components?.kubohiroyakamishibairuntime4;
  const direct = storage.kubohiroyakamishibairuntime4;
  return isRecord(fromBundle) ? fromBundle : isRecord(direct) ? direct : null;
}

function packagedSourceText(project: unknown) {
  const component = packagedRuntimeComponent(project);
  const source = component && isRecord(component.source) ? component.source : null;
  const text = source?.text;
  return typeof text === 'string' && text.length > 0 ? text : undefined;
}

function parsePackagedStory(frontend: Dsl4SourceFrontend, project: unknown) {
  const text = packagedSourceText(project);
  if (text === undefined) return undefined;
  const parsed = frontend.parse(text, {project});
  return parsed.ok ? parsed.storyDocument : undefined;
}

/** The root document of a story whose only problem is that its language documents are elsewhere. */
function readLocalizedRoot(diagnostics: ReadonlyArray<{code?: unknown}>, text: string) {
  if (diagnostics.length !== 1 || diagnostics[0]?.code !== 'K4-LOCALIZATION-SOURCE-GRAPH')
    return undefined;
  const root: unknown = parseYaml(text);
  return isRecord(root) ? root : undefined;
}

/** Read the display text while the project is ready, before playback validates and opens it. */
export function readDsl4PackagedTitleScreen(frontend: Dsl4SourceFrontend, project: unknown) {
  try {
    const compiled = packagedRuntimeComponent(project)?.compiled;
    if (isRecord(compiled) && isRecord(compiled.story)) return compiled.story.titleScreen;
    const text = packagedSourceText(project);
    if (text === undefined) return undefined;
    const parsed = frontend.parse(text, {project});
    if (parsed.ok)
      return isRecord(parsed.storyDocument) ? parsed.storyDocument.titleScreen : undefined;
    // A story with language documents is parsed only through its Source Graph, which the title
    // cannot wait for. The frontend says so after the root document has passed the schema, so the
    // title the root declares is the one playback will show.
    return readLocalizedRoot(parsed.diagnostics, text)?.titleScreen;
  } catch {
    return undefined;
  }
}

/**
 * Whether this title should offer the camera, read from the packaged story itself.
 *
 * The question has to be answered here rather than from the runtime host, because the packaged
 * title is a Stage backdrop shown long before the story starts and the host parses the document.
 * The source travels with the project, so the title can read it: parse it, ask whether any scene
 * recognises a pose, and offer nothing when the answer is no or the source will not parse. A
 * story that cannot be read is a story that will fail on its own terms; it does not need a camera
 * button first.
 */
export function packagedStoryUsesPoseRecognition(frontend: Dsl4SourceFrontend, project: unknown) {
  try {
    return storyUsesPoseRecognition(parsePackagedStory(frontend, project));
  } catch {
    return false;
  }
}

/**
 * Whether the title should let the viewer choose to take part with a camera.
 *
 * A story with language documents cannot be parsed here, so its root document has to carry the
 * `recognition` declaration itself.
 */
export function packagedStoryOffersCameraChoice(frontend: Dsl4SourceFrontend, project: unknown) {
  try {
    const compiled = packagedRuntimeComponent(project)?.compiled;
    if (isRecord(compiled) && isRecord(compiled.story)) {
      return isDsl4CameraOptional(compiled.story);
    }
    const text = packagedSourceText(project);
    if (text === undefined) return false;
    const parsed = frontend.parse(text, {project});
    return isDsl4CameraOptional(
      parsed.ok ? parsed.storyDocument : readLocalizedRoot(parsed.diagnostics, text),
    );
  } catch {
    return false;
  }
}
