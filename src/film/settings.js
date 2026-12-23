// The film's settings section, on the first chorus (2026-12-23): the seed never changes, and one control
// after another remakes the piece. Each control IS the frame while it is used -- styles as tabs that
// open, symmetry as a slider the width of the screen, colors as swatches that wipe down through the
// picture -- and every picture is what that setting really makes of this seed. It ends on the tom roll,
// the camera knocked back a hit at a time until everything just made is hanging in a wall.
import { generateArtwork } from '../render/generateArtwork';
import { drawNebula, prepareNebula } from '../render/nebula';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { drawLayeredStar } from '../render/starLayers';
import {
  H,
  W,
  clamp01,
  hit,
  inkOn,
  inksOf,
  lastOf,
  lerp,
  makePiece,
  mono,
  setType,
  wide
} from '../adBuilder/proof/kit';
import { BLACK, data, ease, fit, flood, spread, title, upright } from '../adBuilder/proof/shots';

// In the song's beats, on notes it really plays
const STYLE = 58;
const SYMMETRY = 62;
const PRINTED = 66;
const COLORS = 67;
const SWATCHES = 71;
const STARS = 72;
const SCOPES = 74;
const NEBULA = 76;
const DRAWN = 78;
const YOURS = 80;
const TOMS = [80.25, 80.5, 80.75, 81, 81.25, 81.5, 81.75, 82];
// The outline looks along the wall, a note at a time, and settles on the piece the film began with
const HOPS = [
  [82, 0, 0],
  [83, 1, 0],
  [83.5, 1, 1],
  [84, 0, 1],
  [84.75, -1, 1],
  [85.5, -1, 0],
  [86, -1, -1]
];
const DIVE = 86.4;

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const cap = s => s.toUpperCase();

/** @param {{ design: any, press: any, bpm: number, opening: any }} o */
export async function createSettings({ design, press, bpm, opening }) {
  const beat = 60 / bpm;
  const { inks, look, plateOf } = opening;
  const [amber, coral, teal, violet] = inks;
  const vary = (geometry, colors = design.colors) => ({
    ...design,
    colors,
    settings: { geometry: { ...design.settings.geometry, ...geometry } }
  });

  /* ---------- everything it shows, made once ---------- */

  const styles = [];
  for (const style of ['lattice', 'flower', 'golden', 'mosaic'])
    styles.push({ ...(await makePiece(vary({ style }), W, H)), name: style });
  // Symmetry, from the petals adrift to the whole mandala. The middle goes down first
  const steps = [];
  for (const [at, value] of [
    [62, 0],
    [63, 0.25],
    [64, 0.5],
    [64.75, 0.75],
    [65.5, 1]
  ])
    steps.push({
      at,
      value,
      ...(await makePiece(vary({ style: 'flower', coherence: value }), W, H, { lines: true }))
    });
  const mandala = steps[steps.length - 1];
  const palettes = [];
  for (const { name, colors } of PALETTE_PRESETS)
    palettes.push({ ...(await makePiece(vary({}, colors), W, H)), name, colors });
  const named = n => palettes.find(p => p.name === n);
  const turns = ['Aurora', 'Plasma', 'Solar', 'Glacial', 'Spectrum'].map(named);
  const drawn = [];
  for (const [at, nebulaStyle, label] of [
    [78, 'contours', 'CONTOURS'],
    [78.75, 'lines', 'LINES'],
    [79.25, 'halftone', 'HALFTONE'],
    [79.625, 'hexagons', 'COLUMNS']
  ])
    drawn.push({ at, label, ...(await makePiece(vary({ nebulaStyle, nebulaFront: true }), W, H)) });
  const gases = [];
  for (const nebulaShape of ['cloud', 'swirl', 'spiral', 'kaleidoscope']) {
    const d = vary({ nebulaShape });
    const cfg = generateArtwork(d.seed, W, H, d.colors, d.settings);
    await prepareNebula(cfg);
    const layer = canvas(W, H);
    drawNebula(layer.getContext('2d'), cfg);
    const dark = gases.length === 1 || gases.length === 2;
    const art = canvas(W / 2, H / 2);
    const g = art.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(
      press(plateOf(layer), {
        how: 'dots',
        ink: dark ? [BLACK, BLACK, violet] : [violet, violet, BLACK],
        cell: 26
      }),
      0,
      0,
      W / 2,
      H / 2
    );
    gases.push({ name: nebulaShape, art, ink: dark ? violet : BLACK });
  }
  const mine = await makePiece(
    vary(
      { style: 'golden', coherence: 0.75, nebulaStyle: 'halftone', nebulaFront: true },
      named('Plasma').colors
    ),
    W,
    H
  );
  const star = (style, telescope, size) => {
    const c = canvas(size * 4, size * 4);
    const g = c.getContext('2d');
    // Twice, so its finest lines hold up as flat black
    for (let k = 0; k < 2; k++)
      drawLayeredStar(g, size * 2, size * 2, size, look.u, { ...look, telescope, style, seed: 3 });
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = BLACK;
    g.fillRect(0, 0, c.width, c.height);
    return c;
  };
  const kinds = ['photo', 'chord', 'mirror', 'orbit', 'echo', 'pixel', 'spiro', 'lens'].map(
    name => ({
      name,
      art: star(name, 'hubble', 190)
    })
  );
  const scopes = [
    [74, 'hubble', amber],
    [74.75, 'webb', coral],
    [75.5, 'roman', violet]
  ].map(([at, name, ink]) => ({
    at,
    name: String(name),
    ink: String(ink),
    art: star('photo', name, 520)
  }));

  const order = (g, text, t, at, { x = 96, y = 84, w = 900, h = 132, fill = '#ffffff' } = {}) =>
    title(g, { t, at, words: [[text, at + 0.05]], x, y, w, h, fill });

  /* ---------- the controls ---------- */

  // Styles, as four tabs: one opens on each beat and squeezes the rest to their spines
  const TAB = 190;
  const SPINE = 86;
  const tabs = (g, b, t, at) => {
    const open = styles.map((_, i) => {
      const into = hit((b - i) / 0.42);
      return i === 0 ? 1 - hit((b - 1) / 0.42) : into * (1 - hit((b - i - 1) / 0.42));
    });
    if (b >= 3) open[3] = hit((b - 3) / 0.42);
    const sum = open.reduce((a, v) => a + v, 0) || 1;
    let x = 0;
    styles.forEach((s, i) => {
      const w = TAB + ((W - TAB * 4) * open[i]) / sum;
      const ink = inks[i % 4];
      g.save();
      g.beginPath();
      g.rect(x, 0, w + 1, H);
      g.clip();
      // The picture stays put behind its opening, its middle in view
      const z = 1.12 - 0.08 * open[i];
      const mid = x + SPINE + (w - SPINE) / 2;
      g.drawImage(s.art, mid - (W * z) / 2, H / 2 - (H * z) / 2, W * z, H * z);
      g.fillStyle = open[i] > 0.5 ? BLACK : ink;
      g.fillRect(x, 0, SPINE, H);
      g.restore();
      upright(g, cap(s.name), x + 64, H - 40, {
        t,
        at: at - 1,
        size: 60,
        fill: open[i] > 0.5 ? ink : BLACK
      });
      const now = Math.floor(clamp01(b / 4) * 3.999);
      if (now === i)
        data(g, [`${s.shapes} SHAPES`], x + SPINE + 40, H - 70, {
          t,
          at: at + (i + 0.35) * beat,
          size: 40,
          fill: '#ffffff'
        });
      x += w;
    });
    order(g, 'CHANGE THE STYLE', t, at + 0.3 * beat, { x: W - 96 - 900 });
  };

  // Symmetry, as a slider the width of the frame, its handle sliding from note to note
  const slider = (g, value, y, color, back) => {
    const [x0, x1] = [96, W - 96];
    g.fillStyle = back;
    g.fillRect(x0, y - 7, x1 - x0, 14);
    g.fillStyle = color;
    g.fillRect(x0, y - 7, (x1 - x0) * value, 14);
    for (let i = 0; i <= 40; i++)
      g.fillRect(lerp(x0, x1, i / 40) - 1.5, y + 30, 3, i % 10 ? 14 : 34);
    const x = lerp(x0, x1, value);
    g.fillRect(x - 28, y - 58, 56, 116);
    g.fillStyle = back;
    g.fillRect(x - 3, y - 34, 6, 68);
  };
  const valueAt = now => {
    let v = 0;
    steps.forEach((s, i) => {
      if (i) v += (s.value - steps[i - 1].value) * hit((now - s.at + 0.12) / 0.5);
    });
    return v;
  };
  const number = (g, text, x, y, size, fill) => {
    g.save();
    g.fillStyle = fill;
    g.font = wide(size, 900);
    g.textAlign = 'right';
    g.fillText(text, x, y);
    g.restore();
  };
  const symmetry = (g, b, t, at) => {
    flood(g, teal);
    const now = SYMMETRY + b;
    const s = steps[lastOf(steps, k => now >= k.at)];
    const since = now - s.at;
    const z = 1 + 0.07 * (1 - hit(since / 0.7));
    const n = Math.ceil(hit(since / 0.55) * s.paths.length);
    g.save();
    g.translate(W / 2, H / 2 - 40);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    g.lineWidth = 3.5;
    g.lineJoin = 'round';
    g.strokeStyle = BLACK;
    g.fillStyle = '#ffffff';
    if (since < 0.5) for (let i = Math.max(0, n - 10); i < n; i++) g.fill(s.paths[i]);
    for (let i = 0; i < n; i++) g.stroke(s.paths[i]);
    g.restore();
    g.fillStyle = teal;
    g.fillRect(0, H - 210, W, 210);
    const v = valueAt(now);
    slider(g, v, H - 118, BLACK, '#ffffff');
    const box = 580;
    g.fillStyle = BLACK;
    g.fillRect(W - 96 - box, 84, box, 190);
    number(g, `${Math.round(v * 100)}%`, W - 96 - 28, 232, 150, teal);
    order(g, 'TURN UP SYMMETRY', t, at + 0.2 * beat, { fill: BLACK });
  };
  const bloom = spread('film-bloom', W / 2, H / 2);
  const printed = (g, b, t, at) => {
    if (b < 0.6) symmetry(g, PRINTED - SYMMETRY, t, SYMMETRY * beat);
    bloom(g, b / 0.5, mandala.art);
    slider(g, 1, H - 118, BLACK, '#ffffff');
    data(g, [`${mandala.shapes} SHAPES, IN STEP`], 96, 130, {
      t,
      at: at + 0.2 * beat,
      size: 44,
      fill: '#ffffff'
    });
  };

  // Colors: a palette comes down through the picture, a bar to each of its colors, and leaves the
  // piece remade above it
  const recolor = (g, b, t, at) => {
    const k = Math.min(3, Math.floor(b));
    const p = b - k;
    const [was, next] = [turns[k], turns[k + 1]];
    const n = next.colors.length;
    const w = W / n;
    g.drawImage(p < 0.75 ? was.art : next.art, 0, 0);
    if (p < 0.75)
      next.colors.forEach((c, i) => {
        const x = i * w;
        const low = H * hit((p - i * 0.035) / 0.26);
        const high = H * hit((p - 0.2 - i * 0.035) / 0.3);
        if (high > 0) g.drawImage(next.art, x, 0, w + 1, high, x, 0, w + 1, high);
        g.fillStyle = c;
        g.fillRect(x, high, w + 1, low - high);
      });
    // The palette itself, along the bottom, with its name
    const y = H - 190;
    const shown = p > 0.3 || k === 0 ? next : was;
    const m = shown.colors.length;
    const long = 900;
    shown.colors.forEach((c, i) => {
      const q = hit((p - 0.3 - i * 0.04) / 0.2);
      g.fillStyle = c;
      g.fillRect(96 + (i * long) / m, y + 100 * (1 - q), long / m + 1, 100 * q);
      if (q === 1) {
        g.fillStyle = inkOn(c);
        g.font = mono(24);
        g.fillText(cap(c), 96 + (i * long) / m + 12, y + 84);
      }
    });
    const on = at + (k + 0.28) * beat;
    g.fillStyle = BLACK;
    g.fillRect(96, y - 176, long, 176);
    setType(g, cap(shown.name), 96 + 36, y - 40, {
      font: wide(Math.min(140, fit(g, cap(shown.name), long - 72, 110)), 900),
      fill: '#ffffff',
      t,
      at: on,
      secs: 0.14
    });
    order(g, 'SWAP THE COLORS', t, at + 0.35 * beat, { x: W - 96 - 860, w: 860 });
  };
  const every = (g, b, t) => {
    flood(g, BLACK);
    const z = lerp(1.35, 1, hit(b / 0.8));
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    palettes.forEach((p, i) => {
      const q = hit((b - ((i * 5) % 8) * 0.05) / 0.25);
      if (q <= 0) return;
      const [x, y] = [(i % 4) * 480, Math.floor(i / 4) * 540];
      // Tall tiles: the middle of each piece
      g.drawImage(p.art, W / 2 - 480, 0, 960, H, x + 4, y + 4 + 266 * (1 - q), 472, 532 * q);
      if (q > 0.9) data(g, [cap(p.name)], x + 28, y + 500, { t: t + 9, size: 28, fill: '#ffffff' });
    });
    g.restore();
  };

  // Stars, a kind to every hi-hat
  const grid = (g, b, t, at) => {
    flood(g, BLACK);
    const pale = [amber, teal, coral, violet];
    kinds.forEach((k, i) => {
      const since = b - i * 0.25;
      if (since <= 0) return;
      const p = hit(since / 0.3);
      const [x, y] = [(i % 4) * 480, Math.floor(i / 4) * 540];
      g.save();
      g.beginPath();
      g.rect(x, y + (i % 2 ? 540 * (1 - p) : 0), 481, 541 * p);
      g.clip();
      g.fillStyle = pale[(i + Math.floor(i / 4)) % 4];
      g.fillRect(x, y, 481, 541);
      g.translate(x + 240, y + 250);
      g.rotate(0.5 * (1 - hit(since / 0.8)) + 0.06 * since);
      const s = k.art.width * lerp(1.5, 0.96, hit(since / 0.5));
      g.drawImage(k.art, -s / 2, -s / 2, s, s);
      g.restore();
      data(g, [cap(k.name)], x + 28, y + 500, {
        t,
        at: at + (i * 0.25 + 0.15) * beat,
        size: 30,
        fill: '#ffffff'
      });
    });
  };
  const scope = (g, b, t) => {
    const now = SCOPES + b;
    const k = scopes[lastOf(scopes, s => now >= s.at)];
    const since = now - k.at;
    flood(g, k.ink);
    g.save();
    g.translate(W * 0.64, H / 2);
    g.rotate(0.35 * (1 - hit(since / 0.5)) + 0.03 * since);
    const s = k.art.width * (lerp(1.7, 1.05, hit(since / 0.45)) + 0.03 * since);
    g.drawImage(k.art, -s / 2, -s / 2, s, s);
    g.restore();
    const size = fit(g, 'HUBBLE', 760, 170);
    setType(g, cap(k.name), 96, H - 110, {
      font: wide(size, 900),
      fill: BLACK,
      t,
      at: k.at * beat + 0.03,
      secs: 0.12
    });
    data(g, ['TELESCOPE'], 104, H - 290, { t, at: k.at * beat + 0.05, fill: BLACK, size: 34 });
    order(g, 'PICK THE STARS', t, (SCOPES + 0.15) * beat, { w: 780, fill: BLACK });
  };

  // The nebula: four shapes it can take, then four ways it can be drawn
  const shapes = (g, b, t, at) => {
    flood(g, BLACK);
    gases.forEach((s, i) => {
      const since = b - i * 0.5;
      const p = hit(since / 0.35);
      if (p <= 0) return;
      const [x, y] = [(i % 2) * (W / 2), Math.floor(i / 2) * (H / 2)];
      const z = 1.12 - 0.08 * hit(since / 0.8) + 0.02 * since;
      const [w, h] = [W / 2, H / 2];
      g.save();
      g.beginPath();
      g.rect(i % 2 ? x + w * (1 - p) : x, y, w * p, h);
      g.clip();
      g.drawImage(s.art, x + (w - w * z) / 2, y + (h - h * z) / 2, w * z, h * z);
      g.restore();
      data(g, [cap(s.name)], x + 40, i < 2 ? 88 : H - 50, {
        t,
        at: at + (i * 0.5 + 0.12) * beat,
        size: 44,
        fill: s.ink === BLACK ? violet : BLACK,
        back: s.ink
      });
    });
    order(g, 'SHAPE THE NEBULA', t, at + 0.9 * beat, {
      x: (W - 960) / 2,
      w: 960,
      y: (H - 150) / 2,
      h: 150
    });
  };
  const styled = (g, b, t) => {
    const now = DRAWN + b;
    const k = drawn[lastOf(drawn, s => now >= s.at)];
    g.drawImage(
      press(k.art, { zoom: 1.9 - 0.12 * ease(b / 2), pin: [0.27, 0.3], x: W / 2, y: H * 0.45 }),
      0,
      0
    );
    const y = H - 250;
    g.fillStyle = BLACK;
    g.fillRect(96, y, 900, 166);
    setType(g, k.label, 132, y + 126, {
      font: wide(fit(g, 'HALFTONE', 828, 100), 900),
      fill: violet,
      t,
      at: k.at * beat,
      secs: 0.1
    });
  };

  /* ---------- the wall ---------- */

  // Everything the section made, the last one in the middle, on tiles as big as the frame
  const small = art => {
    const c = canvas(640, 360);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(art, 0, 0, 640, 360);
    return c;
  };
  const pool = [...styles, ...steps, ...palettes, ...drawn].map(p => small(p.art));
  const mineSmall = small(mine.art);
  const first = small(opening.piece.art);
  const [key] = inksOf(named('Plasma').colors);
  const GAP = 60;
  const wall = (g, b, t, at) => {
    flood(g, BLACK);
    const now = YOURS + b;
    const back = TOMS.reduce((n, h) => n + hit((now - h) / 0.3), 0) / TOMS.length;
    const dive = ease(now - DIVE);
    const far = Math.log(0.2 * (1 - 0.012 * clamp01((now - 82) / 5) * 5));
    const z = Math.exp(lerp(lerp(0, far, back), 0, dive));
    const [tw, th] = [W + GAP, H + GAP];
    const [cols, rows] = [Math.ceil(0.5 / z) + 1, Math.ceil(0.5 / z) + 1];
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.rotate(-0.05 * back * (1 - dive));
    const [, homeC, homeR] = HOPS[HOPS.length - 1];
    // The tile it dives to keeps its place on screen until the frame has closed on it
    const go = 1 - ((1 - dive) * Math.exp(far)) / z;
    g.translate(-homeC * tw * (dive > 0 ? go : 0), -homeR * th * (dive > 0 ? go : 0));
    // Dim while the camera is knocked back, or bright tiles rushing past flicker; lit by the crash
    // And dark again once one is picked, for the same reason
    const lit = (0.22 + 0.78 * hit((now - 82) / 0.5)) * (1 - 0.84 * hit((now - 86) / 0.4));
    for (let r = -rows; r <= rows; r++)
      for (let c = -cols; c <= cols; c++) {
        if (!r && !c) continue;
        const i = (((c * 7 + r * 11) % pool.length) + pool.length) % pool.length;
        const home = c === homeC && r === homeR;
        g.globalAlpha = home ? Math.max(lit, clamp01((now - 82) / 0.3)) : lit;
        const pic = home ? (z > 0.4 ? opening.piece.art : first) : pool[i];
        g.drawImage(pic, c * tw - W / 2, r * th - H / 2, W, H);
      }
    g.globalAlpha = now < 86 ? 1 : lit;
    g.drawImage(z > 0.4 ? mine.art : mineSmall, -W / 2, -H / 2, W, H);
    g.globalAlpha = 1;
    if (now > 82) {
      let [c, r] = [0, 0];
      for (const [at, hc, hr] of HOPS) {
        const p = hit((now - at) / 0.28);
        c += (hc - c) * p;
        r += (hr - r) * p;
      }
      g.lineWidth = (18 * hit((now - 82) / 0.4) * (1 - dive)) / z;
      g.strokeStyle = '#ffffff';
      if (dive < 1) g.strokeRect(c * tw - W / 2, r * th - H / 2, W, H);
    }
    g.restore();
    title(g, {
      t,
      at: at + 0.02,
      off: 87.5 * beat,
      words: [
        ['MAKE IT YOURS', at + 0.05],
        ['KEEP YOUR FAVORITE', 84 * beat]
      ],
      x: 96,
      w: 860,
      y: H - 220,
      h: 132,
      fill: '#ffffff'
    });
    if (now > 82)
      title(g, {
        t,
        at: 82.4 * beat,
        off: 85.4 * beat,
        words: [['ALL FROM ONE SEED', 82.5 * beat]],
        x: W - 96 - 960,
        w: 960,
        y: 84,
        h: 132,
        fill: key
      });
  };

  /** @type {[number, Function, string[]?][]} */
  const cuts = [
    [STYLE, tabs, [BLACK, amber]],
    [SYMMETRY, symmetry, [teal]],
    [PRINTED, printed],
    [COLORS, recolor],
    [SWATCHES, every, [BLACK]],
    [STARS, grid, [BLACK, amber]],
    [SCOPES, scope, [amber]],
    [NEBULA, shapes, [BLACK, violet]],
    [DRAWN, styled, [violet]],
    [YOURS, wall, [key]]
  ];
  return { cuts };
}
