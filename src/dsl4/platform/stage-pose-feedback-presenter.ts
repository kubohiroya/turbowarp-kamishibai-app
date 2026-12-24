import {createDsl4PoseStateEvent} from '../pose-feedback-policy.js';

const labels = {
  en: {
    region: 'Pose guide',
    prepare: 'Getting ready…',
    waiting: 'Try the pose',
    hold: 'Hold it!',
    done: 'Pose accepted!',
    progress: 'Progress',
    scores: 'Pose confidence',
    next: 'Next',
    skip: 'Next (skip pose)',
    remaining: (seconds: number) => `${seconds}s left`,
    title: (target: string) => `Try ${target}’s pose`,
    example: 'Example pose',
  },
  ja: {
    region: 'ポーズ案内',
    prepare: '準備中…',
    waiting: '正しいポーズを取ろう',
    hold: 'そのまま！',
    done: '✓ 成立！',
    progress: '成立まで',
    scores: 'いまのポーズ信頼度',
    next: '次へ',
    skip: '次へ（ポーズをとばす）',
    remaining: (seconds: number) => `残り${seconds}秒`,
    title: (target: string) => `${target}のポーズをとろう`,
    example: 'ポーズの見本',
  },
} as const;

const styles = `
[data-dsl4-stage-pose-guide]{position:absolute;inset:0;z-index:6;pointer-events:none;
  container-type:size;overflow:hidden;color:var(--pose-text,#f3f4f6);font:600 12px/1.25 system-ui,sans-serif}
[data-dsl4-stage-pose-guide] [hidden]{display:none!important}
[data-dsl4-stage-pose-guide] .pose-card{box-sizing:border-box;width:94%;margin:1.7cqh auto 0;
  padding:var(--pose-padding,clamp(5px,1.5cqw,14px));border:1px solid var(--pose-border,#cbd5e185);
  border-radius:var(--pose-radius,12px);background:var(--pose-background,#172029ed);
  display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:clamp(4px,1.4cqw,12px);align-items:center;
  box-shadow:0 4px 14px #0007;font-size:clamp(8px,2.15cqw,15px)}
[data-dsl4-stage-pose-guide] .pose-example{width:clamp(32px,13cqw,115px);height:clamp(30px,21cqh,116px);object-fit:contain}
[data-dsl4-stage-pose-guide] .pose-content{grid-column:2;min-width:0;display:grid;gap:.18em}
[data-dsl4-stage-pose-guide] .pose-title{font-size:1.2em;margin-inline-end:.55em}
[data-dsl4-stage-pose-guide] .pose-hint{font-weight:500;color:var(--pose-secondary-text,#d6e0ea)}
[data-dsl4-stage-pose-guide] .pose-summary,[data-dsl4-stage-pose-guide] .pose-score-label{display:flex;justify-content:space-between;gap:.3em}
[data-dsl4-stage-pose-guide] .pose-scores{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(9cqw,62px),1fr));gap:.25em}
[data-dsl4-stage-pose-guide] .pose-score{padding:.1em .3em;border:1px solid transparent;border-radius:4px;min-width:0}
[data-dsl4-stage-pose-guide] .pose-score[data-target]{border-color:var(--pose-matching,#a8efbe);background:#ffffff13}
[data-dsl4-stage-pose-guide] .pose-score-label>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsl4-stage-pose-guide] .pose-camera{display:inline-block;width:.9em;height:.64em;margin-inline-start:.25em;
  background:var(--pose-matching,#a8efbe);clip-path:polygon(0 0,67% 0,67% 29%,100% 3%,100% 97%,67% 71%,67% 100%,0 100%)}
[data-dsl4-stage-pose-guide] progress{display:block;appearance:none;width:100%;height:.38em;border:0;border-radius:99px;
  background:#ffffff36;accent-color:var(--pose-meter,var(--pose-waiting,#ffd582));color:var(--pose-meter,var(--pose-waiting,#ffd582));overflow:hidden}
[data-dsl4-stage-pose-guide] progress::-webkit-progress-bar{background:#ffffff36}
[data-dsl4-stage-pose-guide] progress::-webkit-progress-value{background:var(--pose-meter,var(--pose-waiting,#ffd582));border-radius:99px}
[data-dsl4-stage-pose-guide] progress::-moz-progress-bar{background:var(--pose-meter,var(--pose-waiting,#ffd582));border-radius:99px}
[data-dsl4-stage-pose-guide] .pose-score:not([data-target]){--pose-meter:var(--pose-inactive,#c1cad5)}
[data-dsl4-stage-pose-guide][data-phase=charging] .pose-score[data-target],
[data-dsl4-stage-pose-guide][data-phase=completed] .pose-score[data-target],
[data-dsl4-stage-pose-guide][data-phase=completed] .pose-summary{--pose-meter:var(--pose-matching,#a8efbe);color:var(--pose-matching,#a8efbe)}
[data-dsl4-stage-pose-guide] .pose-time{grid-column:3;text-align:center;white-space:nowrap}
[data-dsl4-stage-pose-guide] .pose-ring{margin:0 auto .2em;display:grid;place-items:center;width:clamp(24px,9cqw,65px);
  aspect-ratio:1;border-radius:50%;background:conic-gradient(#ffffff27 0 var(--pose-elapsed,0%),var(--pose-waiting,#ffd582) var(--pose-elapsed,0%) 100%)}
[data-dsl4-stage-pose-guide] .pose-ring button{width:83%;aspect-ratio:1;border:0;border-radius:50%;
  background:var(--pose-button,#384758);color:inherit;font:inherit;padding:0;cursor:pointer;pointer-events:auto}
[data-dsl4-stage-pose-guide] .pose-ring button:focus-visible{outline:2px solid #fff4e4;outline-offset:2px}
[data-dsl4-stage-pose-guide] .pose-ring button:disabled{opacity:.58;cursor:default}
`;

const themeColors = {
  background: '--pose-background',
  text: '--pose-text',
  secondaryText: '--pose-secondary-text',
  border: '--pose-border',
  waiting: '--pose-waiting',
  matching: '--pose-matching',
  inactive: '--pose-inactive',
  button: '--pose-button',
} as const;

export type Dsl4StagePoseTheme = Partial<Record<keyof typeof themeColors, string>> & {
  cornerRadius?: number;
  density?: 'compact' | 'comfortable';
};

export interface Dsl4StagePoseGuide {
  /** Names the pose in the list of scores, instead of its entry in `classes`. */
  label?: string;
  title?: string;
  hint?: string;
  imageUrl?: string;
  imageAlt?: string;
}

/** Render the built-in stage overlay from the same pose events used by the App runtime. */
export function createDsl4StagePoseFeedbackPresenter(options: {
  container: HTMLElement;
  /** A function is read for every pose event, so a language chosen during a wait shows at once. */
  locale?: string | (() => string | undefined);
  classes?: readonly {pose: string; label: string}[];
  guide?: (pose: string) => Dsl4StagePoseGuide | undefined;
  theme?: Dsl4StagePoseTheme;
  onSkip?: () => void;
}) {
  const {container} = options;
  const document = container.ownerDocument;
  const stage = (container.closest('[data-dsl4-app-shell]')?.parentElement ??
    container) as HTMLElement;
  const readCopy = () => {
    const locale = typeof options.locale === 'function' ? options.locale() : options.locale;
    return locale?.split('-')[0] === 'ja' ? labels.ja : labels.en;
  };
  let copy: typeof labels.ja | typeof labels.en = readCopy();
  const position = stage.style.position;
  const adjustedMount = document.defaultView?.getComputedStyle(stage).position === 'static';
  if (adjustedMount) stage.style.position = 'relative';

  function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }
  function meter(label: string) {
    const bar = element('progress');
    bar.max = 100;
    bar.value = 0;
    bar.setAttribute('aria-label', label);
    return bar;
  }
  const root = element('section');
  root.dataset.dsl4StagePoseGuide = 'true';
  root.setAttribute('aria-label', copy.region);
  root.hidden = true;
  const theme = options.theme ?? {};
  for (const [name, variable] of Object.entries(themeColors)) {
    const value = theme[name as keyof typeof themeColors];
    if (value && /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(value))
      root.style.setProperty(variable, value);
  }
  const radius = theme.cornerRadius;
  if (radius !== undefined && Number.isFinite(radius) && radius >= 0 && radius <= 40) {
    root.style.setProperty('--pose-radius', `${radius}px`);
  }
  if (theme.density === 'compact') root.style.setProperty('--pose-padding', 'clamp(3px,.8cqw,9px)');
  const style = element('style', '', styles);
  const card = element('div', 'pose-card');
  const picture = element('img', 'pose-example');
  picture.hidden = true;
  const content = element('div', 'pose-content');
  const prompt = element('div');
  const title = element('strong', 'pose-title');
  const hint = element('span', 'pose-hint');
  prompt.append(title, hint);
  const summary = element('div', 'pose-summary');
  const status = element('span');
  status.setAttribute('role', 'status');
  const readout = element('span');
  summary.append(status, readout);
  const progress = meter(copy.progress);
  const scores = element('div', 'pose-scores');
  scores.setAttribute('role', 'group');
  scores.setAttribute('aria-label', copy.scores);
  const scoresHeading = element('div', '', copy.scores);
  content.append(prompt, summary, progress, scoresHeading, scores);
  const time = element('div', 'pose-time');
  const ring = element('div', 'pose-ring');
  const skip = element('button', '', copy.next);
  skip.type = 'button';
  skip.setAttribute('aria-label', copy.skip);
  skip.addEventListener('click', () => options.onSkip?.());
  ring.append(skip);
  const timer = element('div');
  timer.setAttribute('role', 'timer');
  time.append(ring, timer);
  card.append(picture, content, time);
  root.append(style, card);
  // The app shell has no size of its own, and Packager positions it (`.sc-layers > *`). Inside it the
  // guide would measure itself against an empty box and collapse.
  stage.append(root);
  let active: string | undefined;
  let lastVisible = false;
  let meters: {pose: string; value: HTMLElement; bar: HTMLProgressElement}[] = [];

  function applyCopy() {
    const next = readCopy();
    if (next === copy) return;
    copy = next;
    root.setAttribute('aria-label', copy.region);
    progress.setAttribute('aria-label', copy.progress);
    scores.setAttribute('aria-label', copy.scores);
    setText(scoresHeading, copy.scores);
    setText(skip, copy.next);
    skip.setAttribute('aria-label', copy.skip);
  }
  function setText(node: HTMLElement, text: string) {
    if (node.textContent !== text) node.textContent = text;
  }
  function hide() {
    active = undefined;
    lastVisible = false;
    root.hidden = true;
    delete root.dataset.phase;
  }
  return Object.freeze({
    onPoseState(input: unknown) {
      const event = createDsl4PoseStateEvent(input);
      if (event.phase === 'cancelled' || (event.phase === 'completed' && !lastVisible)) {
        hide();
        return;
      }
      applyCopy();
      const panel = event.panel;
      const modelClasses = Object.keys(panel?.scores ?? {[event.pose]: 0});
      const configuredClasses = options.classes ?? [];
      const classes = [
        ...configuredClasses.filter(({pose}) => modelClasses.includes(pose)),
        ...modelClasses
          .filter((pose) => !configuredClasses.some((entry) => entry.pose === pose))
          .map((pose) => ({pose, label: pose})),
      ].map(({pose, label}) => ({pose, label: options.guide?.(pose)?.label ?? label}));
      const guide = options.guide?.(event.pose);
      const key = JSON.stringify([
        event.target,
        event.pose,
        event.stepIndex,
        classes,
        guide,
        copy.region,
      ]);
      if (active !== key) {
        active = key;
        title.textContent = guide?.title ?? copy.title(event.target);
        hint.textContent = guide?.hint ?? '';
        picture.hidden = !guide?.imageUrl;
        if (guide?.imageUrl) picture.src = guide.imageUrl;
        else picture.removeAttribute('src');
        picture.alt = guide?.imageAlt ?? copy.example;
        scores.replaceChildren();
        meters = classes.map(({pose, label}) => {
          const row = element('div', 'pose-score');
          const legend = element('div', 'pose-score-label');
          const caption = element('span', '', label);
          if (pose === event.pose) {
            row.dataset.target = 'true';
            const camera = element('span', 'pose-camera');
            camera.setAttribute('aria-hidden', 'true');
            caption.append(camera);
          }
          const value = element('span');
          legend.append(caption, value);
          const bar = meter(label);
          row.append(legend, bar);
          scores.append(row);
          return {pose, value, bar};
        });
      }
      lastVisible = true;
      root.hidden = false;
      root.dataset.phase = event.phase;
      const ready = panel?.ready ?? true;
      setText(
        status,
        panel?.notice ??
          (event.phase === 'completed'
            ? copy.done
            : event.phase === 'charging'
              ? copy.hold
              : ready
                ? copy.waiting
                : copy.prepare),
      );
      progress.value = event.progress * 100;
      setText(readout, `${copy.progress} ${Math.floor(progress.value)}%`);
      for (const {pose, value, bar} of meters) {
        bar.value = (panel?.scores[pose] ?? (pose === event.pose ? event.confidence : 0)) * 100;
        setText(value, `${Math.floor(bar.value)}%`);
      }
      const remaining = panel?.remainingSeconds;
      time.hidden = !options.onSkip && remaining === undefined;
      skip.hidden = !options.onSkip;
      skip.disabled = panel?.canSkip !== true || event.phase === 'completed';
      timer.hidden = remaining === undefined;
      if (remaining !== undefined && panel?.timeoutSeconds !== undefined) {
        const rounded = Math.ceil(remaining);
        const amount = document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? rounded
          : remaining;
        setText(timer, copy.remaining(rounded));
        ring.style.setProperty(
          '--pose-elapsed',
          `${Math.max(0, 1 - amount / panel.timeoutSeconds) * 100}%`,
        );
      } else {
        ring.style.removeProperty('--pose-elapsed');
      }
    },
    hide,
    dispose() {
      root.remove();
      if (adjustedMount && stage.style.position === 'relative') stage.style.position = position;
    },
  });
}
