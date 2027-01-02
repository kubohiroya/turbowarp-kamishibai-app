function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPlaybackTextAction(action: Readonly<Record<string, unknown>> | undefined) {
  if (!action || action.handler === 'custom' || !isRecord(action.args)) return false;
  if (!['say', 'think', 'narration', 'setText'].includes(String(action.command))) return false;
  const {text, labelId, lineId, subtitleHidden} = action.args;
  if (subtitleHidden === true) return false;
  return (
    typeof labelId === 'string' ||
    typeof lineId === 'string' ||
    (typeof text === 'string'
      ? text.trim().length > 0
      : Array.isArray(text)
        ? text.some(
            (run: unknown) =>
              isRecord(run) &&
              (run.type === 'ruby' || (typeof run.text === 'string' && run.text.trim().length > 0)),
          )
        : isRecord(text))
  );
}

/**
 * Whether moving by text stops at this action. A heading set right before a line belongs to that
 * line: playback never rests on the heading, so a move that stopped there would seem to do nothing.
 */
export function isPlaybackTextStop(
  actions: readonly Readonly<Record<string, unknown>>[] | undefined,
  index: number,
) {
  const action = actions?.[index];
  if (!isPlaybackTextAction(action)) return false;
  if (action?.command !== 'setText') return true;
  const next = actions?.slice(index + 1).find(({command}) => command !== 'setText');
  return !isPlaybackTextAction(next);
}

export function isPlaybackChoiceAction(action: Readonly<Record<string, unknown>> | undefined) {
  return (
    action?.handler !== 'custom' &&
    [
      'choice',
      'keyInputToChangeScene',
      'touchInputToChangeScene',
      'poseInputToChangeScene',
      'imageInputToChangeScene',
    ].includes(String(action?.command))
  );
}
