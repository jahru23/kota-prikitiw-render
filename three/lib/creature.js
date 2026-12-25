// creature.js: a kit of parts for NON-HUMAN characters (monsters, giants, beasts, pets). Only the townspeople are
// blocky avatars with sticker faces; creatures are sculpted: a skull with a muzzle and a nose, eyes set into the head
// with upper and lower lids and furry brow ridges, cheeks, and a hinged lower jaw that really opens (mouth cavity,
// tongue, teeth or fangs). The fur is real geometry: shells grown out along the surface (strands, a fuzzy silhouette),
// not a texture on a bald ball. Nothing here is a fixed look: decide the design from the story, then pick the options.
// Set coordinates: x right, y depth, z up; the creature faces -y at heading 0.
//
//   const beast = createCreature(E, {
//     at: [0, 30, 0], scale: 3, color: '#3D6B3A', muzzle: '#8FB46E', belly: '#6E9B5A',
//     fur: { length: 0.08, density: 70, layers: 18 },  // false = smooth skin (reptiles, aliens, slime)
//     body: { w: 0.5, d: 0.45, h: 1.0 }, head: { r: 0.42, wide: 1.2, z: 0.3 }, snout: 1.3,
//     eyes: { count: 2, size: 0.8, gap: 0.2, iris: '#FF3B2F', pupil: 'slit', glow: 0.8 },
//     mouth: { teeth: 'fangs' },                          // 'none' | 'small' | 'fangs' | 'jagged'
//     horns: { count: 2, length: 0.45, curve: 0.6, color: '#2B2420' }, ears: 'pointy', tuft: { count: 5 },
//     arms: { length: 1.2, thick: 0.9 }, hands: 'claws', tail: { length: 1.2 }, spikes: { count: 6 },
//   });
//   beast.pose({ lean: 0.2, look: 0.1, armR: [-1.6, 0, 0.3], eyes: [0, 0], blink: 0 });   // every frame
//   beast.setExpr('angry');   // 'smile' | 'laugh' | 'surprised' | 'sad' | 'mischief' | 'curious' | 'angry' | 'sleep'
//   beast.palm('R'), beast.face(), beast.front(12), beast.eye(0)    // set-coordinate points for cameras and props
import * as THREE from 'three';

const PI = Math.PI;
let strandTex = null;
function strands() {                                                   // one random height per strand, tiles
  if (strandTex) return strandTex;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N * N; i++) { const v = Math.pow(r(), 0.7) * 255; img.data.set([v, v, v, 255], i * 4); }
  x.putImageData(img, 0, 0);
  strandTex = new THREE.CanvasTexture(c);
  strandTex.wrapS = strandTex.wrapT = THREE.RepeatWrapping; strandTex.magFilter = strandTex.minFilter = THREE.NearestFilter;
  strandTex.colorSpace = THREE.NoColorSpace;
  return strandTex;
}

export function createCreature(E, o = {}) {
  const T = THREE, s = o.scale ?? 1;
  const body = { w: 0.62, d: 0.5, h: 0.82, ...(o.body || {}) };
  const hd = { r: 0.5, wide: 1, z: 0.28, ...(o.head || {}) };
  const ey = { count: 2, size: 1, gap: 0.19, height: 0.1, iris: '#F5B83A', sclera: '#FBFBF7', pupil: 'round', glow: 0,
    ...(typeof o.eyes === 'object' ? o.eyes : { iris: o.eyes ?? '#F5B83A' }) };
  const mo = { teeth: 'small', ...(o.mouth || {}) };
  const horns = o.horns === false ? null : { count: 2, length: 0.3, curve: 0.38, color: '#F4E9C8', ...(typeof o.horns === 'object' ? o.horns : {}) };
  const arm = { length: 1, thick: 1, ...(o.arms || {}) };
  const ears = o.ears === undefined ? 'pointy' : o.ears;
  const fur = o.fur === false ? null : { length: 0.06, density: 60, layers: 16, ...(typeof o.fur === 'object' ? o.fur : {}) };
  const snout = o.snout ?? 1;
  const C = (c) => new T.Color(c);
  const col = { fur: o.color ?? '#8E6BE8', belly: o.belly ?? '#C9B6F5', muzzle: o.muzzle ?? o.belly ?? '#C9B6F5' };

  // ---------------------------------------------------------------- materials and fur shells
  const skin = (c) => new T.MeshStandardMaterial({ color: c, roughness: fur ? 0.95 : 0.55 });
  const M = { body: skin(col.fur), belly: skin(col.belly), muzzle: skin(col.muzzle), white: new T.MeshStandardMaterial({ color: ey.sclera, roughness: 0.2 }),
    iris: new T.MeshStandardMaterial({ color: ey.iris, roughness: 0.25, emissive: C(ey.iris), emissiveIntensity: 0.12 + 1.6 * ey.glow }),
    black: new T.MeshStandardMaterial({ color: '#120E14', roughness: 0.25 }), cavity: new T.MeshStandardMaterial({ color: o.mouthColor ?? '#3A0F1E', roughness: 0.7 }),
    tongue: new T.MeshStandardMaterial({ color: '#E8677F', roughness: 0.45 }), teeth: new T.MeshStandardMaterial({ color: '#FBFBF2', roughness: 0.3 }),
    nose: new T.MeshStandardMaterial({ color: o.noseColor ?? '#2A1A2E', roughness: 0.35 }), horn: new T.MeshStandardMaterial({ color: horns?.color ?? '#F4E9C8', roughness: 0.45 }),
    claw: new T.MeshStandardMaterial({ color: o.spikes?.color ?? horns?.color ?? '#F4E9C8', roughness: 0.45 }) };
  const shellCache = {};
  function shellMat(c, h, len) {                                      // one fur layer: pushed out along the normal, strands cut by height
    const key = c + h + len;
    if (shellCache[key]) return shellCache[key];
    const m = new T.MeshStandardMaterial({ color: c, roughness: 0.95 });
    m.defines = { USE_UV: '' };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uH: { value: h }, uLen: { value: len }, uStr: { value: strands() }, uDen: { value: fur.density } });
      sh.vertexShader = 'uniform float uH; uniform float uLen;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  transformed += normalize(objectNormal) * uLen * uH;\n  transformed.z -= uLen * uH * uH * 0.35;');   // a little droop
      sh.fragmentShader = 'uniform float uH; uniform sampler2D uStr; uniform float uDen;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n  float sn = texture2D(uStr, vUv * vec2(uDen * 2.0, uDen)).r;\n  if (sn < uH) discard;\n  diffuseColor.rgb *= mix(0.55, 1.08, uH);');
    };
    m.customProgramCacheKey = () => 'furshell';
    return (shellCache[key] = m);
  }
  function grow(mesh, c, k = 1) {                                     // fur shells as children: they follow every pose
    if (!fur) return mesh;
    const len = fur.length * k / Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z, 0.001);
    for (let i = 1; i <= fur.layers; i++) {
      const sh = new T.Mesh(mesh.geometry, shellMat(c, i / fur.layers, len)); sh.castShadow = false; sh.receiveShadow = true; mesh.add(sh);
    }
    return mesh;
  }
  const g = (parent, pos = [0, 0, 0]) => { const x = new T.Group(); x.position.set(...pos); x.rotation.order = 'ZYX'; parent.add(x); return x; };
  const m = (geo, mat, parent, pos = [0, 0, 0], sc = null) => { const x = new T.Mesh(geo, mat); x.position.set(...pos); if (sc) x.scale.set(...sc); x.castShadow = !!o.shadows; x.receiveShadow = true; parent.add(x); return x; };
  const sph = (r = 1, w = 40, h = 26) => new T.SphereGeometry(r, w, h).rotateX(PI / 2);   // poles on z
  const cone = (r, h, seg = 14) => new T.ConeGeometry(r, h, seg).rotateX(PI / 2);         // points +z
  const furry = (geo, c, parent, pos, sc = null, k = 1) => grow(m(geo, skin(c), parent, pos, sc), c, k);

  // ---------------------------------------------------------------- body, legs, arms
  const root = g(E.SET, o.at ?? [0, 0, 0]); root.scale.setScalar(s); root.rotation.z = o.heading ?? 0;
  const torso = g(root);
  const top = body.h * 2;
  furry(sph(), col.fur, torso, [0, 0, body.h], [body.w, body.d, body.h]);
  furry(sph(), col.belly, torso, [0, -body.d * 0.62, body.h * 0.93], [body.w * 0.72, body.d * 0.42, body.h * 0.64], 0.6);
  for (const sx of [-1, 1]) furry(sph(), col.fur, torso, [sx * body.w * 0.5, -0.06, 0.14], [0.22, 0.26, 0.16]);
  const arms = {}, hands = {};
  const aL = 0.42 * arm.length, aR = 0.13 * arm.thick;
  for (const [sd, sx] of [['L', 1], ['R', -1]]) {
    const a = g(torso, [sx * (body.w * 0.92), -0.02, top * 0.7]);
    furry(new T.CapsuleGeometry(aR, aL, 10, 20).rotateX(PI / 2), col.fur, a, [0, 0, -(aL / 2 + aR)]);
    const h = g(a, [0, 0, -(aL + aR * 2 + 0.04)]);
    furry(sph(0.17 * arm.thick), col.fur, h, [0, 0, 0], null, 0.7);
    if (o.hands === 'claws') for (const fx of [-0.08, 0, 0.08]) { const c = m(cone(0.035, 0.17, 10), M.claw, h, [fx, -0.13, -0.12]); c.rotation.x = PI * 0.78; }
    else for (const fx of [-0.08, 0, 0.08]) furry(new T.CapsuleGeometry(0.05, 0.08, 6, 12).rotateX(PI / 2), col.fur, h, [fx, -0.09, -0.15], null, 0.4).rotation.x = 0.5;
    furry(new T.CapsuleGeometry(0.05, 0.06, 6, 12).rotateX(PI / 2), col.fur, h, [sx * 0.14, -0.08, -0.04], null, 0.4).rotation.y = sx * 0.9;
    arms[sd] = a; hands[sd] = h;
  }
  if (o.tail) { const tl = o.tail.length ?? 1; const tail = g(torso, [0, body.d * 0.9, body.h * 0.5]); furry(cone(0.13, 0.9 * tl, 18), col.fur, tail, [0, 0.3 * tl, 0.1]).rotation.x = -1.2; }
  if (o.spikes) { const n = o.spikes.count ?? 5; for (let i = 0; i < n; i++) { const a = -0.2 + (i / Math.max(1, n - 1)) * 1.6;
    const sp = m(cone(0.07, 0.24, 10), M.claw, torso, [0, Math.sin(a) * body.d * 1.02, body.h + Math.cos(a) * body.h * 1.02]); sp.rotation.x = -a; } }

  // ---------------------------------------------------------------- the head: skull, muzzle, nose, jaw, cheeks, eyes in sockets
  const head = g(torso, [0, -0.04, top - 0.19]);
  const R = hd.r, hz = hd.z, cy = -0.06;                               // skull centre (0, cy, hz)
  furry(sph(R, 48, 32), col.fur, head, [0, cy, hz], [hd.wide, 1, 1]);
  const my = cy - R * 0.8 - 0.02 * snout, mz = hz - R * 0.34;          // muzzle centre: low on the front of the skull
  const muz = [0.33 * hd.wide, 0.2 * snout, 0.16];
  furry(sph(), col.muzzle, head, [0, my, mz], muz, 0.45);
  m(sph(), M.nose, head, [0, my - muz[1] * 0.92, mz + muz[2] * 0.55], [0.07, 0.05, 0.045]);
  // the mouth: a dark cavity behind the lips, a hinged lower jaw with the tongue and lower teeth, upper teeth or fangs
  m(sph(), M.cavity, head, [0, my - muz[1] * 0.35, mz - muz[2] * 0.85], [muz[0] * 0.78, muz[1] * 0.75, 0.09]);
  const upperTeeth = [];
  if (mo.teeth === 'fangs') for (const x of [-0.1, 0.1]) { const t = m(cone(0.028, 0.1, 10), M.teeth, head, [x, my - muz[1] * 0.78, mz - muz[2] * 0.88]); t.rotation.x = PI; upperTeeth.push(t); }
  if (mo.teeth === 'jagged') for (let k = -3; k <= 3; k++) { const t = m(cone(0.02, 0.06, 6), M.teeth, head, [k * 0.045, my - muz[1] * 0.8 + Math.abs(k) * 0.012, mz - muz[2] * 0.9]); t.rotation.x = PI; upperTeeth.push(t); }
  if (mo.teeth === 'small') for (const x of [-0.04, 0.04]) upperTeeth.push(m(new T.BoxGeometry(0.05, 0.03, 0.05), M.teeth, head, [x, my - muz[1] * 0.8, mz - muz[2] * 0.9]));
  const jaw = g(head, [0, my + muz[1] * 0.35, mz - muz[2] * 0.75]);   // hinge at the back of the mouth
  const jawLen = muz[1] * 1.15;
  furry(sph(), col.muzzle, jaw, [0, -jawLen * 0.62, -0.035], [muz[0] * 0.86, jawLen * 0.78, 0.075], 0.35);
  m(sph(), M.tongue, jaw, [0, -jawLen * 0.6, 0.012], [muz[0] * 0.55, jawLen * 0.55, 0.035]);
  if (mo.teeth !== 'none') for (const x of mo.teeth === 'jagged' ? [-0.09, -0.03, 0.03, 0.09] : [-0.07, 0.07]) {
    const t = m(cone(0.018, 0.05, 8), M.teeth, jaw, [x, -jawLen * 1.18, 0.03]); upperTeeth.push(t); }
  const cheeks = [-1, 1].map((sx) => furry(sph(), col.muzzle, head, [sx * muz[0] * 0.82, my + 0.03, mz + 0.02], [0.12, 0.1, 0.1], 0.4));
  // eyes: eyeballs set into the skull, iris + pupil that look around, fur lids above and below, a brow ridge over each
  const eyes = [], es = 0.15 * ey.size;
  for (let i = 0; i < ey.count; i++) {
    const f = ey.count === 1 ? 0 : (i / (ey.count - 1)) * 2 - 1;
    const sx = f >= 0 ? 1 : -1, ex = f * ey.gap * (ey.count === 3 ? 1.35 : 1) * hd.wide;
    const ez = hz + ey.height + (ey.count === 3 && f === 0 ? 0.15 : 0);
    const eyN = cy - Math.sqrt(Math.max(0.01, R * R - ex * ex / (hd.wide * hd.wide) - (ez - hz) ** 2)) + es * 0.55;   // sunk into the skull surface
    const e = g(head, [ex, eyN, ez]);
    m(sph(es), M.white, e);
    const look = g(e);
    // iris, pupil and highlight are caps on the eyeball (they follow its curve, so the lids cover them fully)
    const cap = (k, ang, mat) => m(new T.SphereGeometry(es * k, 40, 12, 0, 2 * PI, 0, ang).rotateX(PI), mat, look);
    cap(1.004, 0.7, M.iris); const pupil = cap(1.008, 0.34, M.black);
    const hl = cap(1.012, 0.13, M.white); hl.rotation.set(-0.3, 0, 0.25);
    const lidU = g(e), lidL = g(e);
    furry(new T.SphereGeometry(es * 1.06, 32, 16, 0, 2 * PI, 0, PI * 0.5).rotateX(PI / 2), col.fur, lidU, [0, 0, 0], null, 0.25);
    furry(new T.SphereGeometry(es * 1.06, 32, 16, 0, 2 * PI, 0, PI * 0.5).rotateX(-PI / 2), col.fur, lidL, [0, 0, 0], null, 0.25);
    const brow = g(head, [ex, eyN - es * 0.25, ez + es * 1.05]);
    furry(sph(), col.fur, brow, [0, 0, 0], [es * 1.05, es * 0.55, es * 0.42], 0.5);
    eyes.push({ e, look, pupil, lidU, lidL, brow, sx, bz: ez + es * 1.05 });
  }
  // horns, ears, a crest
  if (horns) for (let i = 0; i < horns.count; i++) {
    const f = horns.count === 1 ? 0 : (i / (horns.count - 1)) * 2 - 1;
    const h = m(cone(0.075, horns.length), M.horn, head, [f * R * hd.wide * 0.48, cy + 0.04, hz + R * 0.86]); h.rotation.y = f * horns.curve; h.rotation.x = 0.15;
  }
  if (ears === 'pointy') for (const sx of [-1, 1]) { const e = furry(new T.ConeGeometry(0.1, 0.24, 14).rotateZ(sx * PI / 2), col.fur, head, [sx * R * hd.wide * 0.98, cy + 0.04, hz + 0.1], [1, 0.5, 1], 0.4); }
  if (ears === 'round') for (const sx of [-1, 1]) furry(sph(0.13), col.fur, head, [sx * R * hd.wide * 0.82, cy + 0.02, hz + R * 0.72], [1, 0.45, 1], 0.4);
  if (ears === 'floppy') for (const sx of [-1, 1]) { const e = furry(sph(0.14), col.fur, head, [sx * R * hd.wide * 1.0, cy, hz - 0.05], [0.45, 0.4, 1.2], 0.4); e.rotation.y = sx * 0.4; }
  if (o.tuft) { const n = o.tuft.count ?? 5, ts = o.tuft.size ?? 1; for (let i = 0; i < n; i++) { const f = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const t = furry(cone(0.06 * ts, 0.24 * ts), col.fur, head, [f * R * 0.34, cy + 0.12 - Math.abs(f) * 0.05, hz + R * 0.93 - Math.abs(f) * 0.05], null, 0.5); t.rotation.y = f * 0.5; t.rotation.x = -0.3; } }

  // ---------------------------------------------------------------- expressions: jaw, cheeks, lids, brows, pupils
  const EX = {
    smile:     { jaw: 0.1, cheek: 0.03, lidU: 0.05, lidL: 0.2, brow: [0, 0] },
    laugh:     { jaw: 0.5, cheek: 0.05, lidU: 0.15, lidL: 0.45, brow: [0.03, 0], tongue: true },
    surprised: { jaw: 0.42, cheek: 0, lidU: 0, lidL: 0, brow: [0.06, 0], pupil: 0.72 },
    sad:       { jaw: 0.02, cheek: -0.03, lidU: 0.35, lidL: 0.05, brow: [0.01, -0.4] },
    mischief:  { jaw: 0.06, jawRoll: 0.12, cheek: 0.03, lidU: 0.35, lidL: 0.25, lidUR: 0.1, brow: [-0.01, 0.35], browR: [0.03, -0.1] },
    curious:   { jaw: 0.18, cheek: 0, lidU: 0.02, lidL: 0.05, brow: [0.02, 0], browR: [0.06, -0.15] },
    angry:     { jaw: 0.32, cheek: 0.02, lidU: 0.35, lidL: 0.2, brow: [-0.02, 0.5], pupil: 0.8 },
    sleep:     { jaw: 0.02, cheek: 0, lidU: 1, lidL: 0.4, brow: [0, 0] },
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  let ex = EX.smile, blink = 0;
  const tongue = jaw.children[1];
  function setExpr(name) { ex = EX[name] || EX.smile; apply(); }
  function apply() {
    jaw.rotation.set(ex.jaw, ex.jawRoll ?? 0, 0);
    if (tongue) tongue.visible = true;
    cheeks.forEach((c) => (c.position.z = mz + 0.02 + ex.cheek));
    for (const y of eyes) {
      const right = y.sx > 0;
      const u = Math.min(1, (right && ex.lidUR !== undefined ? ex.lidUR : ex.lidU) + blink), l = Math.min(1, ex.lidL + blink * 0.4);
      y.lidU.rotation.x = lerp(-1.35, 0.9, u);                       // upper lid: rolled back when open, over the eye when closed
      y.lidL.rotation.x = lerp(1.3, -0.35, l);                        // lower lid: rolled down when open, up for a smile squint
      const b = (right && ex.browR) || ex.brow;
      y.brow.position.z = y.bz + b[0]; y.brow.rotation.y = -y.sx * b[1];
      const ps = ex.pupil ?? 1, slit = ey.pupil === 'slit';
      y.pupil.scale.set((slit ? 0.4 : 1) * ps, 1, (slit ? 1.35 : 1) * ps);
    }
  }

  // ---------------------------------------------------------------- pose (call every frame)
  function pose({ lean = 0, look = 0, turn = 0, tilt = 0, armL = [0, 0, 0.12], armR = [0, 0, -0.12], eyes: ed = [0, 0], blink: bl = 0, at = null, heading = null } = {}) {
    root.visible = true;
    if (at) root.position.set(...at); if (heading !== null) root.rotation.z = heading;
    torso.rotation.set(lean, 0, 0);
    head.rotation.set(look, 0, turn); head.rotation.y = tilt;
    arms.L.rotation.set(...armL); arms.R.rotation.set(...armR);
    for (const y of eyes) y.look.rotation.set(-ed[1] * 0.35, 0, ed[0] * 0.35);   // the iris turns over the eyeball
    blink = bl; apply();
  }
  // ---------------------------------------------------------------- points in set coordinates
  const _v = new T.Vector3();
  function local(obj, off = [0, 0, 0]) { E.SET.updateMatrixWorld(true); obj.updateMatrixWorld(true); _v.set(...off).applyMatrix4(obj.matrixWorld); E.SET.worldToLocal(_v); return [_v.x, _v.y, _v.z]; }
  const palm = (sd = 'R') => { const p = local(hands[sd]); p[2] += 0.17 * arm.thick * s + (fur ? fur.length * 0.7 * s : 0); return p; };
  const face = () => local(head, [0, cy - R, hz]);
  const front = (d) => local(head, [0, cy - R - d / s, hz]);
  const eye = (i) => local(eyes[i].e, [0, -es, 0]);
  setExpr('smile');
  return { root, torso, head, jaw, arms, hands, eyes, M, pose, setExpr, palm, face, front, eye, local, expressions: Object.keys(EX) };
}
