/**
 * The public `./work-sb3` entry: the steps a work's own repository runs on its SB3 that depend on
 * how the App draws and stores a story. Publishing a finished SB3 is not part of it.
 */
export {estimateSize, placeSettingsHats} from './settings-hat-layout.js';
export type {
  EstimateSizeOptions,
  LayoutBlock,
  PlaceSettingsHatsOptions,
  Point,
  Size,
} from './settings-hat-layout.js';
export {assertShownAsBlocks, showScriptAsBlocks} from './show-script-as-blocks.js';
export type {EmbeddedStoryProject, ShowScriptAsBlocksOptions} from './show-script-as-blocks.js';
