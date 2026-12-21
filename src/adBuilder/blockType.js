import tinycolor from 'tinycolor2';
import logoUrl from '../assets/images/logo.svg';
import { FEED_CROP } from './adTimeline';
import { createLogoEntrance, LOGO_DRAWN, LOGO_END } from './logoPanels';

// Blocks: the ads' kinetic type. Every line of type sits on a solid block of colour taken from the
// design's own palette, the blocks stepping down in a stair. Picked by Aaron (2026-12-19) from four
// directions mocked up on real explainer frames (https://claude.ai/artifact/7qqaPNnDwHtHGtvUqyzTMe):
// "that is exactly what I wanted". It reads over ANY artwork, which every other treatment had to
// work around with shadows and dark passes.
//
// The motion, one system for captions and lockup alike, always travelling left to right:
//   on   -- a block wipes on from its left edge (fast in, long settle) with a bright leading edge,
//           and its words slide in inside it a moment behind, so the bar reveals them; no fades.
//   off  -- the block wipes off to the right: its left edge chases its right edge, with a slight
//           shear, the words sliding on out. The next caption's blocks are already wiping on.
//
// Sizes are authored for a 1080-wide 9:16 frame (`unit` 1). Each block's words are drawn ONCE into
// a sprite, and its shadow once into another, so no canvas shadow or text is drawn per frame.

const INK = '#120f1a';
const WHITE = '#fafafa';

// The block kinds: font, size, tracking (em) and padding, in 1080-frame pixels.
const KINDS = {
  big: { weight: 900, family: 'Exo', size: 250, track: -0.03, padX: 36, padY: 46, upper: true },
  small: { weight: 700, family: 'Exo', size: 54, track: 0.05, padX: 32, padY: 24, upper: true },
  name: { weight: 900, family: 'Exo', size: 100, track: -0.02, padX: 28, padY: 28, upper: true },
  wordmark: { weight: 400, family: 'Exo', size: 86, track: 0.01, padX: 43, padY: 36, upper: true },
  url: { weight: 700, family: 'Quicksand', size: 47, track: 0.01, padX: 36, padY: 24, upper: false },
  verbs: { weight: 700, family: 'Exo', size: 32, track: 0.32, padX: 30, padY: 20, upper: true }
};

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeIn = x => x * x * x;
// cubic-bezier(0.16, 1, 0.3, 1) -- the site's --animate-resolve-in curve, solved by Newton's method.
function ease(x) {
  const [x1, y1, x2, y2] = [0.16, 1, 0.3, 1];
  const bx = t => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const by = t => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  const dx = t => 3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
  let t = clamp01(x);
  for (let i = 0; i < 8; i++) {
    const d = dx(t);
    if (Math.abs(d) < 1e-6) break;
    t = Math.min(1, Math.max(0, t - (bx(t) - x) / d));
  }
  return by(t);
}
const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
};

/**
 * The block colours for a palette: `keys` for the big words (light, the most saturated first,
 * dark ink on them), `darks` for the small lines (white on them), and `pale` for the URL. Every
 * colour is one the palette has; only when it has no light or no dark one is the nearest made
 * lighter or darker, so the text on it always passes contrast (ink needs luminance >= 0.3, white
 * <= 0.18 -- both 4.5:1 or better).
 * @param {string[]} palette
 */
export function blockPalette(palette) {
  const cols = [...new Set((palette?.length ? palette : ['#d3f292', '#752dff', '#001784']).map(c => tinycolor(c).toHexString()))].map(c =>
    tinycolor(c)
  );
  // Colourfulness as chroma (max - min channel), not HSL saturation, which rates a near-white like
  // #cee9ff as fully saturated.
  const sat = c => {
    const { r, g, b } = c.toRgb();
    return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  };
  const bySat = (a, b) => sat(b) - sat(a);
  let lights = cols.filter(c => c.getLuminance() >= 0.3).sort(bySat);
  let darks = cols.filter(c => c.getLuminance() <= 0.18).sort(bySat);
  const vivid = [...cols].sort(bySat)[0];
  if (!lights.length) {
    let c = vivid.clone();
    for (let i = 0; i < 30 && c.getLuminance() < 0.35; i++) c = c.lighten(4);
    lights = [c];
  }
  if (!darks.length) {
    let c = vivid.clone();
    for (let i = 0; i < 30 && c.getLuminance() > 0.08; i++) c = c.darken(4);
    darks = [c];
  }
  // Near-whites make dull key blocks; they go last, and the palest light becomes the URL's block.
  // Only the vivid lights take turns as key blocks when the palette has any.
  const vividLights = lights.filter(c => sat(c) > 0.3);
  const keys = vividLights.length ? vividLights : lights;
  const pale = [...lights].sort((a, b) => sat(a) - sat(b))[0];
  const hex = c => c.toHexString();
  return { keys: keys.map(hex), darks: darks.map(hex), pale: hex(pale) };
}

const textOn = fill => (tinycolor(fill).getLuminance() >= 0.3 ? INK : WHITE);

async function loadFonts(unit) {
  await Promise.all(
    Object.values(KINDS).map(k => document.fonts.load(`${k.weight} ${Math.round(k.size * unit)}px ${k.family}`))
  );
  await document.fonts.load(`900 ${Math.round(86 * unit)}px Exo`);
}

// One block, built at rest: its size, fill and two sprites (the words, the shadow).
// `segments` is [{ text, color?, weight? }] for a block with mixed type (the wordmark).
function makeBlock({ kind, segments, fill, unit, maxW = 0 }) {
  const K = KINDS[kind];
  let size = K.size * unit;
  const fontOf = (w, s) => `${w} ${s}px ${K.family}`;
  const g = canvas(1, 1).getContext('2d');
  const measure = s => {
    let w = 0;
    let asc = 0;
    let desc = 0;
    for (const seg of segments) {
      g.font = fontOf(seg.weight ?? K.weight, s);
      const text = K.upper ? seg.text.toUpperCase() : seg.text;
      for (const ch of text) {
        const m = g.measureText(ch);
        w += m.width + K.track * s;
        asc = Math.max(asc, m.actualBoundingBoxAscent);
        desc = Math.max(desc, m.actualBoundingBoxDescent);
      }
    }
    return { w: w - K.track * s, asc, desc };
  };
  let m = measure(size);
  const padX = K.padX * unit;
  const padY = K.padY * unit;
  // Shrunk to fit, if the frame is too narrow for it.
  if (maxW && m.w + 2 * padX > maxW) {
    size *= (maxW - 2 * padX) / m.w;
    m = measure(size);
  }
  const w = Math.round(m.w + 2 * padX);
  const h = Math.round(m.asc + m.desc + 2 * padY);
  const ink = textOn(fill);
  const text = canvas(w, h);
  const t = text.getContext('2d');
  t.textBaseline = 'alphabetic';
  let x = padX;
  const baseline = padY + m.asc;
  for (const seg of segments) {
    t.font = fontOf(seg.weight ?? K.weight, size);
    t.fillStyle = seg.color ?? ink;
    for (const ch of K.upper ? seg.text.toUpperCase() : seg.text) {
      t.fillText(ch, x, baseline);
      x += t.measureText(ch).width + K.track * size;
    }
  }
  // The shadow: the block drawn off the canvas so only its shadow lands on it.
  const S = Math.round(90 * unit);
  const shadow = canvas(w + 2 * S, h + 2 * S);
  const s = shadow.getContext('2d');
  s.shadowColor = 'rgba(0, 0, 0, 0.38)';
  s.shadowBlur = 64 * unit;
  s.shadowOffsetX = w + 2 * S + 50;
  s.shadowOffsetY = 26 * unit;
  s.fillStyle = '#000';
  s.fillRect(S - (w + 2 * S + 50), S, w, h);
  return { kind, w, h, fill, text, shadow, S, x: 0, y: 0 };
}

// A block at a moment: `wipe` 0..1 on, `slide` 0..1 the words into place, `exit` 0..1 off.
function drawBlock(ctx, b, { wipe, slide, exit = 0, ox = 0, oy = 0, flash = false }, unit) {
  if (wipe <= 0 || exit >= 1) return;
  const a = b.w * exit;
  const z = b.w * wipe;
  if (z - a < 0.5) return;
  ctx.save();
  ctx.translate(Math.round(b.x + ox), Math.round(b.y + oy));
  if (exit > 0) {
    // A slight shear as it leaves, about its own middle.
    ctx.translate(0, b.h / 2);
    ctx.transform(1, 0, -0.22 * exit, 1, 0, 0);
    ctx.translate(0, -b.h / 2);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(a - b.S * 0.6, -b.S, z - a + b.S * 1.2, b.h + 2 * b.S);
  ctx.clip();
  ctx.drawImage(b.shadow, -b.S, -b.S);
  ctx.restore();
  ctx.fillStyle = flash ? '#ffffff' : b.fill;
  ctx.fillRect(a, 0, z - a, b.h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(a, 0, z - a, b.h);
  ctx.clip();
  const dx = -(1 - slide) * 0.35 * b.w + easeIn(exit) * 0.3 * b.w;
  ctx.drawImage(b.text, dx, 0);
  ctx.restore();
  // The bright leading edge while it wipes on, and on its trailing edge as it wipes off.
  const E = Math.max(2, 7 * unit);
  const lead = (1 - wipe) ** 1.5;
  if (lead > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${lead})`;
    ctx.fillRect(z - E, 0, E, b.h);
  }
  const trail = exit > 0 ? Math.sin(Math.PI * exit) : 0;
  if (trail > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${0.8 * trail})`;
    ctx.fillRect(a, 0, E, b.h);
  }
  ctx.restore();
}

// How long a block takes to wipe on: about a beat, held to a sensible range.
const wipeOf = beat => Math.min(0.5, Math.max(0.34, 0.75 * beat));
const STAGGER = 0.08;
const OUT = 0.28;
const OUT_STAGGER = 0.05;
// A caption's blocks start wiping on this long before its span starts, over the last one wiping off.
const OVERLAP = 0.14;

// The stair: blocks stacked top to bottom from (x0, top), a big block stepping in a little from a
// small line above it and a small line after a big one starting 60% of the way along it, each held
// inside [x0, x1]. With `cx` the stack is centred on it instead of starting at x0.
function stair(blocks, { top, x0, x1, cx = null, unit }) {
  const xs = [];
  let prev = null;
  for (const b of blocks) {
    let x = 0;
    if (b.kind !== 'small' && prev) x = 50 * unit;
    else if (b.kind === 'small' && prev && prev.kind !== 'small') x = xs.at(-1) + 0.6 * prev.w;
    xs.push(x);
    prev = b;
  }
  const stackW = Math.max(...blocks.map((b, j) => xs[j] + b.w));
  const start = cx != null ? Math.max(x0, cx - stackW / 2) : x0;
  let y = top;
  blocks.forEach((b, j) => {
    b.x = Math.max(x0, Math.min(start + xs[j], x1 - b.w));
    b.y = y;
    y += b.h;
  });
  return y - top;
}

// A stack of blocks over its span: wiping on one after another from `start`, off from the end.
// An infinite `end` never wipes off.
function drawStack(ctx, blocks, t, start, end, beat, unit, { jolt = { x: 0, y: 0 }, flashAt = -1 } = {}) {
  if (t < start || t > end) return;
  const wipe = wipeOf(beat);
  const n = blocks.length;
  blocks.forEach((b, j) => {
    const tIn = start + j * STAGGER;
    const outAt = end - OUT - (n - 1) * OUT_STAGGER + j * OUT_STAGGER;
    drawBlock(
      ctx,
      b,
      {
        wipe: ease((t - tIn) / wipe),
        slide: ease((t - tIn - 0.06) / (wipe + 0.12)),
        exit: Number.isFinite(end) ? easeIn(clamp01((t - outAt) / OUT)) : 0,
        ox: jolt.x * 0.6,
        oy: jolt.y * 0.6,
        flash: b.kind !== 'small' && t >= flashAt && t < flashAt + 0.05
      },
      unit
    );
  });
}
// Whether a stack over [start, end] is moving at t (for motion blur).
const stackBusy = (t, start, end, beat, n) =>
  (t >= start && t <= start + (n - 1) * STAGGER + wipeOf(beat) + 0.2) ||
  (Number.isFinite(end) && t >= end - OUT - (n - 1) * OUT_STAGGER - 0.02 && t <= end);

/**
 * Captions as blocks. Each item is a list of lines, `{ text, big }`: the big line is the key word.
 * @param {{ width: number, height: number, items: Array<{ lines: Array<{ text: string, big?: boolean }>, top?: number, bottom?: number }>, palette: string[], unit?: number, left?: number, cx?: number | null }} o
 *   `left` is the stack's left edge; with `cx` the stack is centred on it instead.
 *   An item is placed by its stack's `top`, or its `bottom`.
 */
export async function createBlockCaptions({ width, height, items, palette, unit = width / 1080, left = 65 * (width / 1080), cx = null }) {
  await loadFonts(unit);
  const colors = blockPalette(palette);
  // The stack's bounds: from `left` to the right margin, or centred on `cx` as wide as the frame
  // allows either side of it (a landscape frame's left column).
  const margin = Math.max(65 * unit, 0.05 * width);
  const half = cx != null ? Math.min(cx - 0.05 * width, width - 0.05 * width - cx) : 0;
  const [x0, x1] = cx != null ? [cx - half, cx + half] : [left, width - margin];
  const built = items.map((item, i) => {
    const key = colors.keys[i % colors.keys.length];
    let small = 0;
    const blocks = item.lines.map(line => {
      const fill = line.big ? key : colors.darks[small++ % colors.darks.length];
      return makeBlock({ kind: line.big ? 'big' : 'small', segments: [{ text: line.text }], fill, unit, maxW: x1 - x0 - 50 * unit });
    });
    const top = item.top ?? item.bottom - blocks.reduce((h, b) => h + b.h, 0);
    stair(blocks, { top, x0, x1, cx, unit });
    return { blocks };
  });

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} t
   * @param {{ beat: number, spans: Array<[number, number]>, jolt?: { x: number, y: number }, flashAt?: number }} o
   *   `flashAt`: the moment the last caption's key block flashes white for a frame (the impact).
   */
  function draw(ctx, t, { beat, spans, jolt = { x: 0, y: 0 }, flashAt = -1 }) {
    built.forEach((c, i) => {
      const [s0, end] = spans[i];
      drawStack(ctx, c.blocks, t, i ? s0 - OVERLAP : s0, end, beat, unit, { jolt, flashAt });
    });
  }
  // Where each caption's stack ends, for laying out around it.
  const bottoms = built.map(c => Math.max(...c.blocks.map(b => b.y + b.h)));
  return { draw, bottoms };
}

// Short names for the products, for the Reel's product blocks. A product not listed gets none.
export const PRODUCT_SHORT_NAMES = {
  257: 'Tee',
  261: 'Tee',
  276: 'Tank',
  320: 'Sweatshirt',
  388: 'Hoodie',
  717: 'Zip hoodie',
  801: 'Track jacket',
  615: 'Windbreaker',
  390: 'Bomber',
  693: 'Shorts',
  784: 'Joggers',
  604: 'Wide-leg pants',
  654: 'Bucket hat',
  458: 'Beanie',
  630: 'Bandana',
  420: 'Neck gaiter',
  274: 'Tote',
  744: 'Crossbody bag',
  83: 'Pillow',
  798: 'Phone case'
};

/**
 * The Reel's product blocks: on each product, a small block counting it ("01 / 03") over a key
 * block naming it ("HOODIE"), wiping on as it arrives and off as the next one does. Photos of one
 * product in a row share one stack.
 * `left`/`right`: the stack's bounds across the frame.
 * @param {{ width: number, palette: string[], unit?: number, left?: number, right?: number }} o
 */
export async function createProductBlocks({ width, palette, unit = width / 1080, left = 65 * (width / 1080), right = width - Math.max(65 * unit, 0.05 * width) }) {
  await loadFonts(unit);
  const colors = blockPalette(palette);
  const x1 = right;
  let groups = [];
  /**
   * The photos in order, by product id; each photo is one beat of the timeline. `place(h)` gives a
   * stack's top for its height (so it can sit at the top of the products' area, or the bottom).
   * @param {Array<number | string | null | undefined>} productIds
   * @param {(h: number) => number} place
   */
  function setProducts(productIds, place) {
    groups = [];
    for (let i = 0; i < productIds.length; i++) {
      const id = productIds[i];
      if (groups.length && groups.at(-1).id === id) groups.at(-1).last = i;
      else groups.push({ id, first: i, last: i });
    }
    const named = groups.filter(g => PRODUCT_SHORT_NAMES[g.id]);
    const pad = n => String(n).padStart(2, '0');
    named.forEach((g, k) => {
      const blocks = [
        makeBlock({ kind: 'small', segments: [{ text: `${pad(k + 1)} / ${pad(named.length)}` }], fill: colors.darks[k % colors.darks.length], unit }),
        makeBlock({ kind: 'name', segments: [{ text: PRODUCT_SHORT_NAMES[g.id] }], fill: colors.keys[k % colors.keys.length], unit, maxW: x1 - left - 50 * unit })
      ];
      const h = blocks.reduce((a, b) => a + b.h, 0);
      stair(blocks, { top: place(h), x0: left, x1, unit });
      g.blocks = blocks;
    });
  }
  // Each group's span: from its first photo's start to its last photo's end (the next group's start).
  const spanOf = (g, products) => [products[g.first].start, g.last + 1 < products.length ? products[g.last + 1].start : Infinity];
  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} t
   * @param {{ beat: number, products: Array<{ start: number, end: number }> }} o
   */
  function draw(ctx, t, { beat, products }) {
    groups.forEach((g, i) => {
      if (!g.blocks || g.first >= products.length) return;
      const [s0, end] = spanOf(g, products);
      drawStack(ctx, g.blocks, t, i ? s0 - OVERLAP : s0, end, beat, unit);
    });
  }
  function busy(t, { beat, products }) {
    return groups.some((g, i) => {
      if (!g.blocks || g.first >= products.length) return false;
      const [s0, end] = spanOf(g, products);
      return stackBusy(t, i ? s0 - OVERLAP : s0, end, beat, g.blocks.length);
    });
  }
  return { draw, busy, setProducts };
}

// The logo, `heightPx` tall, in its own colours (or as a flat silhouette in `color`).
async function rasterLogo(heightPx, color = null) {
  const svg = await (await fetch(logoUrl)).text();
  const w = Math.round((heightPx * 72) / 81);
  const sized = svg.replace('width="100%" height="100%"', `width="${w}" height="${Math.round(heightPx)}"`);
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  await img.decode();
  const c = canvas(w, heightPx);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  if (color) {
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
  }
  return c;
}

/**
 * The brand lockup in blocks, stepping down: the logo's tile and the wordmark side by side, the URL
 * under them, then (the explainer's) three verbs. It wipes on block by block and stays; on later
 * `flourishes` (a Reel's cuts) a light sweeps across the logo and wordmark.
 * The URL is given at draw time (the builder's field) and its block rebuilt when it changes.
 * `height` is the lockup's height (the Reel reserves a band for it).
 * @param {{ width: number, palette: string[], verbs?: string[], unit?: number, left?: number, top?: number, bottom?: number, cx?: number | null }} o
 *   Placed by its `top`, or its `bottom`.
 */
export async function createBlockLockup({ width, palette, verbs = [], unit = width / 1080, left = 50 * (width / 1080), top: topAt = 0, bottom, cx = null }) {
  await loadFonts(unit);
  const colors = blockPalette(palette);
  const key = colors.keys[0];
  const dark = colors.darks[0];
  const accent = colors.darks[1] ?? colors.darks[0];
  const mark = makeBlock({
    kind: 'wordmark',
    segments: [{ text: 'Chroma', color: WHITE }, { text: 'forge', color: key, weight: 900 }],
    fill: dark,
    unit
  });
  const T = mark.h;
  // The logo in its own colours on a near-black tile: they are made to sit on dark, and a key-colour
  // tile washed them out (a flat black mark on it read as a hole -- Aaron, 2026-12-19).
  const tile = { kind: 'tile', w: T, h: T, fill: INK, x: 0, y: 0, S: Math.round(90 * unit) };
  tile.text = canvas(T, T);
  const logo = await rasterLogo(Math.round(T * 0.68));
  const entrance = await createLogoEntrance(logo.height);
  tile.text.getContext('2d').drawImage(logo, Math.round((T - logo.width) / 2), Math.round((T - logo.height) / 2));
  // A square shadow for the tile, built the same way as a block's.
  {
    const S = tile.S;
    const sh = canvas(T + 2 * S, T + 2 * S);
    const s = sh.getContext('2d');
    s.shadowColor = 'rgba(0, 0, 0, 0.38)';
    s.shadowBlur = 64 * unit;
    s.shadowOffsetX = T + 2 * S + 50;
    s.shadowOffsetY = 26 * unit;
    s.fillRect(S - (T + 2 * S + 50), S, T, T);
    tile.shadow = sh;
  }
  const verbBlock = verbs.length ? makeBlock({ kind: 'verbs', segments: [{ text: verbs.join(' \u00b7 ') }], fill: accent, unit }) : null;
  const rowW = T + mark.w;
  const urlAt = text => makeBlock({ kind: 'url', segments: [{ text: text || ' ' }], fill: colors.pale, unit });
  // A URL's height follows its letters, so a lockup placed by its bottom is measured on the brand's.
  const top = bottom == null ? topAt : Math.round(bottom - T - urlAt('chromaforge.app').h - (verbBlock?.h ?? 0));
  const x0 = cx != null ? cx - rowW / 2 : left;
  tile.x = x0;
  tile.y = top;
  mark.x = x0 + T;
  mark.y = top;
  let urlBlock = null;
  const urlFor = text => {
    if (urlBlock?.url !== text) {
      urlBlock = urlAt(text);
      urlBlock.url = text;
      urlBlock.x = x0 + T;
      urlBlock.y = top + T;
    }
    return urlBlock;
  };
  urlFor('chromaforge.app');
  if (verbBlock) {
    verbBlock.x = x0 + T + 0.38 * mark.w;
    verbBlock.y = urlBlock.y + urlBlock.h;
  }
  const bareTile = { ...tile, text: canvas(1, 1) };

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} t
   * @param {{ appearAt: number, beat: number, url: string, flourishes?: number[] }} o
   */
  function draw(ctx, t, { appearAt, beat, url, flourishes = [] }) {
    if (t < appearAt) return;
    const wipe = wipeOf(beat);
    const order = [tile, mark, url ? urlFor(url) : null, verbBlock].filter(Boolean);
    const logoAt = appearAt + LOGO_WAIT;
    order.forEach((b, j) => {
      const tIn = appearAt + j * (STAGGER + 0.02);
      const p = ease((t - tIn) / wipe);
      if (b === tile) {
        // The tile wipes on bare; the mark arrives in it panel by panel, over the other blocks.
        drawBlock(ctx, bareTile, { wipe: p, slide: 1 }, unit);
        if (t >= logoAt + LOGO_DRAWN) ctx.drawImage(b.text, Math.round(b.x), Math.round(b.y));
      } else {
        drawBlock(ctx, b, { wipe: p, slide: ease((t - tIn - 0.06) / (wipe + 0.12)) }, unit);
      }
    });
    if (t >= logoAt && t < logoAt + LOGO_END) {
      entrance.draw(ctx, tile.x + T / 2, tile.y + T / 2, t - logoAt);
    }
    // The sweep: a soft band of light across the logo and wordmark, left to right.
    for (const f of flourishes) {
      const q = (t - f) / SWEEP;
      if (q <= 0 || q >= 1) continue;
      const band = 0.3 * rowW;
      const bx = x0 - band + (rowW + 2 * band) * ease(q);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, top, rowW, T);
      ctx.clip();
      const g = ctx.createLinearGradient(bx - band / 2, 0, bx + band / 2, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, `rgba(255,255,255,${0.6 * Math.sin(Math.PI * q)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, top, rowW, T);
      ctx.restore();
    }
  }
  function busy(t, { appearAt, beat, flourishes = [] }) {
    return (t >= appearAt && t <= appearAt + Math.max(4 * (STAGGER + 0.02) + wipeOf(beat) + 0.6, LOGO_WAIT + LOGO_END)) || flourishes.some(f => t >= f && t <= f + SWEEP);
  }
  return { draw, busy, height: T + urlBlock.h + (verbBlock?.h ?? 0), left: x0, top };
}
const SWEEP = 0.55;
// The logo starts drawing this long after its tile starts wiping on.
const LOGO_WAIT = 0.14;

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
const SCRAMBLE = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * The chosen design's DNA as one more block (Aaron, 2026-12-19, after the feed post's seed card):
 * a near-black spec block with SEED, the seed itself, and a strip of the palette's colours -- what
 * the piece is made of. It wipes on like every block, the seed decoding character by character and
 * the swatches stepping on one after another, then stays.
 * `right` is where its right edge sits, or `left` its left edge.
 * @param {{ width: number, seed: string, palette: string[], unit?: number, right?: number, left?: number | null, top: number }} o
 */
export async function createDnaBlock({ width, seed, palette, unit = width / 1080, right = width - 65 * (width / 1080), left = null, top }) {
  const u = unit;
  const LABEL = `700 ${27 * u}px Quicksand, sans-serif`;
  const SEED = `500 ${80 * u}px ${MONO}`;
  await document.fonts.load(`700 ${27 * u}px Quicksand`);
  const g = canvas(1, 1).getContext('2d');
  g.font = SEED;
  const sm = g.measureText(seed);
  const charW = g.measureText('m').width;
  const seedAsc = sm.actualBoundingBoxAscent;
  const seedH = seedAsc + sm.actualBoundingBoxDescent;
  g.font = LABEL;
  const lm = g.measureText('SEED');
  const labelH = lm.actualBoundingBoxAscent;
  const padX = 36 * u;
  const padY = 32 * u;
  const contentW = Math.max(charW * seed.length, 375 * u);
  const swatchH = 42 * u;
  const w = Math.round(contentW + 2 * padX);
  const labelY = padY + labelH;
  const seedTop = labelY + 20 * u;
  const swatchY = seedTop + seedH + 28 * u;
  const h = Math.round(swatchY + swatchH + padY);
  const pal = palette?.length ? palette : ['#ffffff'];

  const b = { kind: 'dna', w, h, fill: INK, x: Math.round(left ?? right - w), y: Math.round(top), S: Math.round(90 * u) };
  b.text = canvas(1, 1);
  {
    const S = b.S;
    const sh = canvas(w + 2 * S, h + 2 * S);
    const s = sh.getContext('2d');
    s.shadowColor = 'rgba(0, 0, 0, 0.42)';
    s.shadowBlur = 64 * u;
    s.shadowOffsetX = w + 2 * S + 50;
    s.shadowOffsetY = 26 * u;
    s.fillRect(S - (w + 2 * S + 50), S, w, h);
    b.shadow = sh;
  }
  // The block's contents, drawn at rest once the seed has resolved.
  const rest = canvas(w, h);
  const paint = (c, seedText, swatches) => {
    c.clearRect(0, 0, w, h);
    c.font = LABEL;
    c.fillStyle = 'rgba(255, 255, 255, 0.55)';
    let x = padX;
    for (const ch of 'SEED') {
      c.fillText(ch, x, labelY);
      x += c.measureText(ch).width + 0.18 * 27 * u;
    }
    c.font = SEED;
    c.fillStyle = WHITE;
    c.fillText(seedText, padX, seedTop + seedAsc);
    const sw = contentW / pal.length;
    pal.forEach((col, i) => {
      const p = swatches[i];
      if (p <= 0) return;
      c.fillStyle = col;
      c.fillRect(padX + i * sw, swatchY, Math.ceil(sw), swatchH * p);
    });
  };
  paint(rest.getContext('2d'), seed, pal.map(() => 1));
  const live = canvas(w, h);

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} t
   * @param {{ appearAt: number, beat: number, exitAt?: number, jolt?: { x: number, y: number } }} o
   *   `exitAt`: when it has wiped off (it starts OUT before); none, it stays.
   */
  function draw(ctx, t, { appearAt, beat, exitAt = Infinity, jolt = { x: 0, y: 0 } }) {
    if (t < appearAt || t > exitAt) return;
    const e = t - appearAt;
    const wipe = ease(e / wipeOf(beat));
    // The seed decodes left to right, each character cycling (on whole frames, so the export is
    // deterministic) until it locks; the swatches step on after it.
    const lockAt = i => 0.18 + i * 0.06;
    const swatchAt = i => 0.3 + i * 0.05;
    const settled = e > lockAt(seed.length) + 0.05 && e > swatchAt(pal.length) + 0.3;
    let content = rest;
    if (!settled) {
      const step = Math.floor(t * 30);
      const text = [...seed].map((ch, i) => (e >= lockAt(i) ? ch : SCRAMBLE[(step * 7 + i * 13) % SCRAMBLE.length])).join('');
      paint(live.getContext('2d'), text, pal.map((_, i) => ease((e - swatchAt(i)) / 0.3)));
      content = live;
    }
    b.text = content;
    const exit = Number.isFinite(exitAt) ? easeIn(clamp01((t - (exitAt - OUT)) / OUT)) : 0;
    drawBlock(ctx, b, { wipe, slide: ease((e - 0.06) / 0.5), exit, ox: jolt.x * 0.6, oy: jolt.y * 0.6 }, u);
  }
  function busy(t, { appearAt, exitAt = Infinity }) {
    return (t >= appearAt && t <= appearAt + 0.3 + pal.length * 0.05 + 0.5) || (t >= exitAt - OUT - 0.02 && t <= exitAt);
  }
  return {
    draw,
    busy,
    height: h,
    setTop(y) {
      b.y = Math.round(y);
    }
  };
}

// Titles the ad builder gives a design that has no name of its own.
const UNNAMED = new Set(['', 'untitled', 'studio design', 'shared design']);

/**
 * A design's display name for the ticker: "ThermalQuark-0a66" -> "THERMAL QUARK-0A66" (the
 * generated name's words, then its four-digit tag). Null for a design with no name of its own.
 * @param {string | null | undefined} title
 */
export function tickerName(title) {
  const raw = (title ?? '').trim();
  if (UNNAMED.has(raw.toLowerCase())) return null;
  const tag = raw.match(/-[0-9a-f]{4}$/i)?.[0] ?? '';
  const name = raw
    .slice(0, raw.length - tag.length)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toUpperCase();
  return name ? name + tag.toUpperCase() : null;
}

// How fast the name slides, in px per second at a 1080-wide frame's scale. It ran at 70 until
// 2026-12-20, when a whole name almost never got past; Aaron picked this, the fastest of four tried.
const TICKER_SPEED = 420;

/**
 * The chosen design's name as a background element (Aaron, 2026-12-19): very large outline
 * capitals running up the frame's right edge, read bottom to top and partly off the frame, sliding
 * slowly down and repeating without end. It is revealed top to bottom when the design is chosen.
 * One period of the text is stroked ONCE into a sprite and tiled, so nothing is stroked per frame.
 * @param {{ width: number, height: number, name: string, unit?: number }} o
 */
export async function createNameTicker({ width, height, name, unit = width / 1080 }) {
  const u = unit;
  const size = 420 * u;
  const font = `900 ${size}px Exo`;
  await document.fonts.load(font);
  const text = `${name} `;
  const g = canvas(1, 1).getContext('2d');
  g.font = font;
  const track = 0.02 * size;
  let period = 0;
  for (const ch of text) period += g.measureText(ch).width + track;
  const capH = g.measureText('H').actualBoundingBoxAscent;
  const line = 3 * u;
  const pad = Math.ceil(line * 2);
  const sprite = canvas(Math.ceil(period) + 2 * pad, Math.ceil(capH) + 2 * pad);
  const s = sprite.getContext('2d');
  s.font = font;
  s.lineJoin = 'round';
  s.lineWidth = line;
  s.strokeStyle = WHITE;
  let x = pad;
  for (const ch of text) {
    s.strokeText(ch, x, pad + capH);
    x += s.measureText(ch).width + track;
  }
  // The baseline sits a little past the right edge, so the letters run partly off the frame.
  const baseX = width + 0.15 * capH;
  // Where the name's first letter stands when it appears: the bottom of the frame, or at 9:16 of its
  // 4:5 crop, so the name is read from its start.
  const from = (height > 1.5 * width ? 0.148 : 0) * height;
  const HIDE = 0.6;
  const ALPHA = 0.5;

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} t
   * @param {{ appearAt: number, hideAt?: number, jolt?: { x: number, y: number } }} o
   *   `hideAt`: when it has wiped away (top to bottom, over the HIDE seconds before); none, it stays.
   */
  function draw(ctx, t, { appearAt, hideAt = Infinity, jolt = { x: 0, y: 0 } }) {
    if (t < appearAt || t >= hideAt) return;
    const reveal = ease((t - appearAt) / 0.9);
    const hide = Number.isFinite(hideAt) ? easeIn(clamp01((t - (hideAt - HIDE)) / HIDE)) : 0;
    if (reveal <= 0 || hide >= 1) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, height * hide, width, height * (reveal - hide));
    ctx.clip();
    ctx.globalAlpha = ALPHA;
    ctx.translate(baseX + jolt.x * 0.3, height + jolt.y * 0.3);
    ctx.rotate(-Math.PI / 2);
    // Text space: x runs up the frame from its bottom edge. Sliding down = x decreasing.
    const off = ((((t - appearAt) * TICKER_SPEED * u - from) % period) + period) % period;
    for (let k = 0; k * period - off < height + period; k++) {
      ctx.drawImage(sprite, k * period - off - pad, -capH - pad);
    }
    ctx.restore();
  }
  return { draw };
}

/**
 * The Flight mode's text (Aaron, 2026-12-19): the design's DNA block in the top-left corner and its
 * name sliding up the right edge, over a looping flight. Both wipe on at the start of the loop and
 * off at its end, so where Instagram repeats the loop the text bookends it rather than jumping.
 * @param {{ width: number, height: number, seed: string, palette: string[], title?: string | null, seconds: number }} o
 */
export async function createFlightText({ width, height, seed, palette, title = null, seconds }) {
  const tall = height > 1.5 * width;
  const unit = tall ? width / 1080 : Math.min(width / 1080, height / 1350);
  const dna = await createDnaBlock({
    width,
    seed,
    palette,
    unit,
    left: tall ? 65 * unit : 0.05 * width,
    top: (tall ? FEED_CROP.top : 0.05) * height
  });
  const name = tickerName(title);
  const ticker = name ? await createNameTicker({ width, height, name, unit }) : null;
  const beat = 0.5;
  return {
    /** @param {CanvasRenderingContext2D} ctx @param {number} t seconds into the loop */
    draw(ctx, t) {
      ticker?.draw(ctx, t, { appearAt: 0.05, hideAt: seconds });
      dna.draw(ctx, t, { appearAt: 0.35, exitAt: seconds - 0.05, beat });
    }
  };
}
