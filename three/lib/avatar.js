// avatar.js: blocky avatar (2x2x1-stud torso, 1x2x1 legs, slim arms, small rounded head with a face sticker),
// hair, the 8-expression face sheet and the "phase" (see-through glow) effect.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { uvBlockGeo, clumpGeo } from './kit.js';
import { rng } from './codetex.js';

export const S = 0.25;   // one stud in metres. Torso 2x2x1 studs, legs 1x2x1, arms 0.8 wide, head 1.25.
export const EXPR = { smile: 0, surprised: 1, smirk: 2, sad: 3, sleep: 4, laugh: 5, mischief: 6, scared: 7 };
export const PARTS = ['leg_L', 'leg_R', 'arm_L', 'arm_R', 'neck', 'hips'];
const PI = Math.PI;
const C = (hex) => new THREE.Color(hex);

export function createAvatarKit(engine) {
  const { L } = engine;

  // Phase effect: the Blender node tree "Layer Weight Facing (blend 0.35) -> map 0.18..1 -> mix of transparent and
  // blue emission x2.5", mixed with the normal surface by uPhase (0 = solid, 1 = see-through glowing).
  function ghostify(m, ch, opts = {}) {
    m.transparent = true;
    m.userData.avatar = true;                                       // lib/cinematic.js gives these the toy-plastic finish
    ch.mats.push(m);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uPhase = ch.uPhase;
      let head = 'uniform float uPhase;\n';
      if (opts.hand) {
        sh.uniforms.uHand = { value: opts.hand };
        sh.uniforms.uSkin = { value: C(opts.skin) };
        head += 'uniform float uHand;\nuniform vec3 uSkin;\n';
      }
      let f = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + head);
      if (opts.hand) f = f.replace('#include <map_fragment>', `
        vec4 sampledDiffuseColor = vMapUv.y < uHand ? vec4(uSkin, 1.0)
          : texture2D(map, vec2(vMapUv.x, (vMapUv.y - uHand) / (1.0 - uHand)));
        diffuseColor *= sampledDiffuseColor;`);
      if (opts.face) {
        f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.a *= (1.0 - 0.45 * uPhase);');
      } else {
        f = f.replace('#include <opaque_fragment>', `#include <opaque_fragment>
        {
          float fcg = pow(clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 0.7);
          float fac = 0.18 + 0.82 * (1.0 - fcg);
          float a = (1.0 - uPhase) + uPhase * fac;
          vec3 prem = (1.0 - uPhase) * gl_FragColor.rgb + uPhase * fac * vec3(0.35, 0.8, 1.0) * ${(2.5 * L.glow).toFixed(3)};
          gl_FragColor = vec4(prem / max(a, 1e-4), a);
        }`);
      }
      sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'ghost' + (opts.hand ? 'H' : '') + (opts.face ? 'F' : '');
    return m;
  }
  const solidMat = (hex, rough, coat) =>
    new THREE.MeshPhysicalMaterial({ color: C(hex), roughness: rough, clearcoat: coat, clearcoatRoughness: 0.25 });
  const clothMat = (src) =>
    new THREE.MeshPhysicalMaterial({ map: engine.texture(src), roughness: 0.62, sheen: 0.15, sheenColor: C('#ffffff') });

  // buildAvatar(name, spec)
  //   spec.outfit = { front, back, sleeve, leg }   canvas (codetex.js) or image path; back defaults to sleeve
  //   spec.faces  = 4x2 expression sheet           canvas (CT.faceSheet()) or image path
  //   spec.skin (colour), spec.hair: a hair object (see buildHair) or a colour + spec.hairStyle preset, spec.scale, spec.seed
  // Returns pivots P.root, P.hips, P.leg_L/R, P.arm_L/R, P.neck (rotate them, order ZYX) and P.ch (effects).
  function buildAvatar(name, spec) {
    const o = { skin: '#E8B48C', hair: '#4A2E1C', hairStyle: 'messy', scale: 1, seed: 3, ...spec };
    const ch = { name, uPhase: { value: 0 }, mats: [], meshes: [] };
    const skinM = ghostify(solidMat(o.skin, 0.45, 0.25), ch);
    const front = ghostify(clothMat(o.outfit.front), ch);
    const back = ghostify(clothMat(o.outfit.back || o.outfit.sleeve), ch);
    const side = ghostify(clothMat(o.outfit.sleeve), ch);
    const arm = ghostify(clothMat(o.outfit.sleeve), ch, { hand: 0.2, skin: o.skin });   // bottom 20% = hand
    const leg = ghostify(clothMat(o.outfit.leg), ch);
    const piv = (nm, loc, parent) => {
      const e = new THREE.Object3D(); e.name = nm; e.position.set(...loc); e.rotation.order = 'ZYX'; parent.add(e); return e;
    };
    const part = (geo, mats, loc, parent, cast = true) => {
      const m = new THREE.Mesh(geo, mats); m.position.set(...loc); m.rotation.order = 'ZYX';
      m.castShadow = cast; m.receiveShadow = true; parent.add(m); ch.meshes.push(m); return m;
    };
    const root = piv(name, [0, 0, 0], engine.SET);       // root = between the feet, on the floor
    root.scale.setScalar(o.scale);
    const hips = piv(name + '_hips', [0, 0, 2 * S], root);
    const P = { root, hips, scale: o.scale };
    for (const [sd, sx] of [['L', 1], ['R', -1]]) {        // L = character's left (+x when facing -y)
      const lp = piv(name + '_leg_' + sd, [(sx * S) / 2, 0, 0], hips);
      part(uvBlockGeo(S - 0.002, S, 2 * S), leg, [0, 0, -S], lp);
      P['leg_' + sd] = lp;
    }
    part(uvBlockGeo(2 * S, S, 2 * S), [side, side, back, front, side, side], [0, 0, S], hips);
    const aw = 0.8 * S;
    for (const [sd, sx] of [['L', 1], ['R', -1]]) {        // shoulder pivot; arm hangs down -z
      const sp = piv(name + '_arm_' + sd, [sx * (S + aw / 2), 0, 1.5 * S], hips);
      part(uvBlockGeo(aw - 0.002, aw, 2 * S), [arm, arm, arm, arm, arm, skinM], [0, 0, -0.5 * S], sp);
      P['arm_' + sd] = sp;
    }
    const neck = piv(name + '_neck', [0, 0, 2 * S + 0.004], hips);
    const hs = 1.25 * S, hz = hs / 2, half = hs / 2;
    part(new RoundedBoxGeometry(hs, hs * 0.97, hs, 5, 0.085), skinM, [0, 0, hz], neck);
    // face sticker: a plane just in front of the head (-y), showing one cell of the 4x2 sheet
    const faceTex = engine.texture(o.faces, { unique: true });
    faceTex.repeat.set(0.25, 0.5);
    const faceM = ghostify(new THREE.MeshStandardMaterial({ map: faceTex, transparent: true, roughness: 0.5, depthWrite: false }), ch, { face: true });
    faceM.userData.noDepth = true;
    const fw = hs * 0.86, fh = fw / 0.884;               // a sheet cell is 0.884 wide : 1 high
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute([-fw / 2, 0, -fh / 2, fw / 2, 0, -fh / 2, fw / 2, 0, fh / 2, -fw / 2, 0, fh / 2], 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    fg.setAttribute('normal', new THREE.Float32BufferAttribute([0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0], 3));
    fg.setIndex([0, 1, 2, 0, 2, 3]);
    const face = part(fg, faceM, [0, (-hs * 0.97) / 2 - 0.0025, hz - 0.01], neck, false);
    face.receiveShadow = false;
    face.userData.noShadow = true;
    const hairColor = typeof o.hair === 'object' ? o.hair.color || '#4A2E1C' : o.hair;
    buildHair(o, ghostify(solidMat(hairColor, 0.55, 0.1), ch), part, neck, hs, hz, half);
    Object.assign(P, { neck, ch, faceTex, face });
    return P;
  }

  // ---------------------------------------------------------------- hair, built from parts
  // spec.hair can be a colour string plus spec.hairStyle (legacy presets), or an object describing the hairdo:
  //   { color, cap: 0..1 (top thickness; 0 = bald top), back: 'none'|'short'|'neck'|'shoulder'|'long',
  //     sides: 'none'|'short'|'long', fringe: 'none'|'straight'|'side'|'spiky'|'curtain'|'swoop',
  //     top: 'flat'|'messy'|'spiky'|'curly'|'quiff'|'mohawk'|'bun', tie: 'none'|'ponytail'|'pigtails'|'braid',
  //     part: -1|0|1 (side the fringe sweeps to), volume: 0.8..1.4 (curl / spike size), length: 0.7..1.5, count, seed }
  // Pick these per character from the story (age, mood, era, job). The presets exist only for old projects.
  const HAIR_PRESET = {
    messy: { cap: 0.42, back: 'short', fringe: 'spiky', top: 'messy' },          // Max's hair in the worked example
    short: { cap: 0.42, back: 'short' },
    long: { cap: 0.42, back: 'shoulder', sides: 'long', fringe: 'straight' },
    none: { cap: 0, back: 'none' },
  };
  function buildHair(o, hairM, part, neck, hs, hz, half) {
    const h = typeof o.hair === 'object' ? { ...o.hair } : { ...(HAIR_PRESET[o.hairStyle] || HAIR_PRESET.short) };
    const cap = h.cap ?? 0.42, vol = h.volume ?? 1, len = h.length ?? 1, side = h.part ?? 1;
    const RB = (w, d, hh, r) => new RoundedBoxGeometry(w, d, hh, 3, Math.min(r, w / 2 - 0.001, d / 2 - 0.001, hh / 2 - 0.001));
    const rnd = rng(h.seed ?? o.seed), U = (a, b) => a + (b - a) * rnd();
    const add = (a, b) => a.map((x, i) => x + b[i]), mul = (a, k) => a.map((x) => x * k);
    const top = hz + half;                                             // top of the head
    const clump = (pts, r) => part(clumpGeo(pts, r), hairM, [0, 0, 0], neck);
    const ball = (p, r) => part(new THREE.SphereGeometry(r, 12, 8), hairM, p, neck);
    // cap over the top of the head
    if (cap > 0) part(RB(hs + 0.03, hs + 0.03, hs * cap, 0.06), hairM, [0, 0.008, top - hs * 0.12 - hs * (0.42 - cap) / 2], neck);
    // back of the head
    const backH = { short: 0.75, neck: 0.95, shoulder: 1.35, long: 1.9 }[h.back ?? 'short'];
    if (backH) part(RB(hs + (backH > 1 ? 0.05 : 0.03), hs * (backH > 1 ? 0.3 : 0.28), hs * backH * len, 0.05), hairM,
      [0, half - hs * (backH > 1 ? 0.04 : 0.08), hz + 0.02 - ((backH * len - 0.75) * hs) / 2], neck);   // hangs from under the cap
    // sides (over the ears)
    if (h.sides === 'short' || h.sides === 'long') {
      const sh = h.sides === 'long' ? 1.05 * len : 0.5;
      for (const sx of [-1, 1]) part(RB(hs * 0.15, hs * 0.75, hs * sh, 0.04), hairM, [sx * (half + 0.012), 0.03, top - hs * 0.2 - (hs * sh) / 2 + hs * 0.08], neck);
    }
    // fringe
    const f = h.fringe ?? 'none', fz = top - hs * 0.1;
    if (f === 'straight') part(RB(hs + 0.03, hs * 0.14, hs * 0.22 * len, 0.04), hairM, [0, -half + 0.01, fz - hs * 0.02 * len], neck);
    if (f === 'side') { const m = part(RB(hs * 0.85, hs * 0.14, hs * 0.24, 0.04), hairM, [side * 0.035, -half + 0.012, fz - 0.005], neck); m.rotation.y = side * 0.28; }
    if (f === 'curtain') for (const sx of [-1, 1]) { const m = part(RB(hs * 0.5, hs * 0.13, hs * 0.26 * len, 0.04), hairM, [sx * hs * 0.27, -half + 0.012, fz - 0.01], neck); m.rotation.y = -sx * 0.4; }
    if (f === 'spiky') for (let k = 0; k < (h.count ?? 7); k++) {
      const n = h.count ?? 7, x = -half + 0.02 + (k * (hs - 0.04)) / (n - 1);
      const p0 = [x, -half + 0.02, top - 0.01];
      const p1 = add(p0, [side * (0.025 + U(-0.01, 0.01)), -0.045, -0.035 * len]);
      clump([p0, p1, add(p1, [side * (0.035 + U(-0.01, 0.015)), -0.012, (-0.045 - U(0, 0.025)) * len])], 0.032);
    }
    if (f === 'swoop') {                                               // one big lock across the forehead
      const p0 = [-side * half * 0.7, -half + 0.02, top + 0.01];
      clump([p0, [0, -half - 0.03, top - 0.02], [side * half * 0.65, -half - 0.02, top - 0.07 * len], [side * half * 0.95, -half + 0.02, top - 0.12 * len]], 0.05 * vol);
    }
    // top
    const t = h.top ?? 'flat';
    if (t === 'messy') {
      for (let k = 0; k < 16; k++) {
        const ang = ((-70 + k * (320 / 15)) * PI) / 180, dv = [Math.sin(ang), Math.cos(ang), 0];
        if (dv[1] < -0.55) continue;
        const p0 = add([0, 0, hz + half * 0.55], mul(dv, half * 0.95));
        const p1 = add(add(p0, mul(dv, 0.032)), [0, 0, -0.055]);
        clump([p0, p1, add(add(p1, mul(dv, 0.012)), [U(-0.015, 0.015), 0, -0.06 - U(0, 0.035)])], 0.036);
      }
      for (let k = 0; k < 9; k++) {
        const a = U(0, 2 * PI), r = U(0, half * 0.6);
        const p0 = [Math.cos(a) * r, Math.sin(a) * r * 0.8, top + 0.02];
        const od = new THREE.Vector3(Math.cos(a) * 0.5, Math.sin(a) * 0.5 + 0.3, 0.9).normalize();
        const p1 = add(p0, [od.x * 0.05, od.y * 0.05, od.z * 0.05]);
        clump([p0, p1, add(p1, [U(-0.03, 0.03), 0.03, 0.02 + U(0, 0.03)])], 0.038);
      }
    }
    if (t === 'spiky') for (let k = 0; k < (h.count ?? 9); k++) {        // spikes standing up from the crown
      const a = U(0, 2 * PI), r = U(0.1, 0.85) * half;
      const p0 = [Math.cos(a) * r, Math.sin(a) * r * 0.9 + 0.01, top + 0.01];
      const out = [Math.cos(a) * 0.35, Math.sin(a) * 0.35 + 0.15, 1];
      clump([p0, add(p0, mul(out, 0.05 * len * vol)), add(p0, mul(out, 0.11 * len * vol))], 0.04 * vol);
    }
    if (t === 'curly') {                                               // small balls all over the cap: curls, an afro at volume > 1.2
      const n = h.count ?? 34, R = (half + 0.045) * (0.95 + 0.25 * (vol - 1));      // on the outside of the cap
      for (let k = 0; k < n; k++) {
        const u = U(0, 1), a = U(0, 2 * PI), el = Math.acos(1 - u * 0.9);   // upper hemisphere, more near the top
        const p = [Math.sin(el) * Math.cos(a) * R, Math.sin(el) * Math.sin(a) * R + 0.01, hz + Math.cos(el) * R * 0.85 + 0.03];
        if (p[1] < -half * 0.55 && p[2] < top - 0.02) continue;         // keep the forehead clear
        ball(p, 0.045 * vol);
      }
    }
    if (t === 'quiff') clump([[0, -half + 0.03, top], [0, -half - 0.02, top + 0.05 * vol], [0, -half + 0.05, top + 0.09 * vol], [0, -half + 0.12, top + 0.06 * vol]], 0.07 * vol);
    if (t === 'mohawk') for (let k = 0; k < (h.count ?? 6); k++) {
      const y = -half * 0.85 + (k * half * 1.7) / ((h.count ?? 6) - 1);
      clump([[0, y, top], [0, y + 0.01, top + 0.06 * len], [0, y + 0.02, top + 0.12 * len]], 0.04 * vol);
    }
    if (t === 'bun') ball([0, half * 0.35, top + 0.045 * vol], 0.07 * vol);
    // ties
    const tie = h.tie ?? 'none';
    if (tie === 'ponytail') clump([[0, half + 0.01, top - 0.02], [0, half + 0.07, top - 0.08], [0, half + 0.06, top - 0.2 * len], [0, half + 0.03, top - 0.32 * len]], 0.05 * vol);
    if (tie === 'pigtails') for (const sx of [-1, 1]) clump([[sx * half, 0.02, top - 0.05], [sx * (half + 0.07), 0.03, top - 0.1], [sx * (half + 0.08), 0.03, top - 0.22 * len], [sx * (half + 0.05), 0.02, top - 0.3 * len]], 0.042 * vol);
    if (tie === 'braid') for (let k = 0; k < 6; k++) ball([0, half + 0.03 + 0.01 * Math.sin(k), top - 0.06 - k * 0.055 * len], 0.04 * vol * (1 - k * 0.06));
  }

  // expression index 0..7 (EXPR): picks one cell of the 4x2 sheet
  function setExpr(P, idx) {
    const i = Math.round(idx), col = i % 4, row = Math.floor(i / 4);
    P.faceTex.offset.set(0.25 * col, 0.5 * (1 - row));
  }
  // phase 0..1: 0 solid, 1 see-through glowing (stops writing depth past 0.3, stops casting shadows past 0.5)
  function setPhase(P, v) {
    const ch = P.ch;
    ch.uPhase.value = v;
    for (const m of ch.mats) m.depthWrite = !m.userData.noDepth && v < 0.3;
    for (const m of ch.meshes) if (!m.userData.noShadow) m.castShadow = v < 0.5;
  }
  // Close-up straight at a character's face (texture and expression checks): mp.portrait(...) after setFrame.
  function portrait(P, dist = 0.75) {
    engine.scene.updateMatrixWorld(true);
    const q = P.neck.getWorldQuaternion(new THREE.Quaternion());
    const fp = P.face.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(0, -1, 0).applyQuaternion(q);
    const up = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const cam = engine.camera;
    cam.up.copy(up);
    cam.position.copy(fp).addScaledVector(fwd, dist).addScaledVector(up, 0.04);
    cam.lookAt(fp);
    engine.renderNow();
    cam.up.set(0, 1, 0);
  }
  return { buildAvatar, setExpr, setPhase, portrait, ghostify };
}
