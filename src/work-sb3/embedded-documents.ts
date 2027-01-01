import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

import {zipSync} from 'fflate';

import {dsl4CliDefaultLimits} from '../builder/dsl4-cli-default-limits.js';
import {migrateDsl4EmbeddedYamlFile} from '../builder/dsl4-embedded-yaml-migrate.js';
import schema from '../../schema/dsl-4.schema.json' with {type: 'json'};
import {canonicalDsl4AuthoringOpcode, dsl4AuthoringBlockName} from '../dsl4/block-source-shared.js';
import {
  dsl4BundledEmbeddedYamlConfigHatOpcode as settingsHatOpcode,
  dsl4BundledEmbeddedYamlHatOpcode as storyHatOpcode,
  dsl4BundledEmbeddedYamlRootOpcode as rootOpcode,
} from '../dsl4/embedded-yaml-identity.js';
import {mergeKamishibaiConfigurationDeclarations} from '../dsl4/embedded-yaml-include-views.js';
import {extractEmbeddedYamlDocumentSources} from '../dsl4/embedded-yaml-migration.js';
import {createDsl4ProductionSourceFrontend} from '../dsl4/production-source-frontend.js';
import {
  dsl4ConfigDefinitionKeys,
  dsl4DefinitionKey,
} from '../dsl4/structured-block-source-codec.js';
import {
  documentField,
  openSb3,
  projectEntry,
  runtimeOpcodePrefix,
  stageOf,
  zipOptions,
  type WorkProject,
} from './project.js';
import type {LayoutBlock} from './settings-hat-layout.js';
import {composeStorySource, describeStory} from './story-source.js';

type Blocks = Readonly<Record<string, LayoutBlock>>;

/** The text an input holds, when no block is plugged into it. */
function inputText(block: LayoutBlock, name: string): string {
  const input = block.inputs?.[name];
  const literal = Array.isArray(input) ? (input[1] as unknown) : undefined;
  return Array.isArray(literal) ? String(literal[1]) : '';
}

/** How many definitions of a script are settings, including those inside "use this part". */
function countDefinitions(blocks: Blocks, start: unknown): {settings: number; other: number} {
  const count = {settings: 0, other: 0};
  for (let id = start; typeof id === 'string'; id = blocks[id]?.next) {
    const block = blocks[id];
    if (!block) throw new Error(`The script lacks its block ${id}.`);
    const opcode = String(block.opcode);
    if (opcode === `${runtimeOpcodePrefix}yamlLineComment`) continue;
    if (dsl4AuthoringBlockName(opcode) === 'useSection') {
      const arm = block.inputs?.SUBSTACK;
      const inner = countDefinitions(blocks, Array.isArray(arm) ? arm[1] : undefined);
      if (inner.settings > 0 && inner.other === 0) count.settings += inner.settings;
      else count.other++;
      continue;
    }
    const key = dsl4DefinitionKey(String(canonicalDsl4AuthoringOpcode(opcode)), () =>
      inputText(block, 'PATH'),
    );
    if (key !== undefined && dsl4ConfigDefinitionKeys.has(key)) count.settings++;
    else count.other++;
  }
  return count;
}

/**
 * Reject an editable story whose documents are not laid out as the App lays them out: one root on
 * the Stage that names one script, and the settings and actors of each document under a settings
 * hat of their own. Hats of the retired block scripts are refused too.
 */
export function assertEmbeddedDocuments(project: WorkProject): void {
  const check = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };
  const stage = stageOf(project);
  const all = project.targets.flatMap(({blocks}) =>
    Object.values(blocks).map((block) => ({blocks, block})),
  );
  const withOpcode = (opcode: string) => all.filter(({block}) => block.opcode === opcode);
  const [root, ...otherRoots] = withOpcode(rootOpcode);
  if (!root || otherRoots.length > 0) throw new Error('The story must have one root.');
  check(root.blocks === stage.blocks, 'The root of the story must be on the Stage.');
  check(
    root.block.topLevel === true && !root.block.parent && !root.block.next,
    'The root of the story must stand alone.',
  );
  const entries = Object.values(stage.blocks).filter(
    (block) =>
      block.opcode === storyHatOpcode && documentField(block) === documentField(root.block),
  );
  check(
    documentField(root.block) && entries.length === 1,
    'The root must name one document on the Stage.',
  );
  check(
    entries[0]?.topLevel === true && typeof entries[0].next === 'string',
    'The document of the root must hold its script as blocks.',
  );

  const hats = withOpcode(settingsHatOpcode);
  const owners = new Set<unknown>();
  for (const {blocks, block} of hats) {
    const owner = documentField(block);
    check(block.topLevel === true && !block.parent, 'A settings hat must start its own script.');
    check(!owners.has(owner), 'A document must have only one settings hat.');
    owners.add(owner);
    check(
      Object.values(blocks).filter(
        (candidate) => candidate.opcode === storyHatOpcode && documentField(candidate) === owner,
      ).length === 1,
      'A settings hat must be beside the script of its document.',
    );
    const {settings, other} = countDefinitions(blocks, block.next);
    check(settings > 0, 'A settings hat must hold settings.');
    check(other === 0, 'A settings hat must hold only settings and actors.');
  }
  for (const {blocks, block} of withOpcode(storyHatOpcode))
    check(
      countDefinitions(blocks, block.next).settings === 0,
      'Settings and actors must be under the settings hat, not in the script.',
    );
  for (const {block} of all)
    check(
      !/_(?:kamishibai|kamishibaiConfig|includeBlocks|whenDsl4Source|dsl4SourceFromYamlJson)$/u.test(
        String(block.opcode),
      ),
      `The story must not hold the retired block ${String(block.opcode)}.`,
    );
}

/** Turn block scripts into the editable form an author opens: named documents shown as blocks. */
export async function embedBlockDocuments(
  archive: Uint8Array,
  {entryFile}: {entryFile: string},
): Promise<Buffer> {
  const directory = await mkdtemp(path.join(tmpdir(), 'kamishibai-work-sb3-'));
  try {
    const input = path.join(directory, 'blocks.sb3');
    const output = path.join(directory, 'documents.sb3');
    await writeFile(input, archive);
    // The migration itself checks that no asset and no other part of a target changes.
    await migrateDsl4EmbeddedYamlFile({
      input,
      output,
      entryFile,
      narrativeControlEnabled: true,
      sourceFrontend: createDsl4ProductionSourceFrontend(schema, {
        narrativeControlEnabled: true,
        limits: {maxCanonicalSourceBytes: dsl4CliDefaultLimits.maxSourceBytes},
      }),
    });
    const bytes = await readFile(output);
    assertEmbeddedDocuments(openSb3(bytes).project);
    return bytes;
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
}

/**
 * Keep the settings of each document in the script of that document. `author-block-dsl` writes them
 * under separate hats, which the reader of block scripts would collect into the entry document.
 */
export function attachDocumentSettings(archive: Uint8Array): Buffer {
  const {files, project} = openSb3(archive);
  files['project.json'] = projectEntry(mergeKamishibaiConfigurationDeclarations(project));
  return Buffer.from(zipSync(files, zipOptions));
}

export interface StoryBlocksOptions {
  /** The directory of the story: the documents it includes and the asset files it names. */
  storyDirectory: string;
}

/**
 * Prove that an editable SB3 holds the story of `sourceText` as blocks. The App reads the blocks of
 * every document back, and the result must do the same as the source, with the same asset files.
 * Blocks left outside the scripts are refused, because reading back does not see them.
 */
export async function assertStoryBlocks(
  archive: Uint8Array,
  sourceText: string,
  {storyDirectory}: StoryBlocksOptions,
): Promise<void> {
  const {project} = openSb3(archive);
  assertEmbeddedDocuments(project);
  const hats = new Set([rootOpcode, storyHatOpcode, settingsHatOpcode]);
  for (const {name, blocks} of project.targets)
    for (const [id, block] of Object.entries(blocks))
      if (
        block.topLevel === true &&
        !hats.has(String(block.opcode)) &&
        dsl4DefinitionKey(String(canonicalDsl4AuthoringOpcode(String(block.opcode))), () =>
          inputText(block, 'PATH'),
        ) !== undefined
      )
        throw new Error(`The definition ${id} on ${name} is not connected to a script.`);
  const {entryPath, sources} = await extractEmbeddedYamlDocumentSources(
    project,
    createDsl4ProductionSourceFrontend(schema, {narrativeControlEnabled: true}),
  );
  const composed = await composeStorySource(
    sources[entryPath]!,
    {entryPath, files: sources},
    project,
  );
  const [shown, written] = await Promise.all([
    describeStory(composed, archive, storyDirectory),
    describeStory(sourceText, archive, storyDirectory),
  ]);
  if (shown !== written) throw new Error('The blocks do not hold the same story as the source.');
}
