// The Explainer in the Proof look, as an edit rather than a layout (2026-12-22, Aaron: "more complexity,
// more interesting movement, just a lot more happening"). Every step or two is a different full-frame
// idea -- flat inks, line work, halftone, grids, macros -- cut on the music, with the same few words
// carrying it: TAP / TO MAKE / ART, KEEP / THE ONES / YOU LOVE, THEN / WEAR IT.
// Drawn from its time alone.
import logoUrl from '../../assets/images/logo.svg';
import { GEOMETRY_STYLES, STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../../render/designSettings';
import { generateArtwork } from '../../render/generateArtwork';
import { NEBULA_PIXELS_LITE } from '../../render/nebula';
import { PALETTE_PRESETS } from '../../render/palettePresets';
import { makeRng } from '../../render/prng';
import renderArtwork from '../../render/renderArtwork';
import { SCENE_DURATION } from '../adTimeline';
import { createExplainShirt } from '../explainShirt';
import { createFlightLoop } from '../feedPost';
import {
  H,
  PAPER,
  W,
  clamp01,
  emblemOf,
  hit,
  inkOn,
  lastOf,
  lerp,
  loadFonts,
  loadImage,
  lockup,
  makePiece,
  mono,
  resumer,
  setFrame,
  spot,
  wide
} from './kit';
import { plainName } from './names';
import { createPress, tonesOf } from './press';
import { wallStyle } from './wall';
import {
  BLACK,
  burst,
  corners,
  data,
  ease,
  fingertip,
  flood,
  ring,
  rows,
  ruler,
  spread,
  title,
  upright
} from './shots';

// The edit is written in steps: a beat, or two beats of a fast song, so that a full frame never changes
// more than about twice a second (faster can be harmful to watch) and the words can be read.
const KEEP = 8;
const WEAR = 13;
const IMPACT = 15;
const TOTAL = 25;
export function proofExplainTimeline(tempo) {
  const beat = 60 / tempo;
  const step = beat < 0.55 ? 2 * beat : beat;
  const [keep, wear, impact, total] = [KEEP, WEAR, IMPACT, TOTAL].map(n => n * step);
  return {
    beat,
    bar: 4 * beat,
    step,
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

const TAPPED = 4; // the opener, the one that is taken apart, then one for each tap after it
const WALL = 20;

// How well a piece will show in a shot that lasts a beat: how vivid it is, and how much of it is lit
function punch(art) {
  const c = document.createElement('canvas');
  c.width = c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(art, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [hi, lo] = [Math.max(d[i], d[i + 1], d[i + 2]), Math.min(d[i], d[i + 1], d[i + 2])];
    sum += (hi - lo) * 0.6 + hi * 0.4;
  }
  return sum / 576;
}

// A fresh piece, as a tap gives you: the studio's defaults in one of its palettes, the liveliest of a
// few. `drawn` asks for one with shapes worth watching being drawn: a Mosaic, with enough to count and
// few enough to follow.
function freshPiece(key, turn, drawn = false) {
  let best = null;
  for (let k = 0, seen = 0; seen < 4 && k < 24; k++) {
    const { colors } = PALETTE_PRESETS[(turn + k * 5) % PALETTE_PRESETS.length];
    const design = {
      seed: `${key}-${k}`,
      colors,
      settings: {
        geometry: {
          ...STUDIO_DEFAULT_GEOMETRY_SETTINGS,
          style: drawn ? 'mosaic' : GEOMETRY_STYLES[turn % GEOMETRY_STYLES.length],
          finish: 'none',
          present: true
        }
      }
    };
    const cfg = generateArtwork(
      design.seed,
      216,
      Math.round((216 * H) / W),
      colors,
      design.settings,
      {
        nebulaPixels: NEBULA_PIXELS_LITE
      }
    );
    const n = cfg.geometryConfig?.shapes.length ?? 0;
    if (drawn && best && (n < 50 || n > 400)) continue;
    seen++;
    const score = punch(renderArtwork(cfg)) + (drawn && (n < 50 || n > 400) ? -999 : 0);
    if (!best || score > best.score) best = { design, score };
  }
  return best.design;
}

/**
 * @param {{ design: any, title?: string | null, width: number, height: number, salt?: number, garment?: 'tee' | 'hoodie', exact?: boolean, quality?: any, cancelled?: () => boolean }} o `cancelled`: asked after every wait; true stops the build, which then rejects
 */
export async function createProofExplainer({
  design,
  title: name = null,
  width,
  height,
  salt = 0,
  garment = 'tee',
  exact = true,
  quality = null,
  cancelled = null
}) {
  const resume = resumer(width, height, cancelled);
  resume();
  await loadFonts();
  const logo = await loadImage(logoUrl);
  resume();
  const disposers = [];
  const dispose = () => {
    for (const d of disposers.splice(0)) d();
  };
  try {
    return await build();
  } catch (e) {
    dispose();
    throw e;
  }

  async function build() {
    const base = `${design.seed}-${salt}`;
    const roll = makeRng(`${base}-proof`);
    const first = Math.floor(roll() * PALETTE_PRESETS.length);
    const dress = piece => ({
      ...piece,
      tones: tonesOf(piece.art),
      ink: [BLACK, piece.inks[0], '#ffffff']
    });
    const pieces = [];
    for (let k = 0; k < TAPPED; k++) {
      const piece = await makePiece(freshPiece(`${base}-t${k}`, first + k * 3 + k, k === 1), W, H, {
        lines: k === 1
      });
      resume();
      pieces.push(dress(piece));
    }
    const [opener, study, second, third] = pieces;
    const kept = dress(await makePiece(design, W, H, { name: name && plainName(name) }));
    resume();
    const [key, other] = kept.inks;
    const [tileW, tileH] = [Math.round(W * 0.4), Math.round(H * 0.4)];
    const press = createPress();
    disposers.push(press.dispose);
    const copy = (src, w, h) => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [w, h];
      c.getContext('2d').drawImage(src, 0, 0, w, h);
      return c;
    };
    // The wall, and the wall again in two inks, for once one of them has been kept
    const wall = [];
    for (let k = 0; k < WALL; k++) {
      const seed = `${base}-w${k}`;
      const style = GEOMETRY_STYLES[k % GEOMETRY_STYLES.length];
      const w = await makePiece(
        { seed, ...wallStyle(makeRng(`${seed}-style`), style) },
        tileW,
        tileH,
        {
          lite: true
        }
      );
      resume();
      w.plate = copy(
        press(w.art, {
          how: 'flats',
          ink: [BLACK, '#26262b', '#3d3d45'],
          cell: 20,
          cut: tonesOf(w.art)
        }),
        tileW,
        tileH
      );
      wall.push(w);
    }
    const flight = await createFlightLoop(design, W, H, {
      exact,
      seconds: SCENE_DURATION,
      ramp: false,
      quality
    });
    disposers.push(flight.dispose);
    resume();
    const shirt = await createExplainShirt({ design, size: 1000, garment });
    disposers.push(shirt.dispose);
    resume();
    // The garment turned to `yaw`, blank or printed
    const pose = (yaw, printed) =>
      shirt.draw(0, {
        strikeAt: Infinity,
        landAt: printed ? -10 : Infinity,
        land: 1,
        rise: 1,
        yaw
      });
    // How big its picture is at zoom 1, and where it stands
    const box = spot.tall ? 1700 : spot.landscape ? 1300 : H > W ? 1420 : 1080;
    const fill = z => (z * box) / Math.max(W, H);
    const stand = spot.tall ? 960 : H * 0.5;
    const blankFront = copy(pose(0, false), 1500, 1500);
    // Once round, for the grid of them
    const turns = Array.from({ length: 24 }, (_, i) =>
      copy(pose((i / 24) * Math.PI * 2, true), 400, 400)
    );
    const badge = emblemOf(kept.seed, kept.palette, 900);
    const airWave = spread('air', spot.cx, stand);
    const finger = { x: spot.landscape ? W * 0.72 : W / 2, y: spot.mid(1180) };
    const garmentName = garment === 'hoodie' ? 'HOODIE' : 'TEE';

    /* ---------- Tap ---------- */

    const opening = (g, b, t) => {
      g.drawImage(
        press(opener.art, {
          how: 'flats',
          ink: opener.ink,
          cut: opener.tones,
          zoom: 1.9 - 0.35 * b,
          rot: 0.12 - 0.1 * b
        }),
        0,
        0
      );
      title(g, {
        t,
        at: -1,
        words: [['TAP', -1]],
        x: 0,
        w: W,
        y: spot.mid(610),
        h: 470,
        fill: '#ffffff',
        squeeze: clamp01((b - 0.86) / 0.14)
      });
      data(g, [opener.name.toUpperCase(), `${opener.palette.length} COLORS`], 60, spot.mid(540), {
        t,
        at: -1
      });
    };
    // Drawn: line work going down on flat color while the camera backs off it
    const drawn = (g, b, t, at) => {
      flood(g, study.inks[0]);
      const p = clamp01(b / 0.85);
      const n = Math.ceil(p * study.paths.length);
      const z = lerp(2.1, 1.12, ease(b * 0.5 + 0.3));
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(lerp(-0.22, 0, hit(b)));
      g.scale(z, z);
      g.translate(-W / 2, -H / 2);
      g.strokeStyle = BLACK;
      g.lineWidth = 3 / z;
      for (let i = 0; i < n; i++) g.stroke(study.paths[i]);
      // the ones being drawn now are solid for a moment
      g.fillStyle = '#ffffff';
      if (p < 1) for (let i = Math.max(0, n - 6); i < n; i++) g.fill(study.paths[i]);
      g.restore();
      ruler(g, t, { color: BLACK });
      title(g, {
        t,
        at,
        words: [['TO MAKE', at + 0.06]],
        y: spot.top(470),
        h: 210,
        w: 800,
        fill: BLACK
      });
      g.fillStyle = BLACK;
      g.font = wide(250, 900);
      g.fillText(String(n).padStart(3, '0'), 52, spot.bot(1500));
      data(g, ['SHAPES DRAWN'], 64, spot.bot(1290), { t, at, fill: BLACK });
    };
    const dotted = (g, b, t, at) => {
      g.drawImage(
        press(study.art, {
          how: 'dots',
          ink: [PAPER, study.inks[0], BLACK],
          cell: 30,
          slip: 46 * (1 - hit(b * 1.1)),
          zoom: lerp(2.9, 2.3, b),
          pin: [0.42 + 0.1 * b, 0.45],
          rot: 0.18 * (1 - b)
        }),
        0,
        0
      );
      ring(g, study, W - 290, spot.bot(1240), 190, { t, at: at + 0.08, ink: BLACK });
      title(g, {
        t,
        at: at - 1,
        words: [['TO MAKE', at - 1]],
        y: spot.top(470),
        h: 210,
        w: 800,
        fill: BLACK
      });
      data(
        g,
        study.palette.map((c, i) => `${c} ${Math.round(study.shares[i] * 100)}%`),
        64,
        spot.bot(1250),
        { t, at: at + 0.1, fill: BLACK }
      );
    };
    const art = (g, b, t, at) => {
      g.drawImage(
        press(study.art, { zoom: 1.3 - 0.11 * ease(b / 2.4), rot: 0.05 * (1 - b / 2) }),
        0,
        0
      );
      const off = at + 1.55 * step;
      title(g, {
        t,
        at: at + 0.02,
        off,
        words: [['ART.', at + 0.1]],
        x: (W - 960) / 2,
        w: 960,
        y: spot.mid(640),
        h: 420,
        fill: '#ffffff'
      });
      data(g, [study.name.toUpperCase(), `${study.shapes} SHAPES`], (W - 960) / 2, spot.mid(560), {
        t,
        at: at + 0.2,
        off
      });
    };
    // Another, each brought on its own way
    const strips = (g, b, t, at) => {
      art(g, b + 2, t, at - 2 * step);
      const n = spot.landscape ? 8 : 5;
      for (let i = 0; i < n; i++) {
        const p = hit((b - i * 0.07) / 0.55);
        const w = W / n;
        const y = (i % 2 ? 1 : -1) * H * (1 - p);
        g.drawImage(second.art, i * w, 0, w + 1, H, i * w, y, w + 1, H);
      }
      again(g, t, at, second);
    };
    const split = (g, b, t, at) => {
      const x = lerp(0, W, ease(b * 1.05));
      const shot = { zoom: 1.35 - 0.2 * b, rot: -0.06 * (1 - b) };
      g.drawImage(
        press(third.art, { ...shot, how: 'flats', ink: third.ink, cut: third.tones }),
        0,
        0
      );
      if (x > 0) g.drawImage(press(third.art, shot), 0, 0, x, H, 0, 0, x, H);
      g.fillStyle = '#ffffff';
      g.fillRect(x - 5, 0, 10, H);
      again(g, t, at, third);
    };
    const landed = (g, b, t, at) => {
      const p = ease(0.35 + b * 0.65);
      g.drawImage(press(kept.art, { zoom: lerp(2.3, 1, p), rot: 0.2 * (1 - p) }), 0, 0);
      again(g, t, at, kept);
    };
    const again = (g, t, at, piece) => {
      title(g, {
        t,
        at: at + 0.04,
        words: [['AGAIN', at + 0.1]],
        w: 560,
        y: spot.top(470),
        h: 150,
        fill: piece.inks[0],
        guide: '#ffffff'
      });
      data(g, [piece.name.toUpperCase(), `${piece.palette.length} COLORS`], 60, spot.top(690), {
        t,
        at: at + 0.12
      });
    };

    /* ---------- Keep ---------- */

    const [stepX, stepY] = [W + 90, H + 210];
    // A bracket hops from piece to piece and settles on the one in the middle, in steps since KEEP
    const HOPS = [
      [0, -1, -1],
      [0.5, 1, 0],
      [1, 0, 1],
      [1.4, 0, 0]
    ];
    const among = (g, b, t, at) => {
      flood(g, BLACK);
      const back = clamp01(b * 4) * ease((b + 0.25) / 2.1) * (1 - ease((b - 3) / 0.75));
      const z = Math.exp(Math.log(0.25) * back);
      const cy = lerp(H / 2, spot.tall ? 1010 : H / 2 + 60, back);
      const saved = (b - 2) / 0.5;
      g.save();
      g.translate(W / 2, cy);
      g.rotate(-0.1 * back * (1 - ease(b / 2.6)));
      g.scale(z, z);
      g.translate(-W / 2, -H / 2);
      // The others stay dim while the camera is moving fast: bright pictures and dark gaps rushing by
      // would flicker
      const lit = 1 - 0.6 * (1 - ease((b - 0.7) / 0.7));
      const place = (piece, art, x, y, color) => {
        g.drawImage(art, x, y, W, H);
        if (z >= 0.7) return;
        g.fillStyle = color;
        g.font = mono(82);
        g.font = mono(Math.min(82, (82 * W) / g.measureText(piece.name).width));
        g.fillText(piece.name, x, y + H + 120);
      };
      for (let c = -3; c <= 3 && back > 0; c++)
        for (let r = -3; r <= 3; r++) {
          if (!c && !r) continue;
          const slide = c ? (1 - ease((b + 0.25) / 2.1)) * 260 * (c % 2 ? 1 : -1) : 0;
          const [x, y] = [c * stepX, r * stepY + slide];
          const w = wall[(((c + 3) * 7 + r + 3) * 3) % wall.length];
          const gone = clamp01(saved * 2.4 - Math.hypot(c, r) * 0.45);
          g.globalAlpha = lit;
          place(w, gone >= 1 ? w.plate : w.art, x, y, gone > 0.5 ? '#55555c' : '#ffffff');
          if (gone > 0 && gone < 1) {
            g.globalAlpha = gone;
            g.drawImage(w.plate, x, y, W, H);
          }
        }
      g.globalAlpha = 1;
      place(kept, kept.art, 0, 0, key);
      // the bracket
      const i = lastOf(HOPS, ([a]) => b >= a + 0.25);
      const [a, c1, r1] = HOPS[Math.max(0, i)];
      const [, c0, r0] = HOPS[Math.max(0, i - 1)];
      const p = hit((b - a - 0.25) / 0.3);
      if (z < 0.75 && back > 0.5) {
        const [x, y] = [lerp(c0, c1, p) * stepX, lerp(r0, r1, p) * stepY];
        const o = 34 + (saved > 0 ? 60 * (1 - hit(saved)) : 0);
        g.strokeStyle = g.fillStyle = saved > 0 ? key : '#ffffff';
        g.lineWidth = saved > 0 ? 44 : 22;
        g.strokeRect(x - o, y - o, W + 2 * o, H + 2 * o);
        for (const nx of [x - o, x + W + o])
          for (const ny of [y - o, y + H + o]) g.fillRect(nx - 45, ny - 45, 90, 90);
      }
      g.restore();
      title(g, {
        t,
        at: at + 0.35 * step,
        off: at + 2.95 * step,
        words: [
          ['KEEP', at + 0.42 * step],
          ['THE ONES', at + 1.2 * step],
          ['YOU LOVE.', at + 2 * step]
        ],
        y: spot.top(470),
        h: spot.tall ? 240 : 190,
        fill: saved > 0 ? key : '#ffffff',
        guide: '#ffffff'
      });
      if (b > 0.6 && b < 2.95)
        data(
          g,
          saved > 0
            ? ['SAVED 1', kept.name.toUpperCase()]
            : [`${wall.length + 1} PIECES`, 'PICK ONE'],
          60,
          spot.bot(1490),
          { t, at: at + 0.6 * step }
        );
    };
    // What was kept: its colors as slabs, each as deep as its share, with the emblem turning over them
    const colors = (g, b, t, at) => {
      const n = kept.palette.length;
      const deep = kept.shares.map(s => 0.09 + s * (1 - 0.09 * n));
      let y = 0;
      kept.palette.forEach((c, i) => {
        const h = deep[i] * H;
        const p = hit((b - i * 0.08) / 0.5);
        const x = (i % 2 ? 1 : -1) * W * (1 - p);
        g.fillStyle = c;
        g.fillRect(x, y, W, h + 1);
        const size = Math.min(150, h * 0.62);
        const say = `${Math.round(kept.shares[i] * 100)}%`;
        g.fillStyle = inkOn(c);
        g.font = wide(size, 900);
        const line = y + h / 2 + size * 0.35;
        if (i % 2) {
          g.textAlign = 'right';
          g.fillText(say, W - 50 + x, line);
          g.textAlign = 'left';
        } else g.fillText(say, 50 + x, line);
        g.font = mono(32);
        if (p > 0.95) g.fillText(c, i % 2 ? 50 : W - 190, y + h / 2 + 11);
        y += h;
      });
      const on = hit((b - 0.3) / 0.5);
      if (on <= 0) return;
      const half = Math.min(380, H * 0.29);
      const s = 1.63 * half * (1.25 - 0.25 * on);
      g.save();
      g.translate(W / 2, H / 2);
      g.fillStyle = BLACK;
      g.beginPath();
      g.rect(-half * on, -half, 2 * half * on, 2 * half);
      g.fill();
      g.clip();
      g.rotate(b * 0.7 - 0.7);
      g.drawImage(badge, -s / 2, -s / 2, s, s);
      g.restore();
      corners(g, W / 2 - half, H / 2 - half, 2 * half, 2 * half, {
        t,
        at: at + 0.3 * step,
        color: BLACK
      });
    };

    /* ---------- Wear ---------- */

    const then = (g, b, t, at) => {
      flood(g, other);
      // the same garment twice more, stepping away behind it
      const src = pose(lerp(-2.4, 0.35, ease(0.2 + b * 0.45)), false);
      for (const k of [2, 1, 0]) {
        g.globalAlpha = [1, 0.5, 0.25][k];
        g.drawImage(
          press(src, {
            how: 'lines',
            ink: [other, BLACK, BLACK],
            cell: 16,
            lines: 2.6,
            amp: 45,
            live: k === 2,
            clear: true,
            x: spot.cx + 60 - k * 210 * ease(b),
            y: spot.mid(1000),
            zoom: fill(lerp(1.4, 1.14, hit(b)))
          }),
          0,
          0
        );
      }
      g.globalAlpha = 1;
      ruler(g, t, { color: BLACK, speed: 240 });
      title(g, {
        t,
        at,
        words: [['THEN', at + 0.08]],
        y: spot.top(470),
        h: 240,
        w: 720,
        fill: BLACK
      });
      data(g, [garmentName, 'BLANK', 'WAITING FOR PRINT'], 64, spot.bot(1440), {
        t,
        at: at + 0.15,
        fill: BLACK
      });
    };
    // The line it says something on in each of the garment's shots: over it, or beside it in landscape
    const say = spot.top(520);
    const blank = (g, b, t, at) => {
      flood(g, PAPER);
      const z = lerp(1.6, 0.98, hit(b * 0.9));
      const src = pose(lerp(0.5, 0, ease(b)), false);
      const where = { clear: true, x: spot.cx, y: stand, zoom: fill(z) };
      g.drawImage(
        press(src, {
          ...where,
          how: 'dots',
          ink: [PAPER, other, BLACK],
          cell: 18,
          live: true,
          slip: 10
        }),
        0,
        0
      );
      if (b > 0.35) {
        g.globalAlpha = clamp01((b - 0.35) / 0.2);
        g.drawImage(press(src, where), 0, 0);
        g.globalAlpha = 1;
      }
      const s = box * 0.23;
      corners(g, spot.cx - s, stand - s, 2 * s, 2 * s, { t, at, color: BLACK, reach: 260 });
      data(g, ['FRONT', kept.seed.slice(0, 12)], 64, say, { t, at, fill: BLACK });
      data(g, [`PRINT IN ${Math.max(0, (1 - b) * step).toFixed(2)}`], W - 64, say, {
        t,
        at,
        fill: BLACK,
        align: 'right'
      });
    };
    const fly = (g, t, from) => {
      flight.draw(2 + t - from);
      g.drawImage(flight.canvas, 0, 0);
    };
    const wearing = (g, src, { z, x = spot.cx, y = stand, rot = 0 }) => {
      const size = box * z;
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.drawImage(src, -size / 2, -size / 2, size, size);
      g.restore();
    };
    const reach = 0.33 * box; // from its middle to its hem or collar
    const printed = (g, b, t, at) => {
      flood(g, PAPER);
      flight.draw(2 + t - at);
      airWave(g, b / 1.1, flight.canvas);
      const p = clamp01((b - 0.05) / 1.25);
      const z = lerp(1.24, 1, hit(b * 0.7));
      // It keeps still until it is printed: what is above the line is the blank one
      const src = pose(lerp(0, 0.75, ease((b - 1.3) / 0.9)), true);
      const line = lerp(stand + reach * z, stand - reach * z, p);
      if (p < 1) wearing(g, blankFront, { z });
      g.save();
      if (p < 1) {
        // the print's leading edge, in blocks
        g.beginPath();
        for (let c = 0; c * 40 < W; c++) {
          const up =
            40 * Math.floor(3 * Math.abs(Math.sin(c * 12.9898 + Math.floor(line / 40) * 4.1)));
          g.rect(c * 40, line - up, 40.5, H);
        }
        g.clip();
      }
      wearing(g, src, { z });
      g.restore();
      if (p < 1) {
        g.fillStyle = key;
        g.fillRect(0, line - 5, W, 10);
        g.fillRect(W - 280, line - 66, 220, 62);
        g.fillStyle = inkOn(key);
        g.font = mono(38);
        g.fillText(`${Math.round(p * 100)}%`.padStart(4), W - 220, line - 22);
      }
      data(g, ['PRINTING', kept.name.toUpperCase()], 64, say, { t, at: at + 0.1 });
    };
    const close = (g, b, t, at) => {
      fly(g, t, at - 2 * step);
      wearing(g, pose(lerp(-0.75, -0.35, b), true), {
        z: 2.3,
        x: spot.cx + 60 - 160 * b,
        y: spot.mid(1080) + 60 * b,
        rot: -0.12 + 0.05 * b
      });
      const s = Math.min(620, H * 0.5);
      corners(g, spot.cx - s / 2, H / 2 - s / 2, s, s, {
        t,
        at: at + 0.05,
        color: '#ffffff',
        reach: 330
      });
      data(g, ['SLEEVE TO HEM', 'PRINTED EDGE TO EDGE'], 64, say, { t, at: at + 0.05 });
      upright(g, 'ALL OVER', W - 80, spot.bot(1500), {
        t,
        at: at + 0.05,
        size: 112,
        fill: '#ffffff'
      });
    };
    const crowd = (g, b, t) => {
      flood(g, key);
      const z = lerp(1.7, 1, hit(b * 0.8));
      g.save();
      g.translate(W / 2, H / 2);
      g.scale(z, z);
      g.rotate(-0.12);
      const [nc, nr] = [Math.ceil(W / 840) + 2, Math.ceil(H / 800) + 2];
      for (let r = -nr; r < nr; r++)
        for (let c = -nc; c <= nc; c++) {
          const x = (c - 0.5) * 420 + (r % 2 ? 1 : -1) * 120 * b;
          const i = (((Math.floor(t * 20) + c * 3 + r * 5) % 24) + 24) % 24;
          g.drawImage(turns[i], x, r * 400, 480, 480);
        }
      g.restore();
    };
    const reverse = (g, b, t, at) => {
      flood(g, BLACK);
      const src = pose(Math.PI + lerp(0.6, -0.25, ease(b)), true);
      for (const k of [2, 1]) {
        g.globalAlpha = 0.5 / k;
        g.drawImage(
          press(src, {
            how: 'lines',
            ink: [BLACK, key, '#ffffff'],
            cell: 15,
            amp: 70,
            live: k === 2,
            clear: true,
            x: spot.cx,
            y: stand + 20,
            zoom: fill(0.98 + k * 0.34 * hit(b))
          }),
          0,
          0
        );
      }
      g.globalAlpha = 1;
      wearing(g, src, { z: 0.98, y: stand + 20 });
      data(g, ['BACK', 'PRINTED TOO'], 64, say, { t, at });
      ruler(g, t, { color: key, speed: 200 });
    };
    const wear = (g, b, t, at, brand) => {
      fly(g, t, at - 5 * step);
      // The words run past behind it, then settle in front of it over the name
      if (b < 3)
        rows(g, 'WEAR IT.', t, {
          size: 300,
          fill: '#ffffff',
          line: '#ffffff',
          stay: -1,
          into: b / 0.9,
          keep: (b - 2) / 0.9
        });
      wearing(g, pose(0.6 * Math.sin((b - 0.4) * 0.95) * Math.min(1, b), true), {
        z: lerp(1.5, 1, hit(b * 0.8)) + 0.014 * b,
        y: spot.tall ? 900 : spot.landscape ? H / 2 : (spot.bot(1262) + 56) / 2
      });
      title(g, {
        t,
        at: at + 2.3 * step,
        words: [['WEAR IT.', at + 2.4 * step]],
        y: spot.bot(brand.show ? 1262 : 1390),
        h: 190,
        fill: '#ffffff'
      });
      if (brand.show) lockup(g, logo, { t, at: at + 1.5 * step, ink: key, url: brand.text });
    };

    /* ---------- the edit, in steps ---------- */

    /** @type {[number, Function, string[]?][]} */
    const CUTS = [
      [0, opening],
      [1, drawn, [study.inks[0]]],
      [2, dotted],
      [3, art, [study.inks[0], '#ffffff']],
      [5, strips],
      [6, split],
      [7, landed, [key, BLACK]],
      [KEEP, among],
      [11.75, colors],
      [WEAR, then, [other]],
      [14, blank],
      [IMPACT, printed, [key, other]],
      [17, close],
      [18, crowd, [key]],
      [19, reverse],
      [20, wear, [key, other]]
    ];
    const TAPS = [1, 5, 6, 7];
    let step = 1;

    // `state`: the builder's { timeline, overlay }
    function draw(ctx, t, { timeline, overlay }) {
      setFrame(width, height);
      step = timeline.step;
      const g = ctx;
      g.setTransform(g.canvas.width / W, 0, 0, g.canvas.height / H, 0, 0);
      g.imageSmoothingQuality = 'high';
      g.globalAlpha = 1;
      const now = Math.min(t, timeline.total - 0.001) / step;
      const [from, shot] = CUTS[lastOf(CUTS, ([b]) => now >= b)];
      shot(g, now - from, t, from * step, {
        show: overlay?.show !== false,
        text: overlay?.text ?? ''
      });
      if (now < 7.8) {
        const away =
          1000 *
          (clamp01((now - 1.3) / 0.4) ** 2 -
            hit((now - 4.3) / 0.5) +
            clamp01((now - 7.3) / 0.4) ** 2);
        fingertip(
          g,
          t,
          TAPS.map(b => b * step),
          { x: finger.x + 0.35 * away, y: finger.y + away }
        );
      }
      for (const [b, , inks] of CUTS)
        if (inks) burst(g, `cut${b}`, (t - b * step + 0.13) / 0.29, inks, 0.42);
      g.setTransform(1, 0, 0, 1, 0, 0);
    }

    // Everything drawn once now, so nothing is met for the first time while it plays
    const spare = document.createElement('canvas');
    [spare.width, spare.height] = [W, H];
    const warm = spare.getContext('2d');
    const trial = proofExplainTimeline(60);
    for (let b = 0; b < TOTAL; b += 0.45) draw(warm, b, { timeline: trial, overlay: null });
    spare.width = 0;
    return { draw, dispose };
  }
}
