import {
  createProjectRepresentationAdapter,
  type ProjectRepresentationAdapter,
  type ProjectRepresentationAdapterOptions,
} from '@kubohiroya/turbowarp-document-data/project-views';
import {kamishibaiProjectSchemaRepresentation} from './embedded-yaml-identity.js';

const activeFeedback = new WeakMap<
  Document,
  {panel: HTMLElement; cursorStyle: HTMLStyleElement; painted: Promise<void>; count: number}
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
      ? '台本ブロックに変換しています…'
      : 'Converting to script blocks…';
    label.setAttribute('role', 'status');
    const progress = document.createElement('progress');
    progress.setAttribute('aria-label', label.textContent);
    progress.style.width = '100%';
    panel.append(label, progress);

    const cursorStyle = document.createElement('style');
    cursorStyle.textContent = ':root, body *, dialog::backdrop { cursor: wait !important; }';
    document.head.append(cursorStyle);
    mount.append(panel);
    feedback = {panel, cursorStyle, painted: afterPaint(view), count: 0};
    activeFeedback.set(document, feedback);
  } else if (feedback.panel.parentElement !== mount) {
    mount.append(feedback.panel);
  }
  feedback.count++;
  try {
    await feedback.painted;
    return await operation();
  } finally {
    if (--feedback.count === 0) {
      feedback.panel.remove();
      feedback.cursorStyle.remove();
      activeFeedback.delete(document);
    }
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
