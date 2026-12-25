// The film's second chorus (2026-12-23): the piece becomes a shirt -- four blank panels, printed, then
// sewn round into a tee that turns while its shapes are switched on and off a panel at a time -- and
// then every product, one a beat. The panels are the tee's real ones at their real print sizes, and the
// photos are real mockups of this piece with their backgrounds out (scripts/film-products.mjs).
import { composeShirtSheet, BODY_RENDER, SLEEVE_RENDER } from '../components/TshirtPreview';
import teeHdUrl from '../assets/models/tshirt-hd/tshirt-hd.glb?url';
import { generateArtwork } from '../render/generateArtwork';
import { prepareNebula } from '../render/nebula';
import renderArtwork from '../render/renderArtwork';
import { instantViews, requestInstantMockup } from '../lib/instantMockupStore';
import { stableDefaultMockupOptions } from '../lib/mockupDefaults';
import { PRODUCT_SHORT_NAMES } from '../adBuilder/blockType';
import {
  H,
  PAPER,
  W,
  clamp01,
  dice,
  hit,
  inkOn,
  lastOf,
  lerp,
  loadImage,
  mono,
  wide
} from '../adBuilder/proof/kit';
import { tonesOf } from '../adBuilder/proof/press';
import {
  BLACK,
  corners,
  data,
  ease,
  flood,
  rows,
  ruler,
  title,
  upright
} from '../adBuilder/proof/shots';
import { PIECES, createScene } from './proofShirt';

// In the song's beats
const PANELS = 88;
const SEW = 90.5;
const TURN = 92.75;
const SWITCH = 94;
const RANGE = 98;
const ALL = 106;
const LEAVE = 110;
// Which of the four panels carry the shapes, and from when: front, back, left sleeve, right sleeve
/** @type {[number, number[]][]} */
const SWITCHES = [
  [94, [1, 1, 1, 1]],
  [94.75, [0, 1, 1, 1]],
  [95.5, [1, 1, 0, 0]],
  [96.75, [0, 0, 1, 1]],
  [97.5, [1, 1, 1, 1]]
];
// The products that get a beat each, in the order they come, and the photo of each
export const CAST = [388, 390, 784, 274, 654, 630, 458, 798];
const PRODUCTS = [
  257, 261, 276, 320, 388, 717, 801, 615, 390, 693, 784, 604, 654, 458, 630, 420, 274, 744, 83, 798
];

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const cap = s => s.toUpperCase();

const SHIRT = 1000;
const SHEET = 2048;

// A product photo off its white background: everything near white that can be reached from the edge
function cutOut(img, white = 232) {
  const [w, h] = [img.naturalWidth, img.naturalHeight];
  const c = canvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, w, h);
  const d = px.data;
  const pale = i => {
    const [r, a, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
    return Math.min(r, a, b) > white && Math.max(r, a, b) - Math.min(r, a, b) < 9;
  };
  const out = new Uint8Array(w * h);
  const todo = [];
  const reach = i => {
    if (!out[i] && pale(i)) {
      out[i] = 1;
      todo.push(i);
    }
  };
  for (let x = 0; x < w; x++) [x, (h - 1) * w + x].forEach(reach);
  for (let y = 0; y < h; y++) [y * w, y * w + w - 1].forEach(reach);
  // The gaps it can't walk to: between an arm and a body, or two legs. Only ever pure white, which cloth
  // and skin never quite are, and never a lone speck of it.
  const pure = i => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] >= 763;
  for (let y = 3; y < h - 3; y += 2)
    for (let x = 3; x < w - 3; x += 2) {
      const i = y * w + x;
      if (out[i] || !pure(i)) continue;
      let all = true;
      for (const n of [-3, 3, -3 * w, 3 * w, -2 - 2 * w, 2 - 2 * w, -2 + 2 * w, 2 + 2 * w])
        if (!pure(i + n)) all = false;
      if (all) reach(i);
    }
  while (todo.length) {
    const i = todo.pop();
    const x = i % w;
    if (x > 0) reach(i - 1);
    if (x < w - 1) reach(i + 1);
    if (i >= w) reach(i - w);
    if (i < w * (h - 1)) reach(i + w);
  }
  const from = d.slice();
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let i = 0; i < w * h; i++) {
    if (out[i]) {
      d[i * 4 + 3] = 0;
      continue;
    }
    const [x, y] = [i % w, Math.floor(i / w)];
    // The edge: a soft pixel, and where it is dark hair or cloth, the white mixed into it taken out
    const R = 7;
    let open = 0;
    for (const n of [i - 1, i + 1, i - w, i + w]) if (out[n]) open++;
    let near = open > 0;
    for (let k = 2; k <= R && !near; k++)
      for (const n of [i - k, i + k, i - k * w, i + k * w]) if (out[n]) near = true;
    if (near) {
      const v = Math.min(from[i * 4], from[i * 4 + 1], from[i * 4 + 2]);
      let dark = 255;
      for (let b = -R; b <= R; b += 2)
        for (let a = -R; a <= R; a += 2) {
          const n = (i + a + b * w) * 4;
          if (n >= 0 && n < from.length && !out[n / 4])
            dark = Math.min(dark, Math.max(from[n], from[n + 1], from[n + 2]));
        }
      if (dark < 90 && v > 60) {
        const a = clamp01((255 - v) / (255 - 45));
        for (let k = 0; k < 3; k++)
          d[i * 4 + k] = a > 0.05 ? clamp01((from[i * 4 + k] / 255 - (1 - a)) / a) * 255 : 0;
        d[i * 4 + 3] = 255 * a * a;
      } else if (open) d[i * 4 + 3] = 255 - open * 70;
    }
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  g.putImageData(px, 0, 0);
  const cut = canvas(x1 - x0 + 1, y1 - y0 + 1);
  cut.getContext('2d').drawImage(c, -x0, -y0);
  // People are cropped by the photo's bottom edge, so they stand on the frame's
  return { art: cut, stands: y1 >= h - 3 };
}

// The photo each product is shown by: on a person where there is one
export const photoView = id => {
  const views = instantViews(id);
  return (views.find(x => /^front.* on model/i.test(x.name)) || views[0]).id;
};

export const blobOf = async (d, w, h, o = {}) => {
  const { signal: _s, priority: _p, highDensity: _h, ...renderContext } = /** @type {any} */ (o);
  const cfg = generateArtwork(d.seed, w, h, d.colors, d.settings, renderContext);
  await prepareNebula(cfg);
  return new Promise(done => renderArtwork(cfg).toBlob(done, 'image/jpeg', 0.92));
};

// The same photo from Printful, 2000px with its background already out (scripts/film-products.mjs), trimmed
async function clean(id, seed) {
  const img = await loadImage(`/.ads/film/products/${seed}/${id}.png`);
  const [w, h] = [img.naturalWidth, img.naturalHeight];
  const c = canvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 24) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  const art = canvas(x1 - x0 + 1, y1 - y0 + 1);
  art.getContext('2d').drawImage(c, -x0, -y0);
  return { art, stands: y1 >= h - 6 };
}

/** @param {{ design: any, press: any, bpm: number, opening: any }} o */
export async function createWear({ design, press, bpm, opening }) {
  const beat = 60 / bpm;
  const { inks, piece } = opening;
  const [amber, coral, teal, violet] = inks;

  /* ---------- the shirt ---------- */

  const draw = async (w, h, includeGeometry) => {
    const cfg = generateArtwork(design.seed, w, h, design.colors, design.settings, {
      includeGeometry
    });
    await prepareNebula(cfg);
    return renderArtwork(cfg);
  };
  const sheetOf = async shapes => {
    const body = await draw(BODY_RENDER.w, BODY_RENDER.h, shapes);
    return composeShirtSheet(
      body,
      body,
      await draw(SLEEVE_RENDER.w, SLEEVE_RENDER.h, shapes),
      SHEET
    );
  };
  const full = await sheetOf(true);
  const plain = await sheetOf(false);
  const mixed = on => {
    const c = canvas(SHEET, SHEET);
    const g = c.getContext('2d');
    g.drawImage(full, 0, 0);
    const k = SHEET / 2048;
    for (const p of PIECES) {
      if (on[p.panel]) continue;
      const box = [p.x - 8, p.y - 3, p.w + 16, p.h + 6].map(v => v * k);
      g.drawImage(plain, box[0], box[1], box[2], box[3], box[0], box[1], box[2], box[3]);
    }
    return c;
  };
  const mount = document.createElement('div');
  const shirt = await createScene(mount, SHIRT, { model: teeHdUrl, sheet: SHEET, ratio: 1 });
  const bare = shirt.keep(shirt.blank);
  const kept = new Map();
  for (const [, on] of SWITCHES)
    if (!kept.has(on.join())) kept.set(on.join(), shirt.keep(mixed(on)));
  const worn = kept.get('1,1,1,1');
  const box = shirt.canvas.width;
  // Its picture at `z`, its middle at x, y
  const place = (g, src, x, y, z, extra = null) => {
    if (extra)
      g.drawImage(
        press(src, { clear: true, live: true, x, y, zoom: (z * box) / Math.max(W, H), ...extra }),
        0,
        0
      );
    else g.drawImage(src, x - (box * z) / 2, y - (box * z) / 2, box * z, box * z);
  };

  /* ---------- the products ---------- */

  const photo = async (id, detail) => {
    const url = await requestInstantMockup(id, design, stableDefaultMockupOptions(id), blobOf, {
      view: photoView(id),
      detail
    });
    return loadImage(url);
  };
  const cast = [];
  for (const [i, id] of CAST.entries()) {
    // Another seed (?seed=) has no such photos: the site's own instant one, cut out here
    const { art, stands } = await clean(id, design.seed).catch(async () =>
      cutOut(await photo(id, true), id === 798 ? 241 : 232)
    );
    cast.push({
      name: cap(PRODUCT_SHORT_NAMES[id]),
      art,
      stands,
      tones: tonesOf(art),
      ink: inks[i % 4]
    });
  }
  const range = [];
  for (const id of PRODUCTS) {
    const img = await photo(id, false);
    const c = canvas(400, 400);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, 400, 400);
    range.push({ name: cap(PRODUCT_SHORT_NAMES[id]), art: c });
  }

  /* ---------- shots: the shirt ---------- */

  const NAMES = ['FRONT', 'BACK', 'SLEEVE', 'SLEEVE'];
  const SIZES = ['28 x 36 IN', '28 x 36 IN', '20 x 12 IN', '20 x 12 IN'];
  // Where the flat panels sit in the frame, for their labels: [x, y] of each one's outer top corner
  const LABELS = [
    [-1, 0.05],
    [1, 0.05],
    [-1, -0.42],
    [1, -0.42]
  ];
  const panels = (g, b, t, at) => {
    flood(g, amber);
    const p = clamp01((b - 0.75) / 1.5);
    shirt.show(bare, worn, p);
    shirt.draw({ yaw: 0, pitch: 0, open: 1.2, seams: 0.9 });
    const z = lerp(0.82, 0.72, hit(b / 1.4)) + 0.006 * b;
    place(g, shirt.canvas, W / 2, H / 2, z);
    ruler(g, t, { color: BLACK, x: W - 60, from: 90, to: H - 90, speed: 110 });
    NAMES.forEach((name, i) => {
      const [sx, sy] = LABELS[i];
      data(g, [name, SIZES[i]], W / 2 + sx * 560, H / 2 + sy * 560, {
        t,
        at: at + (0.15 + i * 0.25) * beat,
        size: 34,
        align: sx < 0 ? 'right' : 'left',
        fill: BLACK
      });
    });
    g.save();
    g.fillStyle = BLACK;
    g.font = wide(150, 900);
    g.fillText(`${Math.round(p * 100)}%`, 88, H - 90);
    g.restore();
    data(g, ['PRINTED FLAT'], 96, H - 245, { t, at: at + 0.3 * beat, size: 36, fill: BLACK });
  };
  const sew = (g, b, t, at) => {
    flood(g, amber);
    const p = clamp01(b / 1.9);
    const open = 1.2 * (1 - ease(p));
    shirt.show(worn);
    const yaw = lerp(-0.9, 0, ease((b - 1.1) / 1.1));
    shirt.draw({ yaw, pitch: 0, open, seams: 0.9 * clamp01(open * 1.4) });
    place(g, shirt.canvas, W / 2, H / 2 + 10 * p, lerp(0.735, 1.0, ease(p)));
    title(g, {
      t,
      at: at + 0.1 * beat,
      words: [['THEN SEWN', at + 0.15 * beat]],
      x: 96,
      w: 700,
      y: H - 230,
      h: 132,
      fill: BLACK
    });
  };
  const turning = (g, b, t, at) => {
    flood(g, BLACK);
    shirt.show(worn);
    shirt.draw({
      yaw: lerp(0.2, Math.PI * 2 - 0.35, ease((b + 0.12) / 1.45)),
      pitch: 0,
      open: 0,
      seams: 0
    });
    for (const k of [2, 1]) {
      g.globalAlpha = 0.55 / k;
      place(g, shirt.canvas, W / 2, H / 2, 1.06 + k * 0.42 * hit(b), {
        how: 'lines',
        ink: [BLACK, teal, '#ffffff'],
        cell: 20,
        amp: 70,
        live: k === 2
      });
    }
    g.globalAlpha = 1;
    place(g, shirt.canvas, W / 2, H / 2, 1.06);
    upright(g, 'ALL OVER', W - 90, H - 80, { t, at: at + 0.1 * beat, size: 130, fill: '#ffffff' });
  };
  // The panels as switches, each one a block that is solid while its shapes are on
  const switching = (g, b, t, at) => {
    const now = SWITCH + b;
    const k = lastOf(SWITCHES, s => now >= s[0]);
    const [from, on] = SWITCHES[k];
    flood(g, teal);
    shirt.show(kept.get(on.join()));
    // Round to whichever side is being changed
    const yaw = [0, 0.05, 0.75, -0.6, 0].reduce(
      (y, to, i) => lerp(y, to, i ? ease((now - SWITCHES[i][0] + 0.2) / 0.5) : 1),
      0
    );
    shirt.draw({ yaw, pitch: 0, open: 0, seams: 0 });
    place(g, shirt.canvas, W * 0.68, H / 2 + 10, 1.12 + 0.03 * (1 - hit((now - from) / 0.4)));
    const names = ['FRONT', 'BACK', 'LEFT SLEEVE', 'RIGHT SLEEVE'];
    names.forEach((name, i) => {
      const y = 330 + i * 150;
      const was = k ? SWITCHES[k - 1][1][i] : 0;
      const lit = lerp(was, on[i], hit((now - from) / 0.22));
      const appear = hit((b - i * 0.08) / 0.25);
      const w = 760 * appear;
      g.fillStyle = BLACK;
      g.fillRect(96, y, w, 128);
      g.fillStyle = amber;
      g.fillRect(96, y, w * lit, 128);
      if (appear < 0.95) return;
      g.fillStyle = lit > 0.5 ? BLACK : '#ffffff';
      g.font = wide(56, 900);
      g.fillText(name, 128, y + 84);
      g.font = mono(34);
      g.textAlign = 'right';
      g.fillText(on[i] ? 'ON' : 'OFF', 96 + 760 - 28, y + 77);
      g.textAlign = 'left';
    });
    title(g, {
      t,
      at: at + 0.15 * beat,
      words: [['PLACE THE SHAPES', at + 0.2 * beat]],
      x: 96,
      w: 760,
      y: 150,
      h: 132,
      fill: '#ffffff'
    });
  };

  /* ---------- shots: the products ---------- */

  // The cutout at height `h`, standing on the frame's bottom edge or floating in its middle
  const stand = (c, h, { x = W / 2, y = H / 2, z = 1, rot = 0 } = {}) => {
    const k = (h * z) / c.art.height;
    return {
      x,
      y: c.stands ? H + 4 - (c.art.height * k) / 2 : y,
      zoom: k / Math.max(W / c.art.width, H / c.art.height),
      rot
    };
  };
  const real = (g, c, at) => g.drawImage(press(c.art, { clear: true, ...at }), 0, 0);
  const flats = (g, c, at, ink = [BLACK, c.ink, '#ffffff']) =>
    g.drawImage(
      press(c.art, { clear: true, how: 'flats', cell: 8, cut: c.tones, ink, ...at }),
      0,
      0
    );
  const named = (g, c, t, at, o = {}) =>
    title(g, {
      t,
      at: at + 0.12 * beat,
      words: [[c.name, at + 0.16 * beat]],
      x: 96,
      w: 820,
      y: H - 250,
      h: 160,
      fill: '#ffffff',
      ...o
    });
  // How a beat arrives: from the side, big, then settling
  const come = (b, side) => side * W * 0.5 * (1 - hit((b + 0.06) / 0.34));

  const running = (g, c, b, t, at, side) => {
    flood(g, c.ink);
    rows(g, `${c.name} `, t, {
      size: 300,
      fill: BLACK,
      line: BLACK,
      stay: -1,
      into: b / 0.35 + 0.4,
      speed: 200
    });
    const p = stand(c, H * (c.stands ? 0.98 : 0.86), { z: 1.05 - 0.03 * b });
    p.x += come(b, side);
    real(g, c, p);
    named(g, c, t, at);
  };
  const triptych = (g, c, b, t, at) => {
    const w = W / 3;
    const p = stand(c, H * 0.96, { z: 1.06 - 0.04 * b });
    [
      [coral, pos => flats(g, c, pos, [BLACK, amber, '#ffffff'])],
      ['#ffffff', pos => real(g, c, pos)],
      [
        violet,
        pos =>
          g.drawImage(
            press(c.art, {
              clear: true,
              how: 'dots',
              cell: 18,
              slip: 14 * (1 - hit(b)),
              ink: [violet, '#ffffff', BLACK],
              ...pos
            }),
            0,
            0
          )
      ]
    ].forEach(([ground, print], i) => {
      const q = hit((b + 0.05 - i * 0.1) / 0.3);
      g.save();
      g.beginPath();
      g.rect(i * w, i % 2 ? H * (1 - q) : 0, w + 1, H * q);
      g.clip();
      g.fillStyle = String(ground);
      g.fillRect(i * w, 0, w + 1, H);
      /** @type {Function} */ (print)({ ...p, x: (i + 0.5) * w });
      g.restore();
    });
    named(g, c, t, at, { x: (W - 820) / 2 });
  };
  const striding = (g, c, b, t, at) => {
    flood(g, c.ink);
    // From the waist down, enormous
    const h = H * 1.75;
    const k = h / c.art.height;
    const p = {
      x: W * 0.52 + come(b, 1) * 0.5,
      y: H * 0.36 - 60 * b,
      zoom: k / Math.max(W / c.art.width, H / c.art.height),
      rot: -0.05 + 0.03 * b
    };
    for (const [n, dx] of [-620, 620].entries())
      flats(
        g,
        c,
        { ...p, x: p.x + dx * hit((b - 0.1) / 0.5), rot: p.rot },
        n ? [BLACK, amber, '#ffffff'] : [BLACK, coral, '#ffffff']
      );
    real(g, c, p);
    upright(g, c.name, 176, H - 56, { t, at: at + 0.1 * beat, size: 146, fill: '#ffffff' });
  };
  const ghosts = (g, c, b, t, at) => {
    flood(g, BLACK);
    const p = stand(c, H * 0.94, { z: 1.04 - 0.02 * b });
    for (const k of [2, 1]) {
      g.globalAlpha = 0.6 / k;
      g.drawImage(
        press(c.art, {
          clear: true,
          how: 'lines',
          cell: 20,
          amp: 60,
          ink: [BLACK, c.ink, '#ffffff'],
          ...p,
          zoom: p.zoom * (1 + k * 0.4 * hit(b / 0.8))
        }),
        0,
        0
      );
    }
    g.globalAlpha = 1;
    real(g, c, p);
    named(g, c, t, at, { fill: c.ink });
  };
  const looming = (g, c, b, t, at) => {
    flood(g, c.ink);
    const p = stand(c, H * 1.02, { x: W * 0.66, z: 1.12 - 0.05 * b });
    p.y = H * 0.56;
    flats(g, c, { ...p, x: p.x - 130 * hit(b / 0.4) }, [BLACK, inkOn(c.ink), BLACK]);
    real(g, c, p);
    corners(g, W * 0.66 - 330, 190, 660, 660, { t, at: at + 0.1, color: '#ffffff', reach: 190 });
    named(g, c, t, at, { w: 700 });
  };
  const crowd = (g, c, b, t) => {
    flood(g, c.ink);
    g.save();
    g.translate(W / 2, H / 2);
    const z = lerp(1.5, 1, hit(b / 0.6));
    g.scale(z, z);
    g.rotate(-0.2);
    const h = 470;
    const w = (c.art.width / c.art.height) * h;
    for (let r = -3; r <= 3; r++)
      for (let k = -5; k <= 5; k++)
        g.drawImage(
          c.art,
          k * (w + 46) + (r % 2 ? 1 : -1) * (40 + 60 * b) - w / 2,
          r * (h + 40) - h / 2,
          w,
          h
        );
    g.restore();
    title(g, {
      t,
      at: (RANGE + 7.12) * beat,
      words: [[c.name, (RANGE + 7.16) * beat]],
      x: (W - 900) / 2,
      w: 900,
      y: (H - 190) / 2,
      h: 190,
      fill: '#ffffff'
    });
  };
  const LOOKS = [
    (g, c, b, t, at) => running(g, c, b, t, at, 1),
    triptych,
    striding,
    (g, c, b, t, at) => running(g, c, b, t, at, -1),
    ghosts,
    looming,
    (g, c, b, t, at) => running(g, c, b, t, at, 1),
    crowd
  ];

  // All twenty on one sheet, the piece they all wear in the middle; then they leave it
  const [COLS, TW, TH] = [7, W / 7, H / 3];
  const MID = 10;
  const slots = Array.from({ length: 21 }, (_, i) => i).filter(i => i !== MID);
  const roll = dice('film-range');
  const order = slots
    .map(i => [roll(), i])
    .sort((a, b) => a[0] - b[0])
    .map(x => x[1]);
  const going = dice('film-leave');
  const leaving = slots
    .map(i => [going(), i])
    .sort((a, b) => a[0] - b[0])
    .map(x => x[1]);
  const sheet = (g, b, t, at) => {
    flood(g, PAPER);
    const now = ALL + b;
    const z = lerp(1.3, 1, hit(b / 1.6));
    const grow = ease((now - 113) / 1);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    slots.forEach((slot, n) => {
      const [x, y] = [(slot % COLS) * TW, Math.floor(slot / COLS) * TH];
      const p = hit((b - order.indexOf(slot) * 0.1) / 0.25);
      // One for every hi-hat, and a few to spare
      const off = hit((now - (LEAVE + 0.25 + leaving.indexOf(slot) * 0.15)) / 0.2);
      const h = (TH - 8) * p * (1 - off);
      if (h < 1) return;
      const item = range[n];
      g.save();
      g.beginPath();
      g.rect(x + 4, y + 4 + (TH - 8 - h) / 2, TW - 8, h);
      g.clip();
      g.fillStyle = '#ffffff';
      g.fillRect(x + 4, y + 4, TW - 8, TH - 8);
      g.drawImage(item.art, x + (TW - 266) / 2, y + 16, 266, 266);
      g.fillStyle = inks[slot % 4];
      g.fillRect(x + 4, y + TH - 60, TW - 8, 56);
      g.fillStyle = inkOn(inks[slot % 4]);
      g.font = mono(24);
      g.fillText(item.name, x + 20, y + TH - 24);
      g.restore();
    });
    g.restore();
    // The piece itself
    const q = hit(b / 0.3);
    const [mx, my] = [(MID % COLS) * TW, Math.floor(MID / COLS) * TH];
    const at0 = [
      W / 2 + (mx + 4 - W / 2) * z,
      H / 2 + (my + 4 - H / 2) * z,
      (TW - 8) * z,
      (TH - 8) * z
    ];
    const [x, y, w, h] = at0.map((v, i) => lerp(v, [0, 0, W, H][i], grow));
    g.save();
    g.beginPath();
    g.rect(x, y + (h * (1 - q)) / 2, w, h * q);
    g.clip();
    const k = Math.max(w / W, h / H);
    g.drawImage(piece.art, x + w / 2 - (W * k) / 2, y + h / 2 - (H * k) / 2, W * k, H * k);
    g.restore();
    title(g, {
      t,
      at: at + 0.4 * beat,
      off: at + 2.3 * beat,
      words: [['ONE PIECE, EVERY PRODUCT', at + 0.45 * beat]],
      x: (W - 1240) / 2,
      w: 1240,
      y: H - 210,
      h: 140,
      fill: BLACK
    });
  };

  /** @type {[number, Function, string[]?][]} */
  const cuts = [
    [PANELS, panels, [amber, BLACK]],
    [SEW, sew],
    [TURN, turning, [BLACK]],
    [SWITCH, switching, [teal]],
    ...CAST.map(
      (_, i) =>
        /** @type {[number, Function, string[]?]} */ ([
          RANGE + i,
          (g, b, t, at) => LOOKS[i](g, cast[i], b, t, at),
          i ? undefined : [amber, BLACK]
        ])
    ),
    [ALL, sheet, [PAPER]]
  ];
  return { cuts, dispose: () => shirt.dispose() };
}
