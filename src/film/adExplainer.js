// The Explainer in the Proof look, as an edit rather than a layout (2026-12-22, Aaron: "more complexity,
// more interesting movement, just a lot more happening"). Every beat or two is a different full-frame
// idea -- flat inks, line work, halftone, grids, macros -- cut on the music, with the same few words
// carrying it: TAP / TO MAKE / ART, KEEP / THE ONES / YOU LOVE, THEN / WEAR IT.
// A full frame changes at most about twice a second: faster can be harmful to watch.
import logoUrl from '../assets/images/logo.svg';
import { loadAd } from '../adBuilder/devApi';
import { explainTimeline } from '../adBuilder/explainComposer';
import { composeShirtSheet } from '../components/TshirtPreview';
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { createFlight } from './adFlight';
import { createPress, tonesOf } from './adPress';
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
  title,
  upright
} from './adShots';
import { createScene } from './proofShirt';
import { pinned } from './siteHero';
import {
  H,
  PAPER,
  W,
  clamp01,
  emblemOf,
  hit,
  inkOn,
  lerp,
  loadImage,
  lockup,
  makePiece,
  mono,
  spread,
  wave,
  wide
} from './adProofKit';

const EXPLAINER = 'refracted-fluence-explainer';
// Picked by eye: the opener, the one that is taken apart, then one for each tap after it
const PIECES = [38, 25, 34, 15];
const WALL = [5, 22, 2, 31, 12, 39, 0, 23, 6, 37, 33, 10, 3, 35, 17, 19, 36, 13, 26, 20];
const FINGER = { x: 540, y: 1180 };

export async function createExplainer() {
  const ad = await loadAd(EXPLAINER);
  const design = ad.design.data;
  const { beat, total } = explainTimeline(ad.music.plan.state.tempo);
  const fresh = i =>
    pinned(`tap-${i}`, PALETTE_PRESETS[i % 8].colors, {
      geometry: STUDIO_DEFAULT_GEOMETRY_SETTINGS
    });
  const logo = await loadImage(logoUrl);
  const dress = piece => ({
    ...piece,
    tones: tonesOf(piece.art),
    ink: [BLACK, piece.keys[0], piece.keys[1] ?? '#ffffff']
  });
  const pieces = [];
  for (const [i, n] of PIECES.entries())
    pieces.push(dress(await makePiece(fresh(n), W, H, { lines: i === 1 })));
  const [opener, study, second, third] = pieces;
  const kept = {
    ...dress(await makePiece(design, W, H)),
    name: ad.design.title.replace(/-[0-9a-f]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')
  };
  const key = kept.keys[0];
  const other = kept.keys[1] ?? '#ffffff';
  const wall = [];
  for (const n of WALL) wall.push(await makePiece(fresh(n), 432, 768, { lines: false }));
  const flight = await createFlight(design);
  const press = createPress();
  // The wall again in two inks, for once one of them has been kept
  const copy = (src, w, h) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    c.getContext('2d').drawImage(src, 0, 0, w, h);
    return c;
  };
  for (const w of wall)
    w.plate = copy(
      press(w.art, {
        how: 'flats',
        ink: [BLACK, '#26262b', '#3d3d45'],
        cell: 20,
        cut: tonesOf(w.art)
      }),
      432,
      768
    );
  const sheet = async (w, h) => (await makePiece(design, w, h, { lines: false })).art;
  const [body, sleeve] = [await sheet(1062, 1366), await sheet(728, 437)];
  const mount = document.createElement('div');
  const shirt = await createScene(mount, Math.round(1500 / Math.min(2, devicePixelRatio || 1)));
  shirt.load(composeShirtSheet(body, body, sleeve));
  const cloth = mount.querySelector('canvas');
  const pose = (yaw, printed, pitch = 0) => {
    shirt.climb(printed);
    shirt.draw({ yaw, pitch, open: 0, seams: 0 });
    return cloth;
  };
  // Once round, for the grid of them
  const turns = Array.from({ length: 24 }, (_, i) =>
    copy(pose((i / 24) * Math.PI * 2, 1.3), 400, 400)
  );
  const badge = emblemOf(kept.seed, kept.palette, 900);
  const airWave = spread('air', W / 2, 900);

  /* ---------- Tap ---------- */

  const opening = (g, b, t) => {
    g.drawImage(
      press(opener.art, {
        how: 'flats',
        ink: opener.ink,
        cut: opener.tones,
        zoom: 1.9 - 0.35 * b,
        rot: 0.12 - 0.1 * b,
        cell: 10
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
      y: 610,
      h: 470,
      fill: '#ffffff',
      guide: '#ffffff',
      squeeze: clamp01((b - 0.86) / 0.14)
    });
    data(g, [opener.name.toUpperCase(), `COLORS ${opener.palette.length}`], 60, 540, { t, at: -1 });
    data(g, ['1080 X 1920', 'READY'], W - 60, 540, { t, at: -1, align: 'right' });
  };
  // Drawn: line work going down on flat color while the camera backs off it
  const drawn = (g, b, t, at) => {
    flood(g, study.keys[0]);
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
    ruler(g, t, { color: BLACK, x: 1040 });
    title(g, { t, at, words: [['TO MAKE', at + 0.06]], y: 470, h: 210, w: 800, fill: BLACK });
    g.fillStyle = BLACK;
    g.font = wide(250, 900);
    g.fillText(String(n).padStart(3, '0'), 52, 1500);
    data(g, ['SHAPES DRAWN'], 64, 1290, { t, at, fill: BLACK });
  };
  const dotted = (g, b, t, at) => {
    g.drawImage(
      press(study.art, {
        how: 'dots',
        ink: [PAPER, study.keys[0], BLACK],
        cell: 30,
        slip: 46 * (1 - hit(b * 1.1)),
        zoom: lerp(2.9, 2.3, b),
        pin: [0.42 + 0.1 * b, 0.45],
        rot: 0.18 * (1 - b)
      }),
      0,
      0
    );
    ring(g, study, 790, 1240, 190, { t, at: at + 0.08, ink: BLACK });
    title(g, { t, at: at - 1, words: [['TO MAKE', at - 1]], y: 470, h: 210, w: 800, fill: BLACK });
    data(
      g,
      study.palette.map((c, i) => `${c} ${Math.round(study.shares[i] * 100)}%`),
      64,
      1250,
      {
        t,
        at: at + 0.1,
        fill: BLACK
      }
    );
  };
  const art = (g, b, t, at) => {
    g.drawImage(
      press(study.art, { zoom: 1.3 - 0.11 * ease(b / 2.4), rot: 0.05 * (1 - b / 2) }),
      0,
      0
    );
    title(g, {
      t,
      at: at + 0.02,
      off: at + 1.55 * beat,
      words: [['ART.', at + 0.1]],
      y: 640,
      h: 420,
      fill: '#ffffff'
    });
    data(g, [study.name.toUpperCase(), `${study.paths.length} SHAPES`], 60, 560, {
      t,
      at: at + 0.2,
      off: at + 1.5 * beat
    });
  };
  // Another, each brought on its own way
  const strips = (g, b, t, at) => {
    art(g, b + 2, t, at - 2 * beat);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const p = hit((b - i * 0.07) / 0.55);
      const w = W / n;
      const y = (i % 2 ? 1 : -1) * H * (1 - p);
      g.drawImage(second.art, i * w, 0, w + 1, H, i * w, y, w + 1, H);
    }
    label(g, t, at, second);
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
    label(g, t, at, third);
  };
  const landed = (g, b, t, at) => {
    g.drawImage(
      press(kept.art, {
        zoom: lerp(2.3, 1, ease(0.35 + b * 0.65)),
        rot: 0.2 * (1 - ease(0.35 + b * 0.65))
      }),
      0,
      0
    );
    label(g, t, at, kept);
  };
  const label = (g, t, at, piece) => {
    title(g, {
      t,
      at: at + 0.04,
      words: [['AGAIN', at + 0.1]],
      x: 60,
      w: 560,
      y: 470,
      h: 150,
      fill: piece.keys[0],
      guide: '#ffffff'
    });
    data(g, [piece.name.toUpperCase(), `${piece.palette.length} COLORS`], 60, 690, {
      t,
      at: at + 0.12
    });
  };

  /* ---------- Keep ---------- */

  const [stepX, stepY] = [W + 90, H + 210];
  // A bracket hops from piece to piece and settles on the one in the middle, in beats since KEEP
  const HOPS = [
    [0, -1, -1],
    [0.5, 1, 0],
    [1, 0, 1],
    [1.4, 0, 0]
  ];
  const among = (g, b, t, at) => {
    flood(g, BLACK);
    const back = ease(b / 1.5) * (1 - ease((b - 3) / 0.75));
    const z = Math.exp(Math.log(0.25) * back);
    const cy = lerp(H / 2, 1010, back);
    const saved = (b - 2) / 0.5;
    g.save();
    g.translate(W / 2, cy);
    g.rotate(-0.1 * back * (1 - ease(b / 2.6)));
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    for (let c = -3; c <= 3; c++)
      for (let r = -3; r <= 3; r++) {
        const own = !c && !r;
        if (!own && back === 0) continue;
        const slide = c ? (1 - ease(b / 1.5)) * 1500 * (c % 2 ? 1 : -1) : 0;
        const [x, y] = [c * stepX, r * stepY + slide];
        const w = wall[(((c + 3) * 7 + r + 3) * 3) % wall.length];
        const gone = clamp01(saved * 2.4 - Math.hypot(c, r) * 0.45);
        g.drawImage(own ? kept.art : gone >= 1 ? w.plate : w.art, x, y, W, H);
        if (!own && gone > 0 && gone < 1) {
          g.globalAlpha = gone;
          g.drawImage(w.plate, x, y, W, H);
          g.globalAlpha = 1;
        }
        g.fillStyle = own ? key : gone > 0.5 ? '#55555c' : '#ffffff';
        g.font = mono(82);
        if (z < 0.7) g.fillText(own ? kept.name : w.name, x, y + H + 120);
      }
    // the bracket
    let i = 0;
    HOPS.forEach(([a], k) => b >= a + 0.25 && (i = k));
    const [a, c1, r1] = HOPS[i];
    const [, c0, r0] = HOPS[Math.max(0, i - 1)];
    const p = hit((b - a - 0.25) / 0.3);
    if (z < 0.75 && back > 0.5) {
      const [x, y] = [lerp(c0, c1, p) * stepX, lerp(r0, r1, p) * stepY];
      const o = 34 + 60 * (1 - hit(saved)) * (saved > 0 ? 1 : 0);
      g.strokeStyle = saved > 0 ? key : '#ffffff';
      g.lineWidth = saved > 0 ? 44 : 22;
      g.strokeRect(x - o, y - o, W + 2 * o, H + 2 * o);
      g.fillStyle = g.strokeStyle;
      for (const [nx, ny] of [
        [x - o, y - o],
        [x + W + o, y - o],
        [x - o, y + H + o],
        [x + W + o, y + H + o]
      ])
        g.fillRect(nx - 45, ny - 45, 90, 90);
    }
    g.restore();
    title(g, {
      t,
      at: at + 0.35 * beat,
      off: at + 2.95 * beat,
      words: [
        ['KEEP', at + 0.42 * beat],
        ['THE ONES', at + 1.2 * beat],
        ['YOU LOVE.', at + 2 * beat]
      ],
      y: 470,
      h: 240,
      fill: saved > 0 ? key : '#ffffff',
      guide: '#ffffff'
    });
    if (b > 0.6 && b < 2.95)
      data(
        g,
        [
          saved > 0 ? 'SAVED 1' : `${wall.length + 1} PIECES`,
          saved > 0 ? kept.name.toUpperCase() : 'PICK ONE'
        ],
        60,
        1490,
        { t, at: at + 0.6 * beat }
      );
  };
  // What was kept: its colors as slabs, each as deep as its share, with the emblem turning over them
  const colors = (g, b, t, at) => {
    const deep = kept.shares.map(s => 0.09 + s * (1 - 0.09 * kept.palette.length));
    let y = 0;
    kept.palette.forEach((c, i) => {
      const h = deep[i] * H;
      const p = hit((b - i * 0.08) / 0.5);
      const x = (i % 2 ? 1 : -1) * W * (1 - p);
      g.fillStyle = c;
      g.fillRect(x, y, W, h + 1);
      const size = Math.min(150, h * 0.62);
      g.fillStyle = inkOn(c);
      g.font = wide(size, 900);
      if (i % 2) {
        g.textAlign = 'right';
        g.fillText(`${Math.round(kept.shares[i] * 100)}%`, W - 50 + x, y + h / 2 + size * 0.35);
        g.textAlign = 'left';
      } else g.fillText(`${Math.round(kept.shares[i] * 100)}%`, 50 + x, y + h / 2 + size * 0.35);
      g.font = mono(32);
      if (p > 0.95) g.fillText(c, i % 2 ? 50 : W - 190, y + h / 2 + 11);
      y += h;
    });
    const on = hit((b - 0.3) / 0.5);
    if (on > 0) {
      const s = 620 * (1.25 - 0.25 * on);
      g.save();
      g.translate(W / 2, 960);
      g.fillStyle = BLACK;
      g.fillRect(-380 * on, -380, 760 * on, 760);
      g.beginPath();
      g.rect(-380 * on, -380, 760 * on, 760);
      g.clip();
      g.rotate(b * 0.7 - 0.7);
      g.drawImage(badge, -s / 2, -s / 2, s, s);
      g.restore();
      corners(g, W / 2 - 380, 580, 760, 760, { t, at: at + 0.3 * beat, color: BLACK });
    }
  };

  /* ---------- Wear ---------- */

  const then = (g, b, t, at) => {
    const yaw = lerp(-2.4, 0.35, ease(0.2 + b * 0.45));
    flood(g, other);
    // the same shirt twice more, stepping away behind it
    const src = pose(yaw, 0);
    for (const k of [2, 1, 0]) {
      g.globalAlpha = [1, 0.5, 0.25][k];
      g.drawImage(
        press(src, {
          how: 'lines',
          ink: [other, BLACK, BLACK],
          cell: 17,
          lines: 3.4,
          amp: 60,
          live: k === 2,
          clear: true,
          x: 600 - k * 210 * hit(b),
          y: 1000,
          zoom: lerp(1.25, 1.02, hit(b))
        }),
        0,
        0
      );
    }
    g.globalAlpha = 1;
    ruler(g, t, { color: BLACK, x: 1040, speed: 240 });
    title(g, { t, at, words: [['THEN', at + 0.08]], y: 470, h: 240, w: 720, fill: BLACK });
    data(g, ['BLANK', 'ALL WHITE', 'WAITING FOR PRINT'], 64, 1440, {
      t,
      at: at + 0.15,
      fill: BLACK
    });
  };
  const blank = (g, b, t, at) => {
    flood(g, PAPER);
    const z = lerp(1.5, 0.9, hit(b * 0.9));
    const src = pose(lerp(0.5, 0, ease(b)), 0);
    g.drawImage(
      press(src, {
        how: 'dots',
        ink: [PAPER, other, BLACK],
        cell: 18,
        live: true,
        clear: true,
        zoom: z,
        y: 960,
        slip: 10
      }),
      0,
      0
    );
    g.globalAlpha = clamp01((b - 0.35) / 0.2);
    if (b > 0.35) g.drawImage(press(src, { clear: true, zoom: z, y: 960 }), 0, 0);
    g.globalAlpha = 1;
    corners(g, 150, 560, 780, 800, { t, at, color: BLACK, reach: 260 });
    data(g, ['FRONT', `${kept.seed}`], 64, 520, { t, at, fill: BLACK });
    data(g, [`PRINT IN ${Math.max(0, (1 - b) * beat).toFixed(2)}`], W - 64, 520, {
      t,
      at,
      fill: BLACK,
      align: 'right'
    });
  };
  const fly = (g, t, from) => {
    flight.draw(t - from, total - from);
    g.drawImage(flight.canvas, 0, 0);
  };
  // Straight from its own canvas unless it is being torn: one less trip through the press
  const wearing = (g, src, { zoom, x = W / 2, y = 960, rot = 0, tear = 0 }) => {
    if (tear > 0) {
      g.drawImage(press(src, { live: true, clear: true, zoom, x, y, rot, tear, seed: 3 }), 0, 0);
      return;
    }
    const size = H * zoom;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.drawImage(src, -size / 2, -size / 2, size, size);
    g.restore();
  };
  const printed = (g, b, t, at) => {
    flood(g, PAPER);
    flight.draw(t - at, total - at);
    wave(g, airWave, b / 1.1, flight.canvas);
    const p = clamp01((b - 0.05) / 1.25);
    wearing(g, pose(lerp(0, 0.75, ease((b - 0.8) / 1.4)), p * 1.3), {
      zoom: lerp(1.12, 0.9, hit(b * 0.7)),
      tear: 90 * clamp01(1 - b * 4)
    });
    // the line it is printing at
    if (p < 1) {
      const y = lerp(1380, 540, p);
      g.fillStyle = key;
      g.fillRect(0, y - 5, W, 10);
      g.fillRect(W - 280, y - 66, 220, 62);
      g.fillStyle = inkOn(key);
      g.font = mono(38);
      g.fillText(`${Math.round(p * 100)}%`.padStart(4), W - 220, y - 22);
    }
    data(g, ['PRINTING', kept.name.toUpperCase()], 64, 520, { t, at: at + 0.1 });
  };
  const close = (g, b, t, at) => {
    fly(g, t, at - 2 * beat);
    wearing(g, pose(lerp(-0.75, -0.35, b), 1.3), {
      zoom: 2.05,
      x: 600 - 160 * b,
      y: 1080 + 60 * b,
      rot: -0.12 + 0.05 * b
    });
    corners(g, 230, 640, 620, 620, { t, at: at + 0.05, color: '#ffffff', reach: 330 });
    data(g, ['SLEEVE TO HEM', 'PRINTED EDGE TO EDGE'], 64, 520, { t, at: at + 0.05 });
    upright(g, 'ALL OVER', 1000, 1500, { t, at: at + 0.05, size: 112, fill: '#ffffff' });
  };
  const crowd = (g, b, t) => {
    flood(g, key);
    const z = lerp(1.7, 1, hit(b * 0.8));
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.rotate(-0.12);
    for (let r = -5; r <= 4; r++)
      for (let c = -3; c <= 3; c++) {
        const x = (c - 0.5) * 420 + (r % 2 ? 1 : -1) * 120 * b;
        const i = (((Math.floor(t * 20) + c * 3 + r * 5) % 24) + 24) % 24;
        g.drawImage(turns[i], x, r * 400, 480, 480);
      }
    g.restore();
  };
  const reverse = (g, b, t, at) => {
    flood(g, BLACK);
    const src = pose(Math.PI + lerp(0.6, -0.25, ease(b)), 1.3);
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
          zoom: 0.86 + k * 0.3 * hit(b),
          y: 980
        }),
        0,
        0
      );
    }
    g.globalAlpha = 1;
    wearing(g, src, { zoom: 0.86, y: 980 });
    data(g, ['BACK', 'PRINTED TOO'], 64, 520, { t, at });
    ruler(g, t, { color: key, x: 1040, speed: 200 });
  };
  const wear = (g, b, t, at) => {
    fly(g, t, at - 5 * beat);
    // The words run past behind the shirt, then settle in front of it over the name
    if (b < 3)
      rows(g, 'WEAR IT.', t, {
        size: 300,
        fill: '#ffffff',
        line: '#ffffff',
        stay: -1,
        into: b / 0.9,
        keep: (b - 2) / 0.9
      });
    wearing(g, pose(0.6 * Math.sin((b - 0.4) * 0.95) * Math.min(1, b), 1.3), {
      zoom: lerp(1.5, 0.98, hit(b * 0.8)) + 0.014 * b,
      y: 900
    });
    title(g, {
      t,
      at: at + 2.3 * beat,
      words: [['WEAR IT.', at + 2.4 * beat]],
      y: 1262,
      h: 190,
      fill: '#ffffff'
    });
    lockup(g, logo, { t, at: at + 1.5 * beat, x: 60, y: 1462, w: 960, h: 118, accent: key });
  };

  /* ---------- the edit, in beats ---------- */

  /** @type {[number, Function, string[]?][]} */
  const CUTS = [
    [0, opening],
    [1, drawn, [study.keys[0], BLACK]],
    [2, dotted],
    [3, art, [study.keys[0], '#ffffff']],
    [5, strips],
    [6, split],
    [7, landed, [key, BLACK]],
    [8, among],
    [11.75, colors],
    [13, then, [other, BLACK]],
    [14, blank],
    [15, printed, [key, other]],
    [17, close],
    [18, crowd, [key, BLACK]],
    [19, reverse],
    [20, wear, [key, other]]
  ];
  const presses = [1, 5, 6, 7].map(b => b * beat);

  function draw(g, t) {
    const now = t / beat;
    let i = 0;
    CUTS.forEach(([b], k) => now >= b && (i = k));
    const [from, shot] = CUTS[i];
    shot(g, now - from, t, from * beat);
    if (now < 7.8) {
      const away =
        1000 *
        (clamp01((now - 1.3) / 0.4) ** 2 -
          hit((now - 4.3) / 0.5) +
          clamp01((now - 7.3) / 0.4) ** 2);
      fingertip(g, t, presses, { x: FINGER.x + 0.35 * away, y: FINGER.y + away, color: '#ffffff' });
    }
    for (const [b, , inks] of CUTS)
      if (inks) burst(g, `cut${b}`, (t - b * beat + 0.13) / 0.29, inks, 0.42);
  }

  // Everything drawn once now, so nothing is met for the first time while it plays
  const spare = document.createElement('canvas');
  [spare.width, spare.height] = [W, H];
  const warm = spare.getContext('2d');
  for (let b = 0; b < total / beat; b += 0.45) draw(warm, b * beat);
  spare.width = 0;
  return { draw, total, audioUrl: ad.music.audioUrl, name: EXPLAINER };
}
