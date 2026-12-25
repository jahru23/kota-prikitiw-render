// anim.js: keyframe tracks, pose keys, camera cuts and the phase ripple effect.
import * as THREE from 'three';
import { PARTS } from './avatar.js';

// track([[frame, value | [values]], ...], mode): 'bezier' (default), 'linear' or 'constant' (holds; expressions).
// 'bezier' is Blender's auto-clamped Bezier, approximated with cubic Hermite: slopes from the neighbours, flat at
// the ends and at every local peak or dip (no overshoot).
export function track(keys, mode = 'bezier') {
  const map = new Map();
  for (const [f, v] of keys) map.set(f, Array.isArray(v) ? v.slice() : [v]);
  const F = [...map.keys()].sort((a, b) => a - b), V = F.map((f) => map.get(f)), dim = V[0].length;
  const M = V.map(() => new Array(dim).fill(0));
  if (mode === 'bezier') for (let i = 1; i < F.length - 1; i++) for (let c = 0; c < dim; c++) {
    const a = V[i - 1][c], b = V[i][c], d = V[i + 1][c];
    M[i][c] = (b >= a && b >= d) || (b <= a && b <= d) ? 0 : (d - a) / (F[i + 1] - F[i - 1]);
  }
  return { F, V, M, dim, mode };
}
// at(track, frame): the value at any (fractional) frame
export function at(tr, f) {
  const { F, V, M, dim, mode } = tr, n = F.length;
  if (f <= F[0]) return dim === 1 ? V[0][0] : V[0].slice();
  if (f >= F[n - 1]) return dim === 1 ? V[n - 1][0] : V[n - 1].slice();
  let i = 0;
  while (f >= F[i + 1]) i++;
  const h = F[i + 1] - F[i], t = (f - F[i]) / h, t2 = t * t, t3 = t2 * t, out = [];
  for (let c = 0; c < dim; c++) {
    const p0 = V[i][c], p1 = V[i + 1][c];
    if (mode === 'constant') out.push(p0);
    else if (mode === 'linear') out.push(p0 + (p1 - p0) * t);
    else out.push((2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * M[i][c] * h + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * M[i + 1][c] * h);
  }
  return dim === 1 ? out[0] : out;
}

// Root rotation z that makes a character face the direction (dx, dy) in set coordinates.
// 0 = facing -y (toward a camera at the front), PI/2 = facing +x, -PI/2 = facing -x, PI = facing +y (back to camera).
export const headingTo = (dx, dy) => Math.atan2(dy, dx) + Math.PI / 2;

// Character animation in one object:
//   const A = actor(P)
//   A.loc(f, [x, y, z]); A.rot(f, [rx, ry, rz]); A.pose(f, { armL: [..], legR: [..], neck: [..], hips: [..] })
//   A.phase(f, v); A.expr(f, EXPR.smile)
//   A.apply(f, kit)   -> sets every pivot, the phase and the expression for frame f
// pose(): every part not named goes back to [0, 0, 0] at that key, so each pose is complete.
export function actor(P) {
  const k = { loc: [], rot: [], phase: [], expr: [], pose: Object.fromEntries(PARTS.map((p) => [p, []])) };
  let built = null;
  const name = { legL: 'leg_L', legR: 'leg_R', armL: 'arm_L', armR: 'arm_R', neck: 'neck', hips: 'hips' };
  const A = {
    P,
    loc: (f, v) => (k.loc.push([f, v]), A),
    rot: (f, v) => (k.rot.push([f, v]), A),
    phase: (f, v) => (k.phase.push([f, v]), A),
    expr: (f, v) => (k.expr.push([f, v]), A),
    pose(f, o = {}) {
      for (const p of PARTS) k.pose[p].push([f, [0, 0, 0]]);
      for (const [key, v] of Object.entries(o)) { const arr = k.pose[name[key]]; arr[arr.length - 1] = [f, v]; }
      return A;
    },
    // walk(f0, f1, [x0, y0], [x1, y1], { step, amp, z }): root moves at an even pace (easing in and out at the
    // ends), facing the direction of travel; legs and arms swing every `step` frames (4 = hurry, 6 = stroll).
    walk(f0, f1, p0, p1, { step = 5, amp = 0.55, z = 0 } = {}) {
      const h = headingTo(p1[0] - p0[0], p1[1] - p0[1]);
      for (let f = f0, s = 1; f < f1; f += step, s = -s) {
        const u = (f - f0) / (f1 - f0), a = amp * s;
        A.loc(f, [p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u, z]).rot(f, [0, 0, h]);
        A.pose(f, { legL: [a, 0, 0], legR: [-a, 0, 0], armL: [-a * 0.8, 0, 0], armR: [a * 0.8, 0, 0] });
      }
      return A.loc(f1, [p1[0], p1[1], z]).rot(f1, [0, 0, h]).pose(f1);
    },
    build() {
      built = {
        loc: k.loc.length ? track(k.loc) : null, rot: k.rot.length ? track(k.rot) : null,
        phase: k.phase.length ? track(k.phase) : null, expr: k.expr.length ? track(k.expr, 'constant') : null,
        pose: Object.fromEntries(PARTS.filter((p) => k.pose[p].length).map((p) => [p, track(k.pose[p])])),
      };
      return built;
    },
    apply(f, kit) {
      const b = built || A.build();
      if (b.loc) P.root.position.set(...at(b.loc, f));
      if (b.rot) P.root.rotation.set(...at(b.rot, f));
      for (const p of Object.keys(b.pose)) P[p].rotation.set(...at(b.pose[p], f));
      if (b.phase) kit.setPhase(P, at(b.phase, f));
      if (b.expr) kit.setExpr(P, at(b.expr, f));
    },
  };
  return A;
}

// Camera cuts: shots = [{ from, keys: [[frame, [px, py, pz, tx, ty, tz]], ...], roll?, whipIn?, whipOut?, whipDir? }, ...]
// in frame order. The shot whose `from` is the last one <= f is live: a hard cut happens at each `from`.
// Whip pan between two shots: whipOut: 4 on the shot that ends (the camera snaps sideways faster and faster),
// whipIn: 4 on the next one (it arrives from the other side and settles); whipDir 1 = pan left, -1 = right.
// The MP4's motion blur turns the snap into a streak; use it for a change of place, not inside one scene.
export function cameraCuts(engine, shots) {
  const tr = shots.map((s, i) => ({ ...s, t: track(s.keys), rollT: s.roll ? track(s.roll) : null,
                                    end: i + 1 < shots.length ? shots[i + 1].from : Infinity }));
  const SWING = 1.25;                                               // radians at the cut
  const fn = (f) => {
    let s = tr[0];
    for (const x of tr) if (f >= x.from) s = x;
    const dir = s.whipDir ?? 1;
    let pan = 0;
    if (s.whipOut && f > s.end - s.whipOut) pan += dir * SWING * Math.pow((f - (s.end - s.whipOut)) / s.whipOut, 2);
    if (s.whipIn && f < s.from + s.whipIn) pan -= dir * SWING * Math.pow(1 - (f - s.from) / s.whipIn, 2);
    const c = at(s.t, f);
    engine.aim(c.slice(0, 3), c.slice(3, 6), s.rollT ? at(s.rollT, f) : 0, pan);
  };
  // true on whip-pan frames: E.setBlur((f) => cam.whipping(f) ? 16 : null) gives them a smooth streak
  fn.whipping = (f) => tr.some((s) => (s.whipOut && f > s.end - s.whipOut - 1 && f < s.end) || (s.whipIn && f >= s.from && f < s.from + s.whipIn));
  return fn;
}

// Phase ripple: a glowing ring that spreads where a body passes through a surface.
// ripples.add(frame, [x, y, z], [rx, ry, rz] | null, size, duration); ripples.apply(f) every frame.
export function createRipples(engine) {
  const list = [];
  const ringMat = () => new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uFade; varying vec2 vP;
      float ramp(float x){ if (x < 0.05) return mix(0.0, 0.3, x / 0.05); if (x < 0.12) return mix(0.3, 1.0, (x - 0.05) / 0.07);
        if (x < 0.28) return mix(1.0, 0.0, (x - 0.12) / 0.16); return 0.0; }
      void main(){ float a = ramp(max(1.0 - length(vP), 0.0)) * uFade; gl_FragColor = vec4(vec3(0.4, 0.85, 1.0) * ${(6.0 * engine.L.glow).toFixed(3)}, a); }`,
  });
  return {
    add(f, loc, rot, size = 0.75, dur = 14) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 48), ringMat());
      m.position.set(...loc);
      if (rot) m.rotation.set(...rot);
      m.renderOrder = 10;
      engine.SET.add(m);
      list.push({ m, sc: track([[f - 1, 0.05], [f, 0.12], [f + dur / 2, size * 0.75], [f + dur, size]]),
                  fade: track([[f - 1, 0], [f, 1], [f + dur / 2, 0.8], [f + dur, 0]]) });
    },
    apply(f) {
      for (const r of list) {
        r.m.scale.setScalar(at(r.sc, f));
        const a = at(r.fade, f);
        r.m.material.uniforms.uFade.value = a;
        r.m.visible = a > 0.001;
      }
    },
  };
}
