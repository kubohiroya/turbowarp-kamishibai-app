import {readDsl4BrowserPreferredLanguages} from './browser-language-preferences.js';

const gestures = ['pointerup', 'touchend', 'keydown', 'click'] as const;
/** A context that is allowed to run starts well within this, so the notice does not flash. */
const noticeDelayMilliseconds = 400;

function createNotice(document: Document) {
  const element = document.createElement('div');
  const japanese = readDsl4BrowserPreferredLanguages(globalThis.navigator)[0]?.startsWith('ja');
  element.setAttribute('data-dsl4-audio-unlock', 'true');
  element.setAttribute('role', 'status');
  element.textContent = japanese ? '🔇 タップして音を出す' : '🔇 Tap to turn on sound';
  // The tap belongs to the story as well, so the notice never takes it.
  element.style.cssText =
    'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147481600;' +
    'padding:8px 14px;border-radius:8px;background:rgba(26,27,32,.94);color:#fff;' +
    'font:500 15px/1.35 system-ui,sans-serif;pointer-events:none;user-select:none;';
  return element;
}

/**
 * Get a suspended AudioContext running again while something is playing through it.
 *
 * Browsers start a context only during an interaction, so until one comes the person is told that
 * a tap turns the sound on.
 */
export function createDsl4AudioUnlock(
  context: AudioContext,
  view: Window | undefined = globalThis.window,
) {
  let users = 0;
  let waiting = false;
  let notice: HTMLElement | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  const resume = () => {
    // A refusal leaves the context suspended, and the next interaction tries again.
    void Promise.resolve(context.resume()).catch(() => {});
  };

  function update() {
    const wanted = users > 0 && context.state !== 'running' && context.state !== 'closed';
    if (wanted === waiting) return;
    waiting = wanted;
    if (waiting) {
      for (const name of gestures) view?.addEventListener(name, resume, {capture: true});
      noticeTimer = setTimeout(() => {
        const document = view?.document;
        if (!document?.body) return;
        notice = createNotice(document);
        (document.fullscreenElement ?? document.body).appendChild(notice);
      }, noticeDelayMilliseconds);
      resume();
    } else {
      for (const name of gestures) view?.removeEventListener(name, resume, {capture: true});
      clearTimeout(noticeTimer);
      notice?.remove();
      notice = null;
    }
  }

  context.addEventListener('statechange', update);
  return Object.freeze({
    /** Count the playbacks that want to be heard. */
    setPlaying(playing: boolean) {
      users += playing ? 1 : -1;
      update();
    },
    dispose() {
      context.removeEventListener('statechange', update);
      users = 0;
      update();
    },
  });
}
