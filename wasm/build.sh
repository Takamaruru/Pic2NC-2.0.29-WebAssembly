#!/usr/bin/env bash
# Pic2NCのコア(画像処理・NCデータ生成)をWebAssemblyにビルドして react-app/src/wasm/ に出力する．
#
# 必要なもの:
#   - emsdk          (既定: ~/emsdk，環境変数 EMSDK で変更可)
#   - OpenCV(wasm版)  (既定: ~/opencv-wasm/install，環境変数 OPENCV_WASM_PREFIX で変更可)
#
# 使い方: ./wasm/build.sh   または   cd react-app && npm run build:wasm
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v emcc >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  source "${EMSDK:-$HOME/emsdk}/emsdk_env.sh" >/dev/null 2>&1
fi

OPENCV="${OPENCV_WASM_PREFIX:-$HOME/opencv-wasm/install}"
OUT_DIR="../react-app/src/wasm"
mkdir -p "$OUT_DIR"

emcc \
  core/imageprocessing.cpp \
  core/ncdata.cpp \
  ../src/cuttingpoint.cpp \
  bindings.cpp \
  -std=c++17 -O3 \
  -I"$OPENCV/include/opencv4" \
  -L"$OPENCV/lib" -lopencv_imgproc -lopencv_core \
  -L"$OPENCV/lib/opencv4/3rdparty" -lzlib \
  -lembind \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sEXPORT_NAME=createPic2NcModule \
  -sENVIRONMENT=web,worker \
  -sALLOW_MEMORY_GROWTH=1 \
  -sMAXIMUM_MEMORY=4GB \
  --emit-tsd pic2nc.d.ts \
  -o "$OUT_DIR/pic2nc.js"

echo "Built: $(cd "$OUT_DIR" && pwd)/pic2nc.{js,wasm,d.ts}"
