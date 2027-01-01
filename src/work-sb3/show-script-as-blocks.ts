import {isDeepStrictEqual} from 'node:util';

import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';

import schema from '../../schema/dsl-4.schema.json' with {type: 'json'};
import {fixedZipTimestamp} from '../builder/constants.js';
import {replaceGraphDocumentSource} from '../dsl4/embedded-yaml-graph-provider.js';
import {
  buildKamishibaiGraphDocumentViewCandidate,
  buildKamishibaiGraphProjectViewCandidate,
} from '../dsl4/embedded-yaml-graph-views.js';
import {
  dsl4BundledEmbeddedYamlHatOpcode,
  dsl4EmbeddedYamlHatOpcode,
  kamishibaiEmbeddedYamlProviderId,
  kamishibaiProjectSchemaRepresentation,
} from '../dsl4/embedded-yaml-identity.js';
import {
  readEmbeddedYamlSourceGraphRecord,
  sourceGraphDocumentId,
} from '../dsl4/embedded-yaml-source-graph.js';
import {assertKamishibaiDocumentSourceReady} from '../dsl4/embedded-yaml-view-state.js';
import {createDsl4ProductionSourceFrontend} from '../dsl4/production-source-frontend.js';
import {isKamishibaiDocumentSettingsHat} from '../dsl4/settings-hats.js';
import type {LayoutBlock} from './settings-hat-layout.js';

/** The parts of project.json this step reads. */
export interface EmbeddedStoryProject {
  targets: {isStage: boolean; blocks: Record<string, LayoutBlock>}[];
  extensionStorage?: Record<string, {components?: Record<string, unknown>}>;
}

interface StoryComponent {
  sourceDocuments: {files: Record<string, unknown>};
  editorViews?: {views?: Record<string, {activeKind?: string}>};
}

export interface ShowScriptAsBlocksOptions {
  /** A work's own check of the converted project. Throw to reject it; changes to it are ignored. */
  verify?: (project: EmbeddedStoryProject) => void;
}

/** The runtime component that carries the embedded story. */
function storyComponent(project: EmbeddedStoryProject): StoryComponent {
  const component = project.extensionStorage?.kubohiroyakamishibai4?.components
    ?.kubohiroyakamishibairuntime4 as Partial<StoryComponent> | undefined;
  if (!component?.sourceDocuments) throw new Error('The SB3 must embed its source documents.');
  return component as StoryComponent;
}

/**
 * Reject a project in which a document does not open as script blocks: one left as YAML would look
 * like a missing script.
 */
export function assertShownAsBlocks(project: EmbeddedStoryProject): void {
  const {sourceDocuments, editorViews} = storyComponent(project);
  const documents = Object.keys(sourceDocuments.files);
  const views = Object.values(editorViews?.views ?? {});
  if (
    views.length !== documents.length ||
    views.some(({activeKind}) => activeKind !== 'schema-blocks')
  )
    throw new Error('Every document of the story must open as blocks.');
  // A document shows its body under its script hat, its settings hat, or both.
  const shown = new Set(
    project.targets
      .flatMap(({blocks}) => Object.values(blocks))
      .filter(
        ({opcode, next}) =>
          next &&
          (opcode === dsl4BundledEmbeddedYamlHatOpcode ||
            opcode === dsl4EmbeddedYamlHatOpcode ||
            isKamishibaiDocumentSettingsHat(opcode)),
      )
      .map(({fields}) =>
        Array.isArray(fields?.DOCUMENT) ? (fields.DOCUMENT[0] as unknown) : null,
      ),
  );
  if (shown.size !== documents.length)
    throw new Error('Every document of the story must have blocks on the Stage.');
}

/**
 * Make an SB3 open with its story as blocks: do for every embedded document what "Block view" of
 * the editor does. The embedded YAML stays the source of playback and is not changed; the step
 * fails unless the App reads the same text back from the blocks.
 */
export async function showScriptAsBlocks(
  archive: Uint8Array,
  {verify}: ShowScriptAsBlocksOptions = {},
): Promise<Buffer> {
  const files = unzipSync(archive);
  if (!files['project.json']) throw new Error('The SB3 must contain project.json.');
  const project = JSON.parse(strFromU8(files['project.json'])) as EmbeddedStoryProject;
  const before = structuredClone(storyComponent(project));
  const graph = readEmbeddedYamlSourceGraphRecord(before.sourceDocuments);
  const frontend = createDsl4ProductionSourceFrontend(schema, {localizedStoryEnabled: true});
  // The editor converts a whole project at once; a story of one document has its own conversion.
  const [convert, kind] =
    Object.keys(graph.files).length > 1
      ? ([buildKamishibaiGraphProjectViewCandidate, kamishibaiProjectSchemaRepresentation] as const)
      : ([buildKamishibaiGraphDocumentViewCandidate, 'schema-blocks'] as const);
  const result = await convert(
    {
      project: project as unknown as Record<string, unknown>,
      source: graph.files[graph.entryPath]!.source,
      reference: {
        providerId: kamishibaiEmbeddedYamlProviderId,
        documentId: sourceGraphDocumentId(graph, graph.entryPath),
      },
      request: {kind, direction: 'from-source'},
    },
    {
      frontend,
      replaceSource: (candidate, id, source, related) =>
        replaceGraphDocumentSource(candidate, id, source, frontend, true, related),
    },
  );
  // The App's own start check: it reads every block view back and compares it with the YAML.
  assertKamishibaiDocumentSourceReady(result.project);
  const converted = result.project as unknown as EmbeddedStoryProject;
  assertShownAsBlocks(converted);
  const story = (component: StoryComponent) => ({...component, editorViews: undefined});
  if (!isDeepStrictEqual(story(storyComponent(converted)), story(before)))
    throw new Error('Showing the script as blocks must not change the story.');
  files['project.json'] = strToU8(JSON.stringify(converted));
  verify?.(converted);
  return Buffer.from(zipSync(files, {level: 6, mtime: fixedZipTimestamp}));
}
