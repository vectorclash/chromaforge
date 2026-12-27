// What the Proof look's ads are drawn with (reel.js, explainer.js): paper, ink, type that is set in
// place, and quick glides. All pure functions of time, so a preview and a file agree.
import tinycolor from 'tinycolor2';
import { generateArtwork } from '../../render/generateArtwork';
import renderArtwork from '../../render/renderArtwork';
import { NEBULA_PIXELS_LITE, prepareNebula } from '../../render/nebula';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { shapeOutline } from '../../render/shapePath';
import { nameFor } from './names';

// The frame being drawn: always an ad's full size (AD_SIZES), whatever the canvas shows it at. Live
// bindings, because everything here is laid out in them. Set at the start of every draw, and in a build
// AGAIN AFTER EVERY await: another build may have run meanwhile at its own size (switching 9:16 to 16:9
// before the first had finished gave a wall of overlapping tiles, 2026-12-26). `resumer` does it.
export let W = 1080;
export let H = 1920;
/** Where things go, from where they were authored in a 9:16 frame: `top` and `bot` keep their distance
 * from the ends of the part of the frame every placement shows, `mid` from its middle. `cx`: where the
 * garment stands (landscape puts it on the right, clear of the titles); `tw`: a title's width.
 * @type {{ top: (y: number) => number, bot: (y: number) => number, mid: (y: number) => number, cx: number, tw: number, landscape: boolean, tall: boolean }} */
export let spot = null;
export function setFrame(w, h) {
  if (spot && W === w && H === h) return;
  [W, H] = [w, h];
  const tall = h / w > 1.5;
  const landscape = w > h;
  spot = {
    top: y => (tall ? y : y - 451 + 56),
    bot: y => (tall ? y : h - 56 - (1580 - y)),
    mid: y => y - 960 + h / 2,
    cx: landscape ? w * 0.7 : w / 2,
    tw: landscape ? 800 : 960,
    landscape,
    tall
  };
}
/** What a build calls after every await: its own frame again, or a throw if nobody wants it any more, so
 * that it stops there and lets go of what it holds. Abandoned builds used to run to the end, each with
 * its own WebGL contexts: eight quick changes of size reached the browser's limit of 16.
 * @param {number} w @param {number} h @param {(() => boolean) | null} cancelled */
export const resumer = (w, h, cancelled) => () => {
  if (cancelled?.()) throw new Error('This build was abandoned.');
  setFrame(w, h);
};
export const PAPER = '#f4f4f1';
export const INK = '#131313';
export const RAISE = '#e4e4df';
export const LINE = '#c9c9c3';
export const wide = (size, weight = 800) => `${weight} expanded ${size}px Archivo`;
export const sans = (size, weight = 650) => `${weight} ${size}px Archivo`;
export const mono = size => `700 ${size}px "JetBrains Mono"`;
export const inkOn = fill => (tinycolor(fill).getLuminance() > 0.3 ? '#0c0c0e' : '#ffffff');

export const clamp01 = v => Math.min(1, Math.max(0, v));
export const lerp = (a, b, p) => a + (b - a) * p;
// A quick glide: most of the way at once, then settling
export const hit = p => 1 - (1 - clamp01(p)) ** 4;
// The same random numbers for the same place, every frame
export function dice(key) {
  let h = 2166136261;
  for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- type ---------- */

// Letters appear where they belong, in no order, and leave the same way. `off` is when they go.
export function setType(
  g,
  text,
  x,
  y,
  { font, fill = INK, t, at = 0, off = Infinity, secs = 0.2, align = 'left' }
) {
  if (t < at || t >= off + 0.13) return 0;
  g.save();
  g.font = font;
  g.fillStyle = fill;
  g.textBaseline = 'alphabetic';
  const all = g.measureText(text).width;
  const left = align === 'right' ? x - all : align === 'center' ? x - all / 2 : x;
  const roll = dice(text);
  for (let i = 0; i < text.length; i++) {
    const [on, out] = [roll(), roll()];
    if ((t - at) / secs < on || (t - off) / 0.13 > out) continue;
    g.fillText(
      text[i],
      left + g.measureText(text.slice(0, i + 1)).width - g.measureText(text[i]).width,
      y
    );
  }
  g.restore();
  return all;
}

/* ---------- pictures ---------- */

// The piece's own color bar: each color as wide as its share of the picture
export function colorBar(g, piece, x, y, w, h, p = 1) {
  const n = piece.palette.length;
  let at = 0;
  piece.palette.forEach((c, i) => {
    const long = piece.shares[i] * w;
    const q = hit(p * n - i);
    g.fillStyle = c;
    if (q > 0) g.fillRect(x + at, y, long * q, h);
    at += long;
  });
}

// The seed's emblem, the same marks as the site's (artData.jsx Emblem)
export function emblemOf(seed, palette, size) {
  let h = 2166136261;
  const next = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 4294967296;
  };
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const at = (r, i) => [(r - i + i * 0.5) / 3, (i * Math.sqrt(3)) / 6];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.translate(size / 2, size / 2);
  g.scale(size / 2, size / 2);
  const wedge = [];
  for (let r = 0; r < 3; r++) {
    const row = 2 * r + 1;
    const picks = [];
    for (let k = 0; k <= r; k++)
      picks.push(next() < 0.72 ? Math.floor(next() * palette.length) : -1);
    for (let k = 0; k < row; k++) {
      const i = k >> 1;
      wedge.push([
        k % 2
          ? [at(r, i), at(r + 1, i + 1), at(r, i + 1)]
          : [at(r, i), at(r + 1, i), at(r + 1, i + 1)],
        picks[Math.min(k, row - 1 - k)]
      ]);
    }
  }
  for (let t = 0; t < 6; t++) {
    g.save();
    g.rotate((t * Math.PI) / 3 + Math.PI / 6);
    for (const [tri, k] of wedge) {
      if (k < 0) continue;
      g.beginPath();
      tri.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
      g.closePath();
      g.fillStyle = g.strokeStyle = palette[k];
      g.lineWidth = 0.012;
      g.fill();
      g.stroke();
    }
    g.restore();
  }
  return c;
}

// How much of a picture is nearest each of its colors
function sharesOf(art, palette) {
  const c = document.createElement('canvas');
  c.width = c.height = 120;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(art, 0, 0, 120, 120);
  const d = g.getImageData(0, 0, 120, 120).data;
  const cols = palette.map(p => tinycolor(p).toRgb());
  const n = cols.map(() => 0);
  for (let i = 0; i < d.length; i += 4) {
    let [best, far] = [0, Infinity];
    cols.forEach((q, k) => {
      const e = (q.r - d[i]) ** 2 + (q.g - d[i + 1]) ** 2 + (q.b - d[i + 2]) ** 2;
      if (e < far) [far, best] = [e, k];
    });
    n[best]++;
  }
  return n.map(v => v / 14400);
}

// The flat inks a palette prints in: its vivid colors, brought up until black reads on them, most
// vivid first, and always at least two that can be told apart. Only ever the piece's own colors: a
// palette with one usable color gets a paler print of it as its second.
export function inksOf(palette) {
  const chroma = c => {
    const { r, g, b } = c.toRgb();
    return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  };
  const far = (a, b) => {
    const [p, q] = [tinycolor(a).toRgb(), tinycolor(b).toRgb()];
    return Math.hypot(p.r - q.r, p.g - q.g, p.b - q.b);
  };
  const inks = [];
  const all = palette.map(c => tinycolor(c)).sort((a, b) => chroma(b) - chroma(a));
  // Colors that are already bright enough come first; dark ones have to be lifted to be ground
  const bright = c => c.getLuminance() >= 0.24;
  for (const c of [...all.filter(bright), ...all.filter(x => !bright(x))]) {
    if (chroma(c) < 0.22) continue;
    let ink = c.clone();
    for (let i = 0; i < 30 && ink.getLuminance() < 0.24; i++) ink = ink.lighten(3);
    const hex = ink.toHexString();
    if (inks.every(k => far(k, hex) > 90)) inks.push(hex);
  }
  if (!inks.length) inks.push(tinycolor(PAPER).darken(12).toHexString());
  if (inks.length < 2) {
    const pale = tinycolor.mix(inks[0], '#ffffff', 62).toHexString();
    inks.push(far(pale, inks[0]) > 60 ? pale : tinycolor(inks[0]).darken(22).toHexString());
  }
  return inks.slice(0, 4);
}

/** A piece at w x h, and everything about it the shots show. */
export async function makePiece(design, w, h, { lines = false, name = null, lite = false } = {}) {
  const ctx = lite ? { nebulaPixels: NEBULA_PIXELS_LITE } : {};
  const cfg = generateArtwork(design.seed, w, h, design.colors ?? [], design.settings ?? null, ctx);
  await prepareNebula(cfg);
  const art = renderArtwork(cfg);
  const palette = resolveDesignPalette(design).map(c => tinycolor(c).toHexString().toUpperCase());
  const shapes = cfg.geometryConfig?.shapes ?? [];
  const paths = lines
    ? shapes.slice(0, 900).map(sh => {
        const path = new Path2D();
        (sh.path ? shapeOutline(sh) : sh.points.slice(0, 3)).forEach(([x, y], i) =>
          path[i ? 'lineTo' : 'moveTo'](w / 2 - y, h / 2 + x)
        );
        path.closePath();
        return path;
      })
    : [];
  return {
    art,
    paths,
    palette,
    shapes: shapes.length,
    inks: inksOf(palette),
    shares: sharesOf(art, palette),
    seed: design.seed,
    name: name || nameFor(design.seed)
  };
}

// The look's two typefaces, before anything is measured in them (ad-builder.html loads the stylesheet)
export const loadFonts = () =>
  Promise.all([wide(80, 900), wide(80), mono(30)].map(f => document.fonts.load(f)));

/** @returns {Promise<HTMLImageElement>} */
export async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

// Logo and name on black, the address on an ink: two blocks that glide open
export function lockup(g, logo, { t, at, y = spot.bot(1462), w = spot.tw, ink, url }) {
  if (t < at) return;
  const x = 60;
  const k = w / 960;
  const h = 118 * k;
  const left = Math.round(w * 0.56);
  const p = hit((t - at) / 0.16);
  const q = hit((t - at - 0.12) / 0.16);
  g.fillStyle = '#0c0c0e';
  g.fillRect(x, y, left * p, h);
  g.fillStyle = ink;
  g.fillRect(x + left, y, (w - left) * q, h);
  if (p === 1) {
    const s = 74 * k;
    g.drawImage(logo, x + 24 * k, y + (h - s) / 2, (s * logo.naturalWidth) / logo.naturalHeight, s);
    setType(g, 'Chromaforge', x + 108 * k, y + h * 0.645, {
      font: wide(45 * k),
      fill: '#fff',
      t,
      at: at + 0.14
    });
  }
  if (q === 1 && url) {
    g.save();
    g.font = mono(100);
    const size = Math.min(33 * k, (100 * (w - left - 36 * k)) / g.measureText(url).width);
    g.restore();
    setType(g, url, x + left + (w - left) / 2, y + h / 2 + size * 0.35, {
      font: mono(size),
      fill: inkOn(ink),
      t,
      at: at + 0.28,
      align: 'center'
    });
  }
}

export const lastOf = (list, ok) => list.reduce((k, v, i) => (ok(v) ? i : k), -1);
