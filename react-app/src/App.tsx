// Pic2NC の使い方を示すサンプルUI．自由に書き換えてください．
// WebAssemblyの呼び出しはすべて src/pic2nc/ にまとまっています．
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import {
  DEFAULT_NC_PARAMS,
  drawGray,
  drawToolPath,
  downloadText,
  estimateMinutes,
  fileToRgba,
  filterFromSliders,
  formatMinutes,
  usePic2Nc,
  type FileType,
  type GenerateResult,
  type NcParams,
  type PreviewResult,
  type Roi,
} from './pic2nc'
import './App.css'

// 数値パラメータの入力欄 (表示名, キー, 刻み)
const NUMBER_FIELDS: [string, keyof NcParams, number][] = [
  ['加工幅 [mm]', 'workWidth', 1],
  ['加工高さ [mm]', 'workHeight', 1],
  ['リトラクト [mm]', 'retractHeight', 0.1],
  ['切削深さ [mm]', 'cuttingDepth', 0.1],
  ['主軸回転数 [rpm]', 'spindleSpeed', 100],
  ['送り速度 [mm/min]', 'feedRate', 10],
  ['オフセットX [mm]', 'offsetX', 0.1],
  ['オフセットY [mm]', 'offsetY', 0.1],
  ['オフセットZ [mm]', 'offsetZ', 0.1],
  ['無視する点数', 'numOfIgnore', 1],
  ['トレランス', 'tolerance', 0.1],
  ['工具半径 [mm]', 'cutterR', 0.1],
  ['ピックフィード [mm]', 'pickfeed', 0.01],
  ['STL高さ [mm]', 'stlHeight', 0.1],
]

export default function App() {
  const pic2nc = usePic2Nc()

  const [fileName, setFileName] = useState('')
  const [sliders, setSliders] = useState({ median: 2, open: 2, close: 2 })
  const [roi, setRoi] = useState<Roi | null>(null)
  const [params, setParams] = useState<NcParams>(DEFAULT_NC_PARAMS)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [result, setResult] = useState<GenerateResult | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')

  const originalCanvas = useRef<HTMLCanvasElement>(null)
  const processedCanvas = useRef<HTMLCanvasElement>(null)
  const pathCanvas = useRef<HTMLCanvasElement>(null)
  const previewSeq = useRef(0)  // スライダーを素早く動かしたとき，古い結果を無視するため

  const filter = filterFromSliders(sliders.median, sliders.open, sliders.close)

  // 前処理の結果を受け取る (最新のリクエスト以外は捨てる)
  async function runPreview(task: () => Promise<PreviewResult>) {
    const seq = ++previewSeq.current
    try {
      const r = await task()
      if (seq === previewSeq.current) setPreview(r)
    } catch (e) {
      setError(String(e))
    }
  }

  async function openFile(file: File) {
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
  }

  function changeSlider(key: keyof typeof sliders, value: number) {
    const next = { ...sliders, [key]: value }
    setSliders(next)
    if (preview) runPreview(() => pic2nc.setFilter(filterFromSliders(next.median, next.open, next.close)))
  }

  function changeRoi(next: Roi | null) {
    setRoi(next)
    if (preview) runPreview(() => pic2nc.setRoi(next))
  }

  async function generate() {
    setError('')
    setProgress(0)
    try {
      setResult(await pic2nc.generate(params, setProgress))
    } catch (e) {
      setError(String(e))
    } finally {
      setProgress(null)
    }
  }

  // 画像・工具経路の描画
  useEffect(() => {
    if (preview && originalCanvas.current) drawGray(originalCanvas.current, preview.original)
    if (preview && processedCanvas.current) drawGray(processedCanvas.current, preview.processed)
  }, [preview])
  useEffect(() => {
    if (result && pathCanvas.current) drawToolPath(pathCanvas.current, result)
  }, [result])

  const baseName = fileName.replace(/\.[^.]+$/, '') || 'output'
  const outputHead = result ? headLines(result.output, 100) : ''

  return (
    <main
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const f = e.dataTransfer.files[0]
        if (f) openFile(f)
      }}
    >
      <header>
        <h1>Pic2NC</h1>
        <label className="button">
          画像を開く
          <input type="file" accept="image/*" hidden
                 onChange={(e) => e.target.files?.[0] && openFile(e.target.files[0])} />
        </label>
        <span className="muted">{fileName || '画像ファイルをドロップできます'}</span>
      </header>

      {error && <p className="error">{error}</p>}

      <section className="images">
        <figure>
          <figcaption>
            元画像 (ドラッグでトリミング)
            {roi && <button onClick={() => changeRoi(null)}>リセット</button>}
          </figcaption>
          <RoiSelector canvasRef={originalCanvas} image={preview?.original ?? null} roi={roi} onChange={changeRoi} />
        </figure>
        <figure>
          <figcaption>前処理後</figcaption>
          <canvas ref={processedCanvas} className="image" />
        </figure>
        <figure>
          <figcaption>工具経路 <span className="legend"><i className="g1" />G1 <i className="g0" />G0</span></figcaption>
          <canvas ref={pathCanvas} className="image path" />
        </figure>
      </section>

      <section className="panels">
        <fieldset>
          <legend>前処理</legend>
          {([['メディアン', 'median'], ['オープニング', 'open'], ['クロージング', 'close']] as const).map(([label, key]) => (
            <label key={key}>
              {label}: {sliders[key]}
              <input type="range" min={0} max={10} value={sliders[key]}
                     onChange={(e) => changeSlider(key, Number(e.target.value))} />
            </label>
          ))}
          <p className="muted">kernel: median {filter.medianKsize} / open {filter.morphologyOpen} / close {filter.morphologyClose}</p>
        </fieldset>

        <fieldset>
          <legend>NCパラメータ</legend>
          <label>
            出力形式
            <select value={params.fileType} onChange={(e) => setParams({ ...params, fileType: e.target.value as FileType })}>
              {['.nc', '.ncd', '.dxf', '.stl'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <div className="grid">
            {NUMBER_FIELDS.map(([label, key, step]) => (
              <label key={key}>
                {label}
                <input type="number" step={step} value={params[key] as number}
                       onChange={(e) => setParams({ ...params, [key]: Number(e.target.value) })} />
              </label>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={params.enablePocketMilling}
                   onChange={(e) => setParams({ ...params, enablePocketMilling: e.target.checked })} />
            ポケット加工
          </label>
          <label className="check">
            <input type="checkbox" checked={params.enableCutterCompensation}
                   onChange={(e) => setParams({ ...params, enableCutterCompensation: e.target.checked })} />
            工具径補正
          </label>
          <button className="primary" disabled={!preview || progress !== null} onClick={generate}>
            {progress !== null ? `生成中… ${progress}%` : 'NCデータを生成'}
          </button>
          {progress !== null && <progress max={100} value={progress} />}
        </fieldset>

        {result && (
          <fieldset>
            <legend>結果</legend>
            <dl>
              <dt>ブロック数</dt><dd>{result.blockCount}</dd>
              <dt>G0距離</dt><dd>{Math.round(result.g0Length)} mm</dd>
              <dt>G1距離</dt><dd>{Math.round(result.g1Length)} mm</dd>
              <dt>加工時間</dt><dd>{formatMinutes(estimateMinutes(result, params.feedRate))}</dd>
            </dl>
            <button className="primary" disabled={!result.output}
                    onClick={() => downloadText(result.output, baseName + params.fileType)}>
              ダウンロード ({baseName}{params.fileType})
            </button>
            <pre>{outputHead || '(切削点が見つかりませんでした)'}</pre>
          </fieldset>
        )}
      </section>
    </main>
  )
}

/** 先頭 n 行だけ取り出す (Qt版と同じく表示を軽くするため) */
function headLines(text: string, n: number): string {
  let idx = -1
  for (let i = 0; i < n; i++) {
    idx = text.indexOf('\n', idx + 1)
    if (idx === -1) return text
  }
  return text.slice(0, idx) + '\n...\n'
}

/** canvas上をドラッグしてトリミング範囲 (元画像の座標) を選ぶ */
function RoiSelector({ canvasRef, image, roi, onChange }: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  image: { width: number; height: number } | null
  roi: Roi | null
  onChange: (roi: Roi | null) => void
}) {
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)

  // マウス位置 (CSSピクセル) → 画像の座標 (px)
  function toImage(e: PointerEvent, img: { width: number; height: number }) {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(img.width, ((e.clientX - r.left) / r.width) * img.width)),
      y: Math.max(0, Math.min(img.height, ((e.clientY - r.top) / r.height) * img.height)),
    }
  }

  const shown = drag
    ? { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) }
    : roi

  return (
    <div className="roi">
      <canvas
        ref={canvasRef}
        className="image"
        onPointerDown={(e) => {
          if (!image) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = toImage(e, image)
          setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
        }}
        onPointerMove={(e) => {
          if (!drag || !image) return
          const p = toImage(e, image)
          setDrag({ ...drag, x1: p.x, y1: p.y })
        }}
        onPointerUp={() => {
          if (shown && shown.width > 4 && shown.height > 4) onChange(shown)
          setDrag(null)
        }}
      />
      {shown && image && (
        <div className="roi-rect" style={{
          left: `${(shown.x / image.width) * 100}%`,
          top: `${(shown.y / image.height) * 100}%`,
          width: `${(shown.width / image.width) * 100}%`,
          height: `${(shown.height / image.height) * 100}%`,
        }} />
      )}
    </div>
  )
}
