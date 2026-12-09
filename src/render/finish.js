// The FINISH: one last gradient pass over the whole finished piece, built from the design's own
// palette. It replaced the old overlay layer in v16 (2026-12-08).
//
// Why the overlay had to go: it picked any of eight blends at any opacity from 0 to 100%, so about
// one palette design in sixty got a NORMAL blend above 60% -- a second copy of the background
// painted over everything. A friend's saved design came out as a flat pale rainbow that way, with
// its lattice and stars buried (QuantumCaustic-3f54: normal blend at 93%). It started in 2020 as a
// hue recolour that could never cover anything, became fully random three days later, and from
// June 2026 also took the user's own palette, so at high opacity it was literally the background
// again. Every finish here has its strength held inside a range that cannot bury the piece.
//
// The kinds (see FINISHES / FINISH_WEIGHTS in designSettings.js for how often each is picked):
//   partial   hue blend at 40-70%, the palette shifted one step: hues move, the original shows through
//   tint      soft light, overlay, hue or color at 25-50%: the gentle one
//   saturate  saturation blend at 50-80% from the palette at full saturation: more vivid, most on pale pieces
//   recolour  hue blend at 85-100%, the palette reversed: the dramatic one
// No kind brings in a colour the palette does not have (Aaron: recolouring someone's chosen
// palette with other colours would be "a betrayal"). On an Auto design the palette is the one
// the generator rolled.
//
// Everything comes from side streams (`${seed}-finish-look`), never the shared rng, so a finish
// moves no other layer. Directions are fractions of the canvas, so a mockup and its print agree.
import tinycolor from 'tinycolor2';
import { makeRng } from './prng';

const TINT_BLENDS = ['soft-light', 'overlay', 'hue', 'color'];

// Steps between each pair of palette colours. A hue or color blend takes only the HUE of the
// gradient, and a straight RGB blend between two distant colours passes through grey, which has
// no hue -- that made a hard seam across the piece in the first trial. Stepping round the colour
// wheel instead never reaches grey. Four steps keep every step under 45 degrees of hue, and keep
// a six-colour palette within the 3D flight's 24 gradient stops.
export const FINISH_STEPS = 4;

// The palette as evenly spaced gradient stops, interpolated round the colour wheel (shorter arc).
// The list is FINISH_STEPS * n long and the last colour repeats to its end, so that
// LinearGradient's stop-at-i/length placement puts colour i at exactly i/n, as it always has.
//
// `hueOnly` is for a HUE blend, which keeps nothing of the gradient but its hue. A grey stop has
// no hue to give, so there it glides from the colour before it to the colour after it instead
// (2026-12-08, Aaron: a hard line across the Chromaforge palette's recolour). Without that, the
// stops either side of a grey kept their own neighbour's hue right up to it and the hue switched
// in one pixel AT the grey: white between green and blue turned everything on one side green and
// on the other blue, ~110 degrees apart. Only the hue blend shows that jump -- a color blend takes
// the gradient's saturation too, which is zero at the grey, and the RGB blends see the colour
// itself -- so the other kinds keep the grey as it is. A palette with no grey is unchanged.
export function wheelStops(colors, { hueOnly = false } = {}) {
  const raw = colors.map(c => tinycolor(c).toHsl());
  const hsl = hueOnly ? hueThroughGreys(raw) : raw;
  const n = colors.length;
  const out = [];
  for (let j = 0; j < FINISH_STEPS * n; j++) {
    const i = Math.floor(j / FINISH_STEPS);
    if (i >= n - 1) {
      out.push(hsl[n - 1] === raw[n - 1] ? tinycolor(colors[n - 1]).toHexString() : tinycolor(hsl[n - 1]).toHexString());
      continue;
    }
    const t = (j % FINISH_STEPS) / FINISH_STEPS;
    const a = hsl[i];
    const b = hsl[i + 1];
    // A grey has no hue of its own (tinycolor says 0, red): take its neighbour's, or a step from
    // a grey to a blue would detour through magenta.
    const ha = isGrey(a) ? b.h : a.h;
    const hb = isGrey(b) ? a.h : b.h;
    out.push(tinycolor({ h: (ha + hueStep(ha, hb) * t + 360) % 360, s: a.s + (b.s - a.s) * t, l: a.l + (b.l - a.l) * t }).toHexString());
  }
  return out;
}

const isGrey = c => c.s < 0.05;

// The shorter way round the wheel from a to b, in degrees (-180..180).
function hueStep(a, b) {
  let d = b - a;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

// For a hue blend: each grey stop becomes a full colour whose hue sits on the way from the nearest
// coloured stop before it to the nearest one after (spread evenly over a run of greys); at an end
// of the palette it takes its one coloured neighbour's hue. Saturation and lightness are irrelevant
// to a hue blend, so they are set where the hex value carries the hue exactly. A palette that is
// all grey has no hue anywhere and is returned as it is.
function hueThroughGreys(hsl) {
  const coloured = hsl.map((c, i) => (isGrey(c) ? -1 : i)).filter(i => i >= 0);
  if (coloured.length === 0 || coloured.length === hsl.length) return hsl;
  return hsl.map((c, i) => {
    if (!isGrey(c)) return c;
    const before = coloured.filter(k => k < i).pop();
    const after = coloured.find(k => k > i);
    let h;
    if (before === undefined) h = hsl[after].h;
    else if (after === undefined) h = hsl[before].h;
    else h = hsl[before].h + hueStep(hsl[before].h, hsl[after].h) * ((i - before) / (after - before));
    return { h: (h + 360) % 360, s: 1, l: 0.5 };
  });
}

const lerp = (r, lo, hi) => lo + (hi - lo) * r();

// The finish's config: { kind, blend, alpha, gradient }, where `gradient` has the shape
// LinearGradient (and the 3D flight's gradient pass) already draws.
export function generateFinish(seed, kind, palette, width, height) {
  const r = makeRng(`${seed}-finish-look`);
  let blend;
  let alpha;
  let colors;
  if (kind === 'partial') {
    blend = 'hue';
    alpha = lerp(r, 0.4, 0.7);
    colors = palette.slice(1).concat(palette[0]);
  } else if (kind === 'tint') {
    blend = TINT_BLENDS[Math.floor(r() * TINT_BLENDS.length)];
    alpha = lerp(r, 0.25, 0.5);
    colors = palette.slice();
  } else if (kind === 'saturate') {
    blend = 'saturation';
    alpha = lerp(r, 0.5, 0.8);
    colors = palette.map(c => tinycolor(c).saturate(100).toHexString());
  } else if (kind === 'recolour') {
    blend = 'hue';
    alpha = lerp(r, 0.85, 1);
    colors = palette.slice().reverse();
  } else {
    return null;
  }
  // Across or down the canvas, as GenerateLinearGradient picks its own direction.
  const gradientDirection =
    r() > 0.5
      ? { x1: 0, y1: r() * height, x2: width, y2: r() * height }
      : { x1: r() * width, y1: 0, x2: r() * width, y2: height };
  return { kind, blend, alpha, gradient: { width, height, gradientDirection, colors: wheelStops(colors, { hueOnly: blend === 'hue' }) } };
}
