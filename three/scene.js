// scene.js: "Kota Prikitiw" (50.67 s, 1520 frames @ 30 fps)
// Hybrid build: 18 AI-generated 2D textures + 9 Sculta (forma) GLB 3D assets + blocky avatars & sculpted cat.
// Strict non-overlapping Z-up ground layering (zero Z-fighting):
//   Sidewalks / plaza / yards  : top z =  0.00   (props, crowd & outdoor avatars flush at z = 0)
//   Curbs / veranda / interiors: top z =  0.02   (bakery checker floor, classroom tile, dining deck)
//   Asphalt main road          : top z = -0.04   (white dashes at z = -0.026)
//   Park grass lawn            : top z = -0.06   (playground & park trees flush at z = -0.06)
import { createEngine, PI, THREE, b2t, lensFov } from './lib/engine.js';
import { createKit } from './lib/kit.js';
import { createAvatarKit, EXPR } from './lib/avatar.js';
import { actor, cameraCuts, headingTo, createRipples, track, at } from './lib/anim.js';
import { createCrowd, clearPath } from './lib/crowd.js';
import { createBuildings } from './lib/buildings.js';
import { createCreature } from './lib/creature.js';
import { createSky } from './lib/sky.js';
import { createCinematic } from './lib/cinematic.js';
import * as CT from './lib/codetex.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const E = createEngine({ sky: '#A9D9FF', ao: 0.72 });
const sky = createSky(E, {
  time: 'day', clouds: 22, size: [22, 46], seed: 11,
  sun: { dir: [-26, 70, 28], size: 2.6, color: '#FFF5D0', glow: 1.4 },
});
const { mat, box, panel } = createKit(E);
const AV = createAvatarKit(E);
const B = createBuildings(E);
const ripples = createRipples(E);

// ---------------------------------------------------------------- Load Sculta (forma) GLB models
// forma exports glTF Y-up; rotating +PI/2 around X inside E.SET restores exact forma Z-up coords (front = -y).
const gltfLoader = new GLTFLoader();
async function loadGLB(name, pos = [0, 0, 0], { rotZ = 0, scale = 1, parent = E.SET, shadows = true } = {}) {
  const gltf = await gltfLoader.loadAsync(`models/${name}.glb`);
  const wrap = new THREE.Group();
  wrap.name = name;
  wrap.position.set(...pos);
  wrap.rotation.order = 'ZYX';
  wrap.rotation.z = rotZ;
  wrap.scale.setScalar(scale);

  const inner = gltf.scene;
  inner.rotation.x = PI / 2;
  inner.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = shadows && !o.material?.transparent;
      o.receiveShadow = shadows;
      // Soften overly glossy default materials for toy realism
      if (o.material && o.material.isMeshStandardMaterial) {
        if (o.material.transparent) {
          o.material.depthWrite = false;
        }
      }
    }
  });
  wrap.add(inner);
  parent.add(wrap);
  return wrap;
}

const [
  mPrikitiwBoard,
  mBakery,
  mBakeryDoor,
  mGerobakSate,
  mClassroom,
  mDiningSet,
  mPlayground,
  mCatBowl,
  mBreadLoaf,
] = await Promise.all([
  loadGLB('prikitiw_board', [3.8, 2.6, 0.0], { rotZ: -0.25 }),
  loadGLB('bakery', [0.0, 10.0, 0.0]),
  loadGLB('bakery_door', [-1.62, 7.72, 0.02]),
  loadGLB('gerobak_sate', [-9.5, 2.4, 0.0]),
  loadGLB('classroom', [40.0, 6.0, 0.02]),
  loadGLB('dining_set', [-12.5, 8.8, 0.02]),
  loadGLB('playground', [14.2, 5.2, -0.06]),
  loadGLB('cat_bowl', [-6.2, 2.35, 0.0]),
  loadGLB('bread_loaf', [0, 0, 0], { shadows: true }),
]);

// Cache bread materials so we can smoothly frost/thaw the loaf in S12..S18
const breadMats = [];
mBreadLoaf.traverse((o) => {
  if (o.isMesh && o.material) {
    o.material = o.material.clone();
    breadMats.push({
      mat: o.material,
      baseColor: o.material.color.clone(),
      baseEmissive: o.material.emissive ? o.material.emissive.clone() : new THREE.Color(0x000000),
    });
  }
});
const FROST_COL = new THREE.Color('#9FE8FF');
const FROST_EMIT = new THREE.Color('#3CCBFF');

// ---------------------------------------------------------------- Materials (10 AI seamless surface textures)
const mAsphalt = mat('asphalt', { map: 'textures/road_asphalt.png', tile: 0.45, rough: 0.92 });
const mCobble = mat('cobble', { map: 'textures/sidewalk_cobble.png', tile: 0.55, rough: 0.85 });
const mGrass = mat('grass', { map: 'textures/park_grass.png', tile: 0.35, rough: 0.95 });
const mCreamBrick = mat('creamBrick', { map: 'textures/wall_cream_brick.png', tile: 0.55, rough: 0.88 });
const mPastelBlue = mat('pastelBlue', { map: 'textures/wall_pastel_plaster.png', tile: 0.5, rough: 0.9 });
const mRoofClay = mat('roofClay', { map: 'textures/roof_clay_tiles.png', tile: 0.7, rough: 0.72 });
const mSchoolTile = mat('schoolTile', { map: 'textures/floor_classroom_tile.png', tile: 0.65, rough: 0.55 });
const mSchoolWall = mat('schoolWall', { map: 'textures/wall_classroom.png', tile: 0.5, rough: 0.88 });
const mBakeryFloor = mat('bakeryFloor', { map: 'textures/floor_bakery_checker.png', tile: 0.7, rough: 0.42 });
const mWoodOak = mat('woodOak', { map: 'textures/wood_warm_oak.png', tile: 0.6, rough: 0.7 });

const mCurb = mat('curb', { color: '#CCC6BA', rough: 0.85 });
const mDash = mat('dash', { color: '#F7F3E8', rough: 0.9 });
const mTrim = mat('trim', { color: '#F7F1E3', rough: 0.62 });

// ---------------------------------------------------------------- Crisp Canvas2D Sign Panels
function makeRulePoster() {
  const cv = document.createElement('canvas'); cv.width = 768; cv.height = 668;
  const x = cv.getContext('2d');
  x.fillStyle = '#FFF6DF'; x.fillRect(0, 0, cv.width, cv.height);
  x.strokeStyle = '#6E472B'; x.lineWidth = 18; x.strokeRect(16, 16, cv.width - 32, cv.height - 32);
  // Header pill
  x.fillStyle = '#D93B2B';
  x.beginPath(); x.roundRect(84, 48, 600, 96, 48); x.fill();
  x.fillStyle = '#FFFFFF'; x.font = '900 54px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('ATURAN KOTA', 384, 98);
  // Big speech bubble
  x.fillStyle = '#FFE27A'; x.strokeStyle = '#2B221A'; x.lineWidth = 12;
  x.beginPath(); x.roundRect(96, 185, 576, 220, 40); x.fill(); x.stroke();
  x.beginPath(); x.moveTo(310, 400); x.lineTo(350, 465); x.lineTo(410, 400); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#1E1A16'; x.font = '900 94px Impact, sans-serif';
  x.fillText('PRIKITIW!', 384, 302);
  // Subtitle
  x.fillStyle = '#3B2C20'; x.font = 'bold 46px sans-serif';
  x.fillText('MAU SESUATU?', 384, 520);
  x.fillStyle = '#C93224'; x.font = '900 50px sans-serif';
  x.fillText('WAJIB BILANG DULU!', 384, 588);
  return cv;
}

function makeBakeryBanner() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 148;
  const x = cv.getContext('2d');
  x.fillStyle = '#5B2C18'; x.fillRect(0, 0, cv.width, cv.height);
  x.strokeStyle = '#F5C452'; x.lineWidth = 10; x.strokeRect(10, 10, cv.width - 20, cv.height - 20);
  x.fillStyle = '#FFF4D6'; x.font = '900 78px Impact, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('TOKO ROTI MANIS', 512, 78);
  return cv;
}

function makeChalkboard() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 400;
  const x = cv.getContext('2d');
  x.fillStyle = '#24543B'; x.fillRect(0, 0, cv.width, cv.height);
  // Subtle chalk dust smudges
  x.fillStyle = 'rgba(255,255,255,0.06)';
  x.fillRect(60, 40, 900, 110); x.fillRect(140, 210, 720, 120);
  x.fillStyle = '#F7F7F0'; x.font = 'bold 76px sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('MATEMATIKA', 512, 92);
  x.fillStyle = '#FFE784'; x.font = '900 108px Impact, sans-serif';
  x.fillText('2 + 2 = PRIKITIW!', 512, 232);
  x.fillStyle = '#CBEAD6'; x.font = 'bold 42px sans-serif';
  x.fillText('(Sebut dulu sebelum mulai!)', 512, 336);
  return cv;
}

const rulePoster = panel('rulePoster', makeRulePoster(), [1.54, 1.34], [0.0, -0.09, 1.78], 0, { glow: 0.16 });
mPrikitiwBoard.add(rulePoster);
panel('bakeryBanner', makeBakeryBanner(), [4.3, 0.56], [0.0, 7.46, 2.94], 0, { glow: 0.22 });
panel('chalkOverlay', makeChalkboard(), [3.10, 1.20], [40.0, 8.25, 1.68], 0, { glow: 0.1 });

// ---------------------------------------------------------------- Ground Layering (Non-overlapping!)
// Main road (asphalt top z = -0.04)
box('road', [56, 3.8, 0.12], [0, -2.3, -0.10], mAsphalt, 0, false);
for (let x = -22; x <= 22; x += 3.2) {
  box('dash_' + x, [1.5, 0.18, 0.015], [x, -2.3, -0.032], mDash, 0, false);
}
// Curbs along road edges (top z = +0.02)
box('curb_N', [56, 0.22, 0.12], [0, -0.32, -0.04], mCurb, 0.01, false);
box('curb_S', [56, 0.22, 0.12], [0, -4.28, -0.04], mCurb, 0.01, false);

// Town square & north sidewalk (x = -24..8, y = -0.2..16, top z = 0.00)
box('sidewalk_town', [32, 16.2, 0.12], [-8, 7.9, -0.06], mCobble, 0, false);
// South sidewalk (x = -24..24, y = -10..-4.4, top z = 0.00)
box('sidewalk_S', [48, 5.6, 0.12], [0, -7.2, -0.06], mCobble, 0, false);

// Park grass lawn (x = 8.1..24, y = -0.2..16, top z = -0.06) + divider curb (x = 8.05)
box('park_grass', [16.0, 16.2, 0.12], [16.1, 7.9, -0.12], mGrass, 0, false);
box('curb_park', [0.22, 16.2, 0.12], [8.05, 7.9, -0.04], mCurb, 0.01, false);

// Bakery interior checkered floor (top z = 0.02, matches bakery.glb interior counter/shelves)
box('bakery_floor', [5.2, 4.5, 0.06], [0.0, 10.0, -0.01], mBakeryFloor, 0, false);
// Veranda oak wood deck for dining set (top z = 0.02)
box('veranda_deck', [5.2, 4.0, 0.06], [-12.5, 9.2, -0.01], mWoodOak, 0.01, false);

// Distant ground skirt below everything so aerial shots never show void
box('world_skirt', [160, 120, 0.2], [8, 12, -0.28], mGrass, 0, false);

// Classroom cut-away room (x = 34..46, y = 0..12, floor top z = 0.02)
box('class_floor', [9.0, 7.2, 0.06], [40.0, 5.4, -0.01], mSchoolTile, 0, false);
box('class_wall_B', [9.0, 0.22, 3.6], [40.0, 8.62, 1.82], mSchoolWall, 0, false);
box('class_wall_L', [0.22, 7.2, 3.6], [35.6, 5.4, 1.82], mSchoolWall, 0, false);
box('class_wall_R', [0.22, 7.2, 3.6], [44.4, 5.4, 1.82], mSchoolWall, 0, false);
box('class_baseboard', [8.8, 0.08, 0.22], [40.0, 8.48, 0.13], mWoodOak, 0, false);

// ---------------------------------------------------------------- Town Buildings & Street Dressing
// Bimo's home behind veranda deck
B.house({
  at: [-12.5, 13.0, 0], w: 4.8, d: 3.4, floors: 2, floorH: 2.3, base: 0.12,
  walls: 'stucco', wall: '#F7E7C8', roof: 'gable', ridge: 'x', roofLook: 'tiles', roofColor: '#C8522E',
  door: { x: 0, color: '#6E4124', glass: true }, windows: { count: 2, shutters: '#3F7FA8', box: '#8A5633' },
  chimney: true, lit: true,
});
// Shophouses flanking Bakery
B.house({
  at: [-6.4, 11.4, 0], w: 4.0, d: 3.6, floors: 2, floorH: 2.4, base: 0.12,
  walls: 'stucco', wall: '#B4D6F0', roof: 'gable', ridge: 'y', roofLook: 'tiles', roofColor: '#B84A28',
  shopfront: { color: '#334155', h: 1.7 }, awning: { colors: ['#2B7A78', '#FFFFFF'] }, lit: true,
});
B.house({
  at: [5.6, 11.4, 0], w: 3.8, d: 3.6, floors: 2, floorH: 2.35, base: 0.12,
  walls: 'brick', wall: '#F0DEC0', roof: 'hip', roofLook: 'tiles', roofColor: '#C95B32',
  shopfront: { color: '#3E322C', h: 1.65 }, awning: { colors: ['#F2B134', '#FFF6E0'] }, lit: true,
});
// Background houses across the street (south side, facing +y toward the road!)
B.house({ at: [-9.0, -7.8, 0], rot: PI, w: 4.4, d: 3.2, floors: 1, walls: 'siding', wall: '#F6CFA8', roof: 'gable', roofLook: 'tiles', roofColor: '#B64E2E', porch: true, lit: true });
B.house({ at: [0.5, -7.8, 0], rot: PI, w: 4.2, d: 3.2, floors: 2, walls: 'stucco', wall: '#B8DCED', roof: 'hip', roofLook: 'shingles', roofColor: '#56697B', lit: true });
B.house({ at: [10.0, -7.8, 0], rot: PI, w: 4.5, d: 3.2, floors: 1, walls: 'brick', wall: '#EBD3B5', roof: 'gable', roofLook: 'tiles', roofColor: '#C2562E', lit: true });

// Street props (lamps, benches, trees, bushes, parked cars)
B.lamp({ at: [-4.0, 0.25, 0], h: 3.3 });
B.lamp({ at: [3.8, 0.25, 0], h: 3.3 });
B.lamp({ at: [-14.0, 0.25, 0], h: 3.3 });
B.lamp({ at: [12.0, -4.8, 0], h: 3.3 });
B.lamp({ at: [-4.0, -4.8, 0], h: 3.3 });
B.bench({ at: [-3.4, 5.2, 0], rot: 0, color: '#8C5A33' });
B.bench({ at: [3.4, 5.2, 0], rot: 0, color: '#8C5A33' });
B.pot({ at: [-2.2, 7.3, 0], color: '#B85A3A', flower: '#F26D8F' });
B.pot({ at: [2.2, 7.3, 0], color: '#B85A3A', flower: '#F6C744' });
B.car({ at: [5.2, -1.6, -0.04], rot: PI, color: '#3F7FD8' });
B.car({ at: [-16.2, -3.1, -0.04], rot: 0, color: '#E8533F' });

// Trees & bushes framing the square and park
B.tree({ at: [9.8, 8.8, -0.06], kind: 'round', h: 3.8, color: '#4E9440', seed: 11 });
B.tree({ at: [18.8, 8.2, -0.06], kind: 'round', h: 4.2, color: '#3F863B', seed: 19 });
B.tree({ at: [19.4, 2.2, -0.06], kind: 'pine', h: 3.9, color: '#2F6644', seed: 25 });
B.tree({ at: [-17.5, 9.8, 0], kind: 'round', h: 3.8, color: '#4E9440', seed: 31 });
B.tree({ at: [-17.0, 3.2, 0], kind: 'round', h: 3.5, color: '#5DA348', seed: 39 });
B.tree({ at: [2.8, 15.2, -0.06], kind: 'round', h: 4.4, color: '#4B8E3B', seed: 47 });
B.tree({ at: [-4.8, 15.2, -0.06], kind: 'pine', h: 4.1, color: '#2E6244', seed: 53 });
B.bush({ at: [9.4, 1.8, -0.06], r: 0.48, flowers: '#F6C744', seed: 61 });
B.bush({ at: [11.8, 9.2, -0.06], r: 0.52, flowers: '#F26D8F', seed: 63 });
B.bush({ at: [-7.6, 5.2, 0], r: 0.42, flowers: '#FFFFFF', seed: 67 });
B.bush({ at: [-15.2, 6.2, 0], r: 0.44, flowers: '#F6C744', seed: 71 });

// Animated charcoal smoke from Tukang Sate's gerobak
const updateSataySmoke = B.smoke([-9.14, 2.36, 1.18], { n: 8, color: '#E8ECF2', rise: 2.0, drift: [0.45, 0.15], period: 75, size: 0.18 });

// ---------------------------------------------------------------- Cast (5 Original Avatars + Sculpted Cat)
const pBimo = AV.buildAvatar('Bimo', {
  skin: '#E5B088', scale: 0.92,
  faces: CT.faceSheet({ eyes: 'wide', eyeSize: 1.05, brows: 'normal', freckles: true, blush: true }),
  hair: { color: '#3B2316', back: 'short', sides: 'short', fringe: 'curtain', top: 'quiff', seed: 21 },
  outfit: {
    front: 'textures/bimo_front.png',
    back: CT.hoodieBack({ color: '#E8B23A' }),
    sleeve: CT.sleeve({ color: '#E8B23A' }),
    leg: 'textures/bimo_leg.png',
  },
});

const pSate = AV.buildAvatar('TukangSate', {
  skin: '#C98E64', scale: 1.15,
  faces: CT.faceSheet({ eyes: 'oval', brows: 'thick', mustache: 'handlebar' }),
  hair: { color: '#1E1612', back: 'short', sides: 'short', fringe: 'side', part: 1, top: 'flat', seed: 32 },
  outfit: {
    front: 'textures/tukangsate_front.png',
    back: CT.tshirt({ color: '#C83B32', graphic: 'none' }),
    sleeve: CT.sleeve({ color: '#C83B32' }),
    leg: 'textures/tukangsate_leg.png',
  },
});

const pGuru = AV.buildAvatar('PakGuru', {
  skin: '#D49A6A', scale: 1.14,
  faces: CT.faceSheet({ eyes: 'oval', brows: 'normal', glasses: 'square', mustache: 'thin' }),
  hair: { color: '#261C16', back: 'short', sides: 'short', fringe: 'side', part: -1, top: 'flat', seed: 44 },
  outfit: {
    front: 'textures/guru_front.png',
    back: CT.tshirt({ color: '#A67542', graphic: 'none' }),
    sleeve: CT.sleeve({ color: '#A67542' }),
    leg: 'textures/guru_leg.png',
  },
});

const pBaker = AV.buildAvatar('Baker', {
  skin: '#E0A982', scale: 1.13,
  faces: CT.faceSheet({ eyes: 'round', brows: 'thick', blush: true, mustache: 'thin' }),
  hair: { color: '#5E3822', back: 'short', sides: 'short', fringe: 'side', part: 1, top: 'quiff', seed: 55 },
  outfit: {
    front: 'textures/baker_front.png',
    back: CT.tshirt({ color: '#8A2824', graphic: 'none' }),
    sleeve: CT.sleeve({ color: '#F2EAD9' }),
    leg: CT.jeansSneakers({ denim: '#3A322D', shoe: '#5A3A28', stripe: '#D6B88A' }),
  },
});

const pTeman = AV.buildAvatar('TemanMain', {
  skin: '#D69C72', scale: 0.90,
  faces: CT.faceSheet({ eyes: 'wide', eyeSize: 1.0, brows: 'normal', blush: true }),
  hair: { color: '#241812', back: 'short', sides: 'short', fringe: 'none', top: 'curly', volume: 1.05, count: 28, seed: 67 },
  outfit: {
    front: 'textures/teman_front.png',
    back: CT.tshirt({ color: '#78CFB8', graphic: 'none' }),
    sleeve: CT.sleeve({ color: '#78CFB8' }),
    leg: CT.jeansSneakers({ denim: '#385C8A', shoe: '#FFFFFF', stripe: '#F5C438' }),
  },
});

// Parent handheld bread loaf to Bimo's right arm (palm sits at z = -0.38 in arm local space)
pBimo.arm_R.add(mBreadLoaf);
mBreadLoaf.position.set(0, -0.14, -0.38);
mBreadLoaf.rotation.set(0, 0, PI / 2);
mBreadLoaf.scale.setScalar(0.95);
mBreadLoaf.visible = false;

// Sculpted orange cat (pet beside cat_bowl, joins finale)
const cat = createCreature(E, {
  at: [-5.55, 2.35, 0], scale: 0.34, color: '#F28E36', muzzle: '#FCE5C8', belly: '#FCE5C8',
  fur: { length: 0.04, density: 58, layers: 10 },
  body: { w: 0.56, d: 0.62, h: 0.68 }, head: { r: 0.46, wide: 1.12, z: 0.24 }, snout: 0.85,
  eyes: { count: 2, size: 1.05, gap: 0.19, iris: '#4EC259', pupil: 'slit', glow: 0.05 },
  mouth: { teeth: 'small' }, horns: false, ears: 'pointy', tail: { length: 1.3 },
  arms: { length: 0.72, thick: 0.85 }, shadows: true,
});

// ---------------------------------------------------------------- Town Crowd (16 extras)
const crowd = createCrowd(E, AV, {
  count: 16,
  area: [-6.8, 0.9, 6.8, 6.2],
  seed: 19,
  minGap: 0.85,
  avoid: [
    [3.8, 2.6, 2.3],          // rule monument (moved right of bakery sightline)
    [-1.05, 6.6, 2.3],        // bakery door & Bimo's hero spot
    [-6.2, 2.35, 1.8],        // cat & bowl
    [-3.4, 5.2, 1.4],         // bench L
    [3.4, 5.2, 1.4],          // bench R
    ...clearPath([[-10, 2.2], [-2, 2.2]], 1.8),
    ...clearPath([[-10, 4.9], [-2, 4.9]], 1.5),
  ],
});

// ---------------------------------------------------------------- Actors Animation
const bimo = actor(pBimo);
const sate = actor(pSate);
const guru = actor(pGuru);
const baker = actor(pBaker);
const teman = actor(pTeman);

// Helper to keep a character locked inside a shot without drifting/spinning toward the next shot
function holdPose(A, f0, f1, loc, rot = [0, 0, 0]) {
  A.loc(f0, loc).loc(f1, loc).rot(f0, rot).rot(f1, rot);
}

// Home station holds for supporting cast (prevent drifting toward S20 finale!)
holdPose(sate, 1, 1423, [-9.5, 3.12, 0], [0, 0, 0]);
sate.expr(1, EXPR.smile)
  .pose(1, { armR: [-1.1, 0, 0.1], armL: [-0.4, 0, -0.1] })
  .pose(256, { armR: [-1.1, 0, 0.1], armL: [-0.4, 0, -0.1] })
  .pose(285, { armR: [-1.5, 0.25, 0.2], armL: [-0.4, 0, -0.1] })
  .pose(310, { armR: [-0.9, -0.2, 0.1], armL: [-0.4, 0, -0.1] })
  .pose(333, { armR: [-2.5, 0, 0.25], armL: [-1.9, 0, -0.2] }).expr(333, EXPR.laugh)
  .pose(366, { armR: [-1.1, 0, 0.1], armL: [-0.4, 0, -0.1] }).expr(366, EXPR.smile);

holdPose(guru, 1, 1423, [40.2, 6.7, 0.02], [0, 0, 0]);
guru.expr(1, EXPR.smile)
  .pose(1, { armR: [-0.6, 0, 0.1], armL: [-0.3, 0, -0.1] })
  .pose(367, { armR: [-0.6, 0, 0.1], armL: [-0.3, 0, -0.1] })
  .pose(428, { armR: [-2.4, 0, 0.25], armL: [-1.4, 0, -0.2] }).expr(428, EXPR.laugh);

holdPose(baker, 1, 1423, [0.95, 10.75, 0.02], [0, 0, 0]);
baker.expr(1, EXPR.smile)
  .pose(1, { armL: [-0.5, 0, -0.1], armR: [-0.5, 0, 0.1] });

holdPose(teman, 1, 1423, [15.4, 3.6, -0.06], [0, 0, -0.25]);
teman.expr(1, EXPR.smile)
  .pose(155, { armL: [-2.2, 0, -0.2], armR: [-2.2, 0, 0.2] }).expr(155, EXPR.laugh)
  .loc(172, [15.4, 3.6, 0.2]).loc(198, [15.4, 3.6, -0.06]);

// S01 (1..107): Town overview — Bimo waves beside Prikitiw monument
holdPose(bimo, 1, 107, [2.1, 1.6, 0], [0, 0, -0.25]);
bimo.expr(1, EXPR.smile)
  .pose(1, { armR: [-0.4, 0, 0.15] })
  .pose(77, { armR: [-2.4, 0, 0.35], armL: [-2.2, 0, -0.35] }).expr(77, EXPR.laugh);

// S02 (108..154): Dining veranda — Bimo seated happily at table (-12.5, 8.8)
holdPose(bimo, 108, 154, [-13.32, 8.8, 0.04], [0, 0, PI / 2]);
bimo.expr(108, EXPR.smile)
  .pose(108, { legL: [-1.35, 0, 0], legR: [-1.35, 0, 0], armR: [-0.9, 0, 0.2], armL: [-0.6, 0, -0.15] })
  .pose(125, { legL: [-1.35, 0, 0], legR: [-1.35, 0, 0], armR: [-2.35, 0, 0.52], armL: [-0.6, 0, -0.15] }).expr(125, EXPR.laugh);

// S03 (155..198): Park slide — Bimo & TemanMain face camera cheering beside slide
bimo.loc(155, [13.2, 3.3, -0.06]).loc(175, [13.2, 3.3, 0.22]).loc(198, [13.2, 3.3, -0.06])
  .rot(155, [0, 0, 0.15]).rot(198, [0, 0, 0.15])
  .expr(155, EXPR.laugh).pose(155, { armL: [-2.4, 0, -0.25], armR: [-2.4, 0, 0.25] });

// S04 (199..255): Heading home along sidewalk
bimo.walk(199, 255, [-3.0, 4.9], [-7.6, 4.9], { step: 5, amp: 0.6, z: 0 });
bimo.expr(199, EXPR.smile).expr(216, EXPR.laugh);

// S05 (256..366): Bimo watching Tukang Sate grill skewers
holdPose(bimo, 256, 366, [-8.2, 1.5, 0], [0, 0, -2.5]);
bimo.expr(256, EXPR.smile).pose(256);

// S06 (367..468): Hold Bimo out of classroom view
holdPose(bimo, 367, 468, [-8.2, 1.5, 0], [0, 0, -2.5]);

// S07 (469..578): Bimo watching orange cat by fish bowl
holdPose(bimo, 469, 578, [-4.7, 3.2, 0], [0, 0, -0.95]);
bimo.expr(469, EXPR.surprised).pose(469, { neck: [0.35, 0, 0] }).expr(546, EXPR.laugh);

// S08 (579..713): Bimo embarrassed outside bakery
holdPose(bimo, 579, 713, [-1.05, 5.2, 0], [0, 0, 0]);
bimo.expr(579, EXPR.sad)
  .pose(579, { armL: [-0.25, 0, -0.12], armR: [-0.25, 0, 0.12], neck: [0.22, 0, 0] })
  .pose(653, { armL: [-1.2, 0.3, -0.25], armR: [-1.2, -0.3, 0.25], neck: [0.15, 0, -0.2] }).expr(653, EXPR.scared);

// S09 (714..770): Bimo gets bold ("Suatu hari, aku nekat.") — facing camera cleanly!
holdPose(bimo, 714, 770, [-1.05, 5.4, 0], [0, 0, 0]);
bimo.expr(714, EXPR.smirk)
  .pose(714, { armL: [-0.35, 0, -0.1], armR: [-0.35, 0, 0.1] })
  .expr(740, EXPR.mischief).pose(740, { armR: [-1.1, 0, 0.15], neck: [-0.08, 0, 0] });

// S10 (771..834): Sneaks inside bakery & grabs bread loaf (f=790 bread appears in hand)
bimo.walk(771, 798, [-1.05, 6.2], [-1.05, 9.2], { step: 5, amp: 0.45, z: 0.02 });
bimo.expr(771, EXPR.mischief)
  .loc(799, [-0.55, 9.3, 0.02]).loc(834, [-0.55, 9.3, 0.02])
  .rot(799, [0, 0, PI / 2]).rot(834, [0, 0, PI / 2])
  .pose(805, { armR: [-1.5, 0, 0.1] });

// S11 (835..916): Freeze! Bimo stands outside bakery holding bread, stunned
holdPose(bimo, 835, 916, [-1.05, 6.6, 0], [0, 0, 0]);
bimo.expr(835, EXPR.surprised)
  .pose(835, { armR: [-1.35, 0, 0.12], armL: [-0.3, 0, -0.1] });

// S12 (917..964): Bread freezes icy blue in Bimo's hand — facing camera cleanly!
holdPose(bimo, 917, 964, [-1.05, 6.6, 0], [0, 0, 0]);
bimo.expr(917, EXPR.scared)
  .pose(917, { armR: [-1.75, 0, -0.15], neck: [0.18, 0, -0.18] });

// S13 (965..1016): Tries to pull stuck bakery door
holdPose(bimo, 965, 1016, [-0.72, 7.15, 0], [0, 0, PI]);
bimo.expr(965, EXPR.scared)
  .pose(968, { armR: [-1.5, 0, 0.1], armL: [-1.3, 0, -0.1] })
  .pose(980, { armR: [-1.1, 0, 0.1], armL: [-0.9, 0, -0.1], hips: [0.18, 0, 0] })
  .pose(995, { armR: [-1.55, 0, 0.1], armL: [-1.35, 0, -0.1], hips: [-0.15, 0, 0] })
  .pose(1012, { armR: [-1.2, 0, 0.1], armL: [-0.5, 0, -0.1] });

// S14 (1017..1075) & S15 (1076..1186): Crowd snaps heads toward Bimo; realization
holdPose(bimo, 1017, 1186, [-1.05, 6.2, 0], [0, 0, 0]);
bimo.expr(1017, EXPR.scared)
  .pose(1017, { armR: [-1.45, 0, 0.15], armL: [-0.35, 0, -0.15] })
  .expr(1110, EXPR.surprised)
  .expr(1159, EXPR.smile);

// S16 (1187..1279): Deep breath & wind up
holdPose(bimo, 1187, 1279, [-1.05, 6.0, 0], [0, 0, 0]);
bimo.expr(1187, EXPR.surprised)
  .pose(1187, { armL: [-0.3, 0, -0.2], armR: [-1.2, 0, 0.15], hips: [-0.1, 0, 0] })
  .pose(1245, { armL: [-0.7, 0, -0.55], armR: [-0.8, 0, 0.55], neck: [-0.28, 0, 0], hips: [-0.18, 0, 0] });

// S17 (1280..1310): MASSIVE SHOUT "PRIKITIW!"
bimo.loc(1280, [-1.05, 6.0, 0.12]).loc(1292, [-1.05, 6.0, 0.0]).loc(1310, [-1.05, 6.0, 0.0])
  .rot(1280, [0, 0, 0]).rot(1310, [0, 0, 0]).expr(1280, EXPR.laugh)
  .pose(1280, { armL: [-2.65, 0, -0.45], armR: [-2.65, 0, 0.45], neck: [-0.12, 0, 0], hips: [0.12, 0, 0] });

// S18 (1311..1358): World unfreezes & cheers
holdPose(bimo, 1311, 1358, [-1.05, 6.0, 0], [0, 0, 0]);
bimo.expr(1311, EXPR.laugh)
  .pose(1311, { armL: [-2.5, 0, -0.35], armR: [-2.5, 0, 0.35] });

// S19 (1359..1423): Proud confident walk down the sunny street
bimo.walk(1359, 1423, [-1.05, 6.0], [-0.4, 4.4], { step: 6, amp: 0.55, z: 0 });
bimo.expr(1359, EXPR.smile).expr(1400, EXPR.laugh);

// S20 (1424..1520): Full cast finale in front of the bakery (tight V-formation clear of benches & frame edges!)
holdPose(bimo, 1424, 1520, [-0.2, 4.5, 0], [0, 0, 0]);
bimo.expr(1424, EXPR.laugh)
  .pose(1424, { armL: [-2.4, 0, -0.3], armR: [-2.4, 0, 0.3] })
  .pose(1482, { armL: [-2.55, 0, -0.35], armR: [-2.55, 0, 0.35] });
holdPose(teman, 1424, 1520, [-1.25, 4.9, 0], [0, 0, 0.18]);
teman.expr(1424, EXPR.laugh)
  .pose(1424, { armL: [-2.3, 0, -0.25], armR: [-2.3, 0, 0.25] });
holdPose(sate, 1424, 1520, [0.95, 4.95, 0], [0, 0, -0.18]);
sate.expr(1424, EXPR.laugh)
  .pose(1424, { armL: [-2.2, 0, -0.25], armR: [-2.2, 0, 0.25] });
holdPose(guru, 1424, 1520, [-2.25, 5.45, 0], [0, 0, 0.28]);
guru.expr(1424, EXPR.smile)
  .pose(1424, { armR: [-2.3, 0, 0.2], armL: [-0.3, 0, -0.1] });
holdPose(baker, 1424, 1520, [1.95, 5.5, 0], [0, 0, -0.28]);
baker.expr(1424, EXPR.laugh)
  .pose(1424, { armL: [-2.2, 0, -0.2], armR: [-2.2, 0, 0.2] });

// Make key tracks smooth & non-overshooting across jump cuts
for (const A of [bimo, sate, guru, baker, teman]) {
  A.build();
  if (A.build().loc) A.build().loc.mode = 'linear';
}

// ---------------------------------------------------------------- Ripples (Frost + Unfreeze Shockwave)
ripples.add(918, [-1.15, 6.1, 1.05], [PI / 2, 0, 0], 0.95, 22);
ripples.add(1280, [-1.05, 6.0, 1.1], [PI / 2, 0, 0], 6.5, 26);

// ---------------------------------------------------------------- Lights (Day bright + gentle overcast shift)
const hemi = E.lights.hemi('#B8DEFF', '#D5C7B2', 0.85);
const sun = E.lights.sun({ target: [0, 5, 1.2], euler: [52, 18, -28], intensity: 2.5, color: [1.0, 0.96, 0.88], size: 22, mapSize: 2048 });
E.lights.area([0, 2, 4], [0, 8, 1.2], 0.9, 10, 6, [1.0, 0.97, 0.9]);
E.lights.area([40, 2, 3.2], [40, 7, 1.4], 1.8, 8, 4, [1.0, 0.98, 0.94]);

// ---------------------------------------------------------------- Dynamic Camera Cuts ("Heboh" Edition!)
const cam = cameraCuts(E, [
  // S01: Swooping aerial crane down onto town & rule monument (punch-in at f=77 "prikitiw!")
  { from: 1, whipOut: 4, whipDir: 1,
    roll: [[1, 0.08], [60, -0.05], [77, 0.09], [107, 0]],
    keys: [
      [1, [0.2, -9.2, 9.2, 2.2, 4.2, 1.4]],
      [66, [2.6, -4.0, 2.7, 3.3, 2.4, 1.5]],
      [77, [2.8, -2.6, 2.05, 3.0, 2.1, 1.5]],
      [107, [3.1, -2.5, 2.2, 3.4, 2.3, 1.55]],
    ] },
  // S02: Dining veranda (punch-in at f=125 "prikitiw!")
  { from: 108, whipIn: 4, whipDir: 1, whipOut: 4, whipDir: -1,
    roll: [[108, -0.06], [125, 0.08], [154, -0.04]],
    keys: [
      [108, [-9.8, 4.6, 2.15, -12.8, 8.8, 1.0]],
      [125, [-10.9, 6.0, 1.78, -13.15, 8.8, 1.04]],
      [154, [-10.4, 5.5, 1.9, -13.0, 8.8, 1.02]],
    ] },
  // S03: Park playground slide (keep both Bimo & TemanMain cleanly framed!)
  { from: 155, whipIn: 4, whipDir: -1, whipOut: 4, whipDir: 1,
    roll: [[155, 0.08], [175, -0.09], [198, 0.05]],
    keys: [
      [155, [14.3, -2.9, 2.0, 14.3, 3.6, 1.0]],
      [171, [14.3, -2.2, 1.68, 14.3, 3.5, 1.08]],
      [198, [14.9, -2.5, 1.85, 14.3, 3.6, 1.04]],
    ] },
  // S04: Side track walking home (bouncy chase + punch-in at f=216)
  { from: 199, whipIn: 4, whipDir: 1, whipOut: 4, whipDir: 1,
    roll: [[199, -0.05], [216, 0.07], [255, -0.05]],
    keys: [
      [199, [-2.9, 0.2, 1.55, -3.5, 4.9, 0.95]],
      [216, [-4.3, 1.2, 1.38, -4.6, 4.9, 1.0]],
      [255, [-7.2, 0.35, 1.48, -7.6, 4.9, 0.95]],
    ] },
  // S05: Tukang Sate cart (dynamic arc + snap-zoom at f=333)
  { from: 256, whipIn: 4, whipDir: 1, whipOut: 4, whipDir: -1,
    roll: [[256, -0.05], [333, 0.09], [366, 0]],
    keys: [
      [256, [-7.8, -1.6, 1.8, -9.5, 2.6, 1.1]],
      [318, [-9.6, -1.0, 1.7, -9.5, 2.7, 1.12]],
      [333, [-9.2, -0.1, 1.58, -9.5, 2.8, 1.2]],
      [366, [-8.9, -0.5, 1.68, -9.5, 2.7, 1.15]],
    ] },
  // S06: Pak Guru in classroom (brisk sweep + snap punch-in at f=428)
  { from: 367, whipIn: 4, whipDir: -1, whipOut: 4, whipDir: 1,
    roll: [[367, 0.06], [428, -0.09], [468, 0.04]],
    keys: [
      [367, [38.9, 1.3, 2.0, 40.0, 7.6, 1.4]],
      [414, [40.9, 1.6, 1.9, 40.1, 7.6, 1.4]],
      [428, [40.3, 2.7, 1.76, 40.15, 7.2, 1.46]],
      [468, [40.7, 2.1, 1.85, 40.1, 7.6, 1.4]],
    ] },
  // S07: Orange cat & fish bowl close-up (dramatic low snap at f=535..546)
  { from: 469, whipIn: 4, whipDir: 1, whipOut: 4, whipDir: -1,
    roll: [[469, -0.04], [546, 0.11], [578, -0.06]],
    keys: [
      [469, [-5.4, 0.35, 0.92, -5.7, 2.4, 0.46]],
      [535, [-5.75, 0.95, 0.72, -5.65, 2.38, 0.46]],
      [546, [-5.85, 1.18, 0.68, -5.6, 2.36, 0.48]],
      [578, [-6.0, 0.8, 0.78, -5.7, 2.4, 0.44]],
    ] },
  // S08: Embarrassed Bimo outside bakery (awkward tilt + pull-back)
  { from: 579, whipIn: 4, whipDir: -1,
    roll: [[579, -0.04], [653, -0.11], [713, -0.07]],
    keys: [
      [579, [-1.45, 1.9, 1.38, -1.05, 5.2, 1.0]],
      [653, [-0.95, 2.55, 1.28, -1.05, 5.2, 1.08]],
      [713, [-0.45, -0.25, 2.15, -0.8, 6.2, 1.1]],
    ] },
  // S09: Dramatic villain-style fast push-in ("Suatu hari, aku nekat.")
  { from: 714,
    roll: [[714, 0], [745, 0.12], [770, 0.14]],
    keys: [
      [714, [-1.05, 2.7, 1.25, -1.05, 5.4, 1.06]],
      [745, [-1.05, 3.65, 1.18, -1.05, 5.4, 1.09]],
      [770, [-1.05, 3.85, 1.16, -1.05, 5.4, 1.09]],
    ] },
  // S10: Inside bakery grab bread (cleanly past door threshold y=6.9 -> 7.85!)
  { from: 771,
    roll: [[771, -0.06], [802, 0.05], [834, 0.07]],
    keys: [
      [771, [-1.0, 6.9, 1.55, 0.35, 9.8, 1.05]],
      [834, [-0.82, 7.85, 1.46, 0.3, 9.8, 1.06]],
    ] },
  // S11: Wide town freeze reveal (sudden whip-jolt tilt)
  { from: 835,
    roll: [[835, -0.13], [860, 0.08], [916, -0.05]],
    keys: [
      [835, [-4.4, -1.3, 3.5, -0.8, 6.2, 1.1]],
      [862, [-3.0, 0.3, 2.5, -1.0, 6.4, 1.06]],
      [916, [-2.5, 0.85, 2.2, -1.0, 6.5, 1.05]],
    ] },
  // S12: Close-up on frozen bread in hand (frame loaf cleanly away from left edge!)
  { from: 917,
    roll: [[917, 0.09], [935, -0.07], [964, 0.04]],
    keys: [
      [917, [-1.65, 3.85, 1.25, -1.22, 6.5, 1.02]],
      [932, [-1.42, 4.35, 1.18, -1.28, 6.5, 1.04]],
      [964, [-1.45, 4.25, 1.18, -1.22, 6.5, 1.04]],
    ] },
  // S13: Stuck bakery door rattling (frantic alternating tilt matching rattle!)
  { from: 965,
    roll: [[965, -0.05], [976, 0.10], [986, -0.10], [996, 0.10], [1016, -0.04]],
    keys: [
      [965, [-2.15, 5.25, 1.45, -0.95, 7.6, 1.15]],
      [990, [-1.78, 5.75, 1.38, -0.95, 7.6, 1.12]],
      [1016, [-1.68, 5.55, 1.38, -0.95, 7.6, 1.12]],
    ] },
  // S14: Crowd snaps heads toward Bimo (strictly outside bakery wall y=7.73!)
  { from: 1017,
    roll: [[1017, -0.14], [1035, 0.09], [1075, 0.12]],
    keys: [
      [1017, [-1.55, 7.05, 1.72, 0.2, 2.2, 0.95]],
      [1045, [-1.45, 6.82, 1.66, 0.2, 2.2, 0.96]],
      [1075, [-1.38, 6.55, 1.6, 0.2, 2.2, 0.95]],
    ] },
  // S15: Faster, wider dramatic realization orbit + punch-in at f=1159
  { from: 1076,
    roll: [[1076, -0.07], [1159, 0.09], [1186, 0]],
    keys: [
      [1076, [-4.4, 2.4, 2.1, -1.05, 6.2, 1.05]],
      [1128, [0.0, 1.8, 1.55, -1.05, 6.2, 1.06]],
      [1159, [1.55, 2.95, 1.65, -1.05, 6.2, 1.12]],
      [1186, [3.0, 2.5, 2.0, -1.05, 6.2, 1.05]],
    ] },
  // S16: Intense low-angle push-in wind-up before shout
  { from: 1187,
    roll: [[1187, 0], [1245, -0.09], [1279, 0.11]],
    keys: [
      [1187, [-1.05, 3.1, 1.05, -1.05, 6.0, 1.08]],
      [1279, [-1.05, 4.1, 0.85, -1.05, 6.0, 1.22]],
    ] },
  // S17: Explosive "PRIKITIW!" snap pull-back
  { from: 1280,
    roll: [[1280, -0.12], [1294, 0.08], [1310, 0]],
    keys: [
      [1280, [-1.05, 2.3, 1.3, -1.05, 6.0, 1.1]],
      [1310, [-1.05, -2.2, 3.0, -0.8, 6.0, 1.15]],
    ] },
  // S18: Joyful wide sweeping arc as town unfreezes
  { from: 1311, whipOut: 4, whipDir: 1,
    roll: [[1311, 0.08], [1335, -0.08], [1358, 0.04]],
    keys: [
      [1311, [-4.0, -1.5, 2.65, -0.6, 5.8, 1.1]],
      [1358, [3.0, -0.7, 2.1, -0.6, 5.8, 1.05]],
    ] },
  // S19: Energetic bouncy backward tracking shot
  { from: 1359, whipIn: 4, whipDir: 1, whipOut: 4, whipDir: -1,
    roll: [[1359, -0.05], [1390, 0.06], [1423, -0.04]],
    keys: [
      [1359, [-1.25, 1.7, 1.48, -0.9, 5.6, 0.98]],
      [1423, [-0.45, 0.5, 1.38, -0.4, 4.4, 0.98]],
    ] },
  // S20: Full cast finale celebration (all 5 characters + cat framed wide & unobstructed!)
  { from: 1424, whipIn: 4, whipDir: -1,
    roll: [[1424, 0.06], [1482, -0.07], [1500, 0.05], [1520, 0]],
    keys: [
      [1424, [-0.15, -4.4, 2.15, -0.15, 5.1, 1.08]],
      [1482, [-0.15, -5.2, 2.28, -0.15, 5.1, 1.12]],
      [1520, [-0.15, -5.9, 2.48, -0.15, 5.1, 1.08]],
    ] },
]);
E.setBlur((f) => (cam.whipping(f) ? 14 : null));

// Precompute smooth head-turn factor during S14..S17 freeze
const lookFactorT = track([[1016, 0], [1024, 1], [1310, 1], [1320, 0]], 'linear');
const doorAngleT = track([
  [1, 0], [770, 0], [776, -1.75], [810, -1.75], [824, 0], // wide open for Bimo in S10
  [968, 0], [974, -0.09], [980, 0.04], [986, -0.10], [992, 0.03], [998, -0.08], [1006, 0], // rattle shut in S13!
  [1311, 0], [1334, -1.35], [1520, -1.35], // swing wide open when unfrozen!
], 'linear');

// Pre-seed crowd cheer when unfrozen
crowd.react(1312, 'cheer');

// ---------------------------------------------------------------- Per-frame Update
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function setFrame(f) {
  const frozen = f >= 835 && f < 1311;
  // Sky & light mood shift during town freeze
  if (f >= 835 && f < 1280) {
    sky.setTime('overcast');
    hemi.intensity = 0.55;
    sun.intensity = 1.15;
  } else {
    sky.setTime('day');
    hemi.intensity = 0.85;
    sun.intensity = 2.5;
  }

  // Characters
  bimo.apply(f, AV);
  sate.apply(f, AV);
  guru.apply(f, AV);
  baker.apply(f, AV);
  teman.apply(f, AV);

  // Sculpted orange cat position & meow animation
  const finale = f >= 1424;
  if (finale) {
    cat.pose({ at: [0.52, 4.15, 0], heading: 0, look: -0.05, turn: Math.sin(f * 0.14) * 0.2, blink: 0 });
    cat.setExpr('laugh');
  } else {
    const meowing = f >= 515 && f <= 565;
    cat.pose({ at: [-5.55, 2.35, 0], heading: -0.25, look: meowing ? -0.25 : 0.12, turn: 0.1 * Math.sin(f * 0.08), blink: (f % 90 > 85) ? 1 : 0 });
    cat.setExpr(meowing ? 'surprised' : 'smile');
  }

  // Handheld bread visibility & icy frost glow
  mBreadLoaf.visible = f >= 790;
  const frosty = f >= 917 && f < 1311;
  const frostAmt = frosty ? Math.min(1, (f - 917) / 8) : 0;
  for (const b of breadMats) {
    b.mat.color.copy(b.baseColor).lerp(FROST_COL, frostAmt * 0.85);
    if (b.mat.emissive) {
      b.mat.emissive.copy(b.baseEmissive).lerp(FROST_EMIT, frostAmt * 0.9);
      b.mat.emissiveIntensity = frostAmt * 0.85;
    }
  }

  // Bakery hinged door
  mBakeryDoor.rotation.z = at(doorAngleT, f);

  // Satay smoke pauses when frozen!
  updateSataySmoke(f < 835 ? f : f < 1311 ? 835 : f - 476);

  // Crowd freezes dead at f=835, EXCEPT necks turn toward Bimo at f=1017..1310!
  crowd.apply(f < 835 ? f : f < 1311 ? 835 : f - 476);
  const lk = at(lookFactorT, f);
  if (lk > 0.001) {
    const bx = pBimo.root.position.x, by = pBimo.root.position.y;
    for (const m of crowd.people) {
      const want = angDiff(m.base, headingTo(bx - m.pos[0], by - m.pos[1]));
      m.P.root.rotation.z = m.base + want * 0.55 * lk;
      m.P.neck.rotation.z = Math.max(-1.05, Math.min(1.05, want * 0.45)) * lk;
      if (f >= 1017 && f < 1311) AV.setExpr(m.P, EXPR.surprised);
    }
  }

  // Keep crowd fully visible for S01..S18 (including S14 head-turn!), clear the lane for S19 & S20 finale cast
  for (const m of crowd.people) {
    if (f >= 1424) {
      m.P.root.visible = false;
    } else if (f >= 1359) {
      m.P.root.visible = Math.abs(m.pos[0] + 0.5) > 2.0 || m.pos[1] > 6.2;
    } else {
      m.P.root.visible = true;
    }
  }

  // Keep Baker out of sight inside bakery during S14 crowd glance if desired, and keep town clean
  ripples.apply(f);
  cam(f);

  // ---------------------------------------------------------------- Dynamic FOV Punch & Deterministic Shake
  let mm = 36;
  if ((f >= 714 && f < 771) || (f >= 917 && f < 965)) mm = 42;
  else if (f >= 1187 && f < 1280) mm = 36 + 6 * Math.min(1, (f - 1187) / 80);
  else if (f >= 1280 && f <= 1308) mm = 28 + 8 * Math.min(1, (f - 1280) / 28);

  const beatFrames = [77, 125, 171, 216, 333, 428, 546, 1159, 1482];
  let beatPow = 0;
  for (const bf of beatFrames) {
    if (f >= bf && f < bf + 10) {
      const k = 1 - (f - bf) / 10;
      beatPow = Math.max(beatPow, k * k);
    }
  }
  mm -= 2.0 * beatPow;
  if (Math.abs(E.camera.fov - lensFov(mm)) > 0.01) {
    E.camera.fov = lensFov(mm);
    E.camera.updateProjectionMatrix();
  }

  let shake = beatPow * 0.018;
  // Freeze jolt (S11)
  if (f >= 835 && f < 848) shake = Math.max(shake, 0.045 * (1 - (f - 835) / 13));
  // Door rattle (S13)
  if (f >= 970 && f < 1005) shake = Math.max(shake, 0.026 * (0.6 + 0.4 * Math.sin(f * 1.1)));
  // Massive "PRIKITIW!" quake (S17)
  if (f >= 1280 && f < 1306) shake = Math.max(shake, 0.055 * (1 - (f - 1280) / 26));
  // Light lively handheld sway during montage & upbeat beats
  const montage = (f >= 108 && f < 579) || (f >= 1311 && f < 1424);
  const sx = (montage ? 0.004 * Math.sin(f * 0.21) : 0) + shake * Math.sin(f * 3.7);
  const sy = (montage ? 0.004 * Math.cos(f * 0.17) : 0) + shake * Math.cos(f * 5.3);
  const sz = (montage ? 0.003 * Math.sin(f * 0.13) : 0) + shake * 0.85 * Math.sin(f * 4.3);
  if (sx || sy || sz) {
    E.camera.rotateX(sx);
    E.camera.rotateY(sy);
    E.camera.rotateZ(sz);
    E.camera.updateMatrixWorld(true);
  }
}

// ---------------------------------------------------------------- Expressive 2D-Projected Comic Overlays
const NOTE_COLORS = ['#FFDE3A', '#FF4D79', '#38D6FF', '#58F07A', '#B266FF', '#FF8A2B'];
const CONFETTI_COLORS = ['#FFDE3A', '#FF4D79', '#38D6FF', '#58F07A', '#FF8A2B', '#FFFFFF', '#B266FF'];
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const _tmpV = new THREE.Vector3();
function projWorld(v, W, H) {
  _tmpV.copy(v).project(E.camera);
  if (_tmpV.z < -1 || _tmpV.z > 1) return null;
  return { x: (_tmpV.x * 0.5 + 0.5) * W, y: (1 - (_tmpV.y * 0.5 + 0.5)) * H };
}
function projSet(x, y, z, W, H) {
  return projWorld(b2t(x, y, z), W, H);
}

function drawNote(ctx, x, y, size, kind, color, rot, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const strokeW = Math.max(2.5, size * 0.082);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = strokeW;

  if (kind === 0) {
    // Single eighth note (♪)
    ctx.beginPath();
    ctx.ellipse(-size * 0.14, size * 0.3, size * 0.24, size * 0.17, -0.35, 0, PI * 2);
    ctx.fill();
    ctx.stroke();

    // Stem
    ctx.beginPath();
    ctx.moveTo(size * 0.06, size * 0.24);
    ctx.lineTo(size * 0.06, -size * 0.44);
    ctx.stroke();

    // Flag
    ctx.beginPath();
    ctx.moveTo(size * 0.06, -size * 0.44);
    ctx.bezierCurveTo(size * 0.48, -size * 0.36, size * 0.52, -size * 0.02, size * 0.22, size * 0.08);
    ctx.bezierCurveTo(size * 0.36, -size * 0.06, size * 0.32, -size * 0.22, size * 0.06, -size * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gloss highlight
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.ellipse(-size * 0.21, size * 0.24, size * 0.08, size * 0.045, -0.35, 0, PI * 2);
    ctx.fill();
  } else {
    // Beamed double eighth note (♫)
    const drawHead = (cx, cy) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(cx, cy, size * 0.2, size * 0.145, -0.35, 0, PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(cx - size * 0.06, cy - size * 0.05, size * 0.065, size * 0.036, -0.35, 0, PI * 2);
      ctx.fill();
    };
    drawHead(-size * 0.28, size * 0.32);
    drawHead(size * 0.2, size * 0.22);

    ctx.strokeStyle = '#1E1612';
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(-size * 0.12, size * 0.27);
    ctx.lineTo(-size * 0.12, -size * 0.34);
    ctx.moveTo(size * 0.36, size * 0.17);
    ctx.lineTo(size * 0.36, -size * 0.44);
    ctx.stroke();

    // Beam
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-size * 0.14, -size * 0.34);
    ctx.lineTo(size * 0.38, -size * 0.44);
    ctx.lineTo(size * 0.38, -size * 0.25);
    ctx.lineTo(-size * 0.14, -size * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawComicBurst(ctx, x, y, r, color, rot, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  const spikes = 14;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i * PI) / spikes;
    const rad = i % 2 === 0 ? r : r * 0.62;
    const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = 5;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawExclam(ctx, x, y, size, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = '#FF3B30';
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = Math.max(5, size * 0.12);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-size * 0.18, -size * 0.55);
  ctx.lineTo(size * 0.18, -size * 0.55);
  ctx.lineTo(size * 0.09, size * 0.12);
  ctx.lineTo(-size * 0.09, size * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, size * 0.36, size * 0.13, 0, PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(-size * 0.06, -size * 0.34, size * 0.045, size * 0.14, 0, 0, PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawQuestion(ctx, x, y, size, rot, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = `900 ${Math.round(size)}px Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(6, size * 0.16);
  ctx.strokeStyle = '#1E1612';
  ctx.fillStyle = '#FFDE3A';
  ctx.lineJoin = 'round';
  ctx.strokeText('?', 0, 0);
  ctx.fillText('?', 0, 0);
  ctx.restore();
}

function drawSweatDrop(ctx, x, y, size, rot, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.55);
  ctx.bezierCurveTo(size * 0.42, -size * 0.05, size * 0.42, size * 0.48, 0, size * 0.48);
  ctx.bezierCurveTo(-size * 0.42, size * 0.48, -size * 0.42, -size * 0.05, 0, -size * 0.55);
  ctx.closePath();
  ctx.fillStyle = '#62DBFF';
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = Math.max(4, size * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(-size * 0.11, size * 0.12, size * 0.07, size * 0.14, -0.25, 0, PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLightbulb(ctx, x, y, size, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  // Rays
  ctx.strokeStyle = '#FFE44D';
  ctx.lineWidth = Math.max(5, size * 0.1);
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const a = -PI * 0.92 + (i * PI * 0.84) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * size * 0.56, Math.sin(a) * size * 0.56 - size * 0.1);
    ctx.lineTo(Math.cos(a) * size * 0.82, Math.sin(a) * size * 0.82 - size * 0.1);
    ctx.stroke();
  }
  // Bulb
  ctx.fillStyle = '#FFF066';
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = Math.max(5, size * 0.1);
  ctx.beginPath();
  ctx.arc(0, -size * 0.12, size * 0.36, 0, PI * 2);
  ctx.fill();
  ctx.stroke();
  // Base
  ctx.fillStyle = '#B8C0CC';
  ctx.beginPath();
  ctx.roundRect(-size * 0.18, size * 0.18, size * 0.36, size * 0.24, size * 0.08);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(-size * 0.14, -size * 0.24, size * 0.08, size * 0.12, 0.4, 0, PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSnowflake(ctx, x, y, size, rot, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.strokeStyle = '#E8FBFF';
  ctx.lineWidth = Math.max(3, size * 0.12);
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -size * 0.5);
    ctx.moveTo(0, -size * 0.28);
    ctx.lineTo(-size * 0.16, -size * 0.4);
    ctx.moveTo(0, -size * 0.28);
    ctx.lineTo(size * 0.16, -size * 0.4);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeart(ctx, x, y, size, color, rot, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.beginPath();
  ctx.moveTo(0, size * 0.36);
  ctx.bezierCurveTo(-size * 0.52, -size * 0.02, -size * 0.46, -size * 0.46, 0, -size * 0.18);
  ctx.bezierCurveTo(size * 0.46, -size * 0.46, size * 0.52, -size * 0.02, 0, size * 0.36);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = Math.max(4, size * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSparkle(ctx, x, y, size, color, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#1E1612';
  ctx.lineWidth = Math.max(2, size * 0.08);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * PI) / 4;
    const r = i % 2 === 0 ? size * 0.5 : size * 0.14;
    const px = Math.cos(a) * r, py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSpeedLines(ctx, W, H, f, intensity, color = '#FFFFFF') {
  if (intensity <= 0.01) return;
  const cx = W * 0.5, cy = H * 0.42;
  const outer = Math.hypot(W, H) * 0.72;
  const lines = 28;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = clamp(intensity, 0, 1) * 0.78;
  for (let i = 0; i < lines; i++) {
    const a = (i / lines) * PI * 2 + (hash(i + Math.floor(f / 2) * 31) - 0.5) * 0.14;
    const inner = 320 + hash(i * 7 + Math.floor(f / 2) * 13) * 260;
    ctx.lineWidth = 4 + hash(i * 11 + Math.floor(f / 3)) * 10;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function drawNoteBurst(ctx, origin, f, f0, { count = 6, dur = 28, spread = 290, rise = 240, size = 76, colors = NOTE_COLORS, seed = 1, maxY = 1090, wobbly = false } = {}) {
  if (!origin || f < f0 || f > f0 + dur) return;
  const t = (f - f0) / dur;
  const pop = t < 0.18 ? 0.55 + (t / 0.18) * 0.65 : Math.max(0.75, 1.2 - (t - 0.18) * 0.45);
  const fade = t < 0.68 ? 1 : (1 - t) / 0.32;
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0 : (i / (count - 1)) * 2 - 1; // -1 .. +1 evenly spaced
    const ang = -PI * 0.5 + frac * 1.15 + (hash(seed + i * 3.1) - 0.5) * 0.16;
    const ring = i % 2 === 0 ? 0.82 : 1.18;
    const dist = spread * ring * (0.46 + 0.54 * Math.pow(t, 0.55));
    const wob = wobbly ? Math.sin(t * 14 + i) * 20 : Math.sin(t * 7 + i * 1.9) * 10;
    const nx = clamp(origin.x + Math.cos(ang) * dist + wob, 65, 1015);
    const ny = clamp(origin.y + Math.sin(ang) * dist * 0.68 - rise * (0.28 + 0.72 * t), 75, maxY);
    const nsize = size * (0.85 + hash(seed + i * 5.3) * 0.32) * pop;
    const rot = Math.sin(t * 6 + i * 2.1) * (wobbly ? 0.45 : 0.24) + (hash(seed + i * 2.7) - 0.5) * 0.25;
    drawNote(ctx, nx, ny, nsize, (i + seed) % 2, colors[i % colors.length], rot, fade);
  }
}

function drawConfetti(ctx, W, H, f, f0, f1, count = 42, seed = 9) {
  if (f < f0 || f > f1) return;
  const age = f - f0;
  for (let i = 0; i < count; i++) {
    const spd = 9 + hash(seed + i * 3.7) * 14;
    const x0 = hash(seed + i * 11.3) * W;
    const y0 = -60 - hash(seed + i * 5.9) * 500;
    const x = x0 + Math.sin(age * 0.08 + i * 1.7) * 42;
    const y = y0 + age * spd;
    if (y < -40 || y > 1110) continue;
    const cw = 18 + hash(seed + i * 2.3) * 16;
    const ch = cw * (0.45 + hash(seed + i * 4.1) * 0.35);
    const rot = age * (0.08 + hash(seed + i * 6.7) * 0.14) + i;
    const fade = f > f1 - 12 ? (f1 - f) / 12 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = clamp(fade, 0, 1);
    ctx.fillStyle = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    ctx.strokeStyle = '#1E1612';
    ctx.lineWidth = 3;
    ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
    ctx.strokeRect(-cw / 2, -ch / 2, cw, ch);
    ctx.restore();
  }
}

const headPos = (av, zOff) => {
  const p = av.root.position;
  return [p.x, p.y, p.z + zOff];
};

E.overlay((ctx, f, W, H) => {
  // Subtle icy freeze vignette during S11..S15 freeze
  if (f >= 835 && f < 1280) {
    const inK = clamp((f - 835) / 10, 0, 1);
    const g = ctx.createRadialGradient(W * 0.5, H * 0.45, W * 0.25, W * 0.5, H * 0.45, H * 0.65);
    g.addColorStop(0, 'rgba(130, 220, 255, 0)');
    g.addColorStop(1, `rgba(70, 185, 255, ${(0.28 * inK).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // --- Speed lines for high-energy moments ---
  if (f >= 735 && f < 771) {
    drawSpeedLines(ctx, W, H, f, clamp((f - 735) / 8, 0, 1) * 0.65, '#FFE066');
  }
  if (f >= 1018 && f < 1075) {
    drawSpeedLines(ctx, W, H, f, clamp((f - 1018) / 6, 0, 1) * 0.72, '#FF5C52');
  }
  if (f >= 1215 && f < 1280) {
    drawSpeedLines(ctx, W, H, f, 0.35 + 0.55 * ((f - 1215) / 65), '#FFFFFF');
  }
  if (f >= 1280 && f < 1308) {
    drawSpeedLines(ctx, W, H, f, 1 - (f - 1280) / 28, '#FFF066');
  }

  // --- All 11 "PRIKITIW!" musical note bursts anchored to live speaker heads ---
  // 1. S01 (f=77) Bimo intro
  drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.55), W, H), f, 77, { count: 6, dur: 28, spread: 250, rise: 210, size: 68, seed: 11 });
  // 2. S02 (f=125) Bimo dining
  drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.28), W, H), f, 125, { count: 6, dur: 28, spread: 230, rise: 190, size: 68, seed: 22 });
  // 3. S03 (f=171) Bimo & TemanMain park
  drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.52), W, H), f, 171, { count: 4, dur: 26, spread: 190, rise: 210, size: 66, seed: 33 });
  drawNoteBurst(ctx, projSet(...headPos(pTeman, 1.5), W, H), f, 171, { count: 4, dur: 26, spread: 190, rise: 210, size: 66, seed: 39 });
  // 4. S04 (f=216) Bimo walking
  drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.52), W, H), f, 216, { count: 6, dur: 28, spread: 230, rise: 200, size: 66, seed: 44 });
  // 5. S05 (f=333) TukangSate grilling
  drawNoteBurst(ctx, projSet(...headPos(pSate, 1.8), W, H), f, 333, { count: 7, dur: 30, spread: 260, rise: 220, size: 70, seed: 55 });
  // 6. S06 (f=428) PakGuru classroom
  drawNoteBurst(ctx, projSet(...headPos(pGuru, 1.8), W, H), f, 428, { count: 7, dur: 30, spread: 260, rise: 210, size: 70, seed: 66 });
  // 7. S07 (f=546) Orange cat meow + cute pink heart
  const catHead = projSet(-5.55, 2.35, 0.72, W, H);
  drawNoteBurst(ctx, catHead, f, 546, { count: 6, dur: 30, spread: 240, rise: 220, size: 66, seed: 77 });
  if (catHead && f >= 546 && f <= 576) {
    const t = (f - 546) / 30;
    drawHeart(ctx, clamp(catHead.x + 115, 70, W - 70), clamp(catHead.y - 70 - t * 130, 80, 1060), 68 * (0.8 + 0.35 * Math.sin(t * PI)), '#FF5D9E', 0.2, t < 0.7 ? 1 : (1 - t) / 0.3);
  }
  // 8. S08 (f=653) Bimo shy (small wobbly cool blue/purple notes)
  drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.48), W, H), f, 653, {
    count: 4, dur: 30, spread: 210, rise: 150, size: 58, colors: ['#7AA8FF', '#B266FF', '#99D8FF', '#8F8BFF'], seed: 88, wobbly: true,
  });
  // 9. S15 (f=1159) Bimo realization (golden notes fanned wide around lightbulb)
  drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.62), W, H), f, 1159, {
    count: 7, dur: 28, spread: 340, rise: 185, size: 70, colors: ['#FFDE3A', '#FFF4A3', '#FF9F2E', '#FFE66D'], seed: 99,
  });
  // 10. S17 (f=1280) MASSIVE "PRIKITIW!" shout: starburst above head + 16 wide rainbow notes!
  if (f >= 1280 && f < 1312) {
    const pShout = projSet(...headPos(pBimo, 1.6), W, H) || { x: W * 0.5, y: H * 0.42 };
    const t = (f - 1280) / 32;
    drawComicBurst(ctx, clamp(pShout.x, 220, W - 220), clamp(pShout.y - 165, 220, 760), 150 + t * 125, '#FFF066', t * 0.5, (1 - t) * 0.85);
    drawNoteBurst(ctx, { x: pShout.x, y: pShout.y - 70 }, f, 1280, { count: 16, dur: 32, spread: 490, rise: 260, size: 84, seed: 128 });
  }
  // 11. S20 (f=1482) Finale: notes fanning above all 5 cast + cat (cat notes clear Sate's face!)
  if (f >= 1482 && f <= 1520) {
    drawNoteBurst(ctx, projSet(...headPos(pBimo, 1.6), W, H), f, 1482, { count: 4, dur: 36, spread: 240, rise: 250, size: 62, seed: 141 });
    drawNoteBurst(ctx, projSet(...headPos(pTeman, 1.6), W, H), f, 1482, { count: 4, dur: 36, spread: 220, rise: 230, size: 58, seed: 142 });
    drawNoteBurst(ctx, projSet(...headPos(pSate, 1.9), W, H), f, 1482, { count: 4, dur: 36, spread: 230, rise: 250, size: 60, seed: 143 });
    drawNoteBurst(ctx, projSet(...headPos(pGuru, 1.9), W, H), f, 1482, { count: 4, dur: 36, spread: 220, rise: 230, size: 58, seed: 144 });
    drawNoteBurst(ctx, projSet(...headPos(pBaker, 1.9), W, H), f, 1482, { count: 4, dur: 36, spread: 220, rise: 230, size: 58, seed: 145 });
    drawNoteBurst(ctx, projSet(0.52, 4.15, 1.15, W, H), f, 1482, { count: 3, dur: 36, spread: 220, rise: 320, size: 50, seed: 146 });
  }

  // --- Extra Comedic FX ---
  // S08 (585..710): sweat drop on temple + floating '?' near Bimo
  if (f >= 585 && f <= 710) {
    const bp = projSet(...headPos(pBimo, 1.18), W, H);
    if (bp) {
      const cyc = ((f - 585) % 40) / 40;
      drawSweatDrop(ctx, clamp(bp.x + 110, 60, W - 60), clamp(bp.y - 10 + cyc * 48, 80, 1060), 46, 0.15, Math.sin(cyc * PI));
      drawQuestion(ctx, clamp(bp.x - 135, 70, W - 70), clamp(bp.y - 180 + Math.sin(f * 0.18) * 14, 90, 1040), 92, -0.18 + Math.sin(f * 0.15) * 0.12, 0.96);
    }
  }

  // S12 (918..964): icy snowflakes + sparkles around frozen bread + sweat drop on temple
  if (f >= 918 && f <= 964) {
    const wp = mBreadLoaf.visible ? projWorld(mBreadLoaf.getWorldPosition(new THREE.Vector3()), W, H) : projSet(...headPos(pBimo, 1.0), W, H);
    if (wp) {
      const t = (f - 918) / 46;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * PI * 2 + t * 1.6;
        const r = 95 + 55 * Math.sin(t * PI) + (i % 2) * 35;
        drawSnowflake(ctx, clamp(wp.x + Math.cos(a) * r, 60, W - 60), clamp(wp.y + Math.sin(a) * r * 0.85, 80, 1070), 52 + (i % 2) * 14, t * 2.5 + i, 0.95);
      }
      drawSparkle(ctx, clamp(wp.x + 120, 60, W - 60), clamp(wp.y - 95, 80, 1050), 46, '#CCF6FF', 0.5 + 0.5 * Math.sin(f * 0.5));
      drawSparkle(ctx, clamp(wp.x - 110, 60, W - 60), clamp(wp.y + 40, 80, 1050), 40, '#FFFFFF', 0.5 + 0.5 * Math.cos(f * 0.55));
    }
    const bp = projSet(...headPos(pBimo, 1.22), W, H);
    if (bp) {
      const cyc = ((f - 918) % 24) / 24;
      drawSweatDrop(ctx, clamp(bp.x + 150, 60, W - 60), clamp(bp.y - 25 + cyc * 48, 80, 1060), 48, 0.18, 0.95);
    }
  }

  // S13 (970..1014): panic sweat drops + rattle motion arcs at stuck bakery door
  if (f >= 970 && f <= 1014) {
    const bp = projSet(...headPos(pBimo, 1.18), W, H);
    if (bp) {
      const c1 = ((f - 970) % 18) / 18;
      drawSweatDrop(ctx, clamp(bp.x + 115, 60, W - 60), clamp(bp.y - 45 + c1 * 50, 80, 1060), 46, 0.25, 0.95);
      drawSweatDrop(ctx, clamp(bp.x - 115, 60, W - 60), clamp(bp.y - 30 + ((c1 + 0.5) % 1) * 48, 80, 1060), 38, -0.25, 0.9);
    }
    const dp = projSet(-1.05, 7.65, 1.35, W, H);
    if (dp) {
      const pulse = Math.sin(f * 1.4) * 14;
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(dp.x - 135 - pulse, dp.y, 44, PI * 0.72, PI * 1.28);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(dp.x + 135 + pulse, dp.y, 44, -PI * 0.28, PI * 0.28);
      ctx.stroke();
      ctx.restore();
    }
  }

  // S14 (1018..1074): giant red '!' pop-ups above several crowd members
  if (f >= 1018 && f <= 1074) {
    const pop = f < 1025 ? 0.4 + ((f - 1018) / 7) * 0.85 : 1.0 + 0.08 * Math.sin(f * 0.7);
    let shown = 0;
    for (let i = 0; i < crowd.people.length && shown < 5; i++) {
      const m = crowd.people[i];
      if (!m.P.root.visible) continue;
      const p = projSet(m.pos[0], m.pos[1], 1.85, W, H);
      if (!p || p.x < 70 || p.x > W - 70 || p.y < 110 || p.y > 1040) continue;
      drawExclam(ctx, p.x, p.y - 36, 94 * pop, 1);
      shown++;
    }
  }

  // S15 (1135..1186): glowing golden lightbulb + sparkles above Bimo on realization
  if (f >= 1135 && f <= 1186) {
    const bp = projSet(...headPos(pBimo, 1.72), W, H);
    if (bp) {
      const t = clamp((f - 1135) / 8, 0, 1);
      const bob = Math.sin(f * 0.22) * 10;
      const bx = clamp(bp.x, 120, W - 120);
      const by = clamp(bp.y - 135 + bob, 130, 960);
      drawLightbulb(ctx, bx, by, 108 * (0.5 + 0.55 * t), 1);
      drawSparkle(ctx, bx + 98, by - 45, 42, '#FFF066', 0.6 + 0.4 * Math.sin(f * 0.45));
      drawSparkle(ctx, bx - 95, by - 30, 36, '#FFFFFF', 0.6 + 0.4 * Math.cos(f * 0.5));
    }
  }

  // S18 (1312..1358) & S20 (1424..1520): joyful confetti shower!
  drawConfetti(ctx, W, H, f, 1312, 1358, 44, 18);
  drawConfetti(ctx, W, H, f, 1424, 1520, 56, 20);
});

const cine = createCinematic(E, { sky, avatars: [pBimo.root, pSate.root, pGuru.root, pBaker.root, pTeman.root] });

E.start({
  first: 1, last: 1520, label: 'Kota Prikitiw', setFrame,
  extra: { cineInfo: () => cine.info() },
});

// Optional fast single-load QA still capture (?qa=40,125,175,...) -> frames/f_NNNN.png
const qaList = new URLSearchParams(location.search).get('qa');
if (qaList) {
  (async () => {
    await E.ready;
    for (const s of qaList.split(',')) {
      const f = Number(s);
      if (!f) continue;
      window.mp.setFrame(f);
      await window.mp.saveStill(f);
    }
    await fetch('/done', { method: 'POST', body: JSON.stringify({ qa: 'ok' }) });
  })();
}
