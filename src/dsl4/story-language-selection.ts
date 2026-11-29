import type {Dsl4LocalizedLine, Dsl4StoryLocalization} from './story-localization.js';

export type Dsl4StoryLanguageKind = 'subtitle' | 'audio';

export interface Dsl4StoryLanguages {
  readonly subtitleLanguages: readonly string[];
  readonly audioLanguages: readonly string[];
  readonly subtitleLanguage: string | null;
  readonly audioLanguage: string | null;
}

export const dsl4LocalizedStoryFlagError = 'K4-LOCALIZATION-FLAG-001';
export const dsl4LocalizedStoryFlagMessage =
  'dsl4LocalizedStory must be enabled for stories with localized dialogue';

function browserLanguages(): readonly string[] {
  const navigator = globalThis.window?.navigator;
  if (navigator?.languages?.length) return navigator.languages;
  return navigator?.language ? [navigator.language] : [];
}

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

/** Keep selections outside the story so they do not change its identity or save data. */
export function createDsl4StoryLanguageSelection(
  storyDocument: Readonly<Record<string, unknown>>,
  preferredLanguages?: readonly string[],
) {
  const localization = storyDocument.localization as Dsl4StoryLocalization | undefined;
  if (localization === undefined) return null;
  const {tracks} = localization;
  const available = (field: keyof Dsl4LocalizedLine) =>
    Object.freeze(
      Object.entries(tracks)
        .filter(([, track]) =>
          Object.values(track.lines).some((scene) =>
            Object.values(scene).some((line) => line[field] !== null),
          ),
        )
        .map(([language]) => language),
    );
  const subtitleLanguages = available('subtitle');
  const audioLanguages = available('voiceAsset');
  const preferred = preferredLanguages ?? browserLanguages();
  let subtitleLanguage = initialLanguage(subtitleLanguages, preferred, localization.default);
  let audioLanguage = initialLanguage(audioLanguages, preferred, localization.default);

  function getStoryLanguages(): Dsl4StoryLanguages {
    return Object.freeze({subtitleLanguages, audioLanguages, subtitleLanguage, audioLanguage});
  }

  function setStoryLanguage(kind: Dsl4StoryLanguageKind, language: string | null) {
    if (kind === 'subtitle') {
      if (language !== null && !subtitleLanguages.includes(language)) return false;
      subtitleLanguage = language;
      return true;
    }
    if (kind === 'audio') {
      if (language !== null && !audioLanguages.includes(language)) return false;
      audioLanguage = language;
      return true;
    }
    return false;
  }

  function resolveLine(sceneId: string, lineId: string): Dsl4LocalizedLine {
    const line = (language: string | null) => {
      if (language === null) return undefined;
      const lines = tracks[language]?.lines;
      const scene = lines && Object.hasOwn(lines, sceneId) ? lines[sceneId] : undefined;
      return scene && Object.hasOwn(scene, lineId) ? scene[lineId] : undefined;
    };
    return {
      subtitle: line(subtitleLanguage)?.subtitle ?? null,
      voiceAsset: line(audioLanguage)?.voiceAsset ?? null,
    };
  }

  return Object.freeze({getStoryLanguages, setStoryLanguage, resolveLine});
}

export type Dsl4StoryLanguageSelection = NonNullable<
  ReturnType<typeof createDsl4StoryLanguageSelection>
>;
