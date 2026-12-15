# DSL 4.0 の実行契約と Runtime Adapter

通常の配布や初回からオフラインで使う作品では、従来どおり `build-dsl4` でランタイムを埋め込みます。ホスト側で読み込み処理を管理できる場合は、`remote-cacheable` を選ぶと、同じ作品ファイルで互換性のある App の修正版を使えます。DSL の版は 4.0 のままです。

## 利用する前に

[実行契約を追加した変更](https://github.com/kubohiroya/turbowarp-kamishibai-app/pull/1406)は App 4.0.99 から利用できます。
ビルド側では `pnpm exec turbowarp-kamishibai --help` に `--runtime-binding` があることを、
ホスト側ではパッケージの `/runtime-adapter` をインポートできることを確認してください。
以下の `4.0.98` は再生用に選ぶ版の例です。4.0.98のCLIにはこのオプションがありません。

| 指定                                              | 選ぶもの                                                    |
| ------------------------------------------------- | ----------------------------------------------------------- |
| `--channel bundled`                               | Standard拡張内の作品データの保存先                          |
| `--distribution-profile source` / `compiled`      | 台本をYAMLで残すか、検証済みの台本データだけを残すか        |
| `--runtime-binding embedded` / `remote-cacheable` | 再生用の実装をSB3に入れるか、対応ホストが上演前に用意するか |
| `--runtime-version`                               | `remote-cacheable` でホストが選ぶ再生用の版                 |

## 作品を作る

次の例は、対応するパッケージをインストールした作品フォルダーで実行します。

```sh
pnpm exec turbowarp-kamishibai build-dsl4 \
  --project-root . --source story.k4.yml --output dist/work.sb3 \
  --control-profile production --channel bundled \
  --runtime-binding remote-cacheable --runtime-version latest-compatible
```

Appのソースから試す場合は、依存パッケージをインストールしたAppのルートで `pnpm sb3:dev-base` を実行します。
作品フォルダーでは上の `pnpm exec turbowarp-kamishibai` の部分を
`node /path/to/turbowarp-kamishibai-app/bin/turbowarp-kamishibai.mjs` に置き換えます。
`pnpm build:lib` は開発用のベースSB3も削除するため、再ビルド後は `pnpm sb3:dev-base` を再実行します。

- `--runtime-binding` の既定値は `embedded` です。新方式は Standard の `bundled` ベースで使います。従来の `unbundled`、Plus マニフェスト、他の拡張 URL を含む作品には対応しません。
- 新方式で `--runtime-version` を省略すると `latest-compatible` になります。上演前に検証した版を固定するには、例として `--runtime-version 4.0.98` を指定します。固定版が使えないときは別の版に切り替わりません。
- `source` と `compiled` のどちらの配布形式でも使えます。パッケージ API の `buildDsl4Story` と `buildDsl4RuntimeComponent` では `runtimeBinding` と `runtimeVersion` を指定します。

ビルドの成功だけでは、指定版が作品に必要な機能をすべて持つかは分かりません。配布前に対象ホストで
`session.runtime.version` を確認し、実際に上演してください。オフラインで使う場合は、同じブラウザーと
オリジンで元のSB3を `{offline: true}` でもう一度読み込み、外部素材を含めて再生を確認します。

ビルダーは台本と成果物を検証し、作品から再生実装の URL を取り除きます。たとえばナレーションを使う作品の `project.json` には次の契約が残ります。

```json
{
  "kamishibaiRuntime": {
    "schemaVersion": 1,
    "dsl": "4.0",
    "extensionId": "kubohiroyakamishibai4",
    "binding": "remote-cacheable",
    "version": "latest-compatible",
    "requiredCapabilities": ["direct-story-start-v1", "simple-speech-v1", "narration-v1"]
  }
}
```

`@kubohiroya/turbowarp-kamishibai-app/runtime-contract` の `parseDsl4RuntimeContract` で、このオブジェクトの値を検査できます。配布元や実行コードを契約に追加することはできません。

## ホストに組み込む

**新方式の SB3 を単独で通常の TurboWarp に渡すと、再生実装を読み込めません。** ホストにアダプタを組み込み、作品を VM に渡す前に解決します。次はバンドラーを使うホストでの例です。

```js
import {createDsl4PlaybackSession} from '@kubohiroya/turbowarp-kamishibai-app/runtime-adapter';

export async function play(vm, workBytes, signal) {
  const session = await createDsl4PlaybackSession(workBytes, {signal});
  await session.loadProject(vm);
  vm.greenFlag();
  return session.runtime;
}
```

`workBytes` は元の SB3 の `Uint8Array` です。解決が失敗した場合はホストでエラーを表示し、読み込みを中止します。VM の拡張許可と作品の信頼性はホストで管理してください。アダプタ自身は取得した JavaScript を実行しません。

- `session.runtime` は確定した版、URL、SHA-256、バイト数を返します。契約のない従来の SB3 では `null` となり、通信せず元のバイト列を渡します。
- 同じセッションでの再開は同じ実装を使います。次の上演で最新版を再判定するときは、元の作品からセッションを作り直します。
- `session.projectBytes()` は実装を埋め込んだ一時的な SB3 のコピーです。Packager にこのコピーを渡して作った単体 HTML には、その時点の版が固定されます。上演ごとに更新したい場合は、元の作品とアダプタ対応ホストを配布してください。

## 版の選択とオフライン再生

1. ホストが App の GitHub Releases で公開済みの安定版を確認します。対象は 4.0 系列です。ドラフトとプレリリースは除きます。
2. jsDelivr の npm パッケージ一覧で版とファイルを確認し、該当版の再生用実装を取得します。サイズ、SHA-256、UTF-8、拡張 ID、パッケージ名、版、必要な能力を検査します。最新互換版の選択では、能力が足りない候補を飛ばします。配布情報の異常や整合性エラーは再生を止めます。
3. 検証に成功した実装だけをブラウザーの Cache Storage に保存します。オンラインでは再生開始時に公開情報と照合します。通信できない場合や `{offline: true}` では、保存済みの候補を再検証します。初回やキャッシュ消去後などで互換版がない場合はエラーになります。

ブラウザーでは HTTPS または localhost と Web Crypto が必要です。オンライン時の接続先は `api.github.com`、`data.jsdelivr.com`、`cdn.jsdelivr.net` です。HTTP エラーや検証失敗時にはキャッシュに切り替えません。オフラインでは公開取り下げを検出できません。

キャッシュ名は `kamishibai-dsl4-verified-playback-v1` です。オフラインでは同じオリジンの保存済み検証情報を信頼するため、信頼できないコードと保存領域を共有しないでください。`{cache: null}` で保存を無効にできます。永続化が使えない環境では次回のオフライン再生を保証できません。台本が必要とする外部の音声、画像、認識モデルなどは別途準備します。

## 切り戻し

元の台本と Standard ベースを使い、`--runtime-binding` と `--runtime-version` を外して再ビルドします。新しいファイル名で配布し、既存の公開物は保持します。
