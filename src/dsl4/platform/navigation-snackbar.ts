import type {Dsl4PreviewDocument, Dsl4PreviewElement} from '../preview-dom.js';

const actionLabels = new Map<string, readonly [string, string]>([
  ['say', ['台詞', 'Dialogue']],
  ['think', ['心の声', 'Thought']],
  ['setText', ['字幕', 'On-screen text']],
  ['narration', ['ナレーション', 'Narration']],
  ['wait', ['待ち時間', 'Wait']],
  ['stage', ['背景', 'Backdrop']],
  ['pose', ['ポーズ', 'Pose']],
  ['choice', ['選択肢', 'Choice']],
]);

function navigationMessage(details: Readonly<Record<string, unknown>>, locale: 'ja' | 'en') {
  const {direction, movement, sceneNumber, actionNumber, actionCommand, text} = details;
  if (
    (direction !== 'forward' && direction !== 'back') ||
    typeof sceneNumber !== 'number' ||
    sceneNumber < 1
  )
    return undefined;
  const ja = locale === 'ja';
  const back = direction === 'back';
  const scene = ja ? `第${sceneNumber}場面` : `Scene ${sceneNumber}`;
  if (movement === 'resume') return ja ? `${scene}から再生を再開` : `Resumed playback at ${scene}`;
  if (movement === 'sceneStart') {
    if (ja) return back ? `${scene}の先頭に戻りました` : `${scene}の先頭に進みました`;
    return back ? `Went back to the start of ${scene}` : `Advanced to the start of ${scene}`;
  }
  if (movement === 'scene') {
    if (ja) return back ? `${scene}に戻りました` : `${scene}に進みました`;
    return back ? `Went back to ${scene}` : `Advanced to ${scene}`;
  }
  if (typeof actionNumber !== 'number' || actionNumber < 1) return undefined;
  if (movement === 'actionStart') {
    return ja
      ? `${scene}・${actionNumber}番目の先頭に戻りました`
      : `Went back to the start of step ${actionNumber} in ${scene}`;
  }
  if (movement !== 'action') return undefined;
  const labels = actionLabels.get(String(actionCommand));
  if (typeof text === 'string') {
    const characters = Array.from(text.replace(/\s+/gu, ' ').trim());
    if (characters.length) {
      const excerpt =
        characters.length > 32 ? characters.slice(0, 32).join('') + '…' : characters.join('');
      if (ja)
        return `${labels?.[0] ?? '表示'}「${excerpt}」に${back ? '戻りました' : '進みました'}`;
      return `${back ? 'Went back' : 'Advanced'} to ${labels?.[1].toLowerCase() ?? 'text'} “${excerpt}”`;
    }
  }
  if (ja) {
    const position = `${scene}・${actionNumber}番目${labels ? `（${labels[0]}）` : ''}`;
    return back ? `${position}に戻りました` : `${position}に進みました`;
  }
  const position = `${scene}, step ${actionNumber}${labels ? ` (${labels[1]})` : ''}`;
  return back ? `Went back to ${position}` : `Advanced to ${position}`;
}

/** Display the destination of an explicit playback movement without intercepting input. */
export function createDsl4NavigationSnackbar(
  document: Dsl4PreviewDocument,
  mount: Dsl4PreviewElement,
) {
  const element = document.createElement('div');
  element.setAttribute('data-dsl4-navigation-snackbar', 'true');
  element.setAttribute('role', 'status');
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-atomic', 'true');
  element.style.cssText =
    'position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147481600;' +
    'display:none;width:max-content;max-width:calc(100% - 24px);box-sizing:border-box;' +
    'padding:8px 14px;border-radius:8px;background:rgba(26,27,32,.94);color:#fff;' +
    'font:500 clamp(12px,3.5vw,15px)/1.35 system-ui,sans-serif;' +
    'overflow-wrap:anywhere;text-align:center;pointer-events:none;user-select:none;';
  element.style.display = 'none';
  const position = mount.style.position;
  const needsPosition = mount !== document.body && (!position || position === 'static');
  if (needsPosition) mount.style.position = 'relative';
  mount.appendChild(element);

  let timeout: ReturnType<typeof setTimeout> | undefined;
  function hide() {
    clearTimeout(timeout);
    timeout = undefined;
    element.style.display = 'none';
    element.textContent = '';
  }

  return {
    show(details: Readonly<Record<string, unknown>>, locale: 'ja' | 'en') {
      const message = navigationMessage(details, locale);
      if (!message) return;
      clearTimeout(timeout);
      element.textContent = message;
      element.style.display = 'block';
      timeout = setTimeout(hide, 2200);
    },
    hide,
    dispose() {
      hide();
      element.remove();
      if (needsPosition && mount.style.position === 'relative') {
        mount.style.position = position ?? '';
      }
    },
  };
}
