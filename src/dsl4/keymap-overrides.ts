// SPDX-License-Identifier: MPL-2.0

import {deepFreeze} from './story-document.js';

/**
 * The person's own keys for story commands: command → `KeyboardEvent.code`. They belong to the
 * device and apply to every story that uses the command.
 */
export type Dsl4KeyBindings = Readonly<Record<string, string>>;

/**
 * Keys a binding can never take: Esc opens the settings while the story plays, Tab moves focus,
 * and the story's input ignores any key pressed with a modifier, so a modifier key alone could
 * never reach it.
 */
const reservedCodes = new Set([
  'Escape',
  'Tab',
  'CapsLock',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
]);

export function isDsl4KeyBindingCommand(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z]+\.[A-Za-z]+$/u.test(value) && value.length <= 64;
}

export function isDsl4KeyBindingCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[A-Za-z][A-Za-z0-9]*$/u.test(value) &&
    value.length <= 32 &&
    !reservedCodes.has(value)
  );
}

/**
 * The keymap a story runs with once the person's bindings apply. A binding moves its command to
 * the chosen key: the story's keys for that command stop working, and a key another command had
 * moves away from it. Bindings for commands this story does not use are ignored, so a story never
 * gains a command its author did not give it. Standard playback can explicitly provide its five
 * available commands so a control without a default key can still be assigned in settings.
 */
export function applyDsl4KeyBindings(
  storyKeymap: Readonly<Record<string, string>>,
  bindings: Dsl4KeyBindings | null | undefined,
  availableCommands: readonly string[] = Object.values(storyKeymap),
): Readonly<Record<string, string>> {
  const effective: Record<string, string> = {...storyKeymap};
  const commands = new Set(availableCommands);
  for (const [command, code] of Object.entries(bindings ?? {})) {
    if (!commands.has(command) || !isDsl4KeyBindingCode(code)) continue;
    for (const [existing, bound] of Object.entries(effective)) {
      if (bound === command) delete effective[existing];
    }
    effective[code] = command;
  }
  return deepFreeze(
    Object.fromEntries(
      Object.entries(effective).sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
      ),
    ),
  );
}
