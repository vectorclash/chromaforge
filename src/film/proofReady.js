// The next Generate and the next Shuffle, made while the page rests (2026-12-22, Aaron on his phone:
// "sometimes there is a longish pause before generate or shuffle are complete"). A new piece hunts
// for its place in the nebula, 1 to 16 tries (render/nebula.js `placement`), so how long it takes is
// luck: 12 to 200ms of hunting on an M4 Max. Changing the hunt would change saved artwork, so the
// work is done early instead. A press uses up one of the two; only that one is made again.
import { useEffect, useRef } from 'react';
import { generateArtwork } from '../render/generateArtwork';
import { prepareNebula } from '../render/nebula';
import { PRIORITY_LOW } from '../render/renderOffThread';

const PRIORITY_PLATE = 4; // ahead of the preview and the shirt, which are seen after it
const next = { new: null, hack: null };
const SHEETS = new WeakMap(); // design -> { size, blob, done }
let plate = null; // the plate's size, as last asked for

/** The piece made ahead for `kind` under the same settings (`key`), or a fresh one. */
export function take(kind, key, build) {
  const made = next[kind]?.key === key ? next[kind].made : null;
  next[kind] = null;
  return made ?? build();
}

/** The plate's print of `design`: the one made ahead, or rendered now, whichever lands first. */
export function platePrint(design, w, h, render, signal) {
  plate = [w, h];
  const early = SHEETS.get(design);
  const hit = early?.size === `${w}x${h}` ? early : null;
  if (hit?.done) return hit.blob;
  const rest = new AbortController();
  signal.addEventListener('abort', () => rest.abort(), { once: true });
  const fresh = render(design, w, h, { priority: PRIORITY_PLATE, signal: rest.signal });
  if (!hit) return fresh;
  // Still being made: it may be nearly there, or still waiting its turn
  return Promise.any([hit.blob, fresh]).then(blob => {
    rest.abort();
    return blob;
  });
}

async function prepare(kind, key, build, designOf, render, signal) {
  if (next[kind]?.key === key) return;
  const made = build();
  const design = designOf(made);
  next[kind] = { key, made };
  const [w, h] = plate;
  const sheet = {
    size: `${w}x${h}`,
    blob: render(design, w, h, { priority: PRIORITY_LOW }),
    done: false
  };
  SHEETS.set(design, sheet);
  try {
    await sheet.blob;
    sheet.done = true;
    // Generate also shows the piece's layers one by one (proofMotion), from the page's own copy
    if (kind === 'new' && !signal.aborted)
      await prepareNebula(
        generateArtwork(
          design.seed,
          Math.round(w / 2),
          Math.round(h / 2),
          design.colors,
          design.settings
        )
      );
  } catch (e) {
    console.warn('Could not make the next piece early:', e);
    SHEETS.delete(design);
  }
}

/**
 * Keeps both ready whenever `idle`. `key` names the settings they are made under.
 * @param {{ idle: boolean, key: string, makeNew: () => any, makeHack: () => any, designOf: (made: any) => any, render: any }} props
 */
export function useReady({ idle, key, makeNew, makeHack, designOf, render }) {
  const now = useRef(null);
  now.current = { makeNew, makeHack, designOf, render };
  useEffect(() => {
    if (!idle) return undefined;
    const stop = new AbortController();
    const t = setTimeout(async () => {
      const { signal } = stop;
      for (const [kind, build] of /** @type {const} */ ([
        ['new', 'makeNew'],
        ['hack', 'makeHack']
      ])) {
        if (signal.aborted || !plate || document.hidden) return;
        const n = now.current;
        await prepare(kind, key, n[build], n.designOf, n.render, signal);
      }
    }, 150);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [idle, key]);
}
