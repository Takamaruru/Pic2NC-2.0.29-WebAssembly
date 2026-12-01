/// <reference lib="webworker" />
// WebAssembly版Pic2NCを動かすWeb Worker．
// NCデータ生成は数秒〜数十秒かかることがあるので，UIが固まらないようWorkerで実行する．
import createPic2NcModule, { type ImageProcessing, type MainModule } from '../wasm/pic2nc.js'
import type { WorkerRequest, WorkerResponse } from './protocol'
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
      const img = new M.ImageProcessing(new Uint8Array(req.rgba), req.width, req.height,
        req.filter.medianKsize, req.filter.morphologyOpen, req.filter.morphologyClose)
      if (img.empty()) {
        img.delete()
        throw new Error('画像を読み込めませんでした')
      }
      image = img
      applyRoi(img, req.roi)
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
      const img = requireImage()
      const nc = new M.NcData(img, req.params)
      try {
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
        nc.delete()   // Embindのオブジェクトは自動では解放されない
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
