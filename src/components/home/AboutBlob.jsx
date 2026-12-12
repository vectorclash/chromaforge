import React, { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { DURATION_SLOW } from '../../utils/motionTokens';
import logoUrl from '../../assets/images/logo.svg';
import { makeRng, randomSeed } from '../../render/prng';
import { paintShirtFill } from './aboutShirtFill';
import starUrl from '../../assets/images/star-sprite-large.png';
import starSmallUrl from '../../assets/images/star-sprite-small.png';

// The About section's second image: the amorphous blob from the 2021 design, reused as a
// live MASK over a fill, with the Chromaforge logo as its centrepiece and the project's own
// star sprite as flares.
//
// The fill is the shirt row's own recipe (aboutShirtFill.js: a colour sweep, a few large
// translucent facets, star flares and speckle), painted once per visit from a seed of its own
// (2026-12-12, Aaron: the blob "really doesn't need that artwork"; the shirt recipe "kind of
// ties them together"). It used to be a live render of the visitor's current design, which put
// a full render in the render worker's queue on every Generate and Shuffle from the homepage,
// for a picture below the fold. Painting the fill takes ~1.5ms and happens once (again only on
// a resize, from the same seed, so nothing reshuffles while anyone is looking). The options it
// was chosen from: https://claude.ai/artifact/HNATg52d2CFJz2r9x1xPgt
//
// The silhouette is a union of 14 discs recovered from that illustration's own alpha by
// greedy largest-inscribed-circle fitting (IoU 0.962 against the real shape). Discs rather
// than the original bitmap deliberately: a disc list can be perturbed by noise every frame,
// which is the whole reason the edge can drift. A mask bitmap could only be translated or
// scaled.
//
// The "gem" at the centre of the 2021 art was always the logo, so this draws the actual
// logo.svg rather than an imitation of it.

// Normalised to the blob's own box: x/r are fractions of its width, y of its height.
const DISCS = [
  { x: 0.56923, y: 0.49454, r: 0.2277 },
  { x: 0.26462, y: 0.44809, r: 0.20606 },
  { x: 0.39385, y: 0.69945, r: 0.14923 },
  { x: 0.77538, y: 0.56557, r: 0.12391 },
  { x: 0.88154, y: 0.48907, r: 0.11903 },
  { x: 0.07846, y: 0.37978, r: 0.06505 },
  { x: 0.72308, y: 0.74863, r: 0.06154 },
  { x: 0.08154, y: 0.53552, r: 0.05448 },
  { x: 0.31385, y: 0.12295, r: 0.05077 },
  { x: 0.77846, y: 0.77049, r: 0.04897 },
  { x: 0.10154, y: 0.62022, r: 0.04787 },
  { x: 0.10154, y: 0.27596, r: 0.0407 },
  { x: 0.12923, y: 0.68579, r: 0.04006 },
  { x: 0.50308, y: 0.84973, r: 0.03916 }
];

const BLOB_W = 650; // the silhouette's own reference box; all sizes below are in this space
const BLOB_H = 366;
const OUTLINE = '#210042'; // sampled from the 2021 illustration's own edge pixels
const MOTION_AMOUNT = 1; // the "subtle" level; 2.4 was tried and read as too busy
// CANVAS_CAP bounds the backing store, which carries the outline, the logo, the flares and
// the edge stars -- all hard-edged, and all of it was aliasing badly at 1:1 device pixels.
// It is drawn at 2x the device ratio and downsampled by the browser, same as AboutShirts.
// Cheap: these are a few dozen draw calls per frame, so more pixels costs GPU fill, not
// main-thread work. The fill is painted at the same size, so it is never upscaled.
const SUPERSAMPLE = 2;
const CANVAS_CAP = 2200;

// Flares inside the blob, and the much larger ones that straddle its edge. Sizes are in the
// blob's own 650-wide space and scale with it.
const INNER_FLARES = [
  { c: '#ff2fa0', size: 76, a: 0.95 },
  { c: '#37e6ff', size: 58, a: 0.9 },
  { c: '#ffe066', size: 46, a: 0.85 },
  { c: '#37e6ff', size: 36, a: 0.8 },
  { c: '#ffffff', size: 30, a: 0.9 }
];
const EDGE_STARS = [
  { disc: 8, c: '#ff3b30', size: 210, a: 0.85 },
  { disc: 4, c: '#37e6ff', size: 180, a: 0.8 },
  { disc: 2, c: '#ffe066', size: 165, a: 0.75 }
];

function hash01(i) {
  const a = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return a - Math.floor(a);
}

// Per-disc motion character. One shared speed made the whole silhouette breathe in lockstep,
// which reads as a single shape scaling rather than a cluster of bubbles. Position drift also
// scales with 1/sqrt(r) so the small satellite discs travel further than the big body ones --
// that asymmetry is what makes the edge look alive.
//
// Radius amplitude is a FRACTION of each disc's own radius, never an absolute figure: an
// absolute one exceeded the smallest disc's radius at higher motion levels and produced a
// negative radius, which throws from arc().
const MOTION = DISCS.map((d, i) => {
  const h1 = hash01(i);
  const h2 = hash01(i + 50);
  const h3 = hash01(i + 90);
  const boost = Math.min(2.2, 0.34 / Math.sqrt(d.r));
  return {
    speed: 0.45 + h1 * 1.15,
    phase: h2 * Math.PI * 2,
    drift: h3 * Math.PI * 2,
    ampRFrac: 0.1 + h2 * 0.14,
    ampX: (0.004 + h3 * 0.007) * boost,
    ampY: (0.006 + h1 * 0.01) * boost
  };
});

// The canvas is deliberately LARGER than the silhouette, because the edge stars overflow it
// and the outline plus the wobble push slightly past it too. These margins are measured, not
// picked: for every disc at its maximum wobble (in BOTH directions -- evaluating only the
// positive one is what left the top star clipped) plus half the outline stroke, and for each
// edge star's full sprite box, this records how far past each side anything reaches.
//
// Per-side rather than one symmetric inset: the overflow is very uneven (109px right against
// 14px left), so a symmetric margin would have to satisfy the worst side on every side and
// would shrink the blob to 64% of the canvas instead of 84%.
const MARGIN = (() => {
  let l = 0;
  let r = 0;
  let t = 0;
  let b = 0;
  const note = (x0, x1, y0, y1) => {
    l = Math.max(l, -x0);
    r = Math.max(r, x1 - BLOB_W);
    t = Math.max(t, -y0);
    b = Math.max(b, y1 - BLOB_H);
  };
  // Every combination of drift signs, since sin/cos swing both ways and the extreme that
  // matters differs per side.
  const corners = i => {
    const d = DISCS[i];
    const m = MOTION[i];
    const out = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        out.push({
          x: (d.x + sx * m.ampX * MOTION_AMOUNT) * BLOB_W,
          y: (d.y + sy * m.ampY * MOTION_AMOUNT) * BLOB_H,
          r: d.r * (1 + m.ampRFrac * MOTION_AMOUNT) * BLOB_W
        });
      }
    }
    return out;
  };
  DISCS.forEach((_, i) => {
    for (const c of corners(i)) {
      const R = c.r + 2.5; // + half the 5px outline stroke at this reference width
      note(c.x - R, c.x + R, c.y - R, c.y + R);
    }
  });
  const cx = 0.45 * BLOB_W;
  const cy = 0.5 * BLOB_H;
  for (const o of EDGE_STARS) {
    for (const c of corners(o.disc)) {
      const vx = c.x - cx;
      const vy = c.y - cy;
      const L = Math.hypot(vx, vy) || 1;
      const sx = c.x + (vx / L) * c.r * 0.85;
      const sy = c.y + (vy / L) * c.r * 0.85;
      const half = o.size / 2;
      note(sx - half, sx + half, sy - half, sy + half);
    }
  }
  const PAD = 8; // a little slack so a sprite's outermost pixel never sits exactly on the edge
  return { l: l + PAD, r: r + PAD, t: t + PAD, b: b + PAD };
})();

const CANVAS_W = BLOB_W + MARGIN.l + MARGIN.r;
const CANVAS_H = BLOB_H + MARGIN.t + MARGIN.b;
const ASPECT = CANVAS_W / CANVAS_H;
// Where the blob's own box sits inside the canvas, as fractions.
const BOX = {
  x: MARGIN.l / CANVAS_W,
  y: MARGIN.t / CANVAS_H,
  w: BLOB_W / CANVAS_W,
  h: BLOB_H / CANVAS_H
};

// Maps the blob's normalised coordinates into its box inside the canvas.
function discsAt(t, amount, W, H) {
  return DISCS.map((d, i) => {
    const m = MOTION[i];
    const a = t * m.speed + m.phase;
    const b = t * m.speed * 0.63 + m.drift;
    const nx = d.x + Math.sin(b) * m.ampX * amount;
    const ny = d.y + Math.cos(a * 0.8 + m.drift) * m.ampY * amount;
    const osc = Math.sin(a) * 0.65 + Math.sin(b * 1.7) * 0.35;
    const nr = Math.max(d.r * 0.12, d.r * (1 + osc * m.ampRFrac * amount));
    return {
      x: (BOX.x + nx * BOX.w) * W,
      y: (BOX.y + ny * BOX.h) * H,
      r: nr * BOX.w * W
    };
  });
}

export default function AboutBlob({ className = '' }) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const assetsRef = useRef({ logo: null, star: null, starSmall: null, tint: new Map() });
  // One seed per visit, like AboutShirts': a different fill on every page load, the same one
  // for as long as anyone is looking, including across resizes.
  const fillSeedRef = useRef(randomSeed());
  const fillRef = useRef(null);
  const visibleRef = useRef(true);
  // Lets the async loaders repaint. Necessary because under prefers-reduced-motion there is
  // no rAF loop at all, so the one static frame would otherwise be painted before the assets
  // have arrived, and never repainted.
  const redrawRef = useRef(null);
  // The one-time entrance, run when the fill can first be painted (it needs the star sprites).
  const alphaRef = useRef({ v: 0 });
  const [failed, setFailed] = useState(false);

  useEffect(() => () => gsap.killTweensOf(alphaRef.current), []);

  // Load the static assets once. The logo is an SVG drawn straight to canvas, which browsers
  // handle natively since it carries no external references.
  useEffect(() => {
    let cancelled = false;
    const load = src =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      });
    Promise.all([load(logoUrl), load(starUrl), load(starSmallUrl)])
      .then(([logo, star, starSmall]) => {
        if (cancelled) return;
        Object.assign(assetsRef.current, { logo, star, starSmall });
        // Nothing is drawn until now, rather than an empty outline waiting to be filled, so the
        // whole composition eases in once.
        gsap.fromTo(
          alphaRef.current,
          { v: 0 },
          { v: 1, duration: DURATION_SLOW, ease: 'power2.inOut', onUpdate: () => redrawRef.current?.() }
        );
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setFailed(true);
      return;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Tinting the project's own star sprite rather than drawing a synthetic flare: the sprite
    // is dark-with-alpha and StarField.js uses it as a mask, so its alpha already carries the
    // exact four-point flare and falloff. Cached per colour+size; the sizes are stable.
    function tinted(color, size) {
      const { tint, star } = assetsRef.current;
      const key = `${color}:${size}`;
      let c = tint.get(key);
      if (c) return c;
      c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      g.drawImage(star, 0, 0, size, size);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = color;
      g.fillRect(0, 0, size, size);
      tint.set(key, c);
      return c;
    }

    function placeFlare(rnd, discs) {
      const d = discs[Math.floor(rnd() * 5)];
      const ang = rnd() * Math.PI * 2;
      const rad = Math.sqrt(rnd()) * d.r * 0.78;
      return { x: d.x + Math.cos(ang) * rad, y: d.y + Math.sin(ang) * rad };
    }

    const makeCanvas = (cw, ch) => {
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      return c;
    };

    // Painted at the canvas's own size and kept until that size changes. Filling the whole
    // canvas rather than the blob's box: the discs reach a little past that box (the rightmost
    // to 1.0006 of it before any wobble), so the clip must always land on paint.
    function fill(W, H) {
      const { star, starSmall } = assetsRef.current;
      let f = fillRef.current;
      if (!f || f.width !== W || f.height !== H) {
        f = makeCanvas(W, H);
        paintShirtFill(f.getContext('2d'), W, H, { large: star, small: starSmall }, makeCanvas, makeRng(fillSeedRef.current));
        fillRef.current = f;
      }
      return f;
    }

    function draw(t) {
      const { logo, star, starSmall } = assetsRef.current;
      const W = canvas.width;
      const H = canvas.height;
      if (!W || !H) return;
      const S = (W * BOX.w) / BLOB_W;
      ctx.clearRect(0, 0, W, H);
      // Nothing is drawn before the sprites the fill needs have landed -- otherwise the outline,
      // logo and stars would sit there as an empty shell waiting to be filled. `A` is the
      // one-time entrance; after that it rests at 1.
      const A = alphaRef.current.v;
      if (!star || !starSmall || A <= 0) return;

      const discs = discsAt(t, reduced ? 0 : MOTION_AMOUNT, W, H);

      // Stroke every disc, then paint the artwork over the interior -- what survives is the
      // union's outer edge, with the interior arcs covered.
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 5 * S;
      ctx.lineJoin = 'round';
      ctx.globalAlpha = A;
      for (const d of discs) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.save();
      ctx.beginPath();
      for (const d of discs) {
        ctx.moveTo(d.x + d.r, d.y);
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      }
      ctx.clip();
      ctx.globalAlpha = A;
      ctx.drawImage(fill(W, H), 0, 0);
      if (star) {
        let s = 12345;
        const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
        for (const f of INNER_FLARES) {
          const size = Math.round(f.size * S);
          if (size < 2) continue;
          const { x, y } = placeFlare(rnd, discs);
          ctx.globalAlpha = f.a * A;
          ctx.drawImage(tinted(f.c, size), x - size / 2, y - size / 2);
        }
        ctx.globalAlpha = A;
      }
      ctx.restore();

      // Unclipped, so these spill past the silhouette and tie it to the page. Anchored to a
      // disc and pushed outward from the blob's centroid, so they ride the same motion as the
      // edge they overlap instead of the blob sliding underneath them.
      if (star) {
        const cx = 0.45 * W;
        const cy = 0.5 * H;
        for (const o of EDGE_STARS) {
          const d = discs[o.disc];
          const vx = d.x - cx;
          const vy = d.y - cy;
          const L = Math.hypot(vx, vy) || 1;
          const size = Math.round(o.size * S);
          if (size < 2) continue;
          ctx.globalAlpha = o.a * A;
          ctx.drawImage(
            tinted(o.c, size),
            d.x + (vx / L) * d.r * 0.85 - size / 2,
            d.y + (vy / L) * d.r * 0.85 - size / 2
          );
        }
        ctx.globalAlpha = 1;
      }

      if (logo) {
        const lh = H * BOX.h * 0.62;
        const lw = (logo.naturalWidth / logo.naturalHeight) * lh;
        ctx.save();
        ctx.globalAlpha = 0.88 * A;
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 18 * S;
        ctx.drawImage(
          logo,
          (BOX.x + 0.53 * BOX.w) * W - lw / 2,
          (BOX.y + 0.5 * BOX.h) * H - lh / 2,
          lw,
          lh
        );
        ctx.restore();
      }
    }

    function resize() {
      const rect = host.getBoundingClientRect();
      if (!rect.width) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2) * SUPERSAMPLE;
      const cssW = rect.width;
      const w = Math.min(CANVAS_CAP, Math.round(cssW * dpr));
      canvas.width = w;
      canvas.height = Math.round(w / ASPECT);
      canvas.style.height = `${Math.round(cssW / ASPECT)}px`;
      draw(lastT);
    }

    let raf = 0;
    let start = null;
    let lastT = 0;
    function frame(ts) {
      if (start === null) start = ts;
      lastT = (ts - start) / 1000;
      if (visibleRef.current) draw(lastT);
      // Off screen the loop STOPS rather than idling: skipping the draw alone still woke the
      // main thread every frame for the whole visit (measured, 60 callbacks/s for each of the
      // two About canvases with the section nowhere near view). The observer below restarts
      // it. Time runs off the wall clock, so nothing jumps that didn't already.
      raf = visibleRef.current ? requestAnimationFrame(frame) : 0;
    }

    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // Off-screen the canvas keeps its last frame but stops burning rAF time -- this sits in a
    // long scrolling page and is usually not on screen. Root is the viewport (null), which is
    // correct now that the document scrolls site-wide (see tailwind.css); this used to look
    // up a `.overflow-y-auto` scroll ancestor because the homepage owned its own scroller.
    const io = new IntersectionObserver(
      entries => {
        visibleRef.current = entries[0]?.isIntersecting ?? true;
        if (visibleRef.current && !raf && !reduced) raf = requestAnimationFrame(frame);
      },
      { root: null, rootMargin: '120px' }
    );
    io.observe(host);

    redrawRef.current = () => draw(lastT);

    if (reduced) {
      draw(0);
    } else {
      raf = requestAnimationFrame(frame);
    }

    return () => {
      redrawRef.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  if (failed) return null;

  return (
    <div ref={hostRef} className={className}>
      <canvas ref={canvasRef} className="block w-full" aria-hidden="true" />
    </div>
  );
}
