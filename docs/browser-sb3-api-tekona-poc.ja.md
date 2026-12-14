# ブラウザでSB3を生成する公開API：手児奈ワークショップ向けPoC（#1394）

手児奈ワークショップ（40分版）の専用UIから、既存のSB3生成機構をブラウザで呼ぶための契約と実測です。
新しいビルダーは作らず、公開エントリー `./browser`（#1390）の関数を組み合わせる薄いアダプターだけを置きました。

- アダプター：[`examples/browser-tekona-poc/build-work-sb3.ts`](../examples/browser-tekona-poc/build-work-sb3.ts)
- Worker・保存・プレイヤーへの引き渡し：[`examples/browser-tekona-poc/main.ts`](../examples/browser-tekona-poc/main.ts)、[`worker.ts`](../examples/browser-tekona-poc/worker.ts)
- 実測用ページスクリプト：[`examples/browser-tekona-poc/harness.ts`](../examples/browser-tekona-poc/harness.ts)
- 最小台本と素材：[`examples/browser-tekona-poc/story/`](../examples/browser-tekona-poc/story/)
- テスト：`test/dsl4-browser-tekona-poc.test.ts`（Node、CIのPR検査で実行）、`test/e2e/dsl4-browser-tekona-poc-chromium.test.ts`（実ブラウザ、`pnpm e2e:chromium`）

## 結論

| 確認項目                           | 結果                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 公開API・entry                     | `@kubohiroya/turbowarp-kamishibai-app/browser`。4.0.97以降に含まれる（4.0.96は未公開、4.0.95以前にはない。下記「使用バージョン」）。 |
| 台本・既存素材・新規PNG・モデルURL | ブラウザだけでSB3を生成できる。Node依存なし（バンドル時に検査）。素材は土台SB3の名前参照と、メモリ上のファイルで解決する。           |
| 編集用の版・保存・再読込           | 埋め込みYAML版（`editable: true`）は生成できる。保存したSB3から同じバイト列を再生成できる。**ブロック台本版は不可**（Node専用）。    |
| 既存プレイヤーへの直接引き渡し     | 可。Packagerで作った再生ページの `Scratch.vm.loadProject()` に渡して再生できた。                                                     |
| Web Worker・中止・エラー           | Workerで動く。`AbortSignal` はビルダー本体にはなく、アダプターが段の合間で確認する。即時の中止は `worker.terminate()`。              |
| 生成時間（目標15秒以内）           | 実台本（tekona.k4.yml＋16MBの土台SB3）で約6〜7秒。                                                                                   |
| 2クラス stand/kime                 | 実ランタイムで kime を認識して進み、rejected区間と他の求婚者は認識を待たずに進んだ（分類器はテスト用の最小モデル）。                 |

既存機能で足りたため、本体（`src/`）の変更はありません。

## 使用バージョン

| もの                       | 版・場所                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| パッケージ                 | `@kubohiroya/turbowarp-kamishibai-app`                                                                                                   |
| ブラウザ向けentry          | `./browser`（`dist/browser/index.js`）。main の 2e58bdc（#1392）で追加。                                                                 |
| 埋め込むランタイム         | `./browser/dsl4-narrative-playback-runtime-extension.js`（本文を文字列で `runtimeExtensionSource` に渡す）                               |
| npm公開版                  | 4.0.95以前の公開tarballには `dist/browser/` も exports の `./browser` もない（2026-12-14 に `npm pack` で確認）。                        |
| `./browser` を含む最初の版 | 4.0.97（4.0.96は公開を止めたため未公開）。                                                                                               |
| 土台SB3（手児奈）          | `tekona-workshop-4.0.sb3`（samples-tekona の `sb3-assets.json`、sha256 `652d6e65…`、ランタイム4.0.93）。ランタイムは生成時に置き換える。 |

公開後に専用UIで使うときは、`dependencies` に `./browser` を含む版を固定し、ランタイム本文も同じ版の exports から取ります。
土台SB3とランタイムの版がずれても、`replaceExisting: true` でランタイムだけを同じ版に置き換えます。

## API契約

### 使う関数（すべて `./browser` から）

| 関数                                                         | 役割                                                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `addDsl4ImageTargetFiles(base, {sprites, bitmapResolution})` | 新しいkime画像を、既存スプライトのコスチュームとして足す。同名のコスチュームがあると `K4-IMAGE-NAME-002`。 |
| `createDsl4MemoryFileSystem(files)`                          | 台本と、台本が `file:` で参照するファイルをメモリ上に置く。                                                |
| `buildDsl4RuntimeComponent(options)`                         | 台本を検証・コンパイルし、ランタイムと一緒に土台SB3へ組み込む。返り値の `bytes` が SB3。                   |
| `createDsl4ProductionSourceFrontend(dsl4Schema, …)`          | 台本の読み取り。CLIと同じ設定（narrative control 有効、action macros 無効）。                              |
| `createDsl4PoseNetRemoteDescriptor()`                        | PoseNetを紙芝居サイトから取得させる記述子。                                                                |
| `readSb3(bytes)`                                             | 保存したSB3を読み直す（再読込・検査用）。                                                                  |

`buildDsl4RuntimeComponent` に渡す値は [`build-work-sb3.ts`](../examples/browser-tekona-poc/build-work-sb3.ts) の `createBuildWorkSb3` のとおりです（CLIの `build-dsl4 --control-profile production --history-navigation-available --channel bundled --replace-existing` と同じ）。

### 専用UI（#62）向けのアダプター

```ts
import {createBuildWorkSb3} from './build-work-sb3.ts';

// 一度だけ材料を読み込む（main.ts の loadMaterials は URL から取得する）。
const buildWorkSb3 = createBuildWorkSb3({
  baseSb3Bytes, // tekona-workshop-4.0.sb3
  storyText, // tekona.k4.yml
  storyPath: 'tekona.k4.yml',
  files, // {'assets/opening/moon-approach.mp4': Uint8Array, 'assets/dialogue/next-a.svg': …, 'assets/dialogue/next-b.svg': …}
  runtimeExtensionSource, // ./browser/dsl4-narrative-playback-runtime-extension.js の本文
  suitors, // ws40/suitors.json の suitors（id・sprite・kimeAsset・sceneIds を使う）
});

const bytes: Uint8Array = await buildWorkSb3({
  suitorId: 'sato',
  kimePng, // Blob | Uint8Array（stick-figure-draw の 720×720 PNG）。省略・null なら既存のkime
  modelUrl, // 'https://teachablemachine.withgoogle.com/models/<id>/'。null なら認識しない
  mode: 'scene', // 'full'（物語全体）| 'scene'（選んだ求婚者の場面だけ）
  signal, // AbortSignal（任意）
});
```

画面を止めないため、専用UIでは Worker 版を使います。`main.ts` の `buildInWorker(materials, request)` が同じ形で呼べ、`signal` の中止で Worker を terminate します。
Worker からのエラーは `work-error.ts` の形（`name`・`message`・`code`・`stage`・`diagnostics`）で送り、ページで同じ項目を持つエラーに付け直します。`Dsl4BuildError` の位置つき診断も失われません。

| 入力       | 契約                                                                                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `suitorId` | `suitors[].id`。ないと `WorkSb3Error`（`code: 'unknown-suitor'`）。                                                                                                                                                                        |
| `kimePng`  | PNGの署名で確認（違えば `not-png`）。`<sprite>/kime-ws.png` として足し、台本の `<id>-kime` 素材を `kime-ws` へ向け直す。既定の解像度は2（720pxが360相当）。                                                                                |
| `modelUrl` | **https: のみ**（DSL 4.0 のスキーマが remote モデルに https を要求。http: は `invalid-model-url`）。パスの末尾に `/` を補う（クエリは保ち、DSL 4.0 が認めないフラグメントは除く）。kime をオンにした各場面の `recognitionModel` に入れる。 |
| `mode`     | `scene` は `sceneIds[0]` の場面だけを残す。`full` は全場面。                                                                                                                                                                               |
| `signal`   | 生成の各段（画像追加・ビルド）の前後で確認し、中止なら `AbortError`。                                                                                                                                                                      |
| `editable` | `true` で YAML 原本をSB3に埋め込む（`embeddedSourceDocuments`）。                                                                                                                                                                          |

認識の区間（`invalidate`）は次のように直します。
選んだ求婚者の場面の kime だけを `condition: true` にし、rejected と他の求婚者の区間はすべて `condition: false` にします（台本定数を参照する区間も、真偽値で上書き）。
`modelUrl` が null なら kime もオフで、鑑賞と同じく待たずに進みます。
コメントと書式は残すので、編集用の版で開くと元の台本と同じ見た目です。

| 出力・エラー | 内容                                                                                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 成功         | `Uint8Array`（SB3）。手児奈の実台本で約16MB。                                                                                                             |
| 入力の誤り   | `WorkSb3Error`（`code`: `unknown-suitor`・`not-png`・`invalid-model-url`・`unknown-scene`・`unknown-asset`・`no-kime-pose`・`no-model`・`invalid-story`） |
| 台本の誤り   | `Dsl4BuildError`（`code` は `K4-…`、`diagnostics` に位置つきの診断）                                                                                      |
| 画像の誤り   | `Sb3BuilderError`（`addDsl4ImageTargetFiles` 由来。`code` は `K4-IMAGE-…`、例: 同名コスチュームの `K4-IMAGE-NAME-002`、`stage: dsl4-image-targets`）      |
| 中止         | `DOMException`（`name: 'AbortError'`）。`abort(reason)` の理由は `cause`                                                                                  |

## Node依存・CORS・素材の解決

- `./browser` から届くモジュールは `node:*`・Vite・`Buffer` を使いません。アダプターも含めてブラウザ向けにバンドルし、Node組み込みを参照しないこと、`Buffer` を消しても動くことをテストで確かめています。
- 土台SB3は約16MBです。**GitHub Releases の添付ファイルはブラウザの `fetch` に CORS を許可しない**ため、専用UIと同じオリジン（GitHub Pages など）に置きます。台本・3つのファイル・ランタイム本文も同様です。
- 台本の画像・音は、ほぼすべて土台SB3に登録済みのコスチューム・背景・音を名前で参照します。`file:` で参照するのは `assets/opening/moon-approach.mp4`・`assets/dialogue/next-a.svg`・`next-b.svg` の3つだけで、これを `files` に渡します。
- パッケージ同梱の土台（`dist/builder/generated/dsl4-standard-base.sb3`）は exports にないため、バンドラーから import できません。手児奈では素材入りの `tekona-workshop-4.0.sb3` を使うので不要です。
- 認識モデルは再生時にブラウザが `model.json`・`metadata.json`・重みを取得します。モデルのURLのオリジンが CORS を許可している必要があります。PoCでは別オリジン（https）から `Access-Control-Allow-Origin: *` で配信して再生できました。Teachable Machine の実際の共有URLと `sqs.prof.cuc.ac.jp` はこの環境から到達できず、未確認です。
- PoseNet と Teachable Machine の実行ライブラリーは、再生時に紙芝居サイト（`kubohiroya.github.io/turbowarp-kamishibai-app/`）から取得します。テストでは同じファイルをパッケージから配信しました。

## 編集用の版・保存・再読込・プレイヤーへの引き渡し

- **保存**：生成した `Uint8Array` を Blob にしてダウンロードさせます（`main.ts` の `saveSb3`）。
- **再読込**：保存したSB3はそのまま再生できます。作り直すときは、SB3に入っている台本（`extensionStorage.kubohiroyakamishibai4.components.kubohiroyakamishibairuntime4.source.text`）と保存したSB3を材料にして、同じ要求で生成すると**同じバイト列**になります（テストで確認）。kime画像はSB3に入っているので、画像の再指定は要りません（同じ名前で足すと `K4-IMAGE-NAME-002`）。専用UIでは、生成要求（求婚者・PNG・モデルURL）を IndexedDB などに残して作り直すほうが簡単です。
- **編集用の版**：`editable: true` で、YAML原本を埋め込みYAML文書（`embeddedYaml` のハット）としてSB3に保存します。TurboWarpで開くと台本を直せる形です。
- **ブロック台本版**（`tekona-blocks-4.0.sb3` のように、台本をScratchブロックに展開した版）は**ブラウザでは作れません**。作成処理（`author-block-dsl`、`src/builder/dsl4-block-source-author.ts`）が `node:fs`・`node:path`・`node:crypto` に依存し、`./browser` に含まれないためです。代替：(1) 埋め込みYAML版を使う、(2) ブロック版が必要なら、既存の `tekona-workshop-blocks-4.0.sb3` を配布して参加者がTurboWarpでモデルURLを入れる従来の手順を使う、(3) ブラウザ対応が必要になったら、#1390 と同じ方法（ファイル操作を引数で受け取る `-core` への分離）で別Issueとして対応する。
- **既存プレイヤーへの直接引き渡し**：Packagerで作った再生ページ（`globalThis.Scratch.vm` を持つ）に対して、`vm.loadProject(bytes)` のあと `vm.greenFlag()` を呼ぶとタイトル画面が出て再生できました（`main.ts` の `handOffToPlayer`）。同一オリジンの iframe なら `iframe.contentWindow` を渡します。前の作品を閉じるとき、コンソールに `[Kamishibai DSL 4.0] shutdown failed. AggregateError: Standard app-shell disposal failed` が1件出ます（再生には影響なし。下記「未解決事項」）。

## 実測（Chrome、実ブラウザ）

環境：Linux、Intel Xeon 2.1GHz 4コア、google-chrome（headless）、Playwright（`playwright-core`）。2026-12-14。
`test/e2e/dsl4-browser-tekona-poc-chromium.test.ts` に `TEKONA_POC_STORY_DIR`（samples-tekona の `stories/tekona`）と `TEKONA_POC_BASE_SB3`（`tekona-workshop-4.0.sb3`）を渡すと実台本でも測ります。

| 項目（ミリ秒）                         | 最小台本（土台1.8MB） | 手児奈の実台本（土台16MB、129KBの台本） |
| -------------------------------------- | --------------------: | --------------------------------------: |
| 材料の取得（同一オリジン）             |                   105 |                                     170 |
| Worker・初回（起動とバンドル読込込み） |                  1914 |                                    6175 |
| Worker・`scene`                        |                  1933 |                                    6110 |
| Worker・`full`                         |                  2033 |                                    6667 |
| ページ内・`scene`                      |                  1841 |                                    6102 |
| ページ内・`full`                       |                  1431 |                                    6114 |
| 中止（abort から reject まで）         |                     0 |                                       0 |
| 出力SB3                                |           1,584,360 B |                            16,201,489 B |
| ページのJSヒープ増加（最大）           |               128 MiB |                                 123 MiB |
| Chrome全プロセスのRSS増加（最大）      |               305 MiB |                                 418 MiB |

- どれも目標の15秒以内です。Node（CLI）での同じ実台本のビルドは約6.6秒で、ブラウザでもほぼ同じです。
- メモリは測定区間全体（Worker・ページ内の生成を連続）の最大値です。生徒のノートPCではRSSで0.5GB程度の余裕を見込みます。
- 生成は `scene` でも `full` でもほぼ同じ時間です（時間の大半は16MBの土台SB3の展開・再圧縮とランタイムの埋め込み）。

## 2クラス stand/kime のPoC

`test/e2e/dsl4-browser-tekona-poc-chromium.test.ts` で次を確かめました。

1. Workerで「里の若者（sato）」を、新しいkime PNG・2クラスモデルのURL・`full` で生成。
2. Packagerの再生ページへ `loadProject` で引き渡して再生。
3. satoの場面でモデルの重みを止めている間、物語は kime を待って止まる。重みを渡すと `waiting → charging → completed`（ポーズ `kime`）で進む。
4. 断られたあとの rejected区間は認識を待たずに進む（モデルに rejected クラスはない）。
5. 国府の役人（kokufu）の場面は認識を待たず、そのモデル（仮URL）は一度も取得されない。取得されたのは sato のモデルの3ファイルだけ。

| 部分                                                                     | 実物か、スタブか                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 生成（アダプター・`./browser`・Worker）                                  | 実物                                                                                                               |
| 再生ページ・紙芝居ランタイム・PoseNet・Teachable Machine実行ライブラリー | 実物（サイトのファイルをパッケージから配信）                                                                       |
| カメラ                                                                   | Chrome の偽デバイス（`--use-fake-device-for-media-stream`）                                                        |
| 分類モデル                                                               | **スタブ**：クラス `stand`・`kime` の1層の Teachable Machine 形式モデル。PoseNetの出力を無視して常に kime を返す。 |
| 台本                                                                     | 手児奈の求婚者の場面と同じ形の最小台本（求婚者2人）。実台本では生成と時間だけを測り、再生は試していない。          |

結論：stand/kime の2クラスモデルで、kime だけを認識し、rejected区間と対象外の求婚者の認識をオフにした作品は、生成・再生とも既存の仕組みで成り立ちます。
実際に撮影・学習したモデルでの認識精度（kime と stand の判別、待ち時間）は、この環境では確かめていません（#63 のリハーサルで確認）。

## 制限と注意

- `./browser` は4.0.97以降にあります。専用UIでは4.0.97以降を固定します（4.0.96は未公開、4.0.95以前にはありません）。
- ビルダー本体は `AbortSignal` を受け取りません。生成中の段は止まらないので、即時に止めるには Worker を terminate します（このPoCの `buildInWorker`）。
- `modelUrl` は https のみです（ローカルの http サーバーのモデルは使えません）。
- 新しいkimeは既存の `kime` と別名（`kime-ws`）で足します。同じSB3に二度足すとエラーです。
- Packager の再生ページでは、Space キーが「次へ」ではなく一時停止として働きました（手児奈の台本の keymap は Space を `navigation.nextAction` に割り当てている）。PoCは Enter で進めています。
- ブロック台本版はブラウザで作れません（上記）。

## 未解決事項

- Teachable Machine の実際の共有URL・`sqs.prof.cuc.ac.jp` からのモデル取得（CORS）を、教室のネットワークで確認する。
- 実モデル（stand・kime の2クラスを撮影・学習したもの）での認識の確認と、待ち時間の調整。
- `loadProject` で作品を差し替えたときの `Standard app-shell disposal failed` のコンソールエラー。再生は続くが、原因の調査は別Issueが妥当。
- 再生ページで Space が一時停止になる件と、台本の keymap の関係。
- `./browser` を含む版の npm 公開と、専用UIで固定する版。
