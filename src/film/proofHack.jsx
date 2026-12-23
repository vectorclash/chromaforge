// Shuffle overrides your settings (2026-12-22, Aaron: "like the ui is being hacked... using the
// game's own aesthetic"). It is what Shuffle does anyway: it ignores your settings and uses its own.
//
// Two versions went before this. The first inverted the page, scrambled its text and knocked its
// panels about ("it is too much"); the second covered the artwork in squares under a labelled band
// ("something more like the ui itself doing something, not just an overlay... less of it and contain
// it to the image block, and the element blocks do something as well"). So the interface does the
// talking: each layer's block turns solid in turn and says whether Shuffle overrode it, then cuts to
// its new picture, the way a panel does in Marathon's menus when a contact comes through. In the
// artwork a few squares show it was hit, then a wave of them turns the old piece into the new one.
import React, { useEffect, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { valueNoise } from '../render/valueNoise';
import { calm, play, tempo } from './proofMotion';

const inkOn = fill => (tinycolor(fill).getLuminance() > 0.3 ? '#0c0c0e' : '#ffffff');

const HIT = 0.16; // how much of the artwork is hit while the new piece is made
const WAVE = 0.46;
const WIDTH = 0.24; // how much of it is squares as the wave passes

/** Which layers a shuffle (`p`, from shuffleDesign) took out of `mine`. */
export function overrides(p, mine) {
  const other = (...keys) => keys.some(k => p.geometry[k] !== mine.geometry[k]);
  return {
    color: Boolean(p.colors),
    shapes: other('style', 'coherence', 'scaleMin', 'scaleMax'),
    stars: other('starStyle', 'starType', 'starLength'),
    nebula: other('nebulaShape', 'nebulaStyle', 'nebulaAmount')
  };
}

/**
 * Over one layer's block, the `i`th to go. `taken` is `overrides`' answer with the new piece's colour
 * as `ink`, or null when it isn't Shuffle.
 */
export function Taken({ taken, id, i, phase }) {
  const [on, setOn] = useState('');
  useEffect(() => {
    if (!taken || phase === 'plot' || calm()) return setOn('');
    if (phase === 'hack') return setOn('in');
    if (phase !== 'done') return undefined;
    const go = (0.06 + i * 0.09) * 1000 * tempo();
    const a = setTimeout(() => setOn(v => v && 'out'), go);
    const b = setTimeout(() => setOn(''), go + 120 * tempo());
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [taken, phase, i]);
  if (!on) return null;
  return (
    <span
      className={`taken data ${on}`}
      data-yours={!taken[id] || undefined}
      style={
        /** @type {any} */ ({ '--i': i, '--accent': taken.ink, '--on-accent': inkOn(taken.ink) })
      }
      aria-hidden="true"
    >
      <b>{taken[id] ? 'Override' : 'As set'}</b>
    </span>
  );
}

/** The squares in the artwork. Goes in the plate, after the picture. */
export function Takeover({ phase, taken }) {
  const ref = useRef(null);
  const live = useRef(null);
  const color = taken?.ink;
  useEffect(() => {
    const c = ref.current;
    const art = c.parentElement.querySelector('.artwin');
    const plate = art.querySelector('canvas');
    if (phase === 'hack' && !live.current && plate.width && !calm()) {
      const [w, h] = [plate.width, plate.height];
      [c.width, c.height] = [w, h];
      Object.assign(c.style, {
        display: 'block',
        left: `${art.offsetLeft}px`,
        top: `${art.offsetTop}px`,
        width: `${art.offsetWidth}px`,
        height: `${art.offsetHeight}px`
      });
      const g = c.getContext('2d');
      // The old piece stays up here, square by square, while the new one goes down underneath
      const old = document.createElement('canvas');
      [old.width, old.height] = [w, h];
      old.getContext('2d').drawImage(plate, 0, 0);
      const size = Math.max(9, Math.round(Math.sqrt(art.offsetWidth * art.offsetHeight) / 46));
      const [cols, rows] = [
        Math.round(art.offsetWidth / size),
        Math.round(art.offsetHeight / size)
      ];
      const z = Math.random() * 99;
      const cells = [];
      for (let r = 0; r < rows; r++)
        for (let q = 0; q < cols; q++) {
          const [x, y] = [Math.round((q * w) / cols), Math.round((r * h) / rows)];
          cells.push({
            x,
            y,
            w: Math.round(((q + 1) * w) / cols) - x,
            h: Math.round(((r + 1) * h) / rows) - y,
            at: valueNoise(q / 4.5, r / 3.2, z) * 0.75 + Math.random() * 0.25,
            tint: valueNoise(q / 9, r / 6, z + 50) > 0.56
          });
        }
      // When each turns, spread evenly: clumps first, by their place in the noise
      cells.sort((a, b) => a.at - b.at).forEach((q, i) => (q.at = i / cells.length));
      const run = { color, done: false, stop: () => {} };
      live.current = run;
      let tick = -1;
      let out = 0; // when the wave set off
      const end = () => {
        c.style.display = 'none';
        live.current = null;
      };
      const draw = t => {
        const front = out
          ? HIT + ((t - out) / WAVE) * (1 + WIDTH - HIT)
          : HIT * Math.min(1, t / 0.18);
        const inks = [run.color, tinycolor(run.color).spin(-26).toHexString()];
        g.clearRect(0, 0, w, h);
        for (const q of cells) {
          if (q.at > front) g.drawImage(old, q.x, q.y, q.w, q.h, q.x, q.y, q.w, q.h);
          else if (!out || q.at > front - WIDTH) {
            g.fillStyle = inks[q.tint ? 1 : 0];
            g.fillRect(q.x, q.y, q.w, q.h);
          }
        }
      };
      draw(0);
      const stop = play(t => {
        // Never waits longer than this, whatever the render does
        if (!out && t > 0.3 && (run.done || t > 5)) out = t;
        if (out && t - out >= WAVE) {
          end();
          return true;
        }
        // It moves in hard steps, like everything here
        const k = Math.floor(t / 0.04);
        if (k !== tick) draw(t);
        tick = k;
        return false;
      });
      run.stop = () => {
        stop();
        end();
      };
    }
    // Pressed again before it had passed: the piece on its way sets the colour
    if (live.current)
      Object.assign(live.current, { color: color ?? live.current.color, done: phase === 'done' });
  }, [phase, color]);
  useEffect(() => () => live.current?.stop(), []);
  const names = taken ? Object.keys(taken).filter(k => taken[k] === true) : [];
  return (
    <>
      <canvas ref={ref} className="takeover" aria-hidden="true" />
      <span className="sr-only" role="status">
        {names.length && phase === 'done' ? `Shuffle overrode your ${names.join(', ')}` : ''}
      </span>
    </>
  );
}
