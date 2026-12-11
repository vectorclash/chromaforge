// The homepage hero's Shuffle (2026-12-10): settings for ONE piece, well away from the defaults,
// for a visitor who has never opened the studio. The visitor's own settings are only the starting
// point and are never written to -- the next Generate is theirs again.
//
// Not a roll of every setting: everything changed at once comes out as a mess, and a first-time
// visitor may only press this once or twice. Each shuffle makes one bold change to one layer,
// sometimes a second to another, from combinations that are known to look good.
import { PALETTE_PRESETS } from './palettePresets';

const PALETTE_ODDS = 0.45;
const SECOND_ODDS = 0.5;

const pickFrom = (rng, list) => list[Math.floor(rng() * list.length)];
const within = (rng, lo, hi) => Math.round((lo + rng() * (hi - lo)) * 100) / 100;

// The nebula shapes and the styles that look good in each. Kaleidoscope twice: the boldest of them.
export const NEBULA_LOOKS = [
  ['kaleidoscope', ['contours', 'lines', 'halftone', 'hexagons', 'paper', 'photo']],
  ['kaleidoscope', ['contours', 'lines', 'halftone', 'paper']],
  ['mirror', ['photo', 'paper', 'contours', 'lines']],
  ['swirl', ['photo', 'lines', 'halftone', 'paper']],
  ['spiral', ['photo', 'lines', 'halftone', 'contours']],
  ['streaks', ['photo', 'lines']],
  ['cloud', ['contours', 'lines', 'halftone', 'hexagons', 'paper']]
];
export const STAR_LOOKS = ['chord', 'mirror', 'orbit', 'echo', 'pixel', 'spiro', 'lens'];

// The nebula, drawn and folded. In front, or with little geometry over it: behind a full figure
// nothing of it shows.
export function nebulaLook(rng) {
  const [nebulaShape, styles] = pickFrom(rng, NEBULA_LOOKS);
  const front = rng() < 0.65;
  return {
    nebulaAmount: 'full',
    nebulaShape,
    nebulaStyle: pickFrom(rng, styles),
    nebulaSize: within(rng, 0.6, 1.2),
    nebulaEdges: within(rng, 0, 0.4),
    nebulaFront: front,
    ...(front ? null : { chance: 0.3 })
  };
}

export const starLook = rng => ({
  starType: pickFrom(rng, ['hubble', 'webb', 'roman']),
  starStyle: pickFrom(rng, STAR_LOOKS),
  starLength: within(rng, 2.5, 4.5),
  starDetail: within(rng, 1, 1.8),
  starLinks: rng() < 0.5,
  starsOnTop: true
});

/**
 * @param {{ colors: string[], geometry: object }} chosen the visitor's own settings
 * @returns {{ colors: string[] | null, geometry: object }} colors null = leave the palette alone
 */
export function shuffleDesign(chosen, rng = Math.random) {
  const pick = list => pickFrom(rng, list);
  const nebula = () => nebulaLook(rng);

  // A big, deep, fully symmetric lattice is hundreds of shapes each larger than the canvas, and took
  // Chrome up to 8s to draw; the other styles never do.
  const geometry = () => {
    const style = pick(['lattice', 'mosaic', 'flower', 'golden']);
    return {
      chance: 1,
      style,
      coherence: pick([0.5, 0.8, 1, 1]),
      ...(style === 'lattice'
        ? { scaleMin: 0.2, scaleMax: 0.6, ringsMin: 2, ringsMax: 3, pointsMin: 5, pointsMax: 9, density: 0.6 }
        : { scaleMin: 0.6, scaleMax: 1 })
    };
  };

  const stars = () => starLook(rng);

  const first = pick([nebula, nebula, nebula, geometry, stars]);
  const second = rng() < SECOND_ODDS ? pick([nebula, geometry, stars].filter(f => f !== first)) : null;
  return {
    colors: rng() < PALETTE_ODDS ? pick(PALETTE_PRESETS).colors.slice() : null,
    geometry: { ...chosen.geometry, ...(second ? second() : null), ...first() }
  };
}
