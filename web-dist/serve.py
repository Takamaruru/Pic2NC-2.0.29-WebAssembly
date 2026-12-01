#!/usr/bin/env python3
"""Pic2NC (WebAssembly版) を配信する簡易サーバー．

使い方: python3 serve.py [ポート番号] [待ち受けアドレス]
例:     python3 serve.py 3050 0.0.0.0
"""
import functools
import http.server
import os
import sys

port = int(sys.argv[1]) if len(sys.argv) > 1 else 3050
bind = sys.argv[2] if len(sys.argv) > 2 else "0.0.0.0"
root = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    # Pythonのバージョンによっては.wasmのMIMEタイプが登録されていないので明示する．
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "application/javascript",
    }


handler = functools.partial(Handler, directory=root)
with http.server.ThreadingHTTPServer((bind, port), handler) as httpd:
    print(f"Serving {root} on http://{bind}:{port}/", flush=True)
    httpd.serve_forever()
