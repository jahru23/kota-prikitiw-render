// engine.js: renderer, camera, lights, post-processing, motion blur, frame export and the preview player.
//
// Set coordinates: every set piece, character and camera key uses Z-up "set" coordinates
// (x = right, y = depth into the set, z = up; a character's face looks toward -y). They live inside the
// group engine.SET, which turns them into three.js Y-up space. Convert a single point with b2t().
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export { THREE };
export const PI = Math.PI;
export const Q = new URLSearchParams(location.search);
export const num = (k, d) => (Q.has(k) ? +Q.get(k) : d);
export const C = (hex) => new THREE.Color(hex);
export const b2t = (x, y, z) => new THREE.Vector3(x, z, -y);
export const deg = (d) => (d * PI) / 180;

// Vertical field of view of a lens on a 36 mm sensor fitted to the frame's long (vertical) side.
export const lensFov = (mm) => (2 * Math.atan(18 / mm) * 180) / PI;

export function createEngine(o = {}) {
  const W = o.width ?? 1080, H = o.height ?? 1920, FPS = o.fps ?? 30;
  // Look values. Every one can be overridden from the URL for experiments (?exp=0.6&sat=1.3).
  const L = {
    exp: num('exp', o.exposure ?? 0.8),    // AgX exposure (0.68 read dull and dark in tests)
    sat: num('sat', o.saturation ?? 1.45), // after tone mapping: AgX desaturates, this brings the toy colours back
    con: num('con', o.contrast ?? 1.12),
    ao: num('ao', o.ao ?? 1.0),            // ambient occlusion blend
    aor: num('aor', o.aoRadius ?? 0.35),   // ambient occlusion radius (m)
    glow: num('glow', o.glow ?? 1.8),      // brightness of emissive effects (phase glow, ripples)
    mb: num('mb', o.motionBlurSamples ?? 5),
    shutter: num('shutter', o.shutter ?? 0.25), // motion blur shutter, in frames
  };

  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = L.exp;
  renderer.domElement.style.aspectRatio = `${W} / ${H}`;
  // Modes: the player page (player.html sets window.PLAYER), a headless render (?export=1-123), or the plain scene page.
  const MODE = window.PLAYER ? 'player' : Q.has('export') ? 'export' : 'scene';
  // The WebGL canvas and a 2D overlay canvas (end cards, rule cards, titles: E.overlay()) share one frame box.
  const frameBox = document.createElement('div');
  frameBox.className = 'framebox';
  frameBox.style.cssText = `position:relative;aspect-ratio:${W}/${H};` +
    (document.getElementById('stage') ? 'position:absolute;inset:0;' : 'height:100vh;max-width:100vw;margin:0 auto;');
  const over = document.createElement('canvas');
  over.width = W; over.height = H;
  for (const cv of [renderer.domElement, over]) {
    cv.style.cssText += ';position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;';
    frameBox.appendChild(cv);
  }
  over.style.pointerEvents = 'none';
  const octx = over.getContext('2d');
  (document.getElementById('stage') || document.body).appendChild(frameBox);
  RectAreaLightUniformsLib.init();

  const scene = new THREE.Scene();
  scene.background = C(o.sky ?? '#A9D6FF');
  const SET = new THREE.Group();
  SET.rotation.x = -PI / 2;
  scene.add(SET);
  const camera = new THREE.PerspectiveCamera(lensFov(o.lens ?? 36), W / H, 0.05, 200);

  // ---------------------------------------------------------------- textures
  // src is a <canvas> (code-drawn, the default) or a path/URL to an image file (optional image route).
  const manager = new THREE.LoadingManager();
  const loader = new THREE.TextureLoader(manager);
  let started = 0, finished = false;
  manager.onLoad = () => { finished = true; };
  const cache = new Map();
  // unique: true gives a texture of its own (needed when offset/repeat change per object, e.g. face stickers).
  function texture(src, { repeat = false, anisotropy = 8, unique = false } = {}) {
    const slot = repeat ? 'r' : 'c';
    const ck = unique ? {} : cache.get(src) || {};
    if (ck[slot]) return ck[slot];
    let t;
    if (typeof src === 'string') { started++; t = loader.load(src); } else t = new THREE.CanvasTexture(src);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = anisotropy;
    ck[slot] = t;
    if (!unique) cache.set(src, ck);
    return t;
  }

  // ---------------------------------------------------------------- lights (set coordinates)
  // A Blender EEVEE look without global illumination: soft sky fill + one sun + rect "ceiling" panels
  // + upward "bounce" panels near each floor (they light ceilings and upper walls the way GI would).
  const lights = {
    hemi(sky = '#A9D6FF', ground = '#EEF0F2', intensity = 0.6) {
      const l = new THREE.HemisphereLight(C(sky), C(ground), num('hemi', intensity));
      scene.add(l);
      return l;
    },
    sun({ target = [0, 1.5, 1.2], euler = [55, 15, -25], intensity = 2.6, color = [1.0, 0.95, 0.86], size = 6, mapSize = 4096 } = {}) {
      const l = new THREE.DirectionalLight(new THREE.Color(...color), num('sun', intensity));
      const dB = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(deg(euler[0]), deg(euler[1]), deg(euler[2]), 'ZYX'));
      const tgt = b2t(...target);
      l.position.copy(tgt).addScaledVector(b2t(dB.x, dB.y, dB.z), -14);
      l.target.position.copy(tgt);
      l.castShadow = true;
      l.shadow.mapSize.set(mapSize, mapSize);
      Object.assign(l.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 30 });
      l.shadow.bias = -0.0003;
      l.shadow.normalBias = 0.02;
      scene.add(l, l.target);
      return l;
    },
    area(loc, target, intensity, w, h, color = [1, 1, 1]) {
      const l = new THREE.RectAreaLight(new THREE.Color(...color), intensity, w, h);
      l.position.copy(b2t(...loc));
      l.lookAt(b2t(...target));
      scene.add(l);
      return l;
    },
  };

  // ---------------------------------------------------------------- post-processing
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(1);
  composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, W, H);
  gtao.updateGtaoMaterial({ radius: L.aor, distanceExponent: 1, thickness: 1, scale: 1, samples: 16 });
  gtao.blendIntensity = L.ao;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
  composer.addPass(new ShaderPass({            // saturation + contrast in display space ("AgX Punchy")
    uniforms: { tDiffuse: { value: null }, sat: { value: L.sat }, con: { value: L.con } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float sat, con; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 g = mix(vec3(l), c.rgb, sat); g = (g - 0.5) * con + 0.5; gl_FragColor = vec4(clamp(g, 0.0, 1.0), c.a); }`,
  }));

  // camera from set coordinates: aim([px, py, pz], [tx, ty, tz], roll, pan). pan turns the camera sideways after
  // aiming (radians, + = to the left): whip pans, quick looks.
  function aim(pos, target, roll = 0, pan = 0) {
    camera.up.set(0, 1, 0);
    camera.position.copy(b2t(...pos));
    camera.lookAt(b2t(...target));
    if (pan) camera.rotateY(pan);
    if (roll) camera.rotateZ(roll);
    camera.updateMatrixWorld(true);
  }

  // ---------------------------------------------------------------- frames, preview, export
  const hud = Object.assign(document.createElement('div'), { id: 'hud' });
  if (MODE === 'scene') document.body.appendChild(hud);
  let setFrameFn = () => {}, first = 1, last = 1, label = '', cur = 1, playing = false, t0 = 0;
  // afterFrame((f) => ...): runs after the scene's setFrame, once the camera is placed (the sky uses it).
  const afterFns = [];
  const afterFrame = (fn) => afterFns.push(fn);
  function setFrame(f) {
    setFrameFn(f);
    for (const fn of afterFns) fn(f);
    hud.textContent = `${label} frame ${f.toFixed(0)} / ${last}   ${((f - 1) / FPS).toFixed(2)} s`;
  }
  // overlay((ctx, f, W, H) => { ... }): 2D drawing on top of the 3D picture at frame f, in 1080x1920 pixels.
  // Shown in the preview and baked into the MP4 frames (after motion blur, so text stays sharp).
  const overlays = [];
  const overlay = (fn) => overlays.push(fn);
  function drawOverlay(ctx, f) {
    ctx.clearRect(0, 0, W, H);
    for (const fn of overlays) { ctx.save(); fn(ctx, f, W, H); ctx.restore(); }
  }
  const renderNow = () => { composer.render(); if (overlays.length) drawOverlay(octx, cur); };
  function draw() { setFrame(cur); renderNow(); }

  const acc = document.createElement('canvas');
  acc.width = W; acc.height = H;
  const actx = acc.getContext('2d');
  // Motion blur: average L.mb sub-frames spread over the shutter (in frames) around f.
  let blurAt = null;                                       // optional (f) => samples, e.g. more during whip pans
  const setBlur = (fn) => { blurAt = fn; };
  function drawBlurred(f) {
    const n = Math.max(1, (blurAt && blurAt(f)) || L.mb | 0);
    actx.globalAlpha = 1;
    actx.clearRect(0, 0, W, H);
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? f : f - L.shutter / 2 + (L.shutter * k) / (n - 1);
      setFrame(t); composer.render();
      actx.globalAlpha = 1 / (k + 1);
      actx.drawImage(renderer.domElement, 0, 0);
    }
    cur = f;
    actx.globalAlpha = 1;
    if (overlays.length) { drawOverlay(octx, f); actx.drawImage(over, 0, 0); }
    return acc;
  }
  let readyRes;
  const ready = new Promise((r) => { readyRes = r; });
  // Renders frames a..b (inclusive) and POSTs each PNG to the frame server (serve.py writes frames/f_NNNN.png).
  async function exportFrames(a = first, b = last) {
    await ready;
    for (let f = a; f <= b; f++) {
      const cv = drawBlurred(f);
      // Send the PNG as an ArrayBuffer, not a Blob: Blobs live outside the JS heap and pile up until Chrome's blob
      // store is full (a long export then fails around frame 250); ArrayBuffers are collected normally.
      const buf = await (await new Promise((r) => cv.toBlob(r, 'image/png'))).arrayBuffer();
      let ok = false;
      for (let k = 0; k < 6 && !ok; k++) {                     // a dropped local connection is retried, not fatal
        try { ok = (await fetch('/frame?i=' + f, { method: 'POST', body: buf })).ok; } catch { ok = false; }
        if (!ok) await new Promise((r) => setTimeout(r, 250 * (k + 1)));
      }
      if (!ok) return 'fail ' + f;
    }
    return 'ok ' + a + '-' + b;
  }
  // Renders the current canvas as one PNG under an index of your choice (stills, contact sheets).
  async function saveStill(i) {
    actx.globalAlpha = 1;
    actx.clearRect(0, 0, W, H);
    actx.drawImage(renderer.domElement, 0, 0, W, H);
    if (overlays.length) actx.drawImage(over, 0, 0);
    const buf = await (await new Promise((r) => acc.toBlob(r, 'image/png'))).arrayBuffer();
    return (await fetch('/frame?i=' + i, { method: 'POST', body: buf })).ok;
  }

  addEventListener('keydown', (e) => {
    if (MODE !== 'scene') return;
    if (e.code === 'Space') { playing = !playing; t0 = performance.now() - ((cur - first) / FPS) * 1000; }
    if (e.code === 'ArrowRight') { playing = false; cur = Math.min(last, cur + 1); draw(); }
    if (e.code === 'ArrowLeft') { playing = false; cur = Math.max(first, cur - 1); draw(); }
  });
  function loop() {
    if (playing) { cur = first + (((performance.now() - t0) / 1000) * FPS) % (last - first + 1); draw(); }
    requestAnimationFrame(loop);
  }

  // start({ first, last, setFrame, label, extra }): call once, after the set, the cast and the animation exist.
  // Preview resolution (the player's Half quality on slow machines). Exports always render at full size.
  let scale = 1;
  function setRenderScale(s) {
    scale = s;
    renderer.setSize(Math.round(W * s), Math.round(H * s), false);
    composer.setSize(Math.round(W * s), Math.round(H * s));
  }
  function glInfo() {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return { renderer: String(name), software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(name)) };
  }
  const post = (path, obj) => fetch(path, { method: 'POST', body: JSON.stringify(obj) }).catch(() => {});

  // Headless render (render.py): ?export=A-B renders frames A..B with motion blur, reports to the server, then /done.
  async function runExport() {
    const [qa, qb] = Q.get('export').split('-').map(Number);    // ?export=all, ?export=1-123, ?export=200-
    const a = Math.max(first, qa || first), b = Math.min(last, qb || last);
    await post('/status', { ...glInfo(), first: a, last: b, fps: FPS });
    const t0 = performance.now();
    if (scale !== 1) setRenderScale(1);
    const r = await exportFrames(a, b);
    await post('/done', { result: r, ms: Math.round(performance.now() - t0) });
  }

  // start({ first, last, setFrame, label, extra, chapters }): call once, after the set, the cast and the animation exist.
  function start(opts) {
    ({ first = 1, last, label = '' } = opts);
    setFrameFn = opts.setFrame;
    cur = Math.min(last, Math.max(first, num('f', first)));
    const api = { W, H, FPS, first, last, label, chapters: opts.chapters || null, canvas: renderer.domElement, setRenderScale, glInfo,
                  show: (f) => { cur = f; setFrame(f); renderNow(); }, ready };
    const go = () => {
      readyRes();
      if (MODE === 'export') return runExport();
      if (MODE === 'player') return import('./player.js').then((m) => m.mountPlayer(api, window.PLAYER));
      draw(); loop();
    };
    if (started === 0 || finished) go(); else manager.onLoad = () => { finished = true; go(); };
    window.mp = { setFrame: (f) => { cur = f; draw(); }, exportFrames, saveStill, ready, L, renderNow, glInfo, ...(opts.extra || {}) };
  }

  return { THREE, W, H, FPS, L, renderer, scene, SET, camera, composer, texture, lights, aim, renderNow, overlay, setBlur, afterFrame, start, ready };
}
