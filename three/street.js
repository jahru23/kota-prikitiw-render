// street.js: what lib/buildings.js can build, on one street: gable houses (side gables and street-facing gables),
// a hip-roof cottage, a shed-roof house, a shop with an awning and a sign, porches, chimneys with smoke, fences,
// trees, bushes, cars, mailboxes, lamps and the scatter helper. A catalogue, not a look to copy: every film picks
// its own buildings from its story. Open /three/?scene=street.js&f=1 (or the player). Set ?snow=1 for winter.
import { createEngine, PI } from './lib/engine.js';
import { createKit } from './lib/kit.js';
import { createBuildings } from './lib/buildings.js';
import { createSky } from './lib/sky.js';
import { createCinematic } from './lib/cinematic.js';
import * as CT from './lib/codetex.js';

const SNOW = new URLSearchParams(location.search).get('snow') === '1';
const E = createEngine({ width: 1920, height: 1080, lens: 30, sky: SNOW ? '#C9DDF0' : '#9FD3FF' });
const sky = createSky(E, { time: SNOW ? 'overcast' : 'day', seed: 5 });
const { mat, box } = createKit(E);
const B = createBuildings(E);

box('ground', [60, 30, 0.2], [0, 8, -0.1], mat('lawn', { color: SNOW ? '#EEF3F9' : '#7FB86A', rough: 0.95 }), 0);
box('street', [60, 3.4, 0.02], [0, -1.2, 0.01], mat('asphalt', { color: '#55585F', rough: 0.95 }), 0);
box('walk', [60, 1.6, 0.06], [0, 1.3, 0.03], mat('walk', { map: CT.tiles({ base: '#D8D2C6', grout: '#B5AE9F', n: 4 }), tile: 0.7 }), 0);

const Y = 6.0, snow = SNOW;
const H = [
  B.house({ at: [-13, Y, 0], w: 3.8, d: 3.4, floors: 2, walls: 'siding', wall: '#E7E0D2', roof: 'gable', ridge: 'x',
            roofColor: '#4F5B66', chimney: true, porch: true, windows: { x: [-1.2, 1.2], shutters: '#2F4F6F' }, snow }),
  B.house({ at: [-8, Y, 0], w: 3.2, d: 3.6, floors: 2, walls: 'siding', wall: '#9CC3D9', roof: 'gable', ridge: 'y', pitch: 0.9,
            roofColor: '#7A4A2A', door: { x: -0.7, color: '#D7263D' }, windows: { x: [-0.7, 0.8], box: '#7A4A2A' }, snow }),
  B.house({ at: [-3.2, Y, 0], w: 3.4, d: 3.2, floors: 1, walls: 'brick', wall: '#9A4129', roof: 'hip', roofColor: '#3E464F',
            chimney: { x: 0.8, y: 0.4 }, steps: 2, snow }),
  B.house({ at: [1.6, Y, 0], w: 4.2, d: 3.0, floors: 1, walls: 'plain', wall: '#F2D9A0', roof: 'flat', base: 0.1,
            shopfront: { color: '#2F3440' }, awning: { colors: ['#2F8F6B', '#F4F1EA'] },
            sign: CT.sign({ number: '', text: 'BAKERY', icon: 'none', bg: '#FFF0C8', ink: '#5A2E12' }), signW: 2.2, signH: 0.6, snow }),
  B.house({ at: [6.6, Y, 0], w: 3.4, d: 3.2, floors: 1, walls: 'stucco', wall: '#E7B7C8', roof: 'shed', pitch: 0.8,
            roofLook: 'plain', roofColor: '#6B6F78', door: { x: 0.6, color: '#2F6FB0', glass: true }, windows: { x: [-0.8] }, snow }),
  B.house({ at: [11.4, Y, 0], w: 3.6, d: 3.4, floors: 2, walls: 'plain', wall: '#F4EDE0', roof: 'gable', ridge: 'x', pitch: 0.7,
            roofLook: 'tiles', roofColor: '#C4622D', porch: { depth: 1.0 }, windows: { x: 3 }, chimney: { x: -1, y: -0.3 }, snow }),
];
const smokes = H.filter((h) => h.userData.chimneyTop).map((h) => B.smoke(h.userData.chimneyTop));
B.fence({ from: [-15, 3.4], to: [-11.4, 3.4], snow });
B.fence({ from: [9.4, 3.6], to: [10.4, 3.6], snow });
for (const x of [-10.6, -0.7, 9]) B.lamp({ at: [x, 2.0, 0] });
B.car({ at: [-5.6, -0.6, 0], color: '#D7263D', snow });
B.car({ at: [4.4, -1.8, 0], rot: PI, color: '#F6C744', snow });
B.dress({ area: [-15, 2.3, 14, 3.9], items: { bush: 9, mailbox: 3, bin: 2, hydrant: 1, pot: SNOW ? 0 : 3, snowman: SNOW ? 1 : 0 },
          seed: 4, snow, avoid: H.map((h) => (h.userData.door ? [h.userData.door[0], h.userData.door[1] - 0.8, 1.1] : [0, 0, 0])) });
B.dress({ area: [-16, 8.6, 15, 12], items: { tree: 6, pine: 5 }, seed: 9, snow, minGap: 1.6 });

E.lights.hemi('#9FD3FF', '#E8E2D6', 0.75);
E.lights.sun({ target: [0, 4, 1], euler: [50, 10, -35], intensity: 3.0, size: 12 });
E.lights.area([0, -8, 4], [0, 3, 1], 1.2, 12, 8, [0.95, 0.97, 1.0]);

function setFrame(f) {
  smokes.forEach((u) => u(f));
  const t = (f - 1) / 239;                                        // slow truck along the street
  E.aim([-9 + 18 * t, -9.5, 2.6], [-9 + 18 * t, 5, 2.2]);
}
// toy-realism layer (depth of field, sky reflections, relief, toy plastic, haze); ?look=flat turns it off
createCinematic(E, { sky });
E.start({ first: 1, last: 240, label: 'street catalogue', setFrame });
