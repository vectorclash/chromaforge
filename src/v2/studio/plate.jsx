// The artwork, printed (from the Proof mockup, 2026-12-22): the old piece clears in blocks, the new one's
// line work plots, color goes down under it, and the lines come away. One picture is made per press and the
// whole reveal is played from it. Also here: the inspector that reads the picture, and the line work that
// follows a slider before anything is printed.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { generateArtwork } from '../../render/generateArtwork';
import { NEBULA_PIXELS_LITE } from '../../render/nebula';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { shapeOutline } from '../../render/shapePath';
import { inksOf } from '../ink';
import { calm, clamp01, play, tempo } from '../motion';
import { Making, Shutter } from '../parts';
import { color, time } from '../tokens';
import { DRAWN, measure, nameOf } from './pictures';
import { PRIORITY_PLATE } from './seeds';

/* ---------- the plate ---------- */

export const FADE = time.block[0]; // one block, from nothing to there

// Blocks of mixed sizes covering w x h, each with its moment (0..1)
export function blocks(w, h, rows = 9) {
  const cols = Math.max(4, Math.round((w / h) * rows));
  const taken = new Uint8Array(rows * cols);
  const out = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (taken[r * cols + c]) continue;
      let cw = Math.random() < 0.35 ? 2 + ((Math.random() * 3) | 0) : 1;
      let ch = Math.random() < 0.25 ? 2 : 1;
      cw = Math.min(cw, cols - c);
      ch = Math.min(ch, rows - r);
      for (let k = 1; k < cw; k++) if (taken[r * cols + c + k]) cw = k;
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) taken[(r + y) * cols + c + x] = 1;
      const x = Math.round((c * w) / cols);
      const y = Math.round((r * h) / rows);
      out.push({
        x,
        y,
        w: Math.round(((c + cw) * w) / cols) - x,
        h: Math.round(((r + ch) * h) / rows) - y,
        t: 0.65 * Math.random() + (0.35 * c) / cols
      });
    }
  return out;
}

const hexAt = (px, x, y) => {
  const i =
    (Math.min(px.height - 1, Math.floor(y * px.height)) * px.width +
      Math.min(px.width - 1, Math.floor(x * px.width))) *
    4;
  return tinycolor({ r: px.data[i], g: px.data[i + 1], b: px.data[i + 2] })
    .toHexString()
    .toUpperCase();
};

// A piece drawn at w x h, and what was read off it: { img, m }
export async function picture(design, w, h, renderDesignBlob, signal, priority = PRIORITY_PLATE) {
  const blob = await renderDesignBlob(design, w, h, {
    priority,
    signal,
    // As on the site's phone surfaces: a softer copy of the same nebula, for the screen only
    nebulaPixels: innerWidth < 760 ? NEBULA_PIXELS_LITE : null
  });
  const [img, small] = await Promise.all([
    createImageBitmap(blob),
    createImageBitmap(blob, { resizeWidth: 240, resizeHeight: Math.round((240 * h) / w) })
  ]);
  const m = measure(small, resolveDesignPalette(design));
  small.close();
  return { img, m };
}

const NONE = { current: null };
/**
 * The artwork, printed: old piece cleared, line work plotted, color laid under it, lines cleared.
 * `onPhase(phase, design, shares)`: 'plot' | 'ink' | 'stars' | 'done'.
 * `air`: the studio's flight, which plays UNDER this canvas (flight.jsx). While it is on, a new
 * piece is never printed flat: the plate covers the old flight, plots the new lines, and opens onto the
 * new flight (Aaron: "it feels like it's building a 2D artwork and then it just disappears").
 * `fit`: { design, img, m }, a picture already made for the shape the plate takes in this same commit (stage.js), so
 * the two change at once. `waiting`: one is being made, and late.
 * `over`: the line work above it (Guide), which it waits for and then takes away with the print.
 * @param {{ over?: { current: any }, fit?: any, waiting?: boolean, design: any, renderDesignBlob: any, isTune: () => boolean, isHack?: () => boolean, onPhase: (phase: string, design: any, shares?: number[]) => void, air?: { on: boolean, ready: (design: any) => Promise<void>, landed: () => void } | null }} props
 */
export function Plate({
  design,
  renderDesignBlob,
  isTune,
  isHack = () => false,
  onPhase,
  air = null,
  fit = null,
  waiting = false,
  over = NONE
}) {
  const flying = !!air?.on;
  const box = useRef(null);
  const canvas = useRef(null);
  const live = useRef({ px: null, stars: [], drawn: false, user: false });
  const [size, setSize] = useState(null);
  const [probe, setProbe] = useState(null);
  const [rest, setRest] = useState(0);
  const [held, setHeld] = useState(false);
  const palette = useMemo(() => resolveDesignPalette(design), [design]);

  useEffect(() => {
    let t = 0;
    // It can be told of one more change just after the page is left
    const read = () => box.current && setSize([box.current.clientWidth, box.current.clientHeight]);
    read();
    const ro = new ResizeObserver(() => {
      clearTimeout(t);
      t = window.setTimeout(read, 200);
    });
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, []);
  useLayoutEffect(() => {
    const s = live.current;
    if (!fit || flying || fit.design !== design) return;
    const [cw, ch] = [box.current.clientWidth, box.current.clientHeight];
    const dpr = Math.min(2, devicePixelRatio);
    const c = canvas.current;
    [c.width, c.height] = [Math.round(cw * dpr), Math.round(ch * dpr)];
    c.getContext('2d').drawImage(fit.img, 0, 0, c.width, c.height);
    // Close enough in size to keep, or it is quietly drawn again below
    s.made = Math.abs(fit.img.width / c.width - 1) < 0.02 ? fit : null;
    s.drawn = design;
    setSize([cw, ch]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit]);
  const [w0, h0] = size ?? [0, 0];

  useEffect(() => {
    if (!w0) return undefined;
    const s = live.current;
    const c = canvas.current;
    const g = c.getContext('2d');
    const dpr = Math.min(2, devicePixelRatio);
    const w = Math.round(w0 * dpr);
    const h = Math.round(h0 * dpr);
    const resized = s.drawn === design;
    // The plate is open, and the flight is what shows through it
    const open = !!s.open;
    const quick = calm() || resized || (isTune() && s.drawn);
    // Lines of a piece that is not coming, or already half taken away
    if (!resized) {
      if (!isTune() || isHack()) over.current?.drop();
      else if (s.taking) over.current?.drop(s.taking);
    }
    s.taking = 0;
    let on = true;
    let stop = () => {};
    const gone = new AbortController();
    // Still not made when its moment comes: squares of its colors come and go until it is (Aaron, on
    // his phone: "we just don't have a loader animation for when it takes longer")
    let late = 0;
    const expect = secs => {
      late = window.setTimeout(() => on && setHeld(true), secs * 1000 * tempo());
    };
    const landed = () => {
      clearTimeout(late);
      setHeld(false);
    };
    let full = null;
    s.stars = [];
    setProbe(null);

    /** @returns {Promise<void>} */
    const run = fn =>
      new Promise(done => {
        stop = play(t => {
          if (!on) return true;
          const end = fn(t);
          if (end) done();
          return end;
        });
      });
    // Lay an image down block by block, or a flat color, or (`false`) open the plate onto what is
    // under it. `also` hears of every block, in shares of the picture.
    const lay = (img, secs, also = null) => {
      const cells = blocks(w, h).sort((a, b) => a.t - b.t);
      const still = calm();
      let from = 0; // every block before this one is down
      return run(t => {
        for (let i = from; i < cells.length && (still || cells[i].t * secs <= t); i++) {
          const b = cells[i];
          const p = still ? 1 : clamp01((t - b.t * secs) / FADE);
          const was = b.p ?? 0;
          if (p <= was) continue;
          b.p = p;
          also?.(b.x / w, b.y / h, b.w / w, b.h / h, p);
          if (img === undefined) continue;
          // The rest of the way from what is already there
          g.globalAlpha = p === 1 ? 1 : (p - was) / (1 - was);
          if (img) g.drawImage(img, b.x, b.y, b.w, b.h, b.x, b.y, b.w, b.h);
          else if (img !== false) g.fillRect(b.x, b.y, b.w, b.h);
          else if (p === 1) g.clearRect(b.x, b.y, b.w, b.h);
          else {
            g.globalCompositeOperation = 'destination-out';
            g.fillRect(b.x, b.y, b.w, b.h);
            g.globalCompositeOperation = 'source-over';
          }
        }
        g.globalAlpha = 1;
        while (from < cells.length && cells[from].p === 1) from++;
        return from === cells.length;
      });
    };
    // The line work of a change: plotted to its end first, then taken off with the print that goes down under it
    const lined = async () => {
      await run(() => !over.current || over.current.plotted());
      s.taking = over.current?.take() ?? 0;
      return s.taking;
    };
    const unline = async () => {
      if (!s.taking) return;
      await run(t => t > 0.08);
      await lay(undefined, 0.2, (...b) => over.current?.wipe(s.taking, ...b));
      over.current?.gone(s.taking);
      s.taking = 0;
    };
    const lift = (...b) => over.current?.lift(s.taking, ...b);
    // The one picture everything below is played from. It is asked for before anything moves, and
    // nothing else is made until the reveal is over (usePiece `rest`): on a phone the renders share
    // the graphics chip with the page, and six of them during the reveal made every step drag.
    const make = () => picture(design, w, h, renderDesignBlob, gone.signal);
    const settle = m => {
      s.px = m.px;
      s.drawn = design;
      onPhase('done', design, m.shares);
      air?.landed();
      // Which stars the inspector reads, worked out once the page is quiet
      window.setTimeout(() => {
        if (!on) return;
        const cfg = generateArtwork(design.seed, w, h, design.colors, design.settings);
        s.stars = [...cfg.starFieldConfig.stars]
          .sort((a, b) => b.size - a.size)
          .filter(q => q.x > w * 0.06 && q.x < w * 0.94 && q.y > h * 0.1 && q.y < h * 0.88)
          .slice(0, 9)
          .sort((a, b) => a.x - b.x)
          .map(q => ({ x: (q.x + q.size / 2) / w, y: (q.y + q.size / 2) / h }));
        setRest(r => r + 1);
      }, 900);
    };

    // How much of the picture each color takes, from a small one: in the air no large one is made
    const weigh = async () => {
      const small = await createImageBitmap(
        await renderDesignBlob(design, 320, Math.round((320 * h) / w), {
          priority: PRIORITY_PLATE,
          signal: gone.signal,
          highDensity: DRAWN,
          nebulaPixels: NEBULA_PIXELS_LITE
        })
      );
      const { shares } = measure(small, resolveDesignPalette(design));
      small.close();
      return shares;
    };
    const plotLines = async until => {
      const cfg = generateArtwork(design.seed, w, h, design.colors, design.settings);
      const shapes = (cfg.geometryConfig?.shapes ?? []).slice(0, 1200);
      const trace = (to, sh) => {
        to.beginPath();
        (sh.path ? shapeOutline(sh) : sh.points.slice(0, 3)).forEach(([x, y], i) =>
          to[i ? 'lineTo' : 'moveTo'](w / 2 - y, h / 2 + x)
        );
        to.closePath();
        to.stroke();
      };
      g.strokeStyle = color.fg[0];
      g.lineWidth = dpr;
      let n = 0;
      await run(t => {
        const upTo = Math.ceil(clamp01(t / 0.36) * shapes.length);
        for (; n < upTo; n++) trace(g, shapes[n]);
        return t > 0.42 && until();
      });
      return { shapes, trace };
    };
    const fly = async () => {
      const fresh = !resized;
      const hacked = isHack();
      const cover = fresh && (hacked || !isTune() || !open);
      s.px = null;
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      // The same piece reshaped: the flight blends from one to the other by itself
      if (!cover && open) {
        s.drawn = design;
        if (!fresh) return;
        let up = false;
        air.ready(design).then(() => (up = true));
        const shares = await weigh();
        // The flight changes under the lines, and they come away from it
        await run(t => up || t > 2);
        const under = await lined();
        if (!on) return;
        onPhase('ink', design, shares);
        if (under) await lay(undefined, 0.3, lift);
        await unline();
        if (on) onPhase('done', design, shares);
        return;
      }
      const shares = fresh ? weigh() : null;
      shares?.catch(() => {}); // pressed again before it was needed
      let up = false;
      air.ready(design).then(() => (up = true));
      if (cover) {
        if (!hacked) onPhase('plot', design);
        g.fillStyle = hacked ? inksOf(resolveDesignPalette(design))[0] : color.bg[0];
        s.open = false;
        if (s.drawn) await lay(null, 0.16);
        else g.fillRect(0, 0, w, h);
      }
      expect(0.6);
      if (cover && !hacked) await plotLines(() => up);
      else await run(() => up);
      if (on) landed();
      if (cover) onPhase('ink', design, await shares);
      await lay(false, 0.3);
      if (!on) return;
      s.drawn = design;
      s.open = true;
      if (cover) onPhase('done', design, await shares);
    };

    (async () => {
      const made = s.made;
      s.made = null;
      if (made?.design === design && !flying) return settle(made.m);
      if (flying) {
        await fly();
        return;
      }
      const job = make();
      if (open) {
        // Back to the still: the print goes down over the flight, which can then stop
        const { img, m } = await job;
        full = img;
        if (!on) return;
        if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
        s.open = false; // from the first block, in case this is cut short
        await lay(full, 0.25);
        settle(m);
        return;
      }
      if (quick) {
        const hacked = isHack() && !calm() && !resized && s.drawn;
        const began = performance.now();
        if (!resized && !calm()) expect(hacked || over.current?.up() ? 0.5 : 0.25);
        const { img, m } = await job;
        full = img;
        if (on) landed();
        // It goes down unseen, once the takeover (shuffle.jsx) has covered the plate
        if (hacked) await run(() => performance.now() - began > 420 * tempo());
        if (!on) return;
        const under = !resized && !hacked && (await lined());
        if (!on) return;
        // A new shape (a ratio picked for a download) starts from the old picture, cropped to it as the page
        // already shows it, and the new one lands over that. A window being resized only wants the picture.
        const reshaped = resized && !calm() && Math.abs(c.width / c.height / (w / h) - 1) > 0.05;
        if (c.width !== w || c.height !== h) {
          const old = reshaped && (await createImageBitmap(c));
          if (!on) return old?.close();
          [c.width, c.height] = [w, h];
          if (old) {
            const k = Math.max(w / old.width, h / old.height);
            const [ow, oh] = [old.width * k, old.height * k];
            g.drawImage(old, (w - ow) / 2, (h - oh) / 2, ow, oh);
            old.close();
          }
        }
        onPhase('ink', design, m.shares);
        if (calm() || hacked || (resized && !reshaped)) g.drawImage(full, 0, 0);
        else await lay(full, under ? 0.3 : 0.22, under ? lift : null);
        await unline();
        if (on) settle(m);
        return;
      }
      if (c.width !== w || c.height !== h) {
        [c.width, c.height] = [w, h];
        s.drawn = false;
      }
      if (!s.drawn) {
        g.fillStyle = color.bg[0];
        g.fillRect(0, 0, w, h);
      }
      onPhase('plot', design);
      let ready = null;
      let failed = null;
      job.then(
        r => (ready = r),
        e => (failed = e)
      );
      if (s.drawn) {
        g.fillStyle = color.bg[0];
        await lay(null, 0.16);
      }

      // The line work, at once: it needs only the piece's points
      if (!ready) expect(0.5);
      const { shapes, trace } = await plotLines(() => ready || failed);
      if (on) landed();
      if (failed) throw failed;
      const { img, m } = ready;
      full = img;

      // Color goes down under the line work, then the lines come away and leave the print
      const inked = document.createElement('canvas');
      [inked.width, inked.height] = [w, h];
      const q = inked.getContext('2d');
      q.drawImage(full, 0, 0);
      q.strokeStyle = color.fg[0];
      q.lineWidth = dpr;
      shapes.forEach(sh => trace(q, sh));
      onPhase('ink', design, m.shares);
      await run(t => t > 0);
      await lay(inked, 0.24);
      await run(t => t > 0.08);
      onPhase('stars', design, m.shares);
      await lay(full, 0.28);
      inked.width = 0;
      settle(m);
    })()
      .catch(e => {
        if (!on) return;
        console.warn('Artwork render failed:', e);
        landed();
        over.current?.drop();
        onPhase('done', design);
      })
      .finally(() => full?.close());
    return () => {
      on = false;
      stop();
      landed();
      gone.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, w0, h0, flying]);

  // At rest, the inspector goes from star to star and reads each one
  useEffect(() => {
    if (!rest || calm()) return undefined;
    let i = 0;
    let timer = 0;
    const next = () => {
      const s = live.current;
      const r = box.current.getBoundingClientRect();
      if (!s.user && !document.hidden && r.bottom > 80 && r.top < innerHeight && s.stars.length) {
        const star = s.stars[i++ % s.stars.length];
        setProbe({ ...star, c: hexAt(s.px, star.x, star.y), auto: true });
      }
      timer = window.setTimeout(next, 2600 * tempo());
    };
    timer = window.setTimeout(next, 1800 * tempo());
    return () => clearTimeout(timer);
  }, [rest]);

  // A finger is there to press or to scroll, and covers what it points at: the inspector goes on by itself under it
  const point = e => {
    if (e.pointerType === 'touch') return;
    const s = live.current;
    const r = box.current.getBoundingClientRect();
    s.user = true;
    if (!s.px || s.drawn !== design) return;
    const x = clamp01((e.clientX - r.left) / r.width);
    const y = clamp01((e.clientY - r.top) / r.height);
    setProbe({ x, y, c: hexAt(s.px, x, y) });
  };
  const leave = e => {
    if (e.pointerType === 'touch') return;
    live.current.user = false;
    setProbe(null);
  };
  return (
    <div
      className="artwin"
      data-air={flying || undefined}
      ref={box}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={leave}
      onPointerCancel={leave}
    >
      <canvas ref={canvas} role="img" aria-label={`${nameOf(design.seed)}, the current artwork`} />
      <Making on={held || waiting} palette={palette} />
      <Shutter>
        {probe && (
          <div className={`probe ${probe.auto ? 'auto' : ''}`} aria-hidden="true">
            <i className="px" style={{ left: `${probe.x * 100}%` }} />
            <i className="py" style={{ top: `${probe.y * 100}%` }} />
            <span
              className={`shutter ${probe.x > 0.75 ? 'flip' : ''} ${probe.y > 0.85 ? 'up' : ''}`}
              style={{ left: `${probe.x * 100}%`, top: `${probe.y * 100}%` }}
            >
              <b style={{ background: probe.c }} />
              {probe.c}
              <em>
                {Math.round(probe.x * 1600)}, {Math.round(probe.y * 900)}
              </em>
            </span>
          </div>
        )}
      </Shutter>
    </div>
  );
}

/* ---------- line work before the print is ready ---------- */

const VEIL = 0.86; // how much of the old picture it covers
const COVER = 0.16;
const PLOT = 0.3;

// The lines of one layer, each a function that adds it to the path
function linesOf({ layer, seed, colors, settings }, w, h) {
  const cfg = generateArtwork(seed, w, h, colors, settings);
  if (layer === 'shapes')
    return (cfg.geometryConfig?.shapes ?? []).slice(0, 1200).map(sh => g => {
      (sh.path ? shapeOutline(sh) : sh.points.slice(0, 3)).forEach(([x, y], i) =>
        g[i ? 'lineTo' : 'moveTo'](w / 2 - y, h / 2 + x)
      );
      g.closePath();
    });
  const geo = cfg.settings.geometry;
  const arms = geo.starType === 'hubble' ? 4 : 6;
  return [...cfg.starFieldConfig.stars]
    .sort((a, b) => b.size - a.size)
    .slice(0, 90)
    .map(st => g => {
      const r = st.size / 2;
      const [x, y] = [st.x + r, st.y + r];
      g.moveTo(x + r * 0.35, y);
      g.arc(x, y, r * 0.35, 0, Math.PI * 2);
      for (let k = 0; k < arms; k++) {
        const a = (k * 2 * Math.PI) / arms + (arms === 6 ? Math.PI / 6 : 0);
        g.moveTo(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35);
        g.lineTo(x + Math.cos(a) * r * geo.starLength, y + Math.sin(a) * r * geo.starLength);
      }
    });
}

const sheetLike = c => {
  const to = document.createElement('canvas');
  [to.width, to.height] = [c.width, c.height];
  return to;
};

// Over the plate while a control is dragged, and from the press of a reroll until its print is down. It goes the way
// a new piece does: the old picture is covered in blocks, the lines plot, color goes down under them, the lines come
// away. The last two belong to the plate, which lays the print and lifts this off with it, block for block (`over`).
// Switched on and off whole, it flashed, with the old picture back for a moment in between (Aaron, 2026-12-24).
// `guide`: { layer: 'shapes' | 'stars', seed, colors, settings, dragged }
/** @param {{ guide: any, over: { current: any } }} props */
export function Guide({ guide, over }) {
  const ref = useRef(null);
  const my = useRef({
    on: false,
    plotted: true,
    lifting: false,
    lines: null,
    key: '',
    turn: 1,
    stop: () => {}
  });

  // What the plate does with it. `take` gives it hold of the lines that are up, which ends when newer ones come: a
  // slider picked up again keeps its own. Rectangles are in shares of the picture.
  useEffect(() => {
    const s = my.current;
    const held = id => s.on && s.turn === id;
    const clear = () => {
      s.stop();
      Object.assign(s, { on: false, plotted: true, lifting: false, lines: null, key: '' });
      const c = ref.current;
      c?.getContext('2d').clearRect(0, 0, c.width, c.height);
      c?.removeAttribute('data-on');
    };
    const place = (x, y, w, h) => {
      const c = ref.current;
      const [l, t] = [Math.round(x * c.width), Math.round(y * c.height)];
      return [l, t, Math.round((x + w) * c.width) - l, Math.round((y + h) * c.height) - t];
    };
    over.current = {
      up: () => s.on,
      plotted: () => s.plotted,
      take: () => (s.on ? s.turn : 0),
      // One block of the print is `p` of the way there: the cover over it is as far gone, and its lines stay
      lift(id, x, y, w, h, p) {
        if (!held(id)) return;
        s.lifting = true;
        const g = ref.current.getContext('2d');
        const at = place(x, y, w, h);
        g.clearRect(...at);
        g.globalAlpha = VEIL * (1 - p);
        g.fillStyle = color.bg[0];
        g.fillRect(...at);
        g.globalAlpha = 1;
        g.drawImage(s.lines, ...at, ...at);
      },
      // ...and then the lines go too
      wipe(id, x, y, w, h, p) {
        if (!held(id)) return;
        const g = ref.current.getContext('2d');
        const at = place(x, y, w, h);
        g.clearRect(...at);
        g.globalAlpha = 1 - p;
        g.drawImage(s.lines, ...at, ...at);
        g.globalAlpha = 1;
      },
      gone: id => held(id) && clear(),
      // Not wanted after all
      drop(id = s.turn) {
        if (!held(id)) return;
        s.stop();
        if (calm()) return clear();
        const c = ref.current;
        const g = c.getContext('2d');
        const old = sheetLike(c);
        old.getContext('2d').drawImage(c, 0, 0);
        s.lifting = true;
        s.plotted = true;
        s.stop = play(t => {
          const p = clamp01(t / time.appear[0]);
          g.clearRect(0, 0, c.width, c.height);
          g.globalAlpha = 1 - p;
          g.drawImage(old, 0, 0);
          g.globalAlpha = 1;
          if (p === 1) clear();
          return p === 1;
        });
      }
    };
    return () => {
      clear();
      over.current = null;
    };
  }, [over]);

  useEffect(() => {
    const s = my.current;
    if (!guide) return over.current?.drop();
    const { dragged, ...what } = guide;
    const key = JSON.stringify(what);
    // Let go of a slider: its lines are up already
    if (s.on && !s.lifting && s.key === key) return undefined;
    s.plotted = false;
    const raf = requestAnimationFrame(() => {
      const c = ref.current;
      if (!c) return;
      const dpr = Math.min(2, devicePixelRatio);
      const [cw, ch] = [Math.round(c.clientWidth * dpr), Math.round(c.clientHeight * dpr)];
      const w = 1600;
      const lines = linesOf(what, w, Math.round((w * ch) / cw));
      s.stop();
      const covered = s.on && !s.lifting && c.width === cw && c.height === ch;
      // What was up when this was asked for goes as this comes
      let old = null;
      if (s.on && !(covered && dragged)) {
        old = covered ? s.lines : sheetLike(c);
        if (!covered) old.getContext('2d').drawImage(c, 0, 0);
      }
      if (c.width !== cw || c.height !== ch) [c.width, c.height] = [cw, ch];
      const g = c.getContext('2d');
      const sheet = sheetLike(c);
      const q = sheet.getContext('2d');
      q.setTransform(cw / w, 0, 0, cw / w, 0, 0);
      q.strokeStyle = color.fg[0];
      q.lineWidth = (dpr * w) / cw;
      Object.assign(s, { on: true, lifting: false, lines: sheet, key, turn: s.turn + 1 });
      c.setAttribute('data-on', '');
      const cells = covered ? [] : blocks(cw, ch);
      const still = calm();
      let n = 0;
      const frame = t => {
        const upTo = still || dragged ? lines.length : Math.ceil(clamp01(t / PLOT) * lines.length);
        if (upTo > n) {
          q.beginPath();
          for (; n < upTo; n++) lines[n](q);
          q.stroke();
        }
        g.clearRect(0, 0, cw, ch);
        const leaving = 1 - clamp01(t / time.appear[0]);
        if (old && leaving && !still) {
          g.globalAlpha = leaving;
          g.drawImage(old, 0, 0, cw, ch);
        }
        g.fillStyle = color.bg[0];
        const end = still || t >= Math.max(dragged ? 0 : PLOT, covered ? 0 : COVER + FADE);
        if (covered || end) {
          g.globalAlpha = VEIL;
          g.fillRect(0, 0, cw, ch);
        } else
          for (const b of cells) {
            g.globalAlpha = VEIL * clamp01((t - b.t * COVER) / FADE);
            g.fillRect(b.x, b.y, b.w, b.h);
          }
        // Lines on their way out stay readable over a cover that was there already
        if (covered && old && leaving && !still) {
          g.globalAlpha = leaving;
          g.drawImage(old, 0, 0, cw, ch);
        }
        g.globalAlpha = 1;
        g.drawImage(sheet, 0, 0);
        if (end) s.plotted = true;
        return end;
      };
      // The first frame of a drag is there with the finger
      if (!((still || dragged) && frame(0))) s.stop = play(frame);
    });
    return () => cancelAnimationFrame(raf);
  }, [guide, over]);
  return <canvas ref={ref} className="guide" aria-hidden="true" />;
}
