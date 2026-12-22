import type {Dsl4PreviewDocument, Dsl4PreviewElement} from '../preview-dom.js';

type Locale = 'en' | 'ja';

type StoryCredit = Readonly<{
  title: string;
  author: string;
  source?: string;
  license?: string;
  licenseUrl?: string;
}>;

type EndingCard = Readonly<{
  title?: string;
  message?: string;
  seconds: number;
  backgroundColor: string;
  textColor: string;
  showCredits: boolean;
}>;

const labels = {
  en: {ending: 'The End', credits: 'Credits', close: 'Close', continue: 'Continue'},
  ja: {ending: 'おしまい', credits: '素材クレジット', close: '閉じる', continue: '次へ'},
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('https://')) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    // Unusable sources can still be credited by title and creator.
  }
  return undefined;
}

export function readDsl4StoryCredits(titleScreen: unknown): readonly StoryCredit[] {
  if (!isRecord(titleScreen) || !Array.isArray(titleScreen.credits)) return [];
  return titleScreen.credits.flatMap((credit: unknown) => {
    if (!isRecord(credit) || typeof credit.title !== 'string' || typeof credit.author !== 'string')
      return [];
    const source = safeLink(credit.source);
    const licenseUrl = safeLink(credit.licenseUrl);
    return [
      {
        title: credit.title,
        author: credit.author,
        ...(source === undefined ? {} : {source}),
        ...(typeof credit.license === 'string' ? {license: credit.license} : {}),
        ...(licenseUrl === undefined ? {} : {licenseUrl}),
      },
    ];
  });
}

const nextWorkPattern =
  /^(?:https:\/\/[^\s#?]+|[A-Za-z0-9._~%!$&'()*+,;=@-][A-Za-z0-9._~%!$&'()*+,;=@/-]*)\.sb3$/u;

/** The next work named by `ending.next`, or null when it is absent or not a plain SB3 path. */
export function readDsl4NextWork(value: unknown) {
  return typeof value === 'string' && value.length <= 1024 && nextWorkPattern.test(value)
    ? value
    : null;
}

export function readDsl4StoryEnding(story: unknown): {
  card: EndingCard | null;
  credits: ReturnType<typeof readDsl4StoryCredits>;
  next?: string;
} | null {
  if (!isRecord(story) || !isRecord(story.ending)) return null;
  const {card} = story.ending;
  const color = (value: unknown, fallback: string) =>
    typeof value === 'string' && /^#[0-9a-f]{6}$/iu.test(value) ? value : fallback;
  const seconds = isRecord(card) ? card.seconds : undefined;
  const settings: EndingCard | null = isRecord(card)
    ? {
        ...(typeof card.title === 'string' ? {title: card.title} : {}),
        ...(typeof card.message === 'string' ? {message: card.message} : {}),
        seconds: typeof seconds === 'number' && seconds > 0 && seconds <= 120 ? seconds : 5,
        backgroundColor: color(card.backgroundColor, '#172323'),
        textColor: color(card.textColor, '#ffffff'),
        showCredits: card.showCredits !== false,
      }
    : null;
  const next = readDsl4NextWork(story.ending.next);
  if (settings === null && next === null) return null;
  return {
    card: settings,
    credits: readDsl4StoryCredits(story.titleScreen),
    ...(next === null ? {} : {next}),
  };
}

export type Dsl4StoryEnding = NonNullable<ReturnType<typeof readDsl4StoryEnding>>;

function appendCreditText(
  document: Dsl4PreviewDocument,
  parent: Dsl4PreviewElement,
  value: string,
  href?: string,
) {
  const text = document.createElement(href ? 'a' : 'span');
  text.textContent = value;
  if (href) {
    text.setAttribute('href', href);
    text.setAttribute('target', '_blank');
    text.setAttribute('rel', 'noopener noreferrer');
    text.style.color = 'inherit';
  }
  parent.appendChild(text);
}

function appendCredits(
  document: Dsl4PreviewDocument,
  parent: Dsl4PreviewElement,
  credits: readonly StoryCredit[],
  locale: Locale,
) {
  const heading = document.createElement('h3');
  heading.textContent = labels[locale].credits;
  heading.style.cssText = 'margin:.75em 0 .45em;font-size:1em';
  const list = document.createElement('ul');
  list.setAttribute('data-dsl4-story-credit-list', 'true');
  list.style.cssText = 'margin:0;padding:0;list-style:none;display:grid;gap:.45em';
  for (const credit of credits) {
    const item = document.createElement('li');
    appendCreditText(document, item, credit.title, credit.source);
    appendCreditText(document, item, ` — ${credit.author}`);
    if (credit.license) {
      appendCreditText(document, item, ' · ');
      appendCreditText(document, item, credit.license, credit.licenseUrl);
    }
    list.appendChild(item);
  }
  parent.appendChild(heading);
  parent.appendChild(list);
}

/** Mounts one card at a time and owns its dismissal and timer. */
export function createDsl4StoryCardPresenter(
  document: Dsl4PreviewDocument,
  mount: Dsl4PreviewElement,
) {
  let dismiss: ((completed: boolean) => void) | null = null;

  function show({
    card,
    credits,
    locale,
  }: {
    card: EndingCard | null;
    credits: readonly StoryCredit[];
    locale: Locale;
  }) {
    dismiss?.(false);
    const root = document.createElement('section');
    root.setAttribute(card ? 'data-dsl4-ending-card' : 'data-dsl4-credits-card', 'true');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', card?.title ?? labels[locale][card ? 'ending' : 'credits']);
    root.style.cssText =
      'position:absolute;inset:0;z-index:2147483647;display:grid;place-items:center;box-sizing:border-box;padding:4%;pointer-events:auto;container-type:size;overflow:hidden;';
    root.style.backgroundColor = card?.backgroundColor ?? '#172323';
    root.style.color = card?.textColor ?? '#ffffff';
    const body = document.createElement('div');
    body.style.cssText =
      'box-sizing:border-box;max-height:92cqh;width:min(92cqw,60em);overflow:auto;text-align:center;font:clamp(12px,3.4cqw,22px)/1.5 system-ui,sans-serif;overflow-wrap:anywhere;';
    if (card) {
      const heading = document.createElement('h2');
      heading.textContent = card.title ?? labels[locale].ending;
      heading.style.cssText = 'margin:0 0 .4em;font-size:1.8em';
      body.appendChild(heading);
      if (card.message) {
        const message = document.createElement('p');
        message.textContent = card.message;
        message.style.cssText = 'margin:.25em 0;white-space:pre-wrap';
        body.appendChild(message);
      }
    }
    if (credits.length && card?.showCredits !== false)
      appendCredits(document, body, credits, locale);
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-dsl4-card-action', 'dismiss');
    button.textContent = labels[locale][card ? 'continue' : 'close'];
    button.style.cssText =
      'margin:.9em 0 0;padding:.3em .9em;border:1px solid currentColor;border-radius:.35em;background:transparent;color:inherit;font:inherit;cursor:pointer;';
    body.appendChild(button);
    root.appendChild(body);

    return new Promise<boolean>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const accept = () => complete(true);
      const escape = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        accept();
      };
      const complete = (completed: boolean) => {
        if (dismiss !== complete) return;
        dismiss = null;
        if (timer !== undefined) clearTimeout(timer);
        button.removeEventListener('click', accept);
        root.removeEventListener('keydown', escape);
        root.remove();
        resolve(completed);
      };
      dismiss = complete;
      button.addEventListener('click', accept);
      root.addEventListener('keydown', escape);
      mount.appendChild(root);
      button.focus?.();
      if (card) timer = setTimeout(accept, card.seconds * 1000);
    });
  }

  return {
    showEnding(ending: Dsl4StoryEnding, locale: Locale) {
      return ending.card
        ? show({card: ending.card, credits: ending.credits, locale})
        : Promise.resolve(true);
    },
    showCredits: (credits: readonly StoryCredit[], locale: Locale) =>
      show({card: null, credits, locale}),
    clear: () => dismiss?.(false),
  };
}
