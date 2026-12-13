# タイトルメニューを省略して作品を開始する

検索講座のように台本と再生画面を並べる作品では、`PROJECT_LOADED` の後に最初の会話を直接再生する。通常の紙芝居の起動方法は維持する。

対象は `application.mode: "story"` の作品で、ランタイムの保存データに `application.startup: "story"` を明示した場合に限る。bundled の保存場所は `extensionStorage.kubohiroyakamishibai4.components.kubohiroyakamishibairuntime4.application`。unbundled にも同じ設定を用いる。設定がない場合、`"title"`、不正値、メニュー作品は従来のタイトル表示になる。

ブロック `startStory`（「タイトルメニューを省略して紙芝居を始める」）は、メニューを経由せず台本を最初から再生する。講座の緑の旗の下にはこのブロックを置く。既存の `showTitle`、`closeTitle` は変更しない。

自動開始は読み込みイベントの呼出し元が終了し、エディタのシリアライズ保護が解除されてから行う。読み込み世代が変わった場合や停止された場合は、古い開始要求を破棄する。読み込み失敗では `PROJECT_LOADED` が来ないため開始しない。

依存順は、Appの対応ランタイムを生成 → 教材のSB3を生成 → Editorでヘッドレス検証。ビルドしたランタイムは `direct-story-start-v1` の能力表示を持つ。対応前のランタイムへ起動命令を渡して動いたように扱わないよう、教材ビルド側でこの表示を確認する。

セリフの `waitFor: advance` だけをキーで進める作品は、`controls.keymaps.production: {}` を指定できる。空のキー割り当てでもセリフの入力待ちはクリックやSpaceで進む。`navigation.nextAction` を割り当てず、実操作の `broadcastMessageAndWait` をSpaceで飛ばさない。DSL本体と編集用スキーマの双方で空の割り当てを許可する。

標準のsay・thinkスタイルには、入力待ちを示す「▼」を設定する。Bubbleの既存 `continueIndicator` を使い、0.5秒ごとに濃淡の2枚を切り替える。画像は作品のAsset Managerセッションが所有し、ユーザの台本やスプライトへ補助処理を追加しない。全文表示後の `awaiting-continue` のときに表示し、会話終了・停止ではBubbleと一緒に片付ける。独自スタイルで指定した画像と設定はそのまま渡す。

SVGの吹き出しにも同じAsset Managerの画像取得口を明示して渡す。ステージのクリックはランタイムホストの `attachStagePointer` へ接続する。これにより、台本の編集欄や検索欄のクリックでは会話を進めず、ステージのクリックとSpaceでセリフを進められる。

受け入れ条件：設定なしでタイトル画面を維持すること、設定ありでタイトル操作なしに最初のセリフを表示すること、緑の旗で同じ動作を再開始できること、台本の編集・保存・再読込を妨げないこと、実操作の待機がSpaceでは完了しないこと。単体検証は `pnpm exec vitest run test/dsl4-project-startup.test.ts`、実再生と保存は検索講座の `test/keyword-search.browser.mjs` で確認する。

切り戻しは `application.startup` を削除し、緑の旗の `startStory` を元の `showTitle` に戻す。既存作品の台本と編集内容は保持する。

App 4.0.91に含める。4.0.87の画像取得口・ステージクリックの接続を保持し、通常のランタイム生成と正式版の全検証を行う。教材は公開済みのApp版と対応するSB3のハッシュを固定して再生成する。

講座は `controls.keymaps.production` の `Space` と四つの矢印キーに `null` を指定し、標準の再生・一時停止や場面移動を無効にします。Spaceとステージクリックは吹き出しの会話送りに使い、実操作待ちは対象の操作だけで完了します。
