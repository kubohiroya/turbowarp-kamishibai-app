/**
 * The DOM surface this runtime UI builds and mounts. Narrower than the platform's `HTMLElement` on
 * purpose: a suite fake only has to provide what is listed here.
 */
interface Dsl4RuntimeUiElement {
  [member: string]: unknown;
  id?: string;
  textContent?: string | null;
  hidden?: boolean;
  /** Set on the button nodes these surfaces create, absent on the rest. */
  type?: string;
  disabled?: boolean;
  dataset?: Record<string, string | undefined>;
  style: Record<string, string> & {cssText?: string};
  setAttribute(name: string, value: string): void;
  appendChild(child: Dsl4RuntimeUiElement): unknown;
  append?(...children: Dsl4RuntimeUiElement[]): unknown;
  replaceChildren?(...children: Dsl4RuntimeUiElement[]): unknown;
  remove(): void;
  focus?(): void;
  click?(): void;
  addEventListener(type: string, listener: (event: never) => unknown, options?: unknown): unknown;
  removeEventListener(
    type: string,
    listener: (event: never) => unknown,
    options?: unknown,
  ): unknown;
}

import {
  createAppShellApplicationMenu,
  resolveAppShellLocale,
} from '@kubohiroya/turbowarp-app-shell';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireElement(value: unknown, name: string) {
  if (!isRecord(value) || typeof value.appendChild !== 'function') {
    throw new TypeError(`${name} must be a DOM element`);
  }
  return value as Dsl4RuntimeUiElement;
}

function requireDocument(value: unknown) {
  if (!isRecord(value) || typeof value.createElement !== 'function') {
    throw new TypeError('document must provide createElement');
  }
  return value as Dsl4RuntimeUiElement;
}

export const dsl4RuntimeApplicationMenuDefaultIcons = Object.freeze({
  open: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij4KICA8cGF0aCBkPSJNNSAxMy41aDE0bDQuNSA1SDQzdjIySDV6IiBmaWxsPSIjZDg1NjU2IiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMi41IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+CiAgPHBhdGggZD0iTTUgMTguNWgzOCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjIuNSIvPgo8L3N2Zz4K',
  reload:
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij4KICA8cGF0aCBkPSJNNDMuNSAxOS40IDM4LjIgNy4xIDM2LjIgOS40QTE5IDE5IDAgMSAwIDQyLjQgMjguNkwzNi42IDI3LjFBMTMgMTMgMCAxIDEgMzIuNCAxNEwzMC40IDE2LjNaIiBmaWxsPSIjZDg1NjU2IiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMi41IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+Cjwvc3ZnPgo=',
  build:
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij48cGF0aCBkPSJNOCAxMWgzMnYyN0g4eiIgZmlsbD0iI2Q4NTY1NiIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjIuNSIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik0yNCA3djIybS04LTggOCA4IDgtOE0xNSAzNmgxOCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjMiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjwvc3ZnPg==',
  about:
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij4KICA8Y2lyY2xlIGN4PSIyNCIgY3k9IjI0IiByPSIxOSIgZmlsbD0iI2Q4NTY1NiIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjIuNSIvPgogIDxjaXJjbGUgY3g9IjI0IiBjeT0iMTUiIHI9IjIuNSIgZmlsbD0iIzAwMCIvPgogIDxwYXRoIGQ9Ik0yNCAyMnYxMyIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjQiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPgo8L3N2Zz4K',
  settings:
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij4KICA8cGF0aCBkPSJtMjAgNS0xIDYtNCAyLTYtMi00IDcgNSA0djRsLTUgNCA0IDcgNi0yIDQgMiAxIDZoOGwxLTYgNC0yIDYgMiA0LTctNS00di00bDUtNC00LTctNiAyLTQtMi0xLTZaIiBmaWxsPSIjZDg1NjU2IiBzdHJva2U9IiMwMDAiIHN0cm9rZS13aWR0aD0iMi41IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+CiAgPGNpcmNsZSBjeD0iMjQiIGN5PSIyNCIgcj0iNyIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMDAwIiBzdHJva2Utd2lkdGg9IjIuNSIvPgo8L3N2Zz4K',
});

// The menu artwork ships as dark line art so it stays legible on a light editor page. The stage
// buttons are dark teal, so the runtime recolors the same asset instead of shipping a second set.
const menuIconFilter = 'invert(1) brightness(1.7) saturate(.35)';

/** The application actions, which are also the keys of both layout tables. */
type MenuAction = 'open' | 'reload' | 'build' | 'buildCompiled' | 'about' | 'settings';

const compactLayout = Object.freeze({
  open: {left: '10%', top: '25.5556%', width: '36.6667%', height: '24.4444%'},
  reload: {left: '53.3333%', top: '25.5556%', width: '36.6667%', height: '24.4444%'},
  build: {left: '10%', top: '45%', width: '36.6667%', height: '24.4444%'},
  buildCompiled: {left: '53.3333%', top: '45%', width: '36.6667%', height: '24.4444%'},
  about: {left: '10%', top: '58.8889%', width: '36.6667%', height: '24.4444%'},
  settings: {left: '53.3333%', top: '58.8889%', width: '36.6667%', height: '24.4444%'},
});

const buildLayout = Object.freeze({
  open: {left: '10%', top: '18%', width: '36.6667%', height: '24.4444%'},
  reload: {left: '53.3333%', top: '18%', width: '36.6667%', height: '24.4444%'},
  build: {left: '10%', top: '43%', width: '80%', height: '20%'},
  buildCompiled: {left: '53.3333%', top: '43%', width: '36.6667%', height: '20%'},
  about: {left: '10%', top: '68%', width: '36.6667%', height: '24.4444%'},
  settings: {left: '53.3333%', top: '68%', width: '36.6667%', height: '24.4444%'},
});

// Without the open action the reload button occupies its row on its own.
const playbackLayout = Object.freeze({
  ...compactLayout,
  reload: {left: '31.6667%', top: '25.5556%', width: '36.6667%', height: '24.4444%'},
});

// With both build actions the row is shared: the source build on the left, compiled on the right.
const splitBuildLayout = Object.freeze({
  ...buildLayout,
  build: {left: '10%', top: '43%', width: '36.6667%', height: '20%'},
});

/**
 * Render the application actions above the stage without adding Scratch sprites or clones.
 * The overlay is owned by the stage mount, so it cannot escape into the surrounding editor UI.
 *
 * The menu mechanics live in `@kubohiroya/turbowarp-app-shell`. This module owns the Kamishibai
 * action set, its stage-relative layout, the icon recolor, and the `data-dsl4-*` hooks.
 */
export function createDsl4RuntimeApplicationMenu(options: {
  document: unknown;
  mount: unknown;
  locales: Readonly<Record<'en' | 'ja', Readonly<Record<string, string>>>>;
  icons?: Readonly<Partial<Record<MenuAction, string>>>;
  initialLocale?: 'en' | 'ja';
  onOpen?: () => unknown | Promise<unknown>;
  onReload: () => unknown | Promise<unknown>;
  onBuild?: () => unknown | Promise<unknown>;
  /** Builds the same distribution without its YAML (the compiled profile). Requires onBuild. */
  onBuildCompiled?: () => unknown | Promise<unknown>;
  onAbout: () => unknown | Promise<unknown>;
  onSettings?: () => unknown | Promise<unknown>;
  onError?: (error: unknown) => unknown;
  openVisible?: boolean;
  reloadEnabled?: boolean;
  buildVisible?: boolean;
  buildEnabled?: boolean;
}) {
  if (!isRecord(options)) throw new TypeError('application menu options are required');
  const document = requireDocument(options.document);
  const mount = requireElement(options.mount, 'mount');
  const openVisible = options.openVisible ?? true;
  if (typeof openVisible !== 'boolean') throw new TypeError('open visible state must be boolean');
  if (openVisible && typeof options.onOpen !== 'function') {
    throw new TypeError('onOpen must be a function when the open action is visible');
  }
  if (options.onOpen !== undefined && typeof options.onOpen !== 'function') {
    throw new TypeError('onOpen must be a function');
  }
  for (const callback of ['onReload', 'onAbout'] as const) {
    if (typeof options[callback] !== 'function') {
      throw new TypeError(`${callback} must be a function`);
    }
  }
  if (options.onBuild !== undefined && typeof options.onBuild !== 'function') {
    throw new TypeError('onBuild must be a function');
  }
  if (options.onBuildCompiled !== undefined) {
    if (typeof options.onBuildCompiled !== 'function')
      throw new TypeError('onBuildCompiled must be a function');
    if (options.onBuild === undefined) throw new TypeError('onBuildCompiled requires onBuild');
  }
  for (const locale of ['en', 'ja'] as const) {
    if (!isRecord(options.locales?.[locale])) {
      throw new TypeError(`locales.${locale} must be an object`);
    }
    for (const key of ['open', 'reload', 'about']) {
      if (typeof options.locales[locale][key] !== 'string') {
        throw new TypeError(`locales.${locale}.${key} must be a string`);
      }
    }
    if (options.onBuild !== undefined && typeof options.locales[locale].build !== 'string') {
      throw new TypeError(`locales.${locale}.build must be a string`);
    }
    if (
      options.onBuildCompiled !== undefined &&
      typeof options.locales[locale].buildCompiled !== 'string'
    ) {
      throw new TypeError(`locales.${locale}.buildCompiled must be a string`);
    }
  }
  const icons: Record<string, string> = {
    ...dsl4RuntimeApplicationMenuDefaultIcons,
    ...(options.icons ?? {}),
  };
  // The compiled build is the same action with another output, so it shares the build artwork.
  icons.buildCompiled ??= icons.build as string;
  for (const action of ['open', 'reload', 'build', 'about', 'settings'] as const) {
    if (typeof icons?.[action] !== 'string' || icons[action].length === 0) {
      throw new TypeError(`icons.${action} must be a non-empty string`);
    }
  }

  let locale = options.initialLocale ?? resolveAppShellLocale();
  let reloadEnabled = options.reloadEnabled ?? true;
  if (typeof reloadEnabled !== 'boolean') {
    throw new TypeError('reloadEnabled must be a boolean');
  }
  let buildVisible = options.onBuild !== undefined && (options.buildVisible ?? false);
  let buildEnabled = options.buildEnabled ?? false;
  if (typeof buildVisible !== 'boolean') throw new TypeError('buildVisible must be a boolean');
  if (typeof buildEnabled !== 'boolean') throw new TypeError('buildEnabled must be a boolean');
  let buildStatus = '';

  const isBuildAction = (action: MenuAction) => action === 'build' || action === 'buildCompiled';
  const labelsOf = (action: string) =>
    Object.freeze({
      en: options.locales.en[action] ?? 'Settings',
      ja: options.locales.ja[action] ?? '設定',
    });
  const actionState = (action: MenuAction) => {
    const enabled =
      (action !== 'open' || openVisible) &&
      (action !== 'reload' || reloadEnabled) &&
      (!isBuildAction(action) || buildEnabled);
    const visible = (action !== 'open' || openVisible) && (!isBuildAction(action) || buildVisible);
    const layout = !buildVisible
      ? openVisible
        ? compactLayout
        : playbackLayout
      : options.onBuildCompiled
        ? splitBuildLayout
        : buildLayout;
    return {enabled, visible, position: layout[action]};
  };

  const definitions: ReadonlyArray<{id: MenuAction; onSelect: () => unknown | Promise<unknown>}> = [
    {id: 'open', onSelect: options.onOpen ?? (() => undefined)},
    {id: 'reload', onSelect: options.onReload},
    ...(options.onBuild === undefined ? [] : [{id: 'build' as const, onSelect: options.onBuild}]),
    ...(options.onBuildCompiled === undefined
      ? []
      : [{id: 'buildCompiled' as const, onSelect: options.onBuildCompiled}]),
    {id: 'about', onSelect: options.onAbout},
    ...(options.onSettings === undefined
      ? []
      : [{id: 'settings' as const, onSelect: options.onSettings}]),
  ];

  const menu = createAppShellApplicationMenu({
    document: document as unknown as Document,
    mount: mount as unknown as HTMLElement,
    initialLocale: locale,
    fallbackLocale: 'en',
    ariaLabel: 'Kamishibai application menu',
    actions: definitions.map(({id, onSelect}) => ({
      id,
      labels: labelsOf(id),
      icon: {url: icons[id] as string, filter: menuIconFilter},
      attributes: {'data-dsl4-menu-action': id},
      onSelect,
      ...actionState(id),
    })),
    status: {text: '', visible: false, color: '#004d40'},
    attributes: {
      root: {'data-dsl4-application-menu': 'true'},
      status: {'data-dsl4-menu-build-status': 'true'},
    },
    ...(options.onError === undefined ? {} : {onError: options.onError}),
  });

  function render() {
    for (const {id} of definitions) menu.setActionState(id, actionState(id));
    menu.setStatus({text: buildVisible ? buildStatus : '', visible: buildVisible});
  }

  function setLocale(value: 'en' | 'ja') {
    locale = value;
    menu.setLocale(locale);
  }

  function setReloadEnabled(enabled: boolean) {
    if (typeof enabled !== 'boolean') throw new TypeError('reload enabled state must be a boolean');
    reloadEnabled = enabled;
    render();
  }

  function setBuildState(state: {visible?: boolean; enabled?: boolean; status?: string}) {
    if (!isRecord(state)) throw new TypeError('build state must be an object');
    if (state.visible !== undefined) {
      if (typeof state.visible !== 'boolean')
        throw new TypeError('build visible state must be boolean');
      buildVisible = options.onBuild !== undefined && state.visible;
    }
    if (state.enabled !== undefined) {
      if (typeof state.enabled !== 'boolean')
        throw new TypeError('build enabled state must be boolean');
      buildEnabled = state.enabled;
    }
    if (state.status !== undefined) {
      if (typeof state.status !== 'string') throw new TypeError('build status must be a string');
      buildStatus = state.status.slice(0, 500);
    }
    render();
  }

  render();
  return Object.freeze({
    element: menu.element,
    show(nextLocale?: 'en' | 'ja') {
      if (nextLocale !== undefined) setLocale(nextLocale);
      return menu.show(locale);
    },
    hide: () => menu.hide(),
    setLocale,
    setReloadEnabled,
    setBuildState,
    dispose: () => menu.dispose(),
  });
}
