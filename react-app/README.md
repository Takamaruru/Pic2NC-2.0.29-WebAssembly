# Pic2NC React (Vite)

Pic2NCの画像処理・NCデータ生成(C++)をWebAssemblyにして、Reactから呼び出す構成です。

## 使い方

```bash
cd react-app
npm install
npm run dev          # 開発サーバー (http://localhost:5173)
npm run build        # 本番ビルド → dist/ (静的サーバーに置くだけで動く)
npm run build:wasm   # C++を変更したときだけ: wasm/ をビルドして src/wasm/ を更新
```

`build:wasm` には emsdk (`~/emsdk`) と Emscripten版OpenCV (`~/opencv-wasm/install`) が必要です。
場所が違う場合は環境変数 `EMSDK` / `OPENCV_WASM_PREFIX` で指定します。

## ディレクトリ構成

| パス | 内容 |
|---|---|
| `../wasm/core/imageprocessing.{h,cpp}` | `src/imageprocessing.*` のQt非依存版 (QImage→cv::Mat) |
| `../wasm/core/ncdata.{h,cpp}` | `src/ncdata.*` のQt非依存版 (QString→std::string, QList→std::vector, signal→callback) |
| `../src/cuttingpoint.{h,cpp}` | 元のファイルをそのまま使用 (Qt非依存) |
| `../wasm/bindings.cpp` | Embindによる JS 公開定義 |
| `../wasm/build.sh` | emccビルドスクリプト |
| `src/wasm/pic2nc.{js,wasm,d.ts}` | ビルド成果物 (自動生成・編集しない) |
| `src/pic2nc/` | **Reactから使うAPI** (Worker・型・描画補助) |
| `src/App.tsx` | サンプルUI (自由に書き換えてOK) |

## Reactから使うAPI (`src/pic2nc`)

```tsx
import { usePic2Nc, fileToRgba, DEFAULT_FILTER, DEFAULT_NC_PARAMS } from './pic2nc'

const pic2nc = usePic2Nc()
const { rgba, width, height } = await fileToRgba(file)
const preview = await pic2nc.loadImage(rgba, width, height, DEFAULT_FILTER)
const result  = await pic2nc.generate(DEFAULT_NC_PARAMS, (p) => setProgress(p))
downloadText(result.output, 'output.nc')
```

### `Pic2NcClient` (処理はすべてWeb Worker内で実行される)

| メソッド | 対応するC++ | 戻り値 |
|---|---|---|
| `loadImage(rgba, w, h, filter, roi?)` | `ImageProcessing(...)` + `ImageProcess()` | `PreviewResult` |
| `setFilter(filter)` | `set_median_ksize_` / `set_morphology_open_` / `set_morphology_close_` + `ImageProcess()` | `PreviewResult` |
| `setRoi(roi \| null)` | `set_roi_rect_` / `clear_roi_rect_` + `ImageProcess()` | `PreviewResult` |
| `generate(params, onProgress?, source?)` | `NcData(...)` + `GenerateNcData()` + 各Getter | `GenerateResult` |

- `generate` の `source` に `{ rgba, width, height, filter, roi }` を渡すと、その画像から生成する（`loadImage` で読み込んだ画像は変わらない）
- `PreviewResult` = `{ original: GrayImage, processed: GrayImage }`
- `GenerateResult` = `{ output, g0Length, g1Length, blockCount, toolPath, imageWidth, imageHeight }`
  - `toolPath` は `Int32Array [x0, y0, code0, x1, y1, code1, ...]` (code 0:G0 / 1:G1，座標は二値画像のpx)

### 補助関数 (`utils.ts`)

| 関数 | 内容 |
|---|---|
| `fileToRgba(file)` | 画像ファイル → RGBA (透過部分は白) |
| `drawGray(canvas, img)` | `GrayImage` を canvas に描画 |
| `drawToolPath(canvas, result)` | 工具経路を描画 (Qt版 `DrawNcView` 相当) |
| `estimateMinutes(result, feedRate, g0Speed?, timePerBlock?)` | 加工時間[分] (Qt版と同じ式) |
| `formatMinutes(min)` | `"m:ss"` |
| `downloadText(text, fileName)` | ファイルとしてダウンロード |
| `filterFromSliders(m, o, c)` | Qt版スライダー値(0〜10) → カーネルサイズ |

## WebAssemblyを直接使う場合 (Worker内など)

```ts
import createPic2NcModule from '../wasm/pic2nc.js'
const M = await createPic2NcModule()
const img = new M.ImageProcessing(rgba, w, h, 5, 3, 3)
img.process()
const nc = new M.NcData(img, params)
nc.generate((p: number) => console.log(p))
console.log(nc.getOutputString())
nc.delete(); img.delete()   // Embindのオブジェクトは必ず delete() する
```

## Qt版との違い

- ファイル保存・上書き確認ダイアログ (`OutputFile`) は無し → `output` 文字列をJS側でダウンロード
- `DrawNcView` は無し → `toolPath` をJS側で描画
- グレースケール変換はOpenCV (`COLOR_RGBA2GRAY`) を使用 (Qt版は `QImage::convertToFormat`)．二値化は大津法なので結果はほぼ同じ
- 切削点が見つからない画像では、空の出力を返す (Qt版では未定義動作)
- `RemoveIsolatedCuttingPoint` の末尾処理: Qt版は1点おきに削除していたのを、末尾の経路をまとめて削除するよう修正
