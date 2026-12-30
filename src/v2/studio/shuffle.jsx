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
//
// The words ("it needs text elements somehow though") all state something true: two short pairs either
// side of the picture, as when a contact comes through; what each layer was set to, on its block; and
// the seed line, which reads "override" until the new seed is in.
import React, { useEffect, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { figureOf } from '../../render/designSettings';
import { PALETTE_PRESETS, isPresetPalette } from '../../render/palettePresets';
import { valueNoise } from '../../render/valueNoise';
import { inkOn } from '../ink';
import { Set, calm, play, tempo } from '../motion';
import { time } from '../tokens';
import { FADE } from './plate';

const HIT = 0.16; // how much of the artwork is hit while the new piece is made
const WAVE = 0.46;
const WIDTH = 0.24; // how much of it is squares as the wave passes

const cap = v => v.charAt(0).toUpperCase() + v.slice(1);

/** Which layers a shuffle (`p`, from shuffleDesign) took out of `mine`. */
export function overrides(p, mine) {
  const other = (...keys) => keys.some(k => p.geometry[k] !== mine.geometry[k]);
  return {
    color: Boolean(p.colors) || other('coloring'),
    shapes: other('style', 'symmetryMode', 'coherence', 'scaleMin', 'scaleMax'),
    stars: other('starStyle', 'starType', 'starLength'),
    nebula: other('nebulaShape', 'nebulaStyle', 'nebulaAmount')
  };
}

/** What each layer of the new piece is set to, in a word or two. */
export function settingsOf(taken, mine, design) {
  const g = design.settings.geometry;
  const colors = taken.color ? design.colors : mine.colors;
  const preset = PALETTE_PRESETS.find(x => isPresetPalette(x, colors));
  // The nebula's look if that is what changed, otherwise its form
  const styled = g.nebulaStyle !== mine.geometry.nebulaStyle && g.nebulaStyle !== 'photo';
  return {
    color: g.coloring === 'wild' || g.coloring === 'chaos' ? 'Chaotic' : preset ? preset.name : colors.length ? `${colors.length} colors` : 'Auto',
    shapes: g.present === false ? 'None' : cap(figureOf(g)),
    stars: cap(g.starStyle),
    nebula: cap(styled ? g.nebulaStyle : g.nebulaShape)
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
  // The studio has a tab for the flight, which Shuffle never touches
  if (!on || !taken?.now[id]) return null;
  return (
    <span
      className={`taken data ${on}`}
      data-yours={!taken[id] || undefined}
      style={
        /** @type {any} */ ({ '--i': i, '--accent': taken.ink, '--on-accent': inkOn(taken.ink) })
      }
      aria-hidden="true"
    >
      <strong style={/** @type {any} */ ({ '--n': taken.now[id].length })}>{taken.now[id]}</strong>
      <b>{taken[id] ? 'Override' : 'As set'}</b>
    </span>
  );
}

// Either side of the picture: what is happening, then that it has happened
function Words({ phase, taken }) {
  const [on, setOn] = useState('');
  useEffect(() => {
    if (!taken || phase === 'plot' || calm()) return setOn('');
    if (phase === 'hack') return setOn('in');
    if (phase !== 'done') return undefined;
    // Long enough to be read once, then each shuts the way a title bar does
    const a = setTimeout(() => setOn('out'), 800 * tempo());
    const b = setTimeout(() => setOn(''), (800 + time.glide[0] * 1000) * tempo());
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [taken, phase]);
  if (!on || !taken) return null;
  const landed = phase === 'done';
  const all = Object.values(taken).filter(v => v === true).length;
  return (
    <div className="takeover-words data" data-out={on === 'out' || undefined} aria-hidden="true">
      <span className="shutter">
        <Set text={landed ? 'Shuffle' : 'Ignoring'} />
      </span>
      <span className="shutter">
        <Set text={landed ? `${all} of 4 overridden` : 'your settings'} />
      </span>
    </div>
  );
}

/** The squares in the artwork. Goes in the plate, after the picture. */
// `air`: a flight is on, whose own cover does the squares' work (plate.jsx); words only.
export function Takeover({ phase, taken, air = false }) {
  const ref = useRef(null);
  const live = useRef(null);
  const color = taken?.ink;
  useEffect(() => {
    const c = ref.current;
    const art = c.parentElement.querySelector('.artwin');
    const plate = art.querySelector('canvas');
    if (phase === 'hack' && !air && !live.current && plate.width && !calm()) {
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
      let out = 0; // when the wave set off
      let inks = [];
      let was = null;
      const end = () => {
        c.style.display = 'none';
        live.current = null;
      };
      g.drawImage(old, 0, 0);
      const step = (q, key, p) => {
        const before = q[key] ?? 0;
        if (p <= before) return;
        q[key] = p;
        g.globalAlpha = p === 1 ? 1 : (p - before) / (1 - before);
        g.fillRect(q.x, q.y, q.w, q.h);
      };
      // Each square fades to the new piece's color, and once the wave is past it, away
      const draw = t => {
        const front = out
          ? HIT + ((t - out) / WAVE) * (1 + WIDTH - HIT)
          : HIT * Math.min(1, t / 0.18);
        if (was !== run.color) {
          was = run.color;
          inks = [was, tinycolor(was).spin(-26).toHexString()];
          for (const q of cells) if (q.on && !q.off) q.on = 0;
        }
        for (const q of cells) {
          if (q.at > front) break;
          if (q.since === undefined) q.since = t;
          if (out && q.gone === undefined && q.at <= front - WIDTH) q.gone = t;
          if (q.gone === undefined) {
            if (q.on === 1) continue;
            g.fillStyle = inks[q.tint ? 1 : 0];
            step(q, 'on', Math.min(1, (t - q.since) / FADE));
          } else if (q.off !== 1) {
            g.globalCompositeOperation = 'destination-out';
            step(q, 'off', Math.min(1, (t - q.gone) / FADE));
            g.globalCompositeOperation = 'source-over';
          }
        }
        g.globalAlpha = 1;
      };
      const stop = play(t => {
        // Never waits longer than this, whatever the render does
        if (!out && t > 0.3 && (run.done || t > 5)) out = t;
        if (out && t - out >= WAVE + FADE) {
          end();
          return true;
        }
        draw(t);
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
  }, [phase, color, air]);
  useEffect(() => () => live.current?.stop(), []);
  const names = taken ? Object.keys(taken).filter(k => taken[k] === true) : [];
  return (
    <>
      <canvas ref={ref} className="takeover" aria-hidden="true" />
      <Words phase={phase} taken={taken} />
      <span className="sr-only" role="status">
        {names.length && phase === 'done' ? `Shuffle overrode your ${names.join(', ')}` : ''}
      </span>
    </>
  );
}
