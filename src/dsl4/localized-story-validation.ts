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
export function collectDsl4LocalizedSayLines(
  story: unknown,
  expanded?: Readonly<
    Record<
      string,
      readonly {
        action: unknown;
        origin: {path: SourcePath; callPath?: SourcePath};
      }[]
    >
  >,
) {
  const lines: Dsl4LocalizedSayLine[] = [];
  const labels: {sceneId: string; labelId: string; path: SourcePath}[] = [];
  const issues: Dsl4LocalizedSayIssue[] = [];
  if (!isRecord(story) || !isRecord(story.scenes)) return {lines, labels, issues};

  for (const [sceneId, scene] of Object.entries(story.scenes)) {
    const byId = new Map<string, {path: SourcePath; occurrence?: string}>();
    function collectLabel(args: Record<string, unknown>, path: SourcePath) {
      const {labelId} = args;
      const labelPath = [...path, 'labelId'];
      if (typeof labelId !== 'string' || !isDsl4LocalizedLineId(labelId)) {
        issues.push({
          code: 'K4-LOCALIZATION-LABEL-ID',
          message: 'setText.labelId must be a literal DSL identifier',
          path: labelPath,
        });
        return;
      }
      if (Object.hasOwn(args, 'text')) {
        issues.push({
          code: 'K4-LOCALIZATION-LABEL-TEXT',
          message: `Localized label ${lineLabel(sceneId, labelId)} cannot also declare setText.text`,
          path: labelPath,
        });
      }
      labels.push({sceneId, labelId, path: labelPath});
    }
    function walk(actions: unknown, at: SourcePath) {
      if (!Array.isArray(actions)) return;
      for (const [index, action] of actions.entries()) visit(action, [...at, index]);
    }
    function visit(action: unknown, at: SourcePath, occurrence?: string) {
      if (!isRecord(action)) return;
      const commands = Object.keys(action);
      if (commands.length !== 1) return;
      const command = commands[0]!;
      const args = action[command];
      if (!isRecord(args)) return;
      const path = [...at, command];
      if (command === 'if' || command === 'invalidate') {
        walk(args.then, [...path, 'then']);
        if (command === 'if') walk(args.else, [...path, 'else']);
      } else if (command === 'repeat' || command === 'forEach') {
        walk(args.do, [...path, 'do']);
      } else if (command.endsWith('.setText') && Object.hasOwn(args, 'labelId')) {
        collectLabel(args, path);
      } else if (command === 'choice' && isRecord(args.options)) {
        // Both actor labels and stage buttons may resolve a scene-local translation.
        for (const [optionId, option] of Object.entries(args.options)) {
          if (!isRecord(option)) continue;
          for (const field of ['label', 'button'] as const) {
            const label = option[field];
            if (isRecord(label) && Object.hasOwn(label, 'labelId'))
              collectLabel(label, [...path, 'options', optionId, field]);
          }
        }
      } else if (command.endsWith('.say') && Object.hasOwn(args, 'lineId')) {
        const {lineId} = args;
        const linePath = [...path, 'lineId'];
        if (typeof lineId !== 'string' || !isDsl4LocalizedLineId(lineId)) {
          issues.push({
            code: 'K4-LOCALIZATION-LINE-ID',
            message: 'say.lineId must be a literal DSL identifier',
            path: linePath,
          });
          return;
        }
        const label = lineLabel(sceneId, lineId);
        if (Object.hasOwn(args, 'text')) {
          issues.push({
            code: 'K4-LOCALIZATION-LINE-TEXT',
            message: `Localized line ${label} cannot also declare say.text`,
            path: linePath,
          });
        }
        const previous = byId.get(lineId);
        if (previous) {
          if (occurrence !== undefined && previous.occurrence === occurrence) return;
          issues.push({
            code: 'K4-LOCALIZATION-LINE-DUPLICATE',
            message: `Localized line ${label} is used by more than one say action`,
            path: linePath,
            previousPath: previous.path,
          });
        } else {
          byId.set(lineId, {path: linePath, ...(occurrence === undefined ? {} : {occurrence})});
          lines.push({sceneId, lineId, path: linePath});
        }
      }
    }

    const path = ['scenes', sceneId];
    if (Array.isArray(scene)) walk(scene, path);
    else if (isRecord(scene)) walk(scene.actions, [...path, 'actions']);
    for (const {action, origin} of expanded?.[sceneId] ?? []) {
      if (origin.callPath)
        visit(action, origin.path, JSON.stringify([origin.callPath, origin.path]));
    }
  }

  const firstLine = lines[0];
  if (firstLine && !Object.hasOwn(story, 'localization')) {
    issues.push({
      code: 'K4-LOCALIZATION-MISSING',
      message: `Localized line ${lineLabel(firstLine.sceneId, firstLine.lineId)} requires story.localization`,
      path: firstLine.path,
    });
  }
  const firstLabel = labels[0];
  if (firstLabel && !Object.hasOwn(story, 'localization')) {
    issues.push({
      code: 'K4-LOCALIZATION-MISSING',
      message: `Localized label ${lineLabel(firstLabel.sceneId, firstLabel.labelId)} requires story.localization`,
      path: firstLabel.path,
    });
  }
  return {lines, labels, issues};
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

export function validateDsl4LocalizedLabels(
  localization: Dsl4LocalizedStory,
  labels: ReturnType<typeof collectDsl4LocalizedSayLines>['labels'],
  maxIssues: number,
): Dsl4LocalizedTrackIssue[] {
  const issues: Dsl4LocalizedTrackIssue[] = [];
  const known = new Map<string, Map<string, SourcePath>>();
  for (const {sceneId, labelId, path} of labels) {
    let scene = known.get(sceneId);
    if (!scene) {
      scene = new Map();
      known.set(sceneId, scene);
    }
    if (!scene.has(labelId)) scene.set(labelId, path);
  }
  for (const [locale, track] of Object.entries(localization.tracks)) {
    if (locale === localization.default) {
      for (const [sceneId, scene] of known) {
        for (const [labelId, authoredPath] of scene) {
          if (issues.length >= maxIssues) return issues;
          const label = track.labels?.[sceneId];
          if (label && Object.hasOwn(label, labelId)) continue;
          issues.push({
            code: 'K4-LOCALIZATION-LABEL-MISSING',
            message: `Default language ${locale} is missing localized label ${lineLabel(sceneId, labelId)}`,
            locale,
            path: ['labels', sceneId, labelId],
            authoredPath,
          });
        }
      }
    }
    for (const [sceneId, scene] of Object.entries(track.labels ?? {})) {
      for (const labelId of Object.keys(scene)) {
        if (issues.length >= maxIssues) return issues;
        if (known.get(sceneId)?.has(labelId)) continue;
        issues.push({
          code: 'K4-LOCALIZATION-LABEL-UNKNOWN',
          message: `Track ${locale} declares localized label ${lineLabel(sceneId, labelId)} with no matching setText action`,
          locale,
          path: ['labels', sceneId, labelId],
        });
      }
    }
  }
  return issues;
}

/** Every pose the common script names: in its guide, its class list, or an action that waits. */
export function collectDsl4PoseNames(story: unknown): ReadonlySet<string> {
  const names = new Set<string>();
  if (!isRecord(story)) return names;
  const feedback = isRecord(story.recognition) ? story.recognition.feedback : undefined;
  if (isRecord(feedback) && isRecord(feedback.guides))
    for (const pose of Object.keys(feedback.guides)) names.add(pose);
  function visit(value: unknown) {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isRecord(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'pose' && typeof child === 'string') names.add(child);
      // A cycle lists the poses it repeats.
      if (key === 'poses' && Array.isArray(child))
        for (const pose of child) if (typeof pose === 'string') names.add(pose);
      if (key === 'poseInputToChangeScene' && isRecord(child))
        for (const pose of Object.keys(isRecord(child.routes) ? child.routes : child))
          names.add(pose);
      visit(child);
    }
  }
  if (isRecord(feedback)) visit(feedback.classes);
  visit(story.scenes);
  return names;
}

/** A translated pose must be one the common script names; a missing translation is allowed. */
export function validateDsl4LocalizedPoseGuides(
  localization: Dsl4LocalizedStory,
  poses: ReadonlySet<string>,
  maxIssues: number,
): Dsl4LocalizedTrackIssue[] {
  const issues: Dsl4LocalizedTrackIssue[] = [];
  for (const [locale, track] of Object.entries(localization.tracks)) {
    for (const pose of Object.keys(track.poseGuides ?? {})) {
      if (poses.has(pose)) continue;
      if (issues.length >= maxIssues) return issues;
      issues.push({
        code: 'K4-LOCALIZATION-POSE-GUIDE-UNKNOWN',
        message: `Track ${locale} translates the guide of pose ${JSON.stringify(pose)}, which the common script never names`,
        locale,
        path: ['poseGuides', pose],
      });
    }
  }
  return issues;
}
