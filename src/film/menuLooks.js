// Three looks for the film's settings menu, for Aaron to choose between (2026-12-22). He asked for
// some of what Bungie's Marathon does: flat acid colour, type big enough to be cropped, tiny technical
// type beside it, hard cuts instead of fades. What is taken is that language, never its marks: every
// number, code and coordinate drawn here is real, read off the piece being made.
//
// Each look is (g, s): draw over the artwork for the moment `s` (see menu.js). Authored at 1920x1080.
import tinycolor from 'tinycolor2';
import { GENERATOR_VERSION } from '../render/generateArtwork';
import { blockPalette } from '../adBuilder/blockType';

export const ACID = '#ccff00'; // the logo's own colour, before a design recolours it
const INK = '#0b0a0f';
const PAPER = '#f2f2ee';
const wide = (size, weight = 900) => `${weight} expanded ${size}px Archivo`;
const tight = (size, weight = 900) => `${weight} extra-condensed ${size}px Archivo`;
const mono = (size, weight = 500) => `${weight} ${size}px "JetBrains Mono", monospace`;

export async function loadMenuFonts() {
  await Promise.all([wide(100), tight(100), wide(30, 700), mono(20), mono(20, 700)].map(f => document.fonts.load(f, 'SYMMETRY 0123')));
}

const clamp01 = x => Math.min(1, Math.max(0, x));
const out = x => 1 - Math.pow(1 - clamp01(x), 4);
// Moves in a few hard jumps rather than gliding
const stepped = (x, n = 5) => Math.ceil(clamp01(x) * n) / n;
const on = fill => (tinycolor(fill).getLuminance() > 0.3 ? INK : PAPER);
const pad = (n, w = 3) => String(Math.round(n)).padStart(w, '0');
const LABELS = { lattice: 'LATTICE', mosaic: 'MOSAIC', flower: 'FLOWER', golden: 'GOLDEN' };

function text(g, str, x, y, font, fill, { align = 'left', track = 0, base = 'alphabetic' } = {}) {
  g.font = font;
  g.fillStyle = fill;
  g.textAlign = /** @type {CanvasTextAlign} */ (align);
  g.textBaseline = /** @type {CanvasTextBaseline} */ (base);
  g.letterSpacing = `${track}px`;
  g.fillText(str, x, y);
  g.letterSpacing = '0px';
}
function widthOf(g, str, font) {
  g.font = font;
  return g.measureText(str).width;
}
// The font size at which `str` is exactly `w` wide
function fit(g, str, w, make) {
  return (100 * w) / widthOf(g, str, make(100));
}
function capOf(g, font) {
  g.font = font;
  return g.measureText('H').actualBoundingBoxAscent;
}
function clip(g, x, y, w, h, draw) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  draw();
  g.restore();
}
const block = (g, x, y, w, h, fill) => {
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
};

// The seed as bars: each character's code, bit by bit
function barcode(g, seed, x, y, w, h, fill) {
  const bits = [...seed].map(c => c.charCodeAt(0).toString(2).padStart(7, '0')).join('1');
  const u = w / bits.length;
  g.fillStyle = fill;
  [...bits].forEach((b, i) => b === '1' && g.fillRect(x + i * u, y, u * 1.02, h));
}
function cross(g, x, y, r, fill, line = 2) {
  g.fillStyle = fill;
  g.fillRect(x - r, y - line / 2, 2 * r, line);
  g.fillRect(x - line / 2, y - r, line, 2 * r);
}
function stripes(g, x, y, w, h, fill, step = 22) {
  clip(g, x, y, w, h, () => {
    g.fillStyle = fill;
    for (let i = -h; i < w; i += step * 2) {
      g.beginPath();
      g.moveTo(x + i, y + h);
      g.lineTo(x + i + h, y);
      g.lineTo(x + i + h + step, y);
      g.lineTo(x + i + step, y + h);
      g.fill();
    }
  });
}

// ── 1. Slab ─────────────────────────────────────────────────────────────────────────────────────
// A third of the frame is one flat acid slab. The control's name is set as large as the slab allows,
// its value larger still and cropped by the slab's foot, and the slider is the slab's whole edge.
function slab(g, s, art) {
  const W = 640 * out(s.sinceStart / 0.45);
  // Centred in what the slab leaves of the frame
  g.drawImage(art, W / 2, 0, 1920, 1080);
  const x = 48;
  clip(g, 0, 0, W, 1080, () => {
    block(g, 0, 0, 640, 1080, ACID);
    text(g, 'CHROMAFORGE', x, 62, mono(19, 700), INK, { track: 2 });
    text(g, `GEN ${GENERATOR_VERSION}`, 520, 62, mono(19, 700), INK, { align: 'right', track: 2 });
    block(g, x, 82, 472, 4, INK);
    text(g, `CONTROL ${pad(s.index + 1, 2)}/${pad(s.count, 2)}`, x, 116, mono(19), INK);
    text(g, `${pad(s.shapeCount)} SHAPES`, 520, 116, mono(19), INK, { align: 'right' });

    // The name, wiping up out of its own baseline
    const size = Math.min(190, fit(g, s.name, 472, tight));
    const cap = capOf(g, tight(size));
    const rise = 1 - out(s.sinceControl / 0.3);
    clip(g, 0, 146, 540, cap + 8, () => text(g, s.name, x, 150 + cap + rise * cap, tight(size), INK));
    const top = 150 + cap + 40;

    if (s.kind === 'style') {
      s.options.forEach((o, i) => {
        const y = top + i * 62;
        const here = i === s.selected;
        if (here) block(g, x, y, 472 * stepped(s.sinceHit / 0.12, 4), 56, INK);
        text(g, pad(i + 1, 2), x + 16, y + 36, mono(20, 700), here ? ACID : INK);
        text(g, LABELS[o], x + 76, y + 41, wide(36, 900), here ? ACID : INK);
      });
    } else if (s.kind === 'colors') {
      const h = 244 / s.palette.length;
      s.palette.forEach((c, i) => {
        const p = stepped((s.sinceHit - i * 0.03) / 0.12, 4);
        block(g, x, top + i * h, 472 * p, h, c);
        if (p === 1) text(g, tinycolor(c).toHexString().toUpperCase(), x + 16, top + i * h + h / 2, mono(20, 700), on(c), { base: 'middle' });
      });
    } else {
      text(g, s.note[0], x, top + 24, wide(27, 700), INK);
      text(g, s.note[1], x, top + 60, wide(27, 700), INK);
    }

    // The value, too big for the slab
    const big = s.kind === 'slider' ? pad(s.value * 100, 2) : pad(s.selected + 1, 2);
    const bigSize = Math.min(590, fit(g, big, 500, tight));
    clip(g, 0, 660, 548, 420, () => text(g, big, x - 14, 1104, tight(bigSize), INK));
    barcode(g, s.seed, x, 598, 300, 40, INK);
    text(g, s.seed, 520, 627, mono(24, 700), INK, { align: 'right' });

    // The slab's edge is the slider
    for (let i = 0; i <= 50; i++) block(g, i % 10 ? 608 : 584, 60 + i * 19.2 - 1, 40, 3, INK);
    const y = 60 + (1 - s.track) * 960;
    block(g, 556, y - 26, 84, 52, INK);
    text(g, s.kind === 'slider' ? pad(s.value * 100) : pad(s.selected + 1, 2), 598, y + 2, mono(26, 700), ACID, { align: 'center', base: 'middle' });
  });
}

// ── 2. Tracker ──────────────────────────────────────────────────────────────────────────────────
// The artwork keeps the whole frame. The interface is a survey of it: brackets hold real shapes and
// read off where they are, and one ruler crosses the frame with the value riding it.
function tracker(g, s) {
  const p = out(s.sinceStart / 0.5);
  s.targets.forEach((m, i) => {
    const grow = stepped((s.sinceHit - i * 0.05) / 0.16, 4);
    if (grow <= 0) return;
    const r = Math.min(150, Math.max(46, m.r * 0.6)) * (1.5 - 0.5 * grow);
    g.strokeStyle = PAPER;
    g.lineWidth = 4;
    const c = r * 0.35;
    g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.moveTo(m.x + sx * r, m.y + sy * (r - c));
      g.lineTo(m.x + sx * r, m.y + sy * r);
      g.lineTo(m.x + sx * (r - c), m.y + sy * r);
    }
    g.stroke();
    cross(g, m.x, m.y, 9, PAPER, 3);
    const left = m.x > 1500;
    const bx = left ? m.x - r - 226 : m.x + r + 16;
    block(g, bx, m.y - r, 210, 84, INK);
    block(g, bx, m.y - r, 12, 84, m.color);
    text(g, `SHAPE ${pad(m.id)}`, bx + 28, m.y - r + 34, mono(21, 700), PAPER);
    text(g, `X${pad(m.x, 4)} Y${pad(m.y, 4)}`, bx + 28, m.y - r + 64, mono(19), PAPER);
  });

  // Name plate, top left
  const size = 96;
  const w = widthOf(g, s.name, wide(size)) + 56;
  const wipe = out(s.sinceControl / 0.25);
  block(g, 60, 56, w * wipe, 122, ACID);
  clip(g, 60, 56, w * wipe, 122, () => text(g, s.name, 86, 56 + 61 + capOf(g, wide(size)) / 2, wide(size), INK));
  block(g, 60, 178, 330 * p, 42, INK);
  if (p > 0.6) text(g, `${pad(s.index + 1, 2)}/${pad(s.count, 2)}  SEED ${s.seed}`, 78, 206, mono(20, 700), PAPER);

  // The ruler
  const x0 = 60;
  const x1 = 1860;
  const y = 940;
  const reach = x0 + (x1 - x0) * p;
  block(g, 0, 916, 1920 * p, 164, INK);
  if (s.kind === 'slider') {
    for (let i = 0; i <= 100; i++) {
      const x = x0 + ((x1 - x0) * i) / 100;
      if (x > reach) break;
      const tall = i % 10 === 0;
      block(g, x - 1.5, y, 3, tall ? 46 : 22, i <= s.value * 100 ? ACID : 'rgba(242,242,238,0.45)');
      if (tall) text(g, String(i), x, y + 82, mono(20), PAPER, { align: i === 100 ? 'right' : i ? 'center' : 'left' });
    }
    const x = x0 + (x1 - x0) * s.value;
    const label = `${Math.round(s.value * 100)}`;
    const vw = Math.max(170, widthOf(g, label, wide(120)) + 44);
    const vx = Math.min(1920 - vw - 60, Math.max(60, x - vw / 2));
    block(g, vx, 762, vw, 134, ACID);
    block(g, x - 4, 896, 8, 90, ACID);
    text(g, label, vx + vw / 2, 762 + 67 + capOf(g, wide(120)) / 2, wide(120), INK, { align: 'center' });
  } else {
    const list = s.kind === 'style' ? s.options.map(o => LABELS[o]) : s.palette.map(c => tinycolor(c).toHexString().toUpperCase());
    const cw = (x1 - x0) / list.length;
    list.forEach((label, i) => {
      const x = x0 + i * cw;
      if (x > reach) return;
      const here = s.kind === 'style' && i === s.selected;
      const fill = s.kind === 'colors' ? s.palette[i] : here ? ACID : '#25232c';
      const lift = here ? 40 * out(s.sinceHit / 0.2) : 0;
      block(g, x, y - lift, (cw - 12) * (s.kind === 'colors' ? stepped((s.sinceHit - i * 0.04) / 0.12, 4) : 1), 100 + lift, fill);
      const ink = on(fill);
      if (s.kind === 'style') text(g, label, x + 24, y + 66, wide(42), ink);
      else if (s.sinceHit > 0.12 + i * 0.04) text(g, label, x + 18, y + 60, mono(24, 700), ink);
    });
  }
}

// ── 3. Cut sheet ────────────────────────────────────────────────────────────────────────────────
// Blocks, grown up. The frame is a sheet cut into flat fields of the piece's OWN palette with the
// artwork in the largest, and it is re-cut for every control, so the layout itself is the transition.
const CUTS = [
  { art: [500, 0, 1420, 800], name: [0, 800, 1300, 280], value: [1300, 800, 620, 280], side: [0, 0, 500, 800] },
  { art: [0, 250, 1400, 830], name: [0, 0, 1400, 250], value: [1400, 0, 520, 520], side: [1400, 520, 520, 560] },
  { art: [420, 0, 1500, 830], name: [420, 830, 1500, 250], value: [0, 0, 420, 420], side: [0, 420, 420, 660] },
  { art: [0, 0, 1380, 820], name: [0, 820, 1380, 260], value: [1380, 700, 540, 380], side: [1380, 0, 540, 700] }
];
function cutSheet(g, s, art) {
  const now = CUTS[s.index % CUTS.length];
  const was = CUTS[Math.max(0, s.index - 1) % CUTS.length];
  const k = s.index ? out(s.sinceControl / 0.5) : 1;
  const at = key => now[key].map((v, i) => Math.round(was[key][i] + (v - was[key][i]) * k));
  const c = blockPalette(s.palette);
  const key = c.keys[0];
  const second = c.keys[1] ?? PAPER;
  const dark = c.darks[0];
  // Full frame underneath, for whatever the fields uncover while they are being re-cut
  g.drawImage(art, 0, 0, 1920, 1080);

  // The artwork, framed on its middle at full height or width, never squashed
  const [ax, ay, aw, ah] = at('art');
  const zoom = Math.max(aw / 1920, ah / 1080);
  clip(g, ax, ay, aw, ah, () => g.drawImage(art, ax + aw / 2 - 960 * zoom, ay + ah / 2 - 540 * zoom, 1920 * zoom, 1080 * zoom));

  const [nx, ny, nw, nh] = at('name');
  block(g, nx, ny, nw, nh, key);
  clip(g, nx, ny, nw, nh, () => {
    const size = Math.min((nh * 0.98) / 0.7, fit(g, s.name, nw - 70, wide));
    const cap = capOf(g, wide(size));
    const slide = (1 - out((s.sinceControl - 0.08) / 0.4)) * -nw * 0.6;
    text(g, s.name, nx + 28 + slide, ny + nh / 2 + cap / 2, wide(size), on(key), { track: -size * 0.02 });
  });

  const [vx, vy, vw, vh] = at('value');
  block(g, vx, vy, vw, vh, dark);
  clip(g, vx, vy, vw, vh, () => {
    const label = s.kind === 'slider' ? pad(s.value * 100, 2) : pad(s.selected + 1, 2);
    const size = Math.min((vh * 1.1) / 0.7, vw * 1.15, label.length > 2 ? fit(g, label, vw * 0.94, tight) : Infinity);
    const pop = 1 + 0.12 * Math.exp(-s.sinceHit * 12);
    text(g, label, vx + vw / 2, vy + vh / 2 + capOf(g, tight(size * pop)) / 2, tight(size * pop), on(dark), { align: 'center' });
  });

  const [sx, sy, sw, sh] = at('side');
  block(g, sx, sy, sw, sh, second);
  const ink = on(second);
  clip(g, sx, sy, sw, sh, () => {
    const l = sx + 32;
    const w = sw - 64;
    text(g, `SEED ${s.seed}`, l, sy + 52, mono(24, 700), ink);
    barcode(g, s.seed, l, sy + 72, w, 40, ink);
    const top = sy + 144;
    const h = sh - 144 - 84;
    if (s.kind === 'style') {
      const row = h / s.options.length;
      s.options.forEach((o, i) => {
        const y = top + i * row;
        const here = i === s.selected;
        block(g, l, y, w * (here ? stepped(s.sinceHit / 0.12, 4) : 1), here ? row - 8 : 4, ink);
        text(g, LABELS[o], l + (here ? 18 : 0), y + (row - 8) / 2, wide(38), here ? second : ink, { base: 'middle' });
      });
    } else if (s.kind === 'colors') {
      const row = h / s.palette.length;
      s.palette.forEach((col, i) => {
        const y = top + i * row;
        block(g, l, y, w * stepped((s.sinceHit - i * 0.03) / 0.12, 4), row - 8, col);
        block(g, l, y + row - 8, w, 4, ink);
        if (s.sinceHit > 0.14 + i * 0.03) text(g, tinycolor(col).toHexString().toUpperCase(), l + 16, y + (row - 8) / 2, mono(24, 700), on(col), { base: 'middle' });
      });
    } else {
      // A column that fills, one solid step per 5%
      const n = 20;
      const row = h / n;
      for (let i = 0; i < n; i++) {
        const lit = (n - i) / n <= s.value + 1e-6;
        block(g, l, top + i * row, lit ? w : w * 0.16, row - 5, ink);
      }
    }
    text(g, `${pad(s.shapeCount)} SHAPES`, l, sy + sh - 32, mono(24, 700), ink);
    stripes(g, sx + sw - 32 - 120, sy + sh - 54, 120, 24, ink, 11);
  });
}

export const LOOKS = {
  slab: { label: 'Slab', draw: slab, ownsFrame: true },
  tracker: { label: 'Tracker', draw: tracker },
  cut: { label: 'Cut sheet', draw: cutSheet, ownsFrame: true }
};
