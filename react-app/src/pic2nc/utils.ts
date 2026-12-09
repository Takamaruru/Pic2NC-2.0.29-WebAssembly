// UI側で使う補助関数 (WebAssemblyは使わない)
import type { GenerateResult, GrayImage } from './types'

/**
 * 画像ファイルを RGBA 画素データに変換する．
 * 透過部分は白として扱う (透過PNGのロゴなどが真っ黒にならないように)．
 */
export async function fileToRgba(file: Blob): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas 2D が使えません')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0)
    return { rgba: ctx.getImageData(0, 0, width, height).data, width, height }
  } finally {
    bitmap.close()
  }
}

/** グレースケール画像を canvas に描画する (canvasのサイズは画像に合わせる) */
export function drawGray(canvas: HTMLCanvasElement, img: GrayImage) {
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const out = ctx.createImageData(img.width, img.height)
  for (let i = 0, j = 0; i < img.data.length; i++, j += 4) {
    const v = img.data[i]
    out.data[j] = v
    out.data[j + 1] = v
    out.data[j + 2] = v
    out.data[j + 3] = 255
  }
  ctx.putImageData(out, 0, 0)
}

/**
 * 工具経路を canvas に描画する (Qt版 NcData::DrawNcView と同じ配色)．
 * G0(早送り): 赤の破線，G1(切削): 黒の実線
 */
export function drawToolPath(canvas: HTMLCanvasElement, r: GenerateResult, colors = { g0: '#e00', g1: '#000' }) {
  const dpr = window.devicePixelRatio || 1
  const cssW = canvas.clientWidth
  const cssH = canvas.clientHeight
  canvas.width = Math.round(cssW * dpr)
  canvas.height = Math.round(cssH * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)
  if (r.imageWidth === 0 || r.imageHeight === 0) return

  const scale = Math.min(cssW / r.imageWidth, cssH / r.imageHeight)
  const ox = (cssW - r.imageWidth * scale) / 2
  const oy = (cssH - r.imageHeight * scale) / 2
  const p = r.toolPath
  const g0 = new Path2D()
  const g1 = new Path2D()
  for (let i = 0; i + 5 < p.length; i += 3) {
    const path = p[i + 5] === 0 ? g0 : g1   // 次の点の code で線の種類が決まる
    path.moveTo(ox + p[i] * scale, oy + p[i + 1] * scale)
    path.lineTo(ox + p[i + 3] * scale, oy + p[i + 4] * scale)
  }
  ctx.lineWidth = 1
  ctx.setLineDash([])
  ctx.strokeStyle = colors.g1
  ctx.stroke(g1)
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 3])
  ctx.strokeStyle = colors.g0
  ctx.stroke(g0)
}

/**
 * 加工時間 [分] を見積もる (Qt版 mainwindow.cpp と同じ式)．
 * @param g0Speed     早送り速度 [mm/min] (Qt版の既定値 1000)
 * @param timePerBlock 1ブロックあたりの処理時間 [ms] (Qt版の既定値 25)
 */
export function estimateMinutes(r: GenerateResult, feedRate: number, g0Speed = 1000, timePerBlock = 25): number {
  return r.g0Length / g0Speed + r.g1Length / feedRate + (r.blockCount * timePerBlock * 0.001) / 60
}

/** 分を "m:ss" 形式にする */
export function formatMinutes(min: number): string {
  const m = Math.floor(min)
  const s = Math.floor(60 * (min - m))
  return `${m}:${String(s).padStart(2, '0')}`
}

/** 文字列をファイルとしてダウンロードさせる */
export function downloadText(text: string, fileName: string) {
  // text/plain にすると，iOSでは保存名が output.nc.txt のように変わってしまう
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  // iOSでは確認ダイアログのあとで読み込まれるので，すぐには破棄しない
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
