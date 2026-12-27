// Rerolling one layer of a piece and leaving the rest alone (2026-12-22, Aaron: "I love being able to
// reroll all the individual parts"). Shared by the studio's tabs and the homepage's layers. Every
// other layer keeps its place because a design's layers draw from separate random streams.
import tinycolor from 'tinycolor2';
import { GEOMETRY_STYLES, SYMMETRY_MODES } from '../../render/designSettings';
import { randomSeed } from '../../render/prng';
import { nebulaLook, starLook } from '../../render/shuffleDesign';
import { readySeed } from './seeds';

export { rollColors } from '../../render/dealColors';

const near = (lo, hi) => Math.round((lo + Math.random() * (hi - lo)) * 100) / 100;
const pickOf = list => list[Math.floor(Math.random() * list.length)];
// Settings to change, by layer
export const REROLL = {
  shapes: () => {
    const pointsMin = 3 + Math.floor(Math.random() * 6);
    const ringsMin = 1 + Math.floor(Math.random() * 4);
    const scaleMin = near(0, 0.6);
    return {
      shapeSeed: randomSeed(),
      style: pickOf(GEOMETRY_STYLES),
      symmetryMode: pickOf(SYMMETRY_MODES.filter(m => m !== 'original')),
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
  stars: () => ({
    starSeed: randomSeed(),
    ...starLook(Math.random),
    starAmount: near(0.5, 2),
    starSize: near(0.7, 1.5),
    starDust: near(0, 6),
    starCluster: Math.random() < 0.3 ? near(0.3, 1) : 0
  }),
  nebula: () => {
    const { chance: _odds, ...look } = nebulaLook(Math.random);
    return { ...look, nebulaSeed: readySeed(look) };
  }
};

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
