import React, { useEffect, useRef } from 'react';
import tinycolor from 'tinycolor2';
import { contrastPalette } from '../render/prng';

// The hero Shuffle's press: shards and sparks burst out of the button, and a stream of comets
// arcs across to the shirt, which glitches when the first of them lands (`onImpact`). One canvas
// over the panel, in the layer tree only while something is flying.
const ROOM = 120; // px the canvas reaches past the panel on every side
const LAND_FROM = 0.34; // s after the press the first comet lands
const LAND_OVER = 0.22; // s the rest take to follow it in

const rand = (a, b) => a + Math.random() * (b - a);
const bezier = (a, b, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;

function makeParticles(from, to, colors) {
  const pick = () => colors[Math.floor(Math.random() * colors.length)];
  const out = [];
  for (let i = 0; i < 26; i++) {
    const a = rand(0, Math.PI * 2);
    out.push({ kind: 'spark', a, turn: rand(0.5, 1.3), reach: rand(45, 115), life: rand(0.45, 0.85), w: rand(1.5, 3.2), color: pick() });
  }
  for (let i = 0; i < 11; i++) {
    out.push({ kind: 'shard', a: rand(0, Math.PI * 2), turn: rand(0.2, 0.7), reach: rand(35, 90), life: rand(0.55, 0.95), w: rand(4, 9), rot: rand(0, 6), spin: rand(-9, 9), color: pick() });
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  for (let i = 0; i < 18; i++) {
    const bend = rand(-0.75, 0.75);
    const start = rand(0, 0.1);
    out.push({
      kind: 'comet',
      start,
      life: LAND_FROM + (i / 17) * LAND_OVER - start,
      cx: from.x + dx * 0.35 - dy * bend,
      cy: from.y + dy * 0.35 + dx * bend,
      tx: to.x + rand(-28, 28),
      ty: to.y + rand(-36, 36),
      w: rand(2, 4),
      color: pick()
    });
  }
  return out;
}

function place(p, from, t) {
  if (p.kind === 'comet') {
    const k = Math.min(1, Math.max(0, (t - p.start) / p.life));
    const e = k * k * (0.4 + 0.6 * k); // gathers speed into the shirt
    return { x: bezier(from.x, p.cx, p.tx, e), y: bezier(from.y, p.cy, p.ty, e), k };
  }
  const k = Math.min(1, t / p.life);
  const e = 1 - Math.pow(1 - k, 3);
  const a = p.a + p.turn * e;
  const r = 14 + p.reach * e;
  return { x: from.x + Math.cos(a) * r, y: from.y + Math.sin(a) * r, k };
}

function draw(ctx, particles, from, t) {
  let alive = false;
  for (const p of particles) {
    const now = place(p, from, t);
    if (now.k >= 1) continue;
    alive = true;
    if (now.k <= 0) continue;
    if (p.kind === 'shard') {
      ctx.save();
      ctx.globalAlpha = 1 - now.k * now.k;
      ctx.translate(now.x, now.y);
      ctx.rotate(p.rot + p.spin * t);
      const s = p.w * (1 - 0.5 * now.k);
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.87, s * 0.5);
      ctx.lineTo(-s * 0.87, s * 0.5);
      ctx.closePath();
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.stroke();
      ctx.restore();
      continue;
    }
    // A comet: a tail along its own recent path, thinning to nothing, with a white-hot head.
    const fade = p.kind === 'comet' ? Math.min(1, now.k * 6) : 1 - now.k * now.k;
    let ahead = now;
    ctx.strokeStyle = p.color;
    for (let j = 1; j <= 6; j++) {
      const back = place(p, from, Math.max(0, t - j * 0.016));
      ctx.globalAlpha = fade * (1 - (j - 1) / 6);
      ctx.lineWidth = p.w * (1.2 - j / 6.5);
      ctx.beginPath();
      ctx.moveTo(ahead.x, ahead.y);
      ctx.lineTo(back.x, back.y);
      ctx.stroke();
      ahead = back;
    }
    ctx.globalAlpha = fade;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(now.x, now.y, p.w * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // The flash the burst comes out of
  const ring = Math.min(1, t / 0.32);
  if (ring < 1) {
    alive = true;
    ctx.globalAlpha = 1 - ring;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * (1 - ring) + 0.5;
    ctx.beginPath();
    ctx.arc(from.x, from.y, 24 + 34 * (1 - Math.pow(1 - ring, 3)), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return alive;
}

// `press` counts presses; `palette` is the piece on screen at the press.
export default function ShuffleBurst({ press, palette, onImpact }) {
  const ref = useRef(null);
  const impactRef = useRef(onImpact);
  impactRef.current = onImpact;

  useEffect(() => {
    const canvas = ref.current;
    if (!press || !canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const panel = canvas.parentElement;
    const button = panel.querySelector('.hero-shuffle');
    const shirt = panel.querySelector('.tshirt-preview');
    if (!button) return undefined;

    canvas.style.display = 'block';
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    const centre = el => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
    };
    const from = centre(button);
    const to = shirt ? centre(shirt) : from;
    // The artwork's own hues turned half way round the wheel, so they show against it, and bright,
    // since it has faded to the dark page before most of the burst has flown.
    const stops = palette?.length ? palette : ['#a6e000', '#2cd8fe', '#e6008c'];
    const colors = contrastPalette(
      stops.flatMap(c => [tinycolor(c).spin(150).toHexString(), tinycolor(c).spin(210).toHexString()]),
      0
    );
    const particles = makeParticles(from, to, colors);
    const ctx = canvas.getContext('2d');
    ctx.lineCap = 'round';

    // The whole split button kicks. The shorthand `scale`, so its hover lift (a transform) is
    // untouched.
    button.parentElement.animate(
      { scale: ['1', '0.94', '1.05', '0.99', '1'] },
      { duration: 480, easing: 'ease-out' }
    );

    let raf = 0;
    let last = 0;
    let t = 0;
    let landed = false;
    const frame = now => {
      // Its own clock, capped per frame, so the build this press starts cannot skip the burst.
      if (last) t += Math.min(0.034, (now - last) / 1000);
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, box.width, box.height);
      const alive = draw(ctx, particles, from, t);
      if (!landed && t >= LAND_FROM) {
        landed = true;
        impactRef.current?.();
      }
      if (alive) raf = requestAnimationFrame(frame);
      else canvas.style.display = 'none';
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      canvas.style.display = 'none';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [press]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute z-10"
      style={{
        display: 'none',
        left: -ROOM,
        top: -ROOM,
        width: `calc(100% + ${ROOM * 2}px)`,
        height: `calc(100% + ${ROOM * 2}px)`,
        maxWidth: 'none'
      }}
    />
  );
}
