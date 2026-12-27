// Panels that pass through each other, cut into what can be seen (2026-12-27, the Lattice's Crystal and
// Kaleidoscope: components/Canvas/latticeModes.js).
//
// Such a panel is an ordinary triangle with `lift`, the height of each of its corners. No order of
// drawing whole triangles is right for them, since one can be in front at one end and behind at the
// other. So the plane is divided along every edge and every line where two panels cross; within one
// region the order never changes. Each region shows its DEPTH highest panels, lowest first, blended as
// the layer always blends, and the pieces of one panel at one depth are joined again into one outline,
// so there is no seam inside a panel.
//
// A figure that turns and mirrors (Kaleidoscope) is worked out in half of one wedge and copied round, so
// 12 sides cost no more than 3. One without any symmetry (Crystal, seen at a tilt) is worked out whole.
//
// The 3D flight needs none of this: its shader sorts the panels at each pixel (PLATE_FRAG).
export const DEPTH = 6;

// A panel's height at any point, as [slope x, slope y, height at the origin]. Corners are [x, y, height].
/** @param {number[][]} corners */
export function planeOf(corners) {
  const [a, b, c] = corners;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const d = ux * vy - uy * vx;
  const gx = (uz * vy - uy * vz) / d, gy = (ux * vz - uz * vx) / d;
  return [gx, gy, a[2] - gx * a[0] - gy * a[1]];
}

const turnOf = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
/** @param {number[][]} corners @param {number} x @param {number} y */
export function covers(corners, x, y) {
  const [a, b, c] = corners;
  const p = turnOf(a, b, x, y), q = turnOf(b, c, x, y), r = turnOf(c, a, x, y);
  return (p > 0 && q > 0 && r > 0) || (p < 0 && q < 0 && r < 0);
}

// The part of the line o + t*d inside a triangle, as [from, to], or null
/** @param {number[][]} corners @param {number} ox @param {number} oy @param {number} dx @param {number} dy */
function within(corners, ox, oy, dx, dy) {
  const [a, b, c] = corners;
  const s = Math.sign(turnOf(a, b, c[0], c[1]));
  let lo = -Infinity, hi = Infinity;
  for (const [p, q] of [[a, b], [b, c], [c, a]]) {
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const at = s * (ex * (oy - p[1]) - ey * (ox - p[0]));
    const per = s * (ex * dy - ey * dx);
    if (Math.abs(per) < 1e-12) {
      if (at < 0) return null;
    } else if (per > 0) lo = Math.max(lo, -at / per);
    else hi = Math.min(hi, -at / per);
  }
  return hi - lo > 1e-6 ? [lo, hi] : null;
}

// Every region between a set of lines, each as a list of indices into `points`, counter-clockwise.
//
// Some of the lines all but coincide (shared corners), so this is done in two passes: first every corner,
// then every line taken through every corner it touches. Found in one pass, a line ending on one of two
// near-twins left the other without that corner, and the pieces came out wrong.
const SAME = 1e-5; // corners this close are one, in the figure's own units
const TOUCH = 3e-5; // a line this close to a corner goes through it; more than SAME, or some would miss
function regions(lines) {
  const points = [], near = new Map();
  const add = (x, y) => {
    const gx = Math.round(x / SAME), gy = Math.round(y / SAME);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) if (near.has((gx + i) * 1e8 + gy + j)) return;
    near.set(gx * 1e8 + gy, points.length);
    points.push([x, y]);
  };
  for (const [ax, ay, bx, by] of lines) { add(ax, ay); add(bx, by); }
  for (let i = 0; i < lines.length; i++) {
    const [ax, ay, bx, by] = lines[i], rx = bx - ax, ry = by - ay;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j], sx = l[2] - l[0], sy = l[3] - l[1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const wx = l[0] - ax, wy = l[1] - ay;
      const t = (wx * sy - wy * sx) / den;
      if (t < 0 || t > 1) continue;
      const u = (wx * ry - wy * rx) / den;
      if (u >= 0 && u <= 1) add(ax + rx * t, ay + ry * t);
    }
  }
  const next = points.map(() => new Set());
  for (const [ax, ay, bx, by] of lines) {
    const length = Math.hypot(bx - ax, by - ay), rx = (bx - ax) / length, ry = (by - ay) / length;
    const on = [];
    for (let i = 0; i < points.length; i++) {
      const x = points[i][0] - ax, y = points[i][1] - ay;
      if (Math.abs(x * ry - y * rx) > TOUCH) continue;
      const t = x * rx + y * ry;
      if (t > -TOUCH && t < length + TOUCH) on.push([t, i]);
    }
    on.sort((p, q) => p[0] - q[0]);
    for (let i = 1; i < on.length; i++) {
      next[on[i - 1][1]].add(on[i][1]);
      next[on[i][1]].add(on[i - 1][1]);
    }
  }
  const fan = next.map((set, i) => {
    const angle = j => Math.atan2(points[j][1] - points[i][1], points[j][0] - points[i][0]);
    return [...set].map(j => [angle(j), j]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
  });
  const walked = new Set(), out = [];
  const N = points.length;
  for (let v = 0; v < N; v++)
    for (const w of fan[v]) {
      const loop = [];
      let a = v, b = w;
      while (!walked.has(a * N + b)) {
        walked.add(a * N + b);
        loop.push(a);
        const around = fan[b];
        const c = around[(around.indexOf(a) - 1 + around.length) % around.length];
        a = b;
        b = c;
      }
      if (loop.length < 3) continue;
      // Measured from its own first corner, or a tiny one far from the middle is lost in the rounding.
      // However small, a region is kept: without it the outlines round it would not close.
      const [ox, oy] = points[loop[0]];
      let area = 0, mx = 0, my = 0, sx = 0, sy = 0;
      for (let i = 0; i < loop.length; i++) {
        const x0 = points[loop[i]][0] - ox, y0 = points[loop[i]][1] - oy;
        const x1 = points[loop[(i + 1) % loop.length]][0] - ox, y1 = points[loop[(i + 1) % loop.length]][1] - oy;
        const c = x0 * y1 - x1 * y0;
        area += c;
        mx += (x0 + x1) * c;
        my += (y0 + y1) * c;
        sx += x0;
        sy += y0;
      }
      if (area < -1e-9) continue; // the outside, which runs the other way round
      const flat = area < 1e-13;
      out.push({ loop, x: ox + (flat ? sx / loop.length : mx / (3 * area)), y: oy + (flat ? sy / loop.length : my / (3 * area)) });
    }
  return { points, regions: out };
}

// An outline without the points along its straight sides. Each is judged against the last one kept, not
// its neighbour: a corner can be two points a hair apart, and either looks needless beside the other.
// It starts from the furthest point out, which is always a corner.
function cornersOf(loop) {
  let start = 0;
  loop.forEach(([x, y], i) => { if (Math.hypot(x, y) > Math.hypot(...loop[start])) start = i; });
  const kept = [loop[start]];
  for (let i = 1; i < loop.length; i++) {
    const [x, y] = loop[(start + i) % loop.length];
    if (Math.abs(turnOf(kept[kept.length - 1], loop[(start + i + 1) % loop.length], x, y)) > 1e-7) kept.push([x, y]);
  }
  return kept;
}

// One copy of a point in a figure of `turns` turns: mirrored about the x axis or not, then turned `t` times
const copyOf = (x, y, mirrored, t, turns) => {
  const a = (t * 2 * Math.PI) / turns, c = Math.cos(a), s = Math.sin(a), m = mirrored ? -y : y;
  return [x * c - m * s, x * s + m * c];
};

// `firsts`: one panel of each family, as corners [x, y, height]. With `turns` the figure is every family
// mirrored about the x axis and turned that many times (2 * turns panels each); without, the panels as they
// are. Gives, for each depth from the lowest up, the outlines of each family's first panel there:
// [family, [[x, y], ...]...]
export function cutPanels(firsts, turns = 0) {
  const all = [];
  firsts.forEach((corners, family) => {
    if (!turns) return all.push({ family, t: 0, mirrored: false, p: corners });
    for (let t = 0; t < turns; t++)
      for (const mirrored of [false, true])
        all.push({ family, t, mirrored, p: corners.map(([x, y, z]) => [...copyOf(x, y, mirrored, t, turns), z]) });
    return undefined;
  });
  let far = 0;
  for (const p of firsts) for (const [x, y] of p) far = Math.max(far, Math.hypot(x, y));
  const R = far * 1.1;
  const half = turns ? Math.PI / turns : 0, ux = Math.cos(half), uy = Math.sin(half);
  // Where it is worked out: half a wedge, or a triangle round everything
  const field = turns
    ? [[0, 0], [R / ux, 0], [R, (R * uy) / ux]]
    : [[-1.8 * R, -1.03 * R], [1.8 * R, -1.03 * R], [0, 2.1 * R]];

  const lines = [], had = new Set();
  const add = (ax, ay, dx, dy, from, to) => {
    const w = within(field, ax, ay, dx, dy);
    if (!w) return false;
    const t0 = Math.max(from, w[0]), t1 = Math.min(to, w[1]);
    if ((t1 - t0) * Math.hypot(dx, dy) < SAME) return false;
    const l = [ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1];
    const e = l.map(v => Math.round(v * 1e6));
    const key = e[0] < e[2] || (e[0] === e[2] && e[1] < e[3]) ? e.join() : [e[2], e[3], e[0], e[1]].join();
    if (!had.has(key)) { had.add(key); lines.push(l); }
    return true;
  };
  // The wedge's sides are lines too. The triangle's are not: nothing reaches them, and a region with a hole
  // in it is taken for a whole one. So the panels of a figure that doesn't turn must hang together.
  if (turns) for (let i = 0; i < 3; i++) lines.push(field[i].concat(field[(i + 1) % 3]));
  const inField = [];
  const spot = [1e-3 * Math.cos(half * 0.41), 1e-3 * Math.sin(half * 0.41)];
  for (const panel of all) {
    const { p } = panel;
    let touches = !turns || covers(p, spot[0], spot[1]);
    for (let e = 0; e < 3; e++) {
      const a = p[e], b = p[(e + 1) % 3];
      if (add(a[0], a[1], b[0] - a[0], b[1] - a[1], 0, 1)) touches = true;
    }
    if (touches) inField.push({ ...panel, plane: planeOf(p) });
  }
  // Where two panels pass through each other
  for (let a = 0; a < inField.length; a++)
    for (let b = a + 1; b < inField.length; b++) {
      const P = inField[a], Q = inField[b];
      const gx = P.plane[0] - Q.plane[0], gy = P.plane[1] - Q.plane[1], c = P.plane[2] - Q.plane[2];
      const l = gx * gx + gy * gy;
      if (l < 1e-20) continue;
      const ox = (-gx * c) / l, oy = (-gy * c) / l, n = Math.sqrt(l), dx = -gy / n, dy = gx / n;
      const u = within(P.p, ox, oy, dx, dy);
      const v = u && within(Q.p, ox, oy, dx, dy);
      if (v) add(ox, oy, dx, dy, Math.max(u[0], v[0]), Math.min(u[1], v[1]));
    }

  const { points, regions: found } = regions(lines);
  // A point of the half wedge, mirrored or not and then turned, by one name however it is reached: a point
  // on a mirror line is its own image, and one on the wedge's other side is its neighbour's. The middle is 0.
  const MIDDLE = -1, FIRST = 0, OTHER = 1, INSIDE = 2;
  const where = points.map(([x, y]) => {
    if (!turns) return INSIDE;
    if (Math.hypot(x, y) < TOUCH) return MIDDLE;
    if (Math.abs(y) < TOUCH) return FIRST;
    return Math.abs(ux * y - uy * x) < TOUCH ? OTHER : INSIDE;
  });
  const names = Math.max(1, 2 * turns); // of one point
  const total = names * points.length + 1;
  const nameOf = (v, mirrored, t) => {
    if (where[v] === MIDDLE) return 0;
    if (!turns) return v + 1;
    if (mirrored && where[v] === FIRST) mirrored = false;
    if (mirrored && where[v] === OTHER) { mirrored = false; t -= 1; }
    return 1 + v * names + 2 * (((t % turns) + turns) % turns) + (mirrored ? 1 : 0);
  };
  const place = (v, mirrored, t) => {
    const [x, y] = points[v];
    return turns ? copyOf(x, y, mirrored, t, turns) : [x, y];
  };

  // For each depth and family, the edges round the pieces of the family's FIRST panel: a piece of another
  // copy is taken back to where it lies on the first. An edge two pieces share is walked once each way, and
  // cancels. One can also be walked twice the same way, by a corner a hair off a mirror line, which is its
  // own image by name: both count, or the outline opens.
  const layers = Array.from({ length: DEPTH }, () => new Map());
  // Every panel is asked about every region, so each is twelve plain numbers here: its three sides, inside
  // positive, and its height.
  const flat = new Float64Array(inField.length * 12);
  inField.forEach(({ p, plane }, i) => {
    const way = Math.sign(turnOf(p[0], p[1], p[2][0], p[2][1]));
    for (let e = 0; e < 3; e++) {
      const a = p[e], b = p[(e + 1) % 3];
      const nx = -way * (b[1] - a[1]), ny = way * (b[0] - a[0]);
      flat.set([nx, ny, -(nx * a[0] + ny * a[1])], i * 12 + e * 3);
    }
    flat.set(plane, i * 12 + 9);
  });
  for (const { loop, x, y } of found) {
    const here = [];
    for (let i = 0, o = 0; o < flat.length; i++, o += 12) {
      if (flat[o] * x + flat[o + 1] * y + flat[o + 2] <= 0) continue;
      if (flat[o + 3] * x + flat[o + 4] * y + flat[o + 5] <= 0) continue;
      if (flat[o + 6] * x + flat[o + 7] * y + flat[o + 8] <= 0) continue;
      here.push([flat[o + 9] * x + flat[o + 10] * y + flat[o + 11], i]);
    }
    here.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    here.slice(0, DEPTH).forEach(([, i], depth) => {
      const { family, t: turn, mirrored } = inField[i];
      let edges = layers[depth].get(family);
      if (!edges) layers[depth].set(family, (edges = new Map()));
      const t = mirrored ? turn : -turn;
      for (let e = 0; e < loop.length; e++) {
        let a = loop[e], b = loop[(e + 1) % loop.length];
        if (mirrored) [a, b] = [b, a]; // the mirror image runs the other way round
        const A = nameOf(a, mirrored, t), B = nameOf(b, mirrored, t);
        const back = edges.get(B * total + A);
        if (back) {
          if (!--back.times) edges.delete(B * total + A);
          continue;
        }
        const same = edges.get(A * total + B);
        if (same) same.times++;
        else edges.set(A * total + B, { A, B, times: 1, v: a, mirrored, t });
      }
    });
  }
  const out = [];
  for (let depth = DEPTH - 1; depth >= 0; depth--)
    for (const [family, edges] of layers[depth]) {
      const from = new Map();
      for (const e of edges.values()) {
        if (!from.has(e.A)) from.set(e.A, []);
        for (let n = 0; n < e.times; n++) from.get(e.A).push(e);
      }
      const loops = [];
      for (const list of from.values())
        while (list.length) {
          const loop = [];
          for (let e = list.pop(); e; e = from.get(e.B)?.pop()) loop.push(place(e.v, e.mirrored, e.t));
          const corners = cornersOf(loop);
          if (corners.length > 2) loops.push(corners);
        }
      if (loops.length) out.push([family, loops]);
    }
  return out;
}

// What a geometry layer actually draws, in order: its shapes as they are, or, where some have `lift`,
// the plain ones and then the lifted ones cut up. `fold` is { unit, turns, axis }: the figure's unit in
// pixels, and, where it turns, how many times and the angle of a mirror line. The lifted shapes then come
// family by family, each family's copies in the order cutPanels makes them.
const DRAWN = new WeakMap();
export function drawnShapes({ shapes, fold }) {
  if (!fold) return shapes;
  let out = DRAWN.get(shapes);
  if (out) return out;
  const { unit, turns = 0, axis = 0 } = fold;
  const each = turns ? 2 * turns : 1;
  const lifted = shapes.filter(s => s.lift);
  out = shapes.filter(s => !s.lift);
  const c0 = Math.cos(axis) / unit, s0 = Math.sin(axis) / unit;
  const firsts = lifted
    .filter((_, i) => i % each === 0)
    .map(s => s.points.map(([x, y], i) => [x * c0 + y * s0, y * c0 - x * s0, s.lift[i]]));
  const cx = Math.cos(axis) * unit, sx = Math.sin(axis) * unit;
  for (const [family, loops] of cutPanels(firsts, turns))
    for (let k = 0; k < each; k++) {
      const { colors, points } = lifted[family * each + k];
      const path = loops.flatMap(l =>
        l.map(([x, y], i) => {
          const [u, v] = turns ? copyOf(x, y, k % 2 === 1, Math.floor(k / 2), turns) : [x, y];
          return [i ? 'L' : 'M', u * cx - v * sx, u * sx + v * cx];
        })
      );
      out.push({ colors, points, path });
    }
  DRAWN.set(shapes, out);
  return out;
}
