import {
  normalizeDsl4ContentRuns,
  resolveDsl4InlineAppearance,
  type Dsl4ContentRun,
} from '../content-run.js';

import {
  createDsl4FigureViewer,
  type Dsl4FigureResource as ImageResource,
  type Dsl4SpeechFigure as Figure,
} from './figure-viewer.js';
type Speech = {
  actor: string;
  context: unknown;
  text: string | readonly Dsl4ContentRun[];
  figure: unknown;
};
type Style = {color?: string; fontWeight?: 'normal' | 'bold'};
type Snapshot = {
  actor: string;
  path: string;
  generation: number;
  runs: readonly (Dsl4ContentRun & {appearance?: Style})[];
  figure?: Figure;
};
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A self-contained static SVG may contain a raster screenshot. Allow only canonical,
 * bounded PNG data on an SVG image element; this is not an external URL or an SVG
 * document. All other non-fragment href values remain rejected.
 */
export function isDsl4EmbeddedPngHref(
  localName: string,
  namespaceURI: string | null,
  href: string,
): boolean {
  if (localName !== 'image' || namespaceURI !== 'http://www.w3.org/2000/svg') return false;
  const prefix = 'data:image/png;base64,';
  if (!href.startsWith(prefix) || href.length > 1024 * 1024) return false;
  const payload = href.slice(prefix.length);
  if (!payload || payload.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return false;
  try {
    const bytes = atob(payload);
    if (btoa(bytes) !== payload || bytes.length < 33) return false;
    if (bytes.slice(0, 8) !== '\x89PNG\r\n\x1a\n' || bytes.slice(8, 16) !== '\0\0\0\rIHDR')
      return false;
    const uint32 = (offset: number) =>
      bytes.charCodeAt(offset) * 0x1000000 +
      bytes.charCodeAt(offset + 1) * 0x10000 +
      bytes.charCodeAt(offset + 2) * 0x100 +
      bytes.charCodeAt(offset + 3);
    const width = uint32(16);
    const height = uint32(20);
    // Bound the decoded raster as well as the encoded SVG: a tiny compressed
    // payload must not request an arbitrarily big image allocation.
    return (
      width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216
    );
  } catch {
    return false;
  }
}

/** The chat UI reads this explicit surface. Native renderers may project spans to plain text. */
export function createDsl4ChatPresentation(
  runtime: Record<string, unknown>,
  story: Readonly<Record<string, unknown>>,
  acquire: (asset: string) => Promise<ImageResource>,
) {
  const renderer = record(runtime.renderer) ? runtime.renderer : undefined;
  const canvas = renderer?.canvas as HTMLCanvasElement | undefined;
  const viewer = createDsl4FigureViewer(canvas?.ownerDocument ?? globalThis.document);
  let snapshot: Snapshot | null = null;
  let live = true;
  const styles = record(story.inlineStyles) ? story.inlineStyles : {};
  const assets = record(story.assets) ? story.assets : {};
  const notify = () => {
    if (typeof runtime.emit === 'function') runtime.emit('KAMISHIBAI_CHAT_PRESENTATION');
  };
  const surface = Object.freeze({
    getSnapshot: () => snapshot,
    openFigure: viewer.open,
    closeFigure: viewer.close,
    async resolveFigure(asset: string) {
      if (!live || !Object.hasOwn(assets, asset)) throw new Error('Unknown figure');
      const descriptor = assets[asset];
      if (
        !record(descriptor) ||
        descriptor.kind !== 'image' ||
        descriptor.delivery === 'remote' ||
        descriptor.retention === 'scene' ||
        descriptor.loading === 'lazy'
      )
        throw new Error('Invalid figure asset');
      const resource = await acquire(asset);
      try {
        if (!live || resource.mimeType !== 'image/svg+xml' || !resource.url.startsWith('blob:'))
          throw new Error('Invalid figure resource');
        const blob = await (await fetch(resource.url)).blob();
        if (blob.size > 1024 * 1024) throw new Error('Figure exceeds size limit');
        const text = await blob.text();
        if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))
          throw new Error('Unsafe SVG declaration');
        const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
        if (xml.documentElement.localName !== 'svg' || xml.querySelector('parsererror'))
          throw new Error('Invalid SVG');
        for (const node of [xml.documentElement, ...xml.querySelectorAll('*')]) {
          if (
            [
              'script',
              'foreignobject',
              'iframe',
              'object',
              'embed',
              'link',
              'style',
              'animate',
              'set',
              'animatetransform',
              'animatemotion',
            ].includes(node.localName.toLowerCase())
          )
            throw new Error('Unsafe SVG element');
          for (const attr of [...node.attributes]) {
            const name = attr.localName.toLowerCase(),
              val = attr.value.trim();
            if (
              name.startsWith('on') ||
              name === 'src' ||
              (name === 'href' &&
                !val.startsWith('#') &&
                !isDsl4EmbeddedPngHref(node.localName, node.namespaceURI, val)) ||
              /@import|url\(\s*['"]?(?!#)/i.test(val)
            )
              throw new Error('Unsafe SVG attribute');
          }
        }
        if (!live) throw new Error('Figure session ended');
        return resource;
      } catch (error) {
        resource.release();
        throw error;
      }
    },
  });
  function show(speech: Speech) {
    if (
      !live ||
      !record(speech.context) ||
      typeof speech.context.actionPath !== 'string' ||
      typeof speech.context.generation !== 'number'
    )
      return;
    const runs = normalizeDsl4ContentRuns(speech.text).map((run) => {
      if (run.type !== 'text') return run;
      const appearance = resolveDsl4InlineAppearance(run.style, styles);
      return appearance === undefined ? run : Object.freeze({...run, appearance});
    });
    const f = speech.figure;
    const figure =
      record(f) && typeof f.asset === 'string' && typeof f.alt === 'string'
        ? Object.freeze({
            asset: f.asset,
            alt: f.alt,
            ...(typeof f.caption === 'string' ? {caption: f.caption} : {}),
          })
        : undefined;
    snapshot = Object.freeze({
      actor: speech.actor,
      path: speech.context.actionPath,
      generation: speech.context.generation,
      runs: Object.freeze(runs),
      ...(figure ? {figure} : {}),
    });
    notify();
  }
  function clear() {
    viewer.close();
    snapshot = null;
    notify();
  }
  return Object.freeze({
    show,
    clear,
    resolveFigure: surface.resolveFigure,
    openFigure: viewer.open,
    closeFigure: viewer.close,
    attach() {
      runtime.kamishibaiChatPresentation = surface;
    },
    dispose() {
      live = false;
      viewer.dispose();
      if (runtime.kamishibaiChatPresentation === surface) {
        delete runtime.kamishibaiChatPresentation;
        clear();
      }
    },
  });
}
