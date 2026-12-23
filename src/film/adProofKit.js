// What the Proof ads are drawn with: paper, ink, one accent, type that is set in place, pictures that
// land in blocks, and hard hits. All pure functions of time, so a preview and a file agree.
import tinycolor from 'tinycolor2';
import { generateArtwork } from '../render/generateArtwork';
import renderArtwork from '../render/renderArtwork';
import { prepareNebula } from '../render/nebula';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { shapeOutline } from '../render/shapePath';
import { blockPalette } from '../adBuilder/blockType';
import { measure, nameOf } from './artData';

export const W = 1080;
export const H = 1920;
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

// The size at which `text` fills `width`
export function fitWide(g, text, width, max, weight = 900) {
  g.save();
  g.font = wide(100, weight);
  const size = Math.min(max, (100 * width) / g.measureText(text).width);
  g.restore();
  return size;
}

// A small label: a block that glides open, then its words
export function tag(
  g,
  text,
  x,
  y,
  { t, at = 0, off = Infinity, fill = '#0c0c0e', size = 30, align = 'left' }
) {
  if (t < at || t >= off + 0.1) return;
  g.save();
  g.font = mono(size);
  const w = g.measureText(text).width + size * 1.1;
  const h = size * 1.75;
  const x0 = align === 'right' ? x - w : x;
  const p = hit((t - at) / 0.12) * (1 - hit((t - off) / 0.1));
  g.fillStyle = fill;
  g.fillRect(x0, y, w * p, h);
  g.restore();
  if (p === 1)
    setType(g, text, x0 + size * 0.55, y + h * 0.67, {
      font: mono(size),
      fill: inkOn(fill),
      t,
      at: at + 0.08,
      off
    });
  return w;
}

/* ---------- pictures ---------- */

// Blocks of mixed sizes over a rect, each with its moment (0..1)
export function blocks(w, h, key, rows = 9) {
  const roll = dice(key);
  const cols = Math.max(4, Math.round((w / h) * rows));
  const used = new Uint8Array(rows * cols);
  const out = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (used[r * cols + c]) continue;
      let cw = Math.min(cols - c, roll() < 0.35 ? 2 + Math.floor(roll() * 3) : 1);
      const ch = Math.min(rows - r, roll() < 0.25 ? 2 : 1);
      for (let k = 1; k < cw; k++) if (used[r * cols + c + k]) cw = k;
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) used[(r + y) * cols + c + x] = 1;
      const [x, y] = [Math.round((c * w) / cols), Math.round((r * h) / rows)];
      out.push({
        x,
        y,
        w: Math.round(((c + cw) * w) / cols) - x,
        h: Math.round(((r + ch) * h) / rows) - y,
        t: 0.65 * roll() + (0.35 * c) / cols
      });
    }
  return out;
}
// Runs `draw` through the blocks that have (or, `rest`, have not) landed by `p`, each one fading
const SOFT = 0.3; // of the whole, for one block
export function through(g, cells, p, x, y, draw, rest = false) {
  if (rest ? p >= 1 : p <= 0) return;
  if (rest ? p <= 0 : p >= 1) {
    draw();
    return;
  }
  const at = p * (1 + SOFT);
  const part = (list, alpha) => {
    if (!list.length) return;
    g.save();
    g.beginPath();
    for (const c of list) g.rect(x + c.x, y + c.y, c.w, c.h);
    g.clip();
    g.globalAlpha = alpha;
    draw();
    g.restore();
  };
  // Blocks at about the same moment share one pass
  const passes = Array.from({ length: 7 }, () => []);
  for (const c of cells) {
    const a = clamp01((at - c.t) / SOFT);
    passes[Math.round((rest ? 1 - a : a) * 6)].push(c);
  }
  for (let k = 1; k < 7; k++) part(passes[k], k / 6);
}

// The four corners of a sheet
export function marks(g, x, y, w, h, { gap = 16, arm = 30, color = INK, line = 3 } = {}) {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = line;
  g.beginPath();
  for (const [cx, sx] of [
    [x, -1],
    [x + w, 1]
  ])
    for (const [cy, sy] of [
      [y, -1],
      [y + h, 1]
    ]) {
      g.moveTo(cx + sx * gap, cy);
      g.lineTo(cx + sx * (gap + arm), cy);
      g.moveTo(cx, cy + sy * gap);
      g.lineTo(cx, cy + sy * (gap + arm));
    }
  g.stroke();
  g.restore();
}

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

// The one sheet of paper: it stays put, and only what is printed on it changes. It sits just inside
// what the Instagram feed keeps.
export const TICKET = { x: 60, y: 1236, w: 960, h: 300, pad: 26, row: 116 };
export const ROW = {
  x: TICKET.x + TICKET.pad,
  y: TICKET.y + TICKET.h - TICKET.pad - TICKET.row,
  w: TICKET.w - 2 * TICKET.pad,
  h: TICKET.row
};
export function ticket(g, y = TICKET.y) {
  g.fillStyle = PAPER;
  g.fillRect(TICKET.x, y, TICKET.w, TICKET.y + TICKET.h - y);
}
// The strip on the ticket's top edge
export function strip(g, text, { t, at, off = Infinity, icon = null, size = 34, y = TICKET.y }) {
  if (t < at || t >= off) return;
  g.save();
  g.font = wide(size);
  const w = g.measureText(text).width + (icon ? 122 : 52);
  g.restore();
  g.fillStyle = '#0c0c0e';
  g.fillRect(TICKET.x, y - 72, w * hit((t - at) / 0.12), 72);
  if (icon && t > at + 0.1) g.drawImage(icon, TICKET.x + 22, y - 63, 54, 54);
  setType(g, text, TICKET.x + (icon ? 94 : 26), y - 24, {
    font: wide(size),
    fill: '#fff',
    t,
    at: at + 0.1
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

/** A piece ready to be plotted and printed at w x h. */
export async function makePiece(design, w, h, { lines = true } = {}) {
  const cfg = generateArtwork(design.seed, w, h, design.colors ?? [], design.settings ?? null);
  await prepareNebula(cfg);
  const art = renderArtwork(cfg);
  const palette = resolveDesignPalette(design).map(c => tinycolor(c).toHexString().toUpperCase());
  const paths = lines
    ? (cfg.geometryConfig?.shapes ?? []).slice(0, 900).map(sh => {
        const path = new Path2D();
        (sh.path ? shapeOutline(sh) : sh.points.slice(0, 3)).forEach(([x, y], i) =>
          path[i ? 'lineTo' : 'moveTo'](w / 2 - y, h / 2 + x)
        );
        path.closePath();
        return path;
      })
    : [];
  const { keys } = blockPalette(palette);
  return {
    design,
    w,
    h,
    art,
    paths,
    palette,
    keys,
    shares: measure(art, palette).shares,
    name: nameOf(design.seed),
    seed: design.seed,
    lined: null,
    emblem: emblemOf(design.seed, palette, 160),
    cells: blocks(w, h, design.seed, Math.max(9, Math.round(h / 125)))
  };
}

// The site's own print: lines drawn, color under them, lines away. `t` since it began, 1 is the
// whole of it. `old` is what it goes over.
export function print(g, piece, x, y, t, old = null) {
  const { w, h, cells } = piece;
  const paper = () => {
    g.fillStyle = PAPER;
    g.fillRect(x, y, w, h);
  };
  if (t >= 1) {
    g.drawImage(piece.art, x, y);
    return;
  }
  if (old) g.drawImage(old.art, x, y);
  else paper();
  through(g, cells, t / 0.14, x, y, paper);
  const plotted = clamp01((t - 0.14) / 0.34);
  const ink = () => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    g.strokeStyle = INK;
    g.lineWidth = 2.5;
    for (const p of piece.paths.slice(0, Math.ceil(plotted * piece.paths.length))) g.stroke(p);
    g.restore();
  };
  if (t > 0.14) ink();
  through(g, cells, (t - 0.5) / 0.2, x, y, () => {
    // Drawn once and kept: it is wanted several times a frame while the blocks fade
    if (!piece.lined) {
      piece.lined = document.createElement('canvas');
      [piece.lined.width, piece.lined.height] = [w, h];
      const q = piece.lined.getContext('2d');
      q.drawImage(piece.art, 0, 0);
      q.strokeStyle = INK;
      q.lineWidth = 2.5;
      for (const p of piece.paths) q.stroke(p);
    }
    g.drawImage(piece.lined, x, y);
  });
  through(g, cells, (t - 0.76) / 0.24, x, y, () => g.drawImage(piece.art, x, y));
}

// A cutout and its outline, placed in the frame at `s` with its feet running off the bottom
export function figure(img, { top, cx, zoom = 1 }) {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 200;
  const pg = probe.getContext('2d', { willReadFrequently: true });
  pg.drawImage(img, 0, 0, 200, 200);
  const d = pg.getImageData(0, 0, 200, 200).data;
  let [x0, x1, y0] = [200, 0, 200];
  for (let i = 0; i < 40000; i++)
    if (d[i * 4 + 3] > 128) {
      x0 = Math.min(x0, i % 200);
      x1 = Math.max(x1, i % 200);
      y0 = Math.min(y0, Math.floor(i / 200));
    }
  const s = (zoom * (H - top)) / ((1 - y0 / 200) * img.naturalHeight);
  const [w, h] = [img.naturalWidth * s, img.naturalHeight * s];
  const x = cx - ((x0 + x1) / 400) * w;
  const y = top - (y0 / 200) * h;
  const layer = paint => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [W, H];
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    paint(g);
    return c;
  };
  const photo = layer(g => g.drawImage(img, x, y, w, h));
  const outline = layer(g => {
    for (let a = 0; a < 16; a++)
      g.drawImage(photo, 5 * Math.cos((a * Math.PI) / 8), 5 * Math.sin((a * Math.PI) / 8));
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = INK;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    // paper inside the line, so it reads as a drawing over whatever is behind it
    const inside = layer(q => {
      q.drawImage(photo, 0, 0);
      q.globalCompositeOperation = 'source-in';
      q.fillStyle = PAPER;
      q.fillRect(0, 0, W, H);
    });
    g.drawImage(inside, 0, 0);
  });
  return { photo, outline };
}

export async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

// Logo and name on paper, the address on the accent: two blocks that glide open
export function lockup(
  g,
  logo,
  { t, at, x = ROW.x, y = ROW.y, w = ROW.w, h = ROW.h, accent, url = 'chromaforge.app' }
) {
  if (t < at) return;
  const left = Math.round(w * 0.56);
  const p = hit((t - at) / 0.16);
  const q = hit((t - at - 0.12) / 0.16);
  g.fillStyle = '#0c0c0e';
  g.fillRect(x, y, left * p, h);
  g.fillStyle = accent;
  g.fillRect(x + left, y, (w - left) * q, h);
  if (p === 1) {
    const s = 74;
    g.drawImage(logo, x + 24, y + (h - s) / 2, (s * logo.naturalWidth) / logo.naturalHeight, s);
    setType(g, 'Chromaforge', x + 108, y + h * 0.645, {
      font: wide(45),
      fill: '#fff',
      t,
      at: at + 0.14
    });
  }
  if (q === 1)
    setType(g, url, x + left + (w - left) / 2, y + h * 0.625, {
      font: mono(33),
      fill: inkOn(accent),
      t,
      at: at + 0.28,
      align: 'center'
    });
}

/* ---------- small blocks ---------- */

// The size of the squares Shuffle uses on the site: 40px, 27 by 48 of them to a frame
export const COLS = 27;
export const ROWS = 48;
const SOFT_CELL = 0.12; // of the whole, for one block to fade
const canvasOf = (w, h) => {
  const c = document.createElement('canvas');
  [c.width, c.height] = [w, h];
  return c;
};
// When each block turns (0..1): outward from a point, a little out of step with its neighbours
export function spread(key, x, y, rough = 0.22) {
  const roll = dice(key);
  const far = Math.max(...[0, W].flatMap(a => [0, H].map(b => Math.hypot(a - x, b - y))));
  const at = new Float32Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      at[r * COLS + c] =
        ((Math.hypot((c + 0.5) * 40 - x, (r + 0.5) * 40 - y) / far) * (1 - rough) +
          rough * roll()) *
        (1 - SOFT_CELL);
  return at;
}
let mask = null;
let layer = null;
// Lay `pic` (a W x H picture, or a color) over the frame block by block, by `p`; `rest`: take it away
export function wave(g, at, p, pic, rest = false) {
  if (rest ? p >= 1 : p <= 0) return;
  const put = q => {
    if (typeof pic === 'string') {
      q.fillStyle = pic;
      q.fillRect(0, 0, W, H);
    } else q.drawImage(pic, 0, 0, W, H);
  };
  if (rest ? p <= 0 : p >= 1) {
    put(g);
    return;
  }
  mask ??= canvasOf(COLS, ROWS);
  layer ??= canvasOf(W, H);
  const m = mask.getContext('2d');
  const px = m.createImageData(COLS, ROWS);
  for (let i = 0; i < at.length; i++) {
    const a = clamp01((p - at[i]) / SOFT_CELL);
    px.data[i * 4 + 3] = 255 * (rest ? 1 - a : a);
  }
  m.putImageData(px, 0, 0);
  const q = layer.getContext('2d');
  q.globalCompositeOperation = 'copy';
  q.imageSmoothingEnabled = false;
  q.drawImage(mask, 0, 0, W, H);
  q.globalCompositeOperation = 'source-in';
  put(q);
  g.drawImage(layer, 0, 0);
}

// Text that rolls: up into its line, and up out of it
export function rollType(g, text, x, y, { font, size, fill = INK, t, at = 0, off = Infinity }) {
  if (t < at || t >= off + 0.2) return;
  const into = 1 - hit((t - at) / 0.32);
  const away = clamp01((t - off) / 0.2) ** 2;
  g.save();
  g.beginPath();
  g.rect(0, y - size * 0.86, W, size * 1.14);
  g.clip();
  g.font = font;
  g.fillStyle = fill;
  g.fillText(text, x, y + (into - away) * size * 1.15);
  g.restore();
}

export const lastOf = (list, ok) => list.reduce((k, v, i) => (ok(v) ? i : k), -1);
export const paper = g => {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
};
