import type {Dsl4AppScreen} from '../app-screen-backdrops.js';

interface ScreenRenderer {
  canvas: HTMLCanvasElement;
  getNativeSize(): [number, number];
  addOverlay(element: HTMLElement, mode: 'scale'): unknown;
  removeOverlay(element: HTMLElement): void;
}

/** Present App artwork in the renderer's overlay without making it a Stage costume. */
export function createDsl4AppScreenBackdropSurface(candidate: unknown) {
  const renderer = candidate as Partial<ScreenRenderer> | undefined;
  let active: {screen: Dsl4AppScreen; element: HTMLImageElement} | undefined;
  function hide(screen?: Dsl4AppScreen) {
    if (!active || (screen !== undefined && screen !== active.screen)) return;
    const {element} = active;
    active = undefined;
    try {
      renderer?.removeOverlay?.(element);
    } finally {
      element.remove();
    }
  }
  return {
    show(screen: Dsl4AppScreen, url: string) {
      const document = renderer?.canvas?.ownerDocument;
      if (
        !document ||
        typeof renderer?.addOverlay !== 'function' ||
        typeof renderer.removeOverlay !== 'function'
      )
        return false;
      const nativeSize = renderer.getNativeSize?.() ?? [480, 360];
      if (
        active?.screen === screen &&
        active.element.getAttribute('src') === url &&
        active.element.isConnected
      )
        return true;
      hide();
      const element = document.createElement('img');
      element.src = url;
      element.alt = '';
      element.setAttribute('aria-hidden', 'true');
      element.dataset.dsl4AppScreenBackdrop = screen;
      Object.assign(element.style, {
        display: 'block',
        pointerEvents: 'none',
        width: nativeSize[0] + 'px',
        height: nativeSize[1] + 'px',
      });
      renderer.addOverlay(element, 'scale');
      active = {screen, element};
      return true;
    },
    hide,
  };
}
