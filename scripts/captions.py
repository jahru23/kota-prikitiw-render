"""Pop captions burned into the video: one word (or a 2-3 word chunk) at a time, comic capitals, outline, pop-in,
keywords in yellow (the kids-Shorts look). The preview player (three/lib/captions.js) uses the same rules and the
same captions.json, so the preview shows what gets burned in.

    python captions.py render/film.mp4 --config captions.json --out render/film_captions.mp4 [--encoder auto]
    python captions.py render/film.mp4 --words audio/words.json --keys PHASE,HUG --out ...   (without a config)

captions.json (paths relative to it):
{ "words": "audio/words.json", "script": "narration.txt", "keys": ["PHASE", "HUG"], "y": 1240, "size": 160,
  "chunk": 1, "font": "Bangers", "extra": [{ "words": "audio/words_signoff.json", "t": 35.35, "y": 330, "keys": ["SUBSCRIBE"] }] }
words     word timings from word_times.py ({"words": [{"w", "s", "e"}]}, seconds)
script    the narration text: when its word count matches, its spelling is shown instead of the recogniser's
chunk     up to N words per caption (1 = one word at a time; 3 for fast narration); breaks at punctuation and pauses
safe      margin on each side, as a fraction of the width (default 0.15: text stays in the middle 70%); a wider caption
          is split into two balanced lines, and shrunk only if one line is still too wide
y         caption centre in pixels from the top of the 1080x1920 frame (1240 = above the Shorts UI, below most faces)
font      Bangers (SIL OFL 1.1) ships with the skill in starter/lib/fonts; nothing to install
"""
import argparse
import json
import os
import re
import subprocess
import sys

SIZE = 160      # default caption size (libass size on the 1080x1920 frame); outline and shadow scale with it
SAFE = 0.15     # safe margin on each side: captions stay inside the middle 70% of the width (wrap, then shrink)
EM_RATIO = {'Bangers': 0.569, 'Impact': 0.82, 'Arial Black': 0.71}   # libass size -> em (1000 / (winAscent + winDescent))


def _font_file(name):
    key = name.lower().replace(' ', '')
    dirs = [os.path.expandvars(r'%WINDIR%\Fonts'), os.path.expandvars(r'%LOCALAPPDATA%\Microsoft\Windows\Fonts'),
            os.path.expanduser('~/Library/Fonts'), '/Library/Fonts', '/usr/share/fonts', os.path.expanduser('~/.fonts'),
            os.path.expanduser('~/.local/share/fonts')]
    for d in dirs:
        for root, _, files in os.walk(d) if os.path.isdir(d) else []:
            for f in files:
                if f.lower().replace(' ', '').replace('-', '').startswith(key) and f.lower().endswith(('.ttf', '.otf')):
                    return os.path.join(root, f)
    return None


class Measure:
    """text width in 1080x1920 frame pixels, with the font's real metrics when Pillow and the font file are there"""
    def __init__(self, font, size):
        self.em = size * EM_RATIO.get(font, 0.6)
        self.pil = None
        try:
            from PIL import ImageFont
            path = _font_file(font)
            if path:
                self.pil = ImageFont.truetype(path, max(1, round(self.em)))
        except Exception:
            self.pil = None

    def __call__(self, text):
        w = self.pil.getlength(text) if self.pil else 0.5 * self.em * len(text)   # rough fallback
        return w + max(0, len(text) - 1) * 1.0                                      # style spacing 1


def fit(parts, measure, outline, safe=SAFE, frame_w=1080):
    """[(word, key)] -> (lines, scale). One line if it fits inside the safe width, else the most balanced two-line
    split; if a line is still too wide, the whole caption is scaled down to fit. preview (captions.js) = burn-in."""
    max_w = frame_w * (1 - 2 * safe)
    width = lambda ws: measure(' '.join(p['t'] for p in ws)) + 2 * outline
    if width(parts) <= max_w or len(parts) == 1:
        return [parts], min(1.0, max_w / width(parts))
    best = min(((max(width(parts[:k]), width(parts[k:])), k) for k in range(1, len(parts))))
    return [parts[:best[1]], parts[best[1]:]], min(1.0, max_w / best[0])
POP = r'\fscx72\fscy72\t(0,70,\fscx112\fscy112)\t(70,140,\fscx100\fscy100)'


def ts(t):
    t = max(0.0, t)
    return '%d:%02d:%05.2f' % (int(t // 3600), int(t % 3600 // 60), t % 60)


def events(words, tokens=None, keys=(), offset=0.0, y=1240, chunk=1):
    """caption events. chunk = up to N words shown together: a chunk also ends at punctuation or a pause (> 0.35 s),
    so a phrase never runs across two sentences. Each event keeps its words, so keywords stay coloured inside it."""
    K = {k.upper() for k in keys}
    items = []
    for i, w in enumerate(words):
        tok = tokens[i] if tokens else w['w']
        shown = re.sub(r'[,.:;"!?]', '', tok).replace('...', '').upper().strip()
        if shown:
            items.append({'t': shown, 'key': re.sub(r"[^A-Z']", '', shown) in K, 's': w['s'] + offset, 'e': w['e'] + offset,
                          'stop': bool(re.search(r'[.,!?;:]|\.\.\.|\u2026$', tok.strip()))})
    groups, cur = [], []
    for i, it in enumerate(items):
        cur.append(it)
        nxt = items[i + 1] if i + 1 < len(items) else None
        if len(cur) >= max(1, chunk) or it['stop'] or not nxt or nxt['s'] - it['e'] > 0.35:
            groups.append(cur)
            cur = []
    out = []
    for gi, g in enumerate(groups):
        start = g[0]['s']
        if gi + 1 < len(groups):
            end = min(groups[gi + 1][0]['s'], g[-1]['e'] + 0.45)
        else:
            end = g[-1]['e'] + 0.9
        out.append({'start': start, 'end': max(end, start + 0.12), 'text': ' '.join(x['t'] for x in g),
                    'parts': [{'t': x['t'], 'key': x['key']} for x in g], 'key': any(x['key'] for x in g), 'y': y})
    return out


def load_config(path):
    """captions.json -> (events, style)"""
    base = os.path.dirname(os.path.abspath(path))
    cfg = json.load(open(path, encoding='utf-8'))
    p = lambda f: f if os.path.isabs(f) else os.path.join(base, f)
    words = json.load(open(p(cfg.get('words', 'audio/words.json')), encoding='utf-8'))['words']
    tokens = None
    if cfg.get('script') and os.path.exists(p(cfg['script'])):
        tk = open(p(cfg['script']), encoding='utf-8').read().split()
        if len(tk) == len(words):
            tokens = tk
        else:
            print('script has %d words, timings %d: showing the recogniser\'s words' % (len(tk), len(words)))
    ch = cfg.get('chunk', 1)
    ev = events(words, tokens, cfg.get('keys', []), 0.0, cfg.get('y', 1240), ch)
    for x in cfg.get('extra', []):
        if os.path.exists(p(x['words'])):
            w2 = json.load(open(p(x['words']), encoding='utf-8'))['words']
            ev += events(w2, None, x.get('keys', cfg.get('keys', [])), x.get('t', 0.0), x.get('y', cfg.get('y', 1240)),
                         x.get('chunk', ch))
    ev.sort(key=lambda e: e['start'])
    return ev, {'font': cfg.get('font', 'Bangers'), 'size': cfg.get('size', SIZE), 'safe': cfg.get('safe', SAFE)}


def write_ass(ev, path, font='Bangers', size=SIZE, safe=SAFE):
    outline, shadow = round(size * 13 / 220), round(size * 6 / 220)   # 9 and 4 at size 160
    measure = Measure(font, size)
    lines = []
    for e in ev:
        rows, s = fit(e.get('parts', [{'t': e['text'], 'key': e['key']}]), measure, outline, safe)
        # ASS colours are &HBBGGRR: &H0000E1FF& is yellow; each keyword is coloured on its own, then back to white
        pop = (r'\fscx%(a)d\fscy%(a)d\t(0,70,\fscx%(b)d\fscy%(b)d)\t(70,140,\fscx%(c)d\fscy%(c)d)'
               % {'a': round(72 * s), 'b': round(112 * s), 'c': round(100 * s)})
        # One event per row: a libass line break is as tall as the font's whole box (160 px at size 160) and leaves a
        # wide gap. The rows sit one em apart instead, like line-height 1 in the preview player.
        for i, row in enumerate(rows):
            dy = (i - (len(rows) - 1) / 2) * measure.em * s
            where = (r'\move(540,%.1f,540,%.1f,0,50)' % (e['y'] + dy * 0.72, e['y'] + dy) if dy
                     else r'\pos(540,%d)' % e['y'])          # the rows open up together with the pop
            txt = ' '.join(('{\\c&H0000E1FF&}%s{\\c&H00FFFFFF&}' % p['t']) if p['key'] else p['t'] for p in row)
            lines.append('Dialogue: 0,%s,%s,Word,,0,0,0,,{%s%s}%s' % (ts(e['start']), ts(e['end']), where, pop, txt))
    with open(path, 'w', encoding='utf-8') as f:
        f.write('[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n')
        f.write('[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, '
                'Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, '
                'MarginL, MarginR, MarginV, Encoding\n')
        f.write('Style: Word,%s,%d,&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,0,0,0,0,100,100,1,0,1,%d,%d,5,40,40,40,1\n\n'
                % (font, size, outline, shadow))
        f.write('[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n')
        f.write('\n'.join(lines) + '\n')
    return path


# the caption font ships with the skill (Bangers, SIL OFL 1.1): starter/lib/fonts, copied into every project as three/lib/fonts
FONTS_DIR = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'starter', 'lib', 'fonts'))


def subtitles_filter(ass_name, fonts_dir=None):
    """ffmpeg filter for an .ass file in the working directory (relative name: no drive-letter escaping).
    libass looks in fonts_dir first (the bundled Bangers), then in the system fonts."""
    d = (fonts_dir or FONTS_DIR).replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
    return "subtitles=%s:fontsdir='%s'" % (ass_name, d)


def main():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import encoders
    ap = argparse.ArgumentParser()
    ap.add_argument('video')
    ap.add_argument('--out', required=True)
    ap.add_argument('--config')
    ap.add_argument('--words')
    ap.add_argument('--script')
    ap.add_argument('--keys', default='')
    ap.add_argument('--y', type=int, default=1240)
    ap.add_argument('--font', default='Bangers')
    ap.add_argument('--size', type=int, default=SIZE)
    ap.add_argument('--chunk', type=int, default=1, help='up to N words per caption (1 = one word at a time)')
    ap.add_argument('--encoder', default='auto', help='auto (GPU first, CPU fallback) | cpu | nvenc | qsv | amf | videotoolbox')
    a = ap.parse_args()
    if a.config:
        ev, style = load_config(a.config)
    elif a.words:
        words = json.load(open(a.words, encoding='utf-8'))['words']
        tokens = None
        if a.script:
            tk = open(a.script, encoding='utf-8').read().split()
            tokens = tk if len(tk) == len(words) else None
        ev, style = events(words, tokens, [k.strip() for k in a.keys.split(',') if k.strip()], 0.0, a.y, a.chunk), {'font': a.font, 'size': a.size, 'safe': SAFE}
    else:
        sys.exit('give --config captions.json or --words words.json')
    out = os.path.abspath(a.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    ass = write_ass(ev, os.path.splitext(out)[0] + '.ass', style['font'], style['size'], style.get('safe', SAFE))
    name, args, gpu = encoders.pick(a.encoder)
    cmd = ['ffmpeg', '-v', 'error', '-y', '-i', os.path.abspath(a.video), '-vf', subtitles_filter(os.path.basename(ass))] + args + \
          ['-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', out]
    r = subprocess.run(cmd, cwd=os.path.dirname(ass))
    print('%d caption words, encoder %s (%s) -> %s' % (len(ev), name, 'GPU' if gpu else 'CPU', out) if r.returncode == 0 else 'ffmpeg failed')
    sys.exit(r.returncode)


if __name__ == '__main__':
    main()
