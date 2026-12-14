# 台本と画像から紙芝居SB3を作る

`scripts/build-story-sb3.ts` は、DSL 4.0の台本（YAML）、スプライトのコスチューム画像、ステージの背景画像から、TurboWarpで再生できる紙芝居SB3を作ります。

## 準備

Node.js 24以上と、このリポジトリの `packageManager` に指定されたpnpmを使い、リポジトリで `pnpm install --frozen-lockfile` を実行します。
スクリプトはビルド済みの `dist/` を使うため、`node scripts/build-story-sb3.ts` を直接実行する場合は先に `pnpm run build:lib` を実行してください。
`pnpm story:sb3` はライブラリのビルドも行います。

## 素材の置き方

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

- `sprites/` の下のフォルダ1つが1スプライトです。フォルダ名がスプライト名、画像のファイル名（拡張子を除く）がコスチューム名になります。
- `stage/` の画像はステージの背景になり、ファイル名（拡張子を除く）が背景名になります。
- 画像は `.png`・`.jpg`・`.jpeg`・`.svg` です。ファイル名の自然順（`2` が `10` より前）に並べ、最初の画像が初期コスチュームになります。
- 回転中心は画像の中心に設定します。PNG・JPEGを2倍解像度で描いた場合は `--bitmap-resolution 2` を指定します。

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
pnpm story:sb3 --story work/story.k4.yml --sprites work/sprites --backdrops work/stage --output dist/story.sb3
```

| オプション                 | 意味                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `--story FILE`             | 台本。そのフォルダーが `build-dsl4` の `--project-root` になります。                                            |
| `--sprites DIR`            | サブフォルダごとにスプライトを追加します。                                                                      |
| `--sprite NAME=DIR`        | スプライトを1つ追加します。複数回指定できます。                                                                 |
| `--backdrops DIR`          | ステージ背景を追加します。                                                                                      |
| `--base FILE`              | 紙芝居ランタイムを持つ土台SB3。省略すると、このリポジトリから現行リリースの土台を作ります（十数秒かかります）。 |
| `--bitmap-resolution 1\|2` | PNG・JPEGの解像度。既定は1です。                                                                                |
| `--save-base FILE`         | スプライトと背景を追加した土台SB3も保存します。                                                                 |
| `--output FILE`            | 出力するSB3。                                                                                                   |
| `-- ...`                   | `--` より後ろは `build-dsl4` にそのまま渡します。                                                               |

処理の流れは次のとおりです。

1. 土台SB3を用意します。
2. sb3-toolchainの `--project-assets` の仕組みで、スプライトと背景を実際のコスチュームとして追加します。
3. 台本のフォルダーを作品のルートにして `build-dsl4` を実行します。

## 注意点

- `--base` に、追加するものと同じ名前のスプライトや背景をすでに持つSB3を渡すと、組み立てに失敗します。
- `build-dsl4` は、`costume:SPRITE` で宣言したassetのIDが実在するコスチューム名かどうかを検査しません。
  名前が違うと、再生開始時に「紙芝居を続けられませんでした」と表示されて止まります。ブラウザーのコンソールには `SOURCE_ASSET_NOT_FOUND` が出ます。
  ビルド後に一度TurboWarpで再生して確かめてください。
