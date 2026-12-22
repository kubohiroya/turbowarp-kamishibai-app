# DSL 4.0：会話の文字強調と図版

台本の冒頭の `inlineStyles` に名前付きの文字スタイルを定義します。色は `#RRGGBB`、太さは `normal` または `bold` です。会話中ではスタイルの名前だけを指定し、個々の発話に設定値を書き込む必要はありません。

```yaml
inlineStyles:
  keyword: {color: '#1d4ed8', fontWeight: bold}
  important: {fontWeight: bold}
assets:
  git_snapshot:
    kind: image
    file: figures/snapshot.svg
    delivery: embedded
    loading: eager
    retention: story
scenes:
  explanation:
    - Pura.say:
        text:
          - span: {text: 保存, style: keyword}
          - はファイルに書く操作。
          - span: {text: コミット, style: keyword}
          - はGitの履歴に新しい版として記録する操作だよ。
        figure:
          asset: git_snapshot
          alt: 保存とコミットの違い
          caption: 記録の行き先
        waitFor: advance
```

この抜粋は通常の台本の役者・舞台設定と併用します。`text` の既存の文字列形式とルビ形式はそのまま使えます。強調スタイルは通常の吹き出しと会話ビューで共通です。文字送りでは強調した文字が現れる時点でその色と太さを適用します。

`figure` は説明した役者の発話に添えるSVG図版です。台本と一緒に埋め込まれた静的SVGに限定し、外部URLやスクリプトを含むSVGは認めません。画面キャプチャーなどの静的PNGをSVGの `image` 要素へ `data:image/png;base64,...` で埋め込むことは可能です（SVG全体のサイズ上限に加えて、PNGの形式と画像の寸法を検査します）。任意のdata URI、外部参照、埋め込みSVGは許可されません。通常のSVGオーバーレイ吹き出しでは本文の下、会話ビューでは発話の下にサムネイルを置きます。

- クリック・タップすると拡大図版を中央に表示します。
- Esc、図版ダイアログの外側、または「閉じる」ボタンで閉じます。
- 開閉や拡大中の操作を会話の次への入力として扱いません。
- 発話を終了すると通常の吹き出しの図版は消えます。履歴のある会話ビューでは履歴が残る間、過去の図版を再表示できます。
- 通常の時間指定による自動進行は、図版を表示しただけでは停止しません。学習者が自分のペースで図を読む場面では `waitFor: advance` を指定してください。

SVGオーバーレイを利用できないホストの従来描画へのフォールバックでは、インタラクティブなサムネイルを表示できない場合があります。
