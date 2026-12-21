import {
  createBubbleComposition,
  type BubbleCompositionOptions,
  type BubbleSurface,
} from '@kubohiroya/turbowarp-bubble/composition';
import type {Dsl4AlternateCaptionMode} from '../caption-mode.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Give Bubble a stage surface for captions while reusing its reveal, audio and close lifecycle. */
export function createDsl4CaptionComposition(options: {
  runtime: unknown;
  textStyles: Readonly<Record<string, unknown>>;
  audio: BubbleCompositionOptions['audio'];
  scheduler?: BubbleCompositionOptions['scheduler'];
}) {
  const renderer =
    isRecord(options.runtime) && isRecord(options.runtime.renderer)
      ? options.runtime.renderer
      : null;
  const canvas = renderer?.canvas as HTMLCanvasElement | undefined;
  const document = canvas?.ownerDocument ?? globalThis.document;
  const canOverlay =
    typeof renderer?.addOverlay === 'function' && typeof renderer.removeOverlay === 'function';
  const parent = canvas?.parentElement;
  const usesDom = !!document && (canOverlay || !!parent);
  const size = typeof renderer?.getNativeSize === 'function' ? renderer.getNativeSize() : null;
  const [width, height] = Array.isArray(size) && size.length === 2 ? size : [480, 360];
  const textScale = Math.min(width / 480, height / 360);
  const nodes = new WeakMap<object, {text: HTMLElement; theme: HTMLElement}>();

  function updateStyle(target: object, styleName: string) {
    const entry = nodes.get(target);
    if (!entry) return;
    const style = Object.hasOwn(options.textStyles, styleName)
      ? options.textStyles[styleName]
      : null;
    if (!isRecord(style)) return;
    const {text, theme} = entry;
    if (typeof style.color === 'string') text.style.color = style.color;
    if (typeof style.background === 'string') theme.style.background = style.background;
    if (typeof style.font === 'string') text.style.fontFamily = style.font;
    if (typeof style.align === 'string') text.style.textAlign = style.align;
    if (typeof style.size === 'number' && Number.isFinite(style.size))
      text.style.fontSize = `${(14 * textScale * style.size) / 100}px`;
  }
  const composition = createBubbleComposition({
    ...(options.audio === undefined ? {} : {audio: options.audio}),
    ...(options.scheduler === undefined ? {} : {scheduler: options.scheduler}),
    textCapability: {
      setText({styleName, target, text}) {
        updateStyle(target, styleName);
        const entry = nodes.get(target);
        if (entry) entry.text.textContent = text;
      },
      setRichText({styleName, target, runs}) {
        updateStyle(target, styleName);
        const entry = nodes.get(target);
        if (!entry) return;
        const doc = entry.text.ownerDocument;
        entry.text.replaceChildren(
          ...runs.map((run) => {
            if (run.type === 'text') {
              if (!run.appearance) return doc.createTextNode(run.text);
              const span = doc.createElement('span');
              span.textContent = run.text;
              if (run.appearance.color) span.style.color = run.appearance.color;
              if (run.appearance.fontWeight) span.style.fontWeight = run.appearance.fontWeight;
              return span;
            }
            const ruby = doc.createElement('ruby');
            const reading = doc.createElement('rt');
            reading.textContent = run.reading;
            ruby.append(run.base, reading);
            return ruby;
          }),
        );
      },
      releaseTarget(target) {
        nodes.delete(target);
      },
    },
    createSurface({style}): BubbleSurface {
      const mode = style.name.match(
        /^__dsl4-caption-(bottom|left|intertitle|hidden)\//u,
      )?.[1] as Dsl4AlternateCaptionMode;
      const target = {};
      if (mode === 'hidden' || !usesDom || !document)
        return {
          targets: {text: target},
          setLayerVisible() {},
          updateStyle() {},
          show() {},
          hide() {},
          dispose() {},
        };
      const root = document.createElement('div');
      root.dataset.dsl4CaptionSurface = mode;
      const theme = document.createElement('div');
      const text = document.createElement('div');
      const defaults =
        'box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;font:600 19px/1.4 system-ui,sans-serif;color:white;';
      text.style.cssText = defaults;
      theme.style.cssText = 'padding:5px 12px;background:#151515d1;border-radius:6px;min-width:0;';
      root.style.cssText =
        'position:absolute;pointer-events:none;display:flex;overflow:hidden;z-index:4;box-sizing:border-box;';
      if (canOverlay) {
        const size =
          typeof renderer?.getNativeSize === 'function' ? renderer.getNativeSize() : null;
        const [width, height] = Array.isArray(size) && size.length === 2 ? size : [480, 360];
        Object.assign(root.style, {
          left: '0',
          top: '0',
          width: `${width}px`,
          height: `${height}px`,
        });
      } else {
        root.style.inset = '0';
      }
      if (mode === 'bottom') {
        Object.assign(root.style, {
          alignItems: 'flex-end',
          justifyContent: 'center',
          padding: '0 5% 4%',
        });
        theme.style.maxWidth = '100%';
      } else if (mode === 'left') {
        Object.assign(root.style, {alignItems: 'center', padding: '4%'});
        Object.assign(theme.style, {maxHeight: '100%', maxWidth: '36%'});
        Object.assign(text.style, {writingMode: 'vertical-rl', maxHeight: '100%'});
      } else {
        Object.assign(root.style, {alignItems: 'stretch', justifyContent: 'stretch'});
        Object.assign(theme.style, {
          display: 'grid',
          placeItems: 'center',
          width: '100%',
          padding: '8%',
          borderRadius: '0',
          background: '#161410',
        });
        text.style.textAlign = 'center';
      }
      root.hidden = true;
      root.style.display = 'none';
      theme.append(text);
      root.append(theme);
      nodes.set(target, {text, theme});
      const previousPosition = parent?.style.position;
      const needsPosition =
        !canOverlay &&
        parent &&
        document.defaultView?.getComputedStyle(parent).position === 'static';
      if (needsPosition) parent.style.position = 'relative';
      if (canOverlay && renderer)
        (renderer.addOverlay as (node: HTMLElement, mode: string) => unknown).call(
          renderer,
          root,
          'scale',
        );
      else parent?.append(root);
      return {
        targets: {text: target},
        setLayerVisible() {},
        updateStyle(style) {
          updateStyle(target, style.textStyle);
        },
        show() {
          root.hidden = false;
          root.style.display = 'flex';
        },
        hide() {
          root.hidden = true;
          root.style.display = 'none';
        },
        dispose() {
          try {
            if (canOverlay && renderer)
              (renderer.removeOverlay as (node: HTMLElement) => void).call(renderer, root);
          } finally {
            root.remove();
            if (needsPosition && parent.style.position === 'relative')
              parent.style.position = previousPosition ?? '';
          }
        },
      };
    },
  });
  return {composition, usesDom};
}
