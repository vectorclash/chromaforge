// A seed for new work. "Random" nebula can land on none, and a new piece never should (Aaron, 2026-12-26: without
// shapes or a nebula "it's mostly stripes"). The amount comes from the seed, so the seed is what is chosen: the
// odds themselves stay put, since saved pieces are redrawn from them.
import { generateNebula } from './nebula';
import { randomSeed } from './prng';

/** What nebula a seed gets at this amount. */
export const nebulaPlan = (seed, amount = 'auto') =>
  generateNebula({ seed, colors: ['#FFFFFF', '#000000'], width: 16, height: 9 }, { amount });

/** A random seed; with the amount left to chance, one that has a nebula. */
export function newSeed(amount = 'auto') {
  let seed = randomSeed();
  while (amount === 'auto' && !nebulaPlan(seed).strength) seed = randomSeed();
  return seed;
}
