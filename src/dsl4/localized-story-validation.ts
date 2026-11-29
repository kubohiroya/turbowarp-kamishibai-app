import {isDsl4LocalizedLineId, type Dsl4LocalizedStory} from './localized-story.js';
import {encodeDsl4StoryPathSegment} from './story-path.js';

type SourcePath = readonly (string | number)[];

export interface Dsl4LocalizedSayLine {
  sceneId: string;
  lineId: string;
  path: SourcePath;
}

export interface Dsl4LocalizedSayIssue {
  code: string;
  message: string;
  path: SourcePath;
  previousPath?: SourcePath;
}

export interface Dsl4LocalizedTrackIssue {
  code: string;
  message: string;
  locale: string;
  path: readonly string[];
  authoredPath?: SourcePath;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function lineLabel(sceneId: string, lineId: string) {
  const scene = sceneId ? encodeDsl4StoryPathSegment(sceneId) : '';
  return JSON.stringify(`${scene}/${lineId}`);
}

/** Read authored scene actions once, before conditions and loops are expanded. */
export function collectDsl4LocalizedSayLines(story: unknown) {
  const lines: Dsl4LocalizedSayLine[] = [];
  const issues: Dsl4LocalizedSayIssue[] = [];
  if (!isRecord(story) || !isRecord(story.scenes)) return {lines, issues};

  for (const [sceneId, scene] of Object.entries(story.scenes)) {
    const byId = new Map<string, SourcePath>();
    function walk(actions: unknown, at: SourcePath) {
      if (!Array.isArray(actions)) return;
      for (const [index, action] of actions.entries()) {
        if (!isRecord(action)) continue;
        const commands = Object.keys(action);
        if (commands.length !== 1) continue;
        const command = commands[0]!;
        const args = action[command];
        if (!isRecord(args)) continue;
        const path = [...at, index, command];
        if (command === 'if' || command === 'invalidate') {
          walk(args.then, [...path, 'then']);
          if (command === 'if') walk(args.else, [...path, 'else']);
        } else if (command === 'repeat' || command === 'forEach') {
          walk(args.do, [...path, 'do']);
        } else if (command.endsWith('.say') && Object.hasOwn(args, 'lineId')) {
          const {lineId} = args;
          const linePath = [...path, 'lineId'];
          if (typeof lineId !== 'string' || !isDsl4LocalizedLineId(lineId)) {
            issues.push({
              code: 'K4-LOCALIZATION-LINE-ID',
              message: 'say.lineId must be a literal DSL identifier',
              path: linePath,
            });
            continue;
          }
          const label = lineLabel(sceneId, lineId);
          if (Object.hasOwn(args, 'text')) {
            issues.push({
              code: 'K4-LOCALIZATION-LINE-TEXT',
              message: `Localized line ${label} cannot also declare say.text`,
              path: linePath,
            });
          }
          const previousPath = byId.get(lineId);
          if (previousPath) {
            issues.push({
              code: 'K4-LOCALIZATION-LINE-DUPLICATE',
              message: `Localized line ${label} is used by more than one say action`,
              path: linePath,
              previousPath,
            });
          } else {
            byId.set(lineId, linePath);
            lines.push({sceneId, lineId, path: linePath});
          }
        }
      }
    }

    const path = ['scenes', sceneId];
    if (Array.isArray(scene)) walk(scene, path);
    else if (isRecord(scene)) walk(scene.actions, [...path, 'actions']);
  }

  const firstLine = lines[0];
  if (firstLine && !Object.hasOwn(story, 'localization')) {
    issues.push({
      code: 'K4-LOCALIZATION-MISSING',
      message: `Localized line ${lineLabel(firstLine.sceneId, firstLine.lineId)} requires story.localization`,
      path: firstLine.path,
    });
  }
  return {lines, issues};
}

/** Validate merged, schema-checked tracks against the common authored lines and asset table. */
export function validateDsl4LocalizedTracks(
  localization: Dsl4LocalizedStory,
  lines: readonly Dsl4LocalizedSayLine[],
  assets: unknown,
  maxIssues = Number.POSITIVE_INFINITY,
): Dsl4LocalizedTrackIssue[] {
  const issues: Dsl4LocalizedTrackIssue[] = [];
  const assetDefinitions = isRecord(assets) ? assets : {};
  const knownLines = new Map<string, Set<string>>();
  for (const {sceneId, lineId} of lines) {
    let ids = knownLines.get(sceneId);
    if (!ids) {
      ids = new Set();
      knownLines.set(sceneId, ids);
    }
    ids.add(lineId);
  }

  for (const [locale, track] of Object.entries(localization.tracks)) {
    for (const line of lines) {
      if (issues.length >= maxIssues) return issues;
      if (
        Object.hasOwn(track.lines, line.sceneId) &&
        Object.hasOwn(track.lines[line.sceneId]!, line.lineId)
      )
        continue;
      issues.push({
        code: 'K4-LOCALIZATION-LINE-MISSING',
        message: `Track ${locale} is missing localized line ${lineLabel(line.sceneId, line.lineId)}`,
        locale,
        path: ['lines', line.sceneId, line.lineId],
        authoredPath: line.path,
      });
    }
    for (const [sceneId, scene] of Object.entries(track.lines)) {
      for (const [lineId, line] of Object.entries(scene)) {
        if (issues.length >= maxIssues) return issues;
        const path = ['lines', sceneId, lineId];
        const label = lineLabel(sceneId, lineId);
        if (!knownLines.get(sceneId)?.has(lineId)) {
          issues.push({
            code: 'K4-LOCALIZATION-LINE-UNKNOWN',
            message: `Track ${locale} declares localized line ${label} with no matching say action`,
            locale,
            path,
          });
          if (issues.length >= maxIssues) return issues;
        }
        const {voiceAsset} = line;
        if (voiceAsset === null) continue;
        const asset = Object.hasOwn(assetDefinitions, voiceAsset)
          ? assetDefinitions[voiceAsset]
          : undefined;
        const kind =
          typeof asset === 'string'
            ? asset.split(':', 1)[0]
            : isRecord(asset)
              ? asset.kind
              : undefined;
        if (kind === 'sound') continue;
        if (asset === undefined) {
          issues.push({
            code: 'K4-LOCALIZATION-VOICE-UNKNOWN',
            message: `Track ${locale}, localized line ${label} references unknown voice asset ${JSON.stringify(voiceAsset)}`,
            locale,
            path: [...path, 'voiceAsset'],
          });
        } else {
          issues.push({
            code: 'K4-LOCALIZATION-VOICE-KIND',
            message: `Track ${locale}, localized line ${label} requires voice asset ${JSON.stringify(voiceAsset)} to have kind sound`,
            locale,
            path: [...path, 'voiceAsset'],
          });
        }
      }
    }
  }
  return issues;
}
