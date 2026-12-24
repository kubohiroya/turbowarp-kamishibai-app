export interface Dsl4LocalizedLine {
  readonly subtitle: string | null;
  readonly voiceAsset: string | null;
}

export type Dsl4LocalizedLines = Readonly<
  Record<string, Readonly<Record<string, Dsl4LocalizedLine>>>
>;

export type Dsl4LocalizedLabels = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The texts of a pose's guide that a language document may translate. */
export const dsl4LocalizedPoseGuideFields = ['label', 'title', 'hint', 'imageAlt'] as const;

export type Dsl4LocalizedPoseGuideField = (typeof dsl4LocalizedPoseGuideFields)[number];

/** Translations of the pose guide, by the pose's name in its recognition model. */
export type Dsl4LocalizedPoseGuides = Readonly<
  Record<string, Readonly<Partial<Record<Dsl4LocalizedPoseGuideField, string>>>>
>;

export interface Dsl4LocalizedTrack {
  readonly lines: Dsl4LocalizedLines;
  readonly labels?: Dsl4LocalizedLabels;
  readonly poseGuides?: Dsl4LocalizedPoseGuides;
}

export interface Dsl4LocalizedStory {
  readonly default: string;
  readonly tracks: Readonly<Record<string, Dsl4LocalizedTrack>>;
}

/** Locale identifiers must be usable by the same Intl implementation as story playback. */
export function canonicalizeDsl4LocalizedLocale(value: string): string | undefined {
  try {
    return Intl.getCanonicalLocales(value)[0];
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

const reservedLineIds = new Set(['__proto__', 'constructor', 'prototype']);

/** A model may name a pose with any text, so only names an object cannot hold safely are refused. */
export function isDsl4LocalizedPoseName(value: string): boolean {
  return value.length > 0 && !reservedLineIds.has(value);
}

export function isDsl4LocalizedPoseGuideField(value: string): value is Dsl4LocalizedPoseGuideField {
  return (dsl4LocalizedPoseGuideFields as readonly string[]).includes(value);
}

export function isDsl4LocalizedLineId(value: string): boolean {
  return !reservedLineIds.has(value) && /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(value);
}

/** Copy the validated track data, excluding source-graph metadata, into the immutable document. */
export function normalizeDsl4LocalizedStory(value: Dsl4LocalizedStory): Dsl4LocalizedStory {
  const tracks = Object.fromEntries(
    Object.entries(value.tracks).map(([locale, track]) => [
      locale,
      Object.freeze({
        ...(track.labels === undefined
          ? {}
          : {
              labels: Object.freeze(
                Object.fromEntries(
                  Object.entries(track.labels).map(([sceneId, labels]) => [
                    sceneId,
                    Object.freeze({...labels}),
                  ]),
                ),
              ),
            }),
        ...(track.poseGuides === undefined
          ? {}
          : {
              poseGuides: Object.freeze(
                Object.fromEntries(
                  Object.entries(track.poseGuides).map(([pose, guide]) => [
                    pose,
                    Object.freeze({...guide}),
                  ]),
                ),
              ),
            }),
        lines: Object.freeze(
          Object.fromEntries(
            Object.entries(track.lines).map(([sceneId, lines]) => [
              sceneId,
              Object.freeze(
                Object.fromEntries(
                  Object.entries(lines).map(([lineId, {subtitle, voiceAsset}]) => [
                    lineId,
                    Object.freeze({subtitle, voiceAsset}),
                  ]),
                ),
              ),
            ]),
          ),
        ),
      }),
    ]),
  );
  return Object.freeze({default: value.default, tracks: Object.freeze(tracks)});
}
