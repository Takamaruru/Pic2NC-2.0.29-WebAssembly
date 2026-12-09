import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  DEFAULT_NC_PARAMS,
  fileToRgba,
  filterFromSliders,
  usePic2Nc,
  type GenerateResult,
  type GrayImage,
  type NcParams,
  type PreviewResult,
  type Roi,
} from './pic2nc'

export type SlidersState = {
  median: number
  open: number
  close: number
}

// 1mm あたりのピクセル数（例: 50mm × 50mm → 500px × 500px）
const PX_PER_MM = 10

// 長辺の最小ピクセル数。前処理の強さはピクセル単位なので、加工サイズに合わせて縮小しすぎると
// 線がノイズとして消えてしまう。既定の 40mm と同じ 400px を下限にする
const MIN_LONG_SIDE_PX = 400

/** 生成結果と、その生成に使ったパラメータ */
export type Generated = GenerateResult & { params: NcParams }

type Pic2NcContextValue = {
  fileName: string
  sliders: SlidersState
  filter: ReturnType<typeof filterFromSliders>
  roi: Roi | null
  params: NcParams
  setParams: (next: NcParams) => void
  preview: PreviewResult | null
  result: Generated | null
  /** result を生成したあとで、設定が変更されたか */
  isResultStale: boolean
  progress: number | null
  error: string
  openFile: (file: File) => Promise<void>
  clearImage: () => void
  changeSlider: (key: keyof SlidersState, value: number) => void
  changeRoi: (next: Roi | null) => void
  generate: () => Promise<boolean>
}

const Pic2NcContext = createContext<Pic2NcContextValue | null>(null)

/**
 * GrayImage の area の範囲を切り出して、指定したピクセルサイズ (targetW x targetH) にリサイズし、
 * RGBA (Uint8ClampedArray) を返す
 */
function grayImageToResizedRgba(
  gray: GrayImage,
  area: Roi,
  targetW: number,
  targetH: number,
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const width = Math.max(1, Math.round(targetW))
  const height = Math.max(1, Math.round(targetH))

  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = gray.width
  srcCanvas.height = gray.height
  const srcCtx = srcCanvas.getContext('2d')
  if (!srcCtx) {
    throw new Error('元画像用Canvasのコンテキストを取得できませんでした')
  }

  const srcImgData = srcCtx.createImageData(gray.width, gray.height)
  for (let i = 0; i < gray.data.length; i++) {
    const v = gray.data[i]
    const idx = i * 4
    srcImgData.data[idx] = v
    srcImgData.data[idx + 1] = v
    srcImgData.data[idx + 2] = v
    srcImgData.data[idx + 3] = 255
  }
  srcCtx.putImageData(srcImgData, 0, 0)

  const dstCanvas = document.createElement('canvas')
  dstCanvas.width = width
  dstCanvas.height = height
  const dstCtx = dstCanvas.getContext('2d')
  if (!dstCtx) {
    throw new Error('リサイズ用Canvasのコンテキストを取得できませんでした')
  }

  dstCtx.imageSmoothingEnabled = true
  dstCtx.imageSmoothingQuality = 'high'
  dstCtx.drawImage(srcCanvas, area.x, area.y, area.width, area.height, 0, 0, width, height)

  const dstImgData = dstCtx.getImageData(0, 0, width, height)
  return {
    rgba: new Uint8ClampedArray(dstImgData.data),
    width,
    height,
  }
}

/** 切り抜き範囲を整数にして、画像の中に収める */
function clampRoi(roi: Roi, image: GrayImage): Roi {
  const x = Math.max(0, Math.min(image.width - 1, Math.round(roi.x)))
  const y = Math.max(0, Math.min(image.height - 1, Math.round(roi.y)))
  return {
    x,
    y,
    width: Math.max(1, Math.min(image.width - x, Math.round(roi.width))),
    height: Math.max(1, Math.min(image.height - y, Math.round(roi.height))),
  }
}

export function Pic2NcProvider({ children }: { children: ReactNode }) {
  const pic2nc = usePic2Nc()

  const [fileName, setFileName] = useState('')
  const [sliders, setSliders] = useState<SlidersState>({ median: 2, open: 2, close: 2 })
  const [roi, setRoi] = useState<Roi | null>(null)
  const [params, setParams] = useState<NcParams>(DEFAULT_NC_PARAMS)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [result, setResult] = useState<Generated | null>(null)
  const [resultKey, setResultKey] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')

  const previewSeq = useRef(0)
  const imageSeq = useRef(0) // 生成中に別の画像が開かれたことを検出するため
  const filter = filterFromSliders(sliders.median, sliders.open, sliders.close)
  const settingsKey = JSON.stringify([params, sliders, roi])

  const runPreview = useCallback(async (task: () => Promise<PreviewResult>) => {
    const seq = ++previewSeq.current
    try {
      const r = await task()
      if (seq === previewSeq.current) setPreview(r)
    } catch (e) {
      setError(String(e))
    }
  }, [])

  const openFile = useCallback(
    async (file: File) => {
      imageSeq.current += 1
      setError('')
      setResult(null)
      setRoi(null)
      setFileName(file.name)
      try {
        const { rgba, width, height } = await fileToRgba(file)
        await runPreview(() => pic2nc.loadImage(rgba, width, height, filter))
      } catch {
        setError(`画像を読み込めませんでした: ${file.name}`)
      }
    },
    [filter, pic2nc, runPreview],
  )

  const clearImage = useCallback(() => {
    previewSeq.current += 1
    imageSeq.current += 1
    setFileName('')
    setRoi(null)
    setPreview(null)
    setResult(null)
    setError('')
  }, [])

  const changeSlider = useCallback(
    (key: keyof SlidersState, value: number) => {
      const next = { ...sliders, [key]: value }
      setSliders(next)
      if (preview) {
        runPreview(() =>
          pic2nc.setFilter(filterFromSliders(next.median, next.open, next.close)),
        )
      }
    },
    [pic2nc, preview, runPreview, sliders],
  )

  const changeRoi = useCallback(
    (next: Roi | null) => {
      setRoi(next)
      if (preview) {
        runPreview(() => pic2nc.setRoi(next))
      }
    },
    [pic2nc, preview, runPreview],
  )

  const generate = useCallback(async () => {
    if (!preview?.original) {
      setError('先に画像を読み込んでください')
      return false
    }

    if (!(params.workWidth > 0 && params.workHeight > 0)) {
      setError('加工サイズの幅と高さに、0より大きい値を入力してください')
      return false
    }

    setError('')
    setProgress(0)
    const seq = imageSeq.current

    try {
      const { original } = preview
      const area = roi ? clampRoi(roi, original) : { x: 0, y: 0, width: original.width, height: original.height }

      // 縦横比を維持したまま加工範囲 (workWidth x workHeight) に収めたときの、元画像 1px の長さ [mm]
      const mmPerPx = Math.min(params.workWidth / area.width, params.workHeight / area.height)
      const longSideMm = Math.max(area.width, area.height) * mmPerPx
      const scale = mmPerPx * Math.max(PX_PER_MM, MIN_LONG_SIDE_PX / longSideMm)

      // リサイズした画像は生成だけに使う。元画像 (preview / roi) を上書きすると、
      // 生成を繰り返すたびに画像が劣化して工具経路が壊れる。
      // 先に切り抜いてから拡大縮小する (逆だと、狭い範囲を切り抜いたとき画像全体が巨大になる)
      const resized = grayImageToResizedRgba(original, area, area.width * scale, area.height * scale)
      const res = await pic2nc.generate(params, setProgress, { ...resized, filter, roi: null })

      if (seq !== imageSeq.current) return false // 生成中に別の画像が開かれた
      setResult({ ...res, params })
      setResultKey(settingsKey)
      return true
    } catch (e) {
      setError(String(e))
      return false
    } finally {
      setProgress(null)
    }
  }, [filter, params, pic2nc, preview, roi, settingsKey])

  return (
    <Pic2NcContext.Provider
      value={{
        fileName,
        sliders,
        filter,
        roi,
        params,
        setParams,
        preview,
        result,
        isResultStale: result !== null && resultKey !== settingsKey,
        progress,
        error,
        openFile,
        clearImage,
        changeSlider,
        changeRoi,
        generate,
      }}
    >
      {children}
    </Pic2NcContext.Provider>
  )
}

export function usePic2NcContext() {
  const ctx = useContext(Pic2NcContext)
  if (!ctx) throw new Error('usePic2NcContext must be used inside Pic2NcProvider')
  return ctx
}