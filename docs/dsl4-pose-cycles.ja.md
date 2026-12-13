# ポーズ反復認識の使用マニュアル（実験的オプション）

ポーズ反復認識は、2〜3種類の姿勢を決めた順序で繰り返す入力を扱う任意の機能です。
既定では無効です。利用する作品の作者だけが、ローカルプレビューの起動時に明示的に有効化します。
通常のポーズ認識（`Actor.pose.steps`）には、このオプションは必要ありません。

この機能は一般的な認識デモ向けです。防災教材の必須操作や、実際に身を守れたかを判断する基準にはしません。
既存の地震チュートリアルの台本・成功条件は変更しません。

## 利用できる範囲

現在は `preview-dsl4 --watch --enable-pose-cycles` によるローカルプレビューだけで利用できます。
起動時フラグ `dsl4PoseCycles` は既定・標準プロファイルともに `false` です。
通常の `build-dsl4` による配布用SB3やWeb版への組み込みは、この段階では対応していません。
フラグを省略したプレビューと通常のビルドは、`cycle` を含む作品をエラーで止めます。

## 作品を用意する

Node.js 24以上と、このリポジトリの `packageManager` に指定されたpnpmを使い、
リポジトリで `pnpm install --frozen-lockfile`、`pnpm run build:lib` を実行してください。

作品フォルダー `pose-cycle-demo/` に次のファイルを用意します。

- `story.k4.yml`: 下記の台本。
- `pose-models/demo/metadata.json`、`model.json`、重みファイル: Teachable Machineの姿勢モデルをエクスポートした一式。
  `metadata.json` に `A` と `B` のラベルを持つモデルを使います。
- 台本の `costume:Player` に対応する `Player` スプライトとそのコスチュームを持つベースSB3（コマンドの `--base` に指定）。

台本内のポーズ名は、同じシーンの `recognitionModel` のラベルと完全に一致させます。
`A`、`B` は例なので、自分のモデルのラベルへ置き換えてください。

```yaml
kamishibai: '4.0'
assets:
  PlayerSkin: costume:Player
  DemoPose:
    kind: recognitionModel
    file: pose-models/demo
actors:
  Player: PlayerSkin
controls:
  keymaps:
    production:
      Space: navigation.nextAction
recognition:
  sequence:
    confidenceThreshold: 0.8
scenes:
  demo:
    recognitionModel: DemoPose
    actions:
      - Player.pose:
          cycle:
            poses: [A, B]
            count: 2
            maxGapSeconds: 4
            holdSeconds: 0.15
      - Player.say: {text: '2周できました', seconds: 2}
```

リポジトリのルートから起動します。各パスは実際の配置に合わせてください。

```sh
node bin/turbowarp-kamishibai.mjs preview-dsl4 \
  --watch \
  --base /path/to/base.sb3 \
  --replace-existing \
  --project-root ./pose-cycle-demo \
  --source story.k4.yml \
  --control-profile production \
  --channel bundled \
  --enable-pose-cycles
```

開いたブラウザーでカメラ利用を許可し、モデルに登録した姿勢を順に取ります。
終了はCLI側で `Ctrl+C` を押します。フラグを変更する場合はプレビューを再起動します。

## 回数の数え方と設定

`[A, B]` の1周は `A → B → A`、2周は `A → B → A → B → A` です。
最後の `A` を次の周回の始点として共有します。
`[A, B, C]` の1周は `A → B → C → A` です。同じ姿勢を保ち続けても周回は増えません。

| 設定            | 意味                                                                         |
| --------------- | ---------------------------------------------------------------------------- |
| `poses`         | 相異なる2〜3種類のモデルラベル。順序も指定します。                           |
| `count`         | 必要な周回数。1以上の安全な整数（最大9,007,199,254,740,991）。               |
| `maxGapSeconds` | 最後のポーズ確定から次の確定までの上限秒数。`holdSeconds` より大きくします。 |
| `holdSeconds`   | 各ポーズを連続して認識する秒数。正の値で、省略時は0.15秒です。               |

確定には、期待するポーズがモデルの最上位ラベルであり、信頼度が0より大きく、
`recognition.sequence.confidenceThreshold` 以上の状態が `holdSeconds` 続く必要があります。
途中で別の姿勢になると、その姿勢の保持時間だけがやり直しになります。

最初のポーズが確定するまでは間隔の計測を始めません。
一度確定した後に `maxGapSeconds` を超えると、完了済みの周回も含めて0へ戻り、先頭ポーズからやり直します。
次の姿勢の保持時間もこの間隔に含まれます。上限と同じ時刻での確定は有効です。
目標回数に達すると次の命令へ1回だけ進みます。

停止・シーン移動・再実行では途中の回数を引き継ぎません。
既存設定でスキップが許可されている場合、スキップは反復全体を飛ばします。
`recognition.sequence.timeoutSeconds` を指定すると、通常のポーズ待ちと同じく、
時間切れでも次の命令に進みます。達成したときだけ後続の成功演出を出したい例では指定しないでください。

## 通常のポーズ入力との違い

`Actor.pose` には `steps` と `cycle` のどちらか一方を指定します。
`steps` はこれまでどおり順番にポーズを待ちます。
反復には `fullConfidenceHoldSeconds` や `idleChargePerSecond` によるチャージを使いません。

ブロックとの相互変換では、反復の設定はposeブロックの `STEPS` 入力に
`{"cycle":{"poses":["A","B"],"count":2,"maxGapSeconds":4,"holdSeconds":0.15}}`
というJSONで保持されます。通常のsteps用Cブロックへの展開は行いません。

## エラーと切り戻し

- `K4-POSE-CYCLE-FLAG-001`: 有効化していないプレビュー、または未対応の配布ビルドです。
  試す場合は上記のプレビューコマンドを使ってください。
- `K4-POSE-CYCLE-001` またはスキーマの診断: ラベル数、重複、回数、時間、`steps` との併記などを確認してください。
- `K4-ASSET-POSE-LABEL-001`: 台本で参照するラベルがモデルにありません。2番目・3番目のラベルも確認してください。

切り戻す場合は `cycle` を通常の `steps` へ置き換えるか、その命令を外し、
`--enable-pose-cycles` を付けずに再起動します。フラグだけを外しても、残った `cycle` は自動変換されません。

自動テストでは周回の順序・保持時間・中断・リセット・既定OFFを検証します。
実際のカメラとモデルによる認識精度は、作品ごとに確認してください。
