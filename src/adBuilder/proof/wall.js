// The pieces on the Explainer's wall: fresh ones, each with a look of its own.
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../../render/designSettings';
import { PALETTE_PRESETS } from '../../render/palettePresets';
import { nebulaLook, starLook } from '../../render/shuffleDesign';

/**
 * A varied palette and geometry for one wall card, from its own stream. `style` comes from the
 * caller, which takes the styles in turn: picked at random, one could all but miss a whole wall.
 */
export function wallStyle(rng, style) {
  const pick = a => a[Math.floor(rng() * a.length)];
  // About half keep the generator's own palette; the rest take a curated one, in a shuffled order
  // (the stops' order is the gradient's), sometimes only part of it.
  let colors = [];
  if (rng() < 0.5) {
    const preset = pick(PALETTE_PRESETS).colors.slice();
    for (let i = preset.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [preset[i], preset[j]] = [preset[j], preset[i]];
    }
    colors = preset.slice(0, Math.max(2, preset.length - Math.floor(rng() * 3)));
  }
  // Every style the studio has (in turn, see above), loose or symmetric, small to overflowing; sometimes the pinned
  // hexagon. These are the lattice model's controls (the studio's default model since 2026-11-20):
  // Symmetry is `coherence`, Shapes `density`, Scale the scaleMin..scaleMax range. The classic
  // model's Size and Spread do nothing there, so varying them left the wall one look repeated.
  const symmetric = rng() < 0.45;
  const hex = rng() < 0.25;
  const scaleMin = 0.1 + 0.5 * rng();
  const geometry = {
    ...STUDIO_DEFAULT_GEOMETRY_SETTINGS,
    style,
    present: true,
    coherence: symmetric ? 0.5 + 0.5 * rng() : 0.3 * rng(),
    scaleMin,
    scaleMax: Math.min(1, scaleMin + 0.15 + 0.5 * rng()),
    density: 0.55 + 0.45 * rng(),
    ...(hex ? { pointsMin: 6, pointsMax: 6 } : {}),
    // The stars and the nebula too, drawn last so a saved ad's wall keeps its palettes and figures.
    ...(rng() < 0.6 ? starLook(rng) : null),
    ...(rng() < 0.5 ? nebulaLook(rng) : null)
  };
  return { colors, settings: { geometry } };
}
