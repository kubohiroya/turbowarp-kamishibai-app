import {
  createDsl4StageButtonGroup,
  type Dsl4StageButton,
  type Dsl4StageButtonPresentation,
} from './stage-button-group.js';

function mountForStage(runtime: unknown) {
  const renderer = (
    runtime as {
      renderer?: {canvas?: HTMLCanvasElement; overlayContainer?: HTMLElement};
    } | null
  )?.renderer;
  const overlay = renderer?.overlayContainer;
  return overlay?.isConnected ? overlay : renderer?.canvas?.parentElement;
}

/** A stage-button click is one candidate in the same race as keys, actor taps, and poses. */
export function createDsl4StageChoiceButtonPort(runtime: unknown) {
  if (!mountForStage(runtime)) return null;
  let active: ReturnType<typeof createDsl4StageButtonGroup> | null = null;
  return {
    choiceButtonInput(payload: Readonly<Record<string, unknown>>, context: unknown) {
      const {signal} = context as {signal: AbortSignal};
      const mount = mountForStage(runtime);
      if (!mount) throw new TypeError('Stage choice buttons require a mounted stage');
      const buttons = payload.buttons as readonly Dsl4StageButton[];
      const shortcuts = payload.shortcuts as ReadonlyMap<string, string>;
      const presentation = payload.presentation as Dsl4StageButtonPresentation | undefined;
      return new Promise<string>((resolve, reject) => {
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        if (active) throw new TypeError('Only one stage choice may be shown at a time');
        const group = createDsl4StageButtonGroup({
          mount,
          buttons,
          shortcuts,
          ...(presentation === undefined ? {} : {presentation}),
          groupLabel: mount.ownerDocument.documentElement?.lang.startsWith('ja')
            ? '選択肢'
            : 'Choices',
          onActivate(id) {
            close();
            resolve(id);
          },
        });
        function close() {
          signal.removeEventListener('abort', cancel);
          if (active === group) active = null;
          group.dispose();
        }
        function cancel() {
          close();
          reject(signal.reason);
        }
        active = group;
        if (signal.aborted) cancel();
        else {
          signal.addEventListener('abort', cancel, {once: true});
          group.focus();
        }
      });
    },
    refreshChoiceButtons() {
      active?.refresh();
    },
  };
}
