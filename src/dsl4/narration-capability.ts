import {encodeDsl4StoryPathSegment} from './story-path.js';

export const dsl4NarrationRuntimeCapability = '// Kamishibai capabilities: narration-v1';
export const dsl4NarrationDisabledCode = 'K4-NARRATION-DISABLED';
export const dsl4NarrationDisabledMessage = 'Narration requires the dsl4Narration feature flag';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function dsl4FirstNarrationStoryPath(story: unknown): string | null {
  if (!isRecord(story) || !Array.isArray(story.scenes)) return null;
  for (const scene of story.scenes as unknown[]) {
    if (!isRecord(scene) || typeof scene.id !== 'string' || !Array.isArray(scene.actions)) continue;
    const index = scene.actions.findIndex(
      (action: unknown) =>
        isRecord(action) && action.handler !== 'custom' && action.command === 'narration',
    );
    if (index !== -1) return `/scenes/${encodeDsl4StoryPathSegment(scene.id)}/actions/${index}`;
  }
  return null;
}
