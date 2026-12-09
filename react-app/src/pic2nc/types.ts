// Pic2NC (WebAssembly) をReactから使うための型定義．

/** 出力形式 */
export type FileType = '.nc' | '.ncd' | '.dxf' | '.stl'

/** NCデータ生成パラメータ (C++の NcParams と同じキー) */
export interface NcParams {
  fileType: FileType
  /** 加工領域の幅 [mm] */
  workWidth: number
  /** 加工領域の高さ [mm] */
  workHeight: number
  /** リトラクト高さ [mm] */
  retractHeight: number
  /** 切削深さ [mm] */
  cuttingDepth: number
  /** スピンドル回転数 [rpm] */
  spindleSpeed: number
  /** 送り速度 [mm/min] */
  feedRate: number
  /** X/Y/Z オフセット [mm] */
  offsetX: number
  offsetY: number
  offsetZ: number
  /** この点数以下の孤立した経路を無視する */
  numOfIgnore: number
  /** トレランス (0で直線上の点を間引かない) */
  tolerance: number
  /** ポケット加工 (STLでは無効) */
  enablePocketMilling: boolean
  /** 工具径補正 */
  enableCutterCompensation: boolean
  /** 工具半径 [mm] */
  cutterR: number
  /** ピックフィード [mm] */
  pickfeed: number
  /** STLモデルの高さ [mm] */
  stlHeight: number
}

/** 画像前処理のパラメータ (カーネルサイズ) */
export interface FilterParams {
  /** メディアンフィルタのカーネルサイズ．3以上の奇数で有効 */
  medianKsize: number
  /** オープニング(線のかすれを繋ぐ)．2以上で有効 */
  morphologyOpen: number
  /** クロージング(紙の汚れを除去)．2以上で有効 */
  morphologyClose: number
}

/** トリミング範囲 (元画像の座標 [px]) */
export interface Roi {
  x: number
  y: number
  width: number
  height: number
}

/** 8bitグレースケール画像 (data.length === width * height) */
export interface GrayImage {
  width: number
  height: number
  data: Uint8Array
}

/** 画像を読み込んだ / 前処理した結果 */
export interface PreviewResult {
  /** 元画像のグレースケール */
  original: GrayImage
  /** 前処理後の二値画像 (NCデータ生成に使われる画像) */
  processed: GrayImage
}

/** NCデータ生成だけに使う画像 (loadImage で読み込んだ画像には影響しない) */
export interface GenerateSource {
  /** RGBA 配列 (中身はWorkerへ転送され，呼び出し後は空になる) */
  rgba: Uint8ClampedArray | Uint8Array
  width: number
  height: number
  filter: FilterParams
  /** トリミング範囲 (この画像の座標 [px]) */
  roi: Roi | null
}

/** NCデータ生成の結果 */
export interface GenerateResult {
  /** 出力ファイルの中身 (Gコード / DXF / ASCII STL) */
  output: string
  /** 早送り(G0)の総距離 [mm] */
  g0Length: number
  /** 切削送り(G1)の総距離 [mm] */
  g1Length: number
  /** ブロック数 (切削点の数) */
  blockCount: number
  /** 工具経路 [x0, y0, code0, x1, y1, code1, ...]．x,yは二値画像の座標[px]，codeは0:G0 / 1:G1 */
  toolPath: Int32Array
  /** 工具経路の座標系 (= 二値画像) のサイズ [px] */
  imageWidth: number
  imageHeight: number
}

/** 元のQt版 (LoadDefaultSettings) と同じ既定値 */
export const DEFAULT_NC_PARAMS: NcParams = {
  fileType: '.nc',
  workWidth: 40,
  workHeight: 40,
  retractHeight: 2,
  cuttingDepth: 0,
  spindleSpeed: 3000,
  feedRate: 360,
  offsetX: 0,
  offsetY: 0,
  offsetZ: 0,
  numOfIgnore: 3,
  tolerance: 2,
  enablePocketMilling: false,
  enableCutterCompensation: false,
  cutterR: 0,
  pickfeed: 0.15,
  stlHeight: 1.5,
}

/** Qt版のスライダー値(0〜10)からカーネルサイズへの変換 (mainwindow.cpp と同じ式) */
export function filterFromSliders(median: number, open: number, close: number): FilterParams {
  return {
    medianKsize: (median + 1) * 2 - 1,
    morphologyOpen: open + 1,
    morphologyClose: close + 1,
  }
}

/** Qt版の既定値 (スライダー 2, 2, 2) */
export const DEFAULT_FILTER: FilterParams = filterFromSliders(2, 2, 2)
