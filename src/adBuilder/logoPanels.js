import logoUrl from '../assets/images/logo.svg';
import { AD_FPS } from './adTimeline';

// The logo's entrance on the block lockup's tile (2026-12-20, Aaron: "maybe each panel draws in.
// it'll need to be quick"): a light runs round each of its seven panels in turn, clockwise from the
// top, and the panel's colour grows out to meet the line; as the last one closes, one soft
// pulse of light leaves the hexagon, in its own shape, and is gone by the tile's edge. The panels and their gradients are read from logo.svg itself
// and drawn as vectors, so it ends on exactly the logo, and the lockup's ready-made sprite takes over.
// Dropped the same day: panels unfolding, flying in, and spinning out of the middle; a bounce as
// the mark completed ("feels silly"); small comets off its corners; and
// a shockwave that crossed the wordmark and bent it ("even sillier than the bounce").

// The panels are all in place by this long after it starts, in seconds, and the pulse gone by END.
export const LOGO_DRAWN = 0.8;
export const LOGO_END = 1.1;

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeInOut = x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

// The SVG's own frame: a 72 x 81 viewBox, its paths offset by (-5, -5), about this centre.
const VIEW_H = 81;
const CENTRE = [40.5, 45.5];
const INK = 'rgb(30,30,30)';

let loading = null;
/** The panels in the order they are painted: `{ points, stops, from, to, opacity, turn }`. */
function loadPanels() {
  loading ??= (async () => {
    const doc = new DOMParser().parseFromString(await (await fetch(logoUrl)).text(), 'image/svg+xml');
    const panels = [...doc.querySelectorAll('path')].map(path => {
      const n = path.getAttribute('d').match(/-?[\d.]+/g).map(Number);
      const points = [];
      for (let i = 0; i + 1 < n.length; i += 2) points.push([n[i], n[i + 1]]);
      // A path may name its first point again to close.
      const [first, last] = [points[0], points.at(-1)];
      if (points.length > 3 && first[0] === last[0] && first[1] === last[1]) points.pop();
      const style = path.getAttribute('style');
      const g = doc.getElementById(style.match(/url\(#([^)]+)\)/)[1]);
      const [a, b, , , e, f] = g.getAttribute('gradientTransform').match(/-?[\d.]+/g).map(Number);
      const c = [0, 1].map(k => points.reduce((sum, p) => sum + p[k], 0) / points.length);
      return {
        points,
        c,
        from: [e, f],
        to: [a + e, b + f],
        stops: [...g.querySelectorAll('stop')].map(s => [Number(s.getAttribute('offset')), s.getAttribute('stop-color')]),
        opacity: Number(style.match(/(?:^|;)opacity:([\d.]+)/)?.[1] ?? 1),
        turn: 0
      };
    });
    // The order they arrive in: clockwise round the mark from the top.
    const angle = p => (Math.atan2(p.c[0] - CENTRE[0], CENTRE[1] - p.c[1]) + 2 * Math.PI) % (2 * Math.PI);
    [...panels].sort((p, q) => angle(p) - angle(q)).forEach((p, i) => (p.turn = i));
    return panels;
  })();
  return loading;
}

function trace(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function paint(ctx, p, flash) {
  const g = ctx.createLinearGradient(...p.from, ...p.to);
  for (const [at, colour] of p.stops) g.addColorStop(at, colour);
  ctx.globalAlpha = p.opacity;
  ctx.fillStyle = g;
  ctx.fill();
  if (flash > 0) {
    ctx.globalAlpha = flash;
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  ctx.globalAlpha = p.opacity;
  ctx.lineWidth = 1;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

// Each panel arrives this long after the one before it.
const STEP = 0.055;

function drawPanels(ctx, panels, s, line) {
  for (const p of panels) {
    const q = easeInOut(clamp01((s - p.turn * STEP - 0.14) / 0.3));
    if (q <= 0) continue;
    ctx.save();
    ctx.translate(p.c[0], p.c[1]);
    ctx.scale(q, q);
    ctx.translate(-p.c[0], -p.c[1]);
    trace(ctx, p.points);
    paint(ctx, p, 0.6 * (1 - q));
    ctx.restore();
  }
  for (const p of panels) {
    const e = s - p.turn * STEP;
    const q = easeInOut(clamp01(e / 0.3));
    const fade = 1 - clamp01((e - 0.3) / 0.2);
    if (e <= 0 || fade <= 0) continue;
    const len = p.points.reduce((sum, a, i) => {
      const b = p.points[(i + 1) % p.points.length];
      return sum + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }, 0);
    ctx.save();
    trace(ctx, p.points);
    ctx.globalAlpha = fade;
    ctx.setLineDash([len * q, len]);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = line;
    ctx.stroke();
    ctx.restore();
  }
}

// The pulse: from the logo's outline to PULSE_REACH further out, in the SVG's units (the logo is 81
// tall, its corners 40 from the middle, and the tile's edge about 60).
const PULSE_AT = 0.64;
const PULSE_REACH = 24;
const PULSE_LIGHT = 0.3;
const PULSE_SOFT = 5;
const PULSE_BANDS = 14;
const pulseFront = s => 40 + PULSE_REACH * (1 - (1 - clamp01((s - PULSE_AT) / (LOGO_END - PULSE_AT))) ** 2);

// Its motion blur is drawn into it: a soft band as wide as the distance it covers in one frame. The
// ad's own shutter averages only a few moments in the preview, which showed a fast thin line as
// that many separate lines.
function drawPulse(ctx, s, line) {
  const e = (s - PULSE_AT) / (LOGO_END - PULSE_AT);
  if (e <= 0 || e >= 1) return;
  const [r0, r1] = [pulseFront(s - 0.5 / AD_FPS), pulseFront(s + 0.5 / AD_FPS)];
  const spread = PULSE_SOFT + (r1 - r0) / 2;
  const mid = (r0 + r1) / 2;
  const step = (2 * spread) / PULSE_BANDS;
  const light = PULSE_LIGHT * (1 - e) ** 1.5 * clamp01(e * 6);
  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = line;
  // Side by side strokes, brightest in the middle. A hexagon's sides are nearer the middle than its
  // corners, hence the cosine.
  ctx.lineWidth = step * Math.cos(Math.PI / 6);
  for (let i = 0; i < PULSE_BANDS; i++) {
    const at = (2 * (i + 0.5)) / PULSE_BANDS - 1;
    const r = mid + at * spread;
    ctx.globalAlpha = light * (0.5 + 0.5 * Math.cos(Math.PI * at));
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 3;
      ctx.lineTo(CENTRE[0] + Math.cos(a) * r, CENTRE[1] + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The logo's entrance for a mark `size` px tall. `draw(ctx, cx, cy, s)` paints it centred on
 * (cx, cy), `s` seconds in; from LOGO_DRAWN on, only the pulse.
 * @param {number} size @param {string} [line] what its outlines are drawn in: white, or dark on a pale ground
 */
export async function createLogoEntrance(size, line = '#ffffff') {
  const panels = await loadPanels();
  const k = size / VIEW_H;
  return {
    /** @param {CanvasRenderingContext2D} ctx @param {number} cx @param {number} cy @param {number} s */
    draw(ctx, cx, cy, s) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(k, k);
      ctx.translate(-CENTRE[0], -CENTRE[1]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      drawPulse(ctx, s, line);
      if (s < LOGO_DRAWN) drawPanels(ctx, panels, s, line);
      ctx.restore();
    }
  };
}
