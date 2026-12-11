// Layered stars (PROTOTYPE, 2026-12-10, Aaron): one star built from several layers, each of which
// appears as the star gets nearer. Far off it is a dot. Closer, its diffraction spikes start and
// then lengthen to a maximum; then its halo, then the ripple along the spikes, then the rings.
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

function disc(ctx, cx, cy, r, a) {
  ctx.fillStyle = ink(ctx, a);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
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

function photo(ctx, cx, cy, R, u, telescope, lv, tuning, opts) {
  const coreR = R * coreFraction(u, tuning);
  glow(ctx, cx, cy, R * lerp(0.8, 0.95, lv.halo), 0.34 * lerp(0.6, 1, lv.spikes));
  halo(ctx, cx, cy, R, telescope, lv.halo, lv.rings, opts);
  withFade(cx, cy, R * 0.34, R * 1.1, tuning, () => rings(ctx, cx, cy, R, telescope, lv.rings, tuning.ripple, opts));
  const s = SPIKE[telescope];
  // The second set waits for the halo, so a small Roman star is six spikes and a near one twelve.
  const full = R * lerp(0.75, tuning.length, lv.length);
  for (const arm of LAYOUT[telescope]) {
    const on = arm.set ? lv.halo : 1;
    const L = full * arm.len * lerp(0.35, 1, lv.spikes) * lerp(0.4, 1, on);
    spike(ctx, cx, cy, R, arm.a, coreR * 0.5, L, s, arm.alpha * lv.spikes * on, lv.ripple * tuning.ripple);
  }
  core(ctx, cx, cy, R, coreR);
}

// ── Stylised stars ────────────────────────────────────────────────────────────────────────
// The same four stages, drawn as something else. Tried and dropped: crystal (Aaron: "silly ... some
// element on an old map"), contour (snowflakes on real art), spectrum (wind turbines). Below the spikes threshold every one of them is the
// same dot. Straight thin spikes, for the styles that keep them.
function rays(ctx, cx, cy, layout, r0, L, w, a, second = 1) {
  for (const arm of layout) {
    const k = arm.set ? second : 1;
    if (k <= 0.01) continue;
    const l = L * arm.len * k;
    if (l <= r0) continue;
    const p = at(cx, cy, arm.a, r0);
    const q = at(cx, cy, arm.a, l);
    const g = ctx.createLinearGradient(...p, ...q);
    g.addColorStop(0, white(a * arm.alpha));
    g.addColorStop(0.45, white(a * arm.alpha * 0.7));
    g.addColorStop(1, white(0));
    ctx.strokeStyle = g;
    ctx.lineWidth = Math.max(MIN_LINE, w);
    ctx.beginPath();
    ctx.moveTo(...p);
    ctx.lineTo(...q);
    ctx.stroke();
  }
}

const sorted = layout => layout.slice().sort((p, q) => p.a - q.a);

// CHORD: the spike tips joined by straight chords, like the lattice and the vectorclash mark.
// Webb's are nested hexagons rather than the hexagram that joining every second tip would make.
function chord(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const layout = LAYOUT[telescope];
  const L = R * lerp(0.5, 1.25, lv.spikes);
  const w = R * 0.022;
  rays(ctx, cx, cy, layout, 0, R * lerp(0.7, tuning.length * 0.8, lv.length), w * 0.7, 0.75 * lv.spikes, lv.halo);
  ctx.lineJoin = 'miter';
  const a = 0.95 * lv.spikes;
  let tips;
  if (telescope === 'roman') {
    tips = [...spread(6, 30), ...spread(6, 54)].map(d => d * DEG).sort((p, q) => p - q);
    // Six tips first; the twelve-point web opens as it nears.
    polygon(ctx, cx, cy, 6, L, 30 * DEG);
    stroke(ctx, w, a * lerp(1, 0.35, lv.halo));
    if (lv.halo > 0.01) {
      ctx.beginPath();
      tips.forEach((t, i) => {
        ctx.moveTo(...at(cx, cy, t, L));
        ctx.lineTo(...at(cx, cy, tips[(i + 5) % 12], L));
      });
      stroke(ctx, w * 0.8, a * lv.halo);
    }
    if (lv.ripple > 0.01) {
      ctx.beginPath();
      tips.forEach((t, i) => {
        ctx.moveTo(...at(cx, cy, t, L));
        ctx.lineTo(...at(cx, cy, tips[(i + 1) % 12], L));
      });
      stroke(ctx, w * 0.8, a * lv.ripple);
    }
  } else {
    const n = telescope === 'hubble' ? 4 : 6;
    const off = telescope === 'hubble' ? 0 : 30 * DEG;
    tips = spread(n, off / DEG).map(d => d * DEG);
    const inset = Math.cos(Math.PI / n);
    const show = [1, lv.halo, lv.ripple, lv.rings];
    for (let i = 0; i < 4; i++) {
      if (show[i] <= 0.01) continue;
      polygon(ctx, cx, cy, n, L * Math.pow(inset, i), off + (i * Math.PI) / n);
      stroke(ctx, w * (i ? 0.8 : 1), a * show[i] * (i ? 0.8 : 1));
    }
  }
  if (lv.halo > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.3, 0, TAU);
    stroke(ctx, w, 0.9 * lv.halo);
  }
  if (lv.rings > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, L, 0, TAU);
    stroke(ctx, w * 0.6, 0.6 * lv.rings);
  }
  for (const t of tips) disc(ctx, ...at(cx, cy, t, L), Math.max(0.6, w * 1.4), a * lv.halo);
}

// MIRROR: the star drawn as the mirror that saw it -- Hubble's disc and four vanes, Webb's eighteen
// hexagons, Roman's disc with its six struts set off centre.
function mirror(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const layout = LAYOUT[telescope];
  const w = R * 0.022;
  const out = R * lerp(0.4, 0.86, lv.spikes);
  rays(ctx, cx, cy, layout, out * 1.04, R * lerp(0.9, tuning.length * 0.85, lv.length), w * 0.8, 0.8 * lv.spikes, lv.halo);
  const a = lv.spikes;
  if (telescope === 'webb') {
    // One ring of six, then the outer twelve.
    const deep = lv.halo;
    const cell = out / lerp(2.6, 4.3, deep);
    for (const h of honeycomb(2)) {
      const on = h.ring === 2 ? deep : 1;
      if (on <= 0.01) continue;
      polygon(ctx, cx + h.x * cell, cy + h.y * cell, 6, cell * 0.92, h.off);
      // Facets catching the light unevenly, as the real segments do.
      ctx.fillStyle = ink(ctx, a * on * (0.16 + 0.5 * (0.5 + 0.5 * Math.sin(h.x * 2.1 + h.y * 1.3))));
      ctx.fill();
      stroke(ctx, w * 0.7, 0.85 * a * on);
    }
    return;
  }
  const hole = out * (telescope === 'roman' ? 0.36 : 0.26);
  // The mirror's quarters (or sixths), alternately lit.
  const n = telescope === 'hubble' ? 4 : 6;
  const base = telescope === 'hubble' ? 0 : 30 * DEG;
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy, out, base + (i * TAU) / n, base + ((i + 1) * TAU) / n);
    ctx.arc(cx, cy, hole, base + ((i + 1) * TAU) / n, base + (i * TAU) / n, true);
    ctx.closePath();
    ctx.fillStyle = ink(ctx, a * lv.halo * (i % 2 ? 0.2 : 0.46));
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, out, 0, TAU);
  stroke(ctx, w, 0.95 * a);
  if (lv.halo > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, hole, 0, TAU);
    stroke(ctx, w, 0.9 * lv.halo);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const t = base + (i * TAU) / n;
      // Roman's struts miss the centre, which is why its spikes come in two sets.
      const skew = telescope === 'roman' ? (i % 2 ? -12 : 12) * DEG : 0;
      ctx.moveTo(...at(cx, cy, t, out));
      ctx.lineTo(...at(cx, cy, t + skew, hole));
    }
    stroke(ctx, w * 1.5, 0.95 * lv.halo);
  }
  if (lv.ripple > 0.01)
    for (const r of [0.72, 0.5]) {
      ctx.beginPath();
      ctx.arc(cx, cy, out * r, 0, TAU);
      stroke(ctx, w * 0.5, 0.5 * lv.ripple);
    }
  if (lv.rings > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, out * 1.12, 0, TAU);
    stroke(ctx, w * 0.6, 0.6 * lv.rings);
  }
}

// ORBIT: rings broken by the spikes, each carrying a small world. More rings as it nears.
function orbit(ctx, cx, cy, R, u, telescope, lv, tuning, opts) {
  const layout = LAYOUT[telescope];
  const w = R * 0.02;
  rays(ctx, cx, cy, layout, R * 0.22, R * lerp(0.7, tuning.length * 0.85, lv.length), w * 0.8, 0.8 * lv.spikes, lv.halo);
  const show = [lv.spikes, lv.halo, lv.ripple, lv.rings];
  const list = sorted(layout.filter(x => !x.set || lv.halo > 0.5));
  const gap = telescope === 'roman' ? 4 * DEG : 8 * DEG;
  show.forEach((k, i) => {
    if (k <= 0.01) return;
    const r = R * [0.42, 0.68, 1, 1.4][i];
    ctx.beginPath();
    list.forEach((arm, j) => {
      const next = list[(j + 1) % list.length];
      const end = j + 1 < list.length ? next.a : next.a + TAU;
      if (end - arm.a < gap * 2.2) return;
      ctx.moveTo(...at(cx, cy, arm.a + gap, r));
      ctx.arc(cx, cy, r, arm.a + gap, end - gap);
    });
    stroke(ctx, w * [1.3, 1, 0.8, 0.6][i], k * [0.95, 0.8, 0.65, 0.5][i]);
    // Its world, at an angle that is this star's own.
    const turn = own(opts.seed, i) * TAU;
    disc(ctx, ...at(cx, cy, turn, r), Math.max(0.8, R * [0.05, 0.065, 0.05, 0.075][i]), k);
  });
}

// ECHO: the ripple on its own. Each spike is a run of short arcs going out from the core, like a
// wave leaving it; more of them the nearer it is.
function echo(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const layout = LAYOUT[telescope];
  const w = R * 0.026;
  const L = R * lerp(0.6, tuning.length * 0.75, lv.length);
  const wide = { hubble: 26, webb: 17, roman: 7.5 }[telescope] * DEG;
  ctx.lineCap = 'round';
  for (const arm of layout) {
    const on = arm.set ? lv.halo : 1;
    if (on <= 0.01) continue;
    const end = L * arm.len * on;
    // Fixed spacing, so the arcs of neighbouring spikes line up into broken rings.
    for (let r = R * 0.36, i = 0; r < end; i++, r = R * (0.36 + i * 0.15)) {
      const t = r / L;
      const half = wide * Math.pow(1 - t, 0.75) * (arm.set ? 0.7 : 1);
      if (half * r < 0.6) break;
      ctx.beginPath();
      ctx.arc(cx, cy, r, arm.a - half, arm.a + half);
      stroke(ctx, w * lerp(1.2, 0.6, t), lv.spikes * on * arm.alpha * lerp(1, 0.4, t));
    }
  }
  ctx.lineCap = 'butt';
  if (lv.rings > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.27, 0, TAU);
    stroke(ctx, w * 0.6, 0.7 * lv.rings);
  }
}

// A number in [0, 1) that is this star's own, the same at every render size.
const own = (seed, k) => {
  const v = Math.sin(((seed || 0) + 1) * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

// PIXEL: the star as the detector records it, in square cells. The nearer it is the more cells it
// gets, so it resolves from a few blocks into a full star.
function pixel(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const layout = LAYOUT[telescope];
  const per = Math.round(lerp(3, 9, smooth(0.015, 0.13, u * tuning.detail)));
  const cell = R / per;
  const full = R * lerp(0.8, tuning.length * 0.8, lv.length) * lerp(0.6, 1, lv.spikes);
  const reach = Math.ceil(full / cell);
  const gap = cell * 0.1;
  for (let j = -reach; j <= reach; j++)
    for (let i = -reach; i <= reach; i++) {
      const x = i * cell;
      const y = j * cell;
      const r = Math.hypot(x, y);
      if (r > full) continue;
      let v = r < R * 0.2 ? 1 : fadeAt(r) * (lv.halo * (r < R * 0.42 ? 0.75 : 0) + 0.4 * Math.max(0, 1 - r / (R * 0.85)));
      for (const arm of layout) {
        const L = full * arm.len * (arm.set ? lv.halo : 1);
        const along = x * Math.cos(arm.a) + y * Math.sin(arm.a);
        const off = Math.abs(-x * Math.sin(arm.a) + y * Math.cos(arm.a));
        if (along < 0 || along > L || off > cell * 0.56) continue;
        const wave = 1 - 0.55 * lv.ripple * tuning.ripple * (0.5 - 0.5 * Math.cos((TAU * along) / (R * 0.42)));
        v = Math.max(v, Math.pow(1 - along / L, 0.9) * wave * arm.alpha);
      }
      if (lv.rings > 0.01 && Math.abs(r - R * 0.8) < cell * 0.5) v = Math.max(v, 0.6 * fadeAt(r) * lv.rings);
      // Five steps of brightness, like a sensor with very few bits.
      v = Math.round(v * 5) / 5;
      if (v <= 0) continue;
      ctx.fillStyle = white(v * lerp(0.6, 1, lv.spikes));
      ctx.fillRect(cx + x - cell / 2 + gap / 2, cy + y - cell / 2 + gap / 2, cell - gap, cell - gap);
    }
}

// SPIRO: looping single-line curves with a point for every spike, as a spirograph draws them. Each
// step nearer adds curves inside the last.
function spiro(ctx, cx, cy, R, u, telescope, lv, tuning) {
  const n = telescope === 'hubble' ? 4 : 6;
  const turns = telescope === 'hubble' ? [0] : telescope === 'webb' ? [30 * DEG] : [30 * DEG, 54 * DEG];
  const L = R * lerp(0.55, 1.45, lv.spikes);
  rays(ctx, cx, cy, LAYOUT[telescope], 0, R * lerp(0.8, tuning.length * 0.8, lv.length), R * 0.016, 0.8 * lv.spikes, lv.halo);
  const show = [lv.spikes, lv.halo, lv.halo, lv.ripple, lv.ripple, lv.rings, lv.rings];
  turns.forEach((turn, ti) => {
    const second = ti ? lv.halo : 1;
    show.forEach((k, i) => {
      const strength = k * second;
      if (strength <= 0.01) return;
      const share = 0.18 + i * 0.1;
      const A = L * (1 - share);
      const B = L * share;
      ctx.beginPath();
      for (let j = 0; j <= 360; j++) {
        const t = (j / 360) * TAU;
        const x = A * Math.cos(t + turn) + B * Math.cos((1 - n) * t + turn);
        const y = A * Math.sin(t + turn) + B * Math.sin((1 - n) * t + turn);
        if (j) ctx.lineTo(cx + x, cy + y);
        else ctx.moveTo(cx + x, cy + y);
      }
      ctx.closePath();
      stroke(ctx, R * 0.013, strength * (0.9 - i * 0.07));
    });
  });
}

// LENS: a gravitational lens -- the light behind the star bent into arcs round it. Four arcs make
// Hubble's Einstein cross; each step nearer adds a wider set, set between the last.
function lens(ctx, cx, cy, R, u, telescope, lv) {
  const main = sorted(LAYOUT[telescope].filter(x => !x.set || telescope === 'roman'));
  const n = main.length;
  const show = [lv.spikes, lv.halo, lv.ripple, lv.rings];
  show.forEach((k, i) => {
    if (k <= 0.01) return;
    const r = R * (0.45 + i * 0.36 + i * i * 0.03);
    main.forEach((arm, j) => {
      const next = main[(j + 1) % n];
      const step = ((next.a - arm.a + TAU) % TAU) || TAU;
      const mid = arm.a + (i % 2 ? step / 2 : 0);
      const half = (step / 2) * [0.62, 0.78, 0.7, 0.85][i] * lerp(0.6, 1, k);
      const fat = R * [0.075, 0.075, 0.065, 0.045][i];
      ctx.beginPath();
      for (let q = -16; q <= 16; q++) ctx.lineTo(...at(cx, cy, mid + (q / 16) * half, r + fat * 0.5 * Math.cos((q / 16) * (Math.PI / 2))));
      for (let q = 16; q >= -16; q--) ctx.lineTo(...at(cx, cy, mid + (q / 16) * half, r - fat * 0.5 * Math.cos((q / 16) * (Math.PI / 2))));
      ctx.closePath();
      ctx.fillStyle = ink(ctx, k * [0.95, 0.75, 0.6, 0.45][i]);
      ctx.fill();
    });
  });
}

const STYLES = { chord, mirror, orbit, echo, pixel, spiro, lens };
// How far out each style's extras go, in half-sizes: where they are faintest.
const REACH = { chord: 1.3, mirror: 1.4, orbit: 1.5, echo: 2.2, pixel: 1.2, spiro: 1.5, lens: 1.85 };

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
  if (!draw) {
    photo(ctx, cx, cy, R, u, telescope, lv, tuning, opts);
    return;
  }
  // Dot first, easing into the style's own centre.
  if (lv.spikes < 1) glow(ctx, cx, cy, R * 0.8, 0.2 * (1 - lv.spikes));
  if (lv.spikes > 0.01)
    withFade(cx, cy, R * 0.2, R * (REACH[opts.style] || 1.4), tuning, () => draw(ctx, cx, cy, R, u, telescope, lv, tuning, opts));
  core(ctx, cx, cy, R, R * coreFraction(u, tuning) * lerp(1, 0.8, lv.halo));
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
