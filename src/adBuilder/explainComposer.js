import { generateArtwork } from '../render/generateArtwork';
import renderArtwork from '../render/renderArtwork';
import { nebulaLook, starLook } from '../render/shuffleDesign';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { makeRng } from '../render/prng';
import { drawStarSprite } from '../render/starSprite';
import { NEBULA_PIXELS_LITE } from '../render/nebula';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { AD_FPS, SCENE_DURATION, LOCKUP_BAND, FEED_CROP, adLayout } from './adTimeline';
import { createFlightLoop } from './feedPost';
import { createLockup } from './lockup';
import { createExplainShirt } from './explainShirt';
import { createCaptions } from './captions';
import { createBlockCaptions, createBlockLockup, createDnaBlock, createNameTicker, tickerName } from './blockType';
import { createRippleLens } from './rippleLens';

// The explainer Reel ("How it works"), 2026-10-26: Aaron's friends were seeing the Reels and not
// realising they could make art themselves. Three sections on the music, no UI:
//   Tap   -- a fingertip taps, and each new piece BURSTS out of the tap point under a wave of glass
//            (rippleLens.js), punching in while the old one recedes. The taps quicken onto the
//            chosen design.
//   Keep  -- one more tap sends a gentler wave through the piece, and the camera pulls back: it was
//            one card in a wall of them, whose columns slide past each other.
//   Wear  -- a tap on the card; the wall falls away onto the design's own 3D flight (at constant
//            speed, no ramp), the garment rises in, and the card SLAMS into its chest --
//            shockwave through the flight and the garment, sparks and a camera shake on the impact
//            -- then the garment turns once to show the print on its back.
// Then the brand lockup.
//
// It is built as MOTION, not slides (Aaron, same day: "more motion graphics and less powerpoint
// presentation"): one camera that never stops (drift, punches on the taps, the pull-back, shake on
// impact), and every change of section a physical move rather than a cross-fade.
//
// Every frame is a pure function of time, like adComposer, so the preview and the export cannot
// disagree. The tapped pieces and the wall are FRESH designs at the studio's defaults for new
// work, so what the video shows a tap giving you is what a tap gives you. The kept one is the
// chosen design.

const TAP_BARS = 2;
const KEEP_BARS = 1;
// The wall holds one beat past its bar before Wear takes it away (Aaron, 2026-10-27: it left
// before it could be looked at). So Wear, and everything after, sits a beat off the bar line.
const KEEP_EXTRA_BEATS = 1;
const WEAR_BARS = 3;
// The beats the Tap section's taps land on; the last one lands the chosen design. They QUICKEN,
// like a wheel slowing onto a number: the first piece holds for 3 beats so "tap, then art" reads,
// the next for 2, then 1, and the chosen one holds into Keep.
const TAP_BEATS = [0, 3, 5, 6];
const TAPPED_FRESH = TAP_BEATS.length - 1;
// Where each caption changes, in beats. Changed only on section lines, the first caption held 8
// beats and the next two 4 each -- at 90bpm "Keep the ones you love." stood still for about a
// second before leaving (Aaron, 2026-10-26: "the second goes away as soon as it animates in").
// Now each holds 6 (the second 7, with the wall's extra beat): the second arrives as the chosen design lands (the last tap), so it is read
// before the keep tap it describes, and the lockup waits half a bar longer, landing as the
// garment finishes its turn.
const KEEP_CAPTION_BEAT = TAP_BEATS[TAPPED_FRESH];
const LOCKUP_BEATS_INTO_WEAR = 6;
// How long the last block caption waits at 9:16, so the finger has lifted (see fingerAlpha).
const WEAR_CAPTION_WAIT = 0.45;
// More fresh pieces for the wall. They are only ever seen small, so they render small, with the
// decorative nebula. Enough of them that the wall (35 cards, 4 of them the tapped pieces) barely
// repeats: with 8, its 20 outer cards drew from 8 and the same piece often sat side by side.
const WALL_EXTRAS = 26;
const WALL_SCALE = 0.4;
// The camera's zoom once it has pulled back to the wall: a card's size as a share of the frame.
const PULLED_ZOOM = 0.28;
// The wall's columns: the kept one and two either side. Seven rows, so the sliding columns never
// run out of cards at the top or bottom of the pulled-back view, at the slowest tempo.
const WALL_COLS = [-2, -1, 0, 1, 2];
const WALL_ROWS = [-3, -2, -1, 0, 1, 2, 3];

// Motion blur, as a camera shutter makes it: each frame is the average of several moments spread
// across its exposure, so only what moves blurs, and by exactly how fast it moves. The open time
// as a fraction of a frame: light is film's 180 degree shutter, heavy a full 360.
// Where each garment's silhouette sits in its square render box, as fractions of the box from its
// centre (top negative), measured on real renders facing front: the tee's hem is almost at the box's
// bottom edge. Used to centre what is SEEN, not the box, in the 4:5 and 1:1 layouts.
const GARMENT_EXTENT = { tee: { top: -0.441, bottom: 0.497 }, hoodie: { top: -0.43, bottom: 0.468 } };

export const MOTION_BLUR = [
  ['off', 'Off'],
  ['light', 'Light'],
  ['heavy', 'Heavy']
];
const SHUTTER = { off: 0, light: 0.5, heavy: 1 };

// How long a tap's wave is in charge: from the tap until the new piece has settled, or the next tap.
const TAP_WAVE = 0.7;
// How long it takes to cross the frame.
const TAP_WAVE_CROSS = 0.55;
// A wave's progress across the frame: fast at first, easing as it goes.
const waveReach = x => 1 - (1 - Math.min(1, Math.max(0, x))) ** 1.6;
// The keep tap's wave through the kept piece, and the impact's through the flight behind the garment.
const KEEP_WAVE = 0.9;
const KEEP_WAVE_STRENGTH = 0.55;
const HIT_WAVE = 0.75;

// One caption per section; the key word is set heavier, in the wordmark's lime. The three key
// words tell the story on their own: make, keep, wear. The first line says YOU make it, which is
// the point of the whole Reel ("Tap. New art." read as two fragments and left that out -- Aaron,
// 2026-10-26).
export const EXPLAIN_CAPTIONS = [
  [{ text: 'Tap' }, { text: 'to' }, { text: 'make', key: true }, { text: 'art.' }],
  [{ text: 'Keep', key: true }, { text: 'the' }, { text: 'ones' }, { text: 'you' }, { text: 'love.' }],
  [{ text: 'Then' }, { text: 'wear', key: true }, { text: 'it.' }]
];

/** @param {number} tempo */
export function explainTimeline(tempo) {
  const beat = 60 / tempo;
  const bar = 4 * beat;
  const keep = TAP_BARS * bar;
  const wear = keep + KEEP_BARS * bar + KEEP_EXTRA_BEATS * beat;
  const total = wear + WEAR_BARS * bar;
  const taps = TAP_BEATS.map(b => b * beat);
  // The card hits the garment two beats into Wear -- but never sooner than the garment can rise
  // into place, at a fast tempo.
  const impact = wear + Math.max(2 * beat, 0.85);
  return {
    beat,
    bar,
    taps,
    keep,
    wear,
    impact,
    total,
    segments: [
      { label: 'Tap', start: 0, end: keep },
      { label: 'Keep', start: keep, end: wear },
      { label: 'Wear', start: wear, end: total }
    ]
  };
}

// How the Blocks style stacks the 9:16 frame inside its feed crop (FEED_CROP, adTimeline.js), so
// nothing covers anything else (Aaron, 2026-12-20): Tap and Keep have the caption at the top and
// the tap, then the kept card, under it; Wear has the garment at the top and its caption, then the
// lockup, along the bottom.
// The tap point and the kept card's centre, as a fraction of the height.
const STAGE_Y = 0.645;
// The gap between the garment's hem and the lockup.
const LOCKUP_GAP = 0.018;

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a, b, f) => a + (b - a) * f;
const easeInOut = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = x => 1 - (1 - x) ** 3;
const easeIn = x => x * x * x;
const easeOutBack = (x, s = 1.6) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;
const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
const nextTask = () => new Promise(r => setTimeout(r, 0));

/**
 * Blur a canvas in place, then saturate and brighten it -- what ctx.filter's blur/saturate/
 * brightness do, written out because Safari ignores ctx.filter: there the hovering card's glow was
 * a hard-edged gradient rectangle (Aaron, 2026-10-27). Three box blurs approximate a gaussian, on
 * premultiplied colour so transparent edges do not darken. Run once per composer, never per frame.
 */
function blurCanvas(c, radius, { saturate = 1, brightness = 1 } = {}) {
  const w = c.width;
  const h = c.height;
  const r = Math.max(1, Math.round(radius / 1.7));
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;
  let a = new Float32Array(n * 4);
  let b = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const al = d[i * 4 + 3] / 255;
    a[i * 4] = d[i * 4] * al;
    a[i * 4 + 1] = d[i * 4 + 1] * al;
    a[i * 4 + 2] = d[i * 4 + 2] * al;
    a[i * 4 + 3] = d[i * 4 + 3];
  }
  // One box pass along rows (step 1) or columns (step w), edges clamped.
  const pass = (src, dst, len, lines, step, lineStep) => {
    const norm = 1 / (2 * r + 1);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      for (let ch = 0; ch < 4; ch++) {
        const at = i => (base + Math.min(len - 1, Math.max(0, i)) * step) * 4 + ch;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += src[at(i)];
        for (let i = 0; i < len; i++) {
          dst[(base + i * step) * 4 + ch] = sum * norm;
          sum += src[at(i + r + 1)] - src[at(i - r)];
        }
      }
    }
  };
  for (let p = 0; p < 3; p++) {
    pass(a, b, w, h, 1, w);
    pass(b, a, h, w, w, 1);
  }
  for (let i = 0; i < n; i++) {
    const al = a[i * 4 + 3];
    if (al <= 0) {
      d[i * 4 + 3] = 0;
      continue;
    }
    const k = 255 / al;
    const R = a[i * 4] * k;
    const G = a[i * 4 + 1] * k;
    const B = a[i * 4 + 2] * k;
    const L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    d[i * 4] = (L + (R - L) * saturate) * brightness;
    d[i * 4 + 1] = (L + (G - L) * saturate) * brightness;
    d[i * 4 + 2] = (L + (B - L) * saturate) * brightness;
    d[i * 4 + 3] = al;
  }
  ctx.putImageData(img, 0, 0);
}

// The geometry styles the studio offers, in the order the Explainer takes them. Every part of it
// shows all of them (Aaron, 2026-11-20: "it should probably build artworks from all geometry
// types"), but Lattice comes round twice, matching Random's weights (GEOMETRY_STYLE_WEIGHTS: 40%
// Lattice, 20% each other): taken evenly, three pieces in four were the newer styles (Aaron,
// 2026-12-08: the explainer seemed to "weight more towards the newer styles").
const GEOMETRY_STYLES = ['lattice', 'mosaic', 'lattice', 'flower', 'golden'];

// The studio's defaults in one style: what a tap gives you with only Style changed. `present`
// pins the geometry layer on: the studio's odds leave about one design in ten without one, which
// on the site is part of the range but in an ad about the geometry is a wasted beat. Stating it
// overrides the coin without moving anything else in the design (see designSettings).
const tapSettings = style => ({ geometry: { ...STUDIO_DEFAULT_GEOMETRY_SETTINGS, style, present: true } });
const firstTurn = key => Math.floor(makeRng(key)() * GEOMETRY_STYLES.length);

/**
 * The fresh designs for this ad: the tapped ones, then the wall's. `salt` reshuffles them.
 * The tapped pieces are what a tap gives you, so they stay at the studio's defaults, taking the
 * styles in turn from a per-ad starting point so a run of taps shows every one. The wall is a
 * collection someone has kept, made with every setting the studio has, so its pieces vary the
 * palette and the geometry -- at the defaults alone, a wall of them read as one look repeated.
 */
function freshDesigns(design, salt) {
  const first = firstTurn(`${design.seed}-${salt}-styles`);
  return Array.from({ length: TAPPED_FRESH + WALL_EXTRAS }, (_, k) => {
    const seed = `${design.seed}-${salt}-${k}`;
    const style = GEOMETRY_STYLES[(first + k) % GEOMETRY_STYLES.length];
    if (k < TAPPED_FRESH) return { seed, colors: [], settings: tapSettings(style) };
    return { seed, ...wallStyle(makeRng(`${seed}-style`), style) };
  });
}

/**
 * A varied palette and geometry for one wall card, from its own stream. `style` comes from the
 * caller, which takes the styles in turn: picked at random, one could all but miss a whole wall.
 */
export function wallStyle(rng, style) {
  const pick = a => a[Math.floor(rng() * a.length)];
  // About half keep the generator's own palette; the rest take a curated one, in a shuffled order
  // (the stops' order is the gradient's), sometimes only part of it.
  let colors = [];
  if (rng() < 0.5) {
    const preset = pick(PALETTE_PRESETS).colors.slice();
    for (let i = preset.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [preset[i], preset[j]] = [preset[j], preset[i]];
    }
    colors = preset.slice(0, Math.max(2, preset.length - Math.floor(rng() * 3)));
  }
  // Every style the studio has (in turn, see above), loose or symmetric, small to overflowing; sometimes the pinned
  // hexagon. These are the lattice model's controls (the studio's default model since 2026-11-20):
  // Symmetry is `coherence`, Shapes `density`, Scale the scaleMin..scaleMax range. The classic
  // model's Size and Spread do nothing there, so varying them left the wall one look repeated.
  const symmetric = rng() < 0.45;
  const hex = rng() < 0.25;
  const scaleMin = 0.1 + 0.5 * rng();
  const geometry = {
    ...STUDIO_DEFAULT_GEOMETRY_SETTINGS,
    style,
    present: true,
    coherence: symmetric ? 0.5 + 0.5 * rng() : 0.3 * rng(),
    scaleMin,
    scaleMax: Math.min(1, scaleMin + 0.15 + 0.5 * rng()),
    density: 0.55 + 0.45 * rng(),
    ...(hex ? { pointsMin: 6, pointsMax: 6 } : {}),
    // The stars and the nebula too, drawn last so a saved ad's wall keeps its palettes and figures.
    ...(rng() < 0.6 ? starLook(rng) : null),
    ...(rng() < 0.5 ? nebulaLook(rng) : null)
  };
  return { colors, settings: { geometry } };
}

/**
 * @param {{ design: { seed: string, colors?: string[], settings?: any }, title?: string | null, width: number, height: number, salt?: number, garment?: 'tee' | 'hoodie', blurSamples?: number, exact?: boolean, quality?: any }} o
 *   `blurSamples`: moments averaged per frame when motion blur is on -- fewer for the live preview,
 *   more for the file, where the fastest move (a tap's burst) shows steps at 10.
 *   `exact`: the flight's exact path, for the file (see adComposer); the preview runs its cache.
 */
export async function createExplainComposer({
  design,
  title = null, // the design's name, for the Blocks style's name ticker
  width,
  height,
  salt = 0,
  garment = 'tee',
  blurSamples = 16,
  exact = true,
  quality = null // the flight's (flightQuality.js's sceneQuality), for the file
}) {
  const k = width / 1080;
  // The frame's layout (see adLayout): a 9:16 frame keeps its garment where it was before sizes,
  // with the text centred over it (see textTop). On the others the text (captions, then the
  // lockup) and the garment are placed to suit the frame:
  //   landscape -- the text in the left column, the garment standing in the right
  //   4:5, 1:1  -- the text at the top, the garment centred in the space left under it
  // Tap and Keep fill the frame at every size; only Wear's garment and the text move.
  const tall = height / width > 1.5;
  const frame = adLayout(width, height);
  // Off 9:16 the garment's SILHOUETTE (not its square render box) is centred in the room it has,
  // as large as fits with clear space around it (Aaron, 2026-12-05: at 4:5 it sat on the bottom
  // edge with its hem and shadow cut, 1:1 was cramped under the text, and 16:9 ran edge to edge).
  //   4:5, 1:1  -- between the text band (plus a gap) and a bottom margin, at most 0.9 of the width
  //   landscape -- the right column, 0.76 of the height, a little above centre to leave its shadow room
  const square = !tall && !frame.landscape;
  const silhouette = GARMENT_EXTENT[garment] ?? GARMENT_EXTENT.tee;
  const roomTop = frame.landscape
    ? 0.11 * height
    : 0.05 * height + LOCKUP_BAND * 1920 * frame.unit + 0.06 * height;
  const roomBottom = frame.landscape ? 0.87 * height : 0.92 * height;
  const shirtSize = Math.round(
    tall
      ? 0.9 * width
      : Math.min(
          square ? 0.9 * width : frame.product.x1 - frame.product.x0,
          (roomBottom - roomTop) / (silhouette.bottom - silhouette.top)
        )
  );
  const SHIRT_X = frame.landscape ? (frame.product.x0 + frame.product.x1) / 2 : width / 2;
  const SHIRT_Y = tall
    ? 0.5 * height
    : (roomTop + roomBottom) / 2 - ((silhouette.top + silhouette.bottom) / 2) * shirtSize;
  // 9:16 centres the text block in the frame (0.088 is the lockup band's height), over the garment:
  // Instagram's home feed shows a Reel cropped to about the middle 66% of its height, with the
  // account name laid over the top of that, so the text that used to sit at the top was cut off
  // there (Aaron, 2026-12-11). The middle is the one place every view shows. Tried and dropped the
  // same day: the text just under the feed's name line with the garment smaller or lower, and a
  // shadow that darkened over bright art (it read as a grimy smudge round the letters).
  const textTop = tall ? (0.5 - 0.044) * height : frame.landscape ? 0.5 * height - 76 * frame.unit * 1.12 : 0.05 * height;
  const lockupTop = tall ? (0.5 - 0.05) * height : frame.landscape ? frame.lockup.top : 0.05 * height;
  const fresh = freshDesigns(design, salt);
  // arts: the three tapped pieces, the chosen design (KEPT), then the wall's extras (small).
  const all = [...fresh.slice(0, TAPPED_FRESH), design, ...fresh.slice(TAPPED_FRESH)];
  const KEPT = TAPPED_FRESH;
  const arts = [];
  for (let i = 0; i < all.length; i++) {
    const d = all[i];
    const small = i > KEPT;
    const s = small ? WALL_SCALE : 1;
    const w = Math.round(width * s);
    const h = Math.round(height * s);
    const ctx = small ? { nebulaPixels: NEBULA_PIXELS_LITE } : {};
    arts.push(renderArtwork(generateArtwork(d.seed, w, h, d.colors || [], d.settings ?? null, ctx)));
    await nextTask();
  }
  const palettes = all.map(d => resolveDesignPalette(d));
  // On screen at the very first frame, so the Reel opens on art rather than black: the first tap
  // bursts the first piece out over it, the way every later tap replaces the one before -- and
  // the way the studio itself works, which always has a piece up when you first tap (Aaron,
  // 2026-10-27). A fresh piece at the studio's defaults, like the tapped ones.
  const opener = renderArtwork(
    generateArtwork(`${design.seed}-${salt}-open`, width, height, [], tapSettings(GEOMETRY_STYLES[firstTurn(`${design.seed}-${salt}-open-style`)]))
  );

  // Behind everything once the wall appears: the kept piece, blurred and dimmed.
  const backdrop = canvas(width, height);
  {
    // Blurred at a quarter size (a blur this wide loses nothing to it) and scaled back up.
    const q = 4;
    const small = canvas(width / q, height / q);
    const over = (80 * k) / q;
    small.getContext('2d').drawImage(arts[KEPT], -over, -over, small.width + 2 * over, small.height + 2 * over);
    blurCanvas(small, (36 * k) / q, { saturate: 1.2, brightness: 0.42 });
    const b = backdrop.getContext('2d');
    b.imageSmoothingQuality = 'high';
    b.drawImage(small, 0, 0, width, height);
  }

  // The wave of glass under the taps and hits.
  const lens = createRippleLens({ width, height, unit: k });
  lens.setImages([opener, ...arts.slice(0, KEPT + 1)]);

  // The garment is imagery, not text, so it is not held to the safe zone: it fills the middle of
  // the frame and its hem runs on into the lower zone, still well clear of Instagram's caption row.
  // (Sized with the frame's layout, above.)
  const shirt = await createExplainShirt({ design, size: shirtSize, garment });
  // One draw now, mid-effect, so its shaders compile while the composer builds rather than on the
  // first frame of Wear (a 100ms hitch in playback).
  shirt.draw(0.1, { strikeAt: 0, landAt: 0.05, land: 0.5, rise: 0.05, yaw: 0 });
  const lockup = await createLockup({
    width,
    height,
    palette: palettes[KEPT],
    ...(tall ? {} : { unit: frame.unit, cx: frame.lockup.cx })
  });
  // Behind the garment in Wear: the kept design's own flight, at constant speed.
  const flight = await createFlightLoop(design, width, height, {
    exact,
    seconds: SCENE_DURATION,
    ramp: false,
    quality
  });
  // How far into its loop the flight is when Wear begins: past the opening, already under way.
  const FLIGHT_FROM = 2;
  // Dimmed under the garment, so the print on it stands off the same colours behind it.
  const FLIGHT_DIM = 0.35;

  // The dot grid the homepage's ripple runs through.
  const ringDots = canvas(width, height);
  {
    const c = ringDots.getContext('2d');
    c.fillStyle = '#fff';
    const step = 30 * k;
    for (let y = step / 2; y < height; y += step)
      for (let x = step / 2; x < width; x += step) {
        c.beginPath();
        c.arc(x, y, 3.2 * k, 0, Math.PI * 2);
        c.fill();
      }
  }
  const scratch = canvas(width, height);

  // The card's halo while it hovers over the garment: a soft glow in the kept design's own
  // colours, drawn once here at the card's hover size and scaled with it, so no blur runs per
  // frame. Without it the card read as a flat rectangle pasted over the shirt (Aaron, 2026-10-27).
  // Where the hovering card's twinkles land, as fractions of its half-size: corners and edges.
  const TWINKLES = [
    [0.92, -0.9],
    [-1, -0.35],
    [-0.88, 0.95],
    [1, 0.4]
  ];
  const HALO_W = 0.24 * width;
  const HALO_H = 0.24 * height;
  const HALO_PAD = 0.14 * width;
  const halo = canvas(HALO_W + 2 * HALO_PAD, HALO_H + 2 * HALO_PAD);
  {
    const c = halo.getContext('2d');
    const stops = palettes[KEPT];
    const g = c.createLinearGradient(HALO_PAD, HALO_PAD, HALO_PAD + HALO_W, HALO_PAD + HALO_H);
    stops.forEach((col, i) => g.addColorStop(stops.length > 1 ? i / (stops.length - 1) : 0, col));
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(HALO_PAD, HALO_PAD, HALO_W, HALO_H, 0.05 * width * 0.24);
    c.fill();
    blurCanvas(halo, HALO_PAD / 2.6, { saturate: 1.4 });
  }

  // ── The wall: cards the size of the frame, in world space, the kept one at the origin ──
  const GAP = 0.09 * width;
  const wallRng = makeRng(`${design.seed}-${salt}-wall`);
  const wall = [];
  for (const c of WALL_COLS)
    for (const r of WALL_ROWS) {
      let art = null;
      if (c === 0 && r === 0) art = KEPT;
      else if (Math.abs(c) + Math.abs(r) === 1) art = [0, 1, 2, KEPT + 1][wall.filter(w => w.near).length];
      wall.push({ c, r, art, near: Math.abs(c) + Math.abs(r) === 1 });
    }
  // The rest from the extras. The columns slide past each other, so any card can end up beside
  // any card in the next column: a piece is never used twice in one column or in two neighbouring
  // ones, and the least used piece goes first, so with this many extras a repeat is rare and
  // always at least a column apart.
  const uses = new Array(arts.length).fill(0);
  for (const card of wall) if (card.art !== null) uses[card.art]++;
  for (const card of wall) {
    if (card.art !== null) continue;
    const taken = new Set(wall.filter(w => w.art !== null && Math.abs(w.c - card.c) <= 1).map(w => w.art));
    let best = [];
    for (let a = KEPT + 1; a < arts.length; a++) {
      if (taken.has(a)) continue;
      if (!best.length || uses[a] < uses[best[0]]) best = [a];
      else if (uses[a] === uses[best[0]]) best.push(a);
    }
    card.art = best[Math.floor(wallRng() * best.length)];
    uses[card.art]++;
  }
  const CARD_R = 0.05 * width;
  // Columns slide past each other once the wall is showing: alternate directions, the kept column
  // still. World units per second.
  const columnDrift = c => (c === 0 ? 0 : (c % 2 ? 1 : -1) * 0.22 * height * (1 + 0.15 * Math.abs(c)));

  const CENTRE = { x: 0.5 * width, y: 0.5 * height };
  // Where the fingertip taps, and where the pulled-back wall centres the kept card.
  // With Blocks both are one point clear of the caption stack -- under it, or in a landscape frame
  // in the garment's column beside it -- so the finger never has to travel and no block covers it
  // or the card (see STAGE_Y).
  const stageOf = blocks => {
    const finger =
      blocks && frame.landscape
        ? { x: SHIRT_X, y: 0.5 * height }
        : { x: 0.5 * width, y: (blocks ? STAGE_Y : 0.6) * height };
    // Where that falls on a full-frame piece, under the camera's usual overscan, for the wave to
    // start from: the wave is drawn on the piece, and the camera then moves the piece.
    const tapOnArt = [CENTRE.x + (finger.x - CENTRE.x) / 1.06, CENTRE.y + (finger.y - CENTRE.y) / 1.06];
    return {
      finger,
      card: blocks ? finger : CENTRE,
      tapOnArt,
      // Far enough past the furthest corner that the whole wave has left when it ends.
      waveReach:
        Math.hypot(Math.max(tapOnArt[0], width - tapOnArt[0]), Math.max(tapOnArt[1], height - tapOnArt[1])) + 0.45 * width
    };
  };
  const STAGES = { line: stageOf(false), blocks: stageOf(true) };
  const SHAKE_ROOM = 36 * k;
  let liveAt = -Infinity;
  // The chest, where the card lands: a tenth of the garment's size above its centre.
  const CHEST_Y = SHIRT_Y - (tall ? 0.05 * height : 0.0988 * shirtSize);
  // The card's size on the chest, as a share of the frame: 0.24 of a 9:16 frame, the same share of
  // the garment on the others.
  const CARD_ON_CHEST = tall ? 0.24 : (0.24 * shirtSize * 1080) / (972 * width);

  // A rounded rect path starting at the top centre and running clockwise, returning its length.
  // Written out rather than ctx.roundRect, whose starting point differs between engines -- with a
  // dash traced along it, the gap at the end of the trace landed partway down one side in Safari
  // (Aaron, 2026-10-26), and its length has to be known exactly for the trace to close.
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    return 2 * (w + h) - (8 - 2 * Math.PI) * r;
  }

  function drawCard(ctx, img, x, y, w, h, r, alpha = 1) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.clip();
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
  }

  // The homepage's loading ripple: a coloured ring running outward through the dot grid.
  const RIPPLE = 1.4;
  function drawRipple(ctx, t, at, centre, colors) {
    const p = (t - at) / RIPPLE;
    if (p < 0 || p >= 1) return;
    const r = easeOut(p) * Math.hypot(width, height) * 0.8;
    const s = scratch.getContext('2d');
    s.globalCompositeOperation = 'source-over';
    s.clearRect(0, 0, width, height);
    const outer = r + 50 * k;
    const g = s.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, outer);
    const stop = v => clamp01(v / outer);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(stop(r - 130 * k), 'rgba(0,0,0,0)');
    g.addColorStop(stop(r - 60 * k), colors[0]);
    g.addColorStop(stop(r), colors[1 % colors.length]);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    s.fillStyle = g;
    s.fillRect(0, 0, width, height);
    s.globalCompositeOperation = 'destination-in';
    s.drawImage(ringDots, 0, 0);
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(scratch, 0, 0);
    ctx.restore();
  }

  // A fingertip, the way a screen recording shows touches: it presses on each tap.
  // Solid enough, and ringed dark outside the white, to be followed over any artwork, white included.
  function drawFinger(ctx, t, pos, taps, alpha) {
    if (alpha <= 0) return;
    // Sized to the type in a landscape frame, where the width would make it huge.
    const fk = frame.landscape ? 1.2 * frame.unit : k;
    let press = 0;
    for (const at of taps) {
      const d = t - at;
      if (d > -0.08 && d < 0.22) press = Math.max(press, d < 0 ? 1 + d / 0.08 : 1 - d / 0.22);
    }
    const r = 56 * fk * (1 - 0.18 * press);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r + 6 * fk, 0, Math.PI * 2);
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 26 * fk;
    ctx.lineWidth = 5 * fk;
    ctx.strokeStyle = 'rgba(18,15,26,0.6)';
    ctx.stroke();
    ctx.shadowColor = 'transparent';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${0.45 + 0.4 * press})`;
    ctx.fill();
    ctx.lineWidth = 7 * fk;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }

  // Camera shake: each hit kicks it, decaying fast. Two incommensurate sines per axis, so it reads
  // as a jolt rather than a wobble.
  function shake(t, hits) {
    let x = 0;
    let y = 0;
    for (const [at, amp] of hits) {
      const d = t - at;
      if (d < 0 || d > 0.5) continue;
      const a = amp * Math.exp(-d / 0.12);
      x += a * Math.sin(d * 97 + at);
      y += a * Math.cos(d * 83 + at * 1.7);
    }
    return { x, y };
  }

  // The captions sit one at a time where the lockup lands last: mid-frame at 9:16, at the top off it.
  const captions = await createCaptions({
    width,
    height,
    top: textTop,
    ...(tall
      ? {}
      : frame.landscape
        ? {
            // Centred on the lockup's column and as wide as that centre allows, in slightly smaller
            // type: at the lockup's own size "Keep the ones you love." left "love." on a line alone.
            unit: 0.9 * frame.unit,
            cx: frame.lockup.cx,
            maxWidth: 2 * (frame.lockup.cx - 0.025 * width)
          }
        : { unit: frame.unit, cx: frame.lockup.cx, maxWidth: 0.84 * width }),
    items: EXPLAIN_CAPTIONS.map((words, i) => ({
      words,
      palette: palettes[i === 0 ? 0 : KEPT]
    }))
  });

  // The Blocks style (blockType.js): each caption as a stair of colour blocks in the KEPT design's
  // palette -- one palette for the whole film, the piece the film is about. Consecutive plain words
  // make one small line; the key word is the big block. At 9:16 the stack takes the top of the feed
  // crop for Tap and Keep and the bottom of it for Wear (see STAGE_Y); off 9:16 it takes the line
  // captions' place, centred on the lockup's column.
  const blockItems = EXPLAIN_CAPTIONS.map((words, i) => {
    const lines = [];
    for (const w of words) {
      if (w.key) lines.push({ text: w.text, big: true });
      else if (lines.length && !lines.at(-1).big) lines.at(-1).text += ` ${w.text}`;
      else lines.push({ text: w.text });
    }
    if (!tall) return { lines, top: textTop };
    return i === 2 ? { lines, bottom: FEED_CROP.bottom * height } : { lines, top: FEED_CROP.top * height };
  });
  const blockUnit = tall ? k : frame.unit;
  const blockCaptions = await createBlockCaptions({
    width,
    height,
    items: blockItems,
    palette: palettes[KEPT],
    unit: blockUnit,
    ...(tall ? {} : { cx: frame.lockup.cx })
  });
  const blockLockup = await createBlockLockup({
    width,
    palette: palettes[KEPT],
    verbs: EXPLAIN_CAPTIONS.map(words => words.find(w => w.key)?.text ?? '').filter(Boolean),
    unit: blockUnit,
    ...(tall ? { bottom: FEED_CROP.bottom * height } : { top: lockupTop }),
    ...(tall ? {} : { cx: frame.lockup.cx })
  });
  // The kept design's name, giant outline capitals sliding down the right edge, once it is chosen.
  // A design with no name of its own (a studio or shared one) has none.
  const name = tickerName(title);
  const nameTicker = name ? await createNameTicker({ width, height, name, unit: blockUnit }) : null;
  // The kept design's DNA (its seed and palette), from just after it is chosen until the wall
  // leaves (over the garment it could only ever cover it): in the space left of the kept card, its
  // bottom on the card's, or top right in a landscape frame.
  const dnaBlock = await createDnaBlock({
    width,
    seed: design.seed,
    palette: palettes[KEPT],
    ...(!frame.landscape
      ? { unit: 0.6 * blockUnit, left: tall ? 65 * k : 0.05 * width, top: 0 }
      : { unit: blockUnit, right: width - 0.05 * width, top: 0.05 * height })
  });
  if (!frame.landscape) dnaBlock.setTop((STAGE_Y + PULLED_ZOOM / 2) * height - dnaBlock.height);
  // The block captions and lockup run deeper than the line captions the garment's room was measured
  // for, so with Blocks at 4:5 and 1:1 the garment shrinks (its hem held where it was) to start a
  // small gap under the deepest of them: WEAR's stack or the lockup.
  // At 9:16 the garment's collar comes up to the top of the feed crop.
  const blockFit = (() => {
    if (tall) return { s: 1, y: FEED_CROP.top * height - silhouette.top * shirtSize };
    if (!square) return { s: 1, y: SHIRT_Y };
    const below = Math.max(blockCaptions.bottoms[2], lockupTop + blockLockup.height) + 0.03 * height;
    const top = SHIRT_Y + silhouette.top * shirtSize;
    const bottom = SHIRT_Y + silhouette.bottom * shirtSize;
    if (below <= top) return { s: 1, y: SHIRT_Y };
    const fs = (bottom - below) / (bottom - top);
    return { s: fs, y: bottom - fs * silhouette.bottom * shirtSize };
  })();

  // At 9:16 it then steps back for the lockup: as large as fits between the same line and the
  // lockup's top.
  const lockupFit = (() => {
    const top = FEED_CROP.top * height;
    const fs = Math.min(
      1,
      (blockLockup.top - LOCKUP_GAP * height - top) / ((silhouette.bottom - silhouette.top) * shirtSize)
    );
    return { s: fs, y: top - fs * silhouette.top * shirtSize };
  })();

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} t
   * @param {{ timeline: ReturnType<typeof explainTimeline>, overlay: { text: string, show: boolean }, explain?: { captionStyle?: string, motionBlur?: string } }} o
   */
  function drawFrame(ctx, t, { timeline: tl, overlay, explain }) {
    const { beat, taps, keep, wear, impact } = tl;
    const blocks = explain?.captionStyle === 'blocks';
    const stage = blocks ? STAGES.blocks : STAGES.line;
    // The garment's place this frame (see blockFit), and its chest with it.
    const fit = blocks ? blockFit : { s: 1, y: SHIRT_Y };
    const chestY = fit.y + fit.s * (CHEST_Y - SHIRT_Y);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    const hits = [...taps.map(a => [a, 7 * k]), [keep, 5 * k], [wear, 5 * k], [impact, 26 * k]];
    const jolt = shake(t, hits);

    // The camera: a slow drift and turn throughout, a punch-in on every tap, the pull-back in
    // Keep. `zoom` 1 shows exactly one card (the frame); the base overscans a little so the turn
    // never shows a corner.
    let punch = 0;
    for (const at of [...taps, keep]) if (t >= at) punch = 0.05 * Math.exp(-(t - at) / 0.16);
    const drift = 1.06 + 0.03 * Math.sin(t * 0.7);
    const pull = easeInOut(clamp01((t - keep - 0.12) / 1.0));
    const zoom = lerp(drift + punch, PULLED_ZOOM + 0.02 - 0.02 * clamp01((t - keep - 1.12) / 2), pull);
    const turn = lerp(0.012 * Math.sin(t * 0.9), 0, clamp01((t - keep) / 1.2)) - 0.05 * Math.sin(pull * Math.PI);
    const camera = ctx2 => {
      ctx2.translate(lerp(CENTRE.x, stage.card.x, pull) + jolt.x, lerp(CENTRE.y, stage.card.y, pull) + jolt.y);
      ctx2.rotate(turn);
      ctx2.scale(zoom, zoom);
    };

    if (t >= wear) {
      // Wear's background: the design's flight, coming up as the wall falls away in front of it.
      // Copied out of WebGL in the same task it is drawn.
      const u = t - wear;
      flight.draw(FLIGHT_FROM + u);
      const hit = t - impact;
      // The impact's shockwave rolls out from the chest through the flight behind the garment. The
      // preview uploads the flight once per frame rather than per moment: copying it between WebGL
      // contexts is slow in Safari, and the flight barely moves within one exposure.
      const inWave = hit >= 0 && hit < HIT_WAVE;
      const reuseLive = inWave && !exact && Math.abs(t - liveAt) < 1 / AD_FPS;
      if (inWave && !reuseLive) liveAt = t;
      const behind = inWave
        ? lens.draw({
            live: flight.canvas,
            reuseLive,
            centre: [SHIRT_X, chestY],
            radius: waveReach(hit / HIT_WAVE) * stage.waveReach,
            strength: 1 - hit / HIT_WAVE,
            tint: palettes[KEPT]
          })
        : flight.canvas;
      ctx.save();
      ctx.globalAlpha = clamp01(u / 0.4);
      // A little larger than the frame, so the camera's shake never shows its edge.
      ctx.drawImage(
        behind,
        jolt.x - SHAKE_ROOM,
        jolt.y - SHAKE_ROOM,
        width + 2 * SHAKE_ROOM,
        height + 2 * SHAKE_ROOM
      );
      ctx.globalAlpha *= FLIGHT_DIM;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    if (t < keep) {
      // ── Tap: each piece bursts out of the tap, under a wave of glass, over the one before ──
      let i = 0;
      for (let j = 0; j < taps.length; j++) if (t >= taps[j]) i = j;
      const since = t - taps[i];
      const gap = (i + 1 < taps.length ? taps[i + 1] : keep) - taps[i];
      // Quick out of the tap, but long enough to see the glass: at the iris's old pace it crossed
      // the frame in three frames.
      const open = waveReach(since / Math.min(TAP_WAVE_CROSS, gap * 0.85));
      // The new piece opens under the wave while the outgoing one (before the first tap, the
      // opener) recedes and darkens ahead of it.
      const piece =
        since < Math.min(TAP_WAVE, gap)
          ? lens.draw({
              from: i > 0 ? arts[i - 1] : opener,
              to: arts[i],
              centre: stage.tapOnArt,
              radius: open * stage.waveReach,
              // A wave leaving the frame has nothing left to bend; it eases off as it goes.
              strength: Math.min(1, since / 0.04 + 0.2) * (1 - open ** 4),
              fromScale: 1 - 0.08 * open,
              toZoom: lerp(1.18, 1, easeOut(clamp01(since / TAP_WAVE))),
              fromLight: 1 - 0.5 * open,
              tint: palettes[i]
            })
          : arts[i];
      ctx.save();
      camera(ctx);
      ctx.drawImage(piece, -width / 2, -height / 2, width, height);
      ctx.restore();
    } else if (t < wear || t < wear + 0.6) {
      // ── Keep: pull back from the piece to the wall it is one card of ──
      const u = t - keep;
      const fall = clamp01((t - wear) / 0.5); // in Wear, the wall drops away behind the card
      ctx.save();
      ctx.globalAlpha = clamp01(pull * 1.5) * (1 - fall);
      ctx.drawImage(backdrop, 0, 0);
      ctx.restore();
      ctx.save();
      camera(ctx);
      const zFall = 1 - 0.45 * easeIn(fall);
      ctx.scale(zFall, zFall);
      const slide = Math.max(0, u - 0.12);
      for (const card of wall) {
        if (card.c === 0 && card.r === 0) continue;
        const x = card.c * (width + GAP) - width / 2;
        const y = card.r * (height + GAP) - height / 2 + columnDrift(card.c) * slide * pull;
        drawCard(ctx, arts[card.art], x, y, width, height, CARD_R, clamp01(pull * 4) * (1 - fall));
      }
      if (t < wear) {
        // The keep tap's wave runs through the piece as the camera starts to leave it.
        const kept =
          u >= 0 && u < KEEP_WAVE
            ? lens.draw({
                from: arts[KEPT],
                to: arts[KEPT],
                centre: stage.tapOnArt,
                radius: waveReach(u / KEEP_WAVE) * stage.waveReach,
                strength: KEEP_WAVE_STRENGTH * (1 - u / KEEP_WAVE),
                tint: palettes[KEPT]
              })
            : arts[KEPT];
        drawCard(ctx, kept, -width / 2, -height / 2, width, height, CARD_R * pull);
        // Saved: a lime outline traces round the kept card, starting at the tap.
        const trace = easeInOut(clamp01((u - 0.05) / 0.6));
        if (trace > 0) {
          ctx.save();
          ctx.lineWidth = (7 * k) / zoom;
          ctx.strokeStyle = '#d1ff1a';
          ctx.shadowColor = '#d1ff1a';
          ctx.shadowBlur = 30 * k;
          const pad = (10 * k) / zoom;
          const perim = roundRectPath(
            ctx,
            -width / 2 - pad,
            -height / 2 - pad,
            width + 2 * pad,
            height + 2 * pad,
            CARD_R * pull + pad
          );
          // Traced as a dash growing to the path's exact length, then a plain closed stroke.
          if (trace < 1) ctx.setLineDash([perim * trace, perim]);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // Behind the garment, the card and the text: the kept design's name (Blocks only).
    if (blocks && nameTicker) nameTicker.draw(ctx, t, { appearAt: KEEP_CAPTION_BEAT * beat, jolt });

    // ── Wear ──
    if (t >= wear) {
      const u = t - wear;
      // The garment rises in from below, white, overshoots and settles; at the impact it takes
      // the print with the hero's shockwave and sparks; then it turns once to show the back.
      const rise = easeOutBack(clamp01((u - 0.1) / 0.6), 1.2);
      const spinStart = impact + 0.45;
      const spin = easeInOut(clamp01((t - spinStart) / Math.max(1.2, 3 * beat)));
      const settle = clamp01((t - spinStart - Math.max(1.2, 3 * beat)) / 0.8);
      const yaw =
        spin * Math.PI * 2 +
        0.3 * Math.sin((2 * Math.PI * (t - spinStart)) / (2 * tl.bar)) * settle -
        0.12 * (1 - clamp01((t - impact) / 0.3)) * (t < impact ? 1 : 0);
      const c = shirt.draw(t, {
        strikeAt: impact,
        landAt: impact + 0.06,
        land: 0.35,
        rise: 0.06,
        yaw
      });
      const side = c.width;
      // A squash on the impact, sprung back.
      const sq = t >= impact ? 0.06 * Math.exp(-(t - impact) / 0.12) * Math.cos((t - impact) * 30) : 0;
      // With the Blocks lockup at 9:16 the garment steps back to make room for it.
      const back =
        tall && blocks && overlay.show ? easeInOut(clamp01((t - (wear + LOCKUP_BEATS_INTO_WEAR * beat) + 0.35) / 0.7)) : 0;
      const gs = lerp(fit.s, lockupFit.s, back);
      const gy = lerp(fit.y, lockupFit.y, back) + (1 - rise) * 0.75 * height;
      ctx.save();
      ctx.translate(SHIRT_X + jolt.x, gy + jolt.y);
      ctx.scale((1 + sq) * gs, (1 - sq) * gs);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 60 * k;
      ctx.shadowOffsetY = 36 * k;
      ctx.drawImage(c, -side / 2, -side / 2, side, side);
      ctx.restore();

      // The card: it leaves the wall at the size the camera left it, hovers over the chest, winds
      // up and slams in.
      if (t < impact) {
        const z0 = zoom;
        const hover = easeInOut(clamp01(u / 0.5));
        const wind = clamp01((t - (impact - 0.32)) / 0.14);
        const slam = easeIn(clamp01((t - (impact - 0.18)) / 0.18));
        const scale = lerp(z0, CARD_ON_CHEST * fit.s, hover) * (1 + 0.12 * wind) * lerp(1, 0.35, slam);
        const cy = lerp(lerp(stage.card.y, chestY - 0.03 * height, hover), chestY, slam);
        const tilt = lerp(0, -0.08, hover) * (1 - slam) + 0.02 * Math.sin(u * 5) * hover * (1 - wind);
        const w = width * scale;
        const h = height * scale;
        // It turns in depth while it hovers, like a card held up to the light: horizontal scale
        // by the cosine, and a slight shear so the near edge sits higher. Flat again for the slam.
        const live = hover * (1 - wind);
        const yaw = 0.42 * Math.sin(u * 2.4) * live;
        ctx.save();
        ctx.translate(lerp(stage.card.x, SHIRT_X, hover) + jolt.x, cy + jolt.y);
        ctx.rotate(tilt);
        ctx.save();
        ctx.transform(Math.cos(yaw), 0.14 * Math.sin(yaw), 0, 1, 0, 0);
        // The halo: breathes on the beat, and swells as the card winds up to strike.
        const pulse = 0.5 + 0.5 * Math.cos((2 * Math.PI * u) / beat);
        const haloA = clamp01(hover * (0.7 + 0.3 * pulse) + 0.3 * wind) * (1 - slam);
        if (haloA > 0) {
          const hs = (w / HALO_W) * (1 + 0.06 * pulse * live + 0.25 * wind);
          const hw = halo.width * hs;
          const hh = halo.height * (h / HALO_H) * (1 + 0.06 * pulse * live + 0.25 * wind);
          ctx.save();
          ctx.globalAlpha = haloA;
          ctx.drawImage(halo, -hw / 2, -hh / 2, hw, hh);
          ctx.restore();
        }
        // Its shadow falls on the shirt below and to the side, further the higher it floats, so it
        // reads as lifted off the garment rather than printed on it; it closes in for the slam.
        const lift = live + 0.4 * wind;
        ctx.shadowColor = `rgba(0, 0, 0, ${0.5 + 0.15 * lift})`;
        ctx.shadowBlur = (40 + 30 * lift) * k;
        ctx.shadowOffsetX = 26 * k * lift;
        ctx.shadowOffsetY = (20 + 40 * lift) * k;
        // Cast by a plain shape under the card: drawCard clips, and a clip cuts away the shadow of
        // what is drawn inside it, so the card's own shadow never showed.
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, CARD_R * scale);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        drawCard(ctx, arts[KEPT], -w / 2, -h / 2, w, h, CARD_R * scale);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        // A glint: a band of light across the card that follows its turn, as a reflection would.
        if (live > 0) {
          const g = 0.5 - 1.25 * (yaw / 0.42);
          const shine = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
          const at = x => clamp01(x);
          shine.addColorStop(at(g - 0.13), 'rgba(255,255,255,0)');
          shine.addColorStop(at(g), 'rgba(255,255,255,0.6)');
          shine.addColorStop(at(g + 0.13), 'rgba(255,255,255,0)');
          ctx.save();
          ctx.globalAlpha = live;
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath();
          ctx.roundRect(-w / 2, -h / 2, w, h, CARD_R * scale);
          ctx.clip();
          ctx.fillStyle = shine;
          ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.restore();
        }
        ctx.lineWidth = 6 * k;
        ctx.strokeStyle = '#d1ff1a';
        ctx.globalAlpha = 1 - hover * 0.6;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, CARD_R * scale);
        ctx.stroke();
        ctx.restore();
        // Twinkles on its edges, one after another on the half beat: the artwork's own star.
        // Outside the turn, so they stay round.
        if (live > 0) {
          const cw = (w / 2) * Math.cos(yaw);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          TWINKLES.forEach(([fx, fy], j) => {
            const p = (u - 0.35 - (j * beat) / 2) / 0.6;
            if (p <= 0 || p >= 1) return;
            ctx.globalAlpha = live;
            drawStarSprite(ctx, fx * cw, fy * (h / 2), Math.sin(Math.PI * p) * 0.36 * w);
          });
          ctx.restore();
        }
        ctx.restore();
      }

      // The hit: a white flash ring out of the chest.
      const hitP = (t - impact) / 0.5;
      if (hitP >= 0 && hitP < 1) {
        ctx.save();
        ctx.globalAlpha = (1 - hitP) ** 2;
        ctx.lineWidth = 26 * k * (1 - hitP) + 2 * k;
        ctx.strokeStyle = '#ffffff';
        ctx.shadowColor = palettes[KEPT][0];
        ctx.shadowBlur = 40 * k;
        ctx.beginPath();
        ctx.arc(SHIRT_X + jolt.x, chestY + jolt.y, easeOut(hitP) * (tall ? 0.75 * width : 0.833 * shirtSize * fit.s), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // ── Ripples and the fingertip ──
    taps.forEach((at, i) => drawRipple(ctx, t, at, stage.finger, palettes[i]));
    drawRipple(ctx, t, keep, stage.finger, palettes[KEPT]);
    drawRipple(ctx, t, wear, stage.card, palettes[KEPT]);
    const toCard = easeInOut(clamp01((t - (wear - 0.4)) / 0.35));
    const fingerPos = { x: lerp(stage.finger.x, stage.card.x, toCard), y: lerp(stage.finger.y, stage.card.y, toCard) };
    // With Blocks it lifts sooner, before the garment and the last caption arrive over it.
    const [liftAt, liftFor] = blocks ? [wear + 0.08, 0.18] : [wear + 0.3, 0.3];
    const fingerAlpha = t < liftAt ? clamp01(t / 0.15) : 1 - clamp01((t - liftAt) / liftFor);
    const finger = () => drawFinger(ctx, t, fingerPos, [...taps, keep, wear], fingerAlpha);
    // Under the line captions, over the blocks: a block is solid and would hide it.
    if (!blocks) finger();

    // ── Captions and the lockup ──
    // One line of text at a time: the last caption leaves as the lockup arrives in its place.
    const lockupAt = wear + LOCKUP_BEATS_INTO_WEAR * beat;
    const keepCaption = KEEP_CAPTION_BEAT * beat;
    /** @type {Array<[number, number]>} */
    const spans = [
      [0, keepCaption],
      [keepCaption, wear],
      [wear, overlay.show ? lockupAt : Infinity]
    ];
    if (blocks) {
      // At 9:16 the last caption wipes on where the finger has just tapped, so it waits for the
      // finger to lift.
      if (tall) spans[2][0] = wear + WEAR_CAPTION_WAIT;
      blockCaptions.draw(ctx, t, { beat, spans, jolt, flashAt: impact });
      dnaBlock.draw(ctx, t, { appearAt: keepCaption + 0.55, beat, jolt, exitAt: wear });
      finger();
      if (overlay.show) blockLockup.draw(ctx, t, { appearAt: lockupAt, beat, url: overlay.text });
    } else captions.draw(ctx, t, { style: explain?.captionStyle || 'line', beat, spans });
    if (overlay.show && !blocks) {
      lockup.draw(ctx, t, {
        top: lockupTop,
        appearAt: lockupAt,
        beat,
        cuts: [],
        url: overlay.text
      });
    }
  }

  // A frame with motion blur: `blurSamples` moments across the shutter, centred on `t`, averaged
  // into `accum` (a running mean, so each sample lands with weight 1/n as it arrives).
  const accum = canvas(width, height);
  const sample = canvas(width, height);
  /** Same arguments as drawFrame. */
  function draw(ctx, t, opts) {
    const open = (SHUTTER[opts.explain?.motionBlur ?? 'heavy'] ?? 0) / AD_FPS;
    if (!open || blurSamples < 2) return drawFrame(ctx, t, opts);
    const a = accum.getContext('2d');
    const s = sample.getContext('2d');
    for (let i = 0; i < blurSamples; i++) {
      drawFrame(s, t + ((i + 0.5) / blurSamples - 0.5) * open, opts);
      a.globalAlpha = 1 / (i + 1);
      a.drawImage(sample, 0, 0);
    }
    a.globalAlpha = 1;
    ctx.drawImage(accum, 0, 0);
  }

  return {
    width,
    height,
    draw,
    dispose() {
      shirt.dispose();
      flight.dispose();
      lens.dispose();
      for (const a of [...arts, opener]) {
        a.width = 0;
        a.height = 0;
      }
    }
  };
}
