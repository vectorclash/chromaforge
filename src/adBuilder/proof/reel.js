// The Reel in the Proof look, as an edit (see explainer.js): the flight in flat inks, in contour lines and
// for real, then each photo as a poster, for real with a window passing over it, and close up, cut on the
// beat. The photos are on screen for real most of the time. Takes adComposer.js's place, with the same
// draw / setPhotos / dispose, when an ad's look is 'proof'.
import logoUrl from '../../assets/images/logo.svg';
import { analyseAlpha } from '../photos';
import { SCENE_DURATION, SEAM_LEAD } from '../adTimeline';
import { PRODUCT_SHORT_NAMES } from '../productNames';
import { createFlightLoop } from '../feedPost';
import {
  H,
  PAPER,
  W,
  clamp01,
  colorBar,
  dice,
  emblemOf,
  hit,
  lastOf,
  lerp,
  loadFonts,
  loadImage,
  lockup,
  makePiece,
  resumer,
  setFrame,
  spot
} from './kit';
import { plainName } from './names';
import { createPress, tonesOf } from './press';
import { BLACK, burst, corners, data, ease, flood, rows, ruler, title, upright } from './shots';

const TRIAL = { beat: 0.5, flight: 2, products: [{ start: 2, end: 4 }], total: 4 };

// A photo laid into a frame-sized layer, once. `heart`: the middle of what it is a photo of.
//   on-model cutouts stand on the bottom edge; flat cutouts float; anything that runs off its own top or
//   sides, or has no transparency, fills the frame
function place(img) {
  const c = document.createElement('canvas');
  [c.width, c.height] = [W, H];
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const [iw, ih] = [img.naturalWidth, img.naturalHeight];
  const a = analyseAlpha(img);
  const edge = 0.01 * iw;
  const cropped = a.y < edge || (a.x < edge && a.x + a.w > iw - edge);
  let heart;
  let half = W / 2; // half its width, for how far the window has to travel
  if (!a.transparent || cropped) {
    const s = Math.max(W / iw, H / ih);
    g.drawImage(img, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
    heart = [W / 2, H / 2];
  } else if (a.toBottom) {
    const top = spot.tall ? 430 : spot.landscape ? 70 : 0.12 * H;
    const s = ((spot.tall ? 1.12 : 1.04) * (H - top)) / (ih - a.y);
    g.drawImage(img, spot.cx - (a.x + a.w / 2) * s, top - a.y * s, iw * s, ih * s);
    heart = [spot.cx, lerp(top, H, 0.48)];
    half = (a.w * s) / 2;
  } else {
    // Something tall and narrow (a whole person) may run on behind the lockup; a garment stays clear of it
    const slim = a.h > 1.7 * a.w;
    const [top, bottom] = spot.landscape
      ? [60, H - 60]
      : slim
        ? [spot.tall ? 330 : 50, spot.tall ? 1840 : H - 30]
        : [spot.top(500), spot.bot(1430)];
    const s = Math.min(((spot.landscape ? 0.52 : 0.9) * W) / a.w, (bottom - top) / a.h);
    const y = (top + bottom) / 2;
    g.drawImage(img, spot.cx - (a.x + a.w / 2) * s, y - (a.y + a.h / 2) * s, iw * s, ih * s);
    heart = [spot.cx, y];
    half = (a.w * s) / 2;
  }
  return { photo: c, heart, half, solid: !a.transparent };
}

/**
 * @param {{ design: any, title?: string | null, width: number, height: number, exact?: boolean, quality?: any, cancelled?: () => boolean }} o `cancelled`: as createProofExplainer's
 */
export async function createProofReel({
  design,
  title: name = null,
  width,
  height,
  exact = true,
  quality = null,
  cancelled = null
}) {
  const resume = resumer(width, height, cancelled);
  resume();
  await loadFonts();
  const logo = await loadImage(logoUrl);
  resume();
  const piece = await makePiece(design, W, H, { name: name && plainName(name) });
  resume();
  const flight = await createFlightLoop(design, W, H, { exact, seconds: SCENE_DURATION, quality });
  let press;
  try {
    resume();
    press = createPress();
  } catch (e) {
    flight.dispose();
    throw e;
  }
  const badge = emblemOf(piece.seed, piece.palette, 900);
  const tones = tonesOf(piece.art);
  const inks = piece.inks;
  const ink = n => inks[n % inks.length];
  const words = piece.name.toUpperCase().split(' ');
  let people = []; // each photo, placed, with its name

  // What this frame is part of, set by draw
  let beat = 0.5;
  let flown = 2;
  let still = false; // a cover, which names the product and not the side of it

  // As the current Reel flies it: slowing into the first product, then drifting on behind
  const fly = t => {
    const window = SCENE_DURATION - 2 * SEAM_LEAD;
    const cut = SCENE_DURATION - SEAM_LEAD;
    flight.draw(
      t < flown ? cut - (flown - t) * Math.min(1, window / flown) : cut + (t - flown) * 0.35
    );
    return flight.canvas;
  };
  const put = (g, src, how) => g.drawImage(press(src, how), 0, 0);

  /* ----- the flight ----- */

  // Hard inks at full speed would flicker, so these two fly slower than the real thing
  const flat = (g, b, t, at) => {
    put(g, fly(t * 0.4), {
      how: 'flats',
      live: true,
      ink: [BLACK, ink(0), '#ffffff'],
      cut: tones,
      zoom: 1.5 - 0.15 * b,
      rot: 0.12 * (1 - b / 2)
    });
    title(g, {
      t,
      at: -1,
      words: words[1]
        ? [
            [words[0], -1],
            [words[1], at + beat]
          ]
        : [[words[0], -1]],
      x: 0,
      w: W,
      y: spot.mid(700),
      h: 330,
      fill: '#ffffff'
    });
    data(g, [`SEED ${piece.seed}`, `${piece.shapes} SHAPES`], 60, spot.mid(620), { t, at: -1 });
  };
  const lined = (g, b, t, at) => {
    put(g, fly(at * 0.3 + (t - at) * 0.08), {
      how: 'lines',
      live: true,
      ink: [ink(1), BLACK, BLACK],
      cut: tones,
      cell: 26,
      lines: 5,
      amp: 130,
      zoom: 1.2 + 0.08 * b
    });
    ruler(g, t, { color: BLACK, speed: 300 });
    const half = Math.min(370, 0.36 * H);
    const s = 1.73 * half * lerp(1.3, 1, hit(b));
    const open = hit(b / 0.35);
    g.save();
    g.beginPath();
    g.rect(W / 2 - half, H / 2 - half * open, 2 * half, 2 * half * open);
    g.clip();
    flood(g, BLACK);
    g.translate(W / 2, H / 2);
    g.rotate(b * 0.9 - 0.9);
    g.drawImage(badge, -s / 2, -s / 2, s, s);
    g.restore();
    corners(g, W / 2 - half, H / 2 - half, 2 * half, 2 * half, { t, at: at + 0.06, color: BLACK });
  };
  // For real, fast, with its colors being read off it
  const through = (g, b, t, at) => {
    put(g, fly(t), { live: true, zoom: 1.12, tear: 60 * clamp01(1 - b * 5) });
    // A long flight is read again every bar. Rounding can put its first frame a hair before 0.
    const round = Math.max(0, Math.floor(b / 4));
    for (let k = 0; k < 3; k++) {
      const roll = dice(`mark${round}-${k}`);
      const x = lerp(0.1, 0.62, roll()) * W;
      const y = lerp(spot.top(480), spot.bot(1240), roll());
      const s = 190 + 80 * roll();
      const on = at + round * 4 * beat + k * 0.09;
      if (t < on) continue;
      corners(g, x, y, s, s, { t, at: on, color: '#ffffff', reach: 46, node: 14 });
      data(g, [piece.palette[(k + round) % piece.palette.length]], x, y + s + 66, {
        t,
        at: on + 0.06
      });
    }
  };

  /* ----- the photos ----- */

  // A photo with the camera at `zoom` on the middle of what it shows, that point moved by `dx`, `dy`
  /** @type {(i: number, zoom: number, o?: any) => any} */
  const view = (i, zoom, { dx = 0, dy = 0, ...how } = {}) => {
    const [x, y] = people[i].heart;
    return { clear: true, zoom, pin: [x / W, y / H], x: x + dx, y: y + dy, ...how };
  };

  // First, in flat inks on flat color, with two more of them stepping away or their name running past
  const poster = (g, i, b, t, at) => {
    const { photo, tones: cut, names } = people[i];
    const ground = ink(i + 1);
    flood(g, ground);
    if (i % 2)
      rows(g, names[0], t, {
        size: 380,
        fill: '#ffffff',
        line: '#ffffff',
        stay: -1,
        into: b / 0.5,
        speed: 420
      });
    else
      for (const k of [2, 1])
        put(
          g,
          photo,
          view(i, 1, {
            how: 'lines',
            ink: [ground, BLACK, BLACK],
            cell: 18,
            lines: 3,
            dx: (k * 2 - 3) * 330 * hit(b * 1.2)
          })
        );
    put(
      g,
      photo,
      view(i, lerp(1.22, 1.06, hit(b)), {
        how: i % 2 ? 'dots' : 'flats',
        ink: i % 2 ? [PAPER, ink(i), BLACK] : [BLACK, ink(i), '#ffffff'],
        cut,
        cell: i % 2 ? 16 : 8,
        slip: 14 * (1 - hit(b))
      })
    );
    ruler(g, t, { color: BLACK, speed: 300 });
    label(g, i, t, at);
  };
  // Then for real, the camera closing in all the while
  const real = (g, i, b, t, at, last, posed) => {
    g.drawImage(fly(t), 0, 0, W, H);
    const { photo, solid } = people[i];
    const settle = hit((b - 1) * 1.2);
    if (b < 2.6 && !solid)
      for (const k of [2, 1]) {
        g.globalAlpha = 0.9 * (1 - settle * 0.75);
        put(
          g,
          photo,
          view(i, 1.06 + k * 0.16 * settle, {
            how: 'lines',
            ink: [BLACK, '#ffffff', '#ffffff'],
            cell: 20,
            lines: 3
          })
        );
      }
    g.globalAlpha = 1;
    put(
      g,
      photo,
      view(i, 1.06 + 0.035 * (b - 1), { tear: posed ? 70 * clamp01(1 - (b - 1) * 5) : 0 })
    );
    loupe(g, i, b, t, at, last);
    label(g, i, t, at);
  };
  // A window that passes over it, and shows it as it was printed
  const loupe = (g, i, b, t, at, last) => {
    const { photo, tones: cut, heart, half } = people[i];
    const on = hit((b - 1.5) / 0.35) * (1 - ease((b - (last ? 3.4 : 2.65)) / 0.35));
    if (on <= 0) return;
    const go = ease((b - 1.6) / (last ? 1.8 : 1.1));
    const size = Math.min(430, 0.34 * H);
    const h = size * on;
    const x = heart[0] - size / 2 + lerp(-1, 1, i % 2 ? 1 - go : go) * Math.min(240, half * 0.6);
    const y = heart[1] - size * 0.68 + 40 * go + (size - h) / 2;
    const way = i % 4;
    g.save();
    g.beginPath();
    g.rect(x, y, size, h);
    g.clip();
    flood(g, ink(i + 1));
    put(
      g,
      photo,
      view(i, 1.06 + 0.035 * (b - 1), {
        how: ['lines', 'flats', 'dots', 'lines'][way],
        ink:
          way === 1
            ? [BLACK, ink(i), '#ffffff']
            : way === 2
              ? ['#ffffff', ink(i), BLACK]
              : [BLACK, BLACK, BLACK],
        cut,
        cell: way === 1 ? 8 : 15,
        lines: 4,
        amp: 110
      })
    );
    g.restore();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.strokeRect(x, y, size, h);
    corners(g, x, y, size, h, { t, at: at + 1.5 * beat, color: '#ffffff', reach: 70 });
  };
  // Last, close on the print
  const close = (g, i, u, t, from) => {
    g.drawImage(fly(t), 0, 0, W, H);
    const way = i % 2 ? -1 : 1;
    const heart = people[i].heart;
    put(
      g,
      people[i].photo,
      view(i, 2.15 - 0.25 * ease(u), {
        dx: way * 60 * u + W / 2 - heart[0],
        dy: H / 2 - heart[1] - 0.1 * H,
        rot: -way * 0.1 * (1 - 0.5 * u)
      })
    );
    const s = Math.min(600, 0.46 * H);
    corners(g, W / 2 - s / 2, H / 2 - s * 0.62, s, s, {
      t,
      at: from,
      color: '#ffffff',
      reach: 330
    });
    upright(g, piece.seed.slice(0, 9).toUpperCase(), W - 70, spot.bot(1370), {
      t,
      at: from,
      size: Math.min(110, 0.09 * H),
      fill: '#ffffff'
    });
  };
  const label = (g, i, t, at) => {
    const names = still ? people[i].names.slice(0, 1) : people[i].names;
    title(g, {
      t,
      at: at + 0.04,
      words: names.map((n, k) => [n, k ? at + 2 * beat : at + 0.1]),
      w: 470,
      y: spot.bot(1290),
      h: 140,
      pad: 30,
      fill: ink(i),
      guide: '#ffffff'
    });
  };

  // `state`: the builder's { timeline, overlay }, and `cover` for the default cover (coverTime.js)
  function draw(ctx, t, { timeline, overlay, cover = false }) {
    setFrame(width, height);
    still = cover;
    beat = timeline.beat;
    flown = timeline.flight;
    const g = ctx;
    g.setTransform(g.canvas.width / W, 0, 0, g.canvas.height / H, 0, 0);
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = 1;
    // A fast song leaves some of the cuts out: a full frame should not change more than about twice a
    // second (faster can be harmful to watch)
    const quick = beat < 0.42;
    const products = timeline.products.slice(0, people.length);
    const i = lastOf(products, p => t >= p.start);
    const cuts = [];
    if (i < 0) {
      const beats = flown / beat;
      // flat for two beats, lines for one (two in a longer flight), then the flight itself
      const from = beats < 3.5 ? [0, beats / 2] : quick ? [0, 2] : [0, 2, beats > 6 ? 4 : 3];
      const shots = from.length === 3 ? [flat, lined, through] : [flat, through];
      const k = lastOf(from, b => t >= b * beat);
      shots[k](g, t / beat - from[k], t, from[k] * beat);
    } else {
      const { start: at, end } = products[i];
      const b = (t - at) / beat;
      const long = (end - at) / beat;
      // The last one is never cut away from: it is what the lockup sits under
      const last = i === products.length - 1;
      const posed = long > 3 || i % 2 === 0; // half-bar products: every other one gets a poster
      const zoomed = long > 3 && !quick && !last;
      if (posed && b < 1) poster(g, i, b, t, at);
      else if (zoomed && b >= long - 1) close(g, i, b - long + 1, t, end - beat);
      else real(g, i, posed ? b : b + 1, t, at, last, posed);
    }
    products.forEach((p, k) => cuts.push([p.start, k + 1]));
    for (const [c, k] of cuts)
      burst(g, `reel${k}`, (t - c + 0.1) / 0.24, [ink(k), ink(k), ink(k + 1)], 0.4);
    // The name goes up a beat after the first product, or with no products, on the last bar
    const brand = products.length
      ? products[0].start + beat
      : Math.max(0, timeline.total - 4 * beat);
    if (overlay?.show !== false && t >= brand) {
      const y = spot.bot(1462);
      lockup(g, logo, { t, at: brand, y, ink: inks[0], url: overlay?.text ?? '' });
      colorBar(g, piece, 60, y - 14, spot.tw, 14, (t - brand) / 0.5);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // Photos arrive after the scene is built, and change while it plays
  const placed = new Map();
  let turn = 0;
  async function setPhotos(photos) {
    const mine = ++turn;
    const images = await Promise.all(photos.map(p => loadImage(p.url)));
    if (mine !== turn) return;
    setFrame(width, height);
    people = photos.map((p, i) => {
      if (!placed.has(p.url)) {
        const at = place(images[i]);
        placed.set(p.url, { ...at, tones: tonesOf(at.photo) });
      }
      const side = /-(front|back|left|right)-/.exec(p.source ?? '')?.[1];
      const short = PRODUCT_SHORT_NAMES[p.productId] ?? 'New';
      return {
        ...placed.get(p.url),
        names: [short, side].filter(Boolean).map(n => n.toUpperCase())
      };
    });
  }

  // Both ways of printing the flight drawn once now, so neither is met for the first time mid-play
  const spare = document.createElement('canvas');
  [spare.width, spare.height] = [W, H];
  for (const t of [0, 1.2, 1.7])
    draw(spare.getContext('2d'), t, { timeline: TRIAL, overlay: null });
  spare.width = 0;

  let gone = false;
  return {
    draw,
    setPhotos,
    dispose() {
      if (gone) return;
      gone = true;
      turn++;
      flight.dispose();
      press.dispose();
    }
  };
}
