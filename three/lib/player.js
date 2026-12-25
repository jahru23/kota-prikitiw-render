// player.js: the preview player. The scene renders live, clocked by the soundtrack (<audio>), with a seek bar split
// into chapters, play/pause, volume and mute, subtitles on/off, speed, preview quality, frame stepping and fullscreen.
// Mounted by engine.start() when the page defines window.PLAYER (player.html).
import { loadCaptions, captionAt, fitCaption } from './captions.js';

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zM9.5 12 18 18V6z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.3 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.3 2.6h4l.3-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>',
  full: '<svg viewBox="0 0 24 24"><path d="M5 5h5v2H7v3H5zm9 0h5v5h-2V7h-3zM5 14h2v3h3v2H5zm12 3v-3h2v5h-5v-2z"/></svg>',
};
const $ = (id) => document.getElementById(id);
const fmt = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };

export async function mountPlayer(api, cfg) {
  const { FPS, first, last } = api;
  const T0 = (first - 1) / FPS, T1 = last / FPS;            // film time of the first frame and the end
  const player = $('player'), cap = $('caption'), prog = $('progress');
  for (const [id, ic] of [['bigplay', 'play'], ['play', 'play'], ['prevch', 'prev'], ['nextch', 'next'], ['mute', 'vol'], ['settings', 'gear'], ['full', 'full']])
    $(id).innerHTML = ICON[ic];

  // ---------------------------------------------------------------- data
  let shots = null;
  try { const r = await fetch(cfg.shots); if (r.ok) shots = await r.json(); } catch { /* no shots.json */ }
  const { events, cfg: capCfg } = cfg.captions ? await loadCaptions(cfg.captions) : { events: [], cfg: null };
  // libass sizes text by the font's whole line box (OS/2 winAscent + winDescent), CSS by the em: convert so the
  // preview shows the captions at the size they will be burned in. Bangers: 1000 / (1401 + 356) = 0.569.
  const FONT_EM = { Bangers: 0.569, Impact: 0.82, 'Arial Black': 0.71 };
  const capFont = capCfg?.font || 'Bangers', capSize = capCfg?.size ?? 160;
  document.fonts?.load(`100px "${capFont}"`);                     // fetch the bundled font now, not at the first caption
  const capOutline = Math.round((capSize * 13) / 220), capShadow = Math.round((capSize * 6) / 220);   // same as captions.py
  cap.style.fontFamily = `"${capFont}", Impact, "Arial Black", sans-serif`;
  cap.style.fontSize = `calc(var(--u) * ${(capSize * (FONT_EM[capFont] ?? 0.6)).toFixed(1)})`;
  cap.style.webkitTextStroke = `calc(var(--u) * ${2 * capOutline}) #000`;          // CSS strokes are centred: 2x the libass outline
  cap.style.textShadow = `0 calc(var(--u) * ${capShadow}) 0 rgba(0, 0, 0, 0.6)`;
  const capSafe = capCfg?.safe ?? 0.15, capEm = capSize * (FONT_EM[capFont] ?? 0.6);
  const mctx = document.createElement('canvas').getContext('2d');
  mctx.font = `${capEm}px "${capFont}", Impact, "Arial Black", sans-serif`;
  const measure = (s) => mctx.measureText(s).width + Math.max(0, s.length - 1);           // style spacing 1, like libass
  let chapters = (shots?.chapters || shots?.shots || api.chapters || []).map((c) => ({
    t: ((c.f ?? c.f0) - 1) / FPS, title: c.title || c.id || '', sub: c.vo || '' }));
  chapters = chapters.filter((c) => c.t >= T0 - 1e-6 && c.t < T1).sort((a, b) => a.t - b.t);
  if (!chapters.length || chapters[0].t > T0 + 1e-6) chapters.unshift({ t: T0, title: chapters.length ? 'Intro' : (api.label || 'Film'), sub: '' });
  chapters.forEach((c, i) => { c.end = i + 1 < chapters.length ? chapters[i + 1].t : T1; });
  $('title').textContent = shots?.title || api.label || 'Preview';
  document.title = 'Preview · ' + $('title').textContent;

  // ---------------------------------------------------------------- clock: the soundtrack, or a silent clock
  const audio = new Audio();
  let useAudio = !!cfg.audio, silentT = T0, silentAt = 0, playing = false, rate = 1;
  if (useAudio) {
    audio.preload = 'auto';
    audio.src = cfg.audio;
    audio.addEventListener('error', () => { useAudio = false; console.warn('preview: no soundtrack found, playing silent'); });
  }
  const now = () => {
    if (useAudio) return audio.currentTime;
    return playing ? silentT + ((performance.now() - silentAt) / 1000) * rate : silentT;
  };
  const seek = (t) => {
    t = Math.min(Math.max(t, T0), T1 - 0.5 / FPS);
    if (useAudio) audio.currentTime = t; else { silentT = t; silentAt = performance.now(); }
    draw(true);
  };
  const play = () => {
    if (now() >= T1 - 1 / FPS) seek(T0);
    playing = true;
    if (useAudio) audio.play().catch(() => { useAudio = false; silentT = now(); silentAt = performance.now(); });
    else silentAt = performance.now();
    ui();
  };
  const pause = () => {
    if (!useAudio) silentT = now();
    playing = false;
    if (useAudio) audio.pause();
    ui();
  };
  const toggle = () => (playing ? pause() : play());

  // ---------------------------------------------------------------- seek bar with chapter segments
  const segs = chapters.map((c) => {
    const d = document.createElement('div');
    d.className = 'seg';
    d.style.flex = String(c.end - c.t);
    d.innerHTML = '<i></i>';
    $('segments').appendChild(d);
    return d.firstChild;
  });
  const tAtX = (x) => { const r = prog.getBoundingClientRect(); return T0 + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (T1 - T0); };
  const chAt = (t) => { let k = 0; chapters.forEach((c, i) => { if (t >= c.t - 1e-6) k = i; }); return k; };
  let dragging = false, wasPlaying = false;
  prog.addEventListener('pointerdown', (e) => { dragging = true; wasPlaying = playing; pause(); prog.setPointerCapture(e.pointerId); seek(tAtX(e.clientX)); });
  prog.addEventListener('pointermove', (e) => {
    const t = tAtX(e.clientX), r = prog.getBoundingClientRect(), c = chapters[chAt(t)];
    $('hovertip').style.left = (e.clientX - r.left) + 'px';
    $('hovertip').textContent = `${fmt(t)} · frame ${Math.min(last, 1 + Math.floor(t * FPS))}${c ? ' · ' + c.title : ''}`;
    if (dragging) seek(t);
  });
  prog.addEventListener('pointerup', () => { dragging = false; if (wasPlaying) play(); });
  prog.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopPropagation(); });

  // ---------------------------------------------------------------- chapter list
  chapters.forEach((c, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="t">${fmt(c.t)}</span><span class="n">${c.title}${c.sub ? `<small>${c.sub}</small>` : ''}</span>`;
    li.onclick = () => { seek(c.t); };
    $('chapters').appendChild(li);
  });
  const goChapter = (d) => {
    const t = now(), k = chAt(t);
    const target = d < 0 && t - chapters[k].t > 1.0 ? k : Math.min(chapters.length - 1, Math.max(0, k + d));
    seek(chapters[target].t);
  };

  // ---------------------------------------------------------------- controls
  const store = (k, v) => { try { localStorage.setItem('player.' + k, JSON.stringify(v)); } catch { /* private mode */ } };
  const load = (k, d) => { try { const v = localStorage.getItem('player.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
  let ccOn = load('cc', true);
  audio.volume = load('volume', 1);
  audio.muted = load('muted', false);
  $('volume').value = audio.volume;
  $('play').onclick = $('bigplay').onclick = toggle;
  $('prevch').onclick = () => goChapter(-1);
  $('nextch').onclick = () => goChapter(1);
  $('mute').onclick = () => { audio.muted = !audio.muted; store('muted', audio.muted); ui(); };
  $('volume').oninput = (e) => { audio.volume = +e.target.value; audio.muted = audio.volume === 0; store('volume', audio.volume); store('muted', audio.muted); ui(); };
  $('cc').onclick = () => { ccOn = !ccOn; store('cc', ccOn); ui(); draw(true); };
  $('settings').onclick = () => { $('menu').hidden = !$('menu').hidden; };
  $('speed').onchange = (e) => { const t = now(); rate = +e.target.value; audio.playbackRate = rate; if (!useAudio) { silentT = t; silentAt = performance.now(); } };
  $('quality').value = String(load('quality', 1));
  api.setRenderScale(+$('quality').value);
  $('quality').onchange = (e) => { store('quality', +e.target.value); api.setRenderScale(+e.target.value); draw(true); };
  $('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : player.requestFullscreen());
  player.addEventListener('click', (e) => { if (e.target.id === 'stage' || e.target.tagName === 'CANVAS') toggle(); });
  audio.addEventListener('ended', () => { if ($('loop').checked) { seek(T0); play(); } else pause(); });

  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const step = (n) => { pause(); seek(now() + n); };
    switch (e.key) {
      case ' ': case 'k': e.preventDefault(); toggle(); break;
      case 'ArrowRight': e.preventDefault(); step(e.shiftKey ? 1 : 1 / FPS); break;
      case 'ArrowLeft': e.preventDefault(); step(e.shiftKey ? -1 : -1 / FPS); break;
      case ']': goChapter(1); break;
      case '[': goChapter(-1); break;
      case 'm': $('mute').click(); break;
      case 'c': $('cc').click(); break;
      case 'f': $('full').click(); break;
      case 'Home': seek(T0); break;
      case 'End': seek(T1); break;
    }
  });
  let idleTimer = 0;
  player.addEventListener('pointermove', () => { player.classList.remove('idle'); clearTimeout(idleTimer); idleTimer = setTimeout(() => player.classList.add('idle'), 2200); });
  new ResizeObserver(() => player.style.setProperty('--u', player.clientHeight / 1920 + 'px')).observe(player);

  // ---------------------------------------------------------------- drawing
  let shownF = -1, lastCap = null, renderMs = 0, slow = 0;
  function ui() {
    player.classList.toggle('playing', playing);
    $('play').innerHTML = playing ? ICON.pause : ICON.play;
    $('mute').innerHTML = audio.muted || audio.volume === 0 ? ICON.mute : ICON.vol;
    $('cc').classList.toggle('on', ccOn);
  }
  function draw(force = false) {
    let t = now();
    if (playing && t >= T1 - 0.5 / FPS) {
      if ($('loop').checked) { seek(T0); t = T0; } else { pause(); t = Math.min(t, T1 - 0.5 / FPS); }
    }
    const f = Math.min(last, Math.max(first, 1 + Math.floor(t * FPS + 1e-6)));
    if (f !== shownF || force) {
      const a = performance.now();
      api.show(f);
      renderMs = renderMs * 0.9 + (performance.now() - a) * 0.1;
      shownF = f;
    }
    // seek bar, time, chapter
    const k = chAt(t);
    chapters.forEach((c, i) => { segs[i].style.width = (i < k ? 100 : i > k ? 0 : (100 * (t - c.t)) / (c.end - c.t)) + '%'; });
    $('thumb').style.left = (100 * (t - T0)) / (T1 - T0) + '%';
    $('time').textContent = `${fmt(t - T0)} / ${fmt(T1 - T0)}`;
    $('chname').textContent = chapters[k] ? '· ' + chapters[k].title : '';
    [...$('chapters').children].forEach((li, i) => li.classList.toggle('cur', i === k));
    // subtitles: the same word events that captions.py burns in
    const ev = ccOn ? captionAt(events, t) : null;
    if (ev !== lastCap) {
      cap.classList.remove('pop');
      cap.replaceChildren();
      if (ev) {
        ev.fit = ev.fit || fitCaption(ev.parts || [{ t: ev.text, key: ev.key }], measure, capOutline, capSafe);
        const box = document.createElement('span');
        box.className = 'fit';
        box.style.transform = `scale(${ev.fit.scale})`;
        ev.fit.lines.forEach((ln, li) => {
          if (li) box.append(document.createElement('br'));
          ln.forEach((p, i) => { const sp = document.createElement('span'); sp.textContent = p.t; if (p.key) sp.className = 'k'; if (i) box.append(' '); box.append(sp); });
        });
        cap.append(box);
      }
      if (ev) { cap.style.top = (100 * ev.y) / 1920 + '%'; void cap.offsetWidth; cap.classList.add('pop'); }
      lastCap = ev;
    }
    // too slow for real time? suggest the half-size preview
    if (playing) slow = renderMs > 1000 / FPS ? slow + 1 : Math.max(0, slow - 1);
    $('perf').textContent = `render ${renderMs.toFixed(1)} ms/frame` + (slow > 60 && +$('quality').value === 1 ? ' · choppy: try Settings > Quality > Half' : '');
    $('perf').classList.toggle('warn', slow > 60);
  }
  (function loop() { draw(); requestAnimationFrame(loop); })();
  // ?t=12.5 opens the player at that second (handy for sharing a moment to fix)
  const startT = parseFloat(new URLSearchParams(location.search).get('t'));
  if (startT > 0) { seek(startT); if (useAudio) audio.addEventListener('loadedmetadata', () => seek(startT), { once: true }); }
  seek(T0);
  ui();
}
