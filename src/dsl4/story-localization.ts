import {isDsl4ActorCoreSourceAction} from './action-registry.js';

type SourcePath = (string | number)[];

export interface Dsl4LocalizedLine {
  readonly subtitle: string | null;
  readonly voiceAsset: string | null;
}

export interface Dsl4StoryLocalization {
  readonly default: string;
  readonly tracks: Readonly<
    Record<
      string,
      {readonly lines: Readonly<Record<string, Readonly<Record<string, Dsl4LocalizedLine>>>>}
    >
  >;
}

interface LocalizationIssue {
  code: string;
  message: string;
  path: SourcePath;
  relatedPath?: SourcePath;
}

interface LineReference {
  sceneId: string;
  lineId: string;
  path: SourcePath;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function lineKey(sceneId: string, lineId: string) {
  return JSON.stringify([sceneId, lineId]);
}

/** Index authored actions before narrative conditions or loops can duplicate a reference. */
export function indexDsl4LocalizedSay(story: unknown) {
  const references = new Map<string, LineReference>();
  const issues: LocalizationIssue[] = [];
  function walk(body: unknown, sceneId: string, path: SourcePath) {
    if (!Array.isArray(body)) return;
    for (const [index, action] of body.entries()) {
      if (!isRecord(action)) continue;
      for (const [command, args] of Object.entries(action)) {
        if (!isRecord(args)) continue;
        const actionPath = [...path, index, command];
        if (command.endsWith('.say') && isDsl4ActorCoreSourceAction('say', args)) {
          if (!Object.hasOwn(args, 'lineId')) continue;
          const linePath = [...actionPath, 'lineId'];
          if (typeof args.lineId !== 'string' || args.lineId.length === 0) {
            issues.push({
              code: 'K4-LOCALIZATION-LINE-001',
              message: 'lineId must be a non-empty literal ID',
              path: linePath,
            });
            continue;
          }
          const key = lineKey(sceneId, args.lineId);
          const previous = references.get(key);
          if (previous) {
            issues.push({
              code: 'K4-LOCALIZATION-SAY-DUPLICATE',
              message: `Line ${sceneId}/${args.lineId} is used by more than one say action`,
              path: linePath,
              relatedPath: previous.path,
            });
          } else {
            references.set(key, {sceneId, lineId: args.lineId, path: linePath});
          }
        }
        if (command === 'if' || command === 'invalidate')
          walk(args.then, sceneId, [...actionPath, 'then']);
        if (command === 'if') walk(args.else, sceneId, [...actionPath, 'else']);
        if (command === 'repeat' || command === 'forEach')
          walk(args.do, sceneId, [...actionPath, 'do']);
      }
    }
  }
  if (isRecord(story) && isRecord(story.scenes)) {
    for (const [sceneId, scene] of Object.entries(story.scenes)) {
      const path = ['scenes', sceneId];
      if (Array.isArray(scene)) walk(scene, sceneId, path);
      else if (isRecord(scene)) walk(scene.actions, sceneId, [...path, 'actions']);
    }
  }
  return {references, issues};
}

/** Verify that every track explicitly provides or omits both media for every authored line. */
export function validateDsl4StoryLocalization(
  story: Record<string, unknown>,
  references: ReadonlyMap<string, LineReference>,
): LocalizationIssue[] {
  if (story.localization === undefined)
    return [...references.values()].map(({sceneId, lineId, path}) => ({
      code: 'K4-LOCALIZATION-REQUIRED',
      message: `Line ${sceneId}/${lineId} requires localization tracks`,
      path,
    }));

  const localization = story.localization as Dsl4StoryLocalization;
  const issues: LocalizationIssue[] = [];
  const languages = new Set<string>();
  if (!Object.hasOwn(localization.tracks, localization.default)) {
    issues.push({
      code: 'K4-LOCALIZATION-DEFAULT-001',
      message: `Default language ${localization.default} has no track`,
      path: ['localization', 'default'],
    });
  }
  for (const [language, track] of Object.entries(localization.tracks)) {
    const trackPath = ['localization', 'tracks', language];
    try {
      const [canonical] = Intl.getCanonicalLocales(language);
      if (languages.has(canonical!)) {
        issues.push({
          code: 'K4-LOCALIZATION-LANGUAGE-DUPLICATE',
          message: `Language ${language} is already provided by another track`,
          path: trackPath,
        });
      }
      languages.add(canonical!);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      issues.push({
        code: 'K4-LOCALIZATION-LANGUAGE-001',
        message: `Invalid language tag ${language}`,
        path: trackPath,
      });
    }
    if (typeof track === 'string') {
      issues.push({
        code: 'K4-LOCALIZATION-TRACK-INCLUDE',
        message: `Language ${language} requires the source graph to load ${track}`,
        path: trackPath,
      });
      continue;
    }
    const provided = new Set<string>();
    for (const [sceneId, lines] of Object.entries(track.lines)) {
      for (const [lineId, line] of Object.entries(lines)) {
        const key = lineKey(sceneId, lineId);
        const linePath = [...trackPath, 'lines', sceneId, lineId];
        const description = `Language ${language}, line ${sceneId}/${lineId}`;
        provided.add(key);
        if (!references.has(key)) {
          issues.push({
            code: 'K4-LOCALIZATION-LINE-UNKNOWN',
            message: `${description} has no matching say action`,
            path: linePath,
          });
        }
        if (line.voiceAsset === null) continue;
        const assets = isRecord(story.assets) ? story.assets : {};
        const asset = Object.hasOwn(assets, line.voiceAsset) ? assets[line.voiceAsset] : undefined;
        const kind =
          typeof asset === 'string'
            ? asset.split(':', 1)[0]
            : isRecord(asset)
              ? asset.kind
              : undefined;
        if (kind !== 'sound') {
          issues.push({
            code:
              asset === undefined ? 'K4-LOCALIZATION-VOICE-UNKNOWN' : 'K4-LOCALIZATION-VOICE-KIND',
            message:
              asset === undefined
                ? `${description} references unknown voice asset ${line.voiceAsset}`
                : `${description} requires a sound asset for ${line.voiceAsset}`,
            path: [...linePath, 'voiceAsset'],
          });
        }
      }
    }
    for (const [key, {sceneId, lineId, path}] of references) {
      if (!provided.has(key)) {
        issues.push({
          code: 'K4-LOCALIZATION-LINE-MISSING',
          message: `Language ${language} is missing line ${sceneId}/${lineId}`,
          path,
          relatedPath: trackPath,
        });
      }
    }
  }
  return issues;
}
