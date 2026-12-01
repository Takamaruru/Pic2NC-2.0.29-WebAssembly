import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Web Worker内でEmscriptenの出力(ESモジュール + import.meta.url)を使うためES形式にする
  worker: { format: 'es' },
})
