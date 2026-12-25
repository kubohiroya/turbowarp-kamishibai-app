// Keep the numeric limit JSON-safe for CLI fingerprints and browser preview settings.
// No supported asset collection can reach this value.
export const dsl4UnlimitedAssetCount = Number.MAX_SAFE_INTEGER;

// A ZIP stores its entry count in 16 bits, and 0xffff there means "look for a ZIP64 record", which
// an SB3 does not have. This is the most files, project.json included, that every reader can open.
export const dsl4MaxZipEntries = 0xfffe;
