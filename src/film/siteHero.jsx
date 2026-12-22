// The site mockup's playable homepage hero (2026-12-22). The artwork fills the hero behind
// everything and the blocks sit over it. The layout holds still: Generate changes the art, the
// colours and the shirt, never where things are (it dealt a new layout each time at first, and
// Aaron found that "odd and without purpose"). Blocks move for one reason: the one being used gets
// the room (`focus`: playing with the shirt, tapping a colour), and going back to the art gives it
// back. Besides that, only the divider and a fully charged shirt move them. Dev-server only, like the rest of the mockup.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import tinycolor from 'tinycolor2';
import TshirtPreview from '../components/TshirtPreview';
import { useStudio } from '../context/StudioContext';
import { generateArtwork } from '../render/generateArtwork';
import { randomSeed } from '../render/prng';
import { shuffleDesign } from '../render/shuffleDesign';
import { resolveDesignPalette } from '../render/resolvedPalette';

const RULE = 3;
const PHONE = 760;
const BLOCKS = ['gen', 'shuffle', 'save', 'spec', 'tee', 'handle'];
const HANDLE = 48;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;

/* ---------- designs ---------- */

// Hero pieces always carry their colours outright. A piece on automatic colours rolls its palette
// from the seed, and handing that palette back as a chosen one changes the composition; with the
// colours stated from the start, swapping one leaves every shape and star where it was.
export function pinned(seed, colors, settings) {
  const list = colors.length > 1 ? colors : resolveDesignPalette(generateArtwork(seed, 1080, 1080, colors, settings));
  return generateArtwork(seed, 1080, 1080, list.slice(0, 6), settings);
}

/* ---------- layout ---------- */

// Where every block goes, for a hero of W x H. `open` is the divider: 0 is the layout at rest,
// 1 gives the artwork everything but a slim Generate, below 0 the side blocks grow instead.
function layout(W, H, open, focus = null) {
  const out = {};
  const o = Math.max(0, open);
  if (W < PHONE) {
    const act = 64;
    const gen = Math.round(W * 0.2 + 28);
    const row = Math.round(clamp(H * 0.3, 160, 220) * (focus ? 1.3 : 1) * (1 - Math.min(0, open)));
    const seen = Math.round(row * (1 - o));
    const free = H - act - gen - RULE * 2;
    const half = (W - RULE) / 2;
    out.gen = [0, free + RULE, W, gen];
    out.shuffle = [0, H - act, half, act];
    out.save = [half + RULE, H - act, half, act];
    const y = free - seen;
    const sw = Math.round((W - RULE) * (focus === 'tee' ? 0.36 : focus ? 0.64 : 0.5));
    out.spec = [0, y, sw, row];
    out.tee = [sw + RULE, y, W - sw - RULE, row];
    out.win = [0, 0, W, y];
    out.handle = [W - HANDLE, y - HANDLE - RULE, HANDLE, HANDLE];
    out.drag = { axis: 'y', span: row };
    return out;
  }
  const act = 150;
  const gw = W - (act + RULE) * 2;
  const gen = Math.round(clamp(gw * 0.158 + 40, 130, H * 0.34) * mix(1, 0.5, o));
  const h = H - gen - RULE;
  out.gen = [0, h + RULE, gw, gen];
  out.shuffle = [gw + RULE, h + RULE, act, gen];
  out.save = [gw + RULE * 2 + act, h + RULE, act, gen];
  const main = Math.round(clamp(W * 0.26, 290, 400) * (focus === 'tee' ? 1.35 : 1) * (1 - Math.min(0, open)));
  const seen = main * (1 - o);
  const split = Math.round(h * (focus === 'tee' ? 0.76 : focus ? 0.4 : 0.64));
  out.tee = [W - seen, 0, main, split];
  out.spec = [W - seen, split + RULE, main, h - split - RULE];
  out.win = [0, 0, W - seen, h];
  out.handle = [W - seen - HANDLE - RULE, h - HANDLE - RULE, HANDLE, HANDLE];
  out.drag = { axis: 'x', span: main };
  return out;
}

/* ---------- the springs ---------- */

// One spring per edge of every block, plus a loose one per block for being thrown about. Runs only
// while something is moving.
function createStage(nodes, onFrame) {
  const keys = [...BLOCKS, 'win'];
  const s = Object.fromEntries(
    keys.map(k => [k, { p: null, v: [0, 0, 0, 0], to: null, wait: 0, ox: 0, oy: 0, vx: 0, vy: 0, r: 0, vr: 0 }])
  );
  let charge = 0;
  let tight = false;
  let running = false;
  const paint = () => {
    for (const k of BLOCKS) {
      const b = s[k];
      const n = nodes[k];
      if (!b.p || !n) continue;
      const j = charge * charge * 7;
      const jx = j && k !== 'handle' ? (Math.random() - 0.5) * j : 0;
      const jy = j && k !== 'handle' ? (Math.random() - 0.5) * j : 0;
      n.style.width = `${Math.max(0, b.p[2]).toFixed(1)}px`;
      n.style.height = `${Math.max(0, b.p[3]).toFixed(1)}px`;
      n.style.transform = `translate(${(b.p[0] + b.ox + jx).toFixed(2)}px, ${(b.p[1] + b.oy + jy).toFixed(2)}px) rotate(${b.r.toFixed(3)}deg)`;
    }
    onFrame(s, charge);
  };
  const tick = (_t, ms) => {
    const dt = Math.min(0.034, ms / 1000);
    let busy = charge > 0;
    const steps = 4;
    const h = dt / steps;
    const [k1, c1] = tight ? [1600, 80] : [330, 25];
    for (const key of keys) {
      const b = s[key];
      if (!b.p) continue;
      if (b.wait > 0) {
        b.wait -= dt;
        busy = true;
      } else {
        for (let i = 0; i < 4; i++) {
          for (let n = 0; n < steps; n++) {
            b.v[i] += ((b.to[i] - b.p[i]) * k1 - b.v[i] * c1) * h;
            b.p[i] += b.v[i] * h;
          }
          if (Math.abs(b.to[i] - b.p[i]) > 0.05 || Math.abs(b.v[i]) > 1) busy = true;
          else {
            b.p[i] = b.to[i];
            b.v[i] = 0;
          }
        }
      }
      for (let n = 0; n < steps; n++) {
        b.vx += (-b.ox * 150 - b.vx * 9) * h;
        b.vy += (-b.oy * 150 - b.vy * 9) * h;
        b.vr += (-b.r * 150 - b.vr * 9) * h;
        b.ox += b.vx * h;
        b.oy += b.vy * h;
        b.r += b.vr * h;
      }
      if (Math.abs(b.ox) + Math.abs(b.oy) + Math.abs(b.r) * 5 > 0.1 || Math.abs(b.vx) + Math.abs(b.vy) > 2) busy = true;
      else b.ox = b.oy = b.r = b.vx = b.vy = b.vr = 0;
    }
    paint();
    if (!busy) {
      running = false;
      gsap.ticker.remove(tick);
    }
  };
  const wake = () => {
    if (running) return;
    running = true;
    gsap.ticker.add(tick);
  };
  return {
    to(rects, { snap = false, stagger = 0, order = keys, drag = false } = {}) {
      tight = drag;
      for (const k of keys) {
        const b = s[k];
        b.to = rects[k].slice();
        if (snap || !b.p) {
          b.p = rects[k].slice();
          b.v = [0, 0, 0, 0];
        }
        b.wait = stagger * Math.max(0, order.indexOf(k));
      }
      if (snap) paint();
      wake();
    },
    // Start these blocks somewhere else, to arrive from there
    from(rects) {
      for (const k of Object.keys(rects)) s[k].p = rects[k].slice();
      paint();
    },
    charge(v) {
      charge = v;
      wake();
    },
    // Throw every block away from a point
    blast(x, y, power) {
      for (const k of BLOCKS) {
        const b = s[k];
        if (!b.p || k === 'tee') continue;
        const dx = b.p[0] + b.p[2] / 2 - x;
        const dy = b.p[1] + b.p[3] / 2 - y;
        const d = Math.hypot(dx, dy) || 1;
        const f = (power * 900) / (1 + d / 900);
        b.vx += (dx / d) * f;
        b.vy += (dy / d) * f;
        b.vr += (Math.random() - 0.5) * power * 70;
      }
      wake();
    },
    now: k => s[k].p,
    stop() {
      gsap.ticker.remove(tick);
    }
  };
}

/* ---------- GENERATE ---------- */

const WORD = 'GENERATE';
const AXIS = [
  [62.5, 'extra-condensed'],
  [75, 'condensed'],
  [87.5, 'semi-condensed'],
  [100, 'normal'],
  [112.5, 'semi-expanded'],
  [125, 'expanded']
];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVXYZ';

// Archivo's own width axis, played live: each letter owns a slot and takes whatever width fills it.
// Slots widen under the pointer, and while a piece is being made the letters scramble at full size.
export function createWord(box, letters) {
  let widths = null;
  const slot = WORD.split('').map(() => ({ w: 1, v: 0 }));
  const glyph = WORD.split('');
  let px = null;
  let busy = false;
  let since = 0;
  let clock = 0;
  let next = 0;
  let live = true;
  let running = false;
  const measure = () => {
    const g = document.createElement('canvas').getContext('2d');
    widths = {};
    for (const [, name] of AXIS) {
      g.font = `900 ${name} 100px Archivo`;
      for (const c of ALPHABET) (widths[c] ??= []).push(g.measureText(c).width / 100);
    }
  };
  const stretchFor = (c, w) => {
    const t = widths[c];
    if (w <= t[0]) return AXIS[0][0];
    for (let i = 1; i < t.length; i++)
      if (w <= t[i]) return mix(AXIS[i - 1][0], AXIS[i][0], (w - t[i - 1]) / (t[i] - t[i - 1] || 1));
    return 125;
  };
  const draw = dt => {
    if (!widths) return false;
    const W = box.clientWidth;
    const H = box.clientHeight;
    if (W < 10 || H < 10) return false;
    const style = getComputedStyle(box);
    const padX = parseFloat(style.paddingLeft);
    const padY = parseFloat(style.paddingTop);
    const inner = W - padX * 2;
    const mid = [...WORD].reduce((a, c) => a + widths[c][2], 0);
    const size = Math.min((H - padY * 2) / 0.7, inner / mid);
    // How much room each letter wants
    let x = 0;
    const total = slot.reduce((a, s) => a + s.w, 0);
    let moving = busy;
    const want = slot.map((s, i) => {
      const natural = widths[WORD[i]][3];
      const c = padX + ((x + s.w / 2) / total) * inner;
      x += s.w;
      let k = 1;
      if (busy) k += 0.55 * Math.sin(clock * 13 - i * 0.95);
      else if (px !== null) k += 1.5 * Math.exp(-(((c - px) / (inner * 0.13)) ** 2)) - 0.3;
      return natural * k;
    });
    slot.forEach((s, i) => {
      for (let n = 0; n < 4; n++) {
        s.v += ((want[i] - s.w) * 420 - s.v * 24) * (dt / 4);
        s.w += s.v * (dt / 4);
      }
      if (Math.abs(want[i] - s.w) > 0.002 || Math.abs(s.v) > 0.02) moving = true;
    });
    // Share the width out, holding every slot to what its letter can really be drawn at
    const lo = slot.map((_, i) => widths[glyph[i]][0] * size);
    const hi = slot.map((_, i) => widths[glyph[i]][5] * size);
    const got = slot.map(() => 0);
    let free = inner;
    let open = slot.map((_, i) => i);
    for (let pass = 0; pass < 5 && open.length; pass++) {
      const sum = open.reduce((a, i) => a + Math.max(0.05, slot[i].w), 0);
      const fixed = open.filter(i => {
        const w = (Math.max(0.05, slot[i].w) / sum) * free;
        got[i] = clamp(w, lo[i], hi[i]);
        return got[i] !== w;
      });
      if (!fixed.length) break;
      free -= fixed.reduce((a, i) => a + got[i], 0);
      open = open.filter(i => !fixed.includes(i));
    }
    const used = got.reduce((a, b) => a + b, 0);
    const gap = Math.max(0, (inner - used) / (WORD.length - 1));
    box.style.fontSize = `${size.toFixed(1)}px`;
    let at = padX;
    letters.forEach((n, i) => {
      if (n.textContent !== glyph[i]) n.textContent = glyph[i];
      n.style.fontStretch = `${stretchFor(glyph[i], got[i] / size).toFixed(1)}%`;
      n.style.transform = `translateX(${at.toFixed(1)}px)`;
      at += got[i] + gap;
    });
    return moving;
  };
  const tick = (_t, ms) => {
    const dt = Math.min(0.034, ms / 1000);
    clock += dt;
    if (busy || since > 0) {
      next -= dt;
      if (next <= 0) {
        next = 0.045;
        // Settles left to right once the piece is in
        const done = busy ? 0 : Math.ceil((1 - since / 0.36) * WORD.length);
        for (let i = 0; i < WORD.length; i++)
          glyph[i] = i < done ? WORD[i] : ALPHABET[(Math.random() * ALPHABET.length) | 0];
      }
      if (!busy) {
        since -= dt;
        if (since <= 0) for (let i = 0; i < WORD.length; i++) glyph[i] = WORD[i];
      }
    }
    if (!draw(dt) && since <= 0) {
      running = false;
      gsap.ticker.remove(tick);
    }
  };
  const wake = () => {
    if (running || !live) return;
    running = true;
    gsap.ticker.add(tick);
  };
  const ready = () => {
    if (!live) return;
    measure();
    slot.forEach((s, i) => (s.w = widths[WORD[i]][3]));
    draw(0);
    wake();
  };
  document.fonts.load('900 expanded 100px Archivo').then(ready, ready);
  return {
    pointer(x) {
      if (calm()) return;
      px = x;
      wake();
    },
    busy(on) {
      if (calm() || on === busy) return;
      busy = on;
      if (!on) since = 0.36;
      wake();
    },
    resize: () => draw(0),
    stop() {
      live = false;
      gsap.ticker.remove(tick);
    }
  };
}

/* ---------- parts ---------- */

function Seed({ design, palette, onColor, onSeed, hint }) {
  const bits = [...design.seed].map(c => c.charCodeAt(0).toString(2).padStart(7, '0')).join('1');
  return (
    <div className="spec">
      <button className="seed" onClick={onSeed} aria-label={`Seed ${design.seed}. New seed, same colors`}>
        <span className="mono row">
          <span>SEED</span>
          <b>{design.seed}</b>
        </span>
        <svg className="barcode" viewBox={`0 0 ${bits.length} 10`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true">
          {[...bits].map((b, i) => b === '1' && <rect key={i} x={i} width="1.02" height="10" />)}
        </svg>
      </button>
      <div className="swatches">
        {palette.map((c, i) => (
          <button key={`${i}-${c}`} aria-label={`Change color ${c}`} style={{ background: c, animationDelay: `${i * 35}ms` }} onClick={() => onColor(i)} />
        ))}
      </div>
      {hint && <p className="mono hint">Tap a color</p>}
    </div>
  );
}

/* ---------- the hero ---------- */

export default function PlayHero({ onShown, go }) {
  const { currentDesign, setCurrentDesign, chosenSettings, renderDesignBlob } = useStudio();
  const root = useRef(null);
  const canvas = useRef(null);
  const teeInner = useRef(null);
  const nodes = useRef(/** @type {any} */ ({}));
  const letters = useRef([]);
  const stage = useRef(null);
  const word = useRef(null);
  const live = useRef({ open: 0, focus: null, W: 0, H: 0, busy: false, again: null, landed: false, next: 'new', started: 0 });
  const [phone] = useState(() => innerWidth < PHONE);
  const [shown, setShown] = useState(currentDesign);
  const [busy, setBusy] = useState(true);
  const [landed, setLanded] = useState(false);
  const [open, setOpen] = useState(0);
  const [saved, setSaved] = useState(false);
  const [touched, setTouched] = useState(false);
  const palette = useMemo(() => resolveDesignPalette(shown), [shown]);
  const teeSize = phone ? 190 : 290;

  const place = opts => {
    const s = live.current;
    stage.current?.to(layout(s.W, s.H, s.open, s.focus), { ...opts, snap: opts?.snap || calm() });
  };

  const focus = on => {
    const s = live.current;
    if (s.focus === on || !s.landed) return;
    s.focus = on;
    place();
  };

  // Springs, the word, and the size of the room
  useLayoutEffect(() => {
    const s = live.current;
    const el = root.current;
    const art = canvas.current;
    const onFrame = (b, charge) => {
      const w = b.win.p;
      const j = charge * charge * 5;
      art.style.transform = `translate(${(w[0] + w[2] / 2 - s.W / 2 + (Math.random() - 0.5) * j).toFixed(1)}px, ${(w[1] + w[3] / 2 - s.H / 2 + (Math.random() - 0.5) * j).toFixed(1)}px)`;
      const t = b.tee.p;
      if (teeInner.current) teeInner.current.style.transform = `translate(-50%, -50%) scale(${(clamp(Math.min(t[2] / teeSize, (t[3] - 24) / teeSize), 0.4, 1.45) * 0.94).toFixed(3)})`;
      word.current?.resize();
    };
    stage.current = createStage(nodes.current, onFrame);
    word.current = createWord(nodes.current.gen, letters.current);
    const measure = () => {
      s.W = el.clientWidth;
      s.H = el.clientHeight;
      const rects = layout(s.W, s.H, s.open, s.focus);
      stage.current.to(rects, { snap: true });
      // Until the first piece is in, only Generate is on stage
      if (!s.landed && !calm()) {
        const away = {};
        for (const k of ['spec', 'tee', 'handle']) {
          const r = rects[k];
          away[k] = phone ? [r[0], s.H + 40, r[2], r[3]] : [s.W + 40, r[1], r[2], r[3]];
        }
        for (const k of ['shuffle', 'save']) away[k] = [rects[k][0], s.H + 40, rects[k][2], rects[k][3]];
        away.win = [0, 0, s.W, rects.win[3]];
        stage.current.to({ ...rects, ...away }, { snap: true });
      }
    };
    measure();
    word.current.busy(true);
    const ro = new ResizeObserver(() => (el.clientWidth !== s.W || el.clientHeight !== s.H) && measure());
    ro.observe(el);
    return () => {
      ro.disconnect();
      stage.current.stop();
      word.current.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The visit's opening piece rolls automatic colours; state them (see `pinned`)
  useEffect(() => {
    if (currentDesign.colors.length < 2) setCurrentDesign(pinned(currentDesign.seed, currentDesign.colors, currentDesign.settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render the piece off the page, then cut it in as a run of columns
  useEffect(() => {
    if (currentDesign.colors.length < 2) return undefined;
    const s = live.current;
    const c = canvas.current;
    let on = true;
    let raf = 0;
    let timer = 0;
    (async () => {
      const dpr = Math.min(2, devicePixelRatio);
      const w = Math.round(s.W * dpr);
      const h = Math.round(s.H * dpr);
      const img = await createImageBitmap(await renderDesignBlob(currentDesign, w, h));
      if (!on) return img.close();
      const hold = s.next === 'tune' || calm() ? 0 : 420 - (performance.now() - s.started);
      if (hold > 0) await new Promise(r => (timer = window.setTimeout(r, hold)));
      if (!on) return img.close();
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const first = !s.landed;
      s.landed = true;
      s.busy = false;
      setBusy(false);
      setLanded(true);
      setShown(currentDesign);
      onShown?.(currentDesign);
      word.current?.busy(false);
      if (first) place({ stagger: 0.07, order: ['win', 'tee', 'spec', 'shuffle', 'save', 'handle'] });
      const g = c.getContext('2d');
      if (calm()) {
        g.drawImage(img, 0, 0);
        img.close();
      } else {
        const cols = phone ? 10 : 18;
        const t0 = performance.now();
        const steps = 5;
        raf = requestAnimationFrame(function step(now) {
          const t = (now - t0) / 1000;
          for (let i = 0; i < cols; i++) {
            const p = clamp((t - i * 0.016) / 0.15, 0, 1);
            const y = Math.ceil((h * Math.ceil(p * steps)) / steps);
            const x = Math.floor((i * w) / cols);
            const cw = Math.min(w - x, Math.ceil(w / cols) + 1); // Safari draws nothing past the edge
            const top = i % 2 ? h - y : 0;
            if (y) g.drawImage(img, x, top, cw, y, x, top, cw, y);
          }
          if (t < 0.5) raf = requestAnimationFrame(step);
          else {
            g.drawImage(img, 0, 0);
            img.close();
          }
        });
      }
      if (s.again) {
        const go2 = s.again;
        s.again = null;
        go2();
      }
    })().catch(e => {
      if (!on) return;
      console.warn('Hero render failed:', e);
      s.busy = false;
      setBusy(false);
      word.current?.busy(false);
    });
    return () => {
      on = false;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentDesign]);

  const make = (kind, build) => {
    const s = live.current;
    if (s.busy || !s.landed) {
      // Pressed again before this one is in: run it straight after
      if (s.landed) s.again = () => make(kind, build);
      return;
    }
    s.next = kind;
    s.started = performance.now();
    setSaved(false);
    if (kind !== 'tune') {
      focus(null);
      s.busy = true;
      setBusy(true);
      word.current?.busy(true);
    }
    setCurrentDesign(build());
  };
  const generate = () => make('new', () => pinned(randomSeed(), chosenSettings.colors, { geometry: chosenSettings.geometry }));
  const shuffle = () =>
    make('new', () => {
      const picked = shuffleDesign(chosenSettings);
      return pinned(randomSeed(), picked.colors ?? chosenSettings.colors, { geometry: picked.geometry });
    });
  const newSeed = () => make('tune', () => pinned(randomSeed(), palette, currentDesign.settings));
  const changeColor = i => {
    setTouched(true);
    focus('spec');
    make('tune', () => {
      const from = tinycolor(palette[i]).toHsl();
      const next = tinycolor({ h: (from.h + 60 + Math.random() * 240) % 360, s: mix(0.65, 1, Math.random()), l: mix(0.4, 0.68, Math.random()) });
      return pinned(currentDesign.seed, palette.map((c, n) => (n === i ? next.toHexString() : tinycolor(c).toHexString())), currentDesign.settings);
    });
  };

  // The divider
  const setTo = (v, opts) => {
    live.current.open = v;
    setOpen(v);
    place(opts);
  };
  const grab = e => {
    const s = live.current;
    const from = { x: e.clientX, y: e.clientY, open: s.open };
    const { axis, span } = layout(s.W, s.H, s.open, s.focus).drag;
    let moved = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = e.currentTarget;
    const move = ev => {
      const d = axis === 'x' ? ev.clientX - from.x : ev.clientY - from.y;
      if (Math.abs(d) > 4) moved = true;
      if (moved) setTo(clamp(from.open + d / span, -0.45, 1), { drag: true });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      const v = live.current.open;
      if (!moved) setTo(from.open ? 0 : 1);
      else setTo(v > 0.55 ? 1 : Math.abs(v) < 0.12 ? 0 : v);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const nudge = e => {
    const step = { ArrowRight: 0.25, ArrowUp: 0.25, ArrowLeft: -0.25, ArrowDown: -0.25 }[e.key];
    if (step) setTo(clamp(live.current.open + step, -0.45, 1));
    else if (e.key === 'Enter' || e.key === ' ') setTo(live.current.open ? 0 : 1);
    else return;
    e.preventDefault();
  };

  // Holding the shirt charges it (TshirtPreview's own play). The blocks shake along and a full
  // charge throws them. Timings mirror the shirt's: 0.22s before it counts, 1.1s to full.
  const hold = e => {
    if (calm() || !e.target.closest('.tshirt-preview-btn')) return;
    const at = { x: e.clientX, y: e.clientY, t: performance.now() };
    let raf = requestAnimationFrame(function step(now) {
      const c = clamp((now - at.t - 220) / 1100, 0, 1);
      if (c > 0.1) focus('tee');
      stage.current.charge(c);
      raf = requestAnimationFrame(step);
    });
    const done = fire => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      const c = clamp((performance.now() - at.t - 220) / 1100, 0, 1);
      stage.current.charge(0);
      if (!fire || c < 0.35) return;
      const t = stage.current.now('tee');
      stage.current.blast(t[0] + t[2] / 2, t[1] + t[3] / 2, c >= 1 ? 2.4 : c * 0.9);
    };
    const move = ev => {
      if (Math.hypot(ev.clientX - at.x, ev.clientY - at.y) < 8) return;
      focus('tee');
      done(false);
    };
    const up = () => done(true);
    const cancel = () => done(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const at = name => el => {
    nodes.current[name] = el;
  };
  const followWord = e => word.current?.pointer(e.clientX - nodes.current.gen.getBoundingClientRect().left);
  return (
    <section className="play" ref={root}>
      <canvas ref={canvas} className="play-art" role="img" aria-label="The current artwork" onClick={() => focus(null)} />
      <div ref={at('spec')} className="cell block">
        <Seed design={shown} palette={palette} onColor={changeColor} onSeed={newSeed} hint={!touched} />
      </div>
      <div ref={at('tee')} className="cell block play-tee" onPointerDown={hold}>
        <div ref={teeInner} className="play-shirt">
          <TshirtPreview size={teeSize} waiting={busy} revealed={landed} onShopClick={() => go('shop')} />
        </div>
        <button className="tag" onClick={() => go('shop')}>
          Print it
        </button>
      </div>
      <button ref={at('shuffle')} className="cell block act shuffle" onClick={shuffle}>
        <span className="wide">Shuffle</span>
      </button>
      <button ref={at('save')} className="cell block act save" aria-pressed={saved} onClick={() => setSaved(v => !v)}>
        <span className="wide">{saved ? 'Saved' : 'Save'}</span>
      </button>
      <button
        ref={at('gen')}
        className="cell block play-gen"
        aria-label={busy ? 'Generating' : 'Generate'}
        onClick={generate}
        onPointerMove={followWord}
        onPointerLeave={() => word.current?.pointer(null)}
      >
        {[...WORD].map((c, i) => (
          <span key={i} aria-hidden="true" ref={el => (letters.current[i] = el)}>
            {c}
          </span>
        ))}
      </button>
      <div
        ref={at('handle')}
        className="block play-handle"
        role="separator"
        tabIndex={0}
        aria-label="Artwork size"
        aria-valuemin={-45}
        aria-valuemax={100}
        aria-valuenow={Math.round(open * 100)}
        onPointerDown={grab}
        onKeyDown={nudge}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {open > 0.5 ? <path d="M10 3v7H3M14 21v-7h7M10 10 3 3M14 14l7 7" /> : <path d="M3 10V3h7M21 14v7h-7M3 3l7 7M21 21l-7-7" />}
        </svg>
      </div>
    </section>
  );
}
