# 機能拡張としての配布と、作品のランタイムの更新

## 目的

古い作品のSB3は、紙芝居のランタイムを`data:`のURLとして埋め込んでいます。そのため、作品を開き直しても
新しいランタイムの機能は使えません。TurboWarp Plus Editorの「機能拡張をアップグレードする」は、作品が埋め込む・
依存する機能拡張について、互換性のある最新の公開版を探し、Extension Loaderが公開先から読む形
（`remote-cacheable`）に置き換えます。このリポジトリは、その対象になる公開版を用意します。

## 配布するもの

npmパッケージの`dist/`に、`@kubohiroya/turbowarp-extension-manifest`の配布記述子の3ファイルを置きます。
`scripts/build-lib.ts`が`scripts/extension-distribution.ts`で生成します。

| ファイル                        | 内容                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `dist/extension-package.json`   | 配布記述子。拡張ID `kubohiroyakamishibai4`、パッケージ名と版、実行方式、2ファイルのSHA-256    |
| `dist/kubohiroyakamishibai4.js` | 作品が持つ合成ランタイム（`dist/extensions/kubohiroyakamishibai4/authored.js`と同じバイト列） |
| `dist/extension-manifest.json`  | ブロックAPIの一覧。作品が使うブロックが新しい版にあるかを、コードを読み込む前に確かめるため   |

ブロックAPIの一覧は、ランタイムを代替の`Scratch`に登録させ、`getInfo()`の定義から作ります。区切り・見出し・
ボタンは作品が保持するブロックではないので含めません。

`sb3-toolchain`は、公開版のtarballを圧縮時16MiB、展開後48MiBまでしか読みません。`pnpm pack:smoke`は
この上限を超えると失敗します。

## 互換性の約束

記述子の版はnpmの`package.json`の`version`そのものです（`assertDistributionPackage`が照合します）。
Editorは、作品にある版と同じメジャー版の最新の安定版（semverの`^`）を互換とみなします。

- 保存済みの作品を新しいランタイムで読めなくなる変更は、メジャー版を上げます。DSLの`kamishibai: '4.0'`は
  そのまま残し、旧い書き方は読み替えて警告します（例：`stableId`を`anchor`として読む）。
- `test/dsl4-extension-distribution.test.ts`は、4.0.35のリリースが保存した`extensionStorage`を今の
  ランタイムの読み込み処理が受け付けること、その作品が使うブロックがAPIの一覧にあることを確かめます。

## 埋め込まれた古いランタイムの出どころ

リリースのSB3は、ビルド時に作品情報を書き込むため、埋め込まれたランタイムはnpmの公開ファイルとバイト単位では
一致しません。ハッシュで出どころは証明できないので、Editorは埋め込みコードの先頭の申告（`// ID:`、
`// Version:`、`// Package:`）を公開元の候補として示し、利用者の確認を得てから最新版に置き換えます。
置き換え後のコードはハッシュを照合した公開版で、Extension Loaderが読み込む前にもう一度承認を求めます。
