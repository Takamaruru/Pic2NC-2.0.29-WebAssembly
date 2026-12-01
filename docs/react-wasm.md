# Pic2NC を React (Vite) + WebAssembly で動かす

Pic2NC の C++ ロジック（画像処理と NC データ生成）を WebAssembly 化して、React の UI から呼び出せるようにした構成のまとめです。

## 1. 方針

| 項目 | 採用したもの | 理由 |
|---|---|---|
| C++ → JS の橋渡し | **Emscripten + Embind** | C++ のクラスや関数をそのまま JS に公開でき、TypeScript の型定義（`.d.ts`）も自動生成できる。OpenCV の Emscripten ビルドが既にある |
| フロントエンド | **Vite + React + TypeScript** | ブラウザだけで完結するツールなので SSR は不要。WASM と Web Worker を設定なしで扱える |
| 重い処理の実行場所 | **Web Worker** | NC データ生成は数秒以上かかることがあり、メインスレッドで動かすと UI が固まる |

他のフレームワークも検討しました。Rsbuild でも同等に扱えます。Next.js や React Router v7 の SSR モードでは、WASM をクライアント側だけで読み込む対策が必要です。Create React App は非推奨です。

### 既存の `web-dist/Pic2NC.wasm` を使わない理由
`web-dist/` にあるものは Qt の GUI をまるごと WASM にしたもので（23MB）、JS から呼べる関数が公開されていません。そこで、ロジック部分から Qt を外して別にビルドしました（0.95MB、gzip 後は 300KB）。

## 2. ディレクトリ構成

```
src/                         Qt デスクトップ版（従来通り）
  cuttingpoint.{h,cpp}       ← Qt に依存しないので WASM 版でもそのまま使う
wasm/
  core/imageprocessing.{h,cpp}  src/imageprocessing.* の Qt 非依存版
  core/ncdata.{h,cpp}           src/ncdata.* の Qt 非依存版
  bindings.cpp                  Embind による JS への公開
  build.sh                      emcc ビルド → react-app/src/wasm/ に出力
react-app/
  src/wasm/pic2nc.{js,wasm,d.ts}  ビルドで生成されるファイル（手で編集しない）
  src/pic2nc/                     React から使う API
    client.ts        Pic2NcClient（Worker を Promise で呼ぶ）
    pic2nc.worker.ts WASM を実行する Worker
    usePic2Nc.ts     フック / シングルトン
    types.ts         型と既定値
    utils.ts         画像読み込み・描画・時間見積もり・ダウンロード
  src/App.tsx        サンプル UI（自由に書き換えてよい）
```

## 3. 使い方

```bash
cd react-app
npm install
npm run dev          # 開発サーバー
npm run build        # dist/ に出力。静的サーバーに置くだけで動く
npm run build:wasm   # C++ を変更したときだけ実行
```

`build:wasm` には emsdk（`~/emsdk`）と Emscripten 版 OpenCV（`~/opencv-wasm/install`、core と imgproc）が必要です。インストール先が違う場合は、環境変数 `EMSDK` と `OPENCV_WASM_PREFIX` で指定します。

```tsx
import { usePic2Nc, fileToRgba, drawToolPath, downloadText,
         DEFAULT_FILTER, DEFAULT_NC_PARAMS } from './pic2nc'

const pic2nc = usePic2Nc()
const { rgba, width, height } = await fileToRgba(file)
const preview = await pic2nc.loadImage(rgba, width, height, DEFAULT_FILTER)
const result  = await pic2nc.generate(DEFAULT_NC_PARAMS, (p) => setProgress(p))
drawToolPath(canvas, result)
downloadText(result.output, 'output.nc')
```

## 4. C++ のファイルと関数の対応表

### imageprocessing（画像の前処理：ノイズ除去と二値化）

| Qt 版（`src/`） | WASM 版（`wasm/core/`） | JS 側の名前 | 内容 |
|---|---|---|---|
| `ImageProcessing(QString file_name, median, open, close)` | `ImageProcessing(const uint8_t* rgba, w, h, median, open, close)` | `new M.ImageProcessing(rgba, w, h, ...)` | ファイル名の代わりに RGBA の画素データを受け取る |
| `Empty()` | 同じ | `empty()` | 画像が空かどうか |
| `ImageProcess()` | 同じ | `process()` | ROI → メディアン → 大津の二値化 → オープニング → クロージング |
| `set_median_ksize_(int)` | 同じ | `setMedianKsize()` | 3 以上の奇数で有効 |
| `set_morphology_open_(int)` | 同じ | `setMorphologyOpen()` | 2 以上で有効 |
| `set_morphology_close_(int)` | 同じ | `setMorphologyClose()` | 2 以上で有効 |
| `set_roi_rect_(QRect)` | `set_roi_rect_(x, y, w, h)` / `clear_roi_rect_()` | `setRoi()` / `clearRoi()` | トリミング（元画像の座標） |
| `get_original_image_()` → `QImage` | → `cv::Mat` | `getOriginalImage()` → `{width, height, data}` | 元画像（グレー） |
| `get_noise_removed_image_()` | 同上 | `getNoiseRemovedImage()` | 処理後の画像 |
| `get_output_image_()` | 同上 | `getOutputImage()` | NcData に渡す二値画像 |

### ncdata（工具経路の生成と NC / DXF / STL の出力）

| Qt 版（`src/`） | WASM 版（`wasm/core/`） | JS 側の名前 | 内容 |
|---|---|---|---|
| `NcData(QImage, file_name, file_type, …19 個)` | `NcData(const cv::Mat&, const NcParams&)` | `new M.NcData(img, params)` | 引数を `NcParams` 構造体にまとめた |
| `GenerateNcData()` | `GenerateNcData(callback)` | `generate(onProgress)` | 進捗を signal ではなくコールバックで通知する |
| `GetOutputString()` → `QString` | → `std::string` | `getOutputString()` | G コード / DXF / ASCII STL |
| `GetG0Length()` | 同じ | `getG0Length()` | 早送りの距離 [mm] |
| `GetG1Length()` | 同じ | `getG1Length()` | 切削送りの距離 [mm] |
| `get_cutting_point_length_()` | 同じ | `getBlockCount()` | ブロック数 |
| `DrawNcView(QGraphicsScene*, QRect)` | 削除 | `getToolPath()` → `Int32Array` | `[x, y, code, ...]` を返し、描画は JS 側で行う |
| `OutputFile()`（QFile / QMessageBox） | 削除 | — | 保存は JS 側でダウンロードさせる |
| `ProgressBarValueChanged`（signal） | `std::function` | `generate()` の引数 | 進捗 0〜100 |
| `GetTotalTime()` | — | — | 宣言だけで実装がない。時間はUI側で計算する（下記） |
| private のアルゴリズム一式 | Qt の型だけ置き換え | 公開しない | `QImage`→`cv::Mat`、`QList`→`std::vector`、`processEvents` は削除 |

加工時間の式（`mainwindow.cpp` と同じ）は `utils.ts` の `estimateMinutes()` にあります。

```
分 = G0距離 / G0速度 + G1距離 / 送り速度 + ブロック数 × ブロック時間[ms] × 0.001 / 60
```

### Qt の UI 部分（React で書き直す対象）

| ファイル | React 側での実装 |
|---|---|
| `mainwindow.cpp` / `mainwindow.ui` | React コンポーネント（サンプルは `App.tsx`） |
| `drawingmousescene.cpp`（手書き入力） | `<canvas>` と Pointer Events で書き、`getImageData()` で取った画素を `loadImage` に渡す |
| `scannertwain.cpp`（TWAIN） | ブラウザでは使えない |

## 5. NcParams（生成パラメータ）

| キー | 型 | 単位 | 既定値 | Qt の UI 部品 |
|---|---|---|---|---|
| `fileType` | `.nc` / `.ncd` / `.dxf` / `.stl` | — | `.nc` | comboBoxFormat |
| `workWidth` / `workHeight` | number | mm | 40 / 40 | doubleSpinBoxWorkWidth / Height |
| `retractHeight` | number | mm | 2 | doubleSpinBoxRetract |
| `cuttingDepth` | number | mm | 0 | doubleSpinBoxCuttingDepth |
| `spindleSpeed` | number | rpm | 3000 | spinBoxSpindle |
| `feedRate` | number | mm/min | 360 | spinBoxFeedRate |
| `offsetX/Y/Z` | number | mm | 0 | doubleSpinBoxOffsetX/Y/Z |
| `numOfIgnore` | number | 点 | 3 | spinBoxNumOfIgnore |
| `tolerance` | number | — | 2 | doubleSpinBoxTolerance |
| `enablePocketMilling` | boolean | — | false | groupBoxOffsetPocketMilling |
| `enableCutterCompensation` | boolean | — | false | checkBoxCutterCompensation |
| `cutterR` | number | mm | 0 | doubleSpinBoxToolR |
| `pickfeed` | number | mm | 0.15 | doubleSpinBoxPickfeed |
| `stlHeight` | number | mm | 1.5 | doubleSpinBox_StlHeight |

前処理のスライダー（0〜10）は、Qt 版と同じ式でカーネルサイズに変換します（`filterFromSliders()`）。

- メディアン = `(v+1)*2-1`
- オープニング = `v+1`
- クロージング = `v+1`
- 既定値はスライダー 2 で、カーネルサイズは 5 / 3 / 3 になる

## 6. Qt 版と動作が違うところ

- 切削点が 1 つもない画像（真っ白な画像など）では、空の出力を返す。Qt 版では空のリストにアクセスして未定義動作になっていた
- `RemoveIsolatedCuttingPoint` の末尾の処理：Qt 版は `removeAt(size()-j-1)` をループの中で呼んでいたため、1 点おきに削除されていた。WASM 版は末尾の経路をまとめて削除する
- グレースケール変換は OpenCV の `COLOR_RGBA2GRAY` を使う（Qt 版は `QImage::convertToFormat`）。そのあと大津法で二値化するので、結果はほぼ同じ
- 透過 PNG の透過部分は白として読み込む（`fileToRgba`）
- ポケット加工中の進捗は 19% を上限にした。STL の Phase.3 では 80〜99% の進捗を通知する
- G コードの先頭と末尾の `%%` は Qt 版と同じにしている（`QString::append` なので `%` がそのまま 2 つ出る）

## 7. 注意点

- コアのロジックは `src/`（Qt 版）と `wasm/core/`（Web 版）の 2 か所にある。アルゴリズムを修正したら両方に反映すること
- Embind のオブジェクト（`ImageProcessing` / `NcData`）は自動では解放されないので、使い終わったら必ず `delete()` を呼ぶ（Worker の中で処理済み）
- WASM が abort した場合、`Pic2NcClient` は Worker を作り直す。読み込んだ画像は失われるので、もう一度読み込む必要がある

## 8. 動作確認の内容

- Node：合成画像（円と四角）で `.nc` / `.dxf` / `.stl` / ポケット加工 / ROI / 真っ白な画像をテスト。G1 距離 98.9mm は、周長から計算した値（約 101mm）とほぼ一致した
- ヘッドレス Chrome：開発サーバー（`vite`）と本番ビルド（`dist/` を静的サーバーで配信）の両方で、Worker → WASM → 結果まで正常に動作した
