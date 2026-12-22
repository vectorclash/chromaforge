// Shuffle takes the page over (2026-12-22, Aaron: "like the ui is being hacked... just different
// than the normal generate"). It is what Shuffle does anyway: it ignores your settings and uses its
// own. The page turns negative in blocks, its text corrupts and its panels jump out of line; the new
// piece tears in underneath (Plate's `isHack`), and the page is handed back. The readout says what
// was overridden, from the real difference between your settings and what Shuffle chose.
//
// The negative is ONE flip in and one out per press, never a strobe: large areas flashing more than
// three times a second can set off seizures. Only small things flicker.
import React, { useEffect, useRef, useState } from 'react';
import { PALETTE_PRESETS, isPresetPalette } from '../render/palettePresets';
import { calm, play, tempo } from './proofMotion';

const cap = v => v.charAt(0).toUpperCase() + v.slice(1);
const NOISE = '0123456789ABCDEF#/_+=<>';
// What can be knocked out of line: whole panels, so nothing is torn from its label
const PANELS =
  '.top > *, .plate, .cap-main > *, .layers > *, .coloring, .shirt, .understrip > *, .mode, .seps > *, .ticket, .actions';

/** What a shuffle (`p`, from shuffleDesign) changed about `mine`, as lines to show. */
export function overrides(p, mine, design) {
  const a = mine.geometry;
  const g = design.settings.geometry;
  const other = (...keys) => keys.some(k => p.geometry[k] !== a[k]);
  const lines = [];
  if (p.colors) {
    const named = PALETTE_PRESETS.find(x => isPresetPalette(x, p.colors));
    lines.push(['Colors', named ? named.name : `${p.colors.length} of its own`]);
  }
  if (other('style', 'coherence', 'scaleMin', 'scaleMax'))
    lines.push(['Shapes', `${cap(g.style)}, ${Math.round(g.coherence * 100)}% symmetry`]);
  if (other('starStyle', 'starType', 'starLength'))
    lines.push(['Stars', `${cap(g.starStyle)} by ${cap(g.starType)}`]);
  if (other('nebulaShape', 'nebulaStyle', 'nebulaAmount'))
    lines.push(['Nebula', `${cap(g.nebulaShape)}, ${g.nebulaStyle}`]);
  return lines;
}

// Wide, uneven bars covering w x h, each with the moment it turns
function bars(w, h) {
  const out = [];
  for (let y = 0; y < h;) {
    const bh = Math.min(h - y, 14 + Math.floor(Math.random() ** 2 * 90));
    for (let x = 0; x < w;) {
      const bw = Math.min(w - x, 120 + Math.floor(Math.random() * w * 0.5));
      out.push({ x, y, w: bw, h: bh, t: Math.random() });
      x += bw;
    }
    y += bh;
  }
  return out.sort((a, b) => a.t - b.t);
}

// Scrambles the text on screen. React never sees it: a node is only put back if nothing else has
// written to it since, so an update that lands meanwhile wins.
function corrupter(root) {
  const nodes = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode;
    const el = n.parentElement;
    if (!n.nodeValue.trim() || el.closest('.sr-only, .override, style')) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || !r.width) continue;
    nodes.push({ n, was: n.nodeValue, now: n.nodeValue });
  }
  return {
    step(amount) {
      for (const k of nodes) {
        if (k.n.nodeValue !== k.now) continue;
        k.now = k.n.nodeValue = [...k.was]
          .map(c =>
            c !== ' ' && Math.random() < amount
              ? NOISE[Math.floor(Math.random() * NOISE.length)]
              : c
          )
          .join('');
      }
    },
    restore() {
      for (const k of nodes) if (k.n.nodeValue === k.now) k.n.nodeValue = k.was;
    }
  };
}

/** Runs while `phase` is 'hack', and hands the page back once the new piece is down. */
export function Takeover({ phase }) {
  const ref = useRef(null);
  const live = useRef(null);
  useEffect(() => {
    if (phase === 'hack' && !live.current && !calm()) {
      const c = ref.current;
      const root = c.parentElement;
      const g = c.getContext('2d');
      [c.width, c.height] = [innerWidth, innerHeight];
      c.style.display = 'block';
      g.fillStyle = '#fff';
      const cells = bars(c.width, c.height);
      const text = corrupter(root);
      const panels = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(PANELS)]);
      let n = 0;
      let tick = -1;
      let out = 0; // when the page began to be handed back
      const straighten = () => panels.forEach(p => (p.style.translate = ''));
      const run = { done: false, stop: () => {} };
      live.current = run;
      const end = () => {
        text.restore();
        straighten();
        c.style.display = 'none';
        live.current = null;
      };
      const stop = play(t => {
        while (n < cells.length && cells[n].t <= t / 0.16) {
          const b = cells[n++];
          g.fillRect(b.x, b.y, b.w, b.h);
        }
        const k = Math.floor(t / 0.06);
        if (!out && k !== tick) {
          tick = k;
          text.step(t < 0.2 ? 0.7 : 0.3);
          if (t < 0.42)
            panels.forEach(p => {
              p.style.translate =
                Math.random() < 0.4 ? `${Math.round((Math.random() - 0.5) * 46)}px 0` : '';
            });
          else straighten();
        }
        // Never longer than this, whatever the render does
        if (!out && t > 0.42 && (run.done || t > 5)) {
          out = t;
          text.restore();
          straighten();
        }
        if (!out) return false;
        const p = (t - out) / 0.2;
        for (const b of cells)
          if (!b.off && b.t <= p) {
            b.off = true;
            g.clearRect(b.x, b.y, b.w, b.h);
          }
        if (p >= 1) end();
        return p >= 1;
      });
      run.stop = () => {
        stop();
        end();
      };
    }
    if (phase === 'done' && live.current) live.current.done = true;
  }, [phase]);
  useEffect(() => () => live.current?.stop(), []);
  return <canvas ref={ref} className="takeover" aria-hidden="true" />;
}

/** What Shuffle changed, over the corner of the plate: up with the takeover, gone a while after. */
export function Override({ lines, phase }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!lines) return setOn(false);
    setOn(true);
    if (phase !== 'done') return undefined;
    const t = setTimeout(() => setOn(false), 3200 * tempo());
    return () => clearTimeout(t);
  }, [lines, phase]);
  if (!on || !lines?.length) return null;
  return (
    <dl className="override data" role="status">
      <dt>Shuffle took over</dt>
      {lines.map(([k, v], i) => (
        <dd key={k} style={/** @type {any} */ ({ '--i': i })}>
          <b>{k}</b> {v}
        </dd>
      ))}
    </dl>
  );
}
