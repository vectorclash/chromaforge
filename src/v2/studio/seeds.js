// Seeds whose nebula finds its place at once (2026-12-22, Aaron on his phone: "sometimes there is a
// longish pause before generate or shuffle are complete"). A piece tries up to 16 places for its
// nebula until one covers the right share of the frame (render/nebula.js `placement`), so how long it
// takes is luck. A seed is ours to choose, so its first place is looked at small and rough before it
// is used. Making the next pieces ahead at rest was tried first and rejected the same day: on the
// phone the background renders put pauses between every step ("it feels very buggy now").
import { generateNebula } from '../../render/nebula';
import { nebula2dRows } from '../../render/nebula2dCpu';
import { makeRng, randomSeed } from '../../render/prng';
import { color } from '../tokens';

export const PRIORITY_PLATE = 4; // ahead of the preview and the shirt, which are seen after it

// How far the first place's cover is from the one wanted
function miss(seed, cover, w, h, octaves) {
  const r = makeRng(`${seed}-nebula-0`);
  const loc = [r() * 400 - 200, r() * 400 - 200, r() * 400 - 200];
  const gas = nebula2dRows(loc, w, h, octaves, 0, h, new Float32Array(w * h));
  return Math.abs(gas.reduce((n, v) => n + (v > 0.3 ? 1 : 0), 0) / gas.length - cover);
}

const planOf = (seed, amount) =>
  generateNebula(
    { seed, colors: [color.white[0], color.black[0]], width: 16, height: 9 },
    { amount }
  );

// Looks at one seed at a time (`next`), until `seed` is good or it has looked at enough
function search(amount) {
  const first = randomSeed();
  // The first seed settles how much nebula, so none and faint stay as common as they were
  const { tier, strength } = planOf(first, amount);
  const s = { seed: first, off: Infinity, done: !strength, tries: 0 };
  let at = first;
  s.next = () => {
    const p = planOf(at, amount);
    if (p.tier === tier && miss(at, p.cover, 16, 9, 3) < 0.1) {
      const off = miss(at, p.cover, 24, 14, 4);
      if (off < s.off) Object.assign(s, { seed: at, off });
    }
    s.done = s.off < 0.04 || ++s.tries >= 80;
    at = randomSeed();
  };
  return s;
}

// One seed waiting per amount, looked for a millisecond or two at a time once the page is quiet, so
// a press starts at once
const waiting = new Map();
export function stockSeeds(amounts) {
  let t = 0;
  const step = () => {
    const amount = amounts.find(a => !waiting.get(a)?.done);
    if (!amount) return;
    if (!waiting.has(amount)) waiting.set(amount, search(amount));
    else waiting.get(amount).next();
    t = window.setTimeout(step, 24);
  };
  t = window.setTimeout(step, 1200);
  return () => clearTimeout(t);
}

/** A random seed for a piece with these geometry settings. */
export function readySeed(geometry) {
  const amount = geometry?.nebulaAmount ?? 'auto';
  const s = waiting.get(amount) ?? search(amount);
  waiting.delete(amount);
  // Not found yet (pressed twice in a row): a few more looks, then the best so far
  for (let i = 0; i < 6 && !s.done; i++) s.next();
  return s.seed;
}
