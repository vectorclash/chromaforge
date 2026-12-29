// FLOWER, CLEAR (2026-12-29): the original Flower's circles (buildFlower) with one panel in every spot. Its
// petals used to blend where they piled up, 3 or 4 deep, and the colours washed out. This is the part that
// is only geometry; GenerateGeometricShape.buildClear grows the circles and colours the panels.
//
// Circles of radius 1 on a triangular lattice of spacing 1; points are [a, b] on it. A chosen circle is six
// triangles, and its wide petals (the overlap with a neighbour) each cover two that share a side. Pairing the
// triangles off gives petals that only ever cross in the slim lens along a lattice edge, and that lens is a
// panel of its own. So nothing piles up, and every circle is whole.
//
// Tried and rejected, don't re-propose: slim petals alone, petals cut to fit, one whole flower with loose
// petals round it, soft see-through petals. Then, as additions to this one: broken
// rings behind it, circles nested in circles, plain discs, thin circles on top at full strength.

export const SIX = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const H = Math.sqrt(3) / 2;

/** @typedef {[number, number]} Point */
/** @type {(p: Point, i: number) => Point} */
export const step = ([a, b], i) => {
  const [da, db] = SIX[(i + 6) % 6];
  return [a + da, b + db];
};
const nameOf = (...points) => points.map(String).sort().join('|');
/** @type {(p: Point) => Point} */
export const turnOnce = ([a, b]) => [-b, a + b];
const turnTwice = p => turnOnce(turnOnce(p));

// The panels of a set of circles. Where the set is the same after a sixth of a turn, the petals come in
// threes about the centre (a sixth would swap the two kinds of triangle, which must pair with each other).
/** @type {(centres: Point[], r: () => number) => { petals: { a: Point, b: Point, tips: Point[], family: string }[], slims: { a: Point, b: Point, tips: Point[], of: number[] }[] }} */
export function flowerPanels(centres, r) {
  /** @type {Map<string, Point[]>} */
  const triangles = new Map();
  /** @type {Map<string, Point[]>} */
  const edges = new Map();
  for (const o of centres) {
    for (let i = 0; i < 6; i++) {
      const [p, q] = [step(o, i), step(o, i + 1)];
      triangles.set(nameOf(o, p, q), [o, p, q]);
      edges.set(nameOf(o, p), [o, p]);
      edges.set(nameOf(p, q), [p, q]);
    }
  }
  const chosen = new Set(centres.map(String));
  const turned = centres.every(c => chosen.has(String(turnOnce(c))));
  // A triangle's turns, and the one name they share
  const turns = t => (turned ? [t, t.map(turnTwice), t.map(p => turnTwice(turnTwice(p)))] : [t]);
  const orbit = t => turns(t).map(c => nameOf(...c)).sort()[0];
  const pointsUp = t => {
    const low = Math.min(...t.map(p => p[0]));
    return t.filter(p => p[0] === low).length === 2;
  };
  // The triangles across each side, with the side: a petal is about its two ends' lattice points
  const across = t =>
    [0, 1, 2]
      .map(i => {
        const [x, y, z] = [t[i], t[(i + 1) % 3], t[(i + 2) % 3]];
        return { x, y, other: [x, y, /** @type {Point} */ ([x[0] + y[0] - z[0], x[1] + y[1] - z[1]])] };
      })
      .filter(s => triangles.has(nameOf(...s.other)));
  const mixed = list => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  // The largest pairing, one triangle at a time, moving earlier pairs aside when they are in the way
  const mates = new Map();
  const pair = (t, seen) => {
    for (const { x, y, other } of mixed(across(t))) {
      const key = orbit(other);
      if (seen.has(key)) continue;
      seen.add(key);
      const had = mates.get(key);
      if (had && !pair(had.t, seen)) continue;
      mates.set(key, { t, x, y, other });
      return true;
    }
    return false;
  };
  const firsts = new Map();
  for (const t of triangles.values()) if (pointsUp(t) && !firsts.has(orbit(t))) firsts.set(orbit(t), t);
  for (const t of mixed([...firsts.values()])) pair(t, new Set());

  const owner = new Map();
  const under = [];
  const over = [];
  // A petal's circles are about the two ends of the side its triangles share, and its tips are their far corners
  const petal = (x, y, family) => {
    const i = SIX.findIndex(([a, b]) => a === y[0] - x[0] && b === y[1] - x[1]);
    return { a: x, b: y, tips: [step(x, i + 1), step(x, i - 1)], family };
  };
  for (const { t, x, y, other } of mates.values()) {
    const [xs, ys, others] = [turns([x]), turns([y]), turns(other)];
    turns(t).forEach((c, i) => {
      const p = petal(xs[i][0], ys[i][0], orbit(t));
      over.push(p);
      owner.set(nameOf(...c), p);
      owner.set(nameOf(...others[i]), p);
    });
  }
  // One left over gets a petal too, under its neighbours'
  for (const [key, t] of triangles) {
    if (owner.has(key)) continue;
    const { x, y } = across(t)[0];
    const p = petal(x, y, orbit(t));
    owner.set(key, p);
    under.push(p);
  }
  const petals = [...under, ...over];
  const place = new Map(petals.map((p, i) => [p, i]));
  const slims = [...edges.values()].map(([a, b]) => {
    const { tips } = petal(a, b, '');
    const of = [...new Set(tips.map(c => owner.get(nameOf(a, b, c))).filter(Boolean))].map(p => place.get(p));
    return { a, b, tips, of };
  });
  return { petals, slims };
}

// How well circles sit on what is worn, less being better. Judged on a disc about the centre, in short edges,
// so it is the same on every product. `target` is how much of it they should cover.
const SEEN = 0.62;
const SPOTS = [];
for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) if (Math.hypot(x, y) <= 6.2) SPOTS.push([x / 10, y / 10]);

/** @type {(circles: { x: number, y: number, k: number }[], target: number) => number} */
export function lopsided(circles, target) {
  const near = circles.filter(c => Math.hypot(c.x, c.y) < SEEN + c.k);
  const sides = [0, 0, 0, 0];
  const all = [0, 0, 0, 0];
  let [covered, mx, my, middle, middles] = [0, 0, 0, 0, 0];
  for (const [x, y] of SPOTS) {
    const on = near.some(c => (c.x - x) ** 2 + (c.y - y) ** 2 < c.k * c.k) ? 1 : 0;
    const side = (x < 0 ? 0 : 1) + (y < 0 ? 0 : 2);
    all[side]++;
    sides[side] += on;
    covered += on;
    mx += on * x;
    my += on * y;
    if (Math.hypot(x, y) < 0.27) {
      middles++;
      middle += on;
    }
  }
  if (!covered) return 9;
  const thin = Math.min(...sides.map((n, i) => n / all[i]));
  return (
    Math.abs(covered / SPOTS.length - target) +
    (2.5 * Math.hypot(mx, my)) / covered / SEEN +
    2 * Math.max(0, 0.25 - thin) +
    Math.max(0, 0.45 - middle / middles)
  );
}

/** @type {(p: Point, k: number, turned: boolean) => Point} */
export const place = ([a, b], k, turned) => {
  const [x, y] = [(a + b / 2) * k, b * H * k];
  return turned ? [-y, x] : [x, y];
};
