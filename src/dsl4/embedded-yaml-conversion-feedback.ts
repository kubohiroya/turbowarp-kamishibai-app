import {
  createProjectRepresentationAdapter,
  type ProjectRepresentationAdapter,
  type ProjectRepresentationAdapterOptions,
} from '@kubohiroya/turbowarp-document-data/project-views';
import {kamishibaiProjectSchemaRepresentation} from './embedded-yaml-identity.js';

const activeFeedback = new WeakMap<
  Document,
  {panel: HTMLElement; restoreCursor: () => void; count: number}
>();

function afterPaint(view: Window): Promise<void> {
  return new Promise((resolve) => {
    const frame = view.requestAnimationFrame(() => {
      view.clearTimeout(fallback);
      view.setTimeout(resolve, 0);
    });
    // Animation frames may stop if the user switches tabs while the conversion starts.
    const fallback = view.setTimeout(() => {
      view.cancelAnimationFrame(frame);
      resolve();
    }, 100);
  });
}

/**
 * Shows the wait cursor on the element under the pointer only, through its own style. A style sheet
 * would make the browser check every element in the Editor before the first progress appears.
 */
function showWaitCursor(document: Document): () => void {
  let restore = () => {};
  let current: Element | undefined;
  const move = (element: Element | undefined) => {
    if (element === current) return;
    restore();
    restore = () => {};
    current = element;
    const style = (element as HTMLElement | SVGElement | undefined)?.style;
    if (!element || !style) return;
    const attribute = element.getAttribute('style');
    const value = style.getPropertyValue('cursor');
    const priority = style.getPropertyPriority('cursor');
    style.setProperty('cursor', 'wait', 'important');
    restore = () => {
      // Leave a cursor that the Editor has set in the meantime.
      if (style.getPropertyValue('cursor') !== 'wait') return;
      if (value) style.setProperty('cursor', value, priority);
      else style.removeProperty('cursor');
      // Read it first: the browser writes the attribute late, and would add an empty one afterwards.
      if (attribute === null && !element.getAttribute('style')) element.removeAttribute('style');
    };
  };
  const follow = (event: Event) => move(event.target as Element);
  move([...document.querySelectorAll(':hover')].at(-1));
  document.addEventListener('pointerover', follow, true);
  return () => {
    document.removeEventListener('pointerover', follow, true);
    move(undefined);
  };
}

/**
 * A bar that keeps moving while the Editor builds the blocks. The browser cannot animate a
 * `<progress>` element while scripts and layout keep it busy, but it can move a layer.
 */
function createProgressBar(document: Document, label: string): HTMLElement {
  const track = document.createElement('div');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', label);
  Object.assign(track.style, {
    height: '0.375rem',
    marginTop: '0.5rem',
    overflow: 'hidden',
    borderRadius: '0.1875rem',
    background: 'color-mix(in srgb, CanvasText 18%, Canvas)',
  });
  const bar = document.createElement('div');
  Object.assign(bar.style, {
    width: '25%',
    height: '100%',
    borderRadius: 'inherit',
    background: '#0075ff',
    willChange: 'transform, opacity',
  });
  track.append(bar);
  const still = document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still) bar.style.width = '100%';
  bar.animate(still ? {opacity: [1, 0.4]} : {transform: ['translateX(0)', 'translateX(300%)']}, {
    duration: 1000,
    direction: 'alternate',
    easing: 'ease-in-out',
    iterations: Infinity,
  });
  return track;
}

async function withFeedback<T>(operation: () => Promise<T>): Promise<T> {
  const document = globalThis.document;
  const view = document?.defaultView;
  if (!view || !document.body || document.hidden) return operation();
  const mount =
    document.activeElement?.closest('dialog[open]') ??
    document.querySelector('dialog[open]') ??
    document.body;
  let feedback = activeFeedback.get(document);
  if (!feedback) {
    const panel = document.createElement('div');
    panel.dataset.dsl4YamlConversion = 'true';
    Object.assign(panel.style, {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      zIndex: '2147483647',
      width: 'min(20rem, calc(100vw - 3rem))',
      boxSizing: 'border-box',
      padding: '1rem',
      border: '1px solid GrayText',
      borderRadius: '0.5rem',
      background: 'Canvas',
      color: 'CanvasText',
      boxShadow: '0 0.25rem 1rem rgb(0 0 0 / 25%)',
      font: '0.875rem/1.5 system-ui, sans-serif',
      pointerEvents: 'none',
    });
    const label = document.createElement('div');
    const language = document.documentElement.lang || view.navigator.language;
    label.textContent = /^ja(?:-|$)/iu.test(language)
      ? 'ブロック表示に切り替えています…'
      : 'Switching to Block view…';
    label.setAttribute('role', 'status');
    panel.append(label, createProgressBar(document, label.textContent));

    const restoreCursor = showWaitCursor(document);
    mount.append(panel);
    feedback = {panel, restoreCursor, count: 0};
    activeFeedback.set(document, feedback);
  } else if (feedback.panel.parentElement !== mount) {
    mount.append(feedback.panel);
  }
  feedback.count++;
  try {
    await afterPaint(view);
    return await operation();
  } finally {
    // The Editor draws the blocks after this returns. Keep the feedback until they are on screen,
    // without delaying the Editor.
    void afterPaint(view).then(() => {
      if (--feedback.count > 0) return;
      feedback.panel.remove();
      feedback.restoreCursor();
      activeFeedback.delete(document);
    });
  }
}

/** Give the Editor a paint before running the synchronous parts of a representation transaction. */
export function createKamishibaiDocumentRepresentationAdapter(
  options: ProjectRepresentationAdapterOptions,
): ProjectRepresentationAdapter {
  const adapter = createProjectRepresentationAdapter(options);
  const {previewRepresentation, prepareRepresentation, commitRepresentation} = adapter;
  const scriptBlocks = (kind?: string) =>
    kind === 'schema-blocks' || kind === kamishibaiProjectSchemaRepresentation;
  return {
    ...adapter,
    ...(previewRepresentation && {
      previewRepresentation: (snapshot, request) =>
        scriptBlocks(request?.kind)
          ? withFeedback(() => previewRepresentation(snapshot, request))
          : previewRepresentation(snapshot, request),
    }),
    prepareRepresentation: (snapshot, request) =>
      scriptBlocks(request?.kind) && request?.direction === 'from-source'
        ? withFeedback(() => prepareRepresentation(snapshot, request))
        : prepareRepresentation(snapshot, request),
    commitRepresentation: (snapshot, candidate) =>
      scriptBlocks(candidate?.kind) && candidate?.direction === 'from-source'
        ? withFeedback(() => commitRepresentation(snapshot, candidate))
        : commitRepresentation(snapshot, candidate),
  };
}
