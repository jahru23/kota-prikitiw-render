#!/usr/bin/env python3
"""Render a frame range [start..end] via headless Chromium (SwiftShader) into three/frames/."""
import argparse
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time


def find_browser():
    for name in ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'):
        p = shutil.which(name)
        if p:
            return p
    sys.exit('No Chrome/Chromium binary found')


def kill_proc(proc):
    if proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        proc.kill()


def run_attempt(browser, url, state, stall_s=240):
    profile = tempfile.mkdtemp(prefix='gh-render-')
    for k in ('status', 'done', 'last', 'frames'):
        state.pop(k, None)
    state['t'] = time.time()
    flags = [
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--user-data-dir=' + profile,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--mute-audio',
        '--hide-scrollbars',
        '--window-size=1080,1920',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-features=Translate,MediaRouter',
        '--disable-gpu',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
    ]
    proc = subprocess.Popen([browser] + flags + [url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0, shown, result = time.time(), 0.0, 'stalled'
    try:
        while True:
            time.sleep(1.0)
            st = state.get('status')
            if st and st.get('error'):
                print('page error:', st['error'], flush=True)
                result = 'error'
                break
            if state.get('done'):
                r = str(state['done'].get('result', ''))
                result = 'done' if r.startswith('ok') else 'failed:' + r
                break
            if proc.poll() is not None and not state.get('done'):
                print('browser exited early, code', proc.returncode, flush=True)
                result = 'exited'
                break
            limit = 90 if not st else stall_s
            if time.time() - state['t'] > limit:
                print('stalled for %ds' % limit, flush=True)
                result = 'stalled'
                break
            if st and state.get('frames') and time.time() - shown >= 5.0:
                n = state['frames']
                tot = st['last'] - st['first'] + 1
                el = time.time() - t0
                eta = (el / n) * max(0, tot - n)
                print(f'  {n}/{tot} frames  {1000 * el / n:.0f} ms/frame  eta {eta:.0f}s  last={state.get("last")}', flush=True)
                shown = time.time()
    finally:
        kill_proc(proc)
        time.sleep(0.5)
        shutil.rmtree(profile, ignore_errors=True)
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--start', type=int, required=True)
    ap.add_argument('--end', type=int, required=True)
    ap.add_argument('--port', type=int, default=8810)
    ap.add_argument('--mb', type=int, default=1)
    ap.add_argument('--scene', default='scene.js')
    a = ap.parse_args()

    repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    three = os.path.join(repo, 'three')
    out_dir = os.path.join(three, 'frames')
    os.makedirs(out_dir, exist_ok=True)

    spec = importlib.util.spec_from_file_location('project_serve', os.path.join(three, 'serve.py'))
    serve_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(serve_mod)
    state = {}
    srv, state = serve_mod.serve(a.port, out_dir, state, quiet=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    browser = find_browser()
    print(f'browser: {browser} | range: {a.start}-{a.end} | mb={a.mb}', flush=True)

    cur = a.start
    for attempt in range(1, 5):
        url = f'http://127.0.0.1:{a.port}/three/index.html?scene={a.scene}&export={cur}-{a.end}&mb={a.mb}'
        print(f'attempt {attempt}: {url}', flush=True)
        res = run_attempt(browser, url, state, stall_s=240)
        print(f'attempt {attempt} result: {res} (last={state.get("last")})', flush=True)
        if res == 'done':
            break
        missing = [
            f for f in range(a.start, a.end + 1)
            if not (os.path.isfile(os.path.join(out_dir, f'f_{f:04d}.png'))
                    and os.path.getsize(os.path.join(out_dir, f'f_{f:04d}.png')) > 0)
        ]
        if not missing:
            break
        cur = missing[0]

    srv.shutdown()

    missing = [
        f for f in range(a.start, a.end + 1)
        if not (os.path.isfile(os.path.join(out_dir, f'f_{f:04d}.png'))
                and os.path.getsize(os.path.join(out_dir, f'f_{f:04d}.png')) > 0)
    ]
    if missing:
        sys.exit(f'ERROR: missing {len(missing)} frames, first few: {missing[:10]}')
    print(f'OK: verified all {a.end - a.start + 1} frames ({a.start}-{a.end})', flush=True)


if __name__ == '__main__':
    main()
