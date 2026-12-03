import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Web Worker内でEmscriptenの出力(ESモジュール + import.meta.url)を使うためES形式にする
  worker: { format: 'es' },
  // 同じLAN内の他の端末 (スマホ・別PC) からも開けるように，全インターフェースで待ち受ける
  // allowedHosts: http://<Mac名>.local:5173 のようなBonjour名でのアクセスを許可する
  server: { host: true, port: 5173, allowedHosts: ['.local'] },
  preview: { host: true, port: 4173, allowedHosts: ['.local'] },
})
