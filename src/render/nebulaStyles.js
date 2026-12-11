// The nebula's STYLES (2026-12-10): the same gas, drawn as something other than gas, the way the
// stars have Photo, Chord and Pixel. 'photo' is the nebula itself and is not here.
//
// Drawn as SHAPES at the output's own size, from the nebula's fixed-size field -- never by styling
// the field's pixels and enlarging them, which on a 4200x5400 print would be a blurred line. The
// field is the same at every output size (nebula.js, note 1) and every length below is a share of
// the short edge, so a mockup and its print draw the same lines, dots and hexagons.
// White on transparent; the caller tints it with the nebula's gradient. Paths, fills and gradients
// only, so both canvas engines agree.

export const NEBULA_STYLES = ['photo', 'contours', 'lines', 'halftone', 'hexagons', 'paper'];

// Half the size each way, by averaging 2x2 blocks
function halve(a, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * 2 * w + x * 2;
      out[y * W + x] = (a[i] + a[i + 1] + a[i + w] + a[i + w + 1]) / 4;
    }
  return { a: out, w: W, h: H };
}

export function blurField(a, w, h, r) { // three box passes ~ a gaussian
  const tmp = new Float32Array(a.length), out = Float32Array.from(a);
  for (let it = 0; it < 3; it++) {
    for (let y = 0; y < h; y++) {
      let acc = 0, n = 0;
      for (let x = -r; x < w; x++) {
        if (x + r < w) { acc += out[y * w + x + r]; n++; }
        if (x - r - 1 >= 0) { acc -= out[y * w + x - r - 1]; n--; }
        if (x >= 0) tmp[y * w + x] = acc / n;
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0, n = 0;
      for (let y = -r; y < h; y++) {
        if (y + r < h) { acc += tmp[(y + r) * w + x]; n++; }
        if (y - r - 1 >= 0) { acc -= tmp[(y - r - 1) * w + x]; n--; }
        if (y >= 0) out[y * w + x] = acc / n;
      }
    }
  }
  return out;
}

const white = a => `rgba(255,255,255,${Math.min(1, Math.max(0, a)).toFixed(4)})`;
// A line thinner than this many pixels is widened to it and dimmed to match.
const MIN_LINE = 1.15;

// The field at a point of the output, bilinear and clamped at the edges.
function sampler(a, w, h, W, H) {
  return (x, y) => {
    const fx = Math.min(w - 1, Math.max(0, (x / W) * w - 0.5)), fy = Math.min(h - 1, Math.max(0, (y / H) * h - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    const top = a[y0 * w + x0] + (a[y0 * w + x1] - a[y0 * w + x0]) * tx;
    const bot = a[y1 * w + x0] + (a[y1 * w + x1] - a[y1 * w + x0]) * tx;
    return top + (bot - top) * ty;
  };
}

// The closed outlines of the field at each of `levels` (marching squares; without levels, a
// function tracing one level at a time), as loops of x, y in the
// field's own pixels. The field is padded past the frame so every outline closes off-screen. Which
// way a segment runs is fixed (the higher side on its left), so each one leads to exactly one next.
// Per case: pairs of edges from -> to, 0 top, 1 right, 2 bottom, 3 left. Corners: 1 top left, 2 top
// right, 4 bottom right, 8 bottom left.
const CASES = [[], [3, 0], [0, 1], [3, 1], [1, 2], [3, 0, 1, 2], [0, 2], [3, 2], [2, 3], [2, 0], [0, 1, 2, 3], [2, 1], [1, 3], [1, 0], [0, 3], []];
const PAD = 4;
function outlines(a, w, h, levels) {
  const W = w + PAD * 2, H = h + PAD * 2;
  const b = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    const sy = Math.min(h - 1, Math.max(0, y - PAD));
    for (let x = 1; x < W - 1; x++) b[y * W + x] = a[sy * w + Math.min(w - 1, Math.max(0, x - PAD))];
  }
  const next = new Int32Array(W * H * 2).fill(-1);
  const trace = level => {
    const starts = [];
    for (let y = 0; y < H - 1; y++) {
      for (let x = 0, i = y * W; x < W - 1; x++, i++) {
        const c = (b[i] >= level ? 1 : 0) | (b[i + 1] >= level ? 2 : 0) | (b[i + W + 1] >= level ? 4 : 0) | (b[i + W] >= level ? 8 : 0);
        if (!c || c === 15) continue;
        // A grid edge's id: twice its first corner, plus one if it runs down
        const id = e => (e === 0 ? i * 2 : e === 1 ? (i + 1) * 2 + 1 : e === 2 ? (i + W) * 2 : i * 2 + 1);
        const seg = CASES[c];
        for (let k = 0; k < seg.length; k += 2) {
          const from = id(seg[k]);
          next[from] = id(seg[k + 1]);
          starts.push(from);
        }
      }
    }
    const loops = [];
    for (const start of starts) {
      if (next[start] < 0) continue;
      const pts = [];
      let e = start;
      while (next[e] >= 0) {
        const p = e >> 1, down = e & 1, q = p + (down ? W : 1);
        const t = (level - b[p]) / (b[q] - b[p]);
        const x = (p % W) - PAD + 0.5, y = Math.floor(p / W) - PAD + 0.5;
        pts.push(down ? x : x + t, down ? y + t : y);
        const to = next[e];
        next[e] = -1;
        e = to;
      }
      loops.push(pts);
    }
    return loops;
  };
  return levels ? levels.map(trace) : trace;
}

// Adds a loop to the current path, smoothed: a curve through the middle of each segment.
function curve(ctx, pts, sx, sy) {
  const n = pts.length / 2;
  if (n < 4) return;
  const X = i => pts[(i % n) * 2] * sx, Y = i => pts[(i % n) * 2 + 1] * sy;
  ctx.moveTo((X(0) + X(1)) / 2, (Y(0) + Y(1)) / 2);
  for (let i = 1; i <= n; i++) ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
  ctx.closePath();
}

// Map lines: the gas as heights, eighteen steps of it, over a faint trace of the gas itself.
const STEPS = 18;
function* contours(ctx, f, W, H, S, mask) {
  ctx.globalAlpha = 0.28;
  ctx.drawImage(mask, 0, 0, W, H);
  ctx.globalAlpha = 1;
  const levels = Array.from({ length: STEPS - 1 }, (_, i) => (i + 1) / STEPS);
  // Traced on a half-size copy of the (already blurred) field: a quarter of the work, and the
  // curves through it come out the same
  const h2 = halve(blurField(f.a, f.w, f.h, Math.max(1, Math.round(f.short / 180))), f.w, f.h);
  const trace = outlines(h2.a, h2.w, h2.h);

  const w = S * 0.0014, px = Math.max(MIN_LINE, w);
  ctx.lineWidth = px;
  ctx.lineJoin = 'round';
  for (let i = 0; i < levels.length; i++) {
    if (i) yield;
    const v = levels[i];
    const loops = trace(v); // a level at a time, so the tracing comes in pieces too
    ctx.beginPath();
    for (const pts of loops) curve(ctx, pts, W / h2.w, H / h2.h);
    ctx.strokeStyle = white(Math.min(1, 0.5 + v) * Math.max(0.5, w / px));
    ctx.stroke();
  }
}

// Cut paper: flat sheets with clean edges, each smaller one lying on the last.
const SHEETS = [0.22, 0.4, 0.58, 0.76];
function* paper(ctx, f, W, H) {
  const sheets = outlines(blurField(f.a, f.w, f.h, Math.max(1, Math.round(f.short / 400))), f.w, f.h, SHEETS);
  ctx.fillStyle = white(0.42);
  for (const loops of sheets) {
    ctx.beginPath();
    for (const pts of loops) curve(ctx, pts, W / f.w, H / f.h);
    ctx.fill();
    yield;
  }
}

// Engraving: level lines that thicken, and bow, where the gas is.
function* lines(ctx, f, W, H, S) {
  const c = S / 130;
  const at = sampler(blurField(f.a, f.w, f.h, Math.max(1, Math.round(f.short / 400))), f.w, f.h, W, H);
  const N = Math.max(24, Math.round(W / (c * 0.9))), STOPS = 48;
  for (let row = -3; row * c < H + c; row++) {
    const y = row * c;
    const top = [], bottom = [];
    const g = ctx.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * W;
      const yy = y + at(x, y) * c * 3;
      const half = at(x, yy) * 0.85 * 0.5 * c;
      top.push(x, yy - half);
      bottom.push(x, yy + half);
    }
    for (let i = 0; i <= STOPS; i++) {
      const x = (i / STOPS) * W;
      g.addColorStop(i / STOPS, white(1.6 * at(x, y + at(x, y) * c * 3)));
    }
    ctx.beginPath();
    for (let i = 0; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
    for (let i = bottom.length - 2; i >= 0; i -= 2) ctx.lineTo(bottom[i], bottom[i + 1]);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    if (row % 6 === 0) yield;
  }
}

// Print dots, on a turned grid, bigger where the gas is denser.
function* halftone(ctx, f, W, H, S) {
  const c = S / 135, cs = Math.cos(0.35), sn = Math.sin(0.35);
  const at = sampler(blurField(f.a, f.w, f.h, Math.max(1, Math.round(f.short / 400))), f.w, f.h, W, H);
  const reach = Math.ceil(Math.hypot(W, H) / c / 2) + 1;
  ctx.fillStyle = white(1);
  ctx.beginPath();
  for (let j = -reach; j <= reach; j++) {
    // a fill per band of rows, so the work comes in pieces (drawNebulaStyleInPieces)
    if (j > -reach && (j + reach) % 8 === 0) {
      ctx.fill();
      yield;
      ctx.beginPath();
    }
    for (let i = -reach; i <= reach; i++) {
      const x = W / 2 + (i * cs - j * sn) * c, y = H / 2 + (i * sn + j * cs) * c;
      if (x < -c || x > W + c || y < -c || y > H + c) continue;
      const r = Math.sqrt(at(x, y)) * 0.62 * c;
      if (r < c * 0.1) continue;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
}

// Hexagons, like the Webb telescope's mirror.
function* hexagons(ctx, f, W, H, S) {
  const s = S / 56, dx = s * Math.sqrt(3), dy = s * 1.5;
  const at = sampler(blurField(f.a, f.w, f.h, Math.max(1, Math.round(f.short / 170))), f.w, f.h, W, H);
  const rows = Math.ceil(H / dy / 2) + 1, cols = Math.ceil(W / dx / 2) + 1;
  for (let j = -rows; j <= rows; j++) {
    if (j > -rows && (j + rows) % 4 === 0) yield;
    for (let i = -cols; i <= cols; i++) {
      const x = W / 2 + (i + (j & 1) / 2) * dx, y = H / 2 + j * dy;
      const v = at(x, y);
      if (v < 0.04) continue;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(x + Math.sin((k * Math.PI) / 3) * s * 0.9, y + Math.cos((k * Math.PI) / 3) * s * 0.9);
      ctx.closePath();
      // Fading in rather than starting at a threshold, so no hexagon is in the mockup and not the print
      ctx.fillStyle = white(v * Math.min(1, 0.35 + Math.max(0, v - 0.08) * 8));
      ctx.fill();
    }
  }
}

const STYLES = { contours, lines, halftone, hexagons, paper };
export const isDrawnStyle = style => style in STYLES;

function styleSteps(ctx, style, field, mask, W, H) {
  const { rgba, w, h } = field;
  const a = new Float32Array(w * h);
  for (let k = 0; k < a.length; k++) a[k] = rgba[k * 4 + 3] / 255;
  return STYLES[style](ctx, { a, w, h, short: Math.min(w, h) }, W, H, Math.min(W, H), mask);
}

/** Draws the style in white onto `ctx`, W x H. `field`: { rgba, w, h }, the nebula's mask with
 * its alpha as the gas; `mask`: that mask as a canvas. */
export function drawNebulaStyle(ctx, style, field, mask, W, H) {
  ctx.save();
  for (const _ of styleSteps(ctx, style, field, mask, W, H));
  ctx.restore();
}

// The same drawing in pieces, the GPU made to finish each (a one-pixel read) before the next is
// started, for the render worker (2026-12-11, Aaron: still images with a drawn style stuttered
// on his iPhone, where the worker's canvas shares the GPU with the page; same reason as
// drawGeometryInBatches). Every canvas call is the one drawNebulaStyle makes, so the pixels match
// a print's exactly.
const PIECE_MS = 8;
export async function drawNebulaStyleInPieces(ctx, style, field, mask, W, H) {
  ctx.save();
  let t0 = performance.now();
  for (const _ of styleSteps(ctx, style, field, mask, W, H)) {
    if (performance.now() - t0 < PIECE_MS) continue;
    ctx.getImageData(0, 0, 1, 1);
    await new Promise(resolve => setTimeout(resolve, 0));
    t0 = performance.now();
  }
  ctx.restore();
}
