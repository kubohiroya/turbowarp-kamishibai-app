# 画像フォルダーから紙芝居SB3を作る

`build-dsl4` に画像フォルダーを渡すと、DSL 4.0の台本（YAML）、スプライトのコスチューム画像、ステージの背景画像から、TurboWarpで再生できる紙芝居SB3を1回のコマンドで作れます。
スプライトや背景を、あらかじめTurboWarpで土台SB3に用意しておく必要はありません。

## 必要なもの

| もの                          | 内容                                                                                                                             |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 土台SB3（`--base`）           | 紙芝居ランタイムを持つSB3です。GitHub Releasesまたはダウンロードページで公開している `kamishibai-4.0.x.sb3` をそのまま使います。 |
| 台本（`--source`）            | DSL 4.0のYAMLです。置いたフォルダーを `--project-root` に指定します。                                                            |
| スプライト画像（`--sprites`） | フォルダーです。中のサブフォルダー1つが1スプライトになります。                                                                   |
| 背景画像（`--backdrops`）     | フォルダーです。中の画像がステージの背景になります。                                                                             |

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

`build-dsl4` と `preview-dsl4` の `--sprites`・`--backdrops`・`--bitmap-resolution` は、4.0.93の次に公開するCLIから使えます。それまでは下の「未公開のランタイムで試す」の手順で、このリポジトリのCLIを使ってください。

```bash
pnpm exec turbowarp-kamishibai build-dsl4 --base kamishibai-4.0.93.sb3 --project-root work --source story.k4.yml --sprites work/sprites --backdrops work/stage --output dist/story.sb3 --control-profile production --channel bundled
```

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
pnpm exec turbowarp-kamishibai preview-dsl4 --watch --base kamishibai-4.0.93.sb3 --project-root work --source story.k4.yml --sprites work/sprites --backdrops work/stage --control-profile production --channel bundled
```

## 未公開のランタイムで試す（開発者向け）

このリポジトリで変更した、まだ公開していないランタイムで試す場合は、公開版の代わりにcheckoutから土台SB3を書き出します。

```bash
pnpm sb3:dev-base --output tmp/kamishibai-dev-base.sb3
```

```bash
node bin/turbowarp-kamishibai.mjs build-dsl4 --base tmp/kamishibai-dev-base.sb3 --project-root work --source story.k4.yml --sprites work/sprites --backdrops work/stage --output dist/story.sb3 --control-profile production --channel bundled
```

`node bin/turbowarp-kamishibai.mjs` はビルド済みの `dist/` を使います。ソースを変更したら先に `pnpm run build:lib` を実行してください（`pnpm sb3:dev-base` はこれも行います）。

## 注意点

- `build-dsl4` は、`costume:SPRITE` で宣言したassetのIDが実在するコスチューム名かどうかを検査しません。
  名前が違うと、再生開始時に「紙芝居を続けられませんでした」と表示されて止まります。ブラウザーのコンソールには `SOURCE_ASSET_NOT_FOUND` が出ます。
  ビルド後に一度TurboWarpで再生して確かめてください。
- `preview-dsl4` は画像フォルダーを起動時に1回だけ読み込みます。画像を差し替えたら、プレビューを起動し直してください。
