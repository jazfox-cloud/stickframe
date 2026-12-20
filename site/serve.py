"""Local preview of the isolated static site. No upload or API handlers."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from io import BytesIO
import re

ROOT = Path(__file__).resolve().parents[1] / 'kit-static'


class Preview(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_head(self):
        # First-play scene jumps need byte ranges, as on the deployed site.
        path = Path(self.translate_path(self.path))
        match = re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
        if not (match and path.suffix == '.mp4' and path.is_file()):
            return super().send_head()
        size = path.stat().st_size
        start = int(match[1])
        end = min(size - 1, int(match[2] or size - 1))
        if start > end:
            self.send_response(416)
            self.send_header('Content-Range', f'bytes */{size}')
            self.end_headers()
            return None
        length = end - start + 1
        self.send_response(206)
        self.send_header('Content-Type', 'video/mp4')
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(length))
        self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        self.end_headers()
        with path.open('rb') as f:
            f.seek(start)
            return BytesIO(f.read(length))

    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('X-Robots-Tag', 'noindex')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def list_directory(self, path):
        return self.send_error(404)

    def send_error(self, code, *args):
        if code != 404:
            return super().send_error(code, *args)
        body = (ROOT / '404.html').read_bytes()
        self.send_response(404)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)


if __name__ == '__main__':
    if not (ROOT / 'index.html').is_file():
        raise SystemExit('Build first with node site/build.mjs')
    ThreadingHTTPServer(('127.0.0.1', 8936), Preview).serve_forever()
