// sky.js: a sky that is never empty, all made in code. A gradient dome, puffy cartoon clouds that drift, and at
// night stars and a glowing moon (or a sun by day). Set coordinates: x right, y depth, z up.
// The sky follows the camera (it is "at infinity"), so it never ends behind a hill or gets cut by the far plane.
// Nothing here is a fixed look: pick the time, the cloud count, sizes and colours that fit the story.
//
//   const sky = createSky(E, { time: 'night', clouds: 22, seed: 3, moon: { dir: [-0.2, 1, 0.38], size: 2.2 } });
//   sky.setTime('day');                 // 'day' | 'dusk' | 'night' | 'overcast', or a palette object (see PALETTES)
//   sky.clouds.forEach((c) => ...);     // each cloud: { mesh, angle, dist, height, speed }
//
// Clouds (22-44 m wide) sit 110-165 m from the camera, between 14 and 50 m up, spread around the whole horizon (stratified, so
// every direction has some). They drift sideways at `drift` m/s. Positions depend only on the frame, so every
// export and every motion-blur sub-frame matches. The engine calls the update after the scene's setFrame.
import * as THREE from 'three';
import { rng } from './codetex.js';

const PI = Math.PI;

export const PALETTES = {
  day:      { top: '#3F95EA', horizon: '#A9D9FF', cloudTop: '#FFFFFF', cloudBottom: '#D6E2F0', stars: 0,   moon: 0, sun: 1 },
  dusk:     { top: '#2F3E7C', horizon: '#F3A56B', cloudTop: '#FFD3A6', cloudBottom: '#7A6A99', stars: 0.35, moon: 1, sun: 0 },
  night:    { top: '#08102A', horizon: '#243A66', cloudTop: '#7685B2', cloudBottom: '#26345A', stars: 1,   moon: 1, sun: 0 },
  overcast: { top: '#8E9BAB', horizon: '#C9D1DA', cloudTop: '#E6EAEF', cloudBottom: '#9AA5B3', stars: 0,   moon: 0, sun: 0 },
};

export function createSky(E, o = {}) {
  const T = THREE;
  const R = rng(o.seed ?? 3);
  const DOME = o.radius ?? 180;                                     // < camera far (200)
  const [D0, D1] = o.dist ?? [110, 165], [H0, H1] = o.height ?? [14, 50], [S0, S1] = o.size ?? [22, 44];
  const N = o.clouds ?? 22, DRIFT = o.drift ?? 1.2;
  const root = new T.Group(); root.name = 'sky';
  E.SET.add(root);
  const basic = (extra = {}) => new T.MeshBasicMaterial({ fog: false, toneMapped: false, ...extra });

  // ------------------------------------------------------------ gradient dome (drawn first, behind everything)
  const domeGeo = new T.SphereGeometry(DOME, 48, 24).rotateX(PI / 2);   // poles on z
  const domeCol = new Float32Array(domeGeo.attributes.position.count * 3);
  domeGeo.setAttribute('color', new T.BufferAttribute(domeCol, 3));
  const dome = new T.Mesh(domeGeo, basic({ vertexColors: true, side: T.BackSide, depthWrite: false, depthTest: false }));
  dome.renderOrder = -1000; dome.frustumCulled = false;
  root.add(dome);

  // ------------------------------------------------------------ clouds: puffs merged into one mesh each, flat bottom
  function puffCloud(w, r) {
    const parts = [], n = 3 + Math.floor(r() * 3);                   // bottom row of 3-5 puffs, 1-3 on top
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : i / (n - 1) - 0.5, rad = w * (0.16 + 0.08 * r()) * (1 - 0.35 * Math.abs(t) * 2);
      parts.push([t * w * 0.78, (r() - 0.5) * w * 0.12, rad * 0.55, rad]);
    }
    const nTop = 1 + Math.floor(r() * 3);
    for (let i = 0; i < nTop; i++) {
      const t = (nTop === 1 ? 0 : i / (nTop - 1) - 0.5) * 0.55 + (r() - 0.5) * 0.12, rad = w * (0.2 + 0.08 * r());
      parts.push([t * w, (r() - 0.5) * w * 0.1, rad * 0.95, rad]);
    }
    const pos = [], nor = [], idx = [];
    for (const [x, y, z, rad] of parts) {
      const g = new T.SphereGeometry(1, 22, 14).rotateX(PI / 2);
      const p = g.attributes.position, nn = g.attributes.normal, base = pos.length / 3;
      for (let k = 0; k < p.count; k++) {
        const zz = Math.max(0, z + p.getZ(k) * rad * 0.8);           // flatten: nothing below the base
        pos.push(x + p.getX(k) * rad, y + p.getY(k) * rad * 0.7, zz);
        const flat = zz === 0;
        nor.push(flat ? 0 : nn.getX(k), flat ? 0 : nn.getY(k), flat ? -1 : nn.getZ(k));
      }
      for (let k = 0; k < g.index.count; k++) idx.push(base + g.index.getX(k));
      g.dispose();
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(pos.length), 3));
    geo.setIndex(idx);
    geo.userData.h = Math.max(...pos.filter((_, i) => i % 3 === 2)) || 1;
    return geo;
  }
  const cloudMat = basic({ vertexColors: true });
  const clouds = [];
  for (let i = 0; i < N; i++) {
    const w = S0 + (S1 - S0) * R();
    const mesh = new T.Mesh(puffCloud(w, R), cloudMat);
    mesh.frustumCulled = false; mesh.renderOrder = -900;
    root.add(mesh);
    clouds.push({ mesh, angle: ((i + 0.15 + 0.7 * R()) / N) * 2 * PI, dist: D0 + (D1 - D0) * R(), height: H0 + (H1 - H0) * R(),
                  speed: DRIFT * (0.6 + 0.8 * R()), turn: R() * PI });
  }

  // ------------------------------------------------------------ stars (night), moon / sun with a soft halo
  const NS = o.stars ?? 700, starPos = new Float32Array(NS * 3), starCol = new Float32Array(NS * 3), starSeed = [];
  for (let i = 0; i < NS; i++) {
    const az = R() * 2 * PI, el = Math.asin(0.12 + 0.88 * R());     // above ~7 degrees
    const r = DOME * 0.97;
    starPos.set([Math.cos(el) * Math.cos(az) * r, Math.cos(el) * Math.sin(az) * r, Math.sin(el) * r], i * 3);
    starSeed.push([0.35 + 0.65 * R() ** 2, R() * 6.28, 0.04 + 0.1 * R()]);
  }
  const starGeo = new T.BufferGeometry();
  starGeo.setAttribute('position', new T.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new T.BufferAttribute(starCol, 3));
  const stars = new T.Points(starGeo, new T.PointsMaterial({ size: o.starSize ?? 2.6, sizeAttenuation: false, vertexColors: true,
    transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  stars.frustumCulled = false; stars.renderOrder = -950;
  root.add(stars);

  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.25, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    return new T.CanvasTexture(c);
  })();
  function orb(opt, color, glowColor) {
    const g = new T.Group(); if (!opt) return null;
    const dir = new T.Vector3(...(opt.dir ?? [-0.2, 1, 0.4])).normalize(), d = DOME * 0.9;
    const rad = d * Math.tan(((opt.size ?? 2) * PI) / 180);
    const disc = new T.Mesh(new T.SphereGeometry(rad, 32, 16), basic({ color: new T.Color(opt.color ?? color), depthWrite: false }));
    const halo = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: new T.Color(opt.glow ?? glowColor), transparent: true,
      depthWrite: false, fog: false, toneMapped: false, blending: T.AdditiveBlending, opacity: opt.halo ?? 0.55 }));
    halo.scale.setScalar(rad * (opt.haloSize ?? 7));
    for (const m of [disc, halo]) { m.position.copy(dir).multiplyScalar(d); m.frustumCulled = false; m.renderOrder = -940; g.add(m); }
    root.add(g); return g;
  }
  const moon = orb(o.moon === false ? null : (o.moon ?? {}), '#FFF3CF', '#BFD2FF');
  const sun = orb(o.sun ? o.sun : null, '#FFF6D8', '#FFE2A0');

  // ------------------------------------------------------------ palettes
  const C = (h) => new T.Color(h);
  let P = null, lastT = null;
  function setTime(t) {
    if (t === lastT) return;                                       // cheap to call every frame
    lastT = t;
    P = typeof t === 'string' ? PALETTES[t] : { ...PALETTES.day, ...t };
    const top = C(P.top), hor = C(P.horizon), c = new T.Color();
    const p = domeGeo.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const e = Math.max(0, p.getZ(k) / DOME);                     // 0 at the horizon, 1 straight up
      c.copy(hor).lerp(top, Math.pow(e, 0.55)).multiplyScalar(P.gain ?? 1).toArray(domeCol, k * 3);   // gain > 1: brighter than #FFF before tone mapping
    }
    domeGeo.attributes.color.needsUpdate = true;
    const cTop = C(P.cloudTop), cBot = C(P.cloudBottom), L = new T.Vector3(0.35, -0.45, 0.82).normalize();
    for (const cl of clouds) {
      const g = cl.mesh.geometry, pp = g.attributes.position, nn = g.attributes.normal, col = g.attributes.color, h = g.userData.h;
      for (let k = 0; k < pp.count; k++) {
        const up = Math.min(1, pp.getZ(k) / h), lit = Math.max(0, nn.getX(k) * L.x + nn.getY(k) * L.y + nn.getZ(k) * L.z);
        c.copy(cBot).lerp(cTop, Math.min(1, 0.15 + 0.6 * Math.pow(up, 0.8) + 0.35 * lit)).multiplyScalar(P.cloudGain ?? 1).toArray(col.array, k * 3);
      }
      col.needsUpdate = true;
    }
    stars.visible = P.stars > 0;
    if (moon) moon.visible = P.moon > 0;
    if (sun) sun.visible = P.sun > 0;
  }
  setTime(o.time ?? 'day');

  // ------------------------------------------------------------ per frame: follow the camera, drift, twinkle
  const camLocal = new T.Vector3();
  function update(f) {
    E.camera.updateMatrixWorld();
    E.SET.updateMatrixWorld();
    camLocal.copy(E.camera.position);
    E.SET.worldToLocal(camLocal);
    root.position.copy(camLocal);
    const t = (f - 1) / E.FPS;
    for (const cl of clouds) {
      const a = cl.angle + (cl.speed * t) / cl.dist;
      cl.mesh.position.set(Math.cos(a) * cl.dist, Math.sin(a) * cl.dist, cl.height - camLocal.z);
      cl.mesh.rotation.z = a + PI / 2 + 0.25 * Math.sin(cl.turn);   // long side across the view
    }
    if (stars.visible) {
      for (let i = 0; i < NS; i++) {
        const [b, ph, sp] = starSeed[i];
        const v = P.stars * b * (0.75 + 0.25 * Math.sin(f * sp + ph));
        starCol[i * 3] = v; starCol[i * 3 + 1] = v; starCol[i * 3 + 2] = v * 1.05;
      }
      starGeo.attributes.color.needsUpdate = true;
    }
  }
  E.afterFrame(update);

  return { root, dome, clouds, stars, moon, sun, setTime, update, palette: () => P };
}
