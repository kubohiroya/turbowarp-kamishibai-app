import {dsl4PlainTextFromContentRuns, type Dsl4ContentRun} from '../content-run.js';

const colorVariables = {
  panel: '--choice-panel',
  button: '--choice-button',
  text: '--choice-text',
  hover: '--choice-hover',
  focus: '--choice-focus',
} as const;

export interface Dsl4StageButtonPresentation {
  readonly title?: string;
  readonly layout?: 'row' | 'column';
  readonly position?: 'top' | 'center' | 'bottom';
  readonly theme?: Readonly<
    Partial<Record<keyof typeof colorVariables, string>> & {cornerRadius?: number}
  >;
}

export interface Dsl4StageButton {
  readonly id: string;
  readonly inspectData?: unknown;
  readonly key?: string;
  readonly label: () => readonly Dsl4ContentRun[];
}

const stylesheet = `
[data-dsl4-stage-buttons]{box-sizing:border-box;position:absolute;inset:0;z-index:5;
  pointer-events:none;display:grid;justify-items:center;align-items:end;padding:min(4%,1.25rem);
  container-type:size;color:var(--choice-text,#fff7ea)}
[data-dsl4-stage-buttons][data-position=top]{align-items:start}
[data-dsl4-stage-buttons][data-position=center]{align-items:center}
[data-dsl4-stage-buttons] .stage-button-panel{box-sizing:border-box;display:grid;gap:.45em;
  width:min(100%,32rem);max-height:100%;min-height:0;padding:.65em;overflow:auto;
  border-radius:var(--choice-radius,.75rem);background:var(--choice-panel,#152131e8);pointer-events:auto;
  font:600 clamp(.8rem,4cqw,1.25rem)/1.35 system-ui,sans-serif}
[data-dsl4-stage-buttons] .stage-button-title{font-size:1em;margin:0;text-align:center;overflow-wrap:anywhere}
[data-dsl4-stage-buttons] .stage-button-items{display:flex;gap:.45em;flex-direction:column}
[data-dsl4-stage-buttons][data-layout=row] .stage-button-items{flex-direction:row;flex-wrap:wrap}
[data-dsl4-stage-buttons] button{box-sizing:border-box;flex:1 1 auto;min-height:2.75rem;
  max-width:100%;padding:.42em .8em;font:inherit;border:1px solid #ffffff5e;
  border-radius:var(--choice-radius,.75rem);background:var(--choice-button,#3e5064);color:inherit;
  cursor:pointer;pointer-events:auto;overflow-wrap:anywhere}
[data-dsl4-stage-buttons] button:hover{background:var(--choice-hover,#546b84)}
[data-dsl4-stage-buttons] button:focus-visible{background:var(--choice-hover,#546b84);
  outline:3px solid var(--choice-focus,#ffd582);outline-offset:-3px}
[data-dsl4-stage-buttons] button:disabled{cursor:default}
`;

function applyTheme(container: HTMLElement, presentation: Dsl4StageButtonPresentation) {
  const theme = presentation.theme;
  if (!theme) return;
  for (const [name, variable] of Object.entries(colorVariables)) {
    const color = theme[name as keyof typeof colorVariables];
    if (color && /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(color)) {
      container.style.setProperty(variable, color);
    }
  }
  if (theme.cornerRadius !== undefined && theme.cornerRadius >= 0 && theme.cornerRadius <= 40) {
    container.style.setProperty('--choice-radius', `${theme.cornerRadius}px`);
  }
}

/** Stage buttons share presentation and keyboard behavior. The caller owns selection and state. */
export function createDsl4StageButtonGroup({
  mount,
  buttons,
  presentation = {},
  groupLabel,
  shortcuts = new Map(buttons.flatMap(({id, key}) => (key ? [[key, id]] : []))),
  onActivate,
}: {
  mount: HTMLElement;
  buttons: readonly Dsl4StageButton[];
  presentation?: Dsl4StageButtonPresentation;
  groupLabel: string;
  shortcuts?: ReadonlyMap<string, string>;
  onActivate: (id: string) => void;
}) {
  const document = mount.ownerDocument;
  const previousFocus = document.activeElement as HTMLElement | null;
  const previousPosition = mount.style.position;
  const needsPosition = document.defaultView?.getComputedStyle(mount).position === 'static';
  const root = document.createElement('section');
  root.setAttribute('data-dsl4-stage-buttons', '');
  root.setAttribute('data-kamishibai-keymap-ignore', '');
  root.dataset.layout = presentation.layout ?? 'column';
  root.dataset.position = presentation.position ?? 'bottom';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', presentation.title ?? groupLabel);
  applyTheme(root, presentation);
  const style = document.createElement('style');
  style.textContent = stylesheet;
  const panel = document.createElement('div');
  panel.className = 'stage-button-panel';
  if (presentation.title !== undefined) {
    const title = document.createElement('h2');
    title.className = 'stage-button-title';
    title.textContent = presentation.title;
    panel.append(title);
  }
  const items = document.createElement('div');
  items.className = 'stage-button-items';
  panel.append(items);
  root.append(style, panel);

  let disposed = false;
  const entries = buttons.map(({id, key, label}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.choiceOption = id;
    if (key) button.setAttribute('aria-keyshortcuts', key.replace(/^(?:Key|Digit)(?=\w$)/u, ''));
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!disposed) onActivate(id);
    });
    items.append(button);
    return {id, label, button, displayed: ''};
  });

  function refresh() {
    for (const entry of entries) {
      const runs = entry.label();
      const displayed = JSON.stringify(runs);
      if (displayed === entry.displayed) continue;
      entry.displayed = displayed;
      entry.button.setAttribute('aria-label', dsl4PlainTextFromContentRuns(runs) || entry.id);
      entry.button.replaceChildren(
        ...runs.map((run) => {
          if (run.type === 'text') return document.createTextNode(run.text);
          const ruby = document.createElement('ruby');
          const reading = document.createElement('rt');
          reading.textContent = run.reading;
          ruby.append(run.base, reading);
          return ruby;
        }),
      );
    }
  }

  // The document's stage keymap ignores interactive elements. Handle authored shortcuts from
  // within the group while keeping native Tab, Space and Enter behavior on every button.
  root.addEventListener('keydown', (event) => {
    if (
      disposed ||
      event.repeat ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const id = shortcuts.get(event.code);
    if (id === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    onActivate(id);
  });
  // The group is built and labels validated before it owns any mounted resources.
  refresh();
  if (needsPosition) mount.style.position = 'relative';
  try {
    mount.append(root);
  } catch (error) {
    root.remove();
    if (needsPosition) mount.style.position = previousPosition;
    throw error;
  }
  return {
    focus() {
      if (!disposed) entries[0]?.button.focus({preventScroll: true});
    },
    refresh,
    dispose() {
      if (disposed) return;
      disposed = true;
      const hadFocus = root.contains(document.activeElement);
      root.remove();
      if (needsPosition && mount.style.position === 'relative')
        mount.style.position = previousPosition;
      if (hadFocus && previousFocus?.isConnected) previousFocus.focus({preventScroll: true});
    },
  };
}
