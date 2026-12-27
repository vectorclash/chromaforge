// THE SYMMETRY MODES (2026-12-27, Aaron): what the Lattice style builds toward as Symmetry goes up.
//
// The original is a web of panels stacked ring on ring, and at full Symmetry it reads as plates lying on
// each other. In a blind test on shirts it came last of five (2 of 24 artworks); Crystal (19) and Sails
// (17) won. Kaleidoscope got 6 and is kept because Aaron likes it as a picture. The original stays for the
// pieces already made with it (settings.geometry.symmetryMode) and never comes up by itself.
//
//   crystal       long crystals growing out of one middle, seen at a slight tilt
//   sails         straight strips strung from spoke to spoke, which add up to curved sails
//   kaleidoscope  a few big triangles, turned and mirrored, passing through their own reflections
//
// Each gives { panels, turns?, axis? }. A panel is { corners, light, rank, id?, cut? }:
//   corners  [x, y] each, or [x, y, height] where panels pass through each other (render/foldShapes.js)
//   light    1 to put the lightest colour at corner 0, 0 the darkest. This is what makes the copies look
//            like copies: each still has colours of its own.
//   rank     0..1: the Symmetry it comes in at. What is there stays as more arrives.
//   id       its place in the dealing of colours, where that is not the order it lies in; two halves of one
//            panel share it
//   cut      [nx, ny]: only the half with x*nx + y*ny >= 0 is there
// Without heights, panels lie over each other in the order given.
//
// Everything is in halves of the frame's short edge, x right and y down, never in pixels, so a mockup and
// its print are the same figure. `reach` is how far out the figure goes.
import { covers, planeOf } from '../../render/foldShapes';

const TAU = Math.PI * 2;
const at = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
const UP = -Math.PI / 2;
// A line of symmetry standing upright makes a picture look cut in half down the middle, so every figure is
// turned off it: half a step, or a quarter with an odd number of sides, whose half step is another one.
const lean = (sides, r) => ((r() < 0.5 ? 1 : -1) * Math.PI) / (sides % 2 ? 4 * sides : 2 * sides);

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function crystal({ sides, reach, r }) {
  // Straight on it is more even, but it puts a hard line down the middle of a shirt
  const tilt = 0.13 + r() * 0.17, turn = r() * TAU, far = 10;
  const ct = Math.cos(tilt), st = Math.sin(tilt), c = Math.cos(turn), s = Math.sin(turn);
  // One over the distance is the height that stays flat across a panel in perspective
  const see = ([x, y, z]) => {
    const u = x * c + y * s, v = y * c - x * s;
    const w = 1 / (far - (v * st + z * ct));
    const px = u * far * w, py = (v * ct - z * st) * far * w;
    return [px * c - py * s, px * s + py * c, 100 * w];
  };
  const long = Math.max(reach, 0.8) * 1.15;
  // Tiers from lying flat to pointing at you: how far off the line of sight, in degrees, and how long
  const lying = sides > 9 ? [90, 48] : sides > 7 ? [90, 58, 26] : [90, 62, 38, 16];
  const lengths = sides > 9 ? [1, 0.7] : [1, 0.8, 0.62, 0.5];
  // They come in one by one, in no order
  const deal = Array.from({ length: lying.length * sides }, () => r());
  const rank = deal.map(v => deal.filter(w => w < v).length / deal.length);
  const panels = [];
  lying.forEach((degrees, tier) => {
    const polar = (degrees * Math.PI) / 180;
    const length = long * lengths[tier] * (0.85 + 0.35 * r());
    const widest = 0.3 + 0.25 * r();
    const wide = (0.75 + 0.4 * r()) * Math.tan(Math.PI / sides) * Math.max(0.55, Math.sin(polar));
    for (let k = 0; k < sides; k++) {
      const a = UP + (tier % 2 ? Math.PI / sides : 0) + (k * TAU) / sides;
      const along = [Math.sin(polar) * Math.cos(a), Math.sin(polar) * Math.sin(a), Math.cos(polar)];
      const side = [-Math.sin(a), Math.cos(a), 0];
      const up = cross(side, along).map(v => -v);
      const mid = length * widest * (sides % 2 === 0 && k % 2 ? 0.72 : 1);
      const radius = Math.min(mid * wide, length * 0.3);
      const middle = [0, 0, 0], tip = along.map(v => v * length);
      const left = along.map((v, i) => v * mid - side[i] * radius);
      const right = along.map((v, i) => v * mid + side[i] * radius);
      const ridge = along.map((v, i) => v * mid + up[i] * radius * 0.8);
      const face = (p, q, light) => panels.push({ corners: [p, q, ridge].map(see), light, rank: rank[tier * sides + k] });
      face(tip, left, 1);
      face(tip, right, 0);
      face(middle, left, 0);
      face(middle, right, 1);
    }
  });
  return { panels };
}

// The places round a circle in the order that keeps them furthest apart: opposite, then between, and so on
function apart(count) {
  const order = [0];
  const gap = i => Math.min(...order.map(j => Math.min(Math.abs(i - j), count - Math.abs(i - j))));
  while (order.length < count) {
    let best = -1;
    for (let i = 0; i < count; i++) if (!order.includes(i) && (best < 0 || gap(i) > gap(best))) best = i;
    order.push(best);
  }
  return order;
}

function sails({ sides, rings, reach, r }) {
  const threads = 4 + rings;
  const off = UP + lean(sides, r);
  // From the back: [spokes a sail spans, how far out it goes, half a step round or not]. A sail never spans
  // half a turn, which is what lets each lie over the one before it all the way round.
  const near = reach * 1.12, wide = reach * 1.75;
  const spans = sides < 5 ? [1] : sides < 7 ? [1, 2] : sides < 10 ? [1, 2, 3] : [1, 3, 4];
  const sets = spans.map(span => ({ span, size: near, half: 0 }));
  sets.push({ span: 1, size: wide, half: 0.5 });
  if (sides > 4) sets.push({ span: 2, size: wide, half: 0.5 });
  // They come in all round, so half of them is a star with half the arms and not half a star
  const turnOf = apart(sides);
  let id = 0;
  const drawn = sets.map(({ span, size, half }) => {
    // Each sail lies over the one before it, and the first over the last: the last few run past the first
    // one's spoke, so they are cut there and what is past it goes under everything. The cut can't be seen,
    // being along the edge of the first sail.
    const start = off + (half * TAU) / sides;
    const before = [Math.sin(start), -Math.cos(start)];
    const past = before.map(v => -v);
    const under = [], over = [];
    for (let i = 0; i < sides; i++) {
      const a = start + (i * TAU) / sides, b = a + (span * TAU) / sides;
      const rank = (turnOf.indexOf(i) + 0.5) / sides;
      // Threads run from one spoke to the other, the furthest point on one to the nearest on the other. A
      // strip lies between two threads, which cross.
      const strips = [];
      for (let m = 0; m < threads; m++) {
        const a0 = at((size * m) / threads, a), a1 = at((size * (m + 1)) / threads, a);
        const b0 = at((size * (threads - m)) / threads, b), b1 = at((size * (threads - m - 1)) / threads, b);
        const ux = b0[0] - a0[0], uy = b0[1] - a0[1], vx = b1[0] - a1[0], vy = b1[1] - a1[1];
        const t = ((a1[0] - a0[0]) * vy - (a1[1] - a0[1]) * vx) / (ux * vy - uy * vx);
        const knot = [a0[0] + t * ux, a0[1] + t * uy];
        for (const [p, q] of [[a0, a1], [b0, b1]]) strips.unshift({ corners: [knot, p, q], light: m % 2, rank, id: id++ });
      }
      if (i + span > sides) {
        under.push(...strips.map(strip => ({ ...strip, cut: past })));
        over.push(...strips.map(strip => ({ ...strip, cut: before })));
      } else over.push(...strips);
    }
    return [...under, ...over];
  });
  return { panels: drawn.reverse().flat() };
}

// Kaleidoscope deals whole figures and keeps the best
const DEALS = 60;
const RINGS = 22, STEPS = 8; // the points it is judged at: half a wedge, which is all there is to see
const HOLES = 2.5; // what counts against one, for the share of it that is empty,
const BUSY = 5; // for how often what is in front changes from a point to the next,
const SHUT = 1.6; // and for a ring that closes off what is inside it

function kaleidoscope({ sides, rings, reach, r }) {
  const families = sides < 6 ? 8 : 6;
  const levels = Math.max(3, rings);
  const spots = [[0, 0]];
  for (let ring = 1; ring <= levels; ring++)
    for (let k = 0; k < sides; k++) spots.push(at((reach * ring) / levels, UP + ((k + (ring % 2) / 2) * TAU) / sides));
  const pick = () => spots[Math.floor(r() * spots.length)];
  const copies = ({ corners, height }) => {
    const out = [];
    for (let k = 0; k < sides; k++)
      for (const m of [1, -1]) {
        const a = (k * TAU) / sides, c = Math.cos(a), s = Math.sin(a);
        out.push(corners.map(q => [q[0] * m * c - q[1] * s, q[0] * m * s + q[1] * c, height(q)]));
      }
    return out;
  };
  const each = 2 * sides;
  const see = Math.min(reach, 2);
  const points = [];
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < STEPS; j++)
      points.push(at((see * (i + 0.41)) / RINGS, UP + (Math.PI / sides) * ((j + 0.45) / STEPS)));
  const inner = points.length * 0.6;

  let best = null, top = -Infinity;
  for (let deal = 0; deal < DEALS; deal++) {
    const figure = [];
    for (let n = 0; n < families; n++)
      for (let guard = 0; guard < 200; guard++) {
        // Big, not a needle, and running a good way in or out
        const corners = [pick(), pick(), pick()];
        const long = Math.max(...corners.map((p, i) => Math.hypot(p[0] - corners[(i + 1) % 3][0], p[1] - corners[(i + 1) % 3][1])));
        const [p, q, o] = corners;
        const area = Math.abs((q[0] - p[0]) * (o[1] - p[1]) - (q[1] - p[1]) * (o[0] - p[0])) / 2;
        const out = corners.map(v => Math.hypot(...v));
        if (area < 0.09 * long * long || area < 0.035 * reach * reach || Math.max(...out) - Math.min(...out) < 0.45 * reach) continue;
        const gx = ((r() - 0.5) * 2.4) / reach, gy = ((r() - 0.5) * 2.4) / reach, up = r() * 0.6;
        figure.push({ corners, height: ([x, y]) => gx * x + gy * y + up });
        break;
      }
    const all = figure.flatMap(copies).map(corners => ({ corners, plane: planeOf(corners) }));
    const seen = points.map(([x, y]) => {
      let front = -1, z = -Infinity;
      all.forEach(({ corners, plane }, i) => {
        if (!covers(corners, x, y)) return;
        const h = plane[0] * x + plane[1] * y + plane[2];
        if (h > z) { z = h; front = i; }
      });
      return front;
    });
    const share = new Map(), family = new Map();
    let holes = 0, changes = 0, shut = 0;
    seen.forEach((f, i) => {
      if (f < 0) holes++;
      else share.set(f, (share.get(f) || 0) + 1 / seen.length);
      if (f >= 0 && i < inner) family.set(Math.floor(f / each), (family.get(Math.floor(f / each)) || 0) + 1 / inner);
      if (i % STEPS && seen[i - 1] !== f) changes++;
      if (i >= STEPS && seen[i - STEPS] !== f) changes++;
    });
    for (let i = 1; i + 3 < RINGS; i++) {
      let stop = 0;
      for (let j = 0; j < STEPS; j++)
        if (Math.floor(seen[i * STEPS + j] / each) !== Math.floor(seen[(i + 2) * STEPS + j] / each)) stop++;
      shut = Math.max(shut, stop / STEPS);
    }
    let spread = 0, most = 0;
    for (const v of share.values()) {
      spread -= v * Math.log(v);
      most = Math.max(most, v);
    }
    const score =
      spread -
      (HOLES * holes) / seen.length -
      (BUSY * changes) / (2 * seen.length) -
      (SHUT * Math.max(0, shut - 0.5)) / 0.5 -
      (most > 0.28 ? 1 : 0) - // one panel with most of the picture
      3 * Math.max(0, Math.max(0, ...family.values()) - 0.42); // or one family with most of the middle
    // The margin keeps the first of two equal figures, whatever the last digit of a cosine is: the browser
    // that shows a piece and the server that prints it must keep the same one.
    if (score > top + 1e-6) { top = score; best = figure; }
  }
  // The family that covers most comes in first, then whichever adds most to it, so a little Symmetry is a
  // whole wheel and not a few chips round a hole
  const covered = best.map(f => {
    const all = copies(f);
    return points.map(([x, y]) => all.some(t => covers(t, x, y)));
  });
  const order = [];
  const had = points.map(() => false);
  while (order.length < best.length) {
    const adds = covered.map((list, n) => (order.includes(n) ? -1 : list.filter((v, i) => v && !had[i]).length));
    const next = adds.indexOf(Math.max(...adds));
    order.push(next);
    covered[next].forEach((v, i) => { if (v) had[i] = true; });
  }
  const axis = lean(sides, r), c = Math.cos(axis), s = Math.sin(axis);
  const panels = [];
  best.forEach((f, n) =>
    copies(f).forEach((corners, i) =>
      panels.push({
        corners: corners.map(([x, y, z]) => [x * c - y * s, x * s + y * c, z]),
        light: (i + n) % 2,
        rank: order.indexOf(n) / best.length
      })
    )
  );
  return { panels, turns: sides, axis };
}

const MODES = { crystal, sails, kaleidoscope };

/** @param {string} mode @param {{ sides: number, rings: number, reach: number, r: () => number }} figure
 *  @returns {{ panels: any[], turns?: number, axis?: number }} */
export const latticeFigure = (mode, figure) => MODES[mode](figure);
