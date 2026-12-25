"""Preview server for a blocky-avatar three.js project, and the receiver for exported frames.

    python three/serve.py [port] [--out three/frames]

Serves the PROJECT folder (the parent of three/) on 127.0.0.1 only, so the player can read ../audio, ../shots.json and
../captions.json. Open:
    http://localhost:8800/                 -> the preview player (three/player.html)
    http://localhost:8800/three/?f=45      -> the scene alone at frame 45 (editing, stills)
POST /frame?i=N  -> <out>/f_NNNN.png        (exported frames)
POST /status     -> render status from the page (WebGL renderer, errors), used by render.py
POST /done       -> the page finished an export
No caching, so an edit shows on the next reload.
"""
import argparse
import http.server
import json
import os
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SUB = os.path.basename(HERE)


def make_handler(out_dir, state):
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kw):
            super().__init__(*args, directory=ROOT, **kw)

        def do_GET(self):
            if urllib.parse.urlparse(self.path).path == '/':
                self.send_response(302)
                self.send_header('Location', '/%s/player.html' % urllib.parse.quote(SUB))
                self.end_headers()
                return
            rng = self.headers.get('Range')
            path = self.translate_path(self.path)
            if rng and rng.startswith('bytes=') and os.path.isfile(path):
                return self._range(path, rng)          # browsers need byte ranges to seek inside audio/video
            super().do_GET()

        def end_headers(self):
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Accept-Ranges', 'bytes')
            http.server.SimpleHTTPRequestHandler.end_headers(self)

        def _range(self, path, rng):
            size = os.path.getsize(path)
            a, _, b = rng[6:].split(',')[0].strip().partition('-')
            try:
                if a == '':
                    start, end = max(0, size - int(b)), size - 1
                else:
                    start, end = int(a), (int(b) if b else size - 1)
            except ValueError:
                start, end = 0, size - 1
            end = min(end, size - 1)
            if start > end:
                self.send_response(416)
                self.send_header('Content-Range', 'bytes */%d' % size)
                self.end_headers()
                return
            self.send_response(206)
            self.send_header('Content-Type', self.guess_type(path))
            self.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
            self.send_header('Content-Length', str(end - start + 1))
            self.end_headers()
            with open(path, 'rb') as f:
                f.seek(start)
                left = end - start + 1
                while left > 0:
                    chunk = f.read(min(1 << 16, left))
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError):
                        return
                    left -= len(chunk)

        def _reply(self, code, body=b'ok'):
            self.send_response(code)
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            u = urllib.parse.urlparse(self.path)
            n = int(self.headers.get('Content-Length') or 0)
            data = self.rfile.read(n) if n else b''
            if u.path == '/frame':
                try:
                    i = int(urllib.parse.parse_qs(u.query).get('i', ['x'])[0])
                except ValueError:
                    return self._reply(400, b'bad index')
                if not 0 <= i < 10 ** 6:
                    return self._reply(400, b'bad index')
                os.makedirs(out_dir, exist_ok=True)
                with open(os.path.join(out_dir, 'f_%04d.png' % i), 'wb') as f:
                    f.write(data)
                state['frames'] = state.get('frames', 0) + 1
                state['last'] = i
                state['t'] = time.time()
                return self._reply(200)
            if u.path in ('/status', '/done'):
                try:
                    msg = json.loads(data or b'{}')
                except ValueError:
                    msg = {}
                state[u.path[1:]] = msg
                state['t'] = time.time()
                if u.path == '/status' and 'quiet' not in state:
                    print('page:', msg, flush=True)
                return self._reply(200)
            return self._reply(404, b'not found')

        def log_message(self, *args):
            pass
    return H


def serve(port, out_dir, state=None, quiet=False):
    state = {} if state is None else state
    if quiet:
        state['quiet'] = True
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), make_handler(os.path.abspath(out_dir), state))
    return srv, state


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('port', nargs='?', type=int, default=8800)
    ap.add_argument('--out', default=os.path.join(HERE, 'frames'))
    a = ap.parse_args()
    srv, _ = serve(a.port, a.out)
    print('serving %s on http://localhost:%d/  (player)  |  /%s/?f=1 (scene)  |  frames -> %s'
          % (ROOT, a.port, SUB, os.path.abspath(a.out)), flush=True)
    srv.serve_forever()
