// cinematic.js: a "toy realism" layer on top of the engine, all in code, no images.
//   depth of field (focus on what the camera aims at), reflections of the sky
//   (environment map made from the sky palette), normal maps drawn from the tiled code textures (bricks, wood,
//   siding, shingles, tiles get relief), toy-plastic avatars (glossier, they pick up the sky), distance haze.
// No colour grading and no bloom here. Every value can be overridden from the URL for tests (?dof=0&fog=0 ...).
//
//   const cine = createCinematic(E, { sky });   // last thing before E.start(): after the set and the cast exist
//   ?look=flat in the URL turns the whole layer off (to compare). Avatars are found by material.userData.avatar.
import * as THREE from 'three';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { PALETTES } from './sky.js';

const Q = new URLSearchParams(location.search);
const num = (k, d) => (Q.has(k) ? parseFloat(Q.get(k)) : d);

export function createCinematic(E, o = {}) {
  if (Q.get('look') === 'flat') return { V: null, setTime() {}, info: () => ({ flat: true }) };
  const T = THREE, { scene, renderer, composer, W, H } = E;
  const V = {
    dof: num('dof', o.dof ?? 1), aperture: num('aperture', o.aperture ?? 0.00032), maxblur: num('maxblur', o.maxblur ?? 0.0085),
    env: num('env', o.env ?? 0.45), relief: num('relief', o.relief ?? 1.0), plastic: num('plastic', o.plastic ?? 0.42),
    fog: num('fog', o.fog ?? 0.005),
  };

  // ------------------------------------------------------------ depth of field, focused on the aim target
  let focus = 8;
  const aim0 = E.aim;
  E.aim = (pos, target, ...rest) => {
    focus = Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]);
    return aim0(pos, target, ...rest);
  };
  const outIdx = () => composer.passes.findIndex((p) => p.constructor.name === 'OutputPass');
  let bokeh = null;
  if (V.dof > 0) {
    bokeh = new BokehPass(scene, E.camera, { focus, aperture: V.aperture * V.dof, maxblur: V.maxblur });
    composer.insertPass(bokeh, outIdx());
    // like a real lens: a close focus blurs the background a lot, a far focus (wide shots) hardly at all
    E.afterFrame(() => {
      bokeh.uniforms.focus.value = focus;
      bokeh.uniforms.aperture.value = V.aperture * V.dof * Math.min(1.2, Math.max(0.06, Math.pow(4.5 / focus, 1.6)));
    });
  }
  // ------------------------------------------------------------ reflections: an environment map made from the sky palette
  const pmrem = new T.PMREMGenerator(renderer);
  const envCache = new Map();
  const pal = (t) => (typeof t === 'string' ? PALETTES[t] : t);
  // indoor scenes (no sky given): a neutral warm-grey room to reflect, and no haze
  const INDOOR = { top: '#D9D3CA', horizon: '#CBC4BA', moon: 0, sun: 0 };
  const outdoor = !!o.sky || !!o.time;
  const hazeFor = (P) => (P === PALETTES.day ? 0.35 : P === PALETTES.overcast ? 0.7 : 1);   // daylight haze washes out quickly
  function envFor(P) {
    if (envCache.has(P)) return envCache.get(P);
    const s = new T.Scene(), g = new T.SphereGeometry(10, 48, 24), col = [], c = new T.Color();
    const top = new T.Color(P.envTop ?? P.top), hor = new T.Color(P.envHorizon ?? P.horizon), ground = hor.clone().multiplyScalar(0.35);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k) / 10;                                      // three's y is up here
      if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.55)); else c.copy(hor).lerp(ground, Math.min(1, -y * 3));
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    s.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
    if (P.moon || P.sun) {                                           // a bright spot where the moon or sun is
      const d = new T.Mesh(new T.SphereGeometry(0.9, 16, 8), new T.MeshBasicMaterial({ color: new T.Color(P.sun ? '#FFF2D0' : '#DDE6FF').multiplyScalar(P.sun ? 6 : 2.5) }));
      d.position.set(-1.7, 3.4, -8.5); s.add(d);
    }
    const tex = pmrem.fromScene(s, 0.02).texture;
    envCache.set(P, tex);
    return tex;
  }
  let lastP = null;
  function setTime(t) {
    const P = pal(t);
    if (!P || P === lastP) return;
    lastP = P;
    if (V.env > 0) { scene.environment = envFor(P); scene.environmentIntensity = V.env; }
    if (V.fog > 0 && outdoor) {
      if (!scene.fog) scene.fog = new T.FogExp2(new T.Color(P.envHorizon ?? P.horizon), V.fog);
      scene.fog.color.set(P.envHorizon ?? P.horizon); scene.fog.density = V.fog * hazeFor(P);
    }
  }
  if (o.sky) {                                                       // follow the sky's day / night switches
    const set0 = o.sky.setTime;
    o.sky.setTime = (t) => { set0(t); setTime(t); };
    setTime(o.sky.palette());
  } else setTime(o.time ?? INDOOR);

  // ------------------------------------------------------------ relief: normal maps from tiled code textures
  const avatarMats = new Set();
  for (const r of o.avatars ?? []) r.traverse((m) => { if (m.material) [].concat(m.material).forEach((x) => avatarMats.add(x)); });
  const nCache = new Map();
  function normalFrom(tex) {
    const img = tex.image;
    if (nCache.has(img)) return nCache.get(img);
    const w = img.width, h = img.height, src = img.getContext ? img.getContext('2d').getImageData(0, 0, w, h).data : null;
    if (!src) return null;
    const L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = (0.2126 * src[i * 4] + 0.7152 * src[i * 4 + 1] + 0.0722 * src[i * 4 + 2]) / 255;
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const ctx = out.getContext('2d'), od = ctx.createImageData(w, h), s = 2.2 * V.relief;
    const at = (x, y) => L[((y + h) % h) * w + ((x + w) % w)];      // wraps: the textures tile
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * s, ny = dy * s, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      od.data[i] = (nx * 0.5 + 0.5) * 255; od.data[i + 1] = (ny * 0.5 + 0.5) * 255; od.data[i + 2] = (nz * 0.5 + 0.5) * 255; od.data[i + 3] = 255;
    }
    ctx.putImageData(od, 0, 0);
    nCache.set(img, out);
    return out;
  }
  let reliefCount = 0, plasticCount = 0;
  const seen = new Set();
  scene.traverse((m) => {
    if (!m.isMesh || !m.material) return;
    for (const mat of [].concat(m.material)) {
      if (seen.has(mat) || !mat.isMeshStandardMaterial) continue;
      seen.add(mat);
      if (avatarMats.has(mat) || mat.userData.avatar) {                                    // toy plastic: glossier, picks up the sky
        if (V.plastic > 0 && mat.roughness > V.plastic) { mat.roughness = V.plastic; plasticCount++; }
        continue;
      }
      const map = mat.map;
      if (V.relief > 0 && map && !mat.normalMap && map.wrapS === T.RepeatWrapping && map.image && map.image.getContext) {
        const c = normalFrom(map);
        if (!c) continue;
        const n = new T.CanvasTexture(c);
        n.wrapS = n.wrapT = T.RepeatWrapping; n.repeat.copy(map.repeat); n.offset.copy(map.offset); n.colorSpace = T.NoColorSpace;
        n.anisotropy = map.anisotropy;
        mat.normalMap = n; mat.normalScale.set(1.4, 1.4); mat.needsUpdate = true; reliefCount++;
      }
    }
  });
  // sky parts are not fogged (sky.js sets fog: false); stars and snow keep their own settings.
  return { V, setTime, info: () => ({ focus, relief: reliefCount, plastic: plasticCount }) };
}
