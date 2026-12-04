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
