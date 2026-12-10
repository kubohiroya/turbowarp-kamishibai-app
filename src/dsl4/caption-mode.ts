export const dsl4CaptionModes = ['bubble', 'bottom', 'left', 'intertitle', 'hidden'] as const;
export type Dsl4CaptionMode = (typeof dsl4CaptionModes)[number];
export type Dsl4AlternateCaptionMode = Exclude<Dsl4CaptionMode, 'bubble'>;

export interface Dsl4CaptionConfiguration {
  readonly modes: readonly Dsl4CaptionMode[];
  readonly default?: Dsl4CaptionMode;
  readonly textStyles?: Readonly<
    Partial<Record<Exclude<Dsl4AlternateCaptionMode, 'hidden'>, string>>
  >;
}

export interface Dsl4CaptionSelection {
  readonly modes: readonly Dsl4CaptionMode[];
  getMode(): Dsl4CaptionMode;
  setMode(mode: string): boolean;
}

export function getDsl4CaptionConfiguration(story: Readonly<Record<string, unknown>>) {
  const presentation = story.presentation as
    Readonly<{captions?: Dsl4CaptionConfiguration}> | undefined;
  return presentation?.captions;
}

export function createDsl4CaptionSelection(
  story: Readonly<Record<string, unknown>>,
): Dsl4CaptionSelection | undefined {
  const configuration = getDsl4CaptionConfiguration(story);
  if (!configuration) return undefined;
  const modes = Object.freeze([...configuration.modes]);
  let current = configuration.default ?? modes[0]!;
  return Object.freeze({
    modes,
    getMode: () => current,
    setMode(value: string) {
      if (!modes.includes(value as Dsl4CaptionMode)) return false;
      current = value as Dsl4CaptionMode;
      return true;
    },
  });
}

export function dsl4CaptionStyleName(mode: Dsl4AlternateCaptionMode, style: string) {
  return `__dsl4-caption-${mode}/${style}`;
}
