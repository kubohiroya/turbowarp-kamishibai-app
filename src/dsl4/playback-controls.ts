/** The commands shared by standard playback and its key settings. */
export const dsl4PlaybackCommands: readonly string[] = Object.freeze([
  'playback.togglePause',
  'history.previousAction',
  'navigation.nextAction',
  'history.previousScene',
  'navigation.nextScene',
]);

const legacyPlaybackCommands: Readonly<Record<string, string>> = Object.freeze({
  'rehearsal.skipAction': 'navigation.nextAction',
  'rehearsal.skipScene': 'navigation.nextScene',
  'history.nextScene': 'navigation.nextScene',
});

/** Pose-only skipping and other commands are not standard playback controls. */
export function normalizeDsl4PlaybackCommand(command: string): string | null {
  return dsl4PlaybackCommands.includes(command)
    ? command
    : Object.hasOwn(legacyPlaybackCommands, command)
      ? (legacyPlaybackCommands[command] ?? null)
      : null;
}

/** Preserve saved forward keys, with current command bindings taking precedence over aliases. */
export function normalizeDsl4PlaybackKeyBindings(
  bindings: Readonly<Record<string, string>> | null | undefined,
): Readonly<Record<string, string>> {
  const normalized: Record<string, string> = {};
  for (const [command, code] of Object.entries(bindings ?? {})) {
    const canonical = normalizeDsl4PlaybackCommand(command);
    if (canonical !== null && canonical !== command) normalized[canonical] = code;
  }
  for (const [command, code] of Object.entries(bindings ?? {})) {
    if (dsl4PlaybackCommands.includes(command)) normalized[command] = code;
  }
  return Object.freeze(normalized);
}
