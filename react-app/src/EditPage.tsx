import { useState, type CSSProperties, type DragEvent, type PointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { type GrayImage, type Roi } from './pic2nc'
import { usePic2NcContext } from './Pic2NcContext'
import GrayCanvas from './GrayCanvas'
import { BrushToolPath } from './Logo'

const SLIDERS = [
  ['median', 'メディアン', '細かいノイズを除去'],
  ['open', 'オープニング', '線のかすれをつなぐ'],
  ['close', 'クロージング', '紙の汚れを除去'],
] as const

async function resizeImageFile(file: File, maxSize = 1280, quality = 0.9): Promise<File> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const maxDim = Math.max(width, height)

    if (maxDim <= maxSize) {
      return file
    }

    const scale = maxSize / maxDim
    const targetWidth = Math.max(1, Math.round(width * scale))
    const targetHeight = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight

    const ctx = canvas.getContext('2d')
    if (!ctx) return file

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight)

    const outputType =
      file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg'

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, outputType, outputType === 'image/png' ? undefined : quality)
    })

    if (!blob) return file

    return new File([blob], file.name, {
      type: outputType,
      lastModified: file.lastModified,
    })
  } finally {
    bitmap.close()
  }
}

export default function EditPage() {
  const navigate = useNavigate()
  const { fileName, sliders, roi, preview, openFile, clearImage, changeSlider, changeRoi } =
    usePic2NcContext()
  const [isLoading, setIsLoading] = useState(false)
  // 指で触る端末では，ページのスクロールと区別するため「切り抜く」を押したときだけ範囲を選べる
  const [isCropping, setIsCropping] = useState(false)

  async function handleFileSelect(file: File) {
    setIsLoading(true)
    try {
      // 縮小できないファイル (画像でないなど) はそのまま渡し，openFile にエラーを表示させる
      await openFile(await resizeImageFile(file, 1280).catch(() => file))
    } finally {
      setIsLoading(false)
    }
  }

  if (isLoading || !preview) {
    return <OpenPlate isLoading={isLoading} onSelect={(file) => void handleFileSelect(file)} />
  }

  return (
    <div className="edit-layout">
      <figure className="panel">
        <figcaption className="panel-head">
          <span className="panel-title">元画像</span>
          <span className="file-name" title={fileName}>{fileName}</span>
        </figcaption>
        <div className={`stage ${isCropping ? 'is-cropping' : ''}`}>
          <RoiSelector
            image={preview.original}
            roi={roi}
            allowTouch={isCropping}
            onChange={(next) => {
              setIsCropping(false)
              changeRoi(next)
            }}
          />
        </div>
        <div className="panel-foot">
          {roi ? (
            <button type="button" onClick={() => changeRoi(null)}>切り抜きを解除</button>
          ) : (
            <>
              <span className="hint mouse-only">ドラッグで正方形に切り抜き</span>
              {isCropping ? (
                <span className="hint touch-only">画像を斜めになぞってください</span>
              ) : (
                <button type="button" className="touch-only" onClick={() => setIsCropping(true)}>切り抜く</button>
              )}
            </>
          )}
          {isCropping ? (
            <button type="button" onClick={() => setIsCropping(false)}>やめる</button>
          ) : (
            <button type="button" onClick={clearImage}>画像を削除</button>
          )}
        </div>
      </figure>

      <figure className="panel">
        <figcaption className="panel-head">
          <span className="panel-title">前処理後</span>
        </figcaption>
        <div className="stage">
          <GrayCanvas image={preview.processed} className="fit" style={aspect(preview.processed)} />
        </div>
        <div className="panel-foot note">
          <span className="hint">黒い部分の輪郭が工具経路になります</span>
        </div>
      </figure>

      <section className="panel controls" aria-labelledby="filter-title">
        <h2 className="panel-title" id="filter-title">前処理</h2>
        <div className="sliders">
          {SLIDERS.map(([key, label, description]) => (
            <label key={key} className="slider">
              <span className="slider-label">{label}</span>
              <output>{sliders[key]}</output>
              <input
                type="range"
                min={0}
                max={10}
                value={sliders[key]}
                style={{ '--fill': sliders[key] / 10 } as CSSProperties}
                onChange={(e) => changeSlider(key, Number(e.target.value))}
              />
              <span className="hint">{description}</span>
            </label>
          ))}
        </div>
        <div className="actions">
          <button type="button" className="primary" onClick={() => navigate('/params')}>
            次へ：NCパラメータ
          </button>
        </div>
      </section>
    </div>
  )
}

/** 画像の縦横比を保って正方形の枠 (.stage) に収めるためのCSS変数 */
function aspect(image: { width: number; height: number }) {
  return { '--ar': image.width / image.height } as CSSProperties
}

/** 画像を開く前の画面．全体がファイル選択ボタン兼ドロップ先になる */
function OpenPlate({ isLoading, onSelect }: { isLoading: boolean; onSelect: (file: File) => void }) {
  const [isOver, setIsOver] = useState(false)

  if (isLoading) {
    return <div className="plate open-plate is-loading" aria-live="polite">読み込み中</div>
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    e.stopPropagation() // AppLayout 側のドロップ処理と二重に読み込まないようにする
    setIsOver(false)
    const file = e.dataTransfer.files[0]
    if (file) onSelect(file)
  }

  return (
    <label
      className={`plate open-plate ${isOver ? 'is-over' : ''}`}
      onDragEnter={() => setIsOver(true)}
      onDragOver={() => setIsOver(true)}
      onDragLeave={() => setIsOver(false)}
      onDrop={handleDrop}
    >
      <span className="open-copy">
        <strong>画像から、工具経路をつくる。</strong>
        <span>手書きの文字やロゴの画像を、NC・DXF・STLデータに変換します。</span>
        <span className="open-action">
          <span className="open-button">画像を選ぶ</span>
          <span className="open-drop">またはここにドロップ</span>
        </span>
      </span>
      <BrushToolPath />
      <input
        type="file"
        accept="image/*"
        className="visually-hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onSelect(file)
          e.target.value = ''
        }}
      />
    </label>
  )
}

/** 画像の上をドラッグして，正方形のトリミング範囲 (元画像の座標) を選ぶ */
function RoiSelector({ image, roi, allowTouch, onChange }: {
  image: GrayImage
  roi: Roi | null
  allowTouch: boolean
  onChange: (roi: Roi | null) => void
}) {
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)

  function toImage(e: PointerEvent, img: { width: number; height: number }) {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(img.width, ((e.clientX - r.left) / r.width) * img.width)),
      y: Math.max(0, Math.min(img.height, ((e.clientY - r.top) / r.height) * img.height)),
    }
  }

  function toSquareRoi(
    d: { x0: number; y0: number; x1: number; y1: number },
    img: { width: number; height: number },
  ): Roi {
    const dx = d.x1 - d.x0
    const dy = d.y1 - d.y0
    const signX = dx >= 0 ? 1 : -1
    const signY = dy >= 0 ? 1 : -1

    let size = Math.max(Math.abs(dx), Math.abs(dy))

    const maxW = signX >= 0 ? img.width - d.x0 : d.x0
    const maxH = signY >= 0 ? img.height - d.y0 : d.y0
    size = Math.max(0, Math.min(size, maxW, maxH))

    const xEnd = d.x0 + signX * size
    const yEnd = d.y0 + signY * size

    return {
      x: Math.min(d.x0, xEnd),
      y: Math.min(d.y0, yEnd),
      width: size,
      height: size,
    }
  }

  const shown = drag ? toSquareRoi(drag, image) : roi

  return (
    <div className="roi fit" style={aspect(image)}>
      <GrayCanvas
        image={image}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' && !allowTouch) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = toImage(e, image)
          setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
        }}
        onPointerMove={(e) => {
          if (!drag) return
          const p = toImage(e, image)
          setDrag({ ...drag, x1: p.x, y1: p.y })
        }}
        onPointerUp={(e) => {
          if (!drag) return
          // 直前の移動がまだ描画に反映されていないことがあるので，離した位置から計算し直す
          const p = toImage(e, image)
          const next = toSquareRoi({ ...drag, x1: p.x, y1: p.y }, image)
          if (next.width > 4) onChange(next)
          setDrag(null)
        }}
        onPointerCancel={() => setDrag(null)}
      />
      {shown && shown.width > 0 && (
        <div
          className="roi-rect"
          style={{
            left: `${(shown.x / image.width) * 100}%`,
            top: `${(shown.y / image.height) * 100}%`,
            width: `${(shown.width / image.width) * 100}%`,
            height: `${(shown.height / image.height) * 100}%`,
          }}
        />
      )}
    </div>
  )
}
