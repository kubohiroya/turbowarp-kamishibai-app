import {zipSync} from 'fflate';

import {openSb3, projectEntry, stageOf, zipOptions} from './project.js';
import {
  estimateSize,
  placeSettingsHats,
  type EstimateSizeOptions,
  type PlaceSettingsHatsOptions,
} from './settings-hat-layout.js';

const returnEvent = 'kamishibaiReturnToTitle';
const broadcastId = `${returnEvent}Broadcast`;
const hatId = `${returnEvent}Hat`;
const showId = `${returnEvent}Show`;

/**
 * Show the title again when the story sends `kamishibaiReturnToTitle`, with the command the base SB3
 * of the App uses at launch. An SB3 that already does so is returned unchanged.
 */
export function installReturnToTitle(archive: Uint8Array): Uint8Array {
  const {files, project} = openSb3(archive);
  const stage = stageOf(project);
  const {blocks} = stage;
  const title = Object.values(blocks)
    .filter(({opcode}) => opcode === 'event_whenflagclicked')
    .map(({next}) => (next ? blocks[next] : undefined))
    .find((block) => block?.opcode?.endsWith('_showTitle'));
  if (!title) throw new Error('The base SB3 must show the title at launch.');
  const broadcasts = (stage.broadcasts ??= {}) as Record<string, unknown>;
  if (
    broadcasts[broadcastId] === returnEvent &&
    blocks[hatId]?.next === showId &&
    blocks[showId]?.opcode === title.opcode
  )
    return archive;
  if (broadcasts[broadcastId] || blocks[hatId] || blocks[showId])
    throw new Error('The SB3 holds another script for returning to the title.');
  broadcasts[broadcastId] = returnEvent;
  blocks[hatId] = {
    opcode: 'event_whenbroadcastreceived',
    next: showId,
    parent: null,
    inputs: {},
    fields: {BROADCAST_OPTION: [returnEvent, broadcastId]},
    shadow: false,
    topLevel: true,
    x: 0,
    y: 240,
  } as (typeof blocks)[string];
  blocks[showId] = {...title, next: null, parent: hatId};
  files['project.json'] = projectEntry(project);
  return zipSync(files, zipOptions);
}

/**
 * Put the script of each document beside its settings in an SB3 that a general clean-up arranged,
 * using estimated sizes. An SB3 without settings hats is returned unchanged.
 */
export function placeSettingsHatsInSb3(
  archive: Uint8Array,
  options: EstimateSizeOptions & PlaceSettingsHatsOptions = {},
): Buffer {
  const {files, project} = openSb3(archive);
  const stage = stageOf(project);
  const {blocks} = stage;
  const places = placeSettingsHats(
    blocks,
    (id) => estimateSize(blocks, id, options),
    (id) => ({x: Number(blocks[id]!.x), y: Number(blocks[id]!.y)}),
    options,
  );
  if (!places) return Buffer.from(archive);
  if (Object.keys(stage.comments ?? {}).length > 0)
    throw new Error('Stage comments cannot be moved with their scripts.');
  for (const [id, point] of Object.entries(places)) Object.assign(blocks[id]!, point);
  files['project.json'] = projectEntry(project, '\n');
  return Buffer.from(zipSync(files, zipOptions));
}
