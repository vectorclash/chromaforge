// Rerolling one layer of a piece and leaving the rest alone (2026-12-22, Aaron: "I love being able to
// reroll all the individual parts"). Shared by the studio's tabs and the homepage's layers. Every
// other layer keeps its place because a design's layers draw from separate random streams.
import tinycolor from 'tinycolor2';
import { GEOMETRY_STYLES } from '../../render/designSettings';
import { nebulaLook, starLook } from '../../render/shuffleDesign';

const near = (lo, hi) => Math.round((lo + Math.random() * (hi - lo)) * 100) / 100;
const pickOf = list => list[Math.floor(Math.random() * list.length)];
// Settings to change, by layer
export const REROLL = {
  shapes: () => {
    const pointsMin = 3 + Math.floor(Math.random() * 6);
    const ringsMin = 1 + Math.floor(Math.random() * 4);
    const scaleMin = near(0, 0.6);
    return {
      style: pickOf(GEOMETRY_STYLES),
      coherence: near(0, 1),
      density: near(0.4, 1),
      pointsMin,
      pointsMax: Math.min(12, pointsMin + Math.floor(Math.random() * 5)),
      ringsMin,
      ringsMax: Math.min(6, ringsMin + Math.floor(Math.random() * 3)),
      scaleMin,
      scaleMax: Math.min(1, scaleMin + near(0.1, 0.5))
    };
  },
  stars: () => starLook(Math.random),
  nebula: () => {
    const { chance: _odds, ...look } = nebulaLook(Math.random);
    return look;
  }
};

// Hue steps that hold together, in the order the piece's gradient walks them
const SETS = [
  [0, 28, 60, 180, 208, 236], // neighbors, then their opposites
  [0, 40, 120, 160, 240, 280], // three pairs
  [0, 50, 100, 150, 200, 250], // a long run
  [0, 150, 185, 215, 330, 350] // one color against a cool or warm family
];

/** `n` colors that suit each other. Three in four sets get a dark end, a light end, or both. */
export function rollColors(n) {
  const base = Math.random() * 360;
  const way = Math.random() < 0.5 ? 1 : -1;
  const steps = pickOf(SETS);
  const list = Array.from({ length: n }, (_, i) => ({
    h: (base + way * steps[i % steps.length] + 720) % 360,
    s: near(0.82, 1),
    // Alternating, so two hues that land close still differ in weight
    l: i % 2 ? near(0.58, 0.66) : near(0.44, 0.54)
  }));
  if (n > 2 && Math.random() < 0.5) Object.assign(list[0], { s: 0.75, l: near(0.16, 0.26) });
  if (n > 2 && Math.random() < 0.5) Object.assign(list[n - 1], { s: 0.9, l: near(0.9, 0.95) });
  return list.map(c => tinycolor(c).toHexString().toUpperCase());
}

// Colors that suit the others: hues in the widest gaps between them, light where the set is dark
export function suggest(inks, at) {
  const rest = inks.filter((_, i) => i !== at).map(c => tinycolor(c).toHsl());
  const hues = rest
    .filter(c => c.s > 0.15)
    .map(c => c.h)
    .sort((a, b) => a - b);
  const gaps = hues.length
    ? hues.map((h, i) => [h, (hues[(i + 1) % hues.length] - h + 360) % 360 || 360])
    : [[0, 360]];
  gaps.sort((a, b) => b[1] - a[1]);
  const mean = rest.reduce((n, c) => n + c.l, 0) / (rest.length || 1);
  const l = mean > 0.55 ? 0.42 : 0.6;
  const [h, g] = gaps[0];
  const [h2, g2] = gaps[1] ?? [h + 40, g];
  return [
    { h: h + g / 2, s: 0.92, l },
    { h: h + g / 3, s: 0.9, l: l + 0.04 },
    { h: h2 + g2 / 2, s: 0.92, l },
    { h: h + g / 2, s: 0.75, l: 0.18 },
    { h: h2 + g2 / 2, s: 0.8, l: 0.94 }
  ].map(c =>
    tinycolor({ ...c, h: c.h % 360 })
      .toHexString()
      .toUpperCase()
  );
}

/** The set with color `at` changed for one that suits the rest. */
export function recolor(inks, at) {
  const next = pickOf(suggest(inks, at).filter(c => c !== inks[at]));
  return inks.map((c, i) => (i === at ? next : c));
}
