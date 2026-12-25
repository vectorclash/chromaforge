// The Queue's "Add variations": new designs from the one in the panel, each its own seed, with the
// layers ticked under Vary changed as well. Each thing varied is dealt like a deck of cards, every
// one used before any repeats, so a small pack still shows the range.
import { randomSeed } from '../render/prng';
import {
  GEOMETRY_STYLES,
  resolveGeometryStyle,
  getGeometrySettings
} from '../render/designSettings';
import { NEBULA_LOOKS, STAR_LOOKS } from '../render/shuffleDesign';
import { PALETTE_PRESETS } from '../render/palettePresets';

export const VARY_DEFAULTS = { geometry: true, stars: true, nebula: true, colors: false };

function deck(list, rng) {
  let left = [];
  let last;
  return () => {
    if (!left.length) {
      left = list.slice();
      for (let i = left.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [left[i], left[j]] = [left[j], left[i]];
      }
      // Not the same card twice running across a reshuffle
      if (left.length > 1 && left[left.length - 1] === last) left.reverse();
    }
    return (last = left.pop());
  };
}

// Each shape's styles; the plain cloud also comes as plain gas here, the nebula most people know.
/** @type {Record<string, string[]>} */
const STYLES_OF = { cloud: ['photo'] };
for (const [shape, styles] of /** @type {[string, string[]][]} */ (NEBULA_LOOKS))
  STYLES_OF[shape] = [...new Set([...(STYLES_OF[shape] || []), ...styles])];
const SHAPES = Object.entries(STYLES_OF);

/**
 * @param {{ seed: string, colors?: string[], settings?: any }} design
 * @param {number} count
 * @param {{ geometry?: boolean, stars?: boolean, nebula?: boolean, colors?: boolean }} vary
 * @returns {{ seed: string, colors: string[], settings: any }[]}
 */
export function makeVariations(design, count, vary = VARY_DEFAULTS, rng = Math.random) {
  const between = (lo, hi) => Math.round((lo + rng() * (hi - lo)) * 100) / 100;
  const own = getGeometrySettings(resolveGeometryStyle(design.seed, design.settings)).style;
  const firstStyle = Math.max(0, GEOMETRY_STYLES.indexOf(own));
  const telescope = deck(['hubble', 'webb', 'roman'], rng);
  const starStyle = deck(['photo', ...STAR_LOOKS], rng);
  const nebula = deck(SHAPES, rng);
  const palette = deck([[], ...PALETTE_PRESETS.map(p => p.colors)], rng);
  const used = {}; // nebula styles so far, so the least seen is drawn next
  return Array.from({ length: count }, (_, i) => {
    const geometry = {};
    if (vary.geometry) geometry.style = GEOMETRY_STYLES[(firstStyle + i) % GEOMETRY_STYLES.length];
    if (vary.stars)
      Object.assign(geometry, {
        starType: telescope(),
        starStyle: starStyle(),
        starLength: between(2.5, 4.5),
        starDetail: between(1, 1.8),
        starLinks: rng() < 0.35,
        starsOnTop: true
      });
    if (vary.nebula) {
      const [nebulaShape, styles] = nebula();
      const least = Math.min(...styles.map(s => used[s] || 0));
      const fresh = styles.filter(s => (used[s] || 0) === least);
      const nebulaStyle = fresh[Math.floor(rng() * fresh.length)];
      used[nebulaStyle] = (used[nebulaStyle] || 0) + 1;
      Object.assign(geometry, {
        nebulaAmount: 'full',
        nebulaShape,
        nebulaStyle,
        nebulaSize: between(0.6, 1.2),
        nebulaEdges: between(0, 0.4),
        nebulaFront: rng() < 0.4
      });
    }
    const settings = design.settings ? JSON.parse(JSON.stringify(design.settings)) : null;
    return {
      seed: randomSeed(),
      colors: (vary.colors ? palette() : design.colors || []).slice(),
      settings: Object.keys(geometry).length
        ? { ...settings, geometry: { ...settings?.geometry, ...geometry } }
        : settings
    };
  });
}

/** A queued loop's look in a few words: "mosaic · webb chord stars · swirl contours nebula". */
export function describeLook(design) {
  const g = getGeometrySettings(resolveGeometryStyle(design.seed, design.settings));
  const parts = [/** @type {string} */ (g.style)];
  if (g.starType !== 'classic')
    parts.push(`${g.starType}${g.starStyle === 'photo' ? '' : ` ${g.starStyle}`} stars`);
  const nebula = [
    g.nebulaShape !== 'cloud' && g.nebulaShape,
    g.nebulaStyle !== 'photo' && g.nebulaStyle
  ].filter(Boolean);
  if (g.nebulaAmount === 'none') parts.push('no nebula');
  else if (nebula.length) parts.push(`${nebula.join(' ')} nebula`);
  return parts.join(' · ');
}
