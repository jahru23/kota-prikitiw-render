// lineup.js: cast check for "Kota Prikitiw" (5 original avatars + sculpted orange cat).
// Open http://localhost:8800/three/?scene=lineup.js&f=1
import { createEngine, PI } from './lib/engine.js';
import { createKit } from './lib/kit.js';
import { createAvatarKit, EXPR } from './lib/avatar.js';
import { createCreature } from './lib/creature.js';
import { actor } from './lib/anim.js';
import * as CT from './lib/codetex.js';
import { createCinematic } from './lib/cinematic.js';

const E = createEngine({ width: 1920, height: 1080, lens: 50, sky: '#A9D9FF' });
const { mat, box } = createKit(E);
const AV = createAvatarKit(E);

box('floor', [12, 6, 0.1], [0, 1, -0.05], mat('cobble', { map: 'textures/sidewalk_cobble.png', tile: 0.65 }), 0);
box('wall', [12, 0.1, 4], [0, 2.5, 2], mat('brick', { map: 'textures/wall_cream_brick.png', tile: 0.6 }), 0);

const CAST = [
  {
    name: 'Bimo', skin: '#E5B088', scale: 0.92,
    face: { eyes: 'wide', eyeSize: 1.05, brows: 'normal', freckles: true, blush: true },
    hair: { color: '#3B2316', back: 'short', sides: 'short', fringe: 'curtain', top: 'quiff', seed: 21 },
    outfit: {
      front: 'textures/bimo_front.png',
      back: CT.hoodieBack({ color: '#E8B23A' }),
      sleeve: CT.sleeve({ color: '#E8B23A' }),
      leg: 'textures/bimo_leg.png',
    },
  },
  {
    name: 'TukangSate', skin: '#C98E64', scale: 1.15,
    face: { eyes: 'oval', brows: 'thick', mustache: 'handlebar' },
    hair: { color: '#1E1612', back: 'short', sides: 'short', fringe: 'side', part: 1, top: 'flat', seed: 32 },
    outfit: {
      front: 'textures/tukangsate_front.png',
      back: CT.tshirt({ color: '#C83B32', graphic: 'none' }),
      sleeve: CT.sleeve({ color: '#C83B32' }),
      leg: 'textures/tukangsate_leg.png',
    },
  },
  {
    name: 'PakGuru', skin: '#D49A6A', scale: 1.14,
    face: { eyes: 'oval', brows: 'normal', glasses: 'square', mustache: 'thin' },
    hair: { color: '#261C16', back: 'short', sides: 'short', fringe: 'side', part: -1, top: 'flat', seed: 44 },
    outfit: {
      front: 'textures/guru_front.png',
      back: CT.tshirt({ color: '#A67542', graphic: 'none' }),
      sleeve: CT.sleeve({ color: '#A67542' }),
      leg: 'textures/guru_leg.png',
    },
  },
  {
    name: 'Baker', skin: '#E0A982', scale: 1.13,
    face: { eyes: 'round', brows: 'thick', blush: true, mustache: 'thin' },
    hair: { color: '#5E3822', back: 'short', sides: 'short', fringe: 'side', part: 1, top: 'quiff', seed: 55 },
    outfit: {
      front: 'textures/baker_front.png',
      back: CT.tshirt({ color: '#8A2824', graphic: 'none' }),
      sleeve: CT.sleeve({ color: '#F2EAD9' }),
      leg: CT.jeansSneakers({ denim: '#3A322D', shoe: '#5A3A28', stripe: '#D6B88A' }),
    },
  },
  {
    name: 'TemanMain', skin: '#D69C72', scale: 0.90,
    face: { eyes: 'wide', eyeSize: 1.0, brows: 'normal', blush: true },
    hair: { color: '#241812', back: 'short', sides: 'short', fringe: 'none', top: 'curly', volume: 1.05, count: 28, seed: 67 },
    outfit: {
      front: 'textures/teman_front.png',
      back: CT.tshirt({ color: '#78CFB8', graphic: 'none' }),
      sleeve: CT.sleeve({ color: '#78CFB8' }),
      leg: CT.jeansSneakers({ denim: '#385C8A', shoe: '#FFFFFF', stripe: '#F5C438' }),
    },
  },
];

const actors = CAST.map((c, i) => {
  const P = AV.buildAvatar(c.name, { ...c, faces: CT.faceSheet(c.face) });
  const x = (i - (CAST.length - 1) / 2) * 1.18 - 0.35;
  return actor(P).loc(1, [x, 0, 0]).rot(1, [0, 0, 0]).rot(120, [0, 0, 2 * PI]).expr(1, EXPR.smile)
    .pose(1, { armL: [0, 0, -0.08], armR: [0, 0, 0.08] });
});
for (const a of actors) a.build().rot.mode = 'linear';

// Sculpted orange cat beside TemanMain
const cat = createCreature(E, {
  at: [3.2, -0.1, 0], scale: 0.34, color: '#F28E36', muzzle: '#FCE5C8', belly: '#FCE5C8',
  fur: { length: 0.04, density: 58, layers: 10 },
  body: { w: 0.56, d: 0.62, h: 0.68 }, head: { r: 0.46, wide: 1.12, z: 0.24 }, snout: 0.85,
  eyes: { count: 2, size: 1.05, gap: 0.19, iris: '#4EC259', pupil: 'slit', glow: 0.05 },
  mouth: { teeth: 'small' }, horns: false, ears: 'pointy', tail: { length: 1.3 },
  arms: { length: 0.72, thick: 0.85 }, shadows: true,
});

E.lights.hemi('#B8DEFF', '#D5C7B2', 0.85);
E.lights.sun({ target: [0, 0.5, 1], intensity: 2.6, size: 7 });
E.lights.area([0, -4.5, 2.6], [0, 0.5, 1], 1.7, 10, 5, [1, 0.98, 0.95]);

function setFrame(f) {
  for (const a of actors) a.apply(f, AV);
  cat.pose({ look: 0.05, turn: Math.sin(f * 0.08) * 0.2, blink: 0 });
  E.aim([0.2, -6.8, 1.25], [0.2, 0.2, 0.7]);
}
createCinematic(E);
E.start({
  first: 1, last: 120, label: 'Kota Prikitiw — Lineup', setFrame,
  extra: { portrait: (i, expr) => { setFrame(1); if (expr !== undefined) AV.setExpr(actors[i].P, expr); AV.portrait(actors[i].P); } },
});
