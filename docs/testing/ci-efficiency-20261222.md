# CI の実行時間と重複作業の整理

[Issue #1129](https://github.com/kubohiroya/turbowarp-kamishibai-app/issues/1129) に関連する追加調査。基準は `85ed65e5`、作業ブランチは `chore/ci/reuse-runtime-fixtures`。

## 変更前の実測

- [通常 PR の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/51053214453) は5分55秒。Node.js 26 のテストは237.79秒で、その前に SB3 の照合と静的検査が約74秒かかっていた。
- [PR #1460 の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/51065099337) でも、Node.js 26 でテスト開始までに `verify:pr` の開始から約72秒かかり、テストは236.52秒だった。Node.js 22 では同じ2,923件が203.31秒で成功した。対応下限の検証なので両方を残す。
- [リリース PR の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/50494545400) ではライブラリを6回ビルドし、全単体テスト後にプレビュー関連の6ファイルを再度実行していた。

## 変更内容と確認条件

通常の PR と main では、Node.js 26 の単体テストを SB3 照合・静的検査と並行して実行する。バージョンを変更する PR と手動の全検証では、従来どおり全検証を実施する。必須チェック `test` は判定、検証、Node.js 22 の成功を要求し、通常時は `quick` の成功も要求する。全検証時だけ `quick` のスキップを認める。

- `pnpm verify:pr` は引き続きローカルで全項目を実行できる。GitHub の通常 PR では並列化に伴い判定ジョブとテスト用ランナーが増える。検証用とテスト用のランナーでそれぞれ依存関係のインストールとライブラリビルドが必要なので、合計ランナー使用時間は増える可能性がある。
- `pnpm verify:full` は SB3 照合時と Chromium 起動前の2回だけライブラリをビルドする。全単体テストに含まれるプレビュー6ファイルの重複実行を外す。Chromium の直列実行、サイトビルド、パッケージ検査、リリース用の検証済み Git ツリーの記録は維持する。
- 各 Vitest 実行内で最初の利用者が現在のソースからランタイムを作り、完成後のファイルを共有する。プロセスと読み込みバッファは分離したまま、ブラウザー用の共通 SB3 も同じ実行内だけ再利用する。ビルド日を指定するテストと機能を無効にしたビルドは個別に実行する。テスト終了時に一時ディレクトリを削除する。

## 比較方法

macOS、Node.js 26.7.0、Vitest 5.1.2 で `pnpm build:lib` 後に次の同じ80件を実行した。変更前は83.52秒、共有化後は51.38秒、既定設定の確認を含めた最終版は48.97秒だった（変更前から約41%短縮）。各1回の測定であり、GitHub Actions 全体の短縮率は公開後に複数回の同種の実行を比較して確認する。

```sh
pnpm exec vitest run --maxWorkers=2 test/dsl4-capability-bundle-release-contract.test.ts test/dsl4-sb3-save-format.test.ts test/title-build-metadata.test.ts test/dsl4-camera-controls-connection.test.ts test/dsl4-downloadable-release.test.ts
```

## 検証結果

- Node.js 26 と 22.23.5 で対象の単体テスト80件が成功。CI の Node.js 22.18.0 での検証は維持する。
- Chrome で対象の5ファイル26件中24件が初回成功。ソース更新待ちでタイムアウトした CLI プレビューとブラウザー側の再読み込みの2件は、個別の再実行で成功した。原因は未特定で、タイムアウト値と判定条件は変更していない。
- `actionlint`、通常・全検証の判定5通り、必須チェックの結果の組み合わせ144通りを確認した。ローカルでの全件実行と変更後の GitHub Actions での計測は行っていない。

## 切り戻し

CI の変更をまとめたコミットを revert し、ワークフロー、package.json、Vitest の設定とテストを一緒に戻す。公開済みの SB3 と npm パッケージの変更は不要。
