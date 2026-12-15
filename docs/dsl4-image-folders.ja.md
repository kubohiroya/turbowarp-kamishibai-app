# 画像フォルダーから紙芝居SB3を作る

`build-dsl4`（またはJavaScript APIの `buildDsl4Story`）に画像フォルダーを渡すと、DSL 4.0の台本（YAML）、スプライトのコスチューム画像、ステージの背景画像から、TurboWarpで再生できる紙芝居SB3を1回のコマンドで作れます。
スプライトや背景を、あらかじめTurboWarpで土台SB3に用意しておく必要はありません。
紙芝居ランタイムを持つ土台SB3もCLIに同梱しているので、別にダウンロードする必要はありません。

## 必要なもの

| もの                          | 内容                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 土台SB3（`--base`、省略可）   | 紙芝居ランタイムを持つSB3です。省略するとCLIと同じ版の `kamishibai-4.0.x.sb3` を使います。手持ちのSB3を使うときだけ指定します。 |
| 台本（`--source`）            | DSL 4.0のYAMLです。置いたフォルダーを `--project-root` に指定します。                                                           |
| スプライト画像（`--sprites`） | フォルダーです。中のサブフォルダー1つが1スプライトになります。                                                                  |
| 背景画像（`--backdrops`）     | フォルダーです。中の画像がステージの背景になります。                                                                            |

```text
work/
  story.k4.yml
  sprites/
    Taro/
      normal.svg
      smile.png
    Hanako/
      normal.png
  stage/
    Forest.png
    Sea.jpg
```

- サブフォルダー名がスプライト名、画像のファイル名（拡張子を除く）がコスチューム名になります。
- 背景画像のファイル名（拡張子を除く）が背景名になります。
- 画像は `.png`・`.jpg`・`.jpeg`・`.svg` です。ファイル名の自然順（`2` が `10` より前）に並べ、最初の画像が初期コスチュームになります。
- 回転中心は画像の中心に設定します。PNG・JPEGを2倍解像度で描いた場合は `--bitmap-resolution 2` を指定します。
- 土台SB3に同じ名前のスプライトがあれば、そのスプライトにコスチュームを追加します。同じ名前のコスチュームや背景がすでにあるとエラーになります。

## 台本からの参照

スプライト名は台本のアクター名と同じにします。
コスチュームと背景は1枚ずつassetとして宣言し、assetのIDをコスチュームや背景の名前と同じにします。

```yaml
kamishibai: '4.0'
assets:
  normal: costume:Taro # スプライトTaroのコスチューム normal
  smile: costume:Taro
  HanakoNormal: {kind: costume, target: Hanako, name: normal}
  Forest: backdrop # ステージ背景 Forest
  Sea: backdrop
actors:
  Taro: normal
  Hanako: HanakoNormal
controls:
  keymaps:
    production:
      Space: navigation.nextAction
scenes:
  opening:
    - stage: Forest
    - Taro.show: {skin: normal, x: -100, y: -40, scale: 100}
    - Taro.say: {text: こんにちは, waitFor: advance}
    - Taro.show: {skin: smile, x: -100, y: -40, scale: 100}
    - Taro.say: {text: にっこり, waitFor: advance}
  beach:
    - stage: Sea
    - Hanako.show: {skin: HanakoNormal, x: 100, y: -40, scale: 100}
    - Hanako.say: {text: 海だ, waitFor: advance}
```

`costume:Taro` は「スプライトTaroのコスチューム全部」ではありません。「assetのIDと同じ名前のコスチュームを、スプライトTaroから探す」という意味です。
別々のスプライトに同じ名前のコスチューム（上の例の `normal`）がある場合、assetのIDは重複できません。そのため `{kind: costume, target: Hanako, name: normal}` の長い形で書きます。

## 実行

```bash
pnpm exec turbowarp-kamishibai build-dsl4 --project-root work --source story.k4.yml --sprites work/sprites --backdrops work/stage --output dist/story.sb3 --control-profile production --channel bundled
```

`--base` を省略できるのは、4.0.97以降のCLIです（4.0.96は公開されていません）。4.0.95までのCLIでは、GitHub Releasesまたはダウンロードページの `kamishibai-4.0.x.sb3` を `--base` に指定し、`--replace-existing` を付けてください。
省略したときはCLIに同梱した土台SB3を使い、その中の紙芝居ランタイムをCLIのものに置き換えます。手持ちのSB3を `--base` に指定した場合は、従来どおりランタイムの置き換えに `--replace-existing` が必要です。

この例では、画像と再生用ランタイムの両方が作品に入ります。対応ホストで再生する場合は、
`--help` に `--runtime-binding` があるCLIで、上のコマンドに `--runtime-binding remote-cacheable` を追加できます。
画像は作品に残り、再生用ランタイムはホストが読み込みます。このSB3を通常のTurboWarpで直接再生することはできません。

実行すると、追加したスプライト・コスチューム・背景の一覧を表示してから、通常の `build-dsl4` と同じ手順で作品を組み立てます。

```text
Added sprite Hanako: normal
Added sprite Taro: normal, smile
Added Stage backdrops: Forest, Sea
Built story.sb3
```

## プレビュー

`preview-dsl4` にも同じ `--sprites`・`--backdrops`・`--bitmap-resolution` を指定できます。

```bash
pnpm exec turbowarp-kamishibai preview-dsl4 --watch --project-root work --source story.k4.yml --sprites work/sprites --backdrops work/stage --control-profile production --channel bundled
```

## JavaScript APIから作る

Node.jsのプログラムからは、`@kubohiroya/turbowarp-kamishibai-app/builder` の `buildDsl4Story` で同じSB3を作れます。
CLIの `build-dsl4` と同じ既定値（台本の検査、上限値、同梱の土台SB3）を使うので、上の「必要なもの」と「台本からの参照」はそのまま当てはまります。
`buildDsl4Story` は4.0.97以降のパッケージで使えます。

```js
import {buildDsl4Story} from '@kubohiroya/turbowarp-kamishibai-app/builder';

const result = await buildDsl4Story({
  projectRoot: 'work',
  source: 'story.k4.yml',
  sprites: 'work/sprites',
  backdrops: 'work/stage',
  output: 'dist/story.sb3',
  controlProfile: 'production',
});

console.log(result.outputPath); // 書き出したSB3の絶対パス
console.log(result.imageTargets); // 追加したスプライト・コスチューム・背景
```

### オプション

| オプション         | 必須 | 内容                                                                                                                           |
| ------------------ | ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| `projectRoot`      | ○    | 台本と、台本がincludeするファイルを置いたフォルダーです。CLIの `--project-root` にあたります。                                 |
| `source`           |      | `projectRoot` から見た台本のパスです。フォルダーに台本が1つだけなら省略できます。                                              |
| `output`           | ○    | 書き出す `.sb3` ファイルです。書き出しは原子的に行い、失敗したときは既存のファイルを残します。                                 |
| `controlProfile`   | ○    | 台本の `controls.keymaps` にある操作プロファイル名です（例: `production`）。                                                   |
| `sprites`          |      | スプライト画像のフォルダーです。サブフォルダー1つが1スプライトになります。                                                     |
| `backdrops`        |      | 背景画像のフォルダーです。                                                                                                     |
| `bitmapResolution` |      | 追加するPNG・JPEGの解像度で、`1`（既定）か `2` です。`sprites` か `backdrops` を指定したときだけ使えます。                     |
| `baseSb3`          |      | 土台SB3のパスです。省略するとパッケージに同梱した同じ版の土台SB3を使います。                                                   |
| `replaceExisting`  |      | 土台SB3が持つ紙芝居ランタイムを置き換えるかどうかです。既定は、同梱の土台SB3なら `true`、`baseSb3` を指定したら `false` です。 |
| `channel`          |      | 作品データの保存先です。同梱のStandardベースでは `bundled`（既定）を使います。`unbundled` は単独拡張用です。                   |
| `runtimeBinding`   |      | `embedded`（既定）はランタイムを作品に入れます。`remote-cacheable` はStandardの `bundled` 専用です。                           |
| `runtimeVersion`   |      | `remote-cacheable` のときだけ指定できます。`latest-compatible`（既定）または `4.0.98` のような固定版です。                     |

`runtimeBinding` と `runtimeVersion` は4.0.97・4.0.98には含まれません。対応版でのホストの準備と
オフライン再生の条件は[実行契約とRuntime Adapter](dsl4-runtime-binding.ja.md)を参照してください。

相対パスは、プログラムを実行したときのカレントディレクトリから解決します。

### 戻り値

`Promise` で次のオブジェクトを返します。

| プロパティ     | 内容                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `outputPath`   | 書き出したSB3の絶対パスです。                                                                                                                 |
| `imageTargets` | 画像フォルダーを指定したときだけあります。`sprites`（`name`・`created`・`costumes` の配列）と `backdrops`（追加した背景名の配列）を持ちます。 |

### エラー

台本の誤り、同じ名前のコスチュームや背景、読めない画像などがあると、`Promise` が例外で失敗します。
例外の `code`（例: `K4-BUILD-VALIDATION-001`）と `message` で原因を確かめられます。
`baseSb3` を省略したのに同梱の土台SB3がない場合（このリポジトリのcheckoutで `pnpm sb3:dev-base` を実行していないとき）も失敗します。

### 細かく制御する場合

上限値、アセット配布設定、`compiled` 配布などを指定するときは、`buildDsl4Story` が内部で呼ぶ `buildDsl4RuntimeComponentFile` を直接使います。
その場合は `createDsl4ProductionSourceFrontend` で作った台本の読み込み器と、すべての上限値を自分で渡します。
同梱の土台SB3のパスは `dsl4BundledBaseSb3Path` で得られます。

## 未公開のランタイムで試す（開発者向け）

このリポジトリのcheckoutには、同梱の土台SB3がありません。checkoutのCLIで `--base` を省略するときは、先に土台SB3を書き出します。

```bash
pnpm sb3:dev-base
```

`pnpm sb3:dev-base` は `pnpm run build:lib` を実行してから、checkoutのランタイムで作った土台SB3を `dist/builder/generated/dsl4-standard-base.sb3` に書き出します。公開版と同じ場所なので、そのあとは `--base` なしで実行できます。

```bash
node bin/turbowarp-kamishibai.mjs build-dsl4 --project-root work --source story.k4.yml --sprites work/sprites --backdrops work/stage --output dist/story.sb3 --control-profile production --channel bundled
```

`node bin/turbowarp-kamishibai.mjs` はビルド済みの `dist/` を使います。`pnpm run build:lib` は `dist/` を作り直して土台SB3も消すので、ソースを変更したら `pnpm sb3:dev-base` を実行し直してください。
`--output tmp/kamishibai-dev-base.sb3` を付けると、別の場所に書き出して `--base` で指定することもできます。

## 注意点

- `build-dsl4` は、`costume:SPRITE` で宣言したassetのIDが実在するコスチューム名かどうかを検査しません。
  名前が違うと、再生開始時に「紙芝居を続けられませんでした」と表示されて止まります。ブラウザーのコンソールには `SOURCE_ASSET_NOT_FOUND` が出ます。
  ビルド後に一度TurboWarpで再生して確かめてください。
- `preview-dsl4` は画像フォルダーを起動時に1回だけ読み込みます。画像を差し替えたら、プレビューを起動し直してください。
