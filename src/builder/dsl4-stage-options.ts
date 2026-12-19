import {Sb3BuilderError} from './errors.js';

const marker = ' // _twconfig_';
type Fields = Record<string, unknown>;
type Comment = {text: string};

function record(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): never {
  throw new Sb3BuilderError(message, {stage: 'dsl4-stage-options', code: 'K4-STAGE-OPTIONS-001'});
}

// The DSL requires initial costume targets to match their actor IDs.
function chatOptions(story: Fields, presentation: Fields) {
  const actors = story.actors as Record<string, string>;
  const speakers = Object.entries((presentation.speakers ?? actors) as Fields).map(
    ([id, entry], index) => {
      const settings = record(entry) ? entry : {};
      return {
        target: id,
        name: settings.name ?? id,
        side: settings.side ?? (index % 2 === 0 ? 'left' : 'right'),
      };
    },
  );
  if (!speakers.length) {
    invalid('presentation.speakers requires at least one speaker');
  }
  return {
    layout: 'chat',
    history: presentation.history ?? true,
    chatTitle: presentation.chatTitle,
    speakers,
  };
}

/** Apply only explicit declarations to the builder's private copy of the SB3. */
export function installStageOptions(project: Fields, story: Fields) {
  const stage = record(story.stage) ? story.stage : undefined;
  const presentation = record(story.presentation) ? story.presentation : undefined;
  if (!stage && !presentation?.layout) return;
  const target = Array.isArray(project.targets) && project.targets.find((t) => t.isStage);
  if (!target) invalid('Missing stage target');
  const comments: Record<string, Comment> = (target.comments ??= {});
  const existing = Object.values(comments).find((c) => c.text?.includes(marker));
  const lines = existing?.text.split('\n') ?? [];
  const index = lines.findIndex((line) => line.endsWith(marker));
  let options: Fields = {};
  if (existing) {
    if (index < 0) invalid('Missing TurboWarp settings line');
    let value: unknown;
    try {
      value = JSON.parse(lines[index]!.slice(0, -marker.length));
    } catch {
      invalid('Invalid JSON in the TurboWarp settings comment');
    }
    if (!record(value)) invalid('Expected TurboWarp settings to be an object');
    options = value;
  }
  if (stage) {
    options.width = stage.width ?? 480;
    options.height = stage.height ?? 360;
    options.plusStage = {
      width: options.width,
      height: options.height,
      mode: stage.mode ?? 'fixed',
      fit: stage.fit ?? 'contain',
      backdrop: stage.backdrop ?? 'original',
    };
  }
  if (presentation?.layout === 'chat') options.plusPresentation = chatOptions(story, presentation);
  else if (presentation?.layout === 'stage') delete options.plusPresentation;
  const line = JSON.stringify(options) + marker;
  if (existing) {
    lines[index] = line;
    existing.text = lines.join('\n');
  } else if (Object.keys(options).length) {
    let id = 'plus-stage-options';
    while (Object.hasOwn(comments, id)) id += '-';
    comments[id] = {
      blockId: null,
      x: 50,
      y: 50,
      width: 350,
      height: 170,
      minimized: true,
      text: 'Configuration for https://turbowarp.org/\n' + line,
    } as Comment;
  }
}
