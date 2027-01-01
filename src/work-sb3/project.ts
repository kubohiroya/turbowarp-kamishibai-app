import {strFromU8, strToU8, unzipSync} from 'fflate';

import {fixedZipTimestamp} from '../builder/constants.js';
import {definitionRecord as record} from '../dsl4/definition-references.js';
import type {LayoutBlock} from './settings-hat-layout.js';

/** The ID of the bundled runtime, and of its component in the project's extension storage. */
export const runtimeExtensionId = 'kubohiroyakamishibai4';
const runtimeComponentId = 'kubohiroyakamishibairuntime4';
/** What every opcode of the bundled runtime starts with. */
export const runtimeOpcodePrefix = `${runtimeExtensionId}_${runtimeComponentId}__`;

export interface WorkTarget extends Record<string, unknown> {
  isStage: boolean;
  name: string;
  blocks: Record<string, LayoutBlock>;
  comments?: Record<string, unknown>;
}

/** The parts of project.json these steps read. */
export interface WorkProject extends Record<string, unknown> {
  targets: WorkTarget[];
  extensionURLs?: Record<string, string>;
}

export const zipOptions = {level: 6, mtime: fixedZipTimestamp} as const;

export function openSb3(bytes: Uint8Array): {
  files: Record<string, Uint8Array>;
  project: WorkProject;
} {
  const files = unzipSync(bytes);
  if (!files['project.json']) throw new Error('The SB3 must contain project.json.');
  return {files, project: JSON.parse(strFromU8(files['project.json'])) as WorkProject};
}

export const projectEntry = (project: WorkProject, ending = '') =>
  strToU8(`${JSON.stringify(project)}${ending}`);

export function stageOf(project: WorkProject): WorkTarget {
  const stage = project.targets.find(({isStage}) => isStage);
  if (!stage) throw new Error('The SB3 must have a Stage.');
  return stage;
}

/** The component that carries the story, its assets and its documents. */
export function runtimeComponent(project: WorkProject): Record<string, unknown> | undefined {
  const storage = record(record(project.extensionStorage)[runtimeExtensionId]);
  const component = record(storage.components)[runtimeComponentId];
  return component === undefined ? undefined : (component as Record<string, unknown>);
}

/** The document a hat names. */
export function documentField({fields}: LayoutBlock): unknown {
  return Array.isArray(fields?.DOCUMENT) ? (fields.DOCUMENT[0] as unknown) : undefined;
}
