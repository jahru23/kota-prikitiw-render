// captions.js: pop caption events (one word or a 1-3 word chunk), the same rules as scripts/captions.py (preview = what gets burned in).
//
// captions.json (project root):
// { "words": "audio/words.json", "script": "narration.txt", "keys": ["PHASE", "HUG"], "y": 1240, "size": 160, "chunk": 1,
//   "extra": [{ "words": "audio/words_signoff.json", "t": 35.35, "y": 330, "keys": ["SUBSCRIBE"] }] }
// words.json comes from scripts/word_times.py: { "words": [{ "w": "One", "s": 0.12, "e": 0.31 }, ...] }

export function captionEvents(words, { tokens = null, keys = [], offset = 0, y = 1240, chunk = 1 } = {}) {
  const K = new Set(keys.map((k) => k.toUpperCase()));
  const items = [];
  words.forEach((w, i) => {
    const tok = tokens ? tokens[i] : w.w;
    const shown = tok.replace(/[,.:;"!?]/g, '').replace(/\.\.\./g, '').toUpperCase().trim();
    if (!shown) return;
    items.push({ t: shown, key: K.has(shown.replace(/[^A-Z']/g, '')), s: w.s + offset, e: w.e + offset,
                 stop: /[.,!?;:]|\.\.\.|\u2026$/.test(tok.trim()) });
  });
  const groups = [];
  let cur = [];
  items.forEach((it, i) => {
    cur.push(it);
    const nxt = items[i + 1];
    if (cur.length >= Math.max(1, chunk) || it.stop || !nxt || nxt.s - it.e > 0.35) { groups.push(cur); cur = []; }
  });
  return groups.map((g, gi) => {
    const start = g[0].s;
    let end = gi + 1 < groups.length ? Math.min(groups[gi + 1][0].s, g[g.length - 1].e + 0.45) : g[g.length - 1].e + 0.9;
    end = Math.max(end, start + 0.12);
    return { start, end, text: g.map((x) => x.t).join(' '), parts: g.map((x) => ({ t: x.t, key: x.key })), key: g.some((x) => x.key), y };
  });
}

// Loads captions.json (relative to `base`, a URL folder ending in '/'); returns [] when there is none.
export async function loadCaptions(url) {
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  const get = async (u, text = false) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return text ? r.text() : r.json(); };
  let cfg;
  try { cfg = await get(url); } catch { return { events: [], cfg: null }; }
  const words = (await get(base + (cfg.words || 'audio/words.json'))).words;
  let tokens = null;
  if (cfg.script) {
    try {
      const tk = (await get(base + cfg.script, true)).split(/\s+/).filter(Boolean);
      if (tk.length === words.length) tokens = tk;
    } catch { /* no script file: show the recogniser's words */ }
  }
  const chunk = cfg.chunk ?? 1;
  let events = captionEvents(words, { tokens, keys: cfg.keys || [], y: cfg.y ?? 1240, chunk });
  for (const x of cfg.extra || []) {
    try {
      const w2 = (await get(base + x.words)).words;
      events = events.concat(captionEvents(w2, { keys: x.keys || cfg.keys || [], offset: x.t || 0, y: x.y ?? cfg.y ?? 1240, chunk: x.chunk ?? chunk }));
    } catch { /* missing extra file */ }
  }
  events.sort((a, b) => a.start - b.start);
  return { events, cfg };
}

// The same safe-area rule as scripts/captions.py: one line if it fits inside the middle (1 - 2*safe) of the frame
// width, else the most balanced two-line split, then a uniform shrink if a line is still too wide.
// measure(text) -> width in 1080x1920 frame pixels.
export function fitCaption(parts, measure, outline, safe = 0.15, frameW = 1080) {
  const maxW = frameW * (1 - 2 * safe);
  const width = (ws) => measure(ws.map((p) => p.t).join(' ')) + 2 * outline;
  const w0 = width(parts);
  if (w0 <= maxW || parts.length === 1) return { lines: [parts], scale: Math.min(1, maxW / w0) };
  let best = [Infinity, 1];
  for (let k = 1; k < parts.length; k++) { const c = Math.max(width(parts.slice(0, k)), width(parts.slice(k))); if (c < best[0]) best = [c, k]; }
  return { lines: [parts.slice(0, best[1]), parts.slice(best[1])], scale: Math.min(1, maxW / best[0]) };
}

export function captionAt(events, t) {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].start <= t) return t < events[i].end ? events[i] : null;
  return null;
}
