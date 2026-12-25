// town.js: a 12 s demo of the "In this town..." format's visual grammar (references/animation.md):
//   1 establishing aerial that cranes down into the street      4 low angle: the whole crowd turns, then jumps
//   2 push-in on the town's rule poster, whip pan out           5 close-up reaction, slow push-in
//   3 whip pan in, tracking backward in front of the hero       6 wide: the crowd cheers, end card pops in
// Open /three/player.html?scene=town.js (or /three/?scene=town.js&f=150). Everything is drawn in code.
import { createEngine, PI } from './lib/engine.js';
import { createKit } from './lib/kit.js';
import { createAvatarKit, EXPR } from './lib/avatar.js';
import { actor, cameraCuts } from './lib/anim.js';
import { createCrowd, clearPath } from './lib/crowd.js';
import { createBuildings } from './lib/buildings.js';
import { createSky } from './lib/sky.js';
import { createCinematic } from './lib/cinematic.js';
import * as CT from './lib/codetex.js';

const E = createEngine({ sky: '#9FD3FF' });
const sky = createSky(E, { time: 'day', seed: 2 });        // never a flat sky: gradient + drifting clouds
const { mat, box, panel } = createKit(E);
const AV = createAvatarKit(E);

// ---------------------------------------------------------------- the town square
box('ground', [30, 30, 0.2], [0, 6, -0.1], mat('paving', { map: CT.tiles({ base: '#D8CDBA', grout: '#B9AC97', n: 4 }), tile: 0.6 }), 0);
box('street', [30, 3.2, 0.02], [0, -1.2, 0.01], mat('asphalt', { color: '#5E6068', rough: 0.95 }), 0);
// buildings round the square: mixed roofs, a cafe with an awning, front-yard props (lib/buildings.js)
const B = createBuildings(E);
B.house({ at: [-6.5, 8, 0], floors: 2, walls: 'brick', wall: '#B5654A', roof: 'gable', ridge: 'x', roofColor: '#5B6B7A', chimney: true,
          windows: { x: [-1.1, 1.1], box: '#7A4A2A' } });
B.house({ at: [-2.2, 8.5, 0], floors: 1, walls: 'siding', wall: '#F4E1C1', roof: 'gable', ridge: 'y', pitch: 1.0, roofColor: '#B6452C',
          door: { x: 0.7, color: '#2F6FB0' }, windows: { x: [-0.8] }, porch: { depth: 1.0, w: 1.8 } });
B.house({ at: [2.2, 8.2, 0], floors: 2, walls: 'plain', wall: '#F2C14E', roof: 'flat', base: 0.1, shopfront: {},
          awning: { colors: ['#D7263D', '#FFFFFF'] }, sign: CT.sign({ number: '', text: 'CAFE', icon: 'none', bg: '#FFF6DF', ink: '#5A2E12' }),
          signW: 1.8, signH: 0.55 });
B.house({ at: [6.4, 7.8, 0], floors: 1, walls: 'stucco', wall: '#9CC7E8', roof: 'hip', roofColor: '#3E464F', steps: 2 });
B.house({ at: [-9.5, 4, 0], rot: -PI / 2, floors: 2, walls: 'siding', wall: '#B8D8B0', roof: 'gable', ridge: 'y', roofColor: '#7A4A2A' });
B.house({ at: [9.5, 4.5, 0], rot: PI / 2, floors: 1, walls: 'plain', wall: '#E7B7C8', roof: 'gable', ridge: 'x', roofLook: 'tiles',
          roofColor: '#C4622D', chimney: true });
B.dress({ area: [-8.5, 6.0, 8.5, 6.5], items: { bush: 6, pot: 3, bin: 1, bench: 1 }, seed: 3, minGap: 0.8,
          avoid: [[-6.5, 6.1, 0.8], [-1.5, 6.4, 1.0], [2.2, 6.4, 1.2], [6.4, 6.0, 0.8]] });
B.dress({ area: [-12, 10.5, 12, 13], items: { tree: 6, pine: 3 }, seed: 8, minGap: 1.8 });
for (const x of [-4.2, 4.2]) {                                          // lamp posts
  box('post' + x, [0.12, 0.12, 3.2], [x, 0.6, 1.6], mat('iron', { color: '#2F3440', rough: 0.5 }), 0.02);
  box('lamp' + x, [0.4, 0.4, 0.4], [x, 0.6, 3.3], mat('lamp', { color: '#FFE7A8', rough: 0.6, emit: 1.2 }), 0.05);
}
// the town's rule, as a numbered poster on a board in the square
box('board', [1.7, 0.12, 2.3], [-0.2, 3.4, 1.85], mat('boardwood', { map: CT.woodPlanks(), tile: 1.2 }), 0.03);
box('boardleg', [0.12, 0.12, 0.9], [-0.2, 3.45, 0.45], mat('boardwood2', { color: '#7A5230' }), 0.01);
panel('rule', CT.sign({ number: '1', text: 'NO\nRUNNING', icon: 'run', ban: true }), [1.3, 1.95], [-0.2, 3.33, 1.9]);

// ---------------------------------------------------------------- cast
const HERO = AV.buildAvatar('Max', {
  outfit: { front: CT.hoodieFront({ badge: 'bolt', badgeColor: '#C9480E' }), back: CT.hoodieBack(), sleeve: CT.sleeve(), leg: CT.jeansSneakers() },
  faces: CT.faceSheet(), skin: '#E8B48C', hair: '#4A2E1C', hairStyle: 'messy', scale: 0.92,
});
const crowd = createCrowd(E, AV, { count: 26, area: [-5.5, 1.0, 5.5, 6.5], seed: 11, minGap: 0.75,   // a busy square
  avoid: [...clearPath([[-3.0, 5.6], [0, -0.6]], 1.0),                 // the hero's run
          ...clearPath([[-2.6, 3.4], [0.1, -2.6]], 0.9),               // the tracking camera
          [-0.2, 3.4, 1.0], [1.6, -4.4, 1.0]] });                      // the poster board, the low-angle camera
crowd.react(222, 'look', { at: [0, -0.6] });
crowd.react(244, 'jump');
crowd.react(326, 'cheer');

const A = actor(HERO).expr(1, EXPR.smile);
A.loc(1, [0, -0.6, 0]).rot(1, [0, 0, 0]).pose(1);
A.walk(136, 215, [-3.0, 5.6], [0, -0.6], { step: 4, amp: 0.8 });        // runs toward the camera: breaks the rule
A.pose(216).rot(216, [0, 0, 0]).loc(216, [0, -0.6, 0]);
A.expr(250, EXPR.scared).expr(300, EXPR.surprised).expr(330, EXPR.laugh);
A.pose(330, { armL: [-2.9, 0, -0.4], armR: [-2.9, 0, 0.4] }).pose(345, { armL: [-2.6, 0, -0.5], armR: [-2.9, 0, 0.4] });

// ---------------------------------------------------------------- light
E.lights.hemi('#9FD3FF', '#E8E2D6', 0.75);
E.lights.sun({ target: [0, 3, 1], euler: [50, 10, -35], intensity: 3.0, size: 12 });
E.lights.area([0, -8, 4], [0, 3, 1], 1.2, 12, 8, [0.95, 0.97, 1.0]);

// ---------------------------------------------------------------- camera: one shot per beat
const cam = cameraCuts(E, [
  { from: 1, keys: [[1, [0, -16, 14, 0, 4, 0]], [75, [0, -6.5, 2.4, 0, 3, 1.2]]] },                          // aerial -> street
  { from: 76, keys: [[76, [-0.2, 0.9, 1.9, -0.2, 3.4, 1.9]], [135, [-0.2, 1.9, 1.9, -0.2, 3.4, 1.9]]], whipOut: 4, whipDir: -1 },
  { from: 136, keys: [[136, [-2.6, 3.4, 1.3, -3.0, 5.6, 1.0]], [215, [0.1, -2.6, 1.2, 0, -0.6, 0.9]]], whipIn: 5, whipDir: -1 },
  { from: 216, keys: [[216, [1.7, -4.6, 0.55, -0.6, 4.0, 1.35]], [275, [1.6, -4.2, 0.6, -0.6, 4.0, 1.45]]] },   // low angle past the hero
  { from: 276, keys: [[276, [0, -1.75, 1.15, 0, -0.6, 1.12]], [320, [0, -1.45, 1.14, 0, -0.6, 1.12]]] },       // close-up
  { from: 321, keys: [[321, [0, -9, 4.5, 0, 3, 1]], [360, [0, -8.2, 4.0, 0, 3, 1]]] },                          // wide end
]);

E.setBlur((f) => (cam.whipping(f) ? 16 : null));            // whip pans get 16 blur samples instead of 5

// end card: a subscribe button that pops in over the last second (drawn in 2D over the picture)
const btn = CT.subscribeButton();
E.overlay((ctx, f, W, H) => {
  if (f < 332) return;
  const t = Math.min(1, (f - 332) / 6), s = t < 1 ? 0.6 + 0.55 * t - 0.15 * t * t * 4 * (t - 0.5) * (t > 0.5) : 1;
  const w = W * 0.62 * s, h = (w * btn.height) / btn.width;
  ctx.drawImage(btn, (W - w) / 2, H * 0.3 - h / 2, w, h);
});

function setFrame(f) {
  A.apply(f, AV);
  crowd.apply(f);
  cam(f);
}
// toy-realism layer (depth of field, sky reflections, relief, toy plastic, haze); ?look=flat turns it off
createCinematic(E, { sky });
E.start({
  first: 1, last: 360, label: 'town demo', setFrame,
  chapters: [{ f: 1, title: 'The town (aerial)' }, { f: 76, title: 'The rule' }, { f: 136, title: 'Someone breaks it' },
             { f: 216, title: 'Everyone turns' }, { f: 276, title: 'Reaction' }, { f: 321, title: 'Ending + end card' }],
});
