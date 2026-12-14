import {dsl4HasRuntimeCapability} from './presentation-effects-gate.js';

export const dsl4AppScreenRuntimeCapability = '// Kamishibai capabilities: app-managed-screens-v1';

const screenNames = ['Title', 'TitleRuntime', 'Menu', 'MenuRuntime'] as const;
type ScreenName = (typeof screenNames)[number];
export type Dsl4AppScreen = 'title' | 'menu';
const standardExtension = 'kubohiroyakamishibai4';
const screenKey = 'appScreenBackdrops';
const svgUrlPrefix = 'data:image/svg+xml;base64,';
const blankBackdropSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"/>';
const blankBackdropId = 'b05915634e63b838d737c6286aff4a81';
const blankBackdropFilename = blankBackdropId + '.svg';

export function isDsl4BlankStageCostume(costume: unknown) {
  return (
    isRecord(costume) && costume.name === 'Backdrop' && costume.md5ext === blankBackdropFilename
  );
}

const stockMenus = {
  Menu: '15cd0b0d0e85b21f015869a5c7b6b8b8.svg',
  MenuRuntime: '8d83ab693559c8b51c31fcda9d56b4f5.svg',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** These exact menu assets identify the default set installed by the App template. */
export function hasDsl4StockAppScreenCostumes(costumes: readonly unknown[]) {
  return Object.entries(stockMenus).every(([name, md5ext]) =>
    costumes.some(
      (costume) => isRecord(costume) && costume.name === name && costume.md5ext === md5ext,
    ),
  );
}

export function isDsl4AppScreenCostumeName(name: unknown) {
  return typeof name === 'string' && screenNames.includes(name as ScreenName);
}

export function readDsl4AppScreenBackdrop(
  extensionStorage: unknown,
  screen: Dsl4AppScreen,
  locale: 'ja' | 'en',
) {
  if (!isRecord(extensionStorage)) return undefined;
  const extension = extensionStorage[standardExtension];
  const stored = isRecord(extension) ? extension[screenKey] : undefined;
  if (!isRecord(stored)) return undefined;
  const title = screen === 'title';
  const name =
    locale === 'ja' ? (title ? 'TitleRuntime' : 'MenuRuntime') : title ? 'Title' : 'Menu';
  const value = stored[name];
  if (typeof value !== 'string' || value.length > 32_768 || !value.startsWith(svgUrlPrefix))
    return undefined;
  return value;
}

function svgDataUrl(bytes: Uint8Array) {
  return svgUrlPrefix + btoa(String.fromCharCode(...bytes));
}

function removeUnusedAppScreenFiles(
  targets: unknown[],
  archive: Record<string, Uint8Array>,
  candidates: string[],
) {
  const referenced = new Set(
    targets
      .filter(isRecord)
      .flatMap((target) => (Array.isArray(target.costumes) ? target.costumes : []))
      .filter(isRecord)
      .map(({md5ext}) => md5ext),
  );
  for (const name of candidates) {
    if (!referenced.has(name)) delete archive[name];
  }
}

/** Move only the stock App screens, so author-supplied stage costumes remain editable. */
export function installDsl4AppScreenBackdrops(
  project: Record<string, unknown>,
  archive: Record<string, Uint8Array>,
  story: Readonly<Record<string, unknown>>,
  runtimeSource?: string,
) {
  const urls = project.extensionURLs;
  if (
    !isRecord(urls) ||
    !dsl4HasRuntimeCapability(
      runtimeSource,
      urls[standardExtension],
      dsl4AppScreenRuntimeCapability,
    )
  )
    return;
  if (!Array.isArray(project.targets)) return;
  const stage: unknown = project.targets.find(
    (target: unknown) => isRecord(target) && target.isStage === true,
  );
  if (!isRecord(stage) || !Array.isArray(stage.costumes)) return;
  const extensionStorage = project.extensionStorage;
  if (!isRecord(extensionStorage) || !isRecord(extensionStorage[standardExtension])) return;
  const storage = extensionStorage[standardExtension];
  const stageCostumes: unknown[] = stage.costumes;
  const activeCostume =
    typeof stage.currentCostume === 'number' ? stageCostumes[stage.currentCostume] : undefined;
  const authoredBackdrops = isRecord(story.assets)
    ? Object.entries(story.assets).filter(
        ([, asset]) => isRecord(asset) && asset.kind === 'backdrop',
      )
    : [];
  const explicitlyUsed = (name: string) =>
    authoredBackdrops.some(([id, asset]) => isRecord(asset) && (asset.name ?? id) === name);
  if (!hasDsl4StockAppScreenCostumes(stageCostumes)) {
    if (isRecord(storage[screenKey]) && !explicitlyUsed('Backdrop')) {
      const remaining = stageCostumes.filter((costume) => !isDsl4BlankStageCostume(costume));
      if (remaining.length > 0 && remaining.length < stageCostumes.length) {
        stage.costumes = remaining;
        stage.currentCostume = Math.max(0, remaining.indexOf(activeCostume));
        removeUnusedAppScreenFiles(project.targets, archive, [blankBackdropFilename]);
      }
    }
    return;
  }
  const screens: Partial<Record<ScreenName, string>> = {};
  const movedFiles: string[] = [];
  for (const name of screenNames) {
    if (explicitlyUsed(name)) return;
    const matching = stageCostumes.filter(
      (costume): costume is Record<string, unknown> => isRecord(costume) && costume.name === name,
    );
    const costume = matching[0];
    if (matching.length !== 1 || !costume || typeof costume.md5ext !== 'string') return;
    if (name === 'Menu' || name === 'MenuRuntime') {
      if (costume.md5ext !== stockMenus[name]) return;
    }
    const bytes = archive[costume.md5ext];
    if (!bytes || bytes.length > 16_384) return;
    const svg = new TextDecoder().decode(bytes);
    if (!svg.startsWith('<svg ') || !svg.includes('fill="#f4fffb"')) return;
    if (name === 'Title' || name === 'TitleRuntime') {
      if (!/<text [^>]*>Version \d+\.\d+\.\d+/u.test(svg)) return;
    }
    screens[name] = svgDataUrl(bytes);
    movedFiles.push(costume.md5ext);
  }
  storage[screenKey] = screens;
  const remaining = stageCostumes.filter(
    (costume) =>
      !isRecord(costume) ||
      typeof costume.name !== 'string' ||
      !screenNames.includes(costume.name as ScreenName),
  );
  if (remaining.length === 0) {
    // The VM expects a Stage costume even when a work carries its art in the runtime asset bundle.
    archive[blankBackdropFilename] = new TextEncoder().encode(blankBackdropSvg);
    remaining.push({
      name: 'Backdrop',
      assetId: blankBackdropId,
      md5ext: blankBackdropFilename,
      dataFormat: 'svg',
      bitmapResolution: 1,
      rotationCenterX: 240,
      rotationCenterY: 180,
    });
  }
  stage.costumes = remaining;
  stage.currentCostume = Math.max(0, remaining.indexOf(activeCostume));
  removeUnusedAppScreenFiles(project.targets, archive, movedFiles);
}

/**
 * Whether a runtime event lets a held app screen backdrop go.
 *
 * The title and menu artwork are an overlay, not the Stage backdrop. A story that starts from them
 * keeps the artwork up while its opening scene sets itself up (the `action.start` events marked
 * `sceneEntry`), so the backdrop the project was saved with never shows in between. The first
 * other action, or the end of the run, is when the scene is ready to be seen.
 */
export function dsl4RuntimeEventReleasesAppScreen(event: unknown) {
  if (!isRecord(event)) return false;
  if (event.type === 'action.start') {
    return !(isRecord(event.details) && event.details.sceneEntry === true);
  }
  return (
    event.type === 'runtime.finish' ||
    event.type === 'runtime.fail' ||
    event.type === 'runtime.stop'
  );
}
