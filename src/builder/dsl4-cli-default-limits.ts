import {dsl4UnlimitedAssetCount} from '../dsl4/asset-count-limit.js';

export const dsl4CliDefaultLimits = Object.freeze({
  maxSourceBytes: 1024 * 1024,
  maxAssetFileBytes: 16 * 1024 * 1024,
  maxAssetFiles: dsl4UnlimitedAssetCount,
  maxTotalAssetBytes: 128 * 1024 * 1024,
});
