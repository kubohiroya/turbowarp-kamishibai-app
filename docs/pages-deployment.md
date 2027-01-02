# Pagesの公開

Pagesには現在の版だけを置きます。版ごとのファイルはPagesに残しません。
過去の版のSB3・Web再生版はGitHub Releaseに、ランタイムのJSはnpmパッケージにあります。

## Pagesに置くもの

- サイトのページ（トップ・ダウンロード・ライセンスなど）
- `downloads/`：現在の版のSB3（`kamishibai-<version>.sb3`）と、3.1・3.2の系列SB3
- `player/`：現在の版のWeb再生版
- `runtime/<version>/`：現在の版のランタイム。npmに出る前でも取得できるようにする
- `release.json`：載せている版と、SB3・ランタイムのサイズとSHA-256
- Teachable Machine・PoseNetのファイル（ランタイムが読み込む共有ファイル）

手元で全検証に通した版は、`node scripts/pages-first.ts publish`でnpmより先に載せられます。
手順は[releaseの手順](releases/README.md#pagesへ先に載せる)にあります。
先に載せなかった版は、リリースのワークフロー（`release.yml`の`site`）が載せます。
`scripts/deploy-site.ts`は、生成した`site-dist/`をそのままgh-pagesへ公開します。
生成物にないファイルは公開先からも消えます。手元から公開するときは`pnpm run deploy`を使います。
`pnpm deploy`はpnpm自身のworkspace用コマンドなので使いません。

過去の版が必要になった場合は、その版のGitHub Releaseに添付して公開します。Pagesへは戻しません。

## ランタイムの取得先

エディターは、観客向けに作品を組み立てるとき、同じ版の再生用ランタイムを取得して埋め込みます。
取得先はnpmに公開したパッケージで、jsDelivrのCDNから配信されます。

```text
https://cdn.jsdelivr.net/npm/@kubohiroya/turbowarp-kamishibai-app@<version>/dist/builder/generated/dsl4-narrative-playback-runtime-extension.js
```

npmのパッケージは公開後に変わらないため、版ごとのURLは常に同じバイト列を返します。
エディターは組み立て時に記録したSHA-256とサイズで、取得したバイト列を照合します。
編集用のランタイムは同じ場所の`dsl4-narrative-authoring-runtime-extension.js`です。

`preparePublishedDsl4PreviewProject`（開発用の再生確認）は、指定した範囲で最新の安定版を
GitHub Releaseから選び、jsDelivrのデータAPI（`data.jsdelivr.com`）が返すSHA-256とサイズで同じように照合します。
npmへの公開がまだの版は飛ばします。

4.0.81以前のエディターは、Pagesの`runtime/<version>/`から取得するURLを埋め込んでいます。
Pagesには現在の版のファイルだけを置くため、これらの版のエディターで配布用SB3を作ると、再生用ランタイムを取得できません。
組み立ては止まらず、制作用のランタイムを積んだまま配布用SB3を作ります。作品の動きは同じですが、SB3が約0.5 MB大きくなります。
4.0.82以前のエディターでは画面には何も出ず、コンソール（デバッガーを開いていればそのLogs）に警告を出すだけです。4.0.83以降のエディターは、保存した後にエラーを伝える共通のダイアログでも知らせます。
軽い配布用SB3が必要なときは、4.0.82以降のエディターを使ってください。
なお、4.0.81はPagesへの公開が完了しなかったため、`runtime/4.0.81/`は一度も公開されていません。

ブロック台本の編集用拡張（`kubohiroyakamishibaiauthoring4`）は、作品ごとのブロック定義を
同梱するため作品固有のバイト列になります。共有のURLには載せません。

## 公開後の自動検証

Pagesのビルド完了通知（`page_build`）から、`Verify the published release site`が自動起動します。
ビルド成功時だけ処理し、そのビルド開始以降に作成された同じcommitの`github-pages` deploymentの成功を最大5分待ちます。
デプロイしたcommitにある`downloads/`のSB3と`player/`のファイルを、公開URLから取得して照合します。
HTTP 200、サイズ、SHA-256の一致を検査し、反映待ちは最大3回まで再試行します。

結果はActions summaryと`pages-release-history-<run ID>`のJSON artifact（14日保持）へ保存します。
この検証はNode.jsとGitのみで動作し、アプリ全体のビルド・インストールは実行しません。

再確認はActions画面からこのworkflowを手動起動するか、
`node scripts/verify-pages-release-history.ts`を実行します。手動実行時もPages APIから
ビルド完了済みのcommitを取得します。CLIからの手動実行には、Node.js 24以上・Git・GitHub CLIが必要です。

`test/verify-pages-release-history.test.ts`で、正常系・404・サイズ/ハッシュ不一致・
CDN反映待ちと、workflowの起動条件を確認します。

## 切り戻し

この方式をrevertしても、Pagesから消えた過去の版は戻りません。
過去の版を再びPagesで配信する場合は、各版のGitHub Releaseとnpmパッケージから取り出して公開し、
URLとハッシュを照合します。
