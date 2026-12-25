const recognitionCommands = new Set(['pose', 'poseInputToChangeScene', 'imageInputToChangeScene']);

export const dsl4InvalidatedRecognitionPreloadCapability =
  '// Kamishibai capabilities: invalidate-model-preload-v1';

/** This derived runtime metadata must not be silently dropped by an older runner. */
export function hasDsl4InvalidatedRecognitionMetadata(story: unknown): boolean {
  if (!story || typeof story !== 'object') return false;
  const metadata = (story as Readonly<Record<string, unknown>>).metadata as
    Readonly<Record<string, unknown>> | undefined;
  return (
    Array.isArray(metadata?.invalidatedRecognitionScenes) &&
    metadata.invalidatedRecognitionScenes.length > 0
  );
}

/** Commands that actually consume the current scene's recognition model. */
export function isDsl4RecognitionCommand(command: unknown): boolean {
  return typeof command === 'string' && recognitionCommands.has(command);
}

/** Source actions use an actor-qualified name for pose sequences. */
export function isDsl4RecognitionSourceCommand(command: string): boolean {
  return isDsl4RecognitionCommand(command) || command.endsWith('.pose');
}

/** An older runner opens the camera even for a viewer who declined, so it must not play the story. */
export const dsl4OptionalCameraRuntimeCapability = '// Kamishibai capabilities: optional-camera-v1';
export const dsl4OptionalCameraRuntimeCode = 'K4-CAMERA-OPTIONAL-RUNTIME-001';
export const dsl4OptionalCameraRuntimeMessage =
  'recognition.camera: optional requires a current Kamishibai playback runtime.';

/** An older runtime refuses the declaration, so building for one has to say what is missing. */
export const dsl4PoseDimOthersRuntimeCapability = '// Kamishibai capabilities: pose-dim-others-v1';
export const dsl4PoseDimOthersRuntimeCode = 'K4-POSE-DIM-OTHERS-RUNTIME-001';
export const dsl4PoseDimOthersRuntimeMessage =
  'recognition.feedback.dimOthers requires a current Kamishibai playback runtime.';

/** Whether the story darkens the other actors during a pose (`recognition.feedback.dimOthers`). */
export function usesDsl4PoseDimOthers(storyDocument: unknown) {
  const story = storyDocument as {recognition?: {feedback?: {dimOthers?: unknown}}} | null;
  return story?.recognition?.feedback?.dimOthers !== undefined;
}

/** Whether the story lets a viewer play it without a camera (`recognition.camera: optional`). */
export function isDsl4CameraOptional(storyDocument: unknown) {
  if (typeof storyDocument !== 'object' || storyDocument === null) return false;
  const {recognition} = storyDocument as {recognition?: unknown};
  return (
    typeof recognition === 'object' &&
    recognition !== null &&
    (recognition as {camera?: unknown}).camera === 'optional'
  );
}
