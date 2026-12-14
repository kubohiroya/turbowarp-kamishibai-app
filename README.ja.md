# TurboWarp紙芝居

[English](README.md) | 日本語

**ポーズで物語に参加する、AIインタラクティブ紙芝居**

TurboWarp紙芝居は、カメラの前で取ったポーズをきっかけに、登場人物、背景、音声、セリフ、分岐を進める参加型の紙芝居システムです。ポーズ認識にはTeachable Machine、作品の編集と実行にはTurboWarpを使い、台本とアセットからWeb／SB3形式の作品を作れます。

<img src="site/turbowarp-plus-icon.svg" width="24" height="24" alt="TurboWarp Plus" align="top"> TurboWarp紙芝居は、[TurboWarp Plus](https://kubohiroya.github.io/turbowarp-plus-packages/)ファミリーのプロジェクトの一つです。TurboWarp Plusは、[TurboWarp](https://turbowarp.org/)に機能を足す拡張・ツールチェーン・アプリケーション・ドキュメントサイト群で、ファミリーのパッケージは[TurboWarp Plusダッシュボード](https://kubohiroya.github.io/turbowarp-plus-packages/)で確認できます。TurboWarp紙芝居とTurboWarp PlusはTurboWarpを基盤とする独立したプロジェクトであり、TurboWarpプロジェクトおよびScratch財団の公式プロジェクトではありません。

このリポジトリでは、紙芝居ランタイム、DSL、CLI／JavaScript API、配布用SB3、公開サイトを開発しています。操作方法、作者ガイド、コマンドリファレンス、トラブルシューティング、移行ノートの正本は[ドキュメントサイト](https://kubohiroya.github.io/turbowarp-kamishibai-docs/)です。

![カメラ映像の上に浦島太郎とカメを重ね、ポーズ認識で紙芝居を進めている画面](site/images/image01.png)

[公式サイト](https://kubohiroya.github.io/turbowarp-kamishibai-app/) · [Web版を体験する](https://sqs.prof.cuc.ac.jp/kamishibai/) · [SB3をダウンロードする](https://kubohiroya.github.io/turbowarp-kamishibai-app/downloads/) · [作り方を読む](https://kubohiroya.github.io/turbowarp-kamishibai-docs/) · [サンプルを見る](https://kubohiroya.github.io/turbowarp-kamishibai-samples/)

## このプロジェクトでできること

- 参加者のポーズ、キー入力、画面タッチで物語を進める
- YAMLまたは3.1／3.2テキストDSLで、シーン、分岐、セリフ、動き、音声、ポーズ認識を記述する
- TurboWarp上で台本をプレビューし、配布できる自己完結SB3を作る
- CLIで検証、live preview、SB3生成、旧DSL変換、アセット配布を自動化する
- DSL 4.0のcore actionをTurboWarpブロックまたはJavaScript APIから呼び出す

## どの版を使うか

|                      | 3.2.3                                | 4.0.93                                 |
| -------------------- | ------------------------------------ | -------------------------------------- |
| 状態                 | 既存3.1／3.2作品向け安定版           | [4.0公開状況][current-release]         |
| 向いている用途       | 体験会、安定運用、既存の3.1／3.2作品 | YAML台本、ブラウザ制作、CLI／API       |
| 台本                 | 3.1／3.2テキストDSL                  | DSL 4.0 YAML                           |
| 入手先               | [ダウンロードページ][downloads]      | [ダウンロードページ][downloads]（SB3） |
| 変更時に確認する文書 | [公開ドキュメント][docs]             | [4.0公開状況][current-release]         |

4.0.93はYAML制作フローと4.0 APIの凍結済みビルドです。[公開状況][current-release]を確認するか、ダウンロードページの公開済みビルドを使用してください。既存の3.1／3.2作品には引き続き3.2.3を使えます。公開済みの3.1／3.2作品は、4.0へ移行しなくても引き続き利用できます。

## まず体験する

ブラウザですぐ試す場合は、[公開中のWeb版](https://sqs.prof.cuc.ac.jp/kamishibai/)または[「浦島太郎」の作品ページ](https://kubohiroya.github.io/turbowarp-kamishibai-samples-urashima/)からWeb版を開きます。カメラの利用を許可し、画面の案内に従ってポーズを取ってください。

作品ファイルをTurboWarpで開く場合は、[ダウンロードページ][downloads]から使用する系列のSB3を取得します。体験会で使う資料は[ワークショップ一覧](https://kubohiroya.github.io/turbowarp-kamishibai-docs/workshops/)から選べます。

## 制作を始める

### 安定した体験会には3.2を使う

イベントや既存の3.1／3.2作品には3.2.3を使います。3.2 SB3をダウンロードして[TurboWarp-Plus-Editor](https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=ja)で開き、従来のテキストDSLと体験会の流れは[公開ドキュメント][docs]に従ってください。

### YAML projectには4.0を使う

4.0.93では、文字サイズを保ったまま独白の雲形ふきだしの余白を縮めました（[4.0.93のリリースノート][stable4]）。4.0.92の一時停止中の▼点滅停止と、Escメニューの5項目・キー操作の統一も引き継ぎます。4.0.91では、作品を開いたときにタイトルメニューを省略して会話を始められるようにし、吹き出しの標準の送り合図「▼」を表示します（[4.0.91のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.91.md)）。4.0.88では、Esc設定にスペース既定の「再生・一時停止」キーを追加し、右矢印・ステージ右端のダブルクリックで進めても再生状態を維持します。一時停止中は続きマークの点滅を止めます。任意のポーズ反復認識は有効化フラグなしで利用できます（[4.0.88の変更](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.88.md)）。[4.0.87のシーン移動時の表示リセットと物語の両端で停止する修正](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.87.md)も引き継ぎます。4.0.86では、タイトル画面に台本のライセンスを表示し、作品ごとの素材クレジットを開けます（[4.0.86のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.86.md)）。4.0.85では、BGMループ、舞台上の選択肢、暗転・明転、5種類の字幕形式、素材クレジットと終演表示を台本から指定できます。[4.0.85のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.85.md)。4.0.83では、配布用SB3を作るときに再生用ランタイムを取得できなかった場合、エラーを伝える共通のダイアログで知らせます。配布用SB3は制作用のランタイムを積んだまま保存され、動きは同じですがファイルが大きくなります（[4.0.83のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.83.md)）。 4.0.82では、作品を組み立てるときに取得する再生用ランタイムの取得先を、GitHub PagesからjsDelivr経由のnpmパッケージに変えました。Pagesには現在の版だけを置き、過去の版のSB3はGitHub Releaseから入手できます（[4.0.82のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.82.md)）。 4.0.81では、ブロック台本の作品で「紙芝居を始める」を押してから再生が始まるまでの待ち時間を短くし、準備中はボタンに「準備しています…」と待機カーソルを表示します（[4.0.81のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.81.md)）。 4.0.80では、ナレーションを含む台本でも命令の編集ダイアログからプレビューを再生できます。「Narration requires the dsl4Narration feature flag」で止まらなくなりました（[4.0.80のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.80.md)）。 4.0.79ではTeachable Machine 4.5.0を同梱し、再生中の設定に「認識に使う映像」を追加しました。左右反転していない映像で学習したモデルの作品では、カメラの映像をそのまま認識に渡せます。プレビューと骨格表示は変わりません（[4.0.79のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.79.md)）。 4.0.78では、再生位置を移動した後の一時停止アイコンを舞台中央に統一し、舞台をクリック・タップして再開できるようにしました。移動中にBGMが切り替わるときは先に前の曲を止めます（[4.0.78のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.78.md)）。 4.0.77では、セリフや字幕ごとに前後へ移動し、一時停止中の送りで再生を再開します。通知には移動先の本文を表示します（[4.0.77のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.77.md)）。 4.0.76では、話者のいない地の文を表示するナレーション命令と専用ブロックを標準で使えます（[4.0.76のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.76.md)）。4.0.75では、吹き出しの本文の下に続きマーク用の余白を確保します（[4.0.75のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.75.md)）。4.0.74では、起動画面の「×」を外し、メニューに戻る「アプリ情報」の「×」を残します（[4.0.74のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.74.md)）。4.0.73では、日本語の起動画面とアプリ情報画面で、アプリと台本のライセンス案内をそれぞれ1行に収めます（[4.0.73のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.73.md)）。4.0.72では、日英ともにアプリ名のすぐ下にバージョン番号を表示し、緑の旗を押したときに台本の準備より先にタイトル背景に戻します（[4.0.72のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.72.md)）。4.0.71では、前のアクションに戻るときにアクターの衣装も復元し、引数付き命令マクロを明示的に有効化して使えます（[4.0.71のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.71.md)）。4.0.69ではTeachable Machine 4.4.3を同梱し、カメラ映像の縦横が変わったときに骨格表示が追従します（[4.0.69のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.69.md)）。4.0.68では、英語版の起動画面でアプリ名のすぐ下にバージョン番号とビルド日を表示します（[4.0.68のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.68.md)）。4.0.67では、文字送り中も吹き出しのセリフの左端を固定します（[4.0.67のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.67.md)）。4.0.66では、TurboWarp Plus Editorの別ウィンドウで再生中にステージを再クリックしても、実行表示が維持されます（[4.0.66のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.66.md)）。4.0.65では、PCで作品を再生中にステージを右クリックすると、Escapeキーと同じ設定を開けます（[4.0.65のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.65.md)）。4.0.64では、ステージを回転させるホストがポーズ用カメラの映像を同じ座標に合わせられます（[4.0.64のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.64.md)）。4.0.63では、英語版の起動画面でライセンスの説明をそれぞれ1行に収め、所属と作者名・連絡先を別々の行に表示します（[4.0.63のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.63.md)）。4.0.62では、モーションセンサー付き端末を再生中に振ると、Escapeキーと同じように設定を開けます（[4.0.62のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.62.md)）。4.0.61では再生画面の左端・右端・上端・下端をダブルタップすると、対応する矢印キーを押したときと同じ操作ができます（[4.0.61のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.61.md)）。4.0.60ではYAMLから台本ブロックへの単体変換を高速化し、進捗を表示します。対応するDocument Editorではプロジェクト内の一括変換もできます（[4.0.60のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.60.md)）。4.0.59では作品の再生完了後も設定を変更でき、BGMと効果音の設定を常に使えます（[4.0.59のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.59.md)）。4.0.58では再生中の進行操作に矢印キーを既定で割り当てます。台本でキーの変更や無効化ができます（[4.0.58のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.58.md)）。4.0.57では、再生中にEscキーで開く設定の左下に「タイトルに戻る」を追加しました（[4.0.57のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.57.md)）。4.0.56では、起動画面に作品タイトル、サブタイトル、作者名を表示できます。作品タイトルの文字サイズは表示幅に合わせて調整します（[4.0.56のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.56.md)）。4.0.54では、ブロック台本で書式付きの数値と真偽値を二つの新しいレポーターで組み立てられるようにし、「台本の変数を〜にする」ブロックで式を書けるようにします（[4.0.54のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.54.md)）。4.0.53では、機能拡張の確認ダイアログで Runtime アイコンを見えるようにし、選択肢に制限時間と表示ラベルを指定できるようにしました（[4.0.53のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.53.md)）。4.0.52では、素材ブロックの「JSONを編集」で認識モデルをプレビューするとき、「カメラを開始」でTeachable Machineのランタイムを読み込んでから認識するようにし、「プレビューを開始・継続できませんでした。」で止まる問題を直します。`choice`の各optionの行き先の場面へ、TurboWarp Plus Editorが参照の矢印を描けるようにし、`setVariable`の値を式で書けるようにもします（[4.0.52のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.52.md)）。4.0.51では、`choice`の各optionに、選ばれたときの変数更新（`variables`）を書けるようにします。更新は`choice`の完了と同時にcommitされ、取り消し・失敗した`choice`では何も変わりません（[4.0.51のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.51.md)）。4.0.50では、公開したStandard作品で、多言語のラベルの有無にかかわらず登場人物をクリック／タップして選べるようにし、舞台のクリック／タップでセリフを送れるようにし、Bubbleのセリフ欄に顔画像と送り合図を表示します（[4.0.50のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.50.md)）。4.0.49は、同梱するCamera Source 0.25.1とAsset Cache 0.10.1へ更新した版です（[4.0.49のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.49.md)）。4.0.48では、タッチで選べる登場人物の上にマウスカーソルを重ねたときだけ、カーソルを指の形（pointer）に変えます。これまではタッチを待つあいだ舞台全体が指の形でした（[4.0.48のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.48.md)）。4.0.47では、「この部分を使う」で取り込み（include）を囲めるようにし、真偽値の台本定数（`constants`）でその区間とシーン内の区間をまとめて切り替えられるようにしました。完了したシーンの視聴順をセーブデータにも保存し、巻き戻しで前回までに見たシーンへ戻れます（[4.0.47のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.47.md)）。4.0.46は、シーンや登場人物のブロックの左端アイコンから編集画面を開いたとき、大きな作品でブラウザが応答しなくなる問題を修正します。修正は編集用SB3に組み込まれるため、対象の作品は対応版のランタイムで開き直します。[4.0.46のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.46.md)。4.0.45では、キー・タッチ・ポーズを同時に待ち、最初に選ばれた選択肢の場面へ移る `choice` を追加しました。どの選択肢にもキーかタッチが必要なため、カメラがなくても必ず選べます。[4.0.45のリリースノート](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.45.md)。4.0.44では、タイトルメニュー右下の「設定」で作品の字幕と音声を個別に選べます。初期値はブラウザの優先言語に従います。4.0.44のリリースノートに、多言語台本の作り方、選択肢ラベルの翻訳、視聴済みシーンの扱いをまとめています。 4.0.40候補では、作品の中からセーブとロードができるようにしました。セーブデータがあると、タイトルに「最初から再生」と「セーブデータ一覧」が出ます。一覧には保存した日時・シーン名・そのときの画面が並び、選んだセーブデータの場面から再生したり削除したりできます。再生中はEscキーで開く設定の「セーブデータ一覧」から、今の場面の保存、一覧からの再生・削除、再生の終了ができます。Escキーで開く設定では、BGM・効果音の音量と、アクションやシーンを進める・戻すキーの割り当ても変えられます。戻る操作（`history.*`）を使う作品も、公開版で再生できるようになりました。4.0.39では、`broadcastMessageAndWait`に`saveSafe: true`を付けて、そのmessageで動くScratchのscriptがセーブポイントで戻すべき状態を残さないと作者が宣言できるようにしました。宣言したbroadcastの後でもセーブでき、復元ではmessageを送り直しません。宣言のないbroadcastとcustom actionを履歴に持つセーブは引き続き拒否します。4.0.38ではセーブポイントから戻せるものを増やしました。BGM（保存時の音量で最初から鳴らし直す）、場面の音声（保存時の再生位置から）、俳優に表示したtext、コスチュームのloop（最初の段から）を保存して復元します。これらのactionの後でもセーブでき、復元時にはそれまで鳴っていたBGMも止めます。Scratchへのメッセージとcustom actionを履歴に持つセーブは引き続き拒否します。4.0.37では、「台本を開く」が出ない再生用のメニューで「もう一度」を中央に置きました。4.0.36では、「登場人物をアニメーションさせる」ブロックの指定JSONを、台詞・心の声と同じくブロックエディターのフォームで編集できるようにしました。4.0.35では、TurboWarp Plus Editorのパレットに並ぶ紙芝居のブロックグループを17から8にまとめました（台本の骨組み、素材と設定、舞台と音、登場人物とセリフ、進行、ポーズ、変数と状態、開発・診断）。4.0.34では巻き戻しのキーの動きを変えました。`history.previousAction`（例：左矢印キー）はまず実行中のactionを開始前へ戻し、`history.previousScene`（例：上矢印キー）はまず現在のシーンの冒頭へ戻します。もう一度押すと一つ前のactionやシーンへ戻ります。4.0.33はBubble 0.22.2を含みます。画面内への配置後も、吹き出しの尾を付け根の中点からスプライト中心へ向け、舞台幅を超えるセリフを自動改行します。4.0.31では、台詞・心の声・効果音と、効果音を持たないポーズの後でもセーブポイントを保存・復元できるようにしました。これまではそれらを1つでも実行するとセーブ自体ができませんでした。4.0.30では、TurboWarp Plus Editorで配布用SB3を開いたときに紙芝居のブロックグループをすべて表示し、台本ブロックの数値の入力をScratchと同じく文字列で保存して、Editorがコンソールに出していたエラーをなくしました。4.0.29では、4.0.25から4.0.28のStandardの作品で台本ブロックの編集フォームが1つも登録されていなかった問題を直しました。4.0.28では、作品が積んでいる runtime が playback 用でもフォームが出るようにしました。4.0.27では、以前の「紙芝居の台本ブロック」拡張を「旧形式」と明示し、4.0.25より前に保存したブロックを「紙芝居」のパレットへ移す`migrate-block-palette`を案内します。4.0.26では、「組み込みYAMLの起点」「組み込みYAMLを取り込む」から対応する「組み込みYAML」ハットへの参照と、「シーンへ移る」・入力で移る行き先から同じ名前の「シーン」ブロックへの参照を宣言し、TurboWarp Plus Editorが参照の矢印として描けるようにしました。4.0.25のパレットの統合、4.0.24の`include`の正式化、それ以前のステージのスクリプト・台詞・人物アニメーション・舞台演出の変更も引き継ぎます。

```yaml
kamishibai: '4.0'

controls:
  keymaps:
    production:
      Space: navigation.nextAction

scenes:
  opening:
    - wait: 1
    - goto: ending
  ending: []
```

より実用的な台本、アセット参照、ポーズモデル、分岐、吹き出し、ブラウザ条件、トラブルシューティングについては[DSL 4.0作者ガイド](https://kubohiroya.github.io/turbowarp-kamishibai-docs/dsl-author-guides/dsl-4.0-author-guide/)と[サンプルリポジトリ](https://github.com/kubohiroya/turbowarp-kamishibai-samples)を参照してください。

## CLI quick start

rc.64では認識の計算方式画面の初期言語を修正し、TurboWarpの表示言語、未指定ならブラウザ言語を使用します。タイトル・説明・操作ボタン・読み上げ用の名前は英語・日本語に対応し。Teachable Machine 4.0.2と計算方式選択はrc.63で追加しました。以前のrc.58ではpreview終了時の自己abort処理を修正しました。rc.51からrc.55でsealed保存した作品は引き続き利用できないため、元の台本からsourceまたはcompiled配布として再生成してください。以下のnpm例は4.0.46がnpmに公開された後に実行し、事前に[公開状況][current-release]を確認してください。

[`@kubohiroya/turbowarp-kamishibai-app`](https://www.npmjs.com/package/@kubohiroya/turbowarp-kamishibai-app/v/4.0.93)のCLIは、CI、再現可能なbuild、大規模project、配布profileの管理に向いています。Node.js 24.0.0以上とpnpm 11を使用し、検証するversionを固定して導入します。CLIコマンド名は`turbowarp-kamishibai`です。`tm-kamishibai`は非推奨の互換aliasとして残ります。

```bash
pnpm add --save-exact @kubohiroya/turbowarp-kamishibai-app@4.0.93
pnpm exec turbowarp-kamishibai --help
pnpm exec turbowarp-kamishibai validate-dsl4 --input opening.k4.yml --format pretty
pnpm exec turbowarp-kamishibai preview-dsl4 --watch --base kamishibai-4-base.sb3 --project-root .
pnpm exec turbowarp-kamishibai build-dsl4 --base kamishibai-4-base.sb3 --project-root . --output dist/my-story.sb3
pnpm exec turbowarp-kamishibai convert-dsl4 --input legacy-story.txt --output opening.k4.yml
pnpm exec turbowarp-kamishibai author-block-dsl --input opening.k4.yml --base kamishibai-4-base.sb3 --output block-story.sb3
pnpm exec turbowarp-kamishibai export-block-dsl --input block-story.sb3 --output-dir dist
```

`author-block-dsl`は、シーンごとのまとまりに各命令の実ブロックを配置した、編集用SB3を生成します。TurboWarpで入力・接続・順序を編集して保存すると、`export-block-dsl`により変更内容をYAMLへ書き戻せます。include付きYAMLはラベル付き台本と`includeBlocks`へ変換し、書き戻しでも分割と参照関係を保持します。設定定義（control / asset / cover / textStyle / variable / loading / recognition）は`kamishibaiConfig [名前]`ハットへ分離します。Stage上の空名`kamishibai`から、空名の設定を最初に、続いて名前順に暗黙に読み込みます。設定ハットの同名多重定義は、空名同士も含め起動時エラーになります。生成形式・補助ブロック・互換性は[相互変換ガイド](https://kubohiroya.github.io/turbowarp-kamishibai-docs/4.0/dsl-author-guides/dsl-4.0-block-script-conversion-guide/)を参照してください。

セリフは`actor [actorName] say text [abc] seconds [10]`、心の声は`actor [actorName] think text [abc] seconds [10]`で、JSONを書かずに指定できます。どちらもYAMLの`actorName.say: {text: abc, seconds: 10}`／`actorName.think: {text: abc, seconds: 10}`に対応します。秒数は0以上です。textとsecondsだけのsay/thinkは台本生成時にも簡易版になります。装飾・入力待ち等の追加設定には既存のSPEC版を使います。

開発版の`audit-dsl4-definitions --input STORY.k4.yml --base PROJECT.sb3`では、asset・actorなどの未使用定義と未定義参照を検査できます。
`--remove-unused --output-dir NEW_DIR`で、未使用と確定した定義を除いた台本を別出力します。
SB3内素材の暗黙参照、cover・startSceneIndexの既定値、削除対象と復元手順は[定義・参照の監査ガイド](docs/dsl4-definition-audit.md)を参照してください。

完全なコマンドリファレンス、終了status、release workflowは[メンテナンスガイド](https://kubohiroya.github.io/turbowarp-kamishibai-docs/developer-guides/developer-guide/)を参照してください。開発版の[多言語作品の作り方](docs/dsl4-localized-story-authoring.md)では、言語稿の分割、Editorでの編集、オフライン向けSB3とWeb版の生成を案内します。[ポーズ反復認識の使用マニュアル](docs/dsl4-pose-cycles.ja.md)では、作品側の任意設定で反復を利用する手順と、対応ランタイムでの配布方法を案内します。[画像フォルダーから紙芝居SB3を作る](docs/dsl4-image-folders.ja.md)では、`build-dsl4`・`preview-dsl4` の `--sprites`・`--backdrops` で、台本とスプライト・背景の画像からSB3を作る・プレビューする手順を案内します。

## 仕組み

```text
YAML + assets
    ↓
source frontend (parse, schema, semantic validation)
    ↓
browser preview / CLI build
    ↓
self-contained SB3
    ↓
TurboWarp runtime + Teachable Machine
```

preview、validator、builder、runtime loaderは同じStoryDocumentと診断を使います。local assetは作品SB3へ埋め込み、remote assetはintegrityと配布profileを明示します。build失敗時は既存成果物を保持し、検証済みcandidateだけを置き換えます。

実装の詳細はリポジトリ内の設計文書にあります。

- [DSL 4.0表層仕様](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-surface.md): YAML契約、action surface、resource limit、model initialization、pose overlay
- [DSL 4.0 processing architecture](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-processing-architecture.md): source frontend、StoryDocument、runtime境界、診断
- [Asset distribution profiles](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-asset-distribution-profiles.md): local、remote、embedded、offline assetの挙動
- [DSL 4.0 動画再生（実験機能）](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-video.md): 動画領域、plane・z-index、再生制御、有効化と切り戻し
- [Capability bundle and release contract](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-capability-bundle-release.md): 固定extension package、embedded ID、artifact provenance、rollback policy
- [DSL 3.1/3.2 to 4.0 migration](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/design/dsl-4-migration.md): 変換分類、warning、legacy artifact policy

現行4.0正式版は`@kubohiroya/turbowarp-teachable-machine@4.5.0`と`kubohiroyatm` embedded Teachable Machine extension IDを使います。旧package名、CLI名、URL、SB3 IDは過去releaseとmigration noteにだけ残します。認識の計算方式は初回Autoです。単独HTMLでは縁の「ツール」にホバー／タップすると共通Dockが現れ、カメラと並ぶ「Teachable Machine」から設定を開けます。Dockの設定で上・下・左・右を選べます。緑の旗・停止ボタンと同じ操作列の設定ボタンからJavaScript（CPU）・WASM・WebGPUを選択できます。開発者APIと適用時のモデル解放については[認識の計算方式](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/recognition-compute.ja.md)を参照してください。

## このリポジトリを開発する

rc.39の音声整理統合・音量・フェードは[音声再生仕様](docs/dsl4-audio.md)を参照してください。rc.38の公開物は保持します。

必要な環境:

- Node.js 24.0.0以上。CIはNode.js 24で実行し、Node.js 24の対応は終了します。
  buildのscriptはNode.js組み込みのtype strippingを使ってTypeScriptのmoduleを直接importします。
- pnpm 11
- SB3やブラウザ統合を変更する場合は、TurboWarpを実行できるdesktop環境
  このrepositoryはTypeScriptで記述します。`scripts/`配下を含め、新規moduleは`.ts`で追加します。
  `src/`に残るJavaScriptは生成物のみです。編集が必要なJavaScriptは、拡張せずTypeScriptへ変換します。

セットアップ:

```bash
pnpm install --frozen-lockfile
pnpm verify:quick
```

主な検証:

| Command             | Purpose                                                                |
| ------------------- | ---------------------------------------------------------------------- |
| `pnpm verify:quick` | Lint, type-check, and run the lightweight tests during development     |
| `pnpm verify:full`  | Run the CI-equivalent SB3, full test, E2E, site, and package checks    |
| `pnpm format`       | Check formatting with Prettier                                         |
| `pnpm test`         | Run the full unit and integration suite                                |
| `pnpm run build`    | Build the site and fetch verified Release SB3 assets into `site-dist/` |
| `pnpm build:lib`    | Compile `src/` into the published `dist/` package                      |
| `pnpm sb3:check`    | Verify the frozen current DSL 4.0 release                              |
| `pnpm pack:smoke`   | Verify the installable npm package contents                            |

サイトナビゲーションは [`@kubohiroya/turbowarp-kamishibai-site-navigation`](https://github.com/kubohiroya/turbowarp-kamishibai-site-navigation) が所有します。このリポジトリでは同期済みの`scripts/site-navigation.mjs`をGit管理せず、 build scriptからpackageを利用します。共通ナビゲーションを変更するときはpackage側を変更し、 releaseまたはpinを更新してからこのリポジトリのdependencyを更新します。

## ドキュメント

- [公開ドキュメント](https://kubohiroya.github.io/turbowarp-kamishibai-docs/): 操作、作者ガイド、コマンドリファレンス、トラブルシューティング、移行ノート、ワークショップ資料
- [ドキュメントsource](https://github.com/kubohiroya/turbowarp-kamishibai-docs): 公開文書の原稿とissue
- [v4.0.0-rc.82リリースノート][rc82]: 上流パッケージの最新公開版とdocument-source 0.2の共通契約
- [v4.0.0-rc.81リリースノート][rc81]: 保存形式の指定とremoteアセットの検証済み保持コピー
- [v4.0.0-rc.71リリースノート][rc71]: 実行エラーの案内と元ブロックの位置対応を改善
- [v4.0.0-rc.65リリースノート][rc65]: 製作者情報、ファミリー依存、embedded pinの更新
- [Pagesの公開](https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/pages-deployment.md)
- [Issue tracker](https://github.com/kubohiroya/turbowarp-kamishibai-app/issues): bug、提案、実装scope、受け入れ基準、rollback plan

## 関連プロジェクト

- [`kubohiroya/turbowarp-kamishibai-samples`](https://github.com/kubohiroya/turbowarp-kamishibai-samples): サンプル台本、画像、音声、SB3、Web作品
- [`kubohiroya/turbowarp-kamishibai-docs`](https://github.com/kubohiroya/turbowarp-kamishibai-docs): 利用者、作者、開発者、体験会向け文書
- [`kubohiroya/sb3-toolchain`](https://github.com/kubohiroya/sb3-toolchain): SB3の展開、検証、再構築、埋め込み拡張管理
- [`kubohiroya/turbowarp-teachable-machine`](https://github.com/kubohiroya/turbowarp-teachable-machine): TurboWarp向けポーズ認識拡張

## ライセンス

個別表示のない、本プロジェクトが著作権を持つソフトウェアと素材にはMPL-2.0を適用します。第三者著作物と素材ごとの条件は[`LICENSES.md`](LICENSES.md)を参照してください。ドキュメントとサンプルには、それぞれのリポジトリで示す条件が適用されます。

[docs]: https://kubohiroya.github.io/turbowarp-kamishibai-docs/
[downloads]: https://kubohiroya.github.io/turbowarp-kamishibai-app/downloads/
[rc65]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.65.md
[rc71]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.71.md
[rc81]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.81.md
[rc82]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.82.md
[rc88]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.0-rc.88.md
[current-release]: https://github.com/kubohiroya/turbowarp-kamishibai-app/releases/tag/v4.0.93
[stable4]: https://github.com/kubohiroya/turbowarp-kamishibai-app/blob/main/docs/releases/v4.0.93.md
