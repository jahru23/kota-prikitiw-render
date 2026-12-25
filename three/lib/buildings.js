// buildings.js: houses, shops and street dressing for blocky towns, all built in code (set coordinates:
// x right, y depth, z up, fronts face -y). Nothing here is a fixed look: every call takes the choices that fit the
// story (roof type, walls, colours, porch, chimney, snow, props). See references/sets-and-lighting.md.
//
//   const B = createBuildings(E);
//   const h = B.house({ at: [3, 5.6, 0], w: 3.6, d: 3.2, floors: 2, walls: 'siding', wall: '#E9D6B4',
//                       roof: 'gable', ridge: 'y', roofLook: 'shingles', roofColor: '#5B6B7A', chimney: true,
//                       porch: true, snow: true, lit: true });
//   B.tree({ at: [6, 6, 0], kind: 'pine', snow: true });  B.fence({ from: [1, 3.6], to: [5, 3.6] });
//   B.dress({ area: [-12, 3.8, 14, 4.2], items: { bush: 8, mailbox: 3 }, seed: 4, avoid: [[3, 3.9, 1]] });
import * as THREE from 'three';
import { boxGeo, projBoxGeo } from './kit.js';
import * as CT from './codetex.js';

const PI = Math.PI;

export function createBuildings(E) {
  const T = THREE, cache = {};
  // ------------------------------------------------------------ materials (cached by key)
  function M(key, { color = '#FFFFFF', map = null, tile = 1, rough = 0.75, emit = 0, side = T.FrontSide } = {}) {
    if (cache[key]) return cache[key];
    const m = new T.MeshStandardMaterial({ color: map ? 0xffffff : new T.Color(color), roughness: rough, side });
    if (map) m.map = E.texture(map, { repeat: true });
    if (emit) { m.emissive = new T.Color(color); m.emissiveIntensity = emit; }
    m.userData.tile = map ? tile : 0;
    return (cache[key] = m);
  }
  const plain = (c, rough = 0.75) => M('c' + c + rough, { color: c, rough });
  // windows: one shared lit material (toggle .emissiveIntensity for day / night) and one dark glass
  const windowLit = M('winlit', { color: '#FFD98A', rough: 0.5, emit: 1.6 });
  const glass = M('glass', { color: '#3E5670', rough: 0.15 });
  const snowM = M('snow', { color: '#F4F8FC', rough: 0.9 });
  function wallMat(walls, color) {
    if (walls === 'siding') return M('siding' + color, { map: CT.siding({ color }), tile: 0.55 });
    if (walls === 'brick') return M('brick' + color, { map: CT.bricks({ brick: color }), tile: 0.9 });
    if (walls === 'stucco') return M('stucco' + color, { color, rough: 0.95 });
    return plain(color, 0.85);
  }
  function roofMat(look, color) {
    if (look === 'shingles') return M('shingle' + color, { map: CT.shingles({ color }), tile: 0.8 });
    if (look === 'tiles') return M('tiles' + color, { map: CT.roofTiles({ color }), tile: 0.9 });
    return plain(color, 0.7);
  }
  // ------------------------------------------------------------ geometry helpers
  function blk(parent, size, loc, m, bevel = 0.02, rot = null) {
    const g = m.userData.tile ? projBoxGeo(size[0], size[1], size[2], bevel, m.userData.tile) : boxGeo(size[0], size[1], size[2], bevel);
    const mesh = new T.Mesh(g, m);
    mesh.position.set(loc[0], loc[1], loc[2]);
    if (rot) { mesh.rotation.order = 'ZYX'; mesh.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0); }
    parent.add(mesh);
    return mesh;
  }
  function group(at = [0, 0, 0], rot = 0, name = 'building') {
    const g = new T.Group();
    g.name = name;
    g.position.set(at[0], at[1], at[2] || 0);
    g.rotation.z = rot;
    E.SET.add(g);
    return g;
  }
  function finish(g) {
    g.traverse((o) => { if (o.isMesh) { o.castShadow = !(o.material.emissiveIntensity > 0.3); o.receiveShadow = true; } });
    return g;
  }
  // triangular prism (attic / gable ends) under a ridge roof: span S, height H, length L, ridge along 'x' or 'y'
  function prism(parent, S, H, L, ridge, z0, m) {
    const sh = new T.Shape([new T.Vector2(-S / 2, 0), new T.Vector2(S / 2, 0), new T.Vector2(0, H)]);
    const g = new T.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false });
    const tile = m.userData.tile || 1, uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tile, uv.getY(i) * tile);
    const mx = new T.Matrix4();
    if (ridge === 'x') mx.set(0, 0, 1, -L / 2, 1, 0, 0, 0, 0, 1, 0, z0, 0, 0, 0, 1);
    else mx.set(1, 0, 0, 0, 0, 0, -1, L / 2, 0, 1, 0, z0, 0, 0, 0, 1);     // a rotation (det +1): normals stay outward
    g.applyMatrix4(mx);
    const mm = m.clone(); mm.side = T.DoubleSide;
    const mesh = new T.Mesh(g, mm);
    parent.add(mesh);
    return mesh;
  }
  // two sloped slabs from the ridge to the eaves (+ snow on top)
  function gableSlabs(parent, S, L, pitch, top, ridge, ov, m, snow) {
    const a = Math.atan(pitch), se = S / 2 + ov, sl = Math.hypot(se, se * pitch), t = 0.12;
    const zr = top + (S / 2) * pitch;                                     // ridge height on the wall line
    for (const sd of [-1, 1]) {
      const mid = [sd * (se / 2), zr - (se * pitch) / 2];
      const n = [sd * Math.sin(a), Math.cos(a)];
      for (const [mat, th, off] of snow ? [[m, t, 0], [snowM, 0.09, t]] : [[m, t, 0]]) {
        const c = [mid[0] + n[0] * (th / 2 + off), mid[1] + n[1] * (th / 2 + off)];
        const len = mat === snowM ? L + 2 * ov - 0.08 : L + 2 * ov, wid = mat === snowM ? sl - 0.05 : sl;
        if (ridge === 'x') blk(parent, [len, wid, th], [0, c[0], c[1]], mat, 0.02, [-sd * a, 0, 0]);
        else blk(parent, [wid, len, th], [c[0], 0, c[1]], mat, 0.02, [0, sd * a, 0]);
      }
    }
    return zr;
  }

  // ------------------------------------------------------------ house / shop
  // Options (all optional):
  //   at [x, y, z], rot (radians), w, d, floors, floorH, base (raised plinth height), baseColor
  //   walls 'plain' | 'siding' | 'brick' | 'stucco', wall (colour), trim (corner boards, frames, fascia; null = none)
  //   roof 'gable' | 'hip' | 'flat' | 'shed', ridge 'x' (gables on the sides) | 'y' (gable faces the street),
  //   pitch (rise / half span), overhang, roofLook 'shingles' | 'tiles' | 'plain', roofColor, snow
  //   door { x, w, h, color, glass } | false, steps (count, default from base), porch true | { depth, w, roof, rail, posts }
  //   windows { x: [offsets] | count, w, h, shutters (colour) | null, box (flower box colour) | null } | false
  //   sideWindows true, lit true (warm glow) | false | a material, attic (round attic window in a street gable)
  //   chimney true | { x, y, color }, shopfront { color, h } (big glass front on the ground floor)
  //   awning { colors: [a, b], depth } , sign canvas (panel over the door or awning), signW, signH
  function house(o = {}) {
    const p = { at: [0, 0, 0], rot: 0, w: 3.6, d: 3.2, floors: 1, floorH: 2.3, base: 0.25, baseColor: '#9C968C',
                walls: 'plain', wall: '#E9D6B4', trim: '#F4F1EA', roof: 'gable', ridge: 'x', pitch: 0.6, overhang: 0.28,
                roofLook: 'shingles', roofColor: '#5B6B7A', snow: false, door: {}, windows: {}, sideWindows: true,
                lit: false, chimney: false, porch: false, shopfront: null, awning: null, sign: null, attic: true, ...o };
    const g = group(p.at, p.rot, o.name || 'house');
    const toSet = (x, y, z) => { const c = Math.cos(p.rot), sn = Math.sin(p.rot);                 // local -> set coordinates
      return [p.at[0] + x * c - y * sn, p.at[1] + x * sn + y * c, (p.at[2] || 0) + z]; };
    const { w, d, base } = p, wallH = p.floors * p.floorH, top = base + wallH, fy = -d / 2;
    const wm = wallMat(p.walls, p.wall), trimM = p.trim ? plain(p.trim, 0.6) : null;
    const litM = p.lit === true ? windowLit : p.lit && p.lit.isMaterial ? p.lit : glass;
    // plinth + walls
    if (base > 0) blk(g, [w + 0.1, d + 0.1, base], [0, 0, base / 2], plain(p.baseColor, 0.9), 0.02);
    blk(g, [w, d, wallH], [0, 0, base + wallH / 2], wm, 0.02);
    if (trimM) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) blk(g, [0.1, 0.1, wallH], [sx * (w / 2 + 0.01), sy * (d / 2 + 0.01), base + wallH / 2], trimM, 0.01);
      if (p.floors > 1) for (let k = 1; k < p.floors; k++) blk(g, [w + 0.04, 0.06, 0.1], [0, fy - 0.02, base + k * p.floorH], trimM, 0.01);
    }
    // roof
    const ov = p.overhang;
    let ridgeTop = top;
    if (p.roof === 'gable') {
      const S = p.ridge === 'x' ? d : w, L = p.ridge === 'x' ? w : d, H = (S / 2) * p.pitch;
      prism(g, S, H, L, p.ridge, top, wm);
      ridgeTop = gableSlabs(g, S, L, p.pitch, top, p.ridge, ov, roofMat(p.roofLook, p.roofColor), p.snow);
      if (trimM) {                                                       // fascia along the eaves
        const se = S / 2 + ov, ze = top + (S / 2) * p.pitch - se * p.pitch - 0.05;
        for (const sd of [-1, 1]) {
          if (p.ridge === 'x') blk(g, [w + 2 * ov, 0.06, 0.14], [0, sd * se, ze], trimM, 0.01);
          else blk(g, [0.06, d + 2 * ov, 0.14], [sd * se, 0, ze], trimM, 0.01);
        }
      }
      if (p.attic && p.ridge === 'y') {                                   // small window in the street gable
        const aw = Math.min(0.6, w * 0.18);
        blk(g, [aw, 0.06, aw], [0, fy - 0.03, top + H * 0.38], litM, 0.01);
        if (trimM) blk(g, [aw + 0.12, 0.04, aw + 0.12], [0, fy - 0.01, top + H * 0.38], trimM, 0.01);
      }
    } else if (p.roof === 'hip') {
      const H = (Math.min(w, d) / 2) * p.pitch, cone = new T.ConeGeometry(1, 1, 4, 1).rotateX(PI / 2).rotateZ(PI / 4);
      const r = M('hip' + p.roofColor + p.roofLook, { map: p.roofLook === 'plain' ? null : p.roofLook === 'tiles' ? CT.roofTiles({ color: p.roofColor }) : CT.shingles({ color: p.roofColor }), color: p.roofColor, tile: 1 });
      const mk = (mat, sx, sy, h, z) => { const m = new T.Mesh(cone, mat); m.scale.set(sx, sy, h); m.position.set(0, 0, z); g.add(m); };
      const sx = (w + 2 * ov) / Math.SQRT2, sy = (d + 2 * ov) / Math.SQRT2, hh = H * (w + 2 * ov) / w;
      mk(r, sx, sy, hh, top - ov * p.pitch + hh / 2);
      if (p.snow) mk(snowM, sx * 0.94, sy * 0.94, hh * 0.94, top - ov * p.pitch + hh / 2 + 0.07);
      ridgeTop = top + H;
    } else if (p.roof === 'shed') {
      const a = Math.atan(p.pitch * 0.5), sl = (d + 2 * ov) / Math.cos(a), rise = (d / 2) * p.pitch * 0.5;
      const rm = roofMat(p.roofLook, p.roofColor);
      blk(g, [w + 2 * ov, sl, 0.12], [0, 0, top + rise + 0.06], rm, 0.02, [a, 0, 0]);
      if (p.snow) blk(g, [w + 2 * ov - 0.08, sl - 0.05, 0.08], [0, 0, top + rise + 0.16], snowM, 0.02, [a, 0, 0]);
      const sideM = wm;                                                    // fill the wedge under the slope
      const sh = new T.Shape([new T.Vector2(-d / 2, 0), new T.Vector2(d / 2, 0), new T.Vector2(d / 2, 2 * rise)]);
      const eg = new T.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false });
      eg.applyMatrix4(new T.Matrix4().set(0, 0, 1, -w / 2, 1, 0, 0, 0, 0, 1, 0, top, 0, 0, 0, 1));
      const em = sideM.clone(); em.side = T.DoubleSide; g.add(new T.Mesh(eg, em));
      ridgeTop = top + 2 * rise;
    } else {                                                               // flat roof with a parapet
      blk(g, [w + 0.1, d + 0.1, 0.14], [0, 0, top + 0.07], plain('#8E8A84', 0.9), 0.02);
      for (const [sz, lc] of [[[w + 0.1, 0.12, 0.4], [0, fy - 0.01, top + 0.2]], [[w + 0.1, 0.12, 0.4], [0, d / 2 + 0.01, top + 0.2]],
                              [[0.12, d + 0.1, 0.4], [-w / 2 - 0.01, 0, top + 0.2]], [[0.12, d + 0.1, 0.4], [w / 2 + 0.01, 0, top + 0.2]]])
        blk(g, sz, lc, trimM || wm, 0.01);
      if (p.snow) blk(g, [w - 0.1, d - 0.1, 0.08], [0, 0, top + 0.18], snowM, 0.02);
      ridgeTop = top + 0.4;
    }
    // chimney
    if (p.chimney) {
      const c = { x: w * 0.25, y: d * 0.15, color: '#8A4B3A', ...(p.chimney === true ? {} : p.chimney) };
      const ch = ridgeTop - top + 0.75;
      blk(g, [0.42, 0.42, ch], [c.x, c.y, top + ch / 2], M('chim' + c.color, { map: CT.bricks({ brick: c.color, rows: 10, cols: 3 }), tile: 1.4 }), 0.02);
      blk(g, [0.52, 0.52, 0.1], [c.x, c.y, top + ch + 0.05], plain('#5E5A55'), 0.01);
      if (p.snow) blk(g, [0.44, 0.44, 0.06], [c.x, c.y, top + ch + 0.13], snowM, 0.01);
      g.userData.chimneyTop = toSet(c.x, c.y, top + ch + 0.15);
    }
    // ground-floor front: shop front or door + windows
    const door = p.door === false ? null : { x: 0, w: 0.9, h: 1.9, color: '#7A4A2A', glass: false, ...p.door };
    if (p.shopfront) {
      const sf = { color: '#2F3440', h: 1.7, ...p.shopfront };
      blk(g, [w * 0.8, 0.08, sf.h + 0.12], [0, fy - 0.03, base + 0.1 + sf.h / 2], plain(sf.color, 0.5), 0.01);
      blk(g, [w * 0.8 - 0.16, 0.06, sf.h - 0.08], [0, fy - 0.06, base + 0.1 + sf.h / 2], litM, 0.01);
    } else if (door) {
      blk(g, [door.w, 0.08, door.h], [door.x, fy - 0.03, base + door.h / 2], plain(door.color, 0.6), 0.02);
      if (trimM) blk(g, [door.w + 0.18, 0.05, door.h + 0.1], [door.x, fy - 0.01, base + door.h / 2 + 0.02], trimM, 0.01);
      if (door.glass) blk(g, [door.w * 0.5, 0.04, door.h * 0.28], [door.x, fy - 0.08, base + door.h * 0.72], litM, 0.01);
      const knob = new T.Mesh(new T.SphereGeometry(0.045, 10, 8), plain('#D8B24A', 0.3)); knob.position.set(door.x + door.w * 0.33, fy - 0.1, base + door.h * 0.48); g.add(knob);
      g.userData.door = toSet(door.x, fy - 0.08, base);                    // set coordinates of the doorstep
    }
    // windows on each floor (front), and on the sides
    const win = p.windows === false ? null : { w: 0.8, h: 0.85, shutters: null, box: null, ...p.windows };
    if (win) {
      const xs = Array.isArray(win.x) ? win.x
        : Array.from({ length: win.x || 2 }, (_, i) => (i - ((win.x || 2) - 1) / 2) * (w / (win.x || 2)));
      for (let fl = 0; fl < p.floors; fl++) {
        const zc = base + fl * p.floorH + p.floorH * 0.58;
        for (const x of xs) {
          if (fl === 0 && (p.shopfront || (door && Math.abs(x - door.x) < (door.w + win.w) / 2 + 0.05))) continue;
          blk(g, [win.w, 0.06, win.h], [x, fy - 0.03, zc], litM, 0.01);
          if (trimM) {
            blk(g, [win.w + 0.14, 0.04, win.h + 0.14], [x, fy - 0.01, zc], trimM, 0.01);
            blk(g, [0.05, 0.08, win.h], [x, fy - 0.07, zc], trimM, 0.005);           // mullion
            blk(g, [win.w + 0.22, 0.14, 0.06], [x, fy - 0.07, zc - win.h / 2 - 0.06], trimM, 0.01);   // sill
          }
          if (win.shutters) for (const sx of [-1, 1]) blk(g, [win.w * 0.42, 0.05, win.h + 0.1], [x + sx * (win.w * 0.71 + 0.05), fy - 0.04, zc], plain(win.shutters, 0.6), 0.01);
          if (win.box) {
            blk(g, [win.w + 0.1, 0.2, 0.18], [x, fy - 0.14, zc - win.h / 2 - 0.16], plain(win.box, 0.7), 0.01);
            for (let k = 0; k < 4; k++) { const fm = new T.Mesh(new T.IcosahedronGeometry(0.08, 0), plain(['#E2405F', '#F6C744', '#F08AB4', '#FFFFFF'][k], 0.7));
              fm.position.set(x - win.w / 2 + 0.12 + k * (win.w - 0.24) / 3, fy - 0.14, zc - win.h / 2 - 0.03); g.add(fm); }
          }
        }
        if (p.sideWindows) for (const sx of [-1, 1]) {
          blk(g, [0.06, win.w * 0.9, win.h], [sx * (w / 2 + 0.03), 0, zc], litM, 0.01);
          if (trimM) blk(g, [0.04, win.w * 0.9 + 0.14, win.h + 0.14], [sx * (w / 2 + 0.01), 0, zc], trimM, 0.01);
        }
      }
    }
    // awning + sign (shops)
    if (p.awning) {
      const aw = { colors: ['#D7263D', '#FFFFFF'], depth: 1.0, ...p.awning }, n = Math.max(4, Math.round(w / 0.35));
      const a = 0.45, z = base + (p.shopfront ? p.shopfront.h || 1.7 : 2.0) + 0.45;
      for (let k = 0; k < n; k++)
        blk(g, [w / n, aw.depth, 0.05], [-w / 2 + (k + 0.5) * (w / n), fy - aw.depth / 2 * Math.cos(a), z - (aw.depth / 2) * Math.sin(a)],
          plain(aw.colors[k % aw.colors.length], 0.7), 0.005, [-a, 0, 0]);
    }
    if (p.sign) {
      const sw = p.signW || w * 0.7, shh = p.signH || 0.55, t = E.texture(p.sign);
      const sm = new T.MeshStandardMaterial({ map: t, roughness: 0.7, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.3 });
      const pg = new T.PlaneGeometry(sw, shh); pg.rotateX(PI / 2);
      const sgn = new T.Mesh(pg, sm); sgn.position.set(0, fy - 0.08, base + (p.shopfront ? (p.shopfront.h || 1.7) + 1.15 : 2.35)); g.add(sgn);
    }
    // porch: deck, steps, posts, a little roof
    const steps = p.steps ?? Math.round(base / 0.15);
    if (p.porch) {
      const pc = { depth: 1.2, w: (door ? door.w : 1) + 1.6, roof: true, rail: true, posts: true, ...(p.porch === true ? {} : p.porch) };
      const px = door ? door.x : 0, deckY = fy - pc.depth / 2;
      blk(g, [pc.w, pc.depth, base], [px, deckY, base / 2], plain('#8C6A4E', 0.8), 0.02);
      if (pc.posts) for (const sx of [-1, 1]) blk(g, [0.1, 0.1, 2.25], [px + sx * (pc.w / 2 - 0.08), fy - pc.depth + 0.08, base + 1.12], trimM || plain('#F4F1EA'), 0.01);
      if (pc.roof) {
        const pr = blk(g, [pc.w + 0.2, pc.depth + 0.2, 0.1], [px, deckY - 0.05, base + 2.3], roofMat(p.roofLook, p.roofColor), 0.02, [-0.18, 0, 0]);
        if (p.snow) blk(g, [pc.w + 0.1, pc.depth + 0.1, 0.07], [px, deckY - 0.05, base + 2.38], snowM, 0.02, [-0.18, 0, 0]);
        pr.userData.porchRoof = true;
      }
      if (pc.rail) for (const sx of [-1, 1]) {
        const rx = px + sx * (pc.w / 2 - 0.08), seg = (pc.w / 2 - 0.08) - ((door ? door.w : 1) / 2 + 0.45);
        if (seg > 0.2) {
          blk(g, [seg, 0.06, 0.06], [rx - sx * seg / 2, fy - pc.depth + 0.08, base + 0.8], trimM || plain('#F4F1EA'), 0.01);
          for (let k = 0; k <= Math.floor(seg / 0.18); k++) blk(g, [0.04, 0.04, 0.7], [rx - sx * k * 0.18, fy - pc.depth + 0.08, base + 0.45], trimM || plain('#F4F1EA'), 0.005);
        }
      }
      for (let k = 0; k < steps; k++) blk(g, [Math.min(1.3, pc.w - 0.3), 0.32, (steps - k) * (base / steps)], [px, fy - pc.depth - 0.16 - k * 0.3, (steps - k) * (base / steps) / 2], plain('#A9A39A', 0.9), 0.01);
    } else if (door) {
      for (let k = 0; k < steps; k++) blk(g, [door.w + 0.4, 0.32, (steps - k) * (base / steps)], [door.x, fy - 0.16 - k * 0.3, (steps - k) * (base / steps) / 2], plain('#A9A39A', 0.9), 0.01);
    }
    g.userData.top = top; g.userData.ridgeTop = ridgeTop;
    return finish(g);
  }

  // ------------------------------------------------------------ props (all accept snow: true)
  function tree({ at = [0, 0, 0], kind = 'round', h = 3.2, color = null, trunk = '#6B4A30', snow = false, seed = 1 } = {}) {
    const g = group(at, 0, 'tree'), r = CT.rng(seed);
    const tm = plain(trunk, 0.9);
    if (kind === 'pine') {
      const c = color || '#2E5A44';
      blk(g, [0.22, 0.22, h * 0.25], [0, 0, h * 0.125], tm, 0.02);
      for (let k = 0; k < 3; k++) {
        const rad = h * (0.34 - k * 0.08), hh = h * 0.38, z = h * (0.32 + k * 0.2);
        const m = new T.Mesh(new T.ConeGeometry(rad, hh, 8).rotateX(PI / 2), plain(c, 0.85)); m.position.set(0, 0, z); g.add(m);
        if (snow) { const s = new T.Mesh(new T.ConeGeometry(rad * 0.55, hh * 0.45, 8).rotateX(PI / 2), snowM); s.position.set(0, 0, z + hh * 0.3); g.add(s); }
      }
    } else if (kind === 'bare') {
      blk(g, [0.2, 0.2, h * 0.7], [0, 0, h * 0.35], tm, 0.02);
      for (let k = 0; k < 5; k++) {
        const a = r() * 2 * PI, z = h * (0.4 + r() * 0.3), l = h * (0.2 + r() * 0.15);
        blk(g, [0.07, 0.07, l], [Math.cos(a) * l * 0.35, Math.sin(a) * l * 0.35, z + l * 0.35], tm, 0.01, [Math.sin(a) * 0.8, -Math.cos(a) * 0.8, 0]);
      }
      if (snow) blk(g, [0.22, 0.22, 0.05], [0, 0, h * 0.7 + 0.03], snowM, 0.01);
    } else {                                                               // round: a few blocky leaf balls
      const c = color || '#4E8F3A';
      blk(g, [0.26, 0.26, h * 0.5], [0, 0, h * 0.25], tm, 0.02);
      const balls = [[0, 0, h * 0.66, h * 0.3], [h * 0.14, h * 0.05, h * 0.55, h * 0.22], [-h * 0.13, -h * 0.04, h * 0.57, h * 0.22], [0.02, -h * 0.1, h * 0.8, h * 0.2]];
      for (const [x, y, z, rad] of balls) {
        const m = new T.Mesh(new T.IcosahedronGeometry(rad, 0), plain(CT.shade(c, (r() - 0.5) * 0.2), 0.85)); m.position.set(x, y, z); m.rotation.set(r(), r(), r()); g.add(m);
        if (snow && z > h * 0.6) { const s = new T.Mesh(new T.IcosahedronGeometry(rad * 0.75, 0), snowM); s.position.set(x, y, z + rad * 0.4); s.scale.set(1, 1, 0.45); g.add(s); }
      }
    }
    return finish(g);
  }
  function bush({ at = [0, 0, 0], r = 0.45, color = '#4C8A3E', flowers = null, snow = false, seed = 2 } = {}) {
    const g = group(at, 0, 'bush'), rr = CT.rng(seed);
    for (let k = 0; k < 3; k++) {
      const m = new T.Mesh(new T.IcosahedronGeometry(r * (0.7 + rr() * 0.3), 0), plain(CT.shade(color, (rr() - 0.5) * 0.15), 0.85));
      m.position.set((k - 1) * r * 0.6, (rr() - 0.5) * r * 0.3, r * 0.6); m.scale.z = 0.8; m.rotation.set(rr(), rr(), rr()); g.add(m);
      if (snow) { const s = new T.Mesh(new T.IcosahedronGeometry(r * 0.55, 0), snowM); s.position.set((k - 1) * r * 0.6, 0, r * 1.05); s.scale.z = 0.4; g.add(s); }
      if (flowers) for (let f = 0; f < 3; f++) { const fm = new T.Mesh(new T.IcosahedronGeometry(0.06, 0), plain(flowers, 0.6));
        fm.position.set((k - 1) * r * 0.6 + (rr() - 0.5) * r, -r * 0.55, r * (0.5 + rr() * 0.5)); g.add(fm); }
    }
    return finish(g);
  }
  function fence({ from = [0, 0], to = [3, 0], z = 0, h = 0.9, color = '#F4F1EA', kind = 'picket', gap = 0.18, snow = false } = {}) {
    const dx = to[0] - from[0], dy = to[1] - from[1], L = Math.hypot(dx, dy);
    const g = group([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z], Math.atan2(dy, dx), 'fence'), m = plain(color, 0.7);
    for (const z of kind === 'picket' ? [h * 0.3, h * 0.7] : [h * 0.35, h * 0.65, h * 0.95]) blk(g, [L, 0.05, 0.07], [0, 0.04, z], m, 0.005);
    if (kind === 'picket') for (let k = 0; k <= Math.floor(L / gap); k++) {
      const x = -L / 2 + k * gap;
      blk(g, [0.08, 0.04, h], [x, 0, h / 2], m, 0.005);
      blk(g, [0.06, 0.04, 0.06], [x, 0, h + 0.02], m, 0.005, [0, PI / 4, 0]);
      if (snow) blk(g, [0.09, 0.05, 0.04], [x, 0, h + 0.07], snowM, 0.005);
    } else for (let k = 0; k <= Math.floor(L / 1.2); k++) blk(g, [0.12, 0.12, h + 0.1], [-L / 2 + k * 1.2, 0, (h + 0.1) / 2], m, 0.01);
    return finish(g);
  }
  function mailbox({ at = [0, 0, 0], rot = 0, color = '#2F6FB0', post = '#6B4A30', snow = false } = {}) {
    const g = group(at, rot, 'mailbox');
    blk(g, [0.08, 0.08, 1.0], [0, 0, 0.5], plain(post), 0.01);
    blk(g, [0.26, 0.42, 0.24], [0, 0, 1.1], plain(color, 0.5), 0.06);
    blk(g, [0.03, 0.05, 0.2], [0.15, 0.08, 1.2], plain('#D7263D', 0.5), 0.005);
    if (snow) blk(g, [0.24, 0.4, 0.05], [0, 0, 1.25], snowM, 0.02);
    return finish(g);
  }
  function lamp({ at = [0, 0, 0], h = 3.2, color = '#2F3440', glow = null } = {}) {
    const g = group(at, 0, 'lamp');
    blk(g, [0.12, 0.12, h], [0, 0, h / 2], plain(color, 0.5), 0.02);
    blk(g, [0.24, 0.24, 0.12], [0, 0, 0.06], plain(color, 0.5), 0.02);
    const bulb = blk(g, [0.36, 0.36, 0.36], [0, 0, h + 0.1], glow || M('lampglow', { color: '#FFE2A0', rough: 0.6, emit: 2.2 }), 0.03);
    blk(g, [0.46, 0.46, 0.08], [0, 0, h + 0.32], plain(color, 0.5), 0.02);
    g.userData.bulb = bulb;
    return finish(g);
  }
  function bench({ at = [0, 0, 0], rot = 0, color = '#8C5A33', snow = false } = {}) {
    const g = group(at, rot, 'bench'), m = plain(color, 0.8), iron = plain('#2F3440', 0.5);
    for (const sx of [-0.7, 0.7]) blk(g, [0.08, 0.45, 0.45], [sx, 0, 0.22], iron, 0.01);
    blk(g, [1.6, 0.45, 0.07], [0, 0, 0.47], m, 0.01);
    blk(g, [1.6, 0.06, 0.4], [0, 0.22, 0.75], m, 0.01, [-0.15, 0, 0]);
    if (snow) blk(g, [1.5, 0.4, 0.05], [0, 0, 0.53], snowM, 0.01);
    return finish(g);
  }
  function bin({ at = [0, 0, 0], color = '#3D7A4A', snow = false } = {}) {
    const g = group(at, 0, 'bin');
    blk(g, [0.5, 0.5, 0.8], [0, 0, 0.4], plain(color, 0.6), 0.04);
    blk(g, [0.56, 0.56, 0.08], [0, 0, 0.84], plain(CT.shade(color, -0.25), 0.6), 0.03);
    if (snow) blk(g, [0.5, 0.5, 0.06], [0, 0, 0.91], snowM, 0.02);
    return finish(g);
  }
  function hydrant({ at = [0, 0, 0], color = '#D7263D' } = {}) {
    const g = group(at, 0, 'hydrant'), m = plain(color, 0.5);
    const b = new T.Mesh(new T.CylinderGeometry(0.13, 0.15, 0.55, 10).rotateX(PI / 2), m); b.position.z = 0.28; g.add(b);
    const c = new T.Mesh(new T.SphereGeometry(0.14, 10, 8), m); c.position.z = 0.56; g.add(c);
    blk(g, [0.42, 0.1, 0.1], [0, 0, 0.36], m, 0.02);
    return finish(g);
  }
  // a rounded toy car: a smooth side profile extruded across, with bevelled edges, sloped glass, bumpers, lamps, hubcaps
  function carShape() {
    const sh = new T.Shape();                                         // side profile: x = length (front at +x), y = height
    sh.moveTo(-1.08, 0.2);
    sh.lineTo(1.02, 0.2);
    sh.quadraticCurveTo(1.16, 0.2, 1.16, 0.36);
    sh.lineTo(1.14, 0.56);
    sh.quadraticCurveTo(1.1, 0.68, 0.88, 0.7);
    sh.lineTo(0.52, 0.72);
    sh.quadraticCurveTo(0.34, 1.06, 0.12, 1.16);
    sh.quadraticCurveTo(-0.2, 1.24, -0.52, 1.16);
    sh.quadraticCurveTo(-0.84, 1.06, -0.96, 0.74);
    sh.quadraticCurveTo(-1.14, 0.7, -1.16, 0.52);
    sh.lineTo(-1.16, 0.34);
    sh.quadraticCurveTo(-1.16, 0.2, -1.08, 0.2);
    return sh;
  }
  function car({ at = [0, 0, 0], rot = 0, color = '#3F7FD8', snow = false } = {}) {
    const g = group(at, rot, 'car'), m = plain(color, 0.3), dark = plain('#1E2228', 0.6), chrome = plain('#D9DEE5', 0.25), W = 0.98;
    const glassD = cache.glassD || (cache.glassD = Object.assign(glass.clone(), { side: T.DoubleSide }));
    const body = new T.ExtrudeGeometry(carShape(), { depth: W - 0.16, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 5, curveSegments: 16 });
    body.rotateX(PI / 2).translate(0, (W - 0.16) / 2, 0);              // extrude across the car (y), profile up (z)
    const b = new T.Mesh(body, m); b.castShadow = b.receiveShadow = true; g.add(b);
    // glass: two side windows each side, a sloped windscreen and rear window
    const pane = (pts) => { const shp = new T.Shape(); pts.forEach(([x, z], k) => (k ? shp.lineTo(x, z) : shp.moveTo(x, z))); return new T.ShapeGeometry(shp, 8); };
    for (const sy of [-1, 1]) for (const pts of [[[0.36, 0.76], [0.2, 1.06], [0.0, 1.12], [-0.06, 0.76]], [[-0.14, 0.76], [-0.14, 1.13], [-0.5, 1.1], [-0.82, 0.78]]]) {
      const w = new T.Mesh(pane(pts).rotateX(PI / 2), glassD); w.position.y = sy * (W / 2 + 0.006); g.add(w);
    }
    const slope = (x0, z0, x1, z1, wdt) => { const L = Math.hypot(x1 - x0, z1 - z0); const pl = new T.Mesh(new T.PlaneGeometry(L, wdt), glassD);
      pl.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); pl.rotation.set(0, -Math.atan2(z1 - z0, x1 - x0), 0); g.add(pl); return pl; };
    slope(0.55, 0.78, 0.2, 1.12, W - 0.12).position.x += 0.04;
    slope(-0.62, 1.12, -0.95, 0.8, W - 0.14).position.x -= 0.03;
    for (const sx of [-0.68, 0.7]) for (const sy of [-1, 1]) {           // wheels with hubcaps
      const wl = new T.Mesh(new T.CylinderGeometry(0.25, 0.25, 0.2, 20), dark); wl.position.set(sx, sy * 0.44, 0.25); wl.castShadow = true; g.add(wl);
      const hc = new T.Mesh(new T.CylinderGeometry(0.12, 0.12, 0.04, 16), chrome); hc.position.set(sx, sy * 0.55, 0.25); g.add(hc);
    }
    for (const sx of [1.2, -1.2]) blk(g, [0.12, W + 0.04, 0.14], [sx, 0, 0.3], chrome, 0.05);      // bumpers
    for (const sy of [-0.3, 0.3]) {
      const hl = new T.Mesh(new T.SphereGeometry(0.09, 14, 10), M('headl', { color: '#FFF6D8', emit: 0.9 })); hl.scale.set(0.5, 1, 0.8); hl.position.set(1.17, sy, 0.5); g.add(hl);
      const tl = new T.Mesh(new T.SphereGeometry(0.07, 12, 8), M('taill', { color: '#E8403A', emit: 0.6 })); tl.scale.set(0.5, 1.2, 0.8); tl.position.set(-1.17, sy, 0.52); g.add(tl);
    }
    if (snow) { const sn = blk(g, [0.7, 0.8, 0.08], [-0.2, 0, 1.24], snowM, 0.04); }
    return finish(g);
  }
  function snowman({ at = [0, 0, 0], rot = 0, scarf = '#D7263D' } = {}) {
    const g = group(at, rot, 'snowman');
    for (const [z, r] of [[0.32, 0.34], [0.82, 0.25], [1.18, 0.18]]) { const s = new T.Mesh(new T.IcosahedronGeometry(r, 1), snowM); s.position.z = z; g.add(s); }
    const nose = new T.Mesh(new T.ConeGeometry(0.04, 0.18, 8), plain('#F08A24', 0.6)); nose.rotation.x = PI; nose.position.set(0, -0.26, 1.18); g.add(nose);
    for (const sx of [-0.06, 0.06]) blk(g, [0.04, 0.03, 0.04], [sx, -0.17, 1.24], plain('#141414'), 0.005);
    blk(g, [0.42, 0.42, 0.08], [0, 0, 1.0], plain(scarf, 0.7), 0.02);
    blk(g, [0.22, 0.22, 0.2], [0, 0, 1.42], plain('#1E1E24', 0.6), 0.01);
    return finish(g);
  }
  function pot({ at = [0, 0, 0], color = '#B5654A', flower = '#E2405F' } = {}) {
    const g = group(at, 0, 'pot');
    blk(g, [0.32, 0.32, 0.3], [0, 0, 0.15], plain(color, 0.8), 0.03);
    const b = new T.Mesh(new T.IcosahedronGeometry(0.2, 0), plain('#4C8A3E', 0.85)); b.position.z = 0.4; g.add(b);
    if (flower) for (let k = 0; k < 3; k++) { const f = new T.Mesh(new T.IcosahedronGeometry(0.06, 0), plain(flower, 0.6)); f.position.set(Math.cos(k * 2.1) * 0.12, Math.sin(k * 2.1) * 0.12 - 0.05, 0.5); g.add(f); }
    return finish(g);
  }
  // A smoke trail from a chimney (or anything) at [x, y, z] (house.userData.chimneyTop): call update(f) every frame.
  function smoke(at, { n = 7, color = '#C9CED6', rise = 2.2, drift = [0.6, 0.2], period = 90, size = 0.22 } = {}) {
    const m = new T.MeshStandardMaterial({ color: new T.Color(color), roughness: 1, transparent: true, opacity: 0.6, depthWrite: false });
    const puffs = Array.from({ length: n }, () => { const s = new T.Mesh(new T.IcosahedronGeometry(1, 1), m.clone()); E.SET.add(s); return s; });
    return function update(f) {
      puffs.forEach((s, i) => {
        const u = ((f / period) + i / n) % 1;
        s.position.set(at[0] + drift[0] * u + Math.sin(u * 6 + i) * 0.08, at[1] + drift[1] * u, at[2] + rise * u);
        s.scale.setScalar(size * (0.6 + 1.6 * u));
        s.material.opacity = 0.55 * (1 - u) * Math.min(1, u * 6);
      });
    };
  }
  // Scatter props in an area so a street never looks empty. items: { tree: n, pine: n, bush: n, mailbox: n, bin: n,
  // hydrant: n, bench: n, pot: n, snowman: n, car: n }. avoid: [[x, y, r]] keeps paths, doors and camera lines clear.
  function dress({ area = [0, 0, 1, 1], items = {}, seed = 7, avoid = [], snow = false, minGap = 0.9, palette = {} } = {}) {
    const r = CT.rng(seed), placed = [], made = [];
    const okAt = (x, y) => avoid.every(([ax, ay, ar]) => Math.hypot(x - ax, y - ay) > ar) && placed.every(([px, py]) => Math.hypot(x - px, y - py) > minGap);
    const pick = (a) => a[Math.floor(r() * a.length)];
    for (const [kind, n] of Object.entries(items)) for (let i = 0; i < n; i++) {
      let x, y, tries = 0;
      do { x = area[0] + r() * (area[2] - area[0]); y = area[1] + r() * (area[3] - area[1]); } while (!okAt(x, y) && ++tries < 60);
      if (tries >= 60) continue;
      placed.push([x, y]);
      const at = [x, y, 0], s = Math.floor(r() * 1000);
      const o = { tree: () => tree({ at, kind: 'round', h: 2.6 + r() * 1.4, snow, seed: s, color: palette.leaf }),
                  pine: () => tree({ at, kind: 'pine', h: 2.6 + r() * 1.6, snow, seed: s }),
                  bare: () => tree({ at, kind: 'bare', h: 2.4 + r() * 1.2, snow, seed: s }),
                  bush: () => bush({ at, r: 0.35 + r() * 0.25, snow, seed: s, flowers: snow ? null : r() < 0.4 ? pick(['#E2405F', '#F6C744', '#F08AB4']) : null }),
                  mailbox: () => mailbox({ at, rot: r() * 0.3, color: pick(['#2F6FB0', '#D7263D', '#2E2E33', '#3D7A4A']), snow }),
                  bin: () => bin({ at, snow, color: pick(['#3D7A4A', '#2F6FB0', '#5B5F66']) }),
                  hydrant: () => hydrant({ at }), bench: () => bench({ at, rot: r() * 0.4 - 0.2, snow }),
                  pot: () => pot({ at, flower: pick(['#E2405F', '#F6C744', '#F08AB4', null]) }),
                  snowman: () => snowman({ at, rot: r() - 0.5, scarf: pick(['#D7263D', '#2F6FB0', '#F6C744']) }),
                  car: () => car({ at, rot: r() < 0.5 ? 0 : PI, color: pick(['#3F7FD8', '#D7263D', '#F6C744', '#5B5F66', '#3D7A4A', '#F4F1EA']), snow }) }[kind];
      if (o) made.push(o());
    }
    return made;
  }
  return { house, tree, bush, fence, mailbox, lamp, bench, bin, hydrant, car, snowman, pot, smoke, dress, windowLit, glass, snowM, M };
}
