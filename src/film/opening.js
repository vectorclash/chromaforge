// The YouTube film, parts 1 and 2 (2026-12-23): eight characters type on in the dark, and everything
// that follows comes out of them -- shapes adrift that lock into a figure, stars that fly in and stop,
// the nebula -- each printed in one ink of its own, until the four plates close up into the artwork.
//
// In the Proof look (src/adBuilder/proof): an edit, a new full-frame idea every few beats, the camera
// always moving. The shapes are ONE event filmed from several places (drift.js), so the cuts between
// its cameras are true. Drawn from its time alone; every number on screen is the piece's own.
import tinycolor from 'tinycolor2';
import GeometricShape from '../components/Canvas/GeometricShape';
import LinearGradient from '../components/Canvas/LinearGradient';
import StarField from '../components/Canvas/StarField';
import { generateArtwork } from '../render/generateArtwork';
import { drawNebula, prepareNebula } from '../render/nebula';
import { makeRng } from '../render/prng';
import { DOT_R, STAR_LOD, drawLayeredStar } from '../render/starLayers';
import {
  H,
  PAPER,
  W,
  clamp01,
  hit,
  inkOn,
  lastOf,
  lerp,
  loadFonts,
  makePiece,
  mono,
  setFrame,
  setType,
  wide
} from '../adBuilder/proof/kit';
import { createPress, tonesOf } from '../adBuilder/proof/press';
import {
  BLACK,
  burst,
  corners,
  data,
  ease,
  flood,
  ruler,
  spread,
  title
} from '../adBuilder/proof/shots';
import { HOME, createDrift } from './drift';
import { createFilmGl } from './filmGl';

export const BPM = 80;
const TYPED = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5];
const SHAPES = 14;
const ALIGNED = 25; // the figure is whole, seen from its own viewpoint
const STARS = 27;
const NEBULA = 33;
const PLATES = 38;
const DROP = 42;
const TOTAL = 49;
const LOCKS = [17, 18, 19, 20, 20.5, 21, 21.5, 22, 22.5, 23, 23.5, 24, 24.5];
const STOPS = [27.5, 28, 28.5, 29, 29.5, 30, 30.5, 31, 31.5, 32];

/** Everything the stand-in track needs to land on, in seconds. */
export function openingNotes(bpm = BPM) {
  const beat = 60 / bpm;
  const at = list => list.map(b => b * beat);
  return {
    beat,
    seconds: TOTAL * beat,
    types: at(TYPED),
    locks: at(LOCKS),
    stars: at(STOPS),
    beatFrom: SHAPES * beat,
    hush: [(DROP - 2) * beat, DROP * beat],
    drop: DROP * beat
  };
}

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const num = n => n.toLocaleString('en-US');

/** @param {{ design: any, width?: number, height?: number, bpm?: number }} o */
export async function createOpening({ design, width = 1920, height = 1080, bpm = BPM }) {
  setFrame(width, height);
  await loadFonts();
  const beat = 60 / bpm;
  const { seed } = design;
  const cfg = generateArtwork(seed, W, H, design.colors ?? [], design.settings ?? null);
  await prepareNebula(cfg);
  const piece = await makePiece(design, W, H);
  // A plate each: shapes, stars, nebula, color
  const inks = [...piece.inks];
  while (inks.length < 4)
    inks.push(
      tinycolor(inks[inks.length - 2])
        .lighten(18)
        .toHexString()
    );
  const [cColor, cShapes, cStars, cNebula] = inks;
  const press = createPress();

  /* ---------- the layers ---------- */

  const ground = LinearGradient(cfg.gradientBackgroundConfig);
  const figure = cfg.geometryConfig ? GeometricShape(cfg.geometryConfig) : canvas(W, H);
  const field = cfg.starFieldConfig;
  const starLayer = StarField(field);
  const gas = canvas(W, H);
  drawNebula(gas.getContext('2d'), cfg);
  const onBlack = canvas(W, H);
  const gasBox = onBlack.getContext('2d');
  gasBox.fillStyle = '#000';
  gasBox.fillRect(0, 0, W, H);
  gasBox.drawImage(gas, 0, 0);
  const gasTones = tonesOf(onBlack);
  // The gas as a halftone wants it: dark where it is bright, its own range stretched to the full one
  const gasPlate = canvas(W, H);
  {
    const g = gasPlate.getContext('2d');
    g.drawImage(onBlack, 0, 0);
    const px = g.getImageData(0, 0, W, H);
    const d = px.data;
    const light = i => (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
    const some = [];
    for (let i = 0; i < d.length; i += 4 * 97) some.push(light(i));
    some.sort((a, b) => a - b);
    const [lo, hi] = [0.12, 0.985].map(q => some[Math.floor(q * (some.length - 1))]);
    for (let i = 0; i < d.length; i += 4)
      d[i] = d[i + 1] = d[i + 2] = 255 * (1 - clamp01((light(i) - lo) / Math.max(0.05, hi - lo)));
    g.putImageData(px, 0, 0);
  }

  // A layer in one ink: its own light and shade, as tints
  const separate = (layer, ink, { flat = false, alpha = 1 } = {}) => {
    const c = canvas(W, H);
    const g = c.getContext('2d');
    g.drawImage(layer, 0, 0);
    if (!flat) {
      g.globalCompositeOperation = 'saturation';
      g.fillStyle = '#808080';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'rgba(255,255,255,.34)';
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = ink;
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighten';
      g.fillStyle = tinycolor.mix(ink, '#000', 48).toHexString();
      g.fillRect(0, 0, W, H);
    } else {
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = ink;
      g.fillRect(0, 0, W, H);
    }
    g.globalCompositeOperation = 'destination-in';
    g.globalAlpha = alpha;
    g.drawImage(layer, 0, 0);
    return c;
  };
  const plates = [
    {
      name: 'COLOR',
      ink: cColor,
      art: separate(ground, cColor)
    },
    { name: 'NEBULA', ink: cNebula, art: separate(gas, cNebula) },
    {
      name: 'SHAPES',
      ink: cShapes,
      art: separate(figure, cShapes)
    },
    { name: 'STARS', ink: cStars, art: separate(starLayer, cStars, { flat: true }) }
  ];

  /* ---------- shapes ---------- */

  const drift = createDrift(cfg, { locks: LOCKS.map(b => b * beat), beat, still: ALIGNED * beat });
  // Each shape's one flat tint, by how light it really is
  const tint = new Map();
  [...drift.shapes]
    .sort((a, b) => tinycolor(a.colors[1]).getLuminance() - tinycolor(b.colors[1]).getLuminance())
    .forEach((s, k, all) => {
      const v = k / Math.max(1, all.length - 1);
      tint.set(
        s,
        v < 0.55
          ? tinycolor.mix(BLACK, cShapes, 35 + 118 * v).toHexString()
          : tinycolor.mix(cShapes, '#ffffff', (v - 0.55) * 190).toHexString()
      );
    });
  const trace = (g, pts) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  function drawDrift(
    g,
    t,
    cam,
    { line, solid = (s, _v) => tint.get(s), weight = 3, zoom = 1, on = [0, 0] }
  ) {
    const list = drift.seen(t, cam);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(zoom, zoom);
    g.translate(-on[0], -on[1]);
    g.lineJoin = 'round';
    for (const v of list) {
      const p = clamp01(1 + v.since / (0.35 * beat)); // inks in as it arrives
      const flash = v.since > 0 ? Math.exp(-v.since * 7) : 0;
      trace(g, v.pts);
      if (p > 0) {
        g.globalAlpha = p;
        g.fillStyle = solid(v.s, v);
        g.fill();
      }
      if (flash > 0.02) {
        g.globalAlpha = flash;
        g.fillStyle = '#ffffff';
        g.fill();
      }
      if (p < 1) {
        g.globalAlpha = (1 - p) * clamp01((v.near - 0.08) / 0.2);
        g.strokeStyle = line;
        g.lineWidth = weight / zoom;
        g.stroke();
      }
    }
    g.restore();
    return list;
  }

  /* ---------- stars ---------- */

  const roll = makeRng(`${seed}-film`);
  const stopOf = (x, y) => {
    const k = clamp01(1 - Math.hypot(x / W, y / H) / 0.71 + (roll() - 0.5) * 0.7);
    return STOPS[Math.min(STOPS.length - 1, Math.floor(k * STOPS.length))] * beat;
  };
  const specks = [];
  const big = [];
  for (const s of [...field.stars, ...(field.smallStars ?? [])]) {
    const [x, y] = [s.x + s.size / 2 - W / 2, s.y + s.size / 2 - H / 2];
    const u = field.look ? s.size / field.look.scale : 0;
    const stop = stopOf(x, y);
    if (field.look && u >= STAR_LOD.spikes[0]) {
      const box = Math.ceil(s.size * 5);
      const c = canvas(box, box);
      drawLayeredStar(c.getContext('2d'), box / 2, box / 2, s.size, u, {
        ...field.look,
        seed: big.length
      });
      big.push({ x, y, u, size: s.size, stop, sprite: c, box });
      specks.push(x, y, s.size * 0.09, stop);
    } else {
      // Loosely about the note: a whole wave stopping at once flew in as one flat rectangle
      const loose = (roll() - 0.5) * 0.7 * beat;
      specks.push(
        x,
        y,
        (s.size / 2) * DOT_R * 1.1,
        Math.min(stop + loose, STOPS[STOPS.length - 1] * beat)
      );
    }
  }
  const starCount = specks.length / 4;
  const stops = Array.from({ length: starCount }, (_, i) => specks[i * 4 + 3]).sort(
    (a, b) => a - b
  );
  const gl = createFilmGl(W, H, { nebula: gas, stars: new Float32Array(specks) });
  // The one the camera goes to: the largest, drawn again at the size it is seen
  const hero = big
    .filter(s => Math.abs(s.x) < W * 0.45 && Math.abs(s.y) < H * 0.45)
    .reduce((a, b) => (b.u > (a?.u ?? 0) ? b : a), null);
  const STAR = 560;
  const portrait = canvas(STAR * 5, STAR * 5);
  if (hero) {
    const g = portrait.getContext('2d');
    drawLayeredStar(g, STAR * 2.5, STAR * 2.5, STAR, hero.u, {
      ...field.look,
      seed: big.indexOf(hero)
    });
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = BLACK;
    g.fillRect(0, 0, portrait.width, portrait.height);
  }
  const sky = canvas(W, H);
  function flying(t, ink) {
    const g = sky.getContext('2d');
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, W, H);
    g.drawImage(gl.stars(t, { speed: 7, tail: 0.17, lead: 0.75 * beat, shift: [0, 0] }), 0, 0);
    g.globalCompositeOperation = 'lighter';
    g.drawImage(gl.canvas, 0, 0);
    g.drawImage(gl.canvas, 0, 0);
    g.globalCompositeOperation = 'source-over';
    for (const s of big) {
      const since = t - s.stop;
      if (since <= 0) continue;
      const w = s.box * (1 - Math.exp(-since * 16)) * (1 + 0.55 * Math.exp(-since * 5));
      g.drawImage(s.sprite, W / 2 + s.x - w / 2, H / 2 + s.y - w / 2, w, w);
    }
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = ink;
    g.fillRect(0, 0, W, H);
    return sky;
  }

  /* ---------- part 1: the seed ---------- */

  // The typed line, with letter k's cell [left, width] at size 100
  const meter = canvas(1, 1).getContext('2d');
  meter.font = wide(100, 900);
  const cells = [];
  let run = 0;
  for (const ch of seed) {
    const w = meter.measureText(ch).width + 6;
    cells.push([run, w]);
    run += w;
  }
  const typed = (g, t, size, x, y) => {
    g.font = wide(size, 900);
    const k = size / 100;
    let caret = 0;
    [...seed].forEach((ch, i) => {
      const since = t - (TYPED[i] ?? TYPED[7]) * beat;
      if (since < 0) return;
      const [left, w] = cells[i];
      caret = left + w;
      // A block of ink where the letter lands, which wipes off it
      const off = hit((since - 0.05) / 0.3);
      g.fillStyle = '#ffffff';
      g.fillText(ch, x + left * k + 3 * k, y);
      if (off < 1) {
        g.fillStyle = inks[i % 4];
        g.fillRect(x + (left + w * off) * k, y - 80 * k, w * k * (1 - off), 104 * k);
      }
    });
    return x + caret * k;
  };
  const seedLine = (g, b, t) => {
    flood(g, BLACK);
    const z = 1 + 0.1 * ease(b / 8) + 0.012 * b;
    const size = (100 * W * 0.8) / run;
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    const x = typed(g, t, size, W * 0.1, H / 2 + size * 0.3);
    const wait = b < 1 || b > 5;
    if (b < 6 && (!wait || (b * 1.0) % 1 < 0.55)) {
      g.fillStyle = b < 1 ? '#ffffff' : cColor;
      g.fillRect(x + 10, H / 2 - size * 0.5, size * 0.14, size * 1.04);
    }
    g.restore();
    const on = 5 * beat;
    data(g, ['THIS IS A SEED'], 96, H - 150, { t, at: on, size: 40, fill: '#ffffff', back: BLACK });
    data(g, ['EIGHT CHARACTERS'], W - 96, H - 150, {
      t,
      at: on + beat,
      size: 40,
      fill: cColor,
      back: BLACK,
      align: 'right'
    });
  };
  // A column each, opening one after another: the letter, and the number it really is. (Giant letters
  // sliding past were tried first, and flickered over most of the frame.)
  const columns = (g, b, t, at) => {
    flood(g, BLACK);
    const z = lerp(1.32, 1, 0.75 * hit(b / 2.4) + (0.25 * b) / 3);
    const w = W / seed.length;
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-lerp(W * 0.38, W / 2, 0.75 * hit(b / 2.4) + (0.25 * b) / 3), -H / 2);
    [...seed].forEach((ch, i) => {
      const since = b - i * 0.16;
      const open = hit(since / 0.55);
      if (open <= 0) return;
      const up = i % 2 ? 1 : -1;
      const tall = H * 1.1 * open;
      const top = up > 0 ? H * 1.05 - tall : -H * 0.05;
      const ink = inks[i % 4];
      const x = i * w;
      g.save();
      g.beginPath();
      g.rect(x, top, w + 1, tall);
      g.clip();
      g.fillStyle = ink;
      g.fillRect(x, top, w + 1, tall);
      g.fillStyle = BLACK;
      // Set tall, to fill its column
      g.font = wide(100, 900);
      const box = g.measureText(ch);
      const sx = (w - 44) / (box.actualBoundingBoxRight + box.actualBoundingBoxLeft);
      const rise = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
      const sy = 560 / rise;
      g.save();
      g.translate(
        x + 22 + box.actualBoundingBoxLeft * sx,
        190 + box.actualBoundingBoxAscent * sy + up * 60 * (1 - hit(since / 0.9))
      );
      g.scale(sx, sy);
      g.fillText(ch, 0, 0);
      g.restore();
      const code = ch.charCodeAt(0);
      const n = Math.round(code * hit((since - 0.35) / 0.9));
      g.textAlign = 'center';
      g.font = wide(88, 900);
      g.fillText(String(n), x + w / 2, 890);
      g.textAlign = 'left';
      const bits = code.toString(2).padStart(8, '0');
      for (let k = 0; k < 8; k++) {
        if (since < 0.6 + k * 0.05) break;
        g.globalAlpha = bits[k] === '1' ? 1 : 0.2;
        g.fillRect(x + 24 + (k * (w - 44)) / 8, 930, (w - 44) / 8 - 6, 26);
      }
      g.restore();
    });
    g.restore();
    data(g, ['EACH ONE IS A NUMBER'], 60, 96, {
      t,
      at: at + 0.9 * beat,
      size: 44,
      fill: '#ffffff',
      back: BLACK
    });
  };
  // The numbers that seed really deals: the same stream every layer of the piece is drawn from
  const stream = makeRng(seed);
  const COLS = 9;
  const dealt = Array.from({ length: COLS * 60 }, () => stream());
  const numbers = (g, b, t, at) => {
    flood(g, BLACK);
    const row = 62;
    const up = 70 * b; // any faster and the lit ones flicker as they pass
    g.save();
    g.translate(W / 2, H / 2);
    const z = lerp(1.35, 1.02, hit(b / 2.4));
    g.scale(z, z);
    g.rotate(lerp(-0.07, 0, hit(b / 2)));
    g.translate(-W / 2, -H / 2);
    g.font = mono(34);
    const cw = W / COLS;
    const shown = COLS * (24 * hit(b / 2.6) + 3 * b);
    for (let i = 0; i < dealt.length && i < shown; i++) {
      const y = Math.floor(i / COLS) * row - up + 70;
      if (y < -60 || y > H + 90) continue;
      const x = (i % COLS) * cw + 16;
      const v = dealt[i];
      // One in nine is lit: how far along its cell a number is
      if (v > 0.89) {
        g.fillStyle = inks[Math.floor(v * 1000) % 4];
        g.fillRect(x - 10, y - 40, (cw - 6) * hit((shown - i) / 60), 54);
        g.fillStyle = inkOn(String(g.fillStyle));
      } else g.fillStyle = `rgba(255,255,255,${(0.2 + 0.4 * v).toFixed(3)})`;
      g.fillText(v.toFixed(6).slice(1), x, y);
    }
    g.restore();
    title(g, {
      t,
      at: at + 0.55 * beat,
      words: [
        ['THE SEED DEALS NUMBERS', at + 0.65 * beat],
        ['THE NUMBERS DECIDE EVERYTHING', at + 2 * beat]
      ],
      x: 210,
      w: 1500,
      y: H / 2 - 95,
      h: 190,
      fill: '#ffffff'
    });
  };

  /* ---------- part 2: the build ---------- */

  const landed = t => drift.shapes.filter(s => t >= s.lock).length;
  const tally = (g, n, of, x, y, fill) => {
    g.fillStyle = fill;
    g.font = wide(210, 900);
    g.fillText(String(n).padStart(String(of).length, '0'), x, y);
  };
  // One slow move for every shot from the front: it squares up exactly at ALIGNED
  const front = t => {
    const x = clamp01(t / beat / ALIGNED);
    const from = SHAPES / ALIGNED;
    const p = clamp01((x - from) / (1 - from));
    const rest = 1 - (0.45 * ease(p / 0.9) + 0.55 * p ** 4);
    return {
      yaw: -0.75 * rest,
      pitch: 0.24 * Math.sin(rest * 2.4),
      roll: 0.24 * rest,
      back: 900 * rest
    };
  };
  const adrift = (g, b, t, at) => {
    flood(g, BLACK);
    drawDrift(g, t, front(t), { line: cShapes, weight: 4, zoom: lerp(1.5, 1.12, hit(b / 3)) });
    title(g, {
      t,
      at: at + 0.4 * beat,
      words: [['FIRST, SHAPES', at + 0.5 * beat]],
      x: 96,
      w: 900,
      y: H - 270,
      h: 160,
      fill: cShapes
    });
    data(g, ['LAYER 1 OF 4', `${piece.shapes} SHAPES, ADRIFT`], W - 96, 110, {
      t,
      at: at + 0.7 * beat,
      align: 'right',
      fill: '#ffffff'
    });
  };
  // From the side: how deep it really is, and every shape's line back to the one place it lines up from
  const side = (g, b, t, at) => {
    flood(g, cShapes);
    const cam = {
      yaw: lerp(1.28, 1.02, ease(b / 3)),
      pitch: 0.2 - 0.03 * b,
      roll: 0,
      back: 2500 - 220 * b
    };
    const look = drift.camera(cam);
    const [ex, ey] = look(...drift.eye);
    const list = drift.seen(t, cam);
    g.save();
    g.translate(W / 2 + 40, H / 2);
    g.lineWidth = 1.5;
    g.strokeStyle = BLACK;
    const drawn = hit((b - 0.15) / 1.2);
    for (const v of list) {
      g.globalAlpha = v.since > -0.4 ? 0.85 : 0.28;
      g.beginPath();
      g.moveTo(v.cx, v.cy);
      g.lineTo(lerp(v.cx, ex, drawn), lerp(v.cy, ey, drawn));
      g.stroke();
    }
    g.globalAlpha = 1;
    g.restore();
    g.save();
    g.translate(40, 0);
    drawDrift(g, t, cam, {
      line: BLACK,
      solid: (_, v) => (v.s.i % 3 ? BLACK : '#ffffff'),
      weight: 3
    });
    const [x, y] = [W / 2 + ex, H / 2 + ey];
    g.fillStyle = BLACK;
    const r = 26 * drawn;
    g.fillRect(x - r / 2, y - r / 2, r, r);
    corners(g, x - 46, y - 46, 92, 92, { t, at: at + 0.2, color: BLACK, node: 12, reach: 70 });
    data(g, ['THE CAMERA'], x + 74, y - 74, { t, at: at + 0.8 * beat, fill: BLACK, size: 30 });
    g.restore();
    data(g, ['EVERY SHAPE HAS ITS PLACE'], 96, H - 100, {
      t,
      at: at + 0.4 * beat,
      size: 40,
      fill: BLACK
    });
  };
  // One of them, close, in its own colors as dots
  const cast =
    [...drift.shapes]
      .filter(s => s.lock > 21.4 * beat && s.lock < 22.4 * beat)
      .sort((a, b) => b.size - a.size)[0] ?? drift.shapes[0];
  const near = canvas(W, H);
  const close = (g, b, t, at) => {
    const cam = front(t);
    const me = drift.seen(t, cam).find(v => v.s === cast);
    const n = near.getContext('2d');
    n.setTransform(1, 0, 0, 1, 0, 0);
    n.clearRect(0, 0, W, H);
    if (me) {
      const wideness = Math.max(...me.pts.map(p => Math.hypot(p[0] - me.cx, p[1] - me.cy)));
      const z = (560 / wideness) * lerp(1.5, 1.15, hit(b / 2));
      n.translate(W * 0.6, H / 2);
      n.scale(z, z);
      n.translate(-me.cx, -me.cy);
      const [[ax, ay], [bx, by]] = me.ends;
      const grad = n.createLinearGradient(ax, ay, bx, by);
      cast.colors.forEach((c, i) =>
        grad.addColorStop(i / 2, tinycolor.mix(c, '#ffffff', 38).toHexString())
      );
      n.fillStyle = grad;
      trace(n, me.pts);
      n.fill();
    }
    flood(g, PAPER);
    if (me) {
      g.save();
      g.save();
      g.setTransform(n.getTransform());
      trace(g, me.pts);
      g.restore();
      g.clip();
      g.drawImage(
        press(near, {
          how: 'dots',
          ink: [PAPER, cShapes, BLACK],
          cell: 22,
          slip: 30 * (1 - hit(b)),
          live: true
        }),
        0,
        0
      );
      g.restore();
    }
    if (me) {
      g.save();
      g.setTransform(n.getTransform());
      trace(g, me.pts);
      g.strokeStyle = BLACK;
      g.lineWidth = 5 / n.getTransform().a;
      g.stroke();
      g.restore();
    }
    tally(g, cast.i + 1, piece.shapes, 88, H - 100, BLACK);
    data(g, [`SHAPE NO. (OF ${piece.shapes})`], 96, H - 300, { t, at: at + 0.1, fill: BLACK });
    data(
      g,
      cast.colors.map(c => tinycolor(c).toHexString().toUpperCase()),
      96,
      120,
      {
        t,
        at: at + 0.25,
        fill: BLACK
      }
    );
    ruler(g, t, { color: BLACK, x: W - 60, from: 90, to: H - 90 });
  };
  const locking = (g, b, t, at) => {
    flood(g, BLACK);
    const whole = t / beat - ALIGNED;
    drawDrift(g, t, front(t), {
      line: cShapes,
      zoom: lerp(1.25, 1, ease((t - at) / (ALIGNED * beat - at))) * (1 + 0.012 * Math.max(0, whole))
    });
    const n = landed(t);
    const off = (STARS - 0.1) * beat;
    data(g, ['LOCKED'], 96, H - 292, { t, at: at + 0.2, fill: cShapes, back: BLACK });
    tally(g, n, piece.shapes, 88, H - 96, '#ffffff');
    if (whole > 0)
      corners(g, W / 2 - 500, H / 2 - 480, 1000, 960, {
        t,
        at: ALIGNED * beat,
        off,
        color: '#ffffff',
        reach: 190
      });
    data(g, ['AND THEY LINE UP'], W - 96, H - 110, {
      t,
      at: ALIGNED * beat,
      size: 40,
      align: 'right',
      fill: '#ffffff'
    });
  };
  const warp = (g, b, t, at) => {
    flood(g, BLACK);
    const z = lerp(1.3, 1, hit(b / 3));
    const src = flying(t, cStars);
    g.drawImage(src, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
    let n = 0;
    while (n < stops.length && stops[n] <= t) n += 97;
    n = Math.min(n, stops.length);
    title(g, {
      t,
      at: at + 0.4 * beat,
      words: [['THEN, STARS', at + 0.5 * beat]],
      x: 96,
      w: 780,
      y: H - 270,
      h: 160,
      fill: cStars
    });
    data(g, ['LAYER 2 OF 4', `${num(n)} STOPPED`], W - 96, 110, {
      t,
      at: at + 0.6 * beat,
      align: 'right',
      fill: '#ffffff'
    });
  };
  const star = (g, b, t, at) => {
    flood(g, cStars);
    const z = lerp(1.7, 1, hit(b / 1.4)) + 0.04 * b;
    g.save();
    g.translate(W * 0.6, H / 2);
    g.rotate(lerp(-0.2, 0.02 * b, hit(b)));
    const s = portrait.width * z;
    g.drawImage(portrait, -s / 2, -s / 2, s, s);
    g.restore();
    const r = 360;
    corners(g, W * 0.6 - r, H / 2 - r, r * 2, r * 2, {
      t,
      at: at + 0.1,
      color: '#ffffff',
      reach: 200
    });
    if (hero)
      data(
        g,
        [
          `1 OF ${num(starCount)}`,
          `${Math.round(hero.size)} PX WIDE`,
          `X ${Math.round(hero.x + W / 2)}  Y ${Math.round(hero.y + H / 2)}`
        ],
        96,
        H - 210,
        { t, at: at + 0.25, size: 40, fill: BLACK }
      );
  };
  // Where they all stopped, over the figure they stopped in front of
  const settled = (g, b, t, at) => {
    flood(g, BLACK);
    const z = lerp(1.22, 1.04, hit(b / 2));
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    g.globalAlpha = 0.5;
    g.drawImage(plates[2].art, 0, 0);
    g.globalAlpha = 1;
    g.drawImage(flying(t, cStars), 0, 0);
    g.restore();
    data(g, ['SHAPES', 'STARS'], 96, 110, { t, at: at + 0.1, fill: '#ffffff' });
  };
  const contour = (g, b, t, at) => {
    const p = clamp01(b / 3);
    g.drawImage(
      press(onBlack, {
        how: 'lines',
        ink: [BLACK, cNebula, '#ffffff'],
        cell: 20,
        amp: 40 + 210 * ease(p), // further or faster and the lines flicker
        lines: 4,
        cut: gasTones,
        zoom: lerp(1.5, 1.2, ease(b / 3)),
        rot: lerp(-0.1, -0.02, ease(b / 3))
      }),
      0,
      0
    );
    title(g, {
      t,
      at: at + 0.4 * beat,
      words: [['THEN, THE NEBULA', at + 0.5 * beat]],
      x: 96,
      w: 1080,
      y: H - 270,
      h: 160,
      fill: cNebula
    });
    data(g, ['LAYER 3 OF 4', 'GAS, AS CONTOURS'], W - 96, 110, {
      t,
      at: at + 0.6 * beat,
      align: 'right',
      fill: '#ffffff'
    });
  };
  const dotted = (g, b, t) => {
    g.drawImage(
      press(gasPlate, {
        how: 'dots',
        ink: [cNebula, '#ffffff', BLACK],
        cell: 28,
        slip: 40 * (1 - hit(b / 1.4)),
        zoom: lerp(1.75, 1.35, ease(b / 2.4)),
        pin: [0.4 + 0.03 * b, 0.42],
        rot: 0.14 * (1 - b / 3)
      }),
      0,
      0
    );
    ruler(g, t, { color: BLACK, x: W - 60, from: 90, to: H - 90 });
  };
  // The four plates apart in space, square-on by the drop. Seen without perspective, so a plate is a
  // plain slanted picture and the four of them close up exactly.
  const stack = (g, b, t, at) => {
    flood(g, BLACK);
    const left = DROP - PLATES - b;
    const rest =
      left <= 0
        ? 0
        : 1 - (0.12 * clamp01(b / 4) + 0.88 * clamp01((b - 2.2) / (DROP - PLATES - 2.2)) ** 3);
    const yaw = (0.86 - 0.05 * b) * rest;
    const pitch = 0.44 * rest;
    const z = lerp(1, 0.52, rest);
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const gap = 560 * rest * hit((b + 0.35) / 1.1);
    plates.forEach((plate, i) => {
      const d = (i - 1.5) * gap;
      // x' = x cos + d sin; y' = y cos p + (x sin - d cos) sin p
      const m = [cy * z, sy * sp * z, 0, cp * z];
      const [ox, oy] = [W / 2 - d * sy * z * -1, H / 2 - d * cy * sp * z * -1 * -1];
      g.save();
      g.transform(m[0], m[1], m[2], m[3], ox, oy);
      g.translate(-W / 2, -H / 2);
      const on = hit((b - i * 0.12) / 0.5);
      g.globalAlpha = on * (i ? 1 : 0.92);
      g.drawImage(plate.art, 0, 0);
      g.globalAlpha = on * clamp01(rest * 6);
      g.strokeStyle = plate.ink;
      g.lineWidth = 4;
      g.strokeRect(0, 0, W, H);
      g.fillStyle = plate.ink;
      for (const x of [0, W]) for (const y of [0, H]) g.fillRect(x - 14, y - 14, 28, 28);
      g.restore();
      // Its label stands on the corner nearest the viewer
      const [lx, ly] = [ox - (W / 2) * m[0], oy - (W / 2) * m[1] + (H / 2) * m[3]];
      data(g, [plate.name], lx + 10, ly + 48, {
        t,
        at: at + (0.35 + i * 0.12) * beat,
        off: at + 2.7 * beat,
        size: 30,
        fill: plate.ink,
        back: BLACK
      });
    });
    title(g, {
      t,
      at: at + 0.5 * beat,
      off: at + 3 * beat,
      words: [['FOUR LAYERS', at + 0.6 * beat]],
      x: W - 96 - 640,
      w: 640,
      y: H - 230,
      h: 130,
      fill: '#ffffff'
    });
  };
  const wave = spread(`${seed}-drop`, W / 2, H / 2);
  const whole = (g, b, t, at) => {
    if (b < 0.9) {
      stack(g, DROP - PLATES, t, PLATES * beat);
      g.save();
      wave(g, b / 0.8, piece.art);
      g.restore();
    } else g.drawImage(press(piece.art, { zoom: 1 + 0.02 * ease((b - 0.9) / 6) }), 0, 0);
    title(g, {
      t,
      at: at + 2 * beat,
      words: [
        ['ONE SEED', at + 2.1 * beat],
        ['ONE ARTWORK', at + 3.5 * beat]
      ],
      x: 96,
      w: 900,
      y: H - 300,
      h: 200,
      fill: '#ffffff'
    });
    setSeed(g, t, at + 2.5 * beat);
  };
  const setSeed = (g, t, at) => {
    if (t < at) return;
    const p = hit((t - at) / 0.2);
    g.fillStyle = BLACK;
    g.fillRect(1016, H - 300, 420 * p, 200);
    g.fillStyle = cColor;
    if (p > 0.95) {
      setType(g, seed, 1226, H - 214, {
        font: mono(68),
        fill: '#ffffff',
        t,
        at: at + 0.1,
        align: 'center'
      });
      setType(g, piece.name.toUpperCase(), 1226, H - 150, {
        font: mono(Math.min(26, 640 / piece.name.length)),
        fill: cColor,
        t,
        at: at + 0.25,
        align: 'center'
      });
    }
  };

  /* ---------- the edit ---------- */

  /** @type {[number, Function, string[]?][]} */
  const CUTS = [
    [0, seedLine],
    [8, columns, [cColor]],
    [11, numbers, [BLACK, cColor]],
    [SHAPES, adrift, [cShapes, BLACK]],
    [17, side, [cShapes]],
    [20, close, [PAPER]],
    [22, locking, [cShapes, BLACK]],
    [STARS, warp, [cStars, BLACK]],
    [30, star, [cStars]],
    [31.5, settled, [BLACK]],
    [NEBULA, contour, [cNebula, BLACK]],
    [36, dotted, [cNebula]],
    [PLATES, stack, [BLACK, cColor]],
    [DROP, whole]
  ];
  const seconds = TOTAL * beat;
  function draw(g, t) {
    setFrame(width, height);
    g.setTransform(g.canvas.width / W, 0, 0, g.canvas.height / H, 0, 0);
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const now = Math.min(t, seconds - 0.001) / beat;
    const [from, shot] = CUTS[lastOf(CUTS, ([b]) => now >= b)];
    shot(g, now - from, t, from * beat);
    for (const [b, , colors] of CUTS)
      if (colors) burst(g, `film${b}`, (t - b * beat + 0.13) / 0.29, colors, 0.42);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  // Everything met once now, so nothing is drawn for the first time while it plays
  const spare = canvas(W, H);
  for (let b = 0; b < TOTAL; b += 0.7) draw(spare.getContext('2d'), b * beat);
  spare.width = 0;

  return {
    draw,
    seconds,
    piece,
    /** The figure as the shapes make it at the moment they line up, to test against the artwork's own. */
    aligned(g) {
      drawDrift(g, ALIGNED * beat, HOME, { line: BLACK, solid: () => '#fff' });
    },
    figure,
    dispose() {
      press.dispose();
      gl.dispose();
    }
  };
}
