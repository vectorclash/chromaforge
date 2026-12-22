// How Proof moves. Four rules, taken from stepping through Marathon's own menus and brand films
// (2026-12-22) and turned into a print shop's process, which is what this look is about:
//   1. Hold, then hit. Interface changes are hard steps, over in 0.2s. Nothing slides or blurs.
//   2. Plot, then ink. Line work comes first, colour lands on it, and the crop marks close round it.
//   3. Type is set in place: letters appear where they belong, in no order.
//   4. One quiet thing moves at a time. At rest that is the inspector, going from star to star.
// Everything here is timed through `K` so the slow-motion switch slows all of it together.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { generateArtwork } from '../render/generateArtwork';
import renderArtwork from '../render/renderArtwork';
import { prepareNebula } from '../render/nebula';
import { shapeOutline } from '../render/shapePath';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { measure, nameOf } from './artData';

let K = 1;
export const setSlow = on => {
  K = on ? 5 : 1;
  document.documentElement.style.setProperty('--k', String(K));
};
export const tempo = () => K;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp01 = v => Math.min(1, Math.max(0, v));
const PAPER = '#f4f4f1';
const INK = '#131313';

// Run fn(t seconds) every frame until it returns true. Returns a stop function.
export function play(fn) {
  const t0 = performance.now();
  let raf = requestAnimationFrame(function step(now) {
    if (!fn((now - t0) / 1000 / K)) raf = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(raf);
}

/* ---------- type ---------- */

// Text set in place. A change drops the old letters out and sets the new ones, both in random order.
export function Set({ text, delay = 0, on = true }) {
  const [shown, setShown] = useState({ text: '', off: null });
  const now = useRef('');
  useEffect(() => {
    if (!on) return undefined;
    if (calm()) {
      now.current = text;
      setShown({ text, off: null });
      return undefined;
    }
    const old = now.current;
    now.current = text;
    if (old === text) return undefined;
    const outAt = [...old].map(() => Math.random());
    const inAt = [...text].map(() => Math.random());
    const OUT = old ? 0.13 : 0;
    let last = '';
    return play(t => {
      const s = t - delay;
      if (s < 0) return false;
      const leaving = s < OUT;
      const p = leaving ? s / OUT : (s - OUT) / 0.2;
      const off = leaving ? outAt.map(a => a < p) : inAt.map(a => a > p);
      const key = leaving + off.join();
      if (key !== last) {
        last = key;
        setShown({ text: leaving ? old : text, off: p >= 1 && !leaving ? null : off });
      }
      return !leaving && p >= 1;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, on]);
  let i = 0;
  return (
    <span className="set">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {(shown.text || text).split(' ').map((word, w) => (
          <React.Fragment key={w}>
            {w > 0 && ' '}
            <span className="set-word">
              {[...word].map((c, n) => {
                const at = i++;
                if (n === word.length - 1) i++;
                return (
                  <span
                    key={n}
                    style={!shown.text || shown.off?.[at] ? { visibility: 'hidden' } : undefined}
                  >
                    {c}
                  </span>
                );
              })}
            </span>
          </React.Fragment>
        ))}
      </span>
    </span>
  );
}

// A number that counts up to its value in steps
export function Count({ value, time = 0.35, delay = 0 }) {
  const [n, setN] = useState(calm() ? value : 0);
  useEffect(() => {
    if (calm()) {
      setN(value);
      return undefined;
    }
    return play(t => {
      const p = clamp01((Math.floor(Math.max(0, t - delay) / 0.04) * 0.04) / time);
      setN(Math.round(value * p));
      return p >= 1;
    });
  }, [value, time, delay]);
  return n.toLocaleString('en-US');
}

/* ---------- arriving ---------- */

// True once the element has been on screen
export function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), {
      rootMargin: '0px 0px -12% 0px'
    });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return [ref, seen];
}

// A button that flickers in blocks when pressed
export function Press({ children, className = '', onClick, ...rest }) {
  const [hit, setHit] = useState(0);
  const cells = useMemo(() => Array.from({ length: 24 }, () => Math.random()), [hit]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      className={`press ${className}`}
      onClick={e => {
        setHit(h => h + 1);
        onClick?.(e);
      }}
      {...rest}
    >
      {hit > 0 && (
        <span className="press-cells" key={hit} aria-hidden="true">
          {cells.map((r, i) => (
            <i key={i} style={/** @type {any} */ ({ '--d': r.toFixed(2) })} />
          ))}
        </span>
      )}
      {children}
    </button>
  );
}

export const Marks = () => (
  <span className="marks" aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </span>
);

/* ---------- the plate ---------- */

// Blocks of mixed sizes covering w x h, each with its moment (0..1)
export function blocks(w, h) {
  const rows = 9;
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

/**
 * The artwork, printed: old piece cleared, line work plotted, colour laid, shapes filled, stars set. The layers are the piece's real ones, rendered apart.
 * `onPhase(phase, design, shares)`: 'plot' | 'ink' | 'stars' | 'done'.
 * @param {{ design: any, renderDesignBlob: any, isTune: () => boolean, isHack?: () => boolean, onPhase: (phase: string, design: any, shares?: number[]) => void }} props
 */
export function Plate({ design, renderDesignBlob, isTune, isHack = () => false, onPhase }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const live = useRef({ px: null, stars: [], drawn: false, user: false });
  const [size, setSize] = useState(null);
  const [probe, setProbe] = useState(null);
  const [rest, setRest] = useState(0);

  useEffect(() => {
    let t = 0;
    const read = () => setSize([box.current.clientWidth, box.current.clientHeight]);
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
  const [w0, h0] = size ?? [0, 0];

  useEffect(() => {
    if (!w0 || design.colors.length < 2) return undefined;
    const s = live.current;
    const c = canvas.current;
    const g = c.getContext('2d');
    const dpr = Math.min(2, devicePixelRatio);
    const w = Math.round(w0 * dpr);
    const h = Math.round(h0 * dpr);
    const resized = s.drawn === design;
    const quick = calm() || resized || (isTune() && s.drawn);
    let on = true;
    let stop = () => {};
    let full = null;
    s.stars = [];
    setProbe(null);

    const run = fn =>
      new Promise(done => {
        stop = play(t => {
          if (!on) return true;
          const end = fn(t);
          if (end) done();
          return end;
        });
      });
    // Lay an image (or the paper) down block by block
    const lay = (img, secs) => {
      const cells = blocks(w, h).sort((a, b) => a.t - b.t);
      let n = 0;
      return run(t => {
        const p = t / secs;
        while (n < cells.length && cells[n].t <= p) {
          const b = cells[n++];
          if (img) g.drawImage(img, b.x, b.y, b.w, b.h, b.x, b.y, b.w, b.h);
          else g.fillRect(b.x, b.y, b.w, b.h);
        }
        return n === cells.length;
      });
    };
    // Torn in: each strip lands as one column of itself smeared across, then as the picture. It is
    // always in its right place, so nothing jumps when it resolves.
    const tear = (img, secs) => {
      const rows = [];
      for (let y = 0; y < h;) {
        const rh = Math.min(h - y, Math.round(dpr * (6 + Math.random() ** 2 * 60)));
        rows.push({ y, h: rh, t: Math.random() * 0.55, x: Math.floor(Math.random() * (w - 2)) });
        y += rh;
      }
      return run(t => {
        const p = t / secs;
        for (const r of rows) {
          if (!r.smeared && p >= r.t) {
            r.smeared = true;
            g.drawImage(img, r.x, r.y, 2, r.h, 0, r.y, w, r.h);
          }
          if (!r.down && p >= r.t + 0.45) {
            r.down = true;
            g.drawImage(img, 0, r.y, w, r.h, 0, r.y, w, r.h);
          }
        }
        return p >= 1;
      });
    };
    const settle = m => {
      s.px = m.px;
      s.drawn = design;
      const cfg = generateArtwork(design.seed, w, h, design.colors, design.settings);
      s.stars = [...cfg.starFieldConfig.stars]
        .sort((a, b) => b.size - a.size)
        .filter(q => q.x > w * 0.06 && q.x < w * 0.94 && q.y > h * 0.1 && q.y < h * 0.88)
        .slice(0, 9)
        .sort((a, b) => a.x - b.x)
        .map(q => ({ x: (q.x + q.size / 2) / w, y: (q.y + q.size / 2) / h }));
    };

    (async () => {
      const fullJob = renderDesignBlob(design, w, h).then(createImageBitmap);
      if (quick) {
        const hacked = isHack() && !calm() && !resized && s.drawn;
        const began = performance.now();
        full = await fullJob;
        // The page has to be taken over before anything lands
        if (hacked) await run(() => performance.now() - began > 260 * K);
        if (!on) return;
        if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
        const m = measure(full, resolveDesignPalette(design));
        onPhase('ink', design, m.shares);
        if (calm() || resized) g.drawImage(full, 0, 0);
        else if (hacked) await tear(full, 0.34);
        else await lay(full, 0.22);
        settle(m);
        onPhase('done', design, m.shares);
        setRest(r => r + 1);
        return;
      }
      if (c.width !== w || c.height !== h) {
        [c.width, c.height] = [w, h];
        s.drawn = false;
      }
      if (!s.drawn) {
        g.fillStyle = PAPER;
        g.fillRect(0, 0, w, h);
      }
      onPhase('plot', design);

      // The piece's layers, made apart at half size: they are each on screen for a moment
      const cfg = generateArtwork(
        design.seed,
        Math.round(w / 2),
        Math.round(h / 2),
        design.colors,
        design.settings
      );
      const layerJob = prepareNebula(cfg).then(() => {
        const sheet = extra => {
          const k = document.createElement('canvas');
          [k.width, k.height] = [w, h];
          const q = k.getContext('2d');
          q.drawImage(
            renderArtwork({
              ...cfg,
              starFieldConfig: { ...cfg.starFieldConfig, stars: [], smallStars: [] },
              ...extra
            }),
            0,
            0,
            w,
            h
          );
          return k;
        };
        return [sheet({ geometryConfig: null }), sheet({})];
      });
      const shapes = (cfg.geometryConfig?.shapes ?? []).slice(0, 1200).map(sh => {
        const path = new Path2D();
        (sh.path ? shapeOutline(sh) : sh.points.slice(0, 3)).forEach(([x, y], i) =>
          path[i ? 'lineTo' : 'moveTo'](w / 2 - y * 2, h / 2 + x * 2)
        );
        path.closePath();
        return path;
      });
      let ready = null;
      let failed = null;
      Promise.all([fullJob, layerJob]).then(
        r => (ready = r),
        e => (failed = e)
      );

      if (s.drawn) {
        g.fillStyle = PAPER;
        await lay(null, 0.16);
      }
      g.strokeStyle = INK;
      g.lineWidth = dpr;
      let n = 0;
      await run(t => {
        const upTo = Math.ceil(clamp01(t / 0.36) * shapes.length);
        for (; n < upTo; n++) g.stroke(shapes[n]);
        return (t > 0.42 && ready) || failed;
      });
      if (failed) throw failed;
      const [img, [ground, filled]] = ready;
      full = img;
      const q = ground.getContext('2d');
      q.strokeStyle = INK;
      q.lineWidth = dpr;
      shapes.forEach(p => q.stroke(p));
      const m = measure(full, resolveDesignPalette(design));
      onPhase('ink', design, m.shares);
      await lay(ground, 0.17);
      await run(t => t > 0.07);
      if (shapes.length) await lay(filled, 0.17);
      onPhase('stars', design, m.shares);
      // The stars come up in place, a few at a time, and the picture never moves: jolting the whole
      // sheet into register here was the first version, and it felt odd (Aaron). The crop marks
      // closing round it are the finish.
      await lay(full, 0.28);
      settle(m);
      onPhase('done', design, m.shares);
      setRest(r => r + 1);
    })()
      .catch(e => {
        if (!on) return;
        console.warn('Artwork render failed:', e);
        onPhase('done', design);
      })
      .finally(() => full?.close());
    return () => {
      on = false;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, w0, h0]);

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
      timer = window.setTimeout(next, 2600 * K);
    };
    timer = window.setTimeout(next, 1800 * K);
    return () => clearTimeout(timer);
  }, [rest]);

  const point = e => {
    const s = live.current;
    const r = box.current.getBoundingClientRect();
    s.user = true;
    if (!s.px || s.drawn !== design) return;
    const x = clamp01((e.clientX - r.left) / r.width);
    const y = clamp01((e.clientY - r.top) / r.height);
    setProbe({ x, y, c: hexAt(s.px, x, y) });
  };
  const leave = () => {
    live.current.user = false;
    setProbe(null);
  };
  return (
    <div
      className="artwin"
      ref={box}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={leave}
      onPointerCancel={leave}
    >
      <canvas ref={canvas} role="img" aria-label={`${nameOf(design.seed)}, the current artwork`} />
      {probe && (
        <div className={`probe ${probe.auto ? 'auto' : ''}`} aria-hidden="true">
          <i className="px" style={{ left: `${probe.x * 100}%` }} />
          <i className="py" style={{ top: `${probe.y * 100}%` }} />
          <span
            className={`${probe.x > 0.75 ? 'flip' : ''} ${probe.y > 0.85 ? 'up' : ''}`}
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
    </div>
  );
}

/* ---------- line work before the print is ready ---------- */

// Over the plate while a control is dragged, and from the press of a reroll until its ink lands.
// `guide`: { layer: 'shapes' | 'stars', seed, colors, settings }
export function Guide({ guide }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!guide) return undefined;
    const raf = requestAnimationFrame(() => {
      const c = ref.current;
      if (!c) return;
      const dpr = Math.min(2, devicePixelRatio);
      const [cw, ch] = [Math.round(c.clientWidth * dpr), Math.round(c.clientHeight * dpr)];
      if (c.width !== cw || c.height !== ch) [c.width, c.height] = [cw, ch];
      const w = 1600;
      const h = Math.round((w * ch) / cw);
      const cfg = generateArtwork(guide.seed, w, h, guide.colors, guide.settings);
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cw, ch);
      g.setTransform(cw / w, 0, 0, ch / h, 0, 0);
      g.strokeStyle = '#131313';
      g.lineWidth = (dpr * w) / cw;
      g.beginPath();
      if (guide.layer === 'shapes')
        for (const sh of (cfg.geometryConfig?.shapes ?? []).slice(0, 1200)) {
          (sh.path ? shapeOutline(sh) : sh.points.slice(0, 3)).forEach(([x, y], i) =>
            g[i ? 'lineTo' : 'moveTo'](w / 2 - y, h / 2 + x)
          );
          g.closePath();
        }
      else {
        const geo = cfg.settings.geometry;
        const arms = geo.starType === 'hubble' ? 4 : 6;
        for (const st of [...cfg.starFieldConfig.stars]
          .sort((a, b) => b.size - a.size)
          .slice(0, 90)) {
          const r = st.size / 2;
          const [x, y] = [st.x + r, st.y + r];
          g.moveTo(x + r * 0.35, y);
          g.arc(x, y, r * 0.35, 0, Math.PI * 2);
          for (let k = 0; k < arms; k++) {
            const a = (k * 2 * Math.PI) / arms + (arms === 6 ? Math.PI / 6 : 0);
            g.moveTo(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35);
            g.lineTo(x + Math.cos(a) * r * geo.starLength, y + Math.sin(a) * r * geo.starLength);
          }
        }
      }
      g.stroke();
    });
    return () => cancelAnimationFrame(raf);
  }, [guide]);
  return <canvas ref={ref} className="guide" data-on={guide ? '' : undefined} aria-hidden="true" />;
}
