// Pictures and facts of a piece, all read from the piece itself: nothing here stands in for information.
import React, { useEffect, useMemo, useRef } from 'react';
import tinycolor from 'tinycolor2';
import { makeRng } from '../../render/prng';
import FileName from '../../components/FileNameGenerator';
import { figureOf } from '../../render/designSettings';
import { generateArtwork } from '../../render/generateArtwork';
import renderArtwork from '../../render/renderArtwork';
import { NEBULA_PIXELS_LITE, prepareNebula } from '../../render/nebula';
import { shapeOutline } from '../../render/shapePath';
import { drawLayeredStar, drawStarLinks } from '../../render/starLayers';
import { isChaos, learn, paletteOf, usePalette } from '../found';
import { animate } from '../motion';
import { color, far, time } from '../tokens';

// The smallest pictures are drawn with this long edge and shrunk: drawn at their own size, every one of a piece's
// fine stars fills a pixel, and a starry one turns to static (Aaron, 2026-12-25)
export const DRAWN = 1200;

const names = new Map();
export const nameOf = seed => {
  if (!names.has(seed))
    names.set(
      seed,
      FileName(makeRng(`${seed}-name`))
        .replace(/-.*/, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
    );
  return names.get(seed);
};
// A saved piece keeps the name it was saved under, everywhere it goes
export const giveName = (seed, name) => names.set(seed, name);
export const giveTitle = (seed, title) =>
  title && giveName(seed, title.replace(/-.*/, '').replace(/([a-z])([A-Z])/g, '$1 $2'));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const STYLE = { lattice: 'Lattice', mosaic: 'Mosaic', flower: 'Flower', golden: 'Golden' };
const SCOPE = { hubble: 'Hubble', webb: 'Webb', roman: 'Roman' };

export function useFacts(design) {
  const palette = usePalette(design);
  const facts = useMemo(() => {
    const cfg = generateArtwork(design.seed, 1600, 900, design.colors, design.settings);
    const g = cfg.settings.geometry;
    const shapes = cfg.geometryConfig?.shapes ?? [];
    return {
      cfg,
      name: nameOf(design.seed),
      seed: design.seed,
      shapes: shapes.length,
      style: shapes.length ? (STYLE[g.style] ?? 'Lattice') : 'None',
      figure: shapes.length ? cap(figureOf(g)) : 'None',
      symmetry: Math.round(g.coherence * 100),
      stars: cfg.starFieldConfig.stars.length + cfg.starFieldConfig.smallStars.length,
      starStyle: cap(g.starStyle),
      scope: SCOPE[g.starType] ?? cap(g.starType),
      nebula: cfg.nebulaConfig.tier === 'none' ? 'None' : cap(cfg.nebulaConfig.tier),
      nebulaShape: cap(g.nebulaShape)
    };
  }, [design]);
  return useMemo(() => ({ ...facts, palette }), [facts, palette]);
}

// How much of the picture sits nearest each of the piece's colors, counted over a small copy of it. A chaos piece's
// colors are found here first (found.js).
export function measure(img, design) {
  const c = document.createElement('canvas');
  const w = (c.width = 240);
  const h = (c.height = Math.max(1, Math.round((240 * img.height) / img.width)));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h);
  learn(design, px);
  const cols = paletteOf(design).map(p => tinycolor(p).toRgb());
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

// The geometry layer as line work, from the same points the artwork fills
function linesOf(cfg) {
  const { shapes = [], width = 1600, height = 900 } = cfg.geometryConfig ?? {};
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
}
export const Blueprint = React.memo(function Blueprint({ cfg }) {
  const { width = 1600, height = 900 } = cfg.geometryConfig ?? {};
  const d = useMemo(() => linesOf(cfg), [cfg]);
  return (
    <svg
      className="plot"
      viewBox={`0 0 ${width} ${height}`}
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

// What the pictures below are drawn from: the last piece at rest. While one is changed they stay as they were;
// from the press of a new one until it is printed there is nothing (null), and they drain.
// `early`: a change shows as its print starts to land, with the shapes' line work, for a picture cheap enough to draw
// then (the star, not the nebula).
export function useKept(site, facts, early = false) {
  const kept = useRef(null);
  const landing = early && site.phase !== 'plot' && site.isTune() && !site.isHack();
  if (landing || (site.rest && site.rest === site.shown)) {
    if (kept.current?.design !== site.shown) kept.current = { design: site.shown, cfg: facts.cfg };
  } else if (site.phase === 'plot') kept.current = null;
  return kept.current;
}

// A picture that changes the way the piece's colors do, only slower, and setting off gently: at their pace it was
// most of the way in four frames, and just popped in (Aaron, 2026-12-25). The new one rises and the old one
// goes from under it, since a star is see-through and would show the last one behind it. `draw` returns what to show,
// or a promise of it, for the picture `key` names; no key drains it.
function useRising(key, draw) {
  const top = useRef(null);
  const under = useRef(null);
  const dry = useRef(true);
  useEffect(() => {
    let on = true;
    const [a, b] = [top.current, under.current];
    const wipe = c => c.getContext('2d').clearRect(0, 0, c.width, c.height);
    const [full, none] = [{ clipPath: 'inset(0)' }, { clipPath: 'inset(100% 0 0)' }];
    const gone = { clipPath: 'inset(0 0 100%)' };
    const move = (c, from, to) =>
      animate(c, [from, to], time.travel[0], `cubic-bezier(${far.join()})`);
    if (!key) {
      if (dry.current) return undefined;
      dry.current = true;
      move(a, full, none);
      return undefined;
    }
    Promise.resolve(draw(a)).then(
      img => {
        if (!on || !top.current) return;
        for (const c of [a, b]) c.getAnimations().forEach(m => m.cancel());
        wipe(b);
        if (!dry.current) b.getContext('2d').drawImage(a, 0, 0);
        wipe(a);
        a.getContext('2d').drawImage(img, 0, 0);
        dry.current = false;
        move(a, none, full);
        move(b, full, gone);
      },
      () => {}
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [under, top];
}
const sheet = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// The same line work as a small picture that changes when the shapes do
export const ShapePlot = React.memo(function ShapePlot(/** @type {{ cfg: any }} */ { cfg }) {
  const lines = useMemo(() => linesOf(cfg), [cfg]);
  const refs = useRising(lines, into => {
    const { width = 1600, height = 900 } = cfg.geometryConfig ?? {};
    const c = sheet(640, 360);
    const g = c.getContext('2d');
    // A hairline as shown, however small that is
    const k = Math.max(into.clientWidth / c.width, into.clientHeight / c.height) || 0.4;
    g.scale(c.width / width, c.height / height);
    g.lineWidth = width / c.width / k;
    g.strokeStyle = color.fg[0];
    g.stroke(new Path2D(lines));
    return c;
  });
  return refs.map((r, i) => (
    <canvas key={i} ref={r} width={640} height={360} className="plot" aria-hidden="true" />
  ));
});

// The piece's largest star, close up and in ink, with the lines that join it to others: what a new star look
// changes
/** @param {{ kept: any }} props */
export const StarClose = React.memo(function StarClose({ kept }) {
  const look = kept?.cfg.starFieldConfig.look;
  const refs = useRising(
    kept &&
      `${kept.design.seed}${JSON.stringify(look)}${['starSeed', 'starLength', 'starAmount', 'starSize', 'starCluster'].map(k => kept.cfg.settings.geometry[k])}`,
    () => {
      const c = sheet(420, 420);
      const g = c.getContext('2d');
      const { stars } = kept.cfg.starFieldConfig;
      const at = stars.reduce((best, s, i) => (s.size > stars[best].size ? i : best), 0);
      // Its spikes reach about this many half-widths out
      const reach = Math.max(1.6, kept.cfg.settings.geometry.starLength ?? 3);
      const size = c.width / (reach * 0.72); // the tips run off the edge, so the middle reads
      if (look.links) {
        const zoom = size / stars[at].size;
        const mid = s => ({ x: s.x + s.size / 2, y: s.y + s.size / 2 });
        g.save();
        g.translate(c.width / 2, c.height / 2);
        g.scale(zoom, zoom);
        g.translate(-mid(stars[at]).x, -mid(stars[at]).y);
        drawStarLinks(
          g,
          stars.map(s => ({ ...mid(s), size: s.size, u: s.size / look.scale })),
          look.scale,
          look
        );
        g.restore();
      }
      drawLayeredStar(g, c.width / 2, c.height / 2, size, stars[at].size / look.scale, {
        ...look,
        seed: stars[at].id ?? at
      });
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = color.fg[0];
      g.fillRect(0, 0, c.width, c.height);
      return c;
    }
  );
  return refs.map((r, i) => (
    <canvas key={i} ref={r} width={420} height={420} className="plot" aria-hidden="true" />
  ));
});

// The piece with its shapes and stars taken out: background and nebula alone
/** @param {{ kept: any }} props */
export function GasPlot({ kept }) {
  const design = kept?.design;
  const refs = useRising(
    // Not for new shapes or stars, which are not in it
    design &&
      `${design.seed}${design.colors.join()}${isChaos(design) ? `chaos${design.settings.geometry.colorSeed}` : ''}${JSON.stringify(
        Object.entries(design.settings?.geometry ?? {}).filter(([k]) => /^nebula|^finish/.test(k))
      )}`,
    async () => {
      const cfg = generateArtwork(design.seed, 640, 360, design.colors, design.settings, {
        nebulaPixels: NEBULA_PIXELS_LITE
      });
      await prepareNebula(cfg);
      return renderArtwork({
        ...cfg,
        geometryConfig: null,
        starFieldConfig: { ...cfg.starFieldConfig, stars: [], smallStars: [] }
      });
    }
  );
  return refs.map((r, i) => (
    <canvas key={i} ref={r} width={640} height={360} className="plot" aria-hidden="true" />
  ));
}
