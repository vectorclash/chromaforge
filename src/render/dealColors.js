// Colors that suit each other, dealt for a piece nobody chose any for, and by a reroll of its colors.
import tinycolor from 'tinycolor2';
import { makeRng } from './prng';

// Hue steps that hold together, in the order the piece's gradient walks them
const SETS = [
  [0, 28, 60, 180, 208, 236], // neighbors, then their opposites
  [0, 40, 120, 160, 240, 280], // three pairs
  [0, 50, 100, 150, 200, 250], // a long run
  [0, 150, 185, 215, 330, 350] // one color against a cool or warm family
];

// With two or three colors every one has to count: right across the wheel from each other
const FEW = [
  [0, 120, 240],
  [0, 150, 210],
  [0, 160, 260]
];
const THREE = 1 / 6; // how often a new piece is dealt three colors

// Hues are dealt on a painter's wheel, [its angle, the screen's]. The screen's own gives a fifth of itself to one
// neon green, which was then in most of what was dealt, and little to red, orange and yellow.
const WHEEL = [[0, 0], [45, 22], [85, 44], [110, 57], [135, 88], [165, 152], [195, 180], [230, 204], [265, 230], [295, 264], [325, 304], [360, 360]];
export const paint = angle => {
  const a = ((angle % 360) + 360) % 360;
  const i = WHEEL.findIndex(([to]) => to > a);
  const [a0, h0] = WHEEL[i - 1];
  const [a1, h1] = WHEEL[i];
  return h0 + ((a - a0) / (a1 - a0)) * (h1 - h0);
};
/** Where a hue of the screen's lies on the painter's wheel. */
export const unpaint = hue => {
  const h = ((hue % 360) + 360) % 360;
  const i = WHEEL.findIndex(([, to]) => to > h);
  const [a0, h0] = WHEEL[i - 1];
  const [a1, h1] = WHEEL[i];
  return a0 + ((h - h0) / (h1 - h0)) * (a1 - a0);
};
// A dark yellow is mud: brown or deep green in its place, and a middling one lighter
export const clean = ({ h, s, l }) => {
  if (h < 38 || h > 105) return { h, s, l };
  if (l < 0.42) return { h: h < 66 ? 20 : 155, s, l };
  return { h, s, l: Math.max(l, 0.52) };
};

const VIVID = [0.82, 1];
// Alternating, so two hues that land close still differ in weight
const bright = (i, near) => (i % 2 ? near(0.58, 0.66) : near(0.44, 0.54));

// What a set of four or more is like. One recipe for all of them made every piece the same full-strength rainbow
// (Aaron, 2026-12-29: "a bit too uniform"). Each gives `n` colors as { h, s, l }, h counted from the set's first
// hue, and always holds hues far apart: a piece all in one color is what dealing is there to prevent.
export const LOOKS = {
  // All round the wheel, everything at full strength
  wheel: (n, near, rng) => {
    const steps = SETS[Math.floor(rng() * SETS.length)];
    const list = Array.from({ length: n }, (_, i) => ({ h: steps[i] + near(-10, 10), s: near(...VIVID), l: bright(i, near) }));
    if (rng() < 0.5) Object.assign(list[0], { s: 0.75, l: near(0.16, 0.26) });
    if (rng() < 0.5) Object.assign(list[n - 1], { s: 0.9, l: near(0.9, 0.95) });
    return list;
  },
  // One family, and a color or two from across the wheel
  spark: (n, near, rng) => {
    const width = near(70, 115);
    const sparks = n > 4 ? 2 : 1;
    const far = near(150, 210);
    const at = 1 + Math.floor(rng() * (n - sparks));
    let k = 0;
    return Array.from({ length: n }, (_, i) =>
      i >= at && i < at + sparks
        ? { h: far + (i - at) * near(18, 40), s: near(0.92, 1), l: near(0.52, 0.62) }
        : { h: (width * k) / (n - sparks - 1), s: near(0.7, 0.95), l: [0.2, 0.48, 0.64, 0.36, 0.8][k++] + near(-0.05, 0.05) }
    );
  },
  // Two families facing each other, each from dark to light
  split: (n, near) => {
    const far = near(110, 180);
    const half = Math.ceil(n / 2);
    return Array.from({ length: n }, (_, i) => {
      const second = i >= half;
      const k = second ? i - half : i;
      return { h: (second ? far : 0) + k * near(18, 34), s: near(0.72, 1), l: [0.28, 0.52, 0.76][second ? 2 - k : k] + near(-0.06, 0.06) };
    });
  },
  // Night: deep colors, and two that glow
  deep: (n, near, rng) => {
    const far = near(120, 200);
    const at = 1 + Math.floor(rng() * (n - 2));
    return Array.from({ length: n }, (_, i) =>
      i === at || i === at + 1
        ? { h: far + (i - at) * near(70, 120), s: near(0.92, 1), l: near(0.54, 0.64) }
        : { h: i * near(20, 36), s: near(0.65, 0.95), l: near(0.15, 0.32) }
    );
  },
  // Day: light colors, and one or two that hold them down
  pale: (n, near) => {
    const run = near(52, 72);
    return Array.from({ length: n }, (_, i) =>
      i === 0
        ? { h: near(180, 240), s: near(0.7, 0.95), l: near(0.2, 0.34) }
        : i === 2
          ? { h: i * run, s: near(0.88, 1), l: near(0.52, 0.6) }
          : { h: i * run, s: near(0.75, 1), l: near(0.74, 0.88) }
    );
  },
  // Dust: quiet colors, and one at full strength
  dusty: (n, near, rng) => {
    const loud = Math.floor(rng() * n);
    const run = near(52, 72);
    return Array.from({ length: n }, (_, i) =>
      i === loud
        ? { h: i * run + 120, s: near(0.9, 1), l: near(0.5, 0.6) }
        : { h: i * run, s: near(0.3, 0.55), l: [0.24, 0.55, 0.74, 0.4, 0.84, 0.6][i] + near(-0.05, 0.05) }
    );
  }
};
// How often each is dealt, of 100
const ODDS = { wheel: 26, spark: 20, split: 20, deep: 13, pale: 12, dusty: 9 };

const pickLook = roll => {
  let left = roll * 100;
  return Object.keys(ODDS).find(name => (left -= ODDS[name]) < 0) ?? 'wheel';
};

/** `n` colors that suit each other: three or fewer from right across the wheel, more in one of the LOOKS. */
export function rollColors(n, rng = Math.random, look = pickLook(rng())) {
  const near = (lo, hi) => Math.round((lo + rng() * (hi - lo)) * 100) / 100;
  const base = rng() * 360;
  const way = rng() < 0.5 ? 1 : -1;
  let list;
  if (n < 4) {
    const steps = FEW[Math.floor(rng() * FEW.length)];
    list = Array.from({ length: n }, (_, i) => ({ h: steps[i], s: near(...VIVID), l: bright(i, near) }));
    if (n > 2 && rng() < 0.5) Object.assign(list[0], { s: 0.75, l: near(0.16, 0.26) });
  } else list = LOOKS[look](n, near, rng);
  return list.map(c =>
    tinycolor(clean({ ...c, h: paint(base + way * c.h) }))
      .toHexString()
      .toUpperCase()
  );
}

/**
 * The colors a new piece with this seed is written down with when nobody chose any: always the same ones.
 * Not its background's own three, which is what was written down until 2026-12-25: with no colors stated every
 * layer finds its own, but stated, those three were all that the shapes, stars and nebula had, and they can lie 8
 * degrees apart. A third of all new pieces came out in one color (Aaron: "way more than should be").
 */
export function dealColors(seed) {
  const rng = makeRng(`${seed}-dealt`);
  const n = 4 + Math.floor(rng() * 3);
  // Now and then only three, always far apart (Aaron: "the occasional 3 color ... not near as many as before")
  return rollColors(makeRng(`${seed}-dealt-three`)() < THREE ? 3 : n, rng);
}
