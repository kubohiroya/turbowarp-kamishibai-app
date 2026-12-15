/**
 * 手児奈ワークショップの専用UIから既存のSB3生成APIを呼ぶ薄いアダプター（Issue #1394 のPoC）。
 *
 * 新しいビルダーは作らない。`@kubohiroya/turbowarp-kamishibai-app/browser` の
 * `addDsl4ImageTargetFiles`（kime画像をコスチュームとして足す）と
 * `buildDsl4RuntimeComponent`（台本を組み込む）を、`createDsl4MemoryFileSystem` の上で順に呼ぶだけ。
 * Node の組み込みモジュールにも `Buffer` にも依存しないので、ページでも Web Worker でも動く。
 *
 * ```ts
 * const buildWorkSb3 = createBuildWorkSb3(materials);
 * const bytes = await buildWorkSb3({suitorId: 'sato', kimePng, modelUrl, mode: 'scene', signal});
 * ```
 */
import {
  addDsl4ImageTargetFiles,
  buildDsl4RuntimeComponent,
  createDsl4MemoryFileSystem,
  createDsl4PoseNetRemoteDescriptor,
  createDsl4ProductionSourceFrontend,
  dsl4BuildDefaultLimits,
  dsl4Schema,
} from '@kubohiroya/turbowarp-kamishibai-app/browser';
import {isMap, isSeq, parseDocument} from 'yaml';

/** 選べる求婚者（samples-tekona の `ws40/suitors.json` の `suitors[]` のうち、生成に使う項目）。 */
export interface WorkSuitor {
  readonly id: string;
  /** 求婚者のスプライト名（例: `Sato`）。 */
  readonly sprite: string;
  /** 台本でkimeのコスチュームを指す素材ID（例: `sato-kime`）。 */
  readonly kimeAsset: string;
  /** この求婚者が認識を待つ場面。先頭が「この場面だけ」モードで残す場面。 */
  readonly sceneIds: readonly string[];
}

/** 一度だけ読み込み、何度でも使い回す材料。 */
export interface WorkSb3Materials {
  /** 素材登録済みの土台SB3（手児奈では `tekona-workshop-4.0.sb3`）。 */
  readonly baseSb3Bytes: Uint8Array;
  /** DSL 4.0 台本（手児奈では `tekona.k4.yml`）。 */
  readonly storyText: string;
  /** 台本のファイル名。既定は `story.k4.yml`。 */
  readonly storyPath?: string;
  /** 台本が `file:` で参照するファイル。キーは台本からの相対パス。 */
  readonly files?: Readonly<Record<string, Uint8Array>>;
  /** `@kubohiroya/turbowarp-kamishibai-app/browser/dsl4-narrative-playback-runtime-extension.js` の本文。 */
  readonly runtimeExtensionSource: string;
  readonly suitors: readonly WorkSuitor[];
  /** 台本の `controls.keymaps` のうち使う組。既定は `production`。 */
  readonly controlProfile?: string;
  /** 新しいkime画像の解像度。720×720 の棒人間PNGは 2（ステージ上で360相当）。 */
  readonly bitmapResolution?: 1 | 2;
  /** 足すコスチュームの名前。既存の `kime` と重ならない名前にする。既定は `kime-ws`。 */
  readonly kimeCostumeName?: string;
}

export interface BuildWorkSb3Request {
  readonly suitorId: string;
  /** 新しいkime画像（PNG）。省略・null なら既存のkimeのまま。 */
  readonly kimePng?: Blob | Uint8Array | null | undefined;
  /** 2クラス（stand・kime）のTeachable Machineポーズモデルの共有URL。null なら認識しない。 */
  readonly modelUrl?: string | null | undefined;
  /** `full` は物語全体、`scene` は選んだ求婚者の場面だけ。 */
  readonly mode: 'full' | 'scene';
  /** 中断用。生成の各段の合間で調べる（生成中の1段は止まらない。即時に止めるなら Worker を terminate する）。 */
  readonly signal?: AbortSignal | undefined;
  /** 編集用（YAML原本をSB3に保存し、TurboWarpで開いて直せる版）。既定は false。 */
  readonly editable?: boolean | undefined;
}

export class WorkSb3Error extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: {cause?: unknown}) {
    super(message, options);
    this.name = 'WorkSb3Error';
    this.code = code;
  }
}

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function abortError(signal: AbortSignal) {
  // 呼び出し側が abort(reason) に何を渡しても AbortError で終える。元の理由は cause に残す。
  return Object.assign(new DOMException('生成を中止しました', 'AbortError'), {
    cause: signal.reason as unknown,
  });
}

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw abortError(signal);
}

async function pngBytes(input: Blob | Uint8Array) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer());
  if (bytes.length < pngSignature.length || pngSignature.some((byte, i) => bytes[i] !== byte))
    throw new WorkSb3Error('not-png', 'kime画像がPNGではありません');
  return bytes;
}

function checkModelUrl(modelUrl: string) {
  let url: URL;
  try {
    url = new URL(modelUrl);
  } catch (cause) {
    throw new WorkSb3Error('invalid-model-url', `モデルURLが正しくありません: ${modelUrl}`, {
      cause,
    });
  }
  // DSL 4.0 のスキーマは remote モデルに https: だけを認める（http: は K4-SCHEMA-001）。
  if (url.protocol !== 'https:')
    throw new WorkSb3Error('invalid-model-url', `モデルURLは https: で指定します: ${modelUrl}`);
  // Teachable Machine の共有URLは `.../models/<id>/`。末尾の / の後に model.json を足して読む。
  // クエリの後ろではなく、パスの末尾に / を補う。フラグメントは DSL 4.0 が認めないので除く。
  if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`;
  url.hash = '';
  return url.href;
}

/** 区間の中の `<Sprite>.pose` が待つポーズ（sprite と stand・kime・rejected などの組）。 */
function posesIn(actions: unknown): {sprite: string; pose: string}[] {
  if (!Array.isArray(actions)) return [];
  return actions.flatMap((action: unknown) =>
    Object.entries(typeof action === 'object' && action !== null ? action : {}).flatMap(
      ([key, value]: [string, unknown]) => {
        const sprite = /^(.+)\.pose$/u.exec(key)?.[1];
        const steps = (value as {steps?: unknown} | null)?.steps;
        if (sprite === undefined || !Array.isArray(steps)) return [];
        return steps.flatMap((step: unknown) => {
          const pose = (step as {pose?: unknown} | null)?.pose;
          return typeof pose === 'string' ? [{sprite, pose}] : [];
        });
      },
    ),
  );
}

/**
 * 台本を、選んだ求婚者の作品に直す。コメントと書式は残す。
 *
 * - kime の素材IDを、新しく足すコスチュームへ向け直す。
 * - 選んだ求婚者の場面のモデルURLを差し替える。
 * - 認識の区間（`invalidate`）は、選んだ求婚者の kime だけをオンにし、rejected と他の求婚者は
 *   すべてオフにする。modelUrl がなければ kime もオフ（待たずに進む）。
 * - `scene` モードでは、選んだ求婚者の最初の場面だけを残す。
 */
export function prepareWorkStory(
  storyText: string,
  suitor: WorkSuitor,
  options: {modelUrl: string | null; mode: 'full' | 'scene'; kimeCostumeName: string | null},
) {
  const document = parseDocument(storyText);
  if (document.errors.length > 0)
    throw new WorkSb3Error('invalid-story', `台本を読めません: ${document.errors[0]?.message}`);
  const story = document.toJS() as {
    assets?: Record<string, unknown>;
    scenes?: Record<string, unknown>;
  };
  const scenes = story.scenes ?? {};
  const [mainScene] = suitor.sceneIds;
  if (mainScene === undefined || !(mainScene in scenes))
    throw new WorkSb3Error('unknown-scene', `求婚者 ${suitor.id} の場面が台本にありません`);
  const kimeAsset = story.assets?.[suitor.kimeAsset] as {kind?: unknown; target?: unknown} | null;
  if (kimeAsset?.kind !== 'costume' || kimeAsset.target !== suitor.sprite)
    throw new WorkSb3Error(
      'unknown-asset',
      `台本の ${suitor.kimeAsset} が ${suitor.sprite} のコスチュームではありません`,
    );
  if (options.kimeCostumeName !== null)
    document.setIn(['assets', suitor.kimeAsset, 'name'], options.kimeCostumeName);

  const sceneIds = new Set(suitor.sceneIds);
  const enabledScenes = new Set<string>();
  for (const sceneId of Object.keys(scenes)) {
    const scene = scenes[sceneId];
    const actionsPath = Array.isArray(scene) ? ['scenes', sceneId] : ['scenes', sceneId, 'actions'];
    const actions = document.getIn(actionsPath, true);
    if (!isSeq(actions)) continue;
    actions.items.forEach((item, index) => {
      if (!isMap(item) || !item.has('invalidate')) return;
      const then = (item.toJS(document) as {invalidate?: {then?: unknown}}).invalidate?.then;
      const poses = posesIn(then);
      if (poses.length === 0) return;
      const on =
        options.modelUrl !== null &&
        sceneIds.has(sceneId) &&
        poses.every(({sprite, pose}) => sprite === suitor.sprite && pose === 'kime');
      if (on) enabledScenes.add(sceneId);
      document.setIn([...actionsPath, index, 'invalidate', 'condition'], on);
    });
  }
  if (options.modelUrl !== null) {
    if (!enabledScenes.has(mainScene))
      throw new WorkSb3Error('no-kime-pose', `${mainScene} に kime を待つ区間がありません`);
    // kime をオンにしたすべての場面のモデルに、同じURLを入れる。
    for (const sceneId of enabledScenes) {
      const scene = scenes[sceneId] as {recognitionModel?: unknown};
      const model = typeof scene.recognitionModel === 'string' ? scene.recognitionModel : undefined;
      if (model === undefined)
        throw new WorkSb3Error('no-model', `${sceneId} に recognitionModel がありません`);
      document.setIn(['assets', model, 'source', 'url'], options.modelUrl);
      document.setIn(['assets', model, 'classOrder'], ['stand', 'kime']);
    }
  }
  if (options.mode === 'scene')
    for (const sceneId of Object.keys(scenes))
      if (sceneId !== mainScene) document.deleteIn(['scenes', sceneId]);
  return document.toString({lineWidth: 0});
}

/** 材料を受け取り、`buildWorkSb3` を返す。材料は呼び出しごとに読み直さない。 */
export function createBuildWorkSb3(materials: WorkSb3Materials) {
  const storyPath = materials.storyPath ?? 'story.k4.yml';
  const kimeCostumeName = materials.kimeCostumeName ?? 'kime-ws';
  const frontend = createDsl4ProductionSourceFrontend(dsl4Schema, {
    actionMacrosEnabled: false,
    narrativeControlEnabled: true,
    localizedStoryEnabled: false,
    limits: {maxCanonicalSourceBytes: dsl4BuildDefaultLimits.maxSourceBytes},
  });

  return async function buildWorkSb3(request: BuildWorkSb3Request): Promise<Uint8Array> {
    const {signal} = request;
    throwIfAborted(signal);
    const suitor = materials.suitors.find(({id}) => id === request.suitorId);
    if (!suitor)
      throw new WorkSb3Error('unknown-suitor', `求婚者 ${request.suitorId} は選べません`);
    const modelUrl =
      request.modelUrl === undefined || request.modelUrl === null || request.modelUrl === ''
        ? null
        : checkModelUrl(request.modelUrl);
    const kime =
      request.kimePng === undefined || request.kimePng === null
        ? null
        : await pngBytes(request.kimePng);
    throwIfAborted(signal);

    const storyText = prepareWorkStory(materials.storyText, suitor, {
      modelUrl,
      mode: request.mode,
      kimeCostumeName: kime === null ? null : kimeCostumeName,
    });
    const baseSb3Bytes =
      kime === null
        ? materials.baseSb3Bytes
        : addDsl4ImageTargetFiles(materials.baseSb3Bytes, {
            sprites: {[`${suitor.sprite}/${kimeCostumeName}.png`]: kime},
            bitmapResolution: materials.bitmapResolution ?? 2,
          }).bytes;
    throwIfAborted(signal);

    const files: Record<string, Uint8Array | string> = {[`/project/${storyPath}`]: storyText};
    for (const [filePath, bytes] of Object.entries(materials.files ?? {}))
      files[`/project/${filePath}`] = bytes;
    const built = await buildDsl4RuntimeComponent({
      baseSb3Bytes,
      projectRoot: '/project',
      sourceManifest: {formatVersion: 1, mode: 'external', sourceId: 'main', path: storyPath},
      sourceFrontend: frontend,
      controlProfile: materials.controlProfile ?? 'production',
      channel: 'bundled',
      ...dsl4BuildDefaultLimits,
      featureFlags: {dsl4NarrativeControl: true, dsl4ActionMacros: false},
      historyNavigationAvailable: true,
      replaceExisting: true,
      runtimeExtensionSource: materials.runtimeExtensionSource,
      poseNetBundle: async () => createDsl4PoseNetRemoteDescriptor(),
      embeddedSourceDocuments: request.editable === true,
      fileSystem: createDsl4MemoryFileSystem(files),
    });
    throwIfAborted(signal);
    return built.bytes;
  };
}
