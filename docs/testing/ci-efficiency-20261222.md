# CI の実行時間と重複作業の整理

[Issue #1129](https://github.com/kubohiroya/turbowarp-kamishibai-app/issues/1129) に関連する追加調査。基準は `85ed65e5`、作業ブランチは `chore/ci/reuse-runtime-fixtures`。

## 変更前の実測

- [通常 PR の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/51053214453) は5分55秒。Node.js 26 のテストは237.79秒で、その前に SB3 の照合と静的検査が約74秒かかっていた。
- [PR #1460 の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/51065099337) は6分5秒。Node.js 26 のテストは236.52秒、Node.js 22 では同じ2,923件が203.31秒で成功した。
- [リリース PR の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/50494545400) ではライブラリを6回ビルドし、全単体テスト後にプレビュー関連の6ファイルを再度実行していた。

## 変更内容と確認条件

[PR #1461 の初回 CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/51070284198) はランタイム共有と並列化で4分15秒、ジョブ実行時間の合計は8分10秒だった。Node.js 26 の単体テスト用ジョブは2分44秒で、22より64秒早く終了した。通常 PR ではこの重複を省き、ランナーの使用時間を減らす。

| 実行契機                                      | Node.js 22.18.0                   | Node.js 26                              |
| --------------------------------------------- | --------------------------------- | --------------------------------------- |
| 通常 PR                                       | CLI 動作確認と単体テスト（quick） | SB3 照合、ESLint、Prettier、型検査      |
| バージョンを変更するリリース PR、手動の全検証 | 同上                              | 全検証（全単体テスト、Chromium を含む） |
| 通常の手動実行                                | 同上                              | 通常 PR の検査と単体テスト（quick）     |
| main への push                                | 実行しない                        | 通常 PR の検査と単体テスト（quick）     |

必須チェック `test` は常に `verify` の成功を要求する。`node22` は main への push 時のみスキップし、PR と手動実行では成功を要求する。main への直接 push も同じ扱いになるため、PR を経由しなかった場合は手動実行で Node.js 22 の互換性を確認できる。

[PR #1461 のマージ後の CI](https://github.com/kubohiroya/turbowarp-kamishibai-app/actions/runs/51073997721) は全体で3分40秒、ジョブ実行時間の合計は6分35秒だった。並行して動いた `node22` の3分8秒を省く目的は、ランナーの使用時間を減らすことにある。

- `pnpm verify:pr` は引き続きローカルで静的検査、SB3 照合、単体テストを実行する。CI の Node.js 26 では `verify:pr:checks` と単体テストを分け、必要な場合だけ同じビルドを使ってテストを実行する。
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
- `actionlint` と実行契機・比較元の取得失敗を含む6通りの分岐を確認した。必須チェックはイベントと参照先の5通りに対し、2ジョブの成功・失敗・中断・スキップの組み合わせを計80通り確認した。

## 切り戻し

main への push で両バージョンのテストを復元する場合は、`node22` の実行条件と `test` のスキップ判定を一緒に戻す。通常 PR で両バージョンのテストを復元する場合は、Node.js 26 の単体テストの実行条件からイベント名の制限を外し、全検証以外で実行する。公開済みの SB3 と npm パッケージの変更は不要。
