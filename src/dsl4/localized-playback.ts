import type {Dsl4LocalizedStory} from './localized-story.js';

function localeBaseName(language: string) {
  try {
    return new Intl.Locale(language).baseName;
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

function initialLanguage(
  available: readonly string[],
  preferred: readonly string[],
  storyDefault: string,
) {
  if (available.length === 0) return null;
  const tags = available.map((language) => ({language, tag: localeBaseName(language)}));
  for (const preference of preferred) {
    const tag = localeBaseName(preference);
    if (!tag) continue;
    const exact = tags.find((candidate) => candidate.tag === tag);
    if (exact) return exact.language;

    // A broad browser locale can match a more specific track of that same locale.
    const variants = tags.filter((candidate) => candidate.tag?.startsWith(`${tag}-`));
    const variant =
      variants.find((candidate) => candidate.language === storyDefault) ?? variants[0];
    if (variant) return variant.language;

    // Try the parents of a specific locale, without choosing a sibling region or script.
    const parts = tag.split('-');
    while (parts.length > 1) {
      parts.pop();
      const parent = parts.join('-');
      const match = tags.find((candidate) => candidate.tag === parent);
      if (match) return match.language;
    }
  }
  return available.includes(storyDefault) ? storyDefault : null;
}

export function createDsl4LocalizedPlayback(
  story: Dsl4LocalizedStory,
  preferredLanguages: readonly string[] = [],
) {
  const languages = {subtitle: [] as string[], voiceAsset: [] as string[]};
  for (const [locale, track] of Object.entries(story.tracks)) {
    const lines = Object.values(track.lines).flatMap((scene) => Object.values(scene));
    for (const channel of ['subtitle', 'voiceAsset'] as const) {
      if (
        lines.some((line) => line[channel] !== null) ||
        (channel === 'subtitle' &&
          Object.values(track.labels ?? {}).some((scene) => Object.keys(scene).length > 0))
      )
        languages[channel].push(locale);
    }
  }
  const channels = Object.freeze({
    subtitle: Object.freeze(languages.subtitle),
    voiceAsset: Object.freeze(languages.voiceAsset),
  });
  type Channel = keyof typeof channels;
  let selection: Readonly<Record<Channel, string | null>> = Object.freeze({
    subtitle: initialLanguage(channels.subtitle, preferredLanguages, story.default),
    voiceAsset: initialLanguage(channels.voiceAsset, preferredLanguages, story.default),
  });

  return Object.freeze({
    channels,
    getSelection: () => selection,
    /** The language interpolated numbers are formatted in: the subtitle track, else the default. */
    getFormattingLocale: () => selection.subtitle ?? story.default,
    setSelection(channel: Channel, locale: string | null) {
      if (locale !== null && !channels[channel].includes(locale)) {
        throw new TypeError('This language is unavailable for the selected channel');
      }
      selection = Object.freeze({...selection, [channel]: locale});
    },
    resolveLabel(sceneId: string, labelId: string) {
      const resolve = (locale: string | null) => {
        if (locale === null) return undefined;
        const labels = story.tracks[locale]?.labels;
        const scene = labels && Object.hasOwn(labels, sceneId) ? labels[sceneId] : undefined;
        return scene && Object.hasOwn(scene, labelId) ? scene[labelId] : undefined;
      };
      return resolve(selection.subtitle) ?? resolve(story.default);
    },
    resolveLine(sceneId: string, lineId: string) {
      const current = selection;
      const resolve = (channel: Channel) => {
        const locale = current[channel];
        if (locale === null) return null;
        const lines = story.tracks[locale]?.lines;
        const scene = lines && Object.hasOwn(lines, sceneId) ? lines[sceneId] : undefined;
        return scene?.[lineId]?.[channel] ?? null;
      };
      return {subtitle: resolve('subtitle'), voiceAsset: resolve('voiceAsset')};
    },
  });
}

export type Dsl4LocalizedPlayback = ReturnType<typeof createDsl4LocalizedPlayback>;

export function copyDsl4LocalizedPlaybackSelection(
  previous: Dsl4LocalizedPlayback | undefined,
  next: Dsl4LocalizedPlayback | undefined,
) {
  if (!previous || !next) return;
  const selection = previous.getSelection();
  for (const channel of ['subtitle', 'voiceAsset'] as const) {
    const language = selection[channel];
    if (
      previous.channels[channel].length &&
      (language === null || next.channels[channel].includes(language))
    )
      next.setSelection(channel, language);
  }
}
