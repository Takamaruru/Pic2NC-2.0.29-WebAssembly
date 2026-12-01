import { Pic2NcClient } from './client'

let shared: Pic2NcClient | null = null

/**
 * アプリ全体で共有する Pic2NcClient を返す．
 * Worker (とWebAssembly) は最初に呼ばれたときに1つだけ起動し，ページを閉じるまで使い回す．
 */
export function getPic2Nc(): Pic2NcClient {
  shared ??= new Pic2NcClient()
  return shared
}

/** コンポーネントから Pic2NcClient を使うためのフック */
export function usePic2Nc(): Pic2NcClient {
  return getPic2Nc()
}
