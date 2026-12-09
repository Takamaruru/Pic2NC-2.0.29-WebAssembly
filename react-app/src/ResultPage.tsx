import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { drawToolPath, downloadText, estimateMinutes, formatMinutes } from './pic2nc'
import { usePic2NcContext } from './Pic2NcContext'

// 青い板 (.plate) の上に描くときの色．App.css の --plate-line / --rapid と揃える
const PATH_COLORS = { g0: '#ff9b78', g1: '#e9efff' }
const TRACE_MS = 1100
const MAX_TRACE_POINTS = 20000

export default function ResultPage() {
  const navigate = useNavigate()
  const { fileName, result, isResultStale } = usePic2NcContext()
  const pathCanvas = useRef<HTMLCanvasElement>(null)

  // 加工する順番が分かるように，工具経路を始点からなぞって描く
  useEffect(() => {
    const canvas = pathCanvas.current
    if (!result || !canvas) return

    const points = result.toolPath.length / 3
    if (points > MAX_TRACE_POINTS || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      drawToolPath(canvas, result, PATH_COLORS)
      return
    }

    const start = performance.now()
    let frame = requestAnimationFrame(function trace(now) {
      const t = Math.min(1, Math.max(0, (now - start) / TRACE_MS))
      const count = Math.ceil(points * (1 - (1 - t) ** 2))
      drawToolPath(canvas, { ...result, toolPath: result.toolPath.subarray(0, count * 3) }, PATH_COLORS)
      if (t < 1) frame = requestAnimationFrame(trace)
    })
    return () => cancelAnimationFrame(frame)
  }, [result])

  if (!result) {
    return (
      <div className="panel result-empty">
        <p>まだNCデータがありません。NCパラメータの画面で生成してください。</p>
        <button type="button" className="primary" onClick={() => navigate('/params')}>
          NCパラメータを開く
        </button>
      </div>
    )
  }

  // 画面上の設定は生成後に変わっていることがあるので，生成に使ったパラメータで表示・保存する
  const { params } = result
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'output'

  return (
    <div className="result-layout">
      <figure className="plate path-plate">
        <canvas ref={pathCanvas} />
        {result.output ? (
          <figcaption className="legend">
            <span><i className="g1" />切削（G1）</span>
            <span><i className="g0" />早送り（G0）</span>
          </figcaption>
        ) : (
          <figcaption className="path-empty">
            <strong>切削点が見つかりませんでした</strong>
            加工サイズを大きくするか、前処理を弱めてから生成し直してください。
          </figcaption>
        )}
      </figure>

      <section className="panel result-panel" aria-label="結果">
        {isResultStale && (
          <p className="notice" role="status">
            設定が変更されています。これは変更前の設定で作ったデータです。反映するには、NCパラメータの画面で生成し直してください。
          </p>
        )}
        <div className="readout">
          <span>加工時間の目安</span>
          <strong>{formatMinutes(estimateMinutes(result, params.feedRate))}</strong>
          <span className="hint">分:秒</span>
        </div>
        <dl className="stats">
          <div><dt>切削距離</dt><dd>{Math.round(result.g1Length)}<small>mm</small></dd></div>
          <div><dt>早送り距離</dt><dd>{Math.round(result.g0Length)}<small>mm</small></dd></div>
          <div><dt>ブロック数</dt><dd>{result.blockCount}</dd></div>
        </dl>
        {result.output && <pre tabIndex={0} aria-label="出力データの先頭">{headLines(result.output, 100)}</pre>}
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={!result.output}
            onClick={() => downloadText(result.output, baseName + params.fileType)}
          >
            <span className="ellipsis">{baseName}</span>{params.fileType} をダウンロード
          </button>
          <button type="button" onClick={() => navigate('/params')}>戻る</button>
        </div>
      </section>
    </div>
  )
}

function headLines(text: string, n: number): string {
  let idx = -1
  for (let i = 0; i < n; i++) {
    idx = text.indexOf('\n', idx + 1)
    if (idx === -1) return text
  }
  return text.slice(0, idx) + '\n...\n'
}
