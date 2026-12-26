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

/** `n` colors that suit each other. Three in four sets get a dark end, a light end, or both. */
export function rollColors(n, rng = Math.random) {
  const near = (lo, hi) => Math.round((lo + rng() * (hi - lo)) * 100) / 100;
  const base = rng() * 360;
  const way = rng() < 0.5 ? 1 : -1;
  // Two or three colors only get the start of a set, and some start with neighbors
  const sets = n < 4 ? SETS.filter(s => s[n - 1] >= 120) : SETS;
  const steps = (sets.length ? sets : SETS)[Math.floor(rng() * (sets.length || SETS.length))];
  const list = Array.from({ length: n }, (_, i) => ({
    h: (base + way * steps[i % steps.length] + 720) % 360,
    s: near(0.82, 1),
    // Alternating, so two hues that land close still differ in weight
    l: i % 2 ? near(0.58, 0.66) : near(0.44, 0.54)
  }));
  if (n > 2 && rng() < 0.5) Object.assign(list[0], { s: 0.75, l: near(0.16, 0.26) });
  if (n > 2 && rng() < 0.5) Object.assign(list[n - 1], { s: 0.9, l: near(0.9, 0.95) });
  return list.map(c => tinycolor(c).toHexString().toUpperCase());
}

/**
 * The colors a new piece with this seed is written down with when nobody chose any: always the same ones.
 * Not its background's own three, which is what was written down until 2026-12-25: with no colors stated every
 * layer finds its own, but stated, those three were all that the shapes, stars and nebula had, and they can lie 8
 * degrees apart. A third of all new pieces came out in one color (Aaron: "way more than should be").
 */
export function dealColors(seed) {
  const rng = makeRng(`${seed}-dealt`);
  return rollColors(4 + Math.floor(rng() * 3), rng);
}
