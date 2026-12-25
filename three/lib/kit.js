// kit.js: geometry and material helpers for blocky sets (set coordinates, see engine.js).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const C = (hex) => new THREE.Color(hex);

// Box face order in BoxGeometry / RoundedBoxGeometry: +X, -X, +Y (back), -Y (front), +Z (top), -Z (bottom).
export function boxGeo(w, d, h, bevel = 0, segs = 3) {
  return bevel > 0 ? new RoundedBoxGeometry(w, d, h, segs, bevel) : new THREE.BoxGeometry(w, d, h);
}
// Rewrites the UVs of a box, side by side: fn(side, x, y, z) -> [u, v].
export function forSides(g, fn) {
  const p = g.attributes.position, uv = g.attributes.uv, n = p.count, per = n / 6;
  for (let i = 0; i < n; i++) {
    const r = fn(Math.floor(i / per), p.getX(i), p.getY(i), p.getZ(i));
    uv.setXY(i, r[0], r[1]);
  }
  uv.needsUpdate = true;
  return g;
}
// Body-part block: every side gets the full 0..1 texture, upright (v = up). The top shows the upper half
// of the texture, the bottom a thin strip near v = 0 (the shoe sole on legs, the hem on a torso).
export function uvBlockGeo(w, d, h, bevel = 0.012, segs = 2) {
  return forSides(boxGeo(w, d, h, bevel, segs), (s, x, y, z) => {
    const U = (x + w / 2) / w, V = (z + h / 2) / h;
    switch (s) {
      case 0: return [(y + d / 2) / d, V];
      case 1: return [(d / 2 - y) / d, V];
      case 2: return [(w / 2 - x) / w, V];
      case 3: return [U, V];
      case 4: return [U, 0.5 + 0.5 * (y + d / 2) / d];
      default: return [U, 0.02 + 0.05 * (y + d / 2) / d];
    }
  });
}
// Set block with box projection: the texture repeats every 1/tile metres on every side, the same on a
// short shelf and a long wall (Cycles/EEVEE "Box" projection of object coordinates).
export function projBoxGeo(w, d, h, bevel, tile) {
  return forSides(boxGeo(w, d, h, bevel), (s, x, y, z) => {
    const X = x * tile, Y = y * tile, Z = z * tile;
    return [[Y, Z], [-Y, Z], [-X, Z], [X, Z], [-Y, X], [Y, X]][s];
  });
}
// Tapered tube through points (hair clumps, cables, tails): radius r, 1.0 -> 0.75 -> 0.05 along its length.
export function clumpGeo(pts, r) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const TS = 12, RS = 8;
  const g = new THREE.TubeGeometry(curve, TS, r, RS, false);
  const pos = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const t = i / TS, k = t < 0.5 ? 1 - 0.5 * t : 0.75 - 1.4 * (t - 0.5);
    curve.getPointAt(t, c);
    for (let j = 0; j <= RS; j++) {
      const idx = i * (RS + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(k).add(c);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

// createKit(engine) -> { mat, box, objects }
export function createKit(engine) {
  const mats = {}, objects = {};
  // mat(name, { color, map, tile, rough, emit }): map is a canvas (codetex.js) or an image path.
  // With a map, tile = repeats per metre (box projection). emit > 0 makes it glow in its own colour.
  function mat(name, { color = '#FFFFFF', map = null, tile = 1, rough = 0.6, emit = 0 } = {}) {
    if (mats[name]) return mats[name];
    const m = new THREE.MeshStandardMaterial({ color: map ? 0xffffff : C(color), roughness: rough });
    if (map) m.map = engine.texture(map, { repeat: true });
    if (emit) { m.emissive = C(color); m.emissiveIntensity = emit; }
    m.userData.tile = map ? tile : 0;
    return (mats[name] = m);
  }
  // box(name, [w, d, h], [x, y, z], material, bevel, castShadow): a block centred on loc, in set coordinates.
  function box(name, size, loc, m, bevel = 0.01, cast = true) {
    const [w, d, h] = size;
    const g = m.userData.tile ? projBoxGeo(w, d, h, bevel, m.userData.tile) : boxGeo(w, d, h, bevel);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.position.set(...loc);
    mesh.rotation.order = 'ZYX';
    mesh.castShadow = cast && !m.emissiveIntensity;
    mesh.receiveShadow = true;
    engine.SET.add(mesh);
    objects[name] = mesh;
    return mesh;
  }
  // panel(name, canvas, [w, h], [x, y, z], rotZ): a flat picture in the set (posters, signs, TV screens), facing -y
  // before rotation. glow 0.25 keeps it readable in shade.
  function panel(name, canvas, size, loc, rotZ = 0, { glow = 0.25, cast = false } = {}) {
    const t = engine.texture(canvas);
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, transparent: true, emissive: 0xffffff, emissiveMap: t,
                                               emissiveIntensity: glow });
    const g = new THREE.PlaneGeometry(size[0], size[1]);
    g.rotateX(Math.PI / 2);                                  // plane faces -y in set coordinates
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.position.set(...loc);
    mesh.rotation.z = rotZ;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    engine.SET.add(mesh);
    objects[name] = mesh;
    return mesh;
  }
  return { mat, box, panel, objects };
}
