// The artwork's own data, drawn. Everything here is read from the piece on screen: nothing is
// decoration standing in for information. Shared by the three site options (options.jsx).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import FileName from '../components/FileNameGenerator';
import { generateArtwork } from '../render/generateArtwork';
import renderArtwork from '../render/renderArtwork';
import { NEBULA_PIXELS_LITE, prepareNebula } from '../render/nebula';
import { shapeOutline } from '../render/shapePath';
import { drawLayeredStar } from '../render/starLayers';
import { resolveDesignPalette } from '../render/resolvedPalette';

const names = new Map();
export const nameOf = seed => {
  if (!names.has(seed))
    names.set(
      seed,
      FileName()
        .replace(/-.*/, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
    );
  return names.get(seed);
};
// A saved piece keeps the name it was saved under, everywhere it goes
export const giveName = (seed, name) => names.set(seed, name);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const hex = c => tinycolor(c).toHexString().toUpperCase();
const STYLE = { lattice: 'Lattice', mosaic: 'Mosaic', flower: 'Flower', golden: 'Golden' };
const SCOPE = { hubble: 'Hubble', webb: 'Webb', roman: 'Roman' };

export function useFacts(design) {
  return useMemo(() => {
    const cfg = generateArtwork(design.seed, 1600, 900, design.colors, design.settings);
    const g = cfg.settings.geometry;
    const shapes = cfg.geometryConfig?.shapes ?? [];
    return {
      cfg,
      name: nameOf(design.seed),
      seed: design.seed,
      palette: resolveDesignPalette(design).map(hex),
      shapes: shapes.length,
      style: shapes.length ? STYLE[g.style] : 'None',
      symmetry: Math.round(g.coherence * 100),
      stars: cfg.starFieldConfig.stars.length + cfg.starFieldConfig.smallStars.length,
      starStyle: cap(g.starStyle),
      scope: SCOPE[g.starType] ?? cap(g.starType),
      nebula: cfg.nebulaConfig.tier === 'none' ? 'None' : cap(cfg.nebulaConfig.tier),
      nebulaShape: cap(g.nebulaShape)
    };
  }, [design]);
}

// How much of the picture sits nearest each palette colour, counted over a small copy of it
export function measure(img, palette) {
  const c = document.createElement('canvas');
  const w = (c.width = 240);
  const h = (c.height = Math.max(1, Math.round((240 * img.height) / img.width)));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h);
  const cols = palette.map(p => tinycolor(p).toRgb());
  const n = cols.map(() => 0);
  for (let i = 0; i < px.data.length; i += 16) {
    let best = 0;
    let bd = Infinity;
    cols.forEach((q, k) => {
      const d = (q.r - px.data[i]) ** 2 + (q.g - px.data[i + 1]) ** 2 + (q.b - px.data[i + 2]) ** 2;
      if (d < bd) [bd, best] = [d, k];
    });
    n[best]++;
  }
  const total = n.reduce((a, b) => a + b, 0);
  return { px, shares: n.map(v => v / total) };
}

/* ---------- marks ---------- */

// A piece's own emblem: the seed's bits fill one sixth of a hexagon, mirrored and turned round it.
// The logo is a faceted hexagon, so every piece's mark belongs to the same family.
export const Emblem = React.memo(function Emblem({ seed, palette, size = 32 }) {
  const cells = useMemo(() => {
    let h = 2166136261;
    const next = () => {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      return (h >>> 0) / 4294967296;
    };
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const ROWS = 3;
    const u = [1, 0];
    const v = [0.5, Math.sqrt(3) / 2];
    const at = (r, i) => [((r - i) * u[0] + i * v[0]) / ROWS, ((r - i) * u[1] + i * v[1]) / ROWS];
    const wedge = [];
    for (let r = 0; r < ROWS; r++) {
      const row = 2 * r + 1;
      const picks = [];
      for (let k = 0; k <= r; k++)
        picks.push(next() < 0.72 ? Math.floor(next() * palette.length) : -1);
      for (let k = 0; k < row; k++) {
        const i = k >> 1;
        const tri =
          k % 2
            ? [at(r, i), at(r + 1, i + 1), at(r, i + 1)]
            : [at(r, i), at(r + 1, i), at(r + 1, i + 1)];
        wedge.push({ tri, c: picks[Math.min(k, row - 1 - k)] });
      }
    }
    const out = [];
    for (let t = 0; t < 6; t++) {
      const a = (t * Math.PI) / 3 + Math.PI / 6;
      for (const { tri, c } of wedge)
        if (c >= 0)
          out.push({
            c,
            d: tri
              .map(
                ([x, y]) =>
                  `${(x * Math.cos(a) - y * Math.sin(a)).toFixed(3)},${(x * Math.sin(a) + y * Math.cos(a)).toFixed(3)}`
              )
              .join(' ')
          });
    }
    return out;
  }, [seed, palette.length]);
  return (
    <svg className="emblem" width={size} height={size} viewBox="-1 -1 2 2" aria-hidden="true">
      {cells.map((c, i) => (
        <polygon
          key={i}
          points={c.d}
          fill={palette[c.c]}
          stroke={palette[c.c]}
          strokeWidth="0.012"
        />
      ))}
    </svg>
  );
});

// Each colour as wide as its real share of the picture
export const ShareBar = React.memo(function ShareBar({ palette, shares, label = false }) {
  return (
    <div className="sharebar" aria-hidden="true">
      {palette.map((c, i) => (
        <i key={i} style={{ background: c, flexGrow: Math.max(0.02, shares?.[i] ?? 1) }}>
          {label && (shares?.[i] ?? 0) > 0.08 && <b>{Math.round((shares?.[i] ?? 0) * 100)}</b>}
        </i>
      ))}
    </div>
  );
});

// The geometry layer as line work, from the same points the artwork fills
export const Blueprint = React.memo(function Blueprint({ cfg }) {
  const d = useMemo(() => {
    const { shapes, width, height } = cfg.geometryConfig ?? { shapes: [] };
    return shapes
      .slice(0, 1200)
      .map(
        s =>
          (s.path ? shapeOutline(s) : s.points.slice(0, 3))
            .map(
              ([x, y], i) =>
                `${i ? 'L' : 'M'}${(width / 2 - y).toFixed(0)} ${(height / 2 + x).toFixed(0)}`
            )
            .join('') + 'Z'
      )
      .join('');
  }, [cfg]);
  return (
    <svg
      className="plot"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <path
        d={d}
        pathLength="1"
        fill="none"
        stroke="currentColor"
        vectorEffect="non-scaling-stroke"
        strokeWidth="1"
      />
    </svg>
  );
});

export const StarMap = React.memo(function StarMap({ cfg }) {
  const big = useMemo(() => [...cfg.starFieldConfig.stars].sort((a, b) => b.size - a.size), [cfg]);
  return (
    <svg
      className="plot"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g fill="currentColor">
        {big.slice(12).map((s, i) => (
          <circle
            key={i}
            cx={s.x + s.size / 2}
            cy={s.y + s.size / 2}
            r={Math.max(2.5, s.size / 8)}
            opacity="0.6"
          />
        ))}
      </g>
      <g stroke="currentColor" fill="none">
        {big.slice(0, 12).map((s, i) => {
          const [x, y] = [s.x + s.size / 2, s.y + s.size / 2];
          const r = Math.max(18, s.size / 2);
          return (
            <path
              key={i}
              vectorEffect="non-scaling-stroke"
              d={`M${x - r * 1.6} ${y}h${r * 3.2}M${x} ${y - r * 1.6}v${r * 3.2}M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`}
            />
          );
        })}
      </g>
    </svg>
  );
});

// The piece's largest star, close up and in ink: the one thing a new star look changes (where the
// stars sit belongs to the seed, so a map of them stays the same)
export const StarClose = React.memo(function StarClose({ cfg }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const g = c.getContext('2d');
    const { look, stars } = cfg.starFieldConfig;
    const at = stars.reduce((best, s, i) => (s.size > stars[best].size ? i : best), 0);
    // Its spikes reach about this many half-widths out
    const reach = Math.max(1.6, cfg.settings.geometry.starLength ?? 3);
    const size = c.width / (reach * 0.72); // the tips run off the edge, so the middle reads
    g.clearRect(0, 0, c.width, c.height);
    drawLayeredStar(g, c.width / 2, c.height / 2, size, stars[at].size / look.scale, {
      ...look,
      seed: at
    });
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#131313';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
  }, [cfg]);
  return <canvas ref={ref} width={420} height={420} className="plot" aria-hidden="true" />;
});

// The piece with its shapes and stars taken out: background and nebula alone
export function GasPlot({ design }) {
  const ref = useRef(null);
  useEffect(() => {
    let on = true;
    (async () => {
      const cfg = generateArtwork(design.seed, 640, 360, design.colors, design.settings, {
        nebulaPixels: NEBULA_PIXELS_LITE
      });
      await prepareNebula(cfg);
      if (!on || !ref.current) return;
      const bare = {
        ...cfg,
        geometryConfig: null,
        starFieldConfig: { ...cfg.starFieldConfig, stars: [], smallStars: [] }
      };
      ref.current.getContext('2d').drawImage(renderArtwork(bare), 0, 0);
    })();
    return () => {
      on = false;
    };
  }, [design]);
  return <canvas ref={ref} width={640} height={360} className="plot" aria-hidden="true" />;
}

/* ---------- the artwork itself ---------- */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// The current piece filling its box, with a probe: point anywhere to read the colour and place.
// A new piece cuts in as a run of columns. `onLanded` fires on the frame it starts to show.
export function ArtWindow({ design, renderDesignBlob, minWait, onLanded, children }) {
  const box = useRef(null);
  const canvas = useRef(null);
  const data = useRef(null);
  const [probe, setProbe] = useState(null);
  const [size, setSize] = useState(null);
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
    const started = performance.now();
    const c = canvas.current;
    let on = true;
    let raf = 0;
    (async () => {
      const dpr = Math.min(2, devicePixelRatio);
      const w = Math.round(w0 * dpr);
      const h = Math.round(h0 * dpr);
      const img = await createImageBitmap(await renderDesignBlob(design, w, h));
      const hold = calm() ? 0 : minWait() - (performance.now() - started);
      if (hold > 0) await new Promise(r => setTimeout(r, hold));
      if (!on) return img.close();
      const fresh = c.width !== w || c.height !== h;
      if (fresh) [c.width, c.height] = [w, h];
      const m = measure(img, resolveDesignPalette(design));
      data.current = m.px;
      onLanded(design, m.shares);
      const g = c.getContext('2d');
      const finish = () => {
        g.drawImage(img, 0, 0);
        img.close();
      };
      if (calm()) return finish();
      const cols = 16;
      const t0 = performance.now();
      raf = requestAnimationFrame(function step(now) {
        const t = (now - t0) / 1000;
        if (t > 0.45) return finish();
        for (let i = 0; i < cols; i++) {
          const p = Math.min(1, Math.max(0, (t - i * 0.015) / 0.16));
          const e = 1 - (1 - p) ** 3;
          const x = Math.floor((i * w) / cols);
          const cw = Math.min(w - x, Math.ceil(w / cols) + 1);
          const y = Math.ceil(h * e);
          if (y) g.drawImage(img, x, 0, cw, y, x, 0, cw, y);
        }
        raf = requestAnimationFrame(step);
      });
    })().catch(e => on && console.warn('Artwork render failed:', e));
    return () => {
      on = false;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, w0, h0]);
  const point = e => {
    const r = box.current.getBoundingClientRect();
    const px = data.current;
    if (!px) return;
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const i =
      (Math.min(px.height - 1, Math.floor(y * px.height)) * px.width +
        Math.min(px.width - 1, Math.floor(x * px.width))) *
      4;
    setProbe({ x, y, c: hex({ r: px.data[i], g: px.data[i + 1], b: px.data[i + 2] }) });
  };
  return (
    <div
      className="artwin"
      ref={box}
      onPointerMove={point}
      onPointerDown={point}
      onPointerLeave={() => setProbe(null)}
    >
      <canvas ref={canvas} role="img" aria-label={`${nameOf(design.seed)}, the current artwork`} />
      {probe && (
        <div className="probe" aria-hidden="true">
          <i className="px" style={{ left: `${probe.x * 100}%` }} />
          <i className="py" style={{ top: `${probe.y * 100}%` }} />
          <span
            className={`${probe.x > 0.8 ? 'flip' : ''} ${probe.y > 0.85 ? 'up' : ''}`}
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
      {children}
    </div>
  );
}
