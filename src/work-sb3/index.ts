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
export {
  assertEmbeddedDocuments,
  assertStoryBlocks,
  attachDocumentSettings,
  embedBlockDocuments,
} from './embedded-documents.js';
export type {StoryBlocksOptions} from './embedded-documents.js';
export type {WorkProject, WorkTarget} from './project.js';
export {simplifyBlocks} from './simplify-blocks.js';
export type {SimplifiedBlocks, SimplifyBlocksOptions} from './simplify-blocks.js';
export {installReturnToTitle, placeSettingsHatsInSb3} from './stage.js';
export {installStoryAssets} from './story-assets.js';
export {composeStorySource, describeStory, readExportedStory} from './story-source.js';
export type {StoryDocuments} from './story-source.js';
