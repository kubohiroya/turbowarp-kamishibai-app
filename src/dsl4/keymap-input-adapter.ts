import {deepFreeze} from './story-document.js';
import {attachDsl4StageEdgeDoubleTap} from './stage-edge-double-tap.js';

const interactiveTags = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'SUMMARY', 'TEXTAREA']);
const interactiveRoles = new Set([
  'button',
  'combobox',
  'link',
  'listbox',
  'menu',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
]);
const keyListenerCapture = true;

interface InteractiveNode {
  readonly tagName?: unknown;
  readonly isContentEditable?: unknown;
  readonly role?: unknown;
  readonly dataset?: object;
  getAttribute?(name: string): unknown;
}

interface KeymapInputEvent {
  readonly button?: unknown;
  readonly clientX?: unknown;
  readonly clientY?: unknown;
  readonly code?: unknown;
  readonly ctrlKey?: unknown;
  readonly altKey?: unknown;
  readonly metaKey?: unknown;
  readonly shiftKey?: unknown;
  readonly defaultPrevented?: unknown;
  readonly isComposing?: unknown;
  readonly isPrimary?: unknown;
  readonly parentElement?: unknown;
  readonly parentNode?: unknown;
  readonly pointerId?: unknown;
  readonly pointerType?: unknown;
  readonly repeat?: unknown;
  readonly target?: unknown;
  readonly timeStamp?: unknown;
  composedPath?(): unknown;
  preventDefault?(): unknown;
  stopPropagation?(): unknown;
}

interface KeymapInputTarget {
  dispatchEvent?(event: Event): boolean;
  addEventListener(
    type: string,
    listener: (event: KeymapInputEvent) => unknown,
    options?: unknown,
  ): unknown;
  removeEventListener(
    type: string,
    listener: (event: KeymapInputEvent) => unknown,
    options?: unknown,
  ): unknown;
}

function isInteractiveNode(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false;
  const element = node as InteractiveNode;
  if (interactiveTags.has(String(element.tagName ?? '').toUpperCase())) return true;
  if (element.isContentEditable === true) return true;
  const contentEditable = element.getAttribute?.('contenteditable');
  if (contentEditable !== null && contentEditable !== undefined && contentEditable !== 'false') {
    return true;
  }
  const role = String(element.getAttribute?.('role') ?? element.role ?? '').toLowerCase();
  if (interactiveRoles.has(role)) return true;
  const ignoreAttribute = element.getAttribute?.('data-kamishibai-keymap-ignore');
  if (ignoreAttribute !== null && ignoreAttribute !== undefined) return true;
  return Boolean(element.dataset && Object.hasOwn(element.dataset, 'kamishibaiKeymapIgnore'));
}

function eventPath(event: KeymapInputEvent): unknown[] {
  try {
    const path = event.composedPath?.();
    if (Array.isArray(path)) return path;
  } catch {
    // Fall back to the structural parent chain.
  }
  const path = [];
  let node: unknown = event.target;
  while (node && typeof node === 'object') {
    path.push(node);
    const current = node as KeymapInputEvent;
    node = current.parentElement ?? current.parentNode;
  }
  return path;
}

function shouldIgnore(event: KeymapInputEvent): boolean {
  if (event.defaultPrevented) return true;
  if (event.isComposing) return true;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return true;
  return eventPath(event).some(isInteractiveNode);
}

function isEligiblePointer(event: KeymapInputEvent) {
  return (
    !shouldIgnore(event) &&
    event.isPrimary !== false &&
    (event.button === undefined || event.button === 0)
  );
}

function consumeEvent(event: KeymapInputEvent) {
  event.preventDefault?.();
  event.stopPropagation?.();
  return true;
}

/** Create an input adapter for one already-resolved keymap. */
export function createDsl4KeymapInputAdapter({
  keymap,
  dispatchCommand,
  consumeAnyKey,
  consumePointer,
  shouldDeferKey,
  arbitratePointer,
  cancelPointer,
  edgeDoubleTapEnabled = false,
  shouldConsumeCommand,
  dispatchImmediately = false,
  onError,
}: {
  keymap: Readonly<Record<string, string>>;
  dispatchCommand: (
    command: string,
    context: Readonly<{code: string}>,
  ) => unknown | Promise<unknown>;
  consumeAnyKey?: (context: Readonly<{code: string}>) => boolean;
  consumePointer?: (context: Readonly<{pointerType: string}>) => boolean;
  shouldDeferKey?: (context: Readonly<{code: string}>) => boolean;
  arbitratePointer?: (context: Readonly<{pointerType: string}>) => 'allow' | 'defer' | 'suppress';
  cancelPointer?: (context: Readonly<{pointerType: string}>) => unknown;
  edgeDoubleTapEnabled?: boolean;
  shouldConsumeCommand?: (
    command: string,
    context: Readonly<{code: string}>,
  ) => boolean | undefined;
  dispatchImmediately?: boolean;
  onError?: (
    error: unknown,
    context: Readonly<{command: string; code: string}>,
  ) => unknown | Promise<unknown>;
}) {
  if (typeof keymap !== 'object' || keymap === null || Array.isArray(keymap)) {
    throw new TypeError('keymap must be an object');
  }
  if (Object.values(keymap).some((command) => typeof command !== 'string')) {
    throw new TypeError('keymap commands must be strings');
  }
  if (typeof dispatchCommand !== 'function') {
    throw new TypeError('dispatchCommand must be a function');
  }
  if (consumeAnyKey !== undefined && typeof consumeAnyKey !== 'function') {
    throw new TypeError('consumeAnyKey must be a function');
  }
  if (consumePointer !== undefined && typeof consumePointer !== 'function') {
    throw new TypeError('consumePointer must be a function');
  }
  if (shouldDeferKey !== undefined && typeof shouldDeferKey !== 'function') {
    throw new TypeError('shouldDeferKey must be a function');
  }
  if (arbitratePointer !== undefined && typeof arbitratePointer !== 'function') {
    throw new TypeError('arbitratePointer must be a function');
  }
  if (cancelPointer !== undefined && typeof cancelPointer !== 'function') {
    throw new TypeError('cancelPointer must be a function');
  }
  if ((arbitratePointer || cancelPointer) && !consumePointer) {
    throw new TypeError('pointer arbitration requires consumePointer');
  }
  if (shouldConsumeCommand !== undefined && typeof shouldConsumeCommand !== 'function') {
    throw new TypeError('shouldConsumeCommand must be a function');
  }
  if (typeof dispatchImmediately !== 'boolean') {
    throw new TypeError('dispatchImmediately must be boolean');
  }
  if (shouldConsumeCommand && !dispatchImmediately) {
    throw new TypeError('shouldConsumeCommand requires immediate command dispatch');
  }
  if (onError !== undefined && typeof onError !== 'function') {
    throw new TypeError('onError must be a function');
  }

  let resolvedKeymap = deepFreeze(Object.fromEntries(Object.entries(keymap)));
  let disposed = false;
  let attachedTarget: KeymapInputTarget | null = null;
  let attachedPointerTarget: KeymapInputTarget | null = null;
  let edgeDoubleTap: ReturnType<typeof attachDsl4StageEdgeDoubleTap>;
  let queue: Promise<unknown> = Promise.resolve();

  function reportError(error: unknown, command: string, code: string) {
    try {
      Promise.resolve(onError?.(error, deepFreeze({command, code}))).catch(() => {});
    } catch {
      // Error observers cannot create an unhandled command failure.
    }
  }

  function handleKeyDown(event: KeymapInputEvent): boolean {
    if (disposed || typeof event !== 'object' || event === null || shouldIgnore(event)) {
      return false;
    }
    const code = typeof event.code === 'string' ? event.code : '';
    if (code && !event.repeat) edgeDoubleTap?.reset();
    if (!event.repeat && code && shouldDeferKey) {
      try {
        const deferred = shouldDeferKey(deepFreeze({code}));
        if (typeof deferred !== 'boolean') {
          throw new TypeError('shouldDeferKey must return boolean');
        }
        if (deferred) return false;
      } catch (error) {
        reportError(error, 'input.arbitration', code);
        return false;
      }
    }
    if (!event.repeat && code && consumeAnyKey) {
      try {
        if (consumeAnyKey(deepFreeze({code}))) {
          return consumeEvent(event);
        }
      } catch (error) {
        reportError(error, 'speech.advance', code);
        return false;
      }
    }
    const command = resolvedKeymap[code];
    if (command === undefined) return false;
    const context = deepFreeze({code});
    let dispatchNow = dispatchImmediately && !shouldConsumeCommand;
    if (shouldConsumeCommand) {
      try {
        const consumption = shouldConsumeCommand(command, context);
        if (consumption !== undefined && typeof consumption !== 'boolean') {
          throw new TypeError('shouldConsumeCommand must return boolean or undefined');
        }
        if (consumption === false) return false;
        dispatchNow = consumption === true && dispatchImmediately;
      } catch (error) {
        reportError(error, command, code);
        return false;
      }
    }
    consumeEvent(event);
    if (event.repeat) return true;

    if (dispatchNow) {
      try {
        const operation = Promise.resolve(dispatchCommand(command, context)).catch((error) =>
          reportError(error, command, code),
        );
        queue = Promise.all([queue, operation]).then(() => undefined);
      } catch (error) {
        reportError(error, command, code);
      }
      return true;
    }
    queue = queue
      .then(() => dispatchCommand(command, context))
      .catch((error) => reportError(error, command, code));
    return true;
  }

  function handlePointerUp(event: KeymapInputEvent) {
    if (
      disposed ||
      (!consumePointer && !edgeDoubleTap) ||
      typeof event !== 'object' ||
      event === null ||
      !isEligiblePointer(event)
    ) {
      return false;
    }
    const pointerType = typeof event.pointerType === 'string' ? event.pointerType : 'unknown';
    const context = deepFreeze({pointerType});
    let decision: 'allow' | 'defer' | 'suppress' = 'allow';
    if (arbitratePointer) {
      try {
        decision = arbitratePointer(context);
        if (decision === 'suppress') {
          edgeDoubleTap?.reset();
          return consumeEvent(event);
        }
        if (decision !== 'allow' && decision !== 'defer') {
          throw new TypeError('arbitratePointer must return allow, defer, or suppress');
        }
      } catch (error) {
        reportError(error, 'input.arbitration', `Pointer:${pointerType}`);
        return false;
      }
    }
    function advance() {
      try {
        return decision === 'allow' && Boolean(consumePointer?.(context));
      } catch (error) {
        reportError(error, 'speech.advance', `Pointer:${pointerType}`);
        return false;
      }
    }
    if (edgeDoubleTap?.release(event, advance)) return consumeEvent(event);
    return advance() && consumeEvent(event);
  }

  function handlePointerCancel(event: KeymapInputEvent) {
    if (disposed || typeof event !== 'object' || event === null || event.isPrimary === false) {
      return false;
    }
    const pointerType = typeof event.pointerType === 'string' ? event.pointerType : 'unknown';
    if (pointerType === 'touch' || pointerType === 'mouse') edgeDoubleTap?.reset();
    try {
      cancelPointer?.(deepFreeze({pointerType}));
    } catch (error) {
      reportError(error, 'input.arbitration', `Pointer:${pointerType}`);
    }
    return false;
  }

  function attach(target: KeymapInputTarget) {
    if (disposed) throw new Error('Keymap input adapter is disposed');
    if (
      typeof target?.addEventListener !== 'function' ||
      typeof target?.removeEventListener !== 'function'
    ) {
      throw new TypeError('Keymap input target must support event listener registration');
    }
    if (attachedTarget === target) return;
    if (attachedTarget) throw new Error('Keymap input adapter is already attached');
    attachedTarget = target;
    target.addEventListener('keydown', handleKeyDown, keyListenerCapture);
  }

  /** Attach pointer advance separately so a shell can scope it to the rendered stage. */
  function attachPointer(target: KeymapInputTarget) {
    if (disposed) throw new Error('Keymap input adapter is disposed');
    if (!consumePointer && !edgeDoubleTapEnabled)
      throw new Error('Pointer input consumer is not configured');
    if (
      typeof target?.addEventListener !== 'function' ||
      typeof target?.removeEventListener !== 'function'
    ) {
      throw new TypeError('Pointer target must support event listener registration');
    }
    if (attachedPointerTarget === target) return;
    if (attachedPointerTarget) throw new Error('Pointer input adapter is already attached');
    attachedPointerTarget = target;
    if (edgeDoubleTapEnabled) {
      edgeDoubleTap = attachDsl4StageEdgeDoubleTap(
        target as Partial<HTMLElement>,
        isEligiblePointer,
        () => (attachedTarget?.dispatchEvent ? (attachedTarget as EventTarget) : undefined),
      );
    }
    target.addEventListener('pointerup', handlePointerUp);
    if (cancelPointer || edgeDoubleTap) {
      target.addEventListener('pointercancel', handlePointerCancel);
    }
  }

  function detach() {
    edgeDoubleTap?.reset();
    attachedTarget?.removeEventListener?.('keydown', handleKeyDown, keyListenerCapture);
    attachedTarget = null;
  }

  function detachPointer() {
    attachedPointerTarget?.removeEventListener?.('pointerup', handlePointerUp);
    if (cancelPointer || edgeDoubleTap) {
      attachedPointerTarget?.removeEventListener?.('pointercancel', handlePointerCancel);
    }
    edgeDoubleTap?.detach();
    edgeDoubleTap = undefined;
    attachedPointerTarget = null;
  }

  function dispose() {
    disposed = true;
    detach();
    detachPointer();
  }

  /** Replace the keys the adapter listens for, for example after the person rebinds one. */
  function setKeymap(next: Readonly<Record<string, string>>) {
    if (typeof next !== 'object' || next === null || Array.isArray(next)) {
      throw new TypeError('keymap must be an object');
    }
    if (Object.values(next).some((command) => typeof command !== 'string')) {
      throw new TypeError('keymap commands must be strings');
    }
    resolvedKeymap = deepFreeze(Object.fromEntries(Object.entries(next)));
  }

  return Object.freeze({
    setKeymap,
    getKeymap: () => resolvedKeymap,
    attach,
    attachPointer,
    detach,
    detachPointer,
    dispose,
    handleKeyDown,
    handlePointerUp,
    handlePointerCancel,
    whenIdle() {
      return queue;
    },
  });
}
