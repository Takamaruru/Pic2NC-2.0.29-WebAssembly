// WebAssembly版Pic2NCをPromiseで呼び出すクライアント．
// 処理はすべてWeb Worker内で実行されるので，メインスレッド(UI)は固まらない．
import type { WorkerRequest, WorkerResponse } from './protocol'
import type { FilterParams, GenerateResult, GenerateSource, NcParams, PreviewResult, Roi } from './types'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** Workerへ転送できる ArrayBuffer を取り出す (配列がバッファの一部だけを指す場合はコピーする) */
function toTransferable(rgba: Uint8ClampedArray | Uint8Array): ArrayBuffer {
  return rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength
    ? (rgba.buffer as ArrayBuffer)
    : (rgba.slice().buffer as ArrayBuffer)
}

interface Pending {
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  onProgress?: (value: number) => void
}

export class Pic2NcClient {
  private worker: Worker
  private nextId = 1
  private pending = new Map<number, Pending>()

  constructor() {
    this.worker = this.spawn()
  }

  /**
   * 画像を読み込み，前処理した結果を返す．
   * @param rgba  canvasの ImageData.data と同じ RGBA 配列 (中身はWorkerへ転送され，呼び出し後は空になる)
   */
  loadImage(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number,
            filter: FilterParams, roi: Roi | null = null): Promise<PreviewResult> {
    const buf = toTransferable(rgba)
    return this.request({ type: 'load', rgba: buf, width, height, filter, roi }, [buf]) as Promise<PreviewResult>
  }

  /** 前処理のパラメータを変えて再処理する */
  setFilter(filter: FilterParams): Promise<PreviewResult> {
    return this.request({ type: 'filter', filter }) as Promise<PreviewResult>
  }

  /** トリミング範囲を設定して再処理する (null で解除) */
  setRoi(roi: Roi | null): Promise<PreviewResult> {
    return this.request({ type: 'roi', roi }) as Promise<PreviewResult>
  }

  /**
   * NCデータ (Gコード / DXF / STL) を生成する．
   * @param source  指定すると，loadImage で読み込んだ画像の代わりにこの画像から生成する (読み込み済みの画像は変わらない)
   */
  generate(params: NcParams, onProgress?: (percent: number) => void,
           source?: GenerateSource): Promise<GenerateResult> {
    if (!source) {
      return this.request({ type: 'generate', params, source: null }, [], onProgress) as Promise<GenerateResult>
    }
    const buf = toTransferable(source.rgba)
    return this.request({ type: 'generate', params, source: { ...source, rgba: buf } }, [buf], onProgress) as Promise<GenerateResult>
  }

  /** Workerを終了する (コンポーネントのアンマウント時に呼ぶ) */
  dispose() {
    this.worker.terminate()
    this.rejectAll(new Error('Pic2NcClient was disposed'))
  }

  private spawn(): Worker {
    const worker = new Worker(new URL('./pic2nc.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => this.onMessage(e.data)
    worker.onerror = (e) => {
      this.rejectAll(new Error(e.message || 'Worker error'))
    }
    return worker
  }

  private onMessage(msg: WorkerResponse) {
    const p = this.pending.get(msg.id)
    if (!p) return
    if (msg.kind === 'progress') {
      p.onProgress?.(msg.value)
      return
    }
    this.pending.delete(msg.id)
    if (msg.kind === 'ok') {
      p.resolve(msg.result)
    } else {
      if (msg.fatal) {
        // WebAssemblyがabortした: Workerを作り直す (読み込んだ画像は失われる)
        this.worker.terminate()
        this.rejectAll(new Error('Pic2NCの処理が異常終了しました．画像を読み込み直してください．'))
        this.worker = this.spawn()
      }
      p.reject(new Error(msg.message))
    }
  }

  private rejectAll(err: Error) {
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
  }

  private request(body: DistributiveOmit<WorkerRequest, 'id'>, transfer: Transferable[] = [],
                  onProgress?: (value: number) => void): Promise<unknown> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress })
      this.worker.postMessage({ ...body, id } as WorkerRequest, transfer)
    })
  }
}
