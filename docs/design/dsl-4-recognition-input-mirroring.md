# 認識に使う映像の向き

関連: [turbowarp-teachable-machine #151](https://github.com/kubohiroya/turbowarp-teachable-machine/issues/151)。Teachable Machine 4.5.0 の `set recognition input to [MIRRORING]` を app から使う。

Teachable Machine の学習ページは自分向き（左右反転）の映像を見せるため、モデルはその向きで学習されている。推論に渡す映像の向きが学習時と違うと、左右対称なポーズは通るのに非対称なポーズだけ通らない。「まんじゅうこわい」で起きたのはこれで、プレビューと骨格表示は正しく反転していた。

再生中の設定（Esc キー）の「カメラと認識」に「認識に使う映像」を置く。既定は「左右反転（インカメラ）」で、この設定が無かったときと同じ挙動。「そのまま（通常カメラ）」はカメラが撮ったままの向きを推論に渡す。プレビューの反転はこれとは別の設定が所有し、どちらを選んでも動かない。

## どのインスタンスに伝えるか

`createTMComposition` は `TMExtension` を自分で `new` する。VM がパレットのブロック用に登録する `kubohiroyatm` の拡張は別のオブジェクトで、`recognitionMirrored` をそれぞれ持つ。作品のポーズ待ちが実際に推論するのは composition 側なので、`runtime._primitives['kubohiroyatm_setRecognitionMirroring']`（実在するキーはアンダースコア 1 本）を呼んでも、作品の認識には効かない。

そのため runtime extension entry は composition を伝え先にする。`tmComputeOptions()` の `createTMComposition` が生成した composition を控え、選択を渡す。選択はページを開いているあいだ有効で、作品の作り直しで新しい composition ができるたびに渡し直す。`setRecognitionMirroring` を持たないランタイム（拡張 4.5.0 より前の作品）では選択肢そのものを出さない。

## 既知の制限

`tf.browser.fromPixels`／`tf.tidy` が無い場合、またはカメラ映像の `videoWidth`／`videoHeight` が取れない場合、拡張の `captureSquareFrame()` は null を返し、`recognizeFrame()` は `Webcam` が用意したキャンバスから推論する。このキャンバスは `Webcam` の `flipHorizontal` で既に反転済みなので、「そのまま」を選んでも反転は戻らない。向きの切り替えが効くのは、テンソルを作って `tf.reverse(..., [1])` で反転する通常の経路である。

直すなら拡張側で、キャンバスからテンソルを作って向きを揃え直す。app 側では直せない。
