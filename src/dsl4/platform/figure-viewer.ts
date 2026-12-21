// Story-owned modal shared by chat and native bubble thumbnails.
export type Dsl4SpeechFigure = {asset: string; alt: string; caption?: string};
export type Dsl4FigureResource = {url: string; mimeType: string; release(): void};

export function createDsl4FigureViewer(doc: Document | undefined) {
  let dialog: HTMLDialogElement | undefined;
  let restore: (() => void) | undefined;
  let closeKeyPending = false;
  function close() {
    const current = dialog;
    if (!current) return;
    dialog = undefined;
    current.close();
    current.remove();
    restore?.();
    restore = undefined;
  }
  const intercept = (event: KeyboardEvent) => {
    if (closeKeyPending && event.type === 'keyup' && event.key === 'Escape') {
      closeKeyPending = false;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!dialog?.open) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (event.type === 'keydown') {
        closeKeyPending = true;
        close();
      }
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
    }
  };
  doc?.defaultView?.addEventListener('keydown', intercept, true);
  doc?.defaultView?.addEventListener('keyup', intercept, true);
  return {
    open(
      figure: Dsl4SpeechFigure,
      resource: Dsl4FigureResource,
      trigger?: {focus(): void; isConnected?: boolean},
    ): boolean {
      if (!doc?.body || !resource.url.startsWith('blob:') || resource.mimeType !== 'image/svg+xml')
        return false;
      close();
      const d = doc.createElement('dialog');
      if (typeof d.showModal !== 'function') return false;
      dialog = d;
      d.dataset.dsl4FigureViewer = '';
      d.dataset.kamishibaiKeymapIgnore = '';
      d.setAttribute('role', 'dialog');
      d.setAttribute('aria-modal', 'true');
      d.setAttribute('aria-label', figure.caption || figure.alt);
      Object.assign(d.style, {
        border: '0',
        borderRadius: '14px',
        padding: '14px',
        margin: 'auto',
        boxSizing: 'border-box',
        width: 'min(92vw, 1100px)',
        maxHeight: '94dvh',
        color: '#142d45',
        background: 'white',
        textAlign: 'center',
        overflow: 'auto',
        position: 'fixed',
      });
      const style = doc.createElement('style');
      style.textContent = '[data-dsl4-figure-viewer]::backdrop { background: rgba(0,0,0,.67); }';
      const image = doc.createElement('img');
      image.src = resource.url;
      image.alt = figure.alt;
      Object.assign(image.style, {
        display: 'block',
        width: '100%',
        maxHeight: '72dvh',
        objectFit: 'contain',
        margin: '8px auto',
      });
      const dismiss = doc.createElement('button');
      dismiss.type = 'button';
      const ja = /^ja\b/i.test(
        doc.documentElement.lang || doc.defaultView?.navigator.language || 'ja',
      );
      dismiss.textContent = ja ? '閉じる' : 'Close';
      dismiss.autofocus = true;
      Object.assign(dismiss.style, {
        border: '1px solid #9daebe',
        borderRadius: '8px',
        padding: '7px 16px',
        font: 'inherit',
        cursor: 'pointer',
        background: '#f4f7fa',
        color: '#142d45',
      });
      dismiss.onclick = close;
      const caption = doc.createElement('p');
      caption.textContent = figure.caption || figure.alt;
      d.append(style, dismiss, image, caption);
      const previous = trigger ?? (doc.activeElement as HTMLElement | null);
      restore = () => {
        if (previous?.isConnected) previous.focus();
      };
      d.addEventListener('cancel', (event) => {
        event.preventDefault();
        close();
      });
      d.addEventListener('click', (event) => {
        event.stopPropagation();
        if (event.target === d) {
          const bounds = d.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            close();
        }
      });
      for (const name of [
        'pointerdown',
        'pointerup',
        'mousedown',
        'mouseup',
        'touchstart',
        'touchend',
      ]) {
        d.addEventListener(name, (event) => event.stopPropagation());
      }
      (doc.fullscreenElement || doc.body).append(d);
      try {
        d.showModal();
        dismiss.focus();
        return true;
      } catch {
        d.remove();
        dialog = undefined;
        restore = undefined;
        return false;
      }
    },
    close,
    dispose() {
      close();
      doc?.defaultView?.removeEventListener('keydown', intercept, true);
      doc?.defaultView?.removeEventListener('keyup', intercept, true);
    },
  };
}
