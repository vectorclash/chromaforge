// Shuffle takes the artwork over (2026-12-22, Aaron: "like the ui is being hacked... using the
// game's own aesthetic"). It is what Shuffle does anyway: it ignores your settings and uses its own.
// The first version inverted the page, scrambled its text and knocked its panels about: "it is too
// much". The scenes he meant (Marathon's AIs overriding the menus) do none of that. Flat square
// pixels grow over the picture in clumps, in one colour; it holds, crossed by a dark band with a
// short label whose id keeps cycling; then the pixels scatter away to the last few squares. The
// interface itself never moves. The colour, the label and the pattern here are ours: the new
// piece's own colour and its own seed.
import React, { useEffect, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { PALETTE_PRESETS, isPresetPalette } from '../render/palettePresets';
import { valueNoise } from '../render/valueNoise';
import { calm, play, tempo } from './proofMotion';

const cap = v => v.charAt(0).toUpperCase() + v.slice(1);
const NOISE = '0123456789ABCDEFGHKLMNPRSTVXYZ';
const [IN, HOLD, OUT] = [0.32, 0.78, 0.3]; // grown over by, held until at least, gone in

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

// The squares: a grid lined up with the artwork and running past it, thinning out into the page
function squares(art, size) {
  const spill = 5;
  // Whole squares across the artwork, so its edges fall on the grid
  const [cols, rows] = [Math.round(art.width / size), Math.round(art.height / size)];
  const [px, py] = [
    c => Math.round((c * art.width) / cols),
    r => Math.round((r * art.height) / rows)
  ];
  const z = Math.random() * 99;
  const out = [];
  for (let r = -spill; r < rows + spill; r++)
    for (let c = -spill; c < cols + spill; c++) {
      const away = Math.max(-c, c - cols + 1, -r, r - rows + 1, 0);
      out.push({
        x: px(c),
        y: py(r),
        w: px(c + 1) - px(c),
        h: py(r + 1) - py(r),
        away,
        c,
        r,
        z,
        tint: valueNoise(c / 9, r / 6, z + 50) > 0.56,
        grain: Math.random(),
        leaves: Math.random() ** 0.6
      });
    }
  return out;
}

/** Runs while `phase` is 'hack', and clears once the new piece is down underneath. */
export function Takeover({ phase, color, seed }) {
  const ref = useRef(null);
  const band = useRef(null);
  const id = useRef(null);
  const live = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const art = c.parentElement.querySelector('.hero-proof .artwin');
    if (phase === 'hack' && art && !live.current && !calm()) {
      const g = c.getContext('2d');
      const dpr = Math.min(2, devicePixelRatio || 1);
      const [W, H] = [innerWidth, innerHeight];
      [c.width, c.height] = [W * dpr, H * dpr];
      const rect = art.getBoundingClientRect();
      const size = Math.max(9, Math.round(Math.sqrt(rect.width * rect.height) / 46));
      const cells = squares(rect, size);
      // A row of the grid is kept clear for the band
      const rows = Math.round(rect.height / size);
      const lane = Math.floor(rows / 2) - 1;
      const top = Math.round((lane * rect.height) / rows);
      const tall = Math.round(((lane + 2) * rect.height) / rows) - top;
      const run = { color, seed, done: false, stop: () => {} };
      live.current = run;
      c.style.display = 'block';
      let tick = -1;
      let out = 0; // when it began to clear
      const end = () => {
        c.style.display = band.current.style.display = 'none';
        live.current = null;
      };
      const draw = t => {
        const at = art.getBoundingClientRect(); // it stays on the artwork if the page scrolls
        const gone = out ? (t - out) / OUT : -1;
        const cover = Math.min(1, t / IN);
        const inks = [run.color, tinycolor(run.color).spin(-26).toHexString()];
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, W, H);
        g.translate(Math.round(at.left), Math.round(at.top));
        for (const q of cells) {
          if (q.leaves < gone) continue;
          const lump = valueNoise(q.c / 4.5, q.r / 3.2, q.z + t * 0.5) * 0.7 + q.grain * 0.3;
          const on = lump < cover * 0.62 - q.away * 0.1 && !(q.r >= lane && q.r < lane + 2);
          if (on) g.fillStyle = inks[q.tint ? 1 : 0];
          else if (!q.away && lump < cover * 1.05) g.fillStyle = 'rgba(12,12,14,0.93)';
          else continue;
          g.fillRect(q.x, q.y, q.w, q.h);
        }
        const b = band.current.style;
        b.display = t > IN * 0.7 && gone < 0.25 ? 'flex' : 'none';
        b.left = `${at.left}px`;
        b.top = `${Math.round(at.top) + top}px`;
        b.width = `${at.width}px`;
        b.height = `${tall}px`;
        // The new seed comes up out of the cycling characters, left to right
        const set = Math.floor(((t - IN) / (HOLD - IN)) * (run.seed.length + 1));
        id.current.textContent = [...run.seed]
          .map((ch, i) => (i < set ? ch : NOISE[Math.floor(Math.random() * NOISE.length)]))
          .join('');
      };
      const stop = play(t => {
        // Never longer than this, whatever the render does
        if (!out && t > HOLD && (run.done || t > 5)) out = t;
        if (out && t - out >= OUT) {
          end();
          return true;
        }
        // It moves in hard steps, like everything here
        const k = Math.floor(t / 0.05);
        if (k !== tick) draw(t);
        tick = k;
        return false;
      });
      run.stop = () => {
        stop();
        end();
      };
    }
    // Pressed again before it cleared: the piece on its way is the one it names
    if (live.current) Object.assign(live.current, { color, seed, done: phase === 'done' });
  }, [phase, color, seed]);
  useEffect(() => () => live.current?.stop(), []);
  return (
    <>
      <canvas ref={ref} className="takeover" aria-hidden="true" />
      <div ref={band} className="takeover-band" aria-hidden="true">
        <b>Shuffle override</b>
        <span className="data">
          Seed <i ref={id} />
        </span>
      </div>
    </>
  );
}

/** What Shuffle changed, over the corner of the plate: up as the takeover clears, gone a while after. */
export function Override({ lines, phase }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(false);
    if (!lines || phase !== 'done') return undefined;
    const up = setTimeout(() => setOn(true), 450 * tempo());
    const off = setTimeout(() => setOn(false), 3900 * tempo());
    return () => {
      clearTimeout(up);
      clearTimeout(off);
    };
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
