// crowd.js: a town full of extras. Outfits are code-drawn in a few small variants shared by everyone (cheap on the
// GPU), placement is seeded, and the crowd animates itself: idle sway, heads turning together toward a point,
// a surprised jump, cheering. Use it for "everyone in this town..." shots and for crowd reactions.
//
//   const crowd = createCrowd(E, AV, { count: 24, area: [-3, 1, 3, 4], seed: 5, avoid: clearPath([[-3, 5], [0, 0]], 1.0) });
//   faceToward: [x, y] makes everyone face one point (an audience); without it they face every way (a busy street).
//   crowd.react(150, 'look', { at: [0, 0] });      // from frame 150 every head turns to (0, 0), staggered
//   crowd.react(170, 'jump');                       // a surprised hop, staggered
//   crowd.react(260, 'cheer');                      // arms up
//   ...in setFrame: crowd.apply(f);
import * as CT from './codetex.js';
import { EXPR } from './avatar.js';
import { headingTo } from './anim.js';

const SKINS = ['#F2C9A5', '#E8B48C', '#E0A982', '#C98E64', '#9C6B4A', '#6E4A33'];
const HAIRS = ['#1E1612', '#3B2416', '#6B3B22', '#A0632E', '#D9A441', '#7A7A7A'];
const TOPS = ['#E8533F', '#3E8EDE', '#2FA36B', '#F2B134', '#9B6BFF', '#F26D8F', '#4A4F5A', '#FFFFFF', '#1F7A8C', '#C2410C'];
const DENIM = ['#355C99', '#2C3E66', '#5B5F66', '#6B4E3D', '#1F2937', '#4D7C55'];

// A random hairdo from the parts in avatar.js (for extras; design main characters by hand from the story).
export function randomHair(r, color) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  return { color, cap: 0.32 + r() * 0.16, back: pick(['short', 'short', 'neck', 'shoulder', 'long']), sides: pick(['none', 'none', 'short', 'long']),
           fringe: pick(['none', 'straight', 'side', 'spiky', 'curtain', 'swoop']), top: pick(['flat', 'flat', 'messy', 'spiky', 'curly', 'quiff', 'bun']),
           tie: pick(['none', 'none', 'none', 'ponytail', 'pigtails', 'braid']), part: r() < 0.5 ? -1 : 1, volume: 0.9 + r() * 0.35,
           length: 0.8 + r() * 0.45, seed: Math.floor(r() * 1000) };
}
// A random set of face options for CT.faceSheet (eyes, brows, lashes, freckles, blush, glasses).
export function randomFace(r, { adult = false } = {}) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  return { eyes: pick(['oval', 'oval', 'round', 'wide', 'narrow', 'dot']), eyeSize: 0.85 + r() * 0.3, eyeGap: (r() - 0.4) * 0.06,
           brows: pick(['normal', 'normal', 'thick', 'thin', 'flat']), lashes: r() < 0.3, freckles: r() < 0.2, blush: r() < 0.3,
           glasses: r() < 0.15 ? pick(['round', 'square']) : 'none', mustache: adult && r() < 0.25 ? pick(['thin', 'bushy']) : 'none' };
}

export function createCrowd(E, AV, o = {}) {
  const { count = 20, area = [-3, 1, 3, 4], seed = 5, variants = 8, faceToward = null, avoid = [], minGap = 0.55 } = o;
  const r = CT.rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const faces = Array.from({ length: 6 }, (_, i) => CT.faceSheet({ cell: 128, ...randomFace(r, { adult: i >= 3 }) }));   // small: extras are never in close-up
  const outfits = Array.from({ length: variants }, (_, i) => {
    const top = TOPS[(i * 3 + Math.floor(r() * 3)) % TOPS.length], hoodie = r() < 0.5;
    const badge = pick(['none', 'none', 'none', 'star', 'heart', 'paw', 'smile']);   // mostly plain, a few patches
    const front = hoodie ? CT.hoodieFront({ color: top, size: 256, badge }) : CT.tshirt({ color: top, w: 256, h: 256, graphic: r() < 0.25 ? 'star' : 'none' });
    return { front, back: hoodie ? CT.hoodieBack({ color: top, size: 256 }) : CT.tshirt({ color: top, w: 256, h: 256, graphic: 'none' }),
             sleeve: CT.sleeve({ color: top, w: 128, h: 256 }), leg: CT.jeansSneakers({ denim: pick(DENIM), stripe: pick(TOPS), w: 128, h: 256 }) };
  });
  const people = [];
  let tries = 0;
  while (people.length < count && tries++ < count * 60) {
    const x = area[0] + r() * (area[2] - area[0]), y = area[1] + r() * (area[3] - area[1]);
    if (people.some((p) => Math.hypot(p.pos[0] - x, p.pos[1] - y) < minGap) ||
        avoid.some(([px, py, pr]) => Math.hypot(px - x, py - y) < (pr ?? minGap))) continue;
    const kid = r() < 0.55;
    const P = AV.buildAvatar('extra' + people.length, {
      outfit: outfits[people.length % variants], faces: faces[(kid ? 0 : 3) + Math.floor(r() * 3)], skin: pick(SKINS),
      hair: randomHair(r, pick(HAIRS)), scale: kid ? 0.86 + r() * 0.1 : 1.05 + r() * 0.15, seed: Math.floor(r() * 1000),
    });
    const base = faceToward ? headingTo(faceToward[0] - x, faceToward[1] - y) + (r() - 0.5) * 0.5 : r() * Math.PI * 2;
    P.root.position.set(x, y, 0);
    people.push({ P, pos: [x, y], base, ph: r() * 6.28, delay: Math.floor(r() * 8), expr: r() < 0.7 ? EXPR.smile : EXPR.surprised });
  }
  const events = [];
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

  return {
    people,
    // react(frame, 'look' | 'jump' | 'cheer' | 'point' | 'calm', { at: [x, y] }): reactions start one by one (0-8 frames
    // apart); 'point' = right arm out and a laugh (combine with an earlier 'look' at the same spot)
    react(f, kind, opt = {}) { events.push({ f, kind, ...opt }); events.sort((a, b) => a.f - b.f); },
    apply(f) {
      for (const m of people) {
        let heading = m.base, neck = 0.12 * Math.sin(f * 0.045 + m.ph), z = 0, arms = 0, armR = null, expr = m.expr;
        for (const ev of events) {
          const t = f - ev.f - m.delay;
          if (t < 0) continue;
          if (ev.kind === 'look') {                                  // turn the body part way, the head the rest
            const want = angDiff(m.base, headingTo(ev.at[0] - m.pos[0], ev.at[1] - m.pos[1]));
            const k = ease(t / 8);
            heading = m.base + want * 0.6 * k;
            neck = neck * (1 - k) + Math.max(-1.1, Math.min(1.1, want * 0.4)) * k;
          }
          if (ev.kind === 'jump' && t < 9) { z = 0.16 * Math.sin((t / 9) * Math.PI); arms = 1.2 * Math.sin((t / 9) * Math.PI); expr = EXPR.surprised; }
          if (ev.kind === 'cheer') { arms = 2.7 * ease(t / 6) + 0.15 * Math.sin(f * 0.5 + m.ph) * ease(t / 6); expr = EXPR.laugh; }
          if (ev.kind === 'calm') { arms = 0; armR = null; expr = m.expr; }
          if (ev.kind === 'point') { armR = 1.5 * ease(t / 5); expr = EXPR.laugh; }   // point at `at` and laugh (teasing)
        }
        m.P.root.position.set(m.pos[0], m.pos[1], z);
        m.P.root.rotation.set(0, 0, heading);
        m.P.neck.rotation.set(0, 0, neck);
        m.P.arm_L.rotation.set(-arms, 0, -0.1 * Math.min(1, arms));
        if (armR !== null) m.P.arm_R.rotation.set(-armR, 0, 0.15);
        else m.P.arm_R.rotation.set(-arms, 0, 0.1 * Math.min(1, arms));
        m.P.leg_L.rotation.set(0, 0, 0);
        m.P.leg_R.rotation.set(0, 0, 0);
        AV.setExpr(m.P, expr);
      }
    },
  };
}

// clearPath(points, radius): avoid-circles every 0.5 m along a polyline, so no extra stands on a running path or in
// front of a moving camera. Pass the result (plus single [x, y, r] spots) as createCrowd's `avoid`.
export function clearPath(points, radius = 1.0) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
    for (let k = 0; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, radius]);
  }
  return out;
}
