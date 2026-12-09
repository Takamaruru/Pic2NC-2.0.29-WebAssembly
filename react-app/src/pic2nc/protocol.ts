// メインスレッド <-> Worker 間のメッセージ定義 (内部用)
import type { FilterParams, GenerateResult, NcParams, PreviewResult, Roi } from './types'

export interface ImageSource {
  rgba: ArrayBuffer
  width: number
  height: number
  filter: FilterParams
  roi: Roi | null
}

export type WorkerRequest =
  | ({ id: number; type: 'load' } & ImageSource)
  | { id: number; type: 'filter'; filter: FilterParams }
  | { id: number; type: 'roi'; roi: Roi | null }
  | { id: number; type: 'generate'; params: NcParams; source: ImageSource | null }

export type WorkerResponse =
  | { id: number; kind: 'progress'; value: number }
  | { id: number; kind: 'ok'; result: PreviewResult | GenerateResult }
  | { id: number; kind: 'error'; message: string; fatal: boolean }
