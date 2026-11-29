import type {Dsl4LocalizedStory} from './localized-story.js';

export function createDsl4LocalizedPlayback(story: Dsl4LocalizedStory) {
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
    subtitle: channels.subtitle.includes(story.default) ? story.default : null,
    voiceAsset: channels.voiceAsset.includes(story.default) ? story.default : null,
  });

  return Object.freeze({
    channels,
    getSelection: () => selection,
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
