import {normalizeDsl4PlaybackCommand} from './playback-controls.js';
import {deepFreeze, sourceOriginForStoryPath} from './story-document.js';

const zeroRange = deepFreeze({
  start: {line: 1, column: 1, offset: 0},
  end: {line: 1, column: 1, offset: 0},
});

function diagnostic(
  storyDocument: Readonly<Record<string, unknown>>,
  code: string,
  message: string,
) {
  const origin = sourceOriginForStoryPath(storyDocument, '/controls');
  return deepFreeze({
    version: 1,
    code,
    severity: 'error',
    message,
    sourceId: origin.sourceId,
    range: origin.range ?? zeroRange,
    path: '$.controls.keymaps',
    related: [],
  });
}

function failure(storyDocument: Readonly<Record<string, unknown>>, code: string, message: string) {
  return deepFreeze({ok: false, diagnostics: [diagnostic(storyDocument, code, message)]});
}

const defaultPlaybackKeymap = Object.freeze({
  ArrowDown: 'navigation.nextScene',
  ArrowLeft: 'history.previousAction',
  ArrowRight: 'navigation.nextAction',
  ArrowUp: 'history.previousScene',
  Space: 'playback.togglePause',
});

type StoryInputAction = Readonly<{
  command: string;
  handler?: string;
  args: Readonly<{
    routes?: Readonly<Record<string, unknown>>;
    options?: Readonly<Record<string, {key?: string}>>;
  }>;
}>;

function declaredKeymaps(storyDocument: Readonly<Record<string, unknown>>) {
  return (
    (storyDocument.controls as {keymaps?: Record<string, Record<string, string | null>>} | null)
      ?.keymaps ?? {}
  );
}

/** Normalize standard playback after artifact verification, preserving authored keys and story input. */
export function applyDsl4DefaultNavigationKeys(
  storyDocument: Readonly<Record<string, unknown>>,
  profile: string,
  keymap: Readonly<Record<string, string>>,
) {
  const declared = declaredKeymaps(storyDocument)[profile] ?? {};
  // Normalize old story controls before both input dispatch and settings read them.
  keymap = Object.fromEntries(
    Object.entries(keymap).flatMap(([code, command]) => {
      const canonical = normalizeDsl4PlaybackCommand(command);
      // Space used to advance a line or skip a pose; it now defaults to play/pause.
      if (canonical === null || (code === 'Space' && canonical === 'navigation.nextAction'))
        return [];
      return [[code, canonical]];
    }),
  );
  const boundCommands = new Set(Object.values(keymap));
  const storyInput = new Set<string>();
  const scenes = storyDocument.scenes as readonly {actions: readonly StoryInputAction[]}[];
  for (const {actions} of scenes) {
    for (const {command, handler, args} of actions) {
      if (handler === 'custom') continue;
      if (command === 'keyInputToChangeScene') {
        for (const code of Object.keys(args.routes ?? {})) storyInput.add(code);
      } else if (command === 'choice') {
        for (const {key} of Object.values(args.options ?? {})) {
          if (key !== undefined) storyInput.add(key);
        }
      }
    }
  }
  return deepFreeze({
    ...Object.fromEntries(
      Object.entries(defaultPlaybackKeymap).filter(
        ([code, command]) =>
          (!Object.hasOwn(declared, code) ||
            (declared[code] !== null && !Object.hasOwn(keymap, code))) &&
          !boundCommands.has(command) &&
          !storyInput.has(code),
      ),
    ),
    ...keymap,
  });
}

/** Resolve the authored keys, which are stored and verified in the runtime artifact. */
export function resolveDsl4ControlProfile(
  storyDocument: Readonly<Record<string, unknown>>,
  controlProfile: string | undefined | null,
  {historyNavigationAvailable = false}: {historyNavigationAvailable?: boolean} = {},
) {
  if (storyDocument.kind !== 'StoryDocument' || storyDocument.version !== '4.0') {
    throw new TypeError('DSL 4.0 control profile resolver requires a StoryDocument version 4.0');
  }
  if (typeof historyNavigationAvailable !== 'boolean') {
    throw new TypeError('historyNavigationAvailable must be a boolean');
  }
  if (typeof controlProfile !== 'string' || controlProfile.length === 0) {
    return failure(
      storyDocument,
      'K4-KEYMAP-PROFILE-REQUIRED',
      'A controlProfile must be selected explicitly',
    );
  }

  const keymaps = declaredKeymaps(storyDocument);
  const controls = storyDocument.controls;
  const implicitProduction =
    (controls === null || controls === undefined) && controlProfile === 'production';
  if (!implicitProduction && !Object.hasOwn(keymaps, controlProfile)) {
    return failure(
      storyDocument,
      'K4-KEYMAP-PROFILE-UNKNOWN',
      `Control profile ${controlProfile} is not defined`,
    );
  }
  const entries = Object.entries(keymaps[controlProfile] ?? {})
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  const keymap = deepFreeze(Object.fromEntries(entries));
  const historyEnabled = entries.some(([, command]) => command.startsWith('history.'));
  if (historyEnabled && !historyNavigationAvailable) {
    return failure(
      storyDocument,
      'K4-KEYMAP-HISTORY-UNAVAILABLE',
      `Control profile ${controlProfile} requires unavailable history navigation`,
    );
  }

  return deepFreeze({
    ok: true,
    profile: controlProfile,
    keymap,
    canonicalKeymap: JSON.stringify(keymap),
    historyEnabled,
    diagnostics: [],
  });
}
