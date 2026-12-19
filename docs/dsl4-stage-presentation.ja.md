# Plus Editor でステージと会話の表示を指定する

台本の先頭で `kamishibai` と同じ階層に次の設定を追加し、SB3 を生成します。ここでは `actors` に `Pura` と `Moko` を登録済みとします。

```yaml
stage:
  width: 480
  height: 360
  mode: short
  fit: contain

presentation:
  layout: chat
  history: true
  chatTitle: プラとモコ
  speakers:
    Pura: {name: プラ, side: left}
    Moko: {name: モコ, side: right}
```

- `stage` だけでも指定できます。基準寸法は各 1〜4096 の整数、既定値は 480 × 360 です。場面に書く `- stage: board` は従来どおり背景を切り替えます。
- `mode` は `fixed`（既定）、`short`（短辺固定）、`width`（幅固定）、`height`（高さ固定）、`expand`（基準範囲を含むように拡張）から選びます。上の例では表示領域が 16:9 なら 640 × 360、9:16 なら 360 × 640 です。
- `fit` は `contain`（既定）、`cover`、`stretch`、背景の `backdrop` は `original`（既定）、`contain`、`cover`、`repeat` から選びます。
- `presentation.layout: chat` は固定サイズでも使えます。現在の発言だけを見せるには `history: false` を指定します。通常の紙芝居に戻すには `layout: stage` を指定します。
- `speakers` のキーには登場人物の ID を書きます。省略すると全登場人物を使います。表示名は既定で ID、左右は宣言順に左から交互、顔画像は現在の PNG 衣装です。`chatTitle` を省略すると表示名を並べます。

生成時にステージのコメント内の `_twconfig_` に基準寸法（`width` と `height`）と `plusStage` を保存します。会話用の `plusPresentation` には表示方法と、話者ごとの `target`、`name`、`side` を含めます。指定のない設定や既存の他のオプションは維持します。編集用の台本にも指定が残ります。

Plus Editor でステージ設定を変更して保存すると、その SB3 を開いたときは保存した変更を使います。台本から再生成するときは台本の明示指定を使うので、変更を引き継ぐには YAML も更新してください。表示中の端末寸法、プレビュー、会話履歴は保存しません。
