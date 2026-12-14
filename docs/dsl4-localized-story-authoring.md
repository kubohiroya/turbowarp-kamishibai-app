# DSL 4.0 多言語作品の作り方

紙芝居の進行、登場人物、素材一覧は共通台本に置きます。言語稿は、台詞ごとの字幕と録音の素材IDを持ちます。観客は再生設定で字幕と音声を個別に選べます。単言語作品は従来どおり、たとえば `Narrator.say: {text: "こんにちは", waitFor: advance}` と記述します。

この手順は、多言語機能を含むAppの開発版チェックアウトを前提とします。対応するランタイムでは通常起動で作品の言語を選べます。Node.js 22.18.0以降（推奨は24以降）とpnpm 11を用意し、以下のコマンドはAppリポジトリのルートで実行します。

## 1. 共通台本と言語稿を用意する

作品フォルダーを `work/` とします。相対パスは、そのパスを書いたファイルの場所から解決されます。

~~~text
work/
  story.k4.yml
  tracks/
    ja.k4.yml
    en.k4.yml
    ja/opening.k4.yml
    en/opening.k4.yml
  voices/
    ja-arrival.mp3
    en-arrival.mp3
~~~

`work/story.k4.yml` に言語稿の入口を宣言し、共通台本の発話を `lineId` で参照します。この例では、ベースSB3に `Narrator` というスプライトと、同名のコスチュームを用意します。

~~~yaml
kamishibai: '4.0'
controls:
  keymaps:
    production:
      Space: navigation.nextAction
assets:
  Narrator: costume:Narrator
  arrivalJa: {kind: sound, file: voices/ja-arrival.mp3}
  arrivalEn: {kind: sound, file: voices/en-arrival.mp3}
actors:
  Narrator: Narrator
localization:
  default: ja
  tracks:
    ja: tracks/ja.k4.yml
    en: tracks/en.k4.yml
scenes:
  opening:
    - Narrator.say: {lineId: arrival, waitFor: advance}
~~~

`work/tracks/ja.k4.yml` と `work/tracks/en.k4.yml` から台詞モジュールを取り込みます。

~~~yaml
# work/tracks/ja.k4.yml
include: ja/opening.k4.yml
~~~

~~~yaml
# work/tracks/en.k4.yml
include: en/opening.k4.yml
~~~

~~~yaml
# work/tracks/ja/opening.k4.yml
lines:
  opening:
    arrival: {subtitle: "むかしむかし、あるところに。", voiceAsset: arrivalJa}
~~~

~~~yaml
# work/tracks/en/opening.k4.yml
lines:
  opening:
    arrival: {subtitle: "Once upon a time…", voiceAsset: arrivalEn}
~~~

- 台詞は `opening/arrival` のようにシーンIDとシーン内の `lineId` の組で識別します。別のシーンで同じ `arrival` を使えます。一つのシーンの台詞を複数のモジュールに分ける場合は、同じ言語内で同じ組を二重に定義しないでください。
- 各言語稿で共通台本の全台詞IDを定義し、字幕や録音を出さない項目は `subtitle: null`、`voiceAsset: null` と明示します。波括弧内の `voiceAsset` には、共通の `assets` で定義した音声素材のIDを書きます。
- `lineId` を使う発話には送り条件やスタイルを共通台本で指定します。すべての言語で同じ文を出す発話は `text` で書けます。

## 2. 編集用SB3を作る

`standard-with-narrator.sb3` には、Standard DSL 4.0のベースをTurboWarp Plus Editorで開き、登場人物や背景を追加したSB3を指定します。元のSB3を残したまま、多言語対応ランタイムを持つ編集用・配布用のベースを作ります。ベースの出力先には新しいファイル名を使います。

~~~sh
pnpm install
pnpm build:lib

node scripts/sb3/create-localized-dsl4-base.ts standard-with-narrator.sb3 localized-authoring-base.sb3 authoring
node scripts/sb3/create-localized-dsl4-base.ts standard-with-narrator.sb3 localized-playback-base.sb3 playback

node bin/turbowarp-kamishibai.mjs validate-dsl4 --localized-story --input work/story.k4.yml

node bin/turbowarp-kamishibai.mjs build-dsl4 --localized-story \
  --base localized-authoring-base.sb3 --project-root work --source story.k4.yml \
  --control-profile production --channel bundled --replace-existing --output editable.sb3
~~~

1. TurboWarp Plus Editorの標準レイアウトを開き、URLに `twPlusYamlEditor=1` を指定します。設定をURLで指定するときは `twPlusStandardLayout=1` も使えます。
2. `editable.sb3` を開き、ステージの「組込YAML」ハットから各文書を開きます。共通台本は「台本ブロック」、言語稿は「言語稿ブロック」、取り込み先は「台詞モジュールブロック」に変換して保存します。
3. 参照の矢印を表示すると、共通台本から言語稿、言語稿の取り込みから台詞モジュールへ点線がつながります。台詞モジュールのブロックで字幕と音声素材を編集します。
4. ブロックで編集した文書を上演する前に、文書パネルで編集を原文へ反映します。SB3を保存しておくと、ブロックの状態も次回に引き継げます。

ブロック編集後にYAMLを正本に戻すには、保存したSB3を書き出します。

~~~sh
node bin/turbowarp-kamishibai.mjs export-block-dsl --localized-story \
  --input editable.sb3 --output-dir export --name my-story
~~~

`export/my-story-k4.zip` を展開すると、入口YAML、言語稿、台詞モジュールが元の相対パスで得られます。ZIPは台本の書き出し用です。再生成するときは、元の素材も同じ相対パスに置いてください。この例では展開した `my-story-k4/` に `voices/` を戻したうえで、以下の `--project-root` に指定します。

## 3. 配布用SB3とWeb版を作る

編集用SB3とは別ファイルに、配布用SB3を生成します。`compiled` は共通台本と各言語の台詞・選択肢の表示文を上演用データにまとめ、元のYAMLや台本編集ブロックを省きます。ローカル素材はSB3に同梱されます。多言語に対応していないベースでは生成時に `K4-LOCALIZATION-RUNTIME` が出ます。

~~~sh
node bin/turbowarp-kamishibai.mjs build-dsl4 --localized-story \
  --base localized-playback-base.sb3 --project-root work --source story.k4.yml \
  --control-profile production --channel bundled --replace-existing --distribution-profile compiled \
  --output distribution.sb3
~~~

TurboWarp Packagerで `distribution.sb3` を開き、出力形式に単一HTMLを選びます。HTMLから外部接続が不要な作品にするには、録音などの素材をすべてローカルファイルから組み込み、クラウド変数を無効にします。リポジトリに固定されたPackagerで同じHTMLを生成する例です。

~~~sh
node --input-type=module - <<'JS'
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {Packager, loadProject} = require('@turbowarp/packager');
const packager = new Packager();
packager.project = await loadProject(await readFile('distribution.sb3'));
packager.options.target = 'html';
packager.options.autoplay = false;
packager.options.cloudVariables.mode = 'disabled';
packager.options.bakeExtensions = false;
const web = await packager.package();
await writeFile('story.html', web.data, {flag: 'wx'});
JS
~~~

## 4. 通信を切って試写する

1. 配布用SB3をローカルで開き、Web版は生成済みのHTMLをブラウザーで開きます。初回からネットワークを使わないか確認するには、Editor本体も事前にローカルで使えるようにします。
2. タイトルメニュー右下の「設定」で、字幕と音声の初期値を確かめます。初期値は項目ごとにブラウザの優先言語順で選び、一致する言語がなければ作品の既定言語を使います。英語字幕と日本語音声、日本語字幕と英語音声を組み合わせて再生します。「なし」は字幕と音声で個別に選べます。
3. 上演中に `Esc` で再生設定を開き、片方の言語を変更して閉じます。表示中の台詞はそのまま続き、変更は次の台詞から反映されます。
4. 再生用SB3とWeb版をどちらも確認し、編集用SB3とYAML・録音の原本は別に保管します。従来の単言語作品も同じ環境で再生確認できます。

機能を切り戻す場合は、単言語の原本から多言語対応フラグを付けずに生成した、検証済みのSB3とWeb版に戻します。

## 選択肢の表示ラベルを翻訳する

共通台本では、文字を表示するアクターの `setText` にシーン内の `labelId` と書式を指定します。文字なしのボタンコスチュームと `touchInputToChangeScene` は、従来どおり分岐先と対応づけます。文字用のアクターはボタンの上に重ねられます。

```yaml
scenes:
  crossroads:
    - StairsLabel.setText: {labelId: takeStairs, style: ChoiceLabel}
    - touchInputToChangeScene:
        routes: {StairsChoice: chooseStairs}
```

言語稿または相対 `include` で取り込むモジュールに `labels` を書きます。

```yaml
labels:
  crossroads:
    takeStairs: Take the stone steps
```

ブロックでは、共通台本に「文字の登場人物をラベルIDにする」、言語稿に「シーンの表示ラベル」と「ラベル・表示文」を置きます。同じシーンとラベルIDで対応づけます。既定言語には必ず表示文を書き、ほかの言語では訳がない項目を省略できます。

表示文は再生設定の「字幕」に従います。「なし」や訳がない場合は既定言語で表示するため、分岐に必要な文言は引き続き読めます。選択待ちに設定を開いた場合は、設定を閉じたときに表示文だけが切り替わります。音声とアプリUIの言語はそれぞれの設定に従います。
