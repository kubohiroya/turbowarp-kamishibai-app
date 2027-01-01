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
