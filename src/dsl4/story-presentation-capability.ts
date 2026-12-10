export const dsl4StoryPresentationRuntimeCapability =
  '// Kamishibai capabilities: story-presentation-v1';
export const dsl4StoryPresentationRuntimeCode = 'K4-STORY-PRESENTATION-RUNTIME-001';
export const dsl4StoryPresentationRuntimeMessage =
  'Looped BGM, stage buttons, overlay transitions, caption layouts and story endings require a current Kamishibai runtime.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function dsl4UsesSharedStoryPresentation(story: unknown): boolean {
  if (!isRecord(story)) return false;
  if (story.ending !== undefined) return true;
  if (isRecord(story.titleScreen) && story.titleScreen.credits !== undefined) return true;
  if (isRecord(story.presentation) && story.presentation.captions !== undefined) return true;
  if (!Array.isArray(story.scenes)) return false;
  return story.scenes.some(
    (scene: unknown) =>
      isRecord(scene) &&
      Array.isArray(scene.actions) &&
      scene.actions.some((action: unknown) => {
        if (!isRecord(action) || action.handler === 'custom' || !isRecord(action.args))
          return false;
        const {command, args} = action;
        if (command === 'bgm') return args.loop !== undefined;
        if (command === 'transition') return args.layer !== undefined;
        if (command !== 'choice') return false;
        return (
          args.presentation !== undefined ||
          (isRecord(args.options) &&
            Object.values(args.options).some(
              (option) => isRecord(option) && option.button !== undefined,
            ))
        );
      }),
  );
}
