/// <reference lib="webworker" />
// WebAssembly版Pic2NCを動かすWeb Worker．
// NCデータ生成は数秒〜数十秒かかることがあるので，UIが固まらないようWorkerで実行する．
import createPic2NcModule, { type ImageProcessing, type MainModule, type NcData } from '../wasm/pic2nc.js'
import type { ImageSource, WorkerRequest, WorkerResponse } from './protocol'
import type { FilterParams, GenerateResult, GrayImage, PreviewResult, Roi } from './types'

declare const self: DedicatedWorkerGlobalScope

const modulePromise: Promise<MainModule> = createPic2NcModule()
let image: ImageProcessing | null = null

function post(msg: WorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(msg, transfer)
}

function applyFilter(img: ImageProcessing, f: FilterParams) {
  img.setMedianKsize(f.medianKsize)
  img.setMorphologyOpen(f.morphologyOpen)
  img.setMorphologyClose(f.morphologyClose)
}

function applyRoi(img: ImageProcessing, roi: Roi | null) {
  if (roi) img.setRoi(Math.round(roi.x), Math.round(roi.y), Math.round(roi.width), Math.round(roi.height))
  else img.clearRoi()
}

function createImage(M: MainModule, src: ImageSource): ImageProcessing {
  const img = new M.ImageProcessing(new Uint8Array(src.rgba), src.width, src.height,
    src.filter.medianKsize, src.filter.morphologyOpen, src.filter.morphologyClose)
  if (img.empty()) {
    img.delete()
    throw new Error('画像を読み込めませんでした')
  }
  applyRoi(img, src.roi)
  return img
}

function preview(img: ImageProcessing): PreviewResult {
  img.process()
  return {
    original: img.getOriginalImage() as GrayImage,
    processed: img.getOutputImage() as GrayImage,
  }
}

function requireImage(): ImageProcessing {
  if (!image) throw new Error('画像が読み込まれていません')
  return image
}

async function handle(req: WorkerRequest): Promise<{ result: PreviewResult | GenerateResult; transfer: Transferable[] }> {
  const M = await modulePromise

  switch (req.type) {
    case 'load': {
      image?.delete()
      image = null
      const img = createImage(M, req)
      image = img
      const r = preview(img)
      return { result: r, transfer: [r.original.data.buffer, r.processed.data.buffer] }
    }
    case 'filter': {
      const img = requireImage()
      applyFilter(img, req.filter)
      const r = preview(img)
      return { result: r, transfer: [r.original.data.buffer, r.processed.data.buffer] }
    }
    case 'roi': {
      const img = requireImage()
      applyRoi(img, req.roi)
      const r = preview(img)
      return { result: r, transfer: [r.original.data.buffer, r.processed.data.buffer] }
    }
    case 'generate': {
      // source があれば生成専用の一時画像を使い，読み込み済みの image は変更しない
      const temp = req.source ? createImage(M, req.source) : null
      let nc: NcData | null = null
      try {
        temp?.process()
        nc = new M.NcData(temp ?? requireImage(), req.params)
        nc.generate((value: number) => post({ id: req.id, kind: 'progress', value }))
        const r: GenerateResult = {
          output: nc.getOutputString(),
          g0Length: nc.getG0Length(),
          g1Length: nc.getG1Length(),
          blockCount: nc.getBlockCount(),
          toolPath: nc.getToolPath() as Int32Array,
          imageWidth: nc.getImageWidth(),
          imageHeight: nc.getImageHeight(),
        }
        return { result: r, transfer: [r.toolPath.buffer] }
      } finally {
        // Embindのオブジェクトは自動では解放されない
        nc?.delete()
        temp?.delete()
      }
    }
  }
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  try {
    const { result, transfer } = await handle(req)
    post({ id: req.id, kind: 'ok', result }, transfer)
  } catch (err) {
    // WebAssemblyがabortした場合 (RuntimeError) はモジュールが使えなくなるので，作り直しが必要
    const fatal = err instanceof WebAssembly.RuntimeError
    post({ id: req.id, kind: 'error', message: err instanceof Error ? err.message : String(err), fatal })
  }
}
