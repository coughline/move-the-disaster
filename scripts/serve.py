"""Preview the page at http://127.0.0.1:8767. Usage: uv run --no-project python scripts/serve.py"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = SimpleHTTPRequestHandler.extensions_map | {".mjs": "text/javascript", ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


ThreadingHTTPServer(("127.0.0.1", 8767), partial(Handler, directory=Path(__file__).parent.parent / "docs")).serve_forever()
