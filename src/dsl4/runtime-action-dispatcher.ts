import type {Dsl4ContentRun} from './content-run.js';
import {dsl4CoreActionManifest} from './core-action-manifest.js';
import type {ActionContext} from './runtime-controller.js';

const coreActionNames = new Set(dsl4CoreActionManifest.map(({command}) => command));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cloneValue(child)]));
}

function invalidResult(message: string) {
  const error = new Error(message);
  Object.defineProperty(error, 'code', {value: 'K4-RUNTIME-RESULT-001'});
  return error;
}

function requireFunction(value: unknown, name: string) {
  if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  return value;
}

/**
 * Create the command dispatcher shared by YAML execution and the TurboWarp
 * action surface. Callers must pass an already normalized StoryDocument action;
 * source- and block-specific validation stays outside this semantic boundary.
 */
/**
 * The per-invocation context the dispatcher hands each port call and branch resolution. This is the
 * runtime controller's own `ActionContext`, so the two cannot drift apart.
 */
type Dsl4ActionDispatchContext = ActionContext;
export type Dsl4ActionDispatchResult = {sceneId: string; reason: string} | null;

const transientNavigationActions = new Set([
  'wait',
  'sound',
  'say',
  'think',
  'narration',
  'broadcastMessageAndWait',
  'keyInputToChangeScene',
  'touchInputToChangeScene',
  'poseInputToChangeScene',
  'imageInputToChangeScene',
]);

const instantNavigationActions = new Set(['moveTo', 'transition', 'stopBgm', 'presentationEffect']);

function finishPresentationArgs(command: string, args: Record<string, unknown>) {
  if (command === 'setTransparency' && typeof args.to === 'number') {
    return {transparency: args.to};
  }
  if (command === 'animate') {
    return {...args, seconds: 0, delaySeconds: 0, background: false};
  }
  if (command === 'transition' && Object.hasOwn(args, 'holdSeconds')) {
    return {...args, seconds: 0, holdSeconds: 0};
  }
  if (instantNavigationActions.has(command)) return {...args, seconds: 0};
  return args;
}

export function createDsl4RuntimeActionDispatcher(options: {
  invokePort: (
    method: string,
    payload: Record<string, unknown>,
    context: Dsl4ActionDispatchContext,
  ) => unknown | Promise<unknown>;
  resolveBranch: (branchId: string, context: Dsl4ActionDispatchContext) => string | Promise<string>;
  resolveSpeechStyle: (
    command: 'say' | 'think' | 'narration',
    args: Record<string, unknown>,
  ) => Record<string, unknown>;
  getRecognitionModel: () => string;
  poseSelectionRecognition: Readonly<Record<string, unknown>>;
  dispatchPose: (
    payload: Readonly<{target: string | null; args: Record<string, unknown>}>,
    context: Dsl4ActionDispatchContext,
  ) => unknown | Promise<unknown>;
  writeVariable: (
    request: Readonly<{operation: 'set' | 'change' | 'toggle'; name: string; value?: unknown}>,
  ) => Readonly<{accepted: boolean; code: string}>;
  /**
   * Wait for the scene's recognition model before an action that recognizes. The model loads in
   * the background from scene entry, so this returns at once unless it is still loading.
   */
  prepareRecognitionModel?: (context: Dsl4ActionDispatchContext) => unknown | Promise<unknown>;
  resolveChoiceButton?: (
    label: Record<string, unknown>,
    context: Dsl4ActionDispatchContext,
  ) => readonly Dsl4ContentRun[];
  /**
   * Evaluate the expression of a `setVariable` against the variables the action started with. Only
   * stories that write a variable from an expression need it.
   */
  evaluateValue?: (expression: string, context: Dsl4ActionDispatchContext) => unknown;
}) {
  if (!isRecord(options))
    throw new TypeError('Runtime action dispatcher options must be an object');
  const invokePort = requireFunction(options.invokePort, 'invokePort');
  const resolveBranch = requireFunction(options.resolveBranch, 'resolveBranch');
  const resolveSpeechStyle = requireFunction(options.resolveSpeechStyle, 'resolveSpeechStyle');
  const getRecognitionModel = requireFunction(options.getRecognitionModel, 'getRecognitionModel');
  const dispatchPose = requireFunction(options.dispatchPose, 'dispatchPose');
  const writeVariable = requireFunction(options.writeVariable, 'writeVariable');
  const prepareRecognitionModel =
    options.prepareRecognitionModel === undefined
      ? () => undefined
      : requireFunction(options.prepareRecognitionModel, 'prepareRecognitionModel');
  if (!isRecord(options.poseSelectionRecognition)) {
    throw new TypeError('poseSelectionRecognition must be an object');
  }
  const poseSelectionRecognition = cloneValue(options.poseSelectionRecognition);
  const resolveChoiceButton = options.resolveChoiceButton;
  const evaluateValue =
    options.evaluateValue === undefined
      ? undefined
      : requireFunction(options.evaluateValue, 'evaluateValue');

  /**
   * Queue one story-variable update for the running action. The runtime commits it only when the
   * action completes, so a cancelled, skipped or failed action changes nothing.
   */
  async function queueVariableAction(
    command: 'setVariable' | 'changeVariable' | 'toggleVariable',
    name: string,
    args: Record<string, unknown>,
    context: Dsl4ActionDispatchContext,
  ) {
    let value = args.value;
    if (command === 'setVariable' && typeof args.expression === 'string') {
      if (!evaluateValue) {
        const error = new Error('Runtime expression evaluator is not available');
        Object.defineProperty(error, 'code', {value: 'K4-RUNTIME-PORT-001'});
        throw error;
      }
      value = await evaluateValue(args.expression, context);
    }
    const request =
      command === 'setVariable'
        ? {operation: 'set' as const, name, value}
        : command === 'changeVariable'
          ? {operation: 'change' as const, name, value: args.by}
          : {operation: 'toggle' as const, name};
    const result = writeVariable(request);
    if (!isRecord(result) || result.accepted !== true) {
      const code = isRecord(result) && typeof result.code === 'string' ? result.code : '';
      const error = new Error(
        `DSL 4.0 story variable write was rejected: ${command} ${name}${code ? ` (${code})` : ''}`,
      );
      Object.defineProperty(error, 'code', {value: code || 'K4-VARIABLE-WRITE-INPUT'});
      throw error;
    }
  }

  /** Queue the variable updates a selected choice option lists, in source order. */
  async function queueOptionVariables(
    option: Record<string, unknown> | undefined,
    context: Dsl4ActionDispatchContext,
  ) {
    const updates = option?.variables;
    if (!Array.isArray(updates)) return;
    for (const update of updates) {
      if (!isRecord(update)) continue;
      for (const [command, value] of Object.entries(update)) {
        if (command === 'toggleVariable')
          await queueVariableAction(command, String(value), {}, context);
        else if (command === 'setVariable' || command === 'changeVariable') {
          const args = isRecord(value) ? value : {};
          await queueVariableAction(command, String(args.name), args, context);
        }
      }
    }
  }

  /**
   * Race the button, key, touch and pose waits, queue the selected option's variable updates
   * and return the scene of the option whose input arrived first. The losing waits are aborted
   * before this returns, so a late pose result cannot commit a second selection. Every option has a
   * button, key or touch, so a pose wait that fails (no camera, model error) is dropped while the others
   * keep waiting. A timeout is one more wait that selects its option when the seconds pass first, so
   * the option's scene and variable updates apply as if it had been chosen.
   */
  async function dispatchChoice(
    options: Record<string, Record<string, unknown>>,
    timeout: Record<string, unknown> | undefined,
    presentation: Record<string, unknown> | undefined,
    context: Dsl4ActionDispatchContext,
  ): Promise<string> {
    const owners = {
      key: new Map<string, string>(),
      touch: new Map<string, string>(),
      pose: new Map<string, string>(),
    };
    for (const [optionId, option] of Object.entries(options)) {
      for (const input of ['key', 'touch', 'pose'] as const) {
        if (typeof option[input] === 'string') owners[input].set(option[input], optionId);
      }
    }
    const race = new AbortController();
    const signal = AbortSignal.any([context.signal, race.signal]);
    const branchContext = {
      ...context,
      signal,
      actionSignal: context.actionSignal ?? context.signal,
    };
    const selectedOption = (input: 'key' | 'touch' | 'pose', selected: unknown) => {
      const optionId = typeof selected === 'string' ? owners[input].get(selected) : undefined;
      if (optionId === undefined) {
        throw invalidResult(`Invalid choice ${input} result: ${String(selected)}`);
      }
      return optionId;
    };
    const branches: {optional: boolean; run: () => Promise<string>}[] = [];
    const buttons = Object.entries(options).flatMap(([id, option]) => {
      const label = option.button;
      return isRecord(label)
        ? [
            {
              id,
              ...(label.inspectData === undefined ? {} : {inspectData: label.inspectData}),
              ...(typeof option.key === 'string' ? {key: option.key} : {}),
              label: () => {
                if (resolveChoiceButton === undefined)
                  throw invalidResult('Choice button text resolver is unavailable');
                return resolveChoiceButton(label, context);
              },
            },
          ]
        : [];
    });
    if (buttons.length) {
      const shortcuts = owners.key;
      const ids = new Set([...buttons.map(({id}) => id), ...shortcuts.values()]);
      branches.push({
        optional: false,
        run: async () => {
          const selected = await invokePort(
            'choiceButtonInput',
            {buttons, presentation, shortcuts},
            branchContext,
          );
          if (typeof selected !== 'string' || !ids.has(selected)) {
            throw invalidResult(`Invalid choice button result: ${String(selected)}`);
          }
          return selected;
        },
      });
    }
    if (owners.key.size) {
      branches.push({
        optional: false,
        run: async () =>
          selectedOption(
            'key',
            await invokePort(
              'keyInputToChangeScene',
              {codes: [...owners.key.keys()]},
              branchContext,
            ),
          ),
      });
    }
    if (owners.touch.size) {
      branches.push({
        optional: false,
        run: async () =>
          selectedOption(
            'touch',
            await invokePort(
              'touchInputToChangeScene',
              {actors: [...owners.touch.keys()]},
              branchContext,
            ),
          ),
      });
    }
    if (owners.pose.size) {
      branches.push({
        optional: true,
        run: async () => {
          const modelReady = prepareRecognitionModel(branchContext);
          if (modelReady) await modelReady;
          return selectedOption(
            'pose',
            await invokePort(
              'poseInputToChangeScene',
              {
                labels: [...owners.pose.keys()],
                recognitionModel: getRecognitionModel(),
                recognitionMode: 'pose',
                recognition: cloneValue(poseSelectionRecognition),
              },
              branchContext,
            ),
          );
        },
      });
    }
    if (timeout && typeof timeout.option === 'string' && Object.hasOwn(options, timeout.option)) {
      const timeoutOption = timeout.option;
      branches.push({
        optional: false,
        run: async () => {
          await invokePort('wait', {seconds: Number(timeout.seconds)}, branchContext);
          return timeoutOption;
        },
      });
    }
    try {
      const optionId = await new Promise<string>((resolve, reject) => {
        let pending = branches.length;
        let settled = false;
        for (const branch of branches) {
          Promise.resolve()
            .then(branch.run)
            .then(
              (optionId) => {
                if (settled) return;
                settled = true;
                resolve(optionId);
              },
              (error: unknown) => {
                pending -= 1;
                if (settled) return;
                if (branch.optional && !context.signal.aborted && pending > 0) return;
                settled = true;
                reject(error);
              },
            );
        }
      });
      // Remove the controls and cancel the losing inputs before evaluating variable updates.
      race.abort();
      await queueOptionVariables(options[optionId], context);
      return String(options[optionId]?.scene ?? '');
    } finally {
      race.abort();
    }
  }

  /**
   */
  async function dispatch(
    action: Readonly<Record<string, unknown>>,
    context: Dsl4ActionDispatchContext,
    {
      rehearsalSceneSkip = false,
      navigationSkip = false,
    }: {rehearsalSceneSkip?: boolean; navigationSkip?: boolean} = {},
  ): Promise<Dsl4ActionDispatchResult> {
    if (!isRecord(action)) throw new TypeError('Runtime action must be an object');
    const command = String(action.command);
    const target = action.target === null ? null : String(action.target);
    const args = action.args as Record<string, unknown>;
    if (!isRecord(args)) throw new TypeError('Runtime action args must be an object');

    if (
      navigationSkip &&
      (action.handler === 'custom' || transientNavigationActions.has(command))
    ) {
      return null;
    }
    if (action.handler === 'custom') {
      const outcome = await invokePort(
        'customAction',
        {name: command, target, arguments: cloneValue(args)},
        context,
      );
      if (outcome === undefined || outcome === null) return null;
      if (isRecord(outcome) && outcome.outcome === 'completed' && Object.keys(outcome).length === 1)
        return null;
      if (
        isRecord(outcome) &&
        outcome.outcome === 'transitioned' &&
        typeof outcome.sceneId === 'string' &&
        Object.keys(outcome).length === 2
      ) {
        return {sceneId: outcome.sceneId, reason: 'customAction'};
      }
      throw invalidResult('Invalid custom action runtime result');
    }
    if (!coreActionNames.has(command)) {
      const error = new Error(`Unknown DSL 4.0 runtime action: ${command}`);
      Object.defineProperty(error, 'code', {value: 'K4-RUNTIME-DISPATCH-001'});
      throw error;
    }
    if (command === 'debugger') return null;
    if (command === 'goto') return {sceneId: String(args.scene), reason: 'goto'};
    if (command === 'branch') {
      return {sceneId: await resolveBranch(String(args.branch), context), reason: 'branch'};
    }
    if (command === 'keyInputToChangeScene') {
      const routes = args.routes as Record<string, string>;
      const selected = await invokePort(command, {codes: Object.keys(routes)}, context);
      if (typeof selected !== 'string' || !Object.hasOwn(routes, selected)) {
        throw invalidResult(`Invalid key input result: ${String(selected)}`);
      }
      return {sceneId: routes[selected] ?? '', reason: 'keyInput'};
    }
    if (command === 'touchInputToChangeScene') {
      const routes = args.routes as Record<string, string>;
      const selected = await invokePort(command, {actors: Object.keys(routes)}, context);
      if (typeof selected !== 'string' || !Object.hasOwn(routes, selected)) {
        throw invalidResult(`Invalid touch input result: ${String(selected)}`);
      }
      return {sceneId: routes[selected] ?? '', reason: 'touchInput'};
    }
    if (command === 'poseInputToChangeScene') {
      const modelReady = prepareRecognitionModel(context);
      if (modelReady) await modelReady;
      const routes = args.routes as Record<string, string>;
      const selected = await invokePort(
        command,
        {
          labels: Object.keys(routes),
          recognitionModel: getRecognitionModel(),
          recognitionMode: 'pose',
          recognition: cloneValue(poseSelectionRecognition),
        },
        context,
      );
      if (typeof selected !== 'string' || !Object.hasOwn(routes, selected)) {
        throw invalidResult(`Invalid pose input result: ${String(selected)}`);
      }
      return {sceneId: routes[selected] ?? '', reason: 'poseInput'};
    }
    if (command === 'imageInputToChangeScene') {
      const modelReady = prepareRecognitionModel(context);
      if (modelReady) await modelReady;
      const routes = args.routes as Record<string, string>;
      const selected = await invokePort(
        command,
        {
          labels: Object.keys(routes),
          recognitionModel: getRecognitionModel(),
          recognitionMode: 'image',
          recognition: cloneValue(poseSelectionRecognition),
        },
        context,
      );
      if (typeof selected !== 'string' || !Object.hasOwn(routes, selected)) {
        throw invalidResult(`Invalid image input result: ${String(selected)}`);
      }
      return {sceneId: routes[selected] ?? '', reason: 'imageInput'};
    }
    if (command === 'choice') {
      const options = args.options as Record<string, Record<string, unknown>>;
      const timeout = isRecord(args.timeout) ? args.timeout : undefined;
      if (navigationSkip) {
        const option = typeof timeout?.option === 'string' ? options[timeout.option] : undefined;
        if (!option) return null;
        await queueOptionVariables(option, context);
        return {sceneId: String(option.scene), reason: 'choice'};
      }
      const presentation = isRecord(args.presentation) ? args.presentation : undefined;
      return {
        sceneId: await dispatchChoice(options, timeout, presentation, context),
        reason: 'choice',
      };
    }
    if (command === 'setVariable' || command === 'changeVariable' || command === 'toggleVariable') {
      await queueVariableAction(command, String(args.name), args, context);
      return null;
    }
    if (command === 'pose') {
      // A pose step waits for the model itself, inside its skippable pose wait.
      await dispatchPose({target, args}, context);
      return null;
    }
    if (navigationSkip && command === 'audioControl' && args.operation === 'playUntilDone') {
      return null;
    }
    const portArgs = navigationSkip
      ? finishPresentationArgs(command, args)
      : command === 'say' || command === 'think' || command === 'narration'
        ? resolveSpeechStyle(command, args)
        : rehearsalSceneSkip && command === 'transition'
          ? finishPresentationArgs(command, args)
          : args;
    await invokePort(command, target === null ? {...portArgs} : {target, ...portArgs}, context);
    return null;
  }

  return Object.freeze({dispatch});
}
