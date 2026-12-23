// Pictures and facts of a piece, all read from the piece itself: nothing here stands in for information.
import React, { useEffect, useMemo, useRef } from 'react';
import tinycolor from 'tinycolor2';
import { makeRng } from '../../render/prng';
import FileName from '../../components/FileNameGenerator';
import { generateArtwork } from '../../render/generateArtwork';
import renderArtwork from '../../render/renderArtwork';
import { NEBULA_PIXELS_LITE, prepareNebula } from '../../render/nebula';
import { shapeOutline } from '../../render/shapePath';
import { drawLayeredStar } from '../../render/starLayers';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { color } from '../tokens';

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
    g.fillStyle = color.fg[0];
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
