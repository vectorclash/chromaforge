// The Reel in the Proof look, as an edit (see adExplainer.js): the flight shown four ways, then each photo
// as flat inks, for real, and close up, cut on the beat. The photos are on screen for real most of the time.
import logoUrl from '../assets/images/logo.svg';
import { loadAd } from '../adBuilder/devApi';
import { adTimeline } from '../adBuilder/adTimeline';
import { PRODUCT_SHORT_NAMES } from '../adBuilder/blockType';
import { createFlight } from './adFlight';
import { createPress, tonesOf } from './adPress';
import { BLACK, burst, corners, data, ease, flood, rows, ruler, title, upright } from './adShots';
import {
  H,
  PAPER,
  W,
  clamp01,
  colorBar,
  dice,
  emblemOf,
  figure,
  hit,
  lastOf,
  lerp,
  loadImage,
  lockup,
  makePiece
} from './adProofKit';

const REEL = 'radiative-inclination-tee-hoodie';

export async function createReel() {
  const ad = await loadAd(REEL);
  const design = ad.design.data;
  const photos = ad.slots.flatMap(s => s.photos.map(p => ({ ...p, productId: s.productId })));
  const [piece, flight, logo, ...images] = await Promise.all([
    makePiece(design, W, H),
    createFlight(design),
    loadImage(logoUrl),
    ...photos.map(p => loadImage(p.url))
  ]);
  const press = createPress();
  const tl = adTimeline({
    tempo: ad.music.plan.state.tempo,
    ...ad.timing,
    productCount: photos.length
  });
  const { beat } = tl;
  const tones = tonesOf(piece.art);
  const inks = [...piece.keys, '#ffffff'];
  const ink = n => inks[n % piece.keys.length];
  const people = images.map(img => {
    const { photo } = figure(img, { top: 430, cx: W / 2, zoom: 1.12 });
    return { photo, tones: tonesOf(photo) };
  });
  const names = photos.map((p, i) => {
    const side = /-(front|back|left|right)-/.exec(p.source)?.[1] ?? 'front';
    return [PRODUCT_SHORT_NAMES[photos[i].productId].toUpperCase(), side.toUpperCase()];
  });
  const badge = emblemOf(piece.seed, piece.palette, 900);
  // The name it was saved under
  piece.name = ad.design.title.replace(/-[0-9a-f]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const words = piece.name.toUpperCase().split(' ');

  const fly = t => {
    flight.draw(t, tl.flight);
    return flight.canvas;
  };
  const put = (g, src, how) => g.drawImage(press(src, how), 0, 0);

  /* ----- the flight, four ways ----- */

  // Hard inks at full speed would flicker, so these two fly slower than the real thing
  const flat = (g, b, t, at) => {
    put(g, fly(t * 0.4), {
      how: 'flats',
      live: true,
      ink: [BLACK, ink(0), '#ffffff'],
      cut: tones,
      cell: 10,
      zoom: 1.5 - 0.15 * b,
      rot: 0.12 * (1 - b / 2)
    });
    title(g, {
      t,
      at: -1,
      words: [
        [words[0], -1],
        [words[1] ?? words[0], at + beat]
      ],
      x: 0,
      w: W,
      y: 700,
      h: 330,
      fill: '#ffffff'
    });
    data(g, [`SEED ${piece.seed}`, `${piece.paths.length} SHAPES`], 60, 620, { t, at: at - 1 });
  };
  const lined = (g, b, t, at) => {
    put(g, fly(t * 0.3), {
      how: 'lines',
      live: true,
      ink: [ink(1), BLACK, BLACK],
      cut: tones,
      cell: 26,
      lines: 5,
      amp: 130,
      zoom: 1.2 + 0.2 * b
    });
    ruler(g, t, { color: BLACK, x: 1040, speed: 300 });
    const s = 640 * lerp(1.3, 1, hit(b));
    const open = hit(b / 0.35);
    g.save();
    g.beginPath();
    g.rect(W / 2 - 370, 940 - 370 * open, 740, 740 * open);
    g.clip();
    flood(g, BLACK);
    g.translate(W / 2, 940);
    g.rotate(b * 0.9 - 0.9);
    g.drawImage(badge, -s / 2, -s / 2, s, s);
    g.restore();
    corners(g, W / 2 - 370, 570, 740, 740, { t, at: at + 0.06, color: BLACK });
  };
  // Straight, fast, with the inspector reading it
  const through = (g, b, t, at) => {
    put(g, fly(t), { live: true, zoom: 1.12, tear: 60 * clamp01(1 - b * 5) });
    for (let k = 0; k < 3; k++) {
      const roll = dice(`mark${k}`);
      const [x, y] = [lerp(120, 660, roll()), lerp(480, 1240, roll())];
      const on = at + k * 0.09;
      if (t < on) continue;
      const s = 190 + 80 * roll();
      corners(g, x, y, s, s, { t, at: on, color: '#ffffff', reach: 46, node: 14 });
      const c = piece.palette[k % piece.palette.length];
      data(g, [c], x, y + s + 66, { t, at: on + 0.06 });
    }
  };

  /* ----- the photos ----- */

  // Beat one: the person in flat inks on flat color, with two more of them stepping away
  const poster = (g, i, b, t, at) => {
    const { photo, tones: cut } = people[i];
    const ground = ink(i + 1);
    flood(g, ground);
    if (i % 2) {
      rows(g, names[i][0], t, {
        size: 380,
        fill: '#ffffff',
        line: '#ffffff',
        stay: -1,
        into: b / 0.5,
        speed: 420
      });
    } else
      for (const k of [2, 1])
        put(g, photo, {
          how: 'lines',
          clear: true,
          ink: [ground, BLACK, BLACK],
          cell: 18,
          lines: 3,
          amp: 90,
          x: W / 2 + (k * 2 - 3) * 330 * hit(b * 1.2),
          zoom: 1
        });
    put(g, photo, {
      how: i % 2 ? 'dots' : 'flats',
      clear: true,
      ink: i % 2 ? [PAPER, ink(i), BLACK] : [BLACK, ink(i), '#ffffff'],
      cut,
      cell: i % 2 ? 16 : 8,
      slip: 14 * (1 - hit(b)),
      zoom: lerp(1.28, 1.08, hit(b)),
      pin: [0.5, 0.45],
      y: H * 0.45
    });
    ruler(g, t, { color: BLACK, x: 1040, speed: 300 });
    label(g, i, t, at);
  };
  // A window that passes over the person, and shows them as they were printed
  const loupe = (g, i, b, t, at) => {
    const { photo, tones: cut } = people[i];
    const on =
      hit((b - 1.5) / 0.35) * (1 - ease((b - (i === people.length - 1 ? 3.4 : 2.65)) / 0.35));
    if (on <= 0) return;
    const go = ease((b - 1.6) / (i === people.length - 1 ? 1.8 : 1.1));
    const [w, h] = [430, 430 * on];
    const x = lerp(i % 2 ? 580 : 90, i % 2 ? 120 : 560, go);
    const y = lerp(i % 2 ? 800 : 850, i % 2 ? 850 : 810, go) + (430 - h) / 2;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    flood(g, ink(i + 1));
    put(g, photo, {
      how: ['lines', 'flats', 'dots', 'lines'][i % 4],
      clear: true,
      ink: [
        [BLACK, BLACK, BLACK],
        [BLACK, ink(i), '#ffffff'],
        ['#ffffff', ink(i), BLACK],
        [BLACK, BLACK, BLACK]
      ][i % 4],
      cut,
      cell: [15, 8, 15, 15][i % 4],
      lines: 4,
      amp: 110,
      zoom: 1.08 + 0.035 * (b - 1),
      pin: [0.5, 0.45],
      y: H * 0.45
    });
    g.restore();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.strokeRect(x, y, w, h);
    corners(g, x, y, w, h, { t, at: at + 1.5 * beat, color: '#ffffff', reach: 70 });
  };
  // Then for real, the camera closing in on them all the while
  const real = (g, i, b, t, at) => {
    g.drawImage(fly(t), 0, 0);
    const { photo } = people[i];
    const settle = hit((b - 1) * 1.2);
    // an echo of them in line, falling away behind
    if (b < 2.6)
      for (const k of [2, 1]) {
        g.globalAlpha = 0.9 * (1 - settle * 0.75);
        put(g, photo, {
          how: 'lines',
          clear: true,
          ink: [BLACK, '#ffffff', '#ffffff'],
          cell: 20,
          lines: 3,
          amp: 90,
          pin: [0.5, 0.5],
          y: H / 2,
          zoom: 1.08 + k * 0.16 * settle
        });
      }
    g.globalAlpha = 1;
    put(g, photo, {
      clear: true,
      zoom: 1.08 + 0.035 * (b - 1),
      pin: [0.5, 0.45],
      y: H * 0.45,
      tear: 70 * clamp01(1 - (b - 1) * 5)
    });
    if (b > 1.5) loupe(g, i, b, t, at);
    label(g, i, t, at);
  };
  // Last beat: close on the print
  const close = (g, i, b, t, at) => {
    const u = b - 3;
    g.drawImage(fly(t), 0, 0);
    put(g, people[i].photo, {
      clear: true,
      zoom: 2.15 - 0.25 * ease(u),
      pin: [i % 2 ? 0.55 : 0.47, 0.6],
      x: W / 2 + (i % 2 ? -1 : 1) * 60 * u,
      y: 960,
      rot: (i % 2 ? 0.1 : -0.1) * (1 - 0.5 * u)
    });
    corners(g, 210, 640, 660, 560, { t, at: at + 3 * beat, color: '#ffffff', reach: 330 });
    upright(g, piece.seed.toUpperCase(), 1010, 1370, {
      t,
      at: at + 3 * beat,
      size: 110,
      fill: '#ffffff'
    });
  };
  const label = (g, i, t, at) => {
    title(g, {
      t,
      at: at + 0.04,
      words: [
        [names[i][0], at + 0.1],
        [names[i][1], at + 2 * beat]
      ],
      x: 60,
      w: 470,
      y: 1290,
      h: 140,
      pad: 30,
      fill: ink(i),
      guide: '#ffffff'
    });
  };

  const brand = tl.products[0].start + beat;
  const cuts = [2 * beat, ...tl.products.map(p => p.start)];

  function draw(g, t) {
    const i = lastOf(tl.products, p => t >= p.start);
    if (i < 0) {
      const k = t < 2 * beat ? 0 : t < 3 * beat ? 1 : 2;
      const at = [0, 2, 3][k] * beat;
      [flat, lined, through][k](g, (t - at) / beat, t, at);
    } else {
      const at = tl.products[i].start;
      const b = (t - at) / beat;
      // The last one is never cut away from: it is what the lockup sits under
      const last = i === people.length - 1;
      if (b < 1) poster(g, i, b, t, at);
      else if (b < 3 || last) real(g, i, b, t, at);
      else close(g, i, b, t, at);
    }
    cuts.forEach((c, k) => {
      if (k)
        burst(g, `reel${k}`, (t - c + 0.1) / 0.24, [ink(k || 1), ink(k || 1), ink(k + 1)], 0.4);
    });
    if (t >= brand) {
      lockup(g, logo, { t, at: brand, x: 60, y: 1462, w: 960, h: 118, accent: piece.keys[0] });
      colorBar(g, piece, 60, 1448, 960, 14, (t - brand) / 0.5);
    }
  }
  return { draw, total: tl.total, audioUrl: ad.music.audioUrl, name: REEL };
}
