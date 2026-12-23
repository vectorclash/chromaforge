// What the Proof look's shots are cut together from: title bars that snap open with their data around them,
// bursts of blocks over a cut, brackets, rings, and grids. Pure functions of time, like kit.js.
import { H, W, clamp01, dice, hit, inkOn, lerp, mono, setType, spot, wide } from './kit';

export const BLACK = '#0c0c0e';
export const ease = p => {
  const q = clamp01(p);
  return q < 0.5 ? 4 * q ** 3 : 1 - (2 - 2 * q) ** 3 / 2;
};
export const flood = (g, color) => {
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
};

// The largest size at which `text` fits `w` by `h`; capitals are 0.7 of a size tall
export function fit(g, text, w, h, weight = 900) {
  g.save();
  g.font = wide(100, weight);
  const size = Math.min((100 * w) / g.measureText(text).width, h / 0.7);
  g.restore();
  return size;
}

// Small data on small blocks, typed on a character at a time
export function data(
  g,
  lines,
  x,
  y,
  { t, at = 0, off = Infinity, fill = '#fff', back = inkOn(fill), size = 32, align = 'left' }
) {
  if (t < at || t >= off) return;
  g.save();
  g.font = mono(size);
  const tall = size * 1.5;
  lines.forEach((line, i) => {
    const since = t - at - i * 0.06;
    if (since <= 0) return;
    const w = (g.measureText(line).width + size * 0.8) * hit(since / 0.18);
    const left = align === 'right' ? x - w : x;
    const top = y + i * (tall + 4) - size * 1.08;
    g.fillStyle = back;
    g.fillRect(left, top, w, tall);
    g.fillStyle = fill;
    g.save();
    g.beginPath();
    g.rect(left, top, w, tall);
    g.clip();
    g.fillText(line.slice(0, Math.floor(since * 70)), left + size * 0.4, y + i * (tall + 4));
    g.restore();
  });
  g.restore();
}

// A word repeated in rows over the whole frame, every other row running the other way. `keep` (0..1)
// clears all but the row at `stay`.
export function rows(
  g,
  text,
  t,
  { size, fill, line, speed = 260, keep = 0, stay = 1, top = 0, into = 1 }
) {
  g.save();
  g.font = wide(size, 900);
  const step = size * 0.86;
  const w = g.measureText(`${text} `).width;
  g.lineWidth = 5;
  g.strokeStyle = line;
  g.fillStyle = fill;
  for (let r = 0, y = top + size * 0.72; y - size * 0.72 < H; r++, y += step) {
    const p = hit(into * 1.7 - r * 0.09) * (r === stay ? 1 : 1 - ease(keep * 1.5 - r * 0.06));
    if (p <= 0) continue;
    g.save();
    g.beginPath();
    g.rect(0, y - size * 0.74, W, size * 0.8 * p);
    g.clip();
    const way = r % 2 ? 1 : -1;
    const flow = (((t * speed * way * (r === stay ? 0.45 : 1)) % w) + w) % w;
    for (let x = flow - w; x < W; x += w)
      if (r === stay || r % 2 === 0) g.fillText(text, x, y);
      else g.strokeText(text, x, y);
    g.restore();
  }
  g.restore();
}

/**
 * A title bar: opens from a line, its corners arrive from outside on their guides, the word is set in it.
 * `words` is [[text, at], ...]; each replaces the last.
 */
export function title(
  g,
  {
    t,
    at,
    off = Infinity,
    words,
    x = 60,
    y,
    w = spot.tw,
    h,
    fill,
    ink = inkOn(fill),
    guide = fill,
    pad = 44,
    squeeze = 0
  }
) {
  if (t < at || t >= off + 0.14) return;
  const open = hit((t - at) / 0.2) * (1 - hit((t - off) / 0.14));
  const tall = Math.max(8, h * open) * (1 - 0.12 * squeeze);
  const top = y + (h - tall) / 2;
  g.fillStyle = fill;
  g.fillRect(x, top, w, tall);
  g.save();
  g.beginPath();
  g.rect(x, top, w, tall);
  g.clip();
  words.forEach(([word, on], i) => {
    const next = words[i + 1]?.[1] ?? Infinity;
    if (t >= next) return;
    const size = fit(g, word, w - pad * 2, h - pad * 1.5);
    setType(g, word, x + w / 2, y + h / 2 + size * 0.35, {
      font: wide(size, 900),
      fill: ink,
      t,
      at: on,
      secs: 0.14,
      align: 'center'
    });
  });
  g.restore();
  corners(g, x, top, w, tall, { t, at: at + 0.05, color: guide });
}

// Four nodes on a box's corners with guides running out to the frame
export function corners(g, x, y, w, h, { t, at, off = Infinity, color, node = 16, reach = 150 }) {
  if (t < at || t >= off) return;
  const p = hit((t - at) / 0.4);
  g.fillStyle = color;
  for (const sx of [0, 1])
    for (const sy of [0, 1]) {
      const [dx, dy] = [sx ? 1 : -1, sy ? 1 : -1];
      const cx = x + sx * w + dx * (1 - p) * 130;
      const cy = y + sy * h + dy * (1 - p) * 90;
      g.fillRect(cx - node / 2, cy - node / 2, node, node);
      g.fillRect(dx < 0 ? cx - 16 - reach * p : cx + 16, cy - 1.5, reach * p, 3);
      g.fillRect(cx - 1.5, dy < 0 ? cy - 16 - reach * 0.7 * p : cy + 16, 3, reach * 0.7 * p);
    }
}

// Blocks that clump up over a cut and clear away after it: `p` runs 0 to 1, the cut is at 0.45.
// Never the whole frame, so a cut never flashes.
export function burst(g, key, p, colors, most = 0.6) {
  if (p <= 0 || p >= 1) return;
  const roll = dice(key);
  const size = 60;
  const [C, R] = [Math.ceil(W / size), Math.ceil(H / size)];
  const lumps = Array.from({ length: Math.round((C * R) / 82) }, () => [
    roll() * C,
    roll() * R,
    2.5 + 5 * roll(),
    roll()
  ]);
  const grow = p < 0.45 ? hit(p / 0.45) : (1 - (p - 0.45) / 0.55) ** 1.6;
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const jitter = roll();
      let near = 9;
      let tone = 0;
      for (const [lx, ly, lr, lt] of lumps) {
        const d = Math.max(Math.abs(c - lx) * 0.75, Math.abs(r - ly)) / lr;
        if (d < near) [near, tone] = [d, lt];
      }
      if (near * 0.7 + jitter * 0.5 > grow * most * 2) continue;
      g.fillStyle = colors[Math.floor(tone * colors.length)];
      g.fillRect(c * size, r * size, size + 0.5, size + 0.5);
    }
}

// A ruler down the side of the frame, running
export function ruler(
  g,
  t,
  { x = W - 40, color, speed = 160, from = spot.top(330), to = spot.bot(1560), dir = -1 }
) {
  g.fillStyle = color;
  g.font = mono(20);
  g.textAlign = 'right';
  const shift = (t * speed) % 24;
  for (let i = 0; from + i * 24 < to; i++) {
    const n = i - Math.floor((t * speed) / 24);
    const y = from + i * 24 + shift;
    const long = ((n % 5) + 5) % 5 === 0;
    g.fillRect(dir < 0 ? x - (long ? 34 : 16) : x, y, long ? 34 : 16, 3);
  }
  g.textAlign = 'left';
}

// Words up the side of the frame
export function upright(g, text, x, y, { t, at, off = Infinity, size, fill, down = false }) {
  if (t < at || t >= off) return;
  g.save();
  g.translate(x, y);
  g.rotate(down ? Math.PI / 2 : -Math.PI / 2);
  setType(g, text, 0, 0, { font: wide(size, 900), fill, t, at, off, secs: 0.14 });
  g.restore();
}

// The piece's colors as a ring, each as long as its share, turning at its own rate with ticks round it
export function ring(g, piece, x, y, r, { t, at, ink }) {
  const p = hit((t - at) / 0.7);
  if (p <= 0) return;
  g.save();
  g.translate(x, y);
  let a = (t - at) * 0.35 - Math.PI / 2;
  const n = piece.palette.length;
  for (let i = 0; i < n; i++) {
    const long = piece.shares[i] * Math.PI * 2 * p;
    g.beginPath();
    g.lineWidth = r * (0.16 + 0.1 * (i % 3));
    g.strokeStyle = piece.palette[i];
    g.arc(0, 0, r, a, a + long);
    g.stroke();
    a += long;
  }
  g.rotate(-(t - at) * 0.5);
  g.fillStyle = ink;
  for (let i = 0; i < 72 * p; i++) {
    g.save();
    g.rotate((i / 72) * Math.PI * 2);
    g.fillRect(r * 1.24, -2, i % 6 ? 18 : 44, 4);
    g.restore();
  }
  g.restore();
}

// A fingertip: down on each press, leaving two square rings behind it
export function fingertip(g, t, presses, { x, y, color = '#fff' }) {
  let i = -1;
  presses.forEach((a, k) => t >= a && (i = k));
  const since = i < 0 ? 9 : t - presses[i];
  const next = (presses[i + 1] ?? Infinity) - t;
  const down = Math.max(1 - hit((since - 0.05) / 0.25), 1 - clamp01(next / 0.1));
  for (const late of [0, 0.09]) {
    const p = clamp01((since - late) / 0.5);
    if (p <= 0 || p >= 1) continue;
    const r = lerp(60, 330 - late * 1200, hit(p));
    g.lineWidth = 16 * (1 - p);
    g.strokeStyle = color;
    g.strokeRect(x - r, y - r, r * 2, r * 2);
  }
  g.beginPath();
  g.arc(x, y, lerp(66, 44, down), 0, 7);
  g.fillStyle = 'rgba(12,12,14,.92)';
  g.fill();
  g.lineWidth = 9;
  g.strokeStyle = '#fff';
  g.stroke();
}

// A picture brought on in small blocks, outward from a point
const CELL = 40;
export function spread(key, x, y, rough = 0.22) {
  const roll = dice(key);
  const [cols, rows_] = [Math.ceil(W / CELL), Math.ceil(H / CELL)];
  const far = Math.max(...[0, W].flatMap(a => [0, H].map(b => Math.hypot(a - x, b - y))));
  const when = new Float32Array(cols * rows_);
  for (let r = 0; r < rows_; r++)
    for (let c = 0; c < cols; c++)
      when[r * cols + c] =
        ((Math.hypot((c + 0.5) * CELL - x, (r + 0.5) * CELL - y) / far) * (1 - rough) +
          rough * roll()) *
        0.88;
  const make = (w, h) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    return c;
  };
  const mask = make(cols, rows_);
  const layer = make(W, H);
  return function wave(g, p, picture) {
    if (p <= 0) return;
    if (p >= 1) {
      g.drawImage(picture, 0, 0, W, H);
      return;
    }
    const m = mask.getContext('2d');
    const px = m.createImageData(cols, rows_);
    for (let i = 0; i < when.length; i++) px.data[i * 4 + 3] = 255 * clamp01((p - when[i]) / 0.12);
    m.putImageData(px, 0, 0);
    const q = layer.getContext('2d');
    q.globalCompositeOperation = 'copy';
    q.imageSmoothingEnabled = false;
    q.drawImage(mask, 0, 0, cols * CELL, rows_ * CELL);
    q.globalCompositeOperation = 'source-in';
    q.drawImage(picture, 0, 0, W, H);
    g.drawImage(layer, 0, 0);
  };
}
