// Rerolling one layer of a piece and leaving the rest alone (2026-12-22, Aaron: "I love being able to
// reroll all the individual parts"). Shared by the studio's tabs and the homepage's layers. Every
// other layer keeps its place because a design's layers draw from separate random streams.
import tinycolor from 'tinycolor2';
import { clean, paint, unpaint } from '../../render/dealColors';
import { GEOMETRY_STYLES, SYMMETRY_MODES } from '../../render/designSettings';
import { randomSeed } from '../../render/prng';
import { nebulaLook, starDeal } from '../../render/shuffleDesign';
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
    ...starDeal(Math.random)
  }),
  nebula: () => {
    const { chance: _odds, ...look } = nebulaLook(Math.random);
    return { ...look, nebulaSeed: readySeed(look) };
  }
};

// What one color can be: how strong and how light, and how often it comes up where the set has none like it
const KINDS = {
  vivid: { s: [0.85, 1], l: [0.46, 0.64], odds: 1.5 },
  deep: { s: [0.65, 0.95], l: [0.16, 0.32], odds: 1 },
  light: { s: [0.7, 1], l: [0.76, 0.93], odds: 1 },
  dusty: { s: [0.3, 0.55], l: [0.4, 0.72], odds: 0.6 }
};
const kindOf = ({ s, l }) => (l < 0.36 ? 'deep' : l > 0.72 ? 'light' : s < 0.6 ? 'dusty' : 'vivid');

const pickBy = pairs => {
  let left = Math.random() * pairs.reduce((n, [, w]) => n + w, 0);
  return (pairs.find(([, w]) => (left -= w) < 0) ?? pairs[0])[0];
};
// How far apart two colors look, roughly: 0 to 765, green counting most
const apart = (a, b) => {
  const [x, y] = [tinycolor(a).toRgb(), tinycolor(b).toRgb()];
  return Math.sqrt(2 * (x.r - y.r) ** 2 + 4 * (x.g - y.g) ** 2 + 3 * (x.b - y.b) ** 2);
};
const APART = 130; // nearer than this, a color reads as one that is already there

/**
 * `count` colors that suit the others in the set, new ones on every call: hues in the gaps between theirs, the wide
 * ones oftener, and mostly of the kinds the set is made of (Aaron, 2026-12-29: it was always the same five).
 */
export function suggest(inks, at, count = 5) {
  const others = inks.filter((_, i) => i !== at);
  const rest = others.map(c => tinycolor(c).toHsl());
  const hues = rest
    // Black, white and gray have no hue to keep clear of
    .filter(c => c.s > 0.15 && c.l > 0.08 && c.l < 0.95)
    .map(c => unpaint(c.h))
    .sort((a, b) => a - b);
  const gaps = hues.length
    ? hues.map((h, i) => [h, (hues[(i + 1) % hues.length] - h + 360) % 360 || (hues.length > 1 ? 0 : 360)])
    : [[0, 360]];
  const used = {};
  const draw = () => {
    const kind = pickBy(
      Object.entries(KINDS).map(([name, k]) => [
        name,
        (k.odds + rest.filter(c => kindOf(c) === name).length) / (1 + 2 * (used[name] ?? 0))
      ])
    );
    const [from, wide] = pickBy(gaps.map(g => [g, g[1] ** 2 + 1]));
    const { s, l } = KINDS[kind];
    const hsl = clean({ h: paint(from + wide * near(0.2, 0.8)), s: near(...s), l: near(...l) });
    return { kind, hex: tinycolor(hsl).toHexString().toUpperCase() };
  };
  const out = [];
  while (out.length < count) {
    // The first that stands clear of everything there and of the one it replaces, or the clearest of a dozen
    const there = [...inks, ...out];
    let best = null;
    for (let i = 0; i < 12 && !(best?.room >= APART); i++) {
      const c = draw();
      const room = Math.min(...there.map(v => apart(v, c.hex)));
      if (!best || room > best.room) best = { ...c, room };
    }
    used[best.kind] = (used[best.kind] ?? 0) + 1;
    out.push(best.hex);
  }
  return out;
}

/** The set with color `at` changed for one that suits the rest. */
export function recolor(inks, at) {
  const [next] = suggest(inks, at, 1);
  return inks.map((c, i) => (i === at ? next : c));
}
