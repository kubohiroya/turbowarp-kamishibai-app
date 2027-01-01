# 作品リポジトリ向け API `/work-sb3`

紙芝居の作品を管理するリポジトリが、配布する SB3 を仕上げるときに使う API です。App のブロックの並べ方や台本の持ち方に依存する処理だけを置いています。Web 版や公開ページを作る処理は含みません。

`@kubohiroya/turbowarp-kamishibai-app/work-sb3` から、Node.js のビルドスクリプトで読み込みます。App の `dist/` の中のファイルを直接読み込む必要はありません。

## 最初からブロック表示で開く SB3 にする

`showScriptAsBlocks(archive, options?)` は、`build-dsl4 --embedded-source-documents` で作った SB3 を受け取り、すべての文書をブロック表示にした SB3 を返します。エディターで「ブロック表示」を選ぶのと同じ変換です。

```ts
import {readFile, writeFile} from 'node:fs/promises';
import {showScriptAsBlocks} from '@kubohiroya/turbowarp-kamishibai-app/work-sb3';

await writeFile('dist/work.sb3', await showScriptAsBlocks(await readFile('build/work.sb3')));
```

- 文書が1つの作品にも、複数の作品にも使えます。
- 上演に使う YAML は変わりません。ブロックから読み戻した内容が YAML と一致しないときは、エラーになります。
- エディターのブロック表示が扱えない台本は、ここでもエラーになります。たとえば、値と同じ行の後ろに書いたコメントは、独立した行に移してください。
- 渡すのは YAML 表示の SB3 です。すでにブロック表示のものは対象にしていません。
- 作品に固有の検査は `verify` に渡します。例外を投げると変換を中止します。渡されたプロジェクトを書き換えても、結果には反映されません。

`assertShownAsBlocks(project)` は、できあがった SB3 の `project.json` を調べ、ブロック表示で開かない文書があればエラーにします。`showScriptAsBlocks` は内部でこの検査をしています。配布する SB3 を別に確かめるときに使います。

## 設定の隣に台本を並べる

ブロックの整列をすると、「紙芝居の設定」ハットと、その文書の台本が離れることがあります。`placeSettingsHats` は、App が設定ハットを作るときと同じ規則で、台本を設定の隣へ戻します。設定が12行までなら下に、それより多ければ780右に置きます。

```ts
import {estimateSize, placeSettingsHats} from '@kubohiroya/turbowarp-kamishibai-app/work-sb3';

const {blocks} = stage;
const places = placeSettingsHats(
  blocks,
  (id) => estimateSize(blocks, id),
  (id) => ({x: blocks[id].x, y: blocks[id].y}),
);
for (const [id, point] of Object.entries(places ?? {})) Object.assign(blocks[id], point);
```

- 2番目の引数は、台本の大きさを返す関数です。エディターで測った値があれば、それを返します。なければ `estimateSize` で見積もります。
- 3番目の引数は、整列した後の位置を返す関数です。列の分け方と順番は、この位置から決めます。
- 設定ハットがなければ `undefined` を返します。
- 変えるのはブロックの位置だけです。コメントは動かしません。

| 指定                                       | 既定値 | 変えるとき                                                                              |
| ------------------------------------------ | ------ | --------------------------------------------------------------------------------------- |
| `placeSettingsHats` の4番目の `columnGap`  | 96     | 英語のエディターで測った大きさを使い、ラベルが長い日本語で列が重なるとき（手児奈は192） |
| `estimateSize` の3番目の `inputLabelWidth` | 40     | 登場人物を出すブロックのように、ラベル付きの入力欄が多く、幅が足りないとき（灯台は60）  |

値を変えると SB3 の中の配置が変わります。公開済みの作品で同じ結果を保つときは、その作品が使ってきた値を指定してください。

整列した後の SB3 をそのまま渡すなら、`placeSettingsHatsInSb3(archive, options?)` を使います。`estimateSize` の見積もりで配置し、書き直した SB3 を返します。指定できる値は上の表と同じです。設定ハットがなければ、受け取った SB3 の中身を変えません。Stage にコメントがあると、台本と一緒に動かせないのでエラーになります。

## ブロックで編集する SB3 を作る

`author-block-dsl` が作った SB3 を、作者がエディターで開いて編集できる形に仕上げます。

```ts
import {
  assertStoryBlocks,
  attachDocumentSettings,
  embedBlockDocuments,
  installStoryAssets,
  simplifyBlocks,
} from '@kubohiroya/turbowarp-kamishibai-app/work-sb3';

const simplified = await simplifyBlocks(authored, {assetRoot: storyDirectory});
const withAssets = await installStoryAssets(attachDocumentSettings(simplified.archive), story);
const editable = await embedBlockDocuments(withAssets, {entryFile: 'work.k4.yml'});
await assertStoryBlocks(editable, sourceText, {storyDirectory});
```

`authored` は `author-block-dsl` の結果、`story` は同じ台本から `build-dsl4` で作った SB3 です。

| 関数                     | 働き                                                                                                           | 要らないとき                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `simplifyBlocks`         | 画像と音のファイルを、プロジェクト自身のコスチューム・背景・音へ移し、App が自分で補う宣言を省く               | 宣言をそのまま見せたいとき                    |
| `attachDocumentSettings` | 分割した台本の設定を、それぞれの文書に戻す。戻さないと、すべてが最初の文書に集まる                             | 台本が1つのファイルだけのとき                 |
| `installStoryAssets`     | `author-block-dsl` が書かない素材のファイルを、`build-dsl4` の結果から移す                                     | 土台にした SB3 が、すでに台本の素材を持つとき |
| `embedBlockDocuments`    | 作者が開く形（名前の付いた文書をブロックで表示する形）にする                                                   |                                               |
| `assertStoryBlocks`      | ブロックを読み戻し、元の台本と同じ動作・同じ素材になることを確かめる。つながっていない定義があればエラーにする |                                               |

- どの関数も、受け取ったバイト列を変えずに、新しいバイト列を返します。同じ入力からは同じ結果になります。
- `simplifyBlocks` は、宣言を1つ省くたびに台本を読み直し、動作が変わるものは残します。最後に全体をもう一度比べ、違いがあればエラーにします。戻り値の `materialized` は移した素材の数、`omitted` は省いた宣言の数です。
- 分割した台本では、シーンだけの文書と、素材の定義だけの文書を扱えます。
- 「この部分を使う」で一部を止めた台本は、`simplifyBlocks` では扱えません。文書ごと止めたシーンは、そのまま残します。
- この App で作っていない SB3 は、`simplifyBlocks` では変わりません。

`assertEmbeddedDocuments(project)` は、`project.json` の文書の並び方だけを調べます。根が Stage に1つだけあること、各文書の設定と登場人物がその文書の設定ハットの下にあること、古い形のブロックが残っていないことを確かめます。`embedBlockDocuments` と `assertStoryBlocks` は内部でこの検査をしています。

## 台本を読む・比べる

- `composeStorySource(source, documents, project?)` は、`include` で分けた台本を1つにまとめます。`documents` には、ファイルを置いたディレクトリか、`{entryPath, files}` を渡します。`include` がなければ、受け取った文字列をそのまま返します。
- `readExportedStory(output, project?)` は、`export-block-dsl --format json` の出力を受け取り、書き出された台本を読みます。1ファイルでも ZIP でも使えます。
- `describeStory(source, archive, assetRoot)` は、台本の動作を比較用の文字列にします。素材は名前ではなく中身で表します。2つの結果が等しければ、宣言の書き方が違っても同じ動作です。

## 終わりから表紙へ戻る

`installReturnToTitle(archive)` は、台本が `kamishibaiReturnToTitle` を送ったときに表紙を出すスクリプトを、App の土台の SB3 に足します。起動時に表紙を出しているのと同じ命令を使います。すでに入っていれば、受け取ったものをそのまま返します。
