// Layered stars (2026-12-10, Aaron): one star built from several layers, each of which
// appears as the star gets nearer. Far off it is a dot. Closer, its diffraction spikes start and
// then lengthen to a maximum; then its halo, then the ripple along the spikes, then the rings.
// Photo is that star; the other styles are the same star with something else for a halo.
//
// WHAT "NEARER" MEANS: `u`, the star's size as a fraction of the piece's element size scale
// (getElementSizeScale, carried on config.look). NEVER pixels. Every product sizes its stars off that
// one scale, so a given star has the same u -- and so the same layers -- in the studio, in a capped
// mockup and in the print file. Thresholds in pixels would show a customer spikes the print does not
// have, the same fault v7 and v14 removed from the density.
//
// A star is drawn in white with per-element alpha and tinted afterwards (StarField), like the
// original star in starSprite.js. Paths and gradients only -- no ctx.filter, no conic gradients --
// because both canvas engines have to agree (see that file's header).

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export const TELESCOPES = ['hubble', 'webb', 'roman'];
export const STAR_STYLES = ['photo', 'chord', 'mirror', 'orbit', 'echo', 'pixel', 'spiro', 'lens'];

// Where each layer starts and where it is fully in, in u. In studio pixels (3840x2160) multiply by
// 2160: the two small tiers top out at u 0.0081 (17px), so every one of those ~5,450 stars is a
// plain dot; the 90 large ones run 0.005 to 0.076 and the 7 largest 0.025 to 0.17.
export const STAR_LOD = {
  spikes: [0.0085, 0.02],
  length: [0.012, 0.12],
  halo: [0.022, 0.05],
  ripple: [0.035, 0.08],
  rings: [0.06, 0.11]
};
export const LAYERS = ['spikes', 'halo', 'ripple', 'rings'];

export const STAR_TUNING = {
  // Longest spike, as a multiple of the star's half-size. Today's fixed one is 1.335.
  length: 3,
  // How soon the layers arrive. 2 = at half the size.
  detail: 1,
  // 0 = smooth spikes, 1 = deeply rippled.
  ripple: 0.8,
  // The EXTRAS -- everything that is not the core, the halo or a spike -- are softer than the star
  // and melt away as they go out from it (Aaron, 2026-12-10: "there's just so much there ... less
  // opaque as they move out from the core"). `extras` is how solid they are by the core, `fade` how
  // much of that is gone at their outer edge.
  extras: 0.8,
  fade: 0.7,
  // How solid the constellation lines are: one even strength, dimmer than the stars, and nothing to
  // do with the extras' fade (Aaron tried them fading from the stars and they stopped working).
  links: 0.2,
  // Layers switched off outright (the lab page's checkboxes).
  off: {}
};

const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

export function starLevels(u, tuning = STAR_TUNING) {
  const v = u * (tuning.detail ?? 1);
  const out = {};
  for (const k of Object.keys(STAR_LOD)) out[k] = smooth(...STAR_LOD[k], v);
  for (const k of LAYERS) if (tuning.off?.[k]) out[k] = 0;
  return out;
}

// ── The telescopes' spikes ────────────────────────────────────────────────────────────────
// Angles in degrees, clockwise on screen. `set` 1 is the pattern's second set, which grows in
// after the first: Webb's short horizontal pair, Roman's other six (measured off a real Roman
// image at 24 degrees round from the first six).
const spread = (n, off) => Array.from({ length: n }, (_, k) => off + (k * 360) / n);
const arms = (list, extra = {}) => list.map(d => ({ a: d * DEG, len: 1, alpha: 1, set: 0, ...extra }));
const LAYOUT = {
  hubble: arms(spread(4, 0)),
  webb: [...arms(spread(6, 30)), ...arms([0, 180], { len: 0.48, alpha: 0.6, set: 1 })],
  roman: [...arms(spread(6, 30)), ...arms(spread(6, 54), { len: 0.82, alpha: 0.85, set: 1 })]
};
// How each telescope's spikes look: half-width at the core and at the tip (of the half-size R), how
// fast the light falls off along the spike, the soft flank either side, and the ripple's strength.
const SPIKE = {
  hubble: { w0: 0.019, w1: 0.007, fall: 1.5, flank: 4.5, flankAlpha: 0.13, ripple: 0.75, alpha: 0.95 },
  webb: { w0: 0.034, w1: 0.006, fall: 1.35, flank: 3.4, flankAlpha: 0.16, ripple: 1, alpha: 0.95 },
  roman: { w0: 0.014, w1: 0.006, fall: 1.4, flank: 3.5, flankAlpha: 0.1, ripple: 0.7, alpha: 0.85 }
};
// A line thinner than this many device pixels is widened to it and dimmed to match.
const MIN_LINE = 1.15;
// A constellation line, as a fraction of the piece's size scale: a hairline, under 2px at 4K.
const LINK_WIDTH = 0.00085;

const white = a => `rgba(255,255,255,${clamp01(a).toFixed(4)})`;
const at = (cx, cy, a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];

// What an extra is drawn with: white at alpha `a`, faded by distance from its star's centre while
// FADE is set (see withFade), plain white otherwise.
let FADE = null;
function fadeAt(r) {
  const t = clamp01((r - FADE.r0) / (FADE.r1 - FADE.r0));
  return FADE.extras * (1 - FADE.fade * Math.pow(t, 0.75));
}
function ink(ctx, a) {
  if (!FADE) return white(a);
  const g = ctx.createRadialGradient(FADE.cx, FADE.cy, 0, FADE.cx, FADE.cy, FADE.r1);
  for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, white(a * fadeAt((i / 10) * FADE.r1)));
  return g;
}
// Runs `draw` with every ink faded from r0 (full) to r1 (faintest) round (cx, cy).
function withFade(cx, cy, r0, r1, tuning, draw) {
  FADE = { cx, cy, r0, r1, extras: tuning.extras, fade: tuning.fade };
  try {
    draw();
  } finally {
    FADE = null;
  }
}

function polygon(ctx, cx, cy, n, r, off) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = at(cx, cy, off + (i * TAU) / n, r);
    if (i) ctx.lineTo(...p);
    else ctx.moveTo(...p);
  }
  ctx.closePath();
}

// Strokes the current path at width w, widened and dimmed at the pixel floor.
function stroke(ctx, w, a) {
  if (a <= 0.004) return;
  const px = Math.max(MIN_LINE, w);
  ctx.lineWidth = px;
  ctx.strokeStyle = ink(ctx, a * Math.max(0.35, Math.min(1, w / px)));
  ctx.stroke();
}

// The core, shared by every style: a dot whose share of the star shrinks as it nears, so a far star
// is all dot and a near one is a point of light with room around it.
function coreFraction(u, tuning) {
  return lerp(0.36, 0.155, smooth(0.006, 0.05, u * (tuning.detail ?? 1)));
}

function core(ctx, cx, cy, R, r) {
  const feather = Math.max(1.2, R * 0.02);
  const out = Math.max(0.6, r) + feather * 0.5;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, out);
  g.addColorStop(0, white(1));
  g.addColorStop(clamp01((out - feather) / out), white(1));
  g.addColorStop(1, white(0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, out, 0, TAU);
  ctx.fill();
}

function glow(ctx, cx, cy, r, a) {
  if (r < 0.75 || a <= 0.004) return;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [t, k] of [[0, 1], [0.2, 0.74], [0.4, 0.48], [0.6, 0.26], [0.8, 0.1], [1, 0]]) g.addColorStop(t, white(a * k));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
}

// One spike from r0 to L along `angle`. The ripple is what a real spike has: the light swells and
// thins at a fixed wavelength all the way out, faint by the core and clear further along. It is almost
// all brightness: swelling the width too reads as a twisted rope on the diagonals (tried).
function spike(ctx, cx, cy, R, angle, r0, L, s, alpha, ripple) {
  if (L <= r0 + 1.5 || alpha <= 0.006) return;
  const waves = ripple > 0.01 ? Math.min(22, (L - r0) / (R * 0.15)) : 0;
  const N = Math.max(16, Math.min(176, Math.round(waves * 8)));
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const fade = Math.pow(1 - t, s.fall);
    // Slightly chirped: the waves lengthen outward.
    const c = waves ? 0.5 + 0.5 * Math.cos(TAU * waves * Math.pow(t, 0.88)) : 1;
    const k = ripple * s.ripple * smooth(0.06, 0.4, t);
    pts.push({ t, a: fade * (1 - 0.8 * k * (1 - c)), w: lerp(s.w0, s.w1, Math.pow(t, 0.6)) * (1 + k * 0.14 * (2 * c - 1)) });
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  const len = L - r0;
  const x = t => r0 + t * len;
  // The soft flank: a wider, fainter, unrippled streak that keeps a rippled spike in one piece.
  const fw = Math.max(0.9, R * s.w0 * s.flank);
  const STEPS = 6;
  const fg = ctx.createLinearGradient(r0, 0, L, 0);
  for (let i = 0; i <= 12; i++) fg.addColorStop(i / 12, white((1.9 * alpha * s.flankAlpha * Math.pow(1 - i / 12, s.fall + 0.4)) / STEPS));
  ctx.fillStyle = fg;
  for (let j = 1; j <= STEPS; j++) {
    const m = j / STEPS;
    ctx.beginPath();
    ctx.moveTo(r0, -fw * m);
    ctx.lineTo(L, 0);
    ctx.lineTo(r0, fw * m);
    ctx.closePath();
    ctx.fill();
  }
  // The streak itself, twice: a wider half-strength body and a bright middle, so its edges are soft.
  for (const [m, strength] of [[1.25, 0.5], [0.6, 0.9]]) {
    const g = ctx.createLinearGradient(r0, 0, L, 0);
    const half = [];
    for (const p of pts) {
      const w = R * p.w * m;
      const h = Math.max(MIN_LINE / 2, w);
      half.push(h);
      g.addColorStop(p.t, white(alpha * s.alpha * strength * p.a * Math.max(0.4, Math.min(1, w / h))));
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(x(p.t), -half[i]) : ctx.moveTo(x(p.t), -half[i])));
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(x(pts[i].t), half[i]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// The halo: a lens ghost. A real one is an out-of-focus picture of the telescope's own mirror, so
// each telescope's is its own mirror: Hubble's round disc (today's halo, unchanged), Webb's
// hexagon of hexagons, Roman's disc with a dark hole through the middle.
function halo(ctx, cx, cy, R, telescope, k, rings, opts) {
  if (k <= 0.004) return;
  const r = R * 0.34;
  const round = opts.roundHalos || telescope === 'hubble';
  const f = Math.max(1.4, R * 0.02);
  if (round || telescope === 'roman') {
    const sw = Math.max(1, R * 0.006);
    const out = r + f;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, out);
    let last = 0;
    const stop = (rad, a) => {
      last = Math.min(1, Math.max(last, rad / out));
      g.addColorStop(last, white(a * k));
    };
    if (!round) {
      // Roman's hole, with its own bright inner rim.
      stop(0, 0.1);
      stop(r * 0.62 - f, 0.14);
      stop(r * 0.62, 0.78);
      stop(r * 0.62 + sw, 0.56);
    } else stop(0, 0.6);
    stop(r - 1.5 * sw - 1, round ? 0.6 : 0.56);
    stop(r - sw / 2, 0.84);
    stop(r + sw / 2, 0.34);
    g.addColorStop(1, white(0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, out, 0, TAU);
    ctx.fill();
    return;
  }
  // Webb: one hexagon, which breaks into the mirror's eighteen as it nears.
  const rr = r * 1.22;
  polygon(ctx, cx, cy, 6, rr, 30 * DEG);
  ctx.fillStyle = white(0.56 * k * (1 - rings));
  ctx.fill();
  stroke(ctx, R * 0.008, 0.7 * k * (1 - rings));
  if (rings > 0.01) {
    const cell = rr / 4.4;
    for (const h of honeycomb(2)) {
      polygon(ctx, cx + h.x * cell, cy + h.y * cell, 6, cell * 0.95, h.off);
      ctx.fillStyle = white(0.56 * k * rings);
      ctx.fill();
      stroke(ctx, R * 0.007, 0.75 * k * rings);
    }
  }
}

// Webb's mirror: two rings of hexagons round an empty centre, in units of one cell's radius.
function honeycomb(depth) {
  const out = [];
  for (let q = -depth; q <= depth; q++)
    for (let s = -depth; s <= depth; s++) {
      const t = -q - s;
      const ring = Math.max(Math.abs(q), Math.abs(s), Math.abs(t));
      if (!ring || ring > depth) continue;
      const x = Math.sqrt(3) * (q + s / 2);
      const y = 1.5 * s;
      // Turned to the real mirror's attitude: segments flat side up, in columns of 3, 4, 4, 4, 3.
      out.push({
        x: x * Math.cos(Math.PI / 6) - y * Math.sin(Math.PI / 6),
        y: x * Math.sin(Math.PI / 6) + y * Math.cos(Math.PI / 6),
        ring,
        off: 0
      });
    }
  return out;
}

// Fine rings round the halo, the same ripple seen head on. Webb's are hexagons.
function rings(ctx, cx, cy, R, telescope, k, strength, opts) {
  if (k <= 0.004) return;
  for (let i = 0; i < 4; i++) {
    const r = R * (0.45 + i * 0.115 + i * i * 0.012);
    const a = k * (0.34 - i * 0.075) * lerp(0.5, 1, strength);
    if (telescope === 'webb' && !opts.roundHalos) polygon(ctx, cx, cy, 6, r * 1.16, 30 * DEG);
    else {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
    }
    stroke(ctx, R * 0.007, a);
  }
}

// What every style is made on: the light round the star, and its telescope's spikes.
function aura(ctx, cx, cy, R, lv) {
  glow(ctx, cx, cy, R * lerp(0.8, 0.95, lv.halo), 0.34 * lerp(0.6, 1, lv.spikes));
}
function beams(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const s = SPIKE[telescope];
  const r0 = R * coreFraction(u, tuning) * 0.5;
  // The second set waits for the halo, so a small Roman star is six spikes and a near one twelve.
  const full = R * lerp(0.75, tuning.length, lv.length);
  for (const arm of LAYOUT[telescope]) {
    const on = arm.set ? lv.halo : 1;
    const L = full * arm.len * lerp(0.35, 1, lv.spikes) * lerp(0.4, 1, on);
    spike(ctx, cx, cy, R, arm.a, r0, L, s, arm.alpha * lv.spikes * on, lv.ripple * tuning.ripple);
  }
}

// PHOTO, the style the others are measured against.
function photo(ctx, cx, cy, R, telescope, lv, tuning, opts) {
  halo(ctx, cx, cy, R, telescope, lv.halo, lv.rings, opts);
  withFade(cx, cy, R * 0.34, R * 1.1, tuning, () => rings(ctx, cx, cy, R, telescope, lv.rings, tuning.ripple, opts));
}


// ── The other styles ──────────────────────────────────────────────────────────────────────
// Each is PHOTO'S OWN STAR -- its glow, its spikes, its core -- with something else where the halo and
// rings would be (2026-12-31, Aaron: Photo "perfect as is", the rest "a bit too silly to fit the style of
// the site"). They had flat hairline spikes, no glow, and extras as strong far out as close in, and on
// real art they read as icons: Lens a radar target, Echo a wifi signal, Orbit an atom, Mirror a camera
// badge, Pixel a game sprite. A new style starts from aura() and beams() and changes only what is between.
// Tried and dropped: crystal (Aaron: "silly ... some element on an old map"), contour (snowflakes on real
// art), spectrum (wind turbines); in the 2026-12-31 round, bars across the spikes (a TV antenna) and open
// petals (a doily). Below the spikes threshold every one of them is the same dot.

const sorted = layout => layout.slice().sort((p, q) => p.a - q.a);
// The spikes a style is built on, in order round the star: all twelve of Roman's, and Webb's six without
// its short pair. stepTo is the angle from one to the next.
const mains = telescope => sorted(LAYOUT[telescope].filter(x => !x.set || telescope === 'roman'));
const stepTo = (list, j) => ((list[(j + 1) % list.length].a - list[j].a + TAU) % TAU) || TAU;

// A number in [0, 1) that is this star's own, the same at every render size.
const own = (seed, k) => {
  const v = Math.sin(((seed || 0) + 1) * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

// For a fill with a falloff of its own: what the Effects and Fade out sliders do to it `t` of the way out,
// against what they do at their defaults (where it is 1, and the numbers below are as they were judged).
function kept(t, tuning) {
  const left = s => s.extras * (1 - s.fade * Math.pow(t, 0.75));
  return left(tuning) / left(STAR_TUNING);
}

// Strokes the current path, its strength running through `stops` ([[t, alpha], ...]) from p to q.
function lit(ctx, p, q, w, stops) {
  const px = Math.max(MIN_LINE, w);
  const dim = Math.max(0.35, Math.min(1, w / px));
  const g = ctx.createLinearGradient(...p, ...q);
  for (const [t, a] of stops) g.addColorStop(t, white(a * dim));
  ctx.lineWidth = px;
  ctx.strokeStyle = g;
  ctx.stroke();
}

// An arc of light: brightest in its middle, gone at its ends. `half` up to about 80 degrees.
function softArc(ctx, cx, cy, r, mid, half, w, a) {
  if (a <= 0.004 || half * r < 0.6) return;
  const k = a * fadeAt(r);
  ctx.beginPath();
  ctx.arc(cx, cy, r, mid - half, mid + half);
  lit(ctx, at(cx, cy, mid - half, r), at(cx, cy, mid + half, r), w, [
    [0, 0],
    [0.12, k * 0.12],
    [0.3, k * 0.6],
    [0.5, k],
    [0.7, k * 0.6],
    [0.88, k * 0.12],
    [1, 0]
  ]);
}

// An arc that is `fat` across its middle and comes to a point at each end.
function crescent(ctx, cx, cy, r, mid, half, fat, a) {
  if (a <= 0.01) return;
  const f = Math.max(MIN_LINE, fat);
  const side = (q, way) => at(cx, cy, mid + (q / 16) * half, r + way * f * 0.5 * Math.cos((q / 16) * (Math.PI / 2)));
  ctx.beginPath();
  for (let q = -16; q <= 16; q++) ctx.lineTo(...side(q, 1));
  for (let q = 16; q >= -16; q--) ctx.lineTo(...side(q, -1));
  ctx.closePath();
  ctx.fillStyle = white(a * fadeAt(r) * Math.min(1, fat / f));
  ctx.fill();
}

// CHORD: straight chords strung from each spike to the next, as the lattice and the vectorclash mark are
// made of straight lines. Their edge curves in, so it is a star and never a polygon (or, on Webb, the
// hexagram that joining every second tip makes). Twice the chords with each step nearer.
function chord(ctx, cx, cy, R, u, telescope, lv) {
  const list = mains(telescope);
  const L = R * lerp(0.6, 1.7, lv.spikes);
  const M = 8;
  list.forEach((arm, j) => {
    const next = list[(j + 1) % list.length];
    for (let k = 1; k < M; k++) {
      const on = 0.9 * (k % 4 === 0 ? lv.spikes : k % 2 === 0 ? lv.halo : lv.ripple);
      if (on <= 0.009) continue;
      const r0 = (L * k) / M;
      const r1 = (L * (M - k)) / M;
      const p = at(cx, cy, arm.a, r0);
      const q = at(cx, cy, next.a, r1);
      // Brightest where it leaves a spike.
      const s0 = on * fadeAt(r0);
      const s1 = on * fadeAt(r1);
      ctx.beginPath();
      ctx.moveTo(...p);
      ctx.lineTo(...q);
      lit(ctx, p, q, R * 0.013, [[0, s0], [0.5, (s0 + s1) * 0.24], [1, s1]]);
    }
  });
}

// MIRROR: the star out of focus, which is a picture of the mirror that saw it. Hubble's disc, Webb's
// eighteen hexagons, Roman's disc with its hole: soft glass, clearing outward to a fine rim. As wide as
// Photo's halo while the star is small, opening out as it nears.
function mirror(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const out = R * (lerp(0.3, 0.36, lv.spikes) + 0.14 * lv.halo + 0.16 * lv.ripple + 0.16 * lv.rings);
  const on = lv.spikes * lerp(0.6, 1, lv.halo);
  if (telescope === 'webb') {
    // One ring of six, then the outer twelve. Each is lit from the star's side.
    const cell = (out * 1.08) / 4.3;
    for (const h of honeycomb(2)) {
      const d = Math.hypot(h.x, h.y);
      const k = on * (h.ring === 2 ? lv.halo : 1) * fadeAt(d * cell);
      if (k <= 0.004) continue;
      const end = way => [cx + (h.x + (way * h.x) / d) * cell, cy + (h.y + (way * h.y) / d) * cell];
      const g = ctx.createLinearGradient(...end(-1), ...end(1));
      g.addColorStop(0, white(0.72 * k));
      g.addColorStop(1, white(0.2 * k));
      polygon(ctx, cx + h.x * cell, cy + h.y * cell, 6, cell * 0.91, h.off);
      ctx.fillStyle = g;
      ctx.fill();
    }
    return;
  }
  const roman = telescope === 'roman';
  const hole = roman ? 0.44 : 0.02;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, out + 1);
  for (const [t, a] of [
    [0, roman ? 0.1 : 0.62],
    [hole, roman ? 0.14 : 0.6],
    [hole + 0.02, 0.58],
    [0.6, 0.34],
    [0.9, 0.15],
    [0.96, 0.17],
    [0.985, 0.42],
    [1, 0]
  ])
    g.addColorStop(t, white(a * on * kept(t, tuning)));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, out + 1, 0, TAU);
  ctx.fill();
  // The fine rings in an out-of-focus star.
  [0.9, 0.79, 0.66, 0.52].forEach((share, i) => {
    ctx.beginPath();
    ctx.arc(cx, cy, out * share, 0, TAU);
    stroke(ctx, R * 0.007, (0.5 - i * 0.06) * lv.ripple);
  });
}

// ORBIT: points of light going round, each leaving a trail as in a long exposure. More of them as it
// nears, each star's at angles of its own.
function orbit(ctx, cx, cy, R, u, telescope, lv, tuning, opts) {
  const TURN = 0.72 * TAU;
  const PARTS = 8;
  [lv.spikes, lv.halo, lv.ripple, lv.ripple, lv.rings].forEach((k, i) => {
    if (k <= 0.01) return;
    const r = R * (0.38 + i * 0.22 + i * i * 0.018);
    const head = (own(opts.seed, 0) + i * 0.382 + 0.1 * own(opts.seed, i + 3)) * TAU;
    const a = k * fadeAt(r) * 1.1;
    // No canvas here has a gradient that goes round, so the trail is short arcs, each fading into the next.
    const back = j => head - (TURN * j) / PARTS;
    const left = j => a * Math.pow(1 - j / PARTS, 1.5);
    for (let j = 0; j < PARTS; j++) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, back(j + 1), back(j));
      lit(ctx, at(cx, cy, back(j), r), at(cx, cy, back(j + 1), r), R * 0.02, [[0, left(j)], [1, left(j + 1)]]);
    }
    const p = at(cx, cy, head, r);
    glow(ctx, ...p, R * 0.08, 0.55 * a);
    ctx.fillStyle = white(a * 1.1);
    ctx.beginPath();
    ctx.arc(...p, Math.max(0.6, R * 0.022), 0, TAU);
    ctx.fill();
  });
}

// ECHO: wavefronts leaving the star, each brightest where it crosses a spike and gone between them. More
// of them, further apart, the nearer it is.
function echo(ctx, cx, cy, R, u, telescope, lv) {
  const list = mains(telescope);
  const n = list.length;
  [lv.spikes, lv.halo, lv.halo, lv.ripple, lv.ripple, lv.rings, lv.rings, lv.rings].forEach((k, i) => {
    const r = R * (0.32 + i * 0.13 + i * i * 0.014);
    list.forEach((arm, j) => {
      const half = Math.min(stepTo(list, j), stepTo(list, (j + n - 1) % n)) * 0.56;
      softArc(ctx, cx, cy, r, arm.a, half, R * lerp(0.022, 0.012, i / 7), k * lerp(1.15, 0.75, i / 7));
    });
  });
}

// PIXEL: the halo coming apart into blocks as it goes out -- the blocks the site makes a piece with. Few and
// large on a small star, or they are grit.
function pixel(ctx, cx, cy, R, u, telescope, lv, tuning, opts) {
  const cell = R / Math.round(lerp(4, 11, smooth(0.02, 0.13, u * (tuning.detail ?? 1))));
  const out = R * lerp(0.45, 1.1, (lv.halo + lv.rings) / 2);
  const n = Math.ceil(out / cell);
  const gap = Math.max(0.3, cell * 0.1);
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const t = Math.hypot(i, j) * (cell / out);
      if (t > 1) continue;
      // Each block's own luck: whether it is still there this far out, and how bright it is.
      if (own(opts.seed, i * 31.7 + j * 57.3) < smooth(0.25, 1, t) * 0.98) continue;
      const b = own(opts.seed, i * 11.1 - j * 91.9 + 5);
      const w = (cell - gap) * (b > 0.72 && t > 0.45 ? 0.5 : 1);
      ctx.fillStyle = white(0.92 * lv.spikes * (0.18 + 0.72 * b) * (1 - 0.72 * t) * kept(t, tuning));
      ctx.fillRect(cx + i * cell - w / 2, cy + j * cell - w / 2, w, w);
    }
}

// SPIRO: looping single-line curves with a point for every spike, as a spirograph draws them, another
// inside the last with each step nearer. Roman's alternate between its two sets of six.
function spiro(ctx, cx, cy, R, u, telescope, lv) {
  const n = telescope === 'hubble' ? 4 : 6;
  const L = R * lerp(0.55, 1.25, lv.spikes);
  [lv.spikes, lv.halo, lv.ripple, lv.rings].forEach((k, i) => {
    if (k <= 0.01) return;
    const roman = telescope === 'roman';
    const share = roman ? [0.16, 0.16, 0.36, 0.36][i] : 0.16 + i * 0.13;
    const turn = (telescope === 'hubble' ? 0 : roman && i % 2 ? 54 : 30) * DEG;
    const A = L * (1 - share);
    const B = L * share;
    ctx.beginPath();
    for (let j = 0; j <= 360; j++) {
      const t = j * DEG;
      ctx.lineTo(
        cx + A * Math.cos(t + turn) + B * Math.cos((1 - n) * t + turn),
        cy + A * Math.sin(t + turn) + B * Math.sin((1 - n) * t + turn)
      );
    }
    ctx.closePath();
    stroke(ctx, R * 0.014, k * (1 - i * 0.08));
  });
}

// LENS: a gravitational lens -- one thin ring, with the light of what is behind the star smeared along it
// and, nearer, just outside it. Where the light falls is each star's own, so no two are alike.
function lens(ctx, cx, cy, R, u, telescope, lv, tuning, opts) {
  const r = R * lerp(0.36, 0.62, lv.spikes);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  stroke(ctx, R * 0.01, 0.5 * lv.spikes);
  const a0 = own(opts.seed, 1) * TAU;
  crescent(ctx, cx, cy, r, a0, 62 * DEG, R * 0.06, 0.95 * lv.halo);
  crescent(ctx, cx, cy, r, a0 + Math.PI + 0.3, 34 * DEG, R * 0.045, 0.85 * lv.halo);
  for (let i = 0; i < 7; i++) {
    const q = own(opts.seed, i + 3);
    const far = R * (0.82 + 0.1 * i + 0.06 * q);
    crescent(ctx, cx, cy, far, a0 + i * 2.399 + q, (26 - i * 2.4) * DEG, R * 0.026, 0.75 * (i < 3 ? lv.ripple : lv.rings));
  }
}

const STYLES = { chord, mirror, orbit, echo, pixel, spiro, lens };
// How far out each style's extras go, in half-sizes: where they are faintest. (Pixel melts by itself.)
const REACH = { chord: 1.7, mirror: 1, orbit: 1.7, echo: 2.2, spiro: 1.4, lens: 1.6 };

// CONSTELLATION LINES, for any style: each star near enough to have spikes is joined to its nearest
// neighbours, two lines far off and up to four up close. Everything is measured against `scale`, so
// the same stars are joined at every render size. (Sparse chains and a full net were both tried and
// dropped, 2026-12-10: Aaron wanted this amount and structure.)
const LINK_REACH = 0.5;
// How much of a line's strength is left where it meets a star (Aaron: lines should always touch the
// stars but not be as bright as the extras round them).
const LINK_TOUCH = 0.3;

// Which stars are joined: pairs of indices into `stars`, [{ x, y, size, u }] with x, y the centres.
export function starLinks(stars, scale, tuning = STAR_TUNING) {
  const near = stars.map((s, i) => ({ ...s, i, lv: starLevels(s.u, tuning) })).filter(s => s.lv.spikes > 0.2);
  const done = new Set();
  const pairs = [];
  for (const s of near) {
    const want = 2 + (s.lv.halo > 0.5 ? 1 : 0) + (s.lv.rings > 0.5 ? 1 : 0);
    const nearest = near
      .map(o => ({ o, d: Math.hypot(o.x - s.x, o.y - s.y) }))
      .filter(e => e.o !== s && e.d < LINK_REACH * scale)
      .sort((p, q) => p.d - q.d)
      .slice(0, want);
    for (const { o, d } of nearest) {
      const key = s.i < o.i ? `${s.i}-${o.i}` : `${o.i}-${s.i}`;
      if (done.has(key)) continue;
      done.add(key);
      // Stars that sit on top of each other need no line.
      if (d >= (s.size + o.size) * 0.72 + scale * 0.006) pairs.push([s.i, o.i]);
    }
  }
  return pairs;
}

// Each line runs right up to the two stars' cores, dimming as it comes in through their extras.
export function drawStarLinks(ctx, stars, scale, opts = {}) {
  const tuning = { ...STAR_TUNING, ...opts.tuning };
  for (const [i, j] of starLinks(stars, scale, tuning)) {
    const s = stars[i];
    const o = stars[j];
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    const x = (o.x - s.x) / d;
    const y = (o.y - s.y) / d;
    const g0 = (s.size / 2) * coreFraction(s.u, tuning);
    const g1 = (o.size / 2) * coreFraction(o.u, tuning);
    if (d <= g0 + g1) continue;
    const p = [s.x + x * g0, s.y + y * g0];
    const q = [o.x - x * g1, o.y - y * g1];
    const run = d - g0 - g1;
    const w = scale * LINK_WIDTH;
    const a = tuning.links * Math.min(1, w / MIN_LINE);
    const line = ctx.createLinearGradient(...p, ...q);
    line.addColorStop(0, white(a * LINK_TOUCH));
    line.addColorStop(Math.min(0.45, (s.size * 0.9) / run), white(a));
    line.addColorStop(1 - Math.min(0.45, (o.size * 0.9) / run), white(a));
    line.addColorStop(1, white(a * LINK_TOUCH));
    ctx.beginPath();
    ctx.moveTo(...p);
    ctx.lineTo(...q);
    ctx.lineWidth = Math.max(MIN_LINE, w);
    ctx.strokeStyle = line;
    ctx.stroke();
  }
}

// Draws one star centred on (cx, cy), `size` pixels across its body (the spikes run past it). `u` is
// the same size as a fraction of the piece's size scale: what decides which layers it shows.
// opts: { telescope, style, tuning, roundHalos, seed }.
export function drawLayeredStar(ctx, cx, cy, size, u, opts = {}) {
  const R = size / 2;
  if (!(R > 0)) return;
  const telescope = LAYOUT[opts.telescope] ? opts.telescope : 'hubble';
  const tuning = { ...STAR_TUNING, ...opts.tuning };
  const lv = starLevels(u, tuning);
  const draw = STYLES[opts.style];
  ctx.globalAlpha = 1;
  aura(ctx, cx, cy, R, lv);
  if (!draw) photo(ctx, cx, cy, R, telescope, lv, tuning, opts);
  else if (lv.spikes > 0.01)
    withFade(cx, cy, R * 0.2, R * (REACH[opts.style] || 1.4), tuning, () => draw(ctx, cx, cy, R, u, telescope, lv, tuning, opts));
  beams(ctx, cx, cy, R, u, telescope, lv, tuning);
  core(ctx, cx, cy, R, R * coreFraction(u, tuning));
}

// The far star: a soft dot, built once and blitted (see buildSmallStarSprite for why the fine field
// cannot draw its tens of thousands of specks one path at a time). DOT_R is solved so a dot carries
// the ink of the four-point speck it replaces, which keeps the fine field's overall brightness.
export const DOT_R = 0.42;
// A dot has no detail to resolve, and a small sprite downscales to a 3px speck far more evenly than a
// 256px one does under @napi-rs/canvas. Fixed, never derived from the canvas (see SMALL_SPRITE_PX).
export const DOT_PX = 32;
export function buildDotSprite(px, makeCanvas, r = DOT_R) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const R = px / 2;
  glow(ctx, R, R, R * 0.92, 0.3);
  const g = ctx.createRadialGradient(R, R, 0, R, R, R * (r + 0.1));
  g.addColorStop(0, white(1));
  g.addColorStop((r - 0.06) / (r + 0.1), white(1));
  g.addColorStop(1, white(0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(R, R, R * (r + 0.1), 0, TAU);
  ctx.fill();
  // Flatten, for the same reason buildSmallStarSprite does.
  ctx.putImageData(ctx.getImageData(0, 0, px, px), 0, 0);
  return c;
}
