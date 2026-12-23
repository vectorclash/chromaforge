// The Explainer in the Proof look, as one shot: a finger taps, pieces land one over another faster and
// faster until one is kept; the camera pulls back from it to a wall of others, comes in again, and it
// goes into a shirt. The first version (adExplainerBefore.js) played the same long print for every tap,
// in blocks an eighth of the screen wide, as three separate scenes (Aaron: "a little chunky").
import logoUrl from '../assets/images/logo.svg';
import { loadAd } from '../adBuilder/devApi';
import { explainTimeline } from '../adBuilder/explainComposer';
import { composeShirtSheet } from '../components/TshirtPreview';
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { createFlight } from './adFlight';
import { createScene } from './proofShirt';
import { pinned } from './siteHero';
import {
  H,
  INK,
  ROW,
  TICKET,
  W,
  clamp01,
  fitWide,
  hit,
  inkOn,
  lastOf,
  lerp,
  loadImage,
  lockup,
  makePiece,
  paper,
  print,
  rollType,
  spread,
  ticket,
  wave,
  wide
} from './adProofKit';

const EXPLAINER = 'refracted-fluence-explainer';
// In beats: when the finger comes down. The first is shown being made; then each new piece lands
// over the last, closer and closer, and the last one is kept. Never more than about two a second:
// a full screen changing faster than that can be harmful to watch.
const TAPS = [0, 2.5, 3.5, 4.25, 4.75, 5.25, 5.75, 6.25];
// The pieces, picked by eye. The one before the first tap, then one for each tap but the last.
const TAPPED = [38, 25, 34, 15, 9, 27, 7, 8];
const WALL = [
  5, 22, 2, 31, 12, 39, 0, 23, 6, 37, 33, 10, 3, 35, 17, 19, 36, 13, 26, 20, 25, 34, 15, 38
];
const FINGER = { x: 850, y: ROW.y + ROW.h / 2 + 4 };
const ease = p => {
  const q = clamp01(p);
  return q < 0.5 ? 4 * q ** 3 : 1 - (2 - 2 * q) ** 3 / 2;
};

export async function createExplainerBefore() {
  const ad = await loadAd(EXPLAINER);
  const design = ad.design.data;
  const { beat, keep, wear, impact, total } = explainTimeline(ad.music.plan.state.tempo);
  const taps = TAPS.map(b => b * beat);
  const love = keep + 3 * beat;
  const fresh = i =>
    pinned(`tap-${i}`, PALETTE_PRESETS[i % 8].colors, {
      geometry: STUDIO_DEFAULT_GEOMETRY_SETTINGS
    });
  const logo = await loadImage(logoUrl);
  const made = [];
  for (const [i, n] of TAPPED.entries())
    made.push(await makePiece(fresh(n), W, H, { lines: i === 1 }));
  const kept = await makePiece(design, W, H, { lines: false });
  made.push(kept);
  const wall = [];
  for (const n of WALL) wall.push((await makePiece(fresh(n), 432, 768, { lines: false })).art);
  const flight = await createFlight(design);
  const print = async (w, h) => (await makePiece(design, w, h, { lines: false })).art;
  const [body, sleeve] = [await print(1062, 1366), await print(728, 437)];
  const mount = document.createElement('div');
  const shirt = await createScene(mount, Math.round(1500 / Math.min(2, devicePixelRatio || 1)));
  shirt.load(composeShirtSheet(body, body, sleeve));
  const shirtCanvas = mount.querySelector('canvas');

  const waves = made.map((_, i) => spread(`tap${i}`, FINGER.x, FINGER.y));
  const inkWave = spread('ink', FINGER.x, FINGER.y);
  const offWave = spread('off', FINGER.x, FINGER.y);
  const airWave = spread('air', W / 2, 900);

  /* ----- the picture ----- */

  // The first tap, from start to finish: lines come up behind the clearing, color behind the lines
  const plotted = document.createElement('canvas');
  [plotted.width, plotted.height] = [W, H];
  const lined = document.createElement('canvas');
  [lined.width, lined.height] = [W, H];
  const stroke = (q, piece, from, to) => {
    q.strokeStyle = INK;
    q.lineWidth = 2.5;
    for (const path of piece.paths.slice(from, to)) q.stroke(path);
  };
  lined.getContext('2d').drawImage(made[1].art, 0, 0);
  stroke(lined.getContext('2d'), made[1], 0, Infinity);
  const firstTap = (g, t) => {
    const u = t / (2.1 * beat);
    g.drawImage(made[0].art, 0, 0);
    if (u < 0.75) {
      const q = plotted.getContext('2d');
      paper(q);
      stroke(q, made[1], 0, Math.ceil(clamp01((u - 0.06) / 0.4) * made[1].paths.length));
      wave(g, waves[0], u / 0.26, plotted);
    }
    wave(g, inkWave, (u - 0.42) / 0.3, lined);
    wave(g, offWave, (u - 0.72) / 0.28, made[1].art);
  };
  const tapped = (g, t) => {
    const i = lastOf(taps, a => t >= a);
    if (i === 0) return firstTap(g, t);
    const next = made[i + 1];
    const p = (t - taps[i]) / Math.min(0.42, (taps[i + 1] ?? Infinity) - taps[i]);
    if (p < 1) g.drawImage(made[i].art, 0, 0);
    // The new piece's color runs just ahead of it
    if (p < 1) wave(g, waves[i], p * 1.14, next.keys[0]);
    wave(g, waves[i], p * 1.14 - 0.14, next.art);
    return undefined;
  };

  // One camera for the rest: back from the kept piece until it hangs among the others, then in again
  const [stepX, stepY] = [W + 70, H + 70];
  const camera = t => {
    const back = ease((t - keep) / (2.4 * beat)) * (1 - ease((t - wear) / (1.9 * beat)));
    const drift = 0.1 * clamp01((t - keep) / (wear - keep));
    return { back, z: Math.exp(Math.log(0.33 * (1 - drift)) * back), y: lerp(H / 2, 730, back) };
  };
  const among = (g, t) => {
    const { back, z, y } = camera(t);
    g.fillStyle = INK;
    g.fillRect(0, 0, W, H);
    const dim = 0.6 * hit((t - love) / 0.35);
    const place = (cx, cy) => [W / 2 + (cx - W / 2) * z, y + (cy - H / 2) * z];
    for (let c = -2; c <= 2; c++) {
      if (!c || back === 0) continue;
      // The columns either side keep sliding, one up, one down
      const slide = (t - keep) * 300 * (c % 2 ? 1 : -1);
      for (let r = -4; r <= 4; r++) {
        const [px, py] = place(c * stepX, r * stepY + slide);
        if (px > W || px + W * z < 0 || py > H || py + H * z < 0) continue;
        g.drawImage(wall[(((c + 2) * 9 + r + 4) * 7) % wall.length], px, py, W * z, H * z);
      }
    }
    for (let r = -3; r <= 3; r++) {
      const [px, py] = place(0, r * stepY);
      if (!r || py > H || py + H * z < 0) continue;
      g.drawImage(wall[(r + 3) * 3 + 2], px, py, W * z, H * z);
    }
    if (dim > 0) {
      g.fillStyle = `rgba(19,19,19,${dim})`;
      g.fillRect(0, 0, W, H);
    }
    const [px, py] = place(0, 0);
    const o = 9 * hit((t - love) / 0.25) * clamp01(back * 4);
    if (o > 0) {
      g.fillStyle = kept.keys[0];
      g.fillRect(px - o, py - o, W * z + 2 * o, H * z + 2 * o);
    }
    g.drawImage(kept.art, px, py, W * z, H * z);
  };

  // The shirt rises in front of it, the picture goes into the shirt, and what is left is the flight
  const show = impact + 1.6 * beat;
  // Round once, stopping to show its back
  const half = (total - 0.8 * beat - show - 1.1 * beat) / 2;
  const turned = t =>
    Math.PI * (ease((t - show) / half) + ease((t - show - half - 1.1 * beat) / half));
  const wearing = (g, t) => {
    if (t < impact + 1.3) among(g, t);
    if (t >= impact) {
      flight.draw(t - impact, total - impact);
      wave(g, airWave, (t - impact) / 1.2, flight.canvas);
    }
    const up = hit((t - wear - 0.5 * beat) / (1.4 * beat));
    if (up <= 0) return;
    shirt.climb(t < impact ? 0 : Math.min(1.3, (t - impact) / 1.1));
    shirt.draw({ yaw: turned(t) + 0.5 * (1 - up), pitch: 0, open: 0, seams: 0 });
    const size = 1600;
    g.drawImage(shirtCanvas, W / 2 - size / 2, 850 - size / 2 + 1250 * (1 - up), size, size);
  };

  /* ----- the ticket ----- */

  /** @type {[string, number, number][]} */
  const LINES = [
    ['Tap to make art.', -1, keep],
    ['Keep the ones you love.', keep, wear],
    ['Then wear it.', wear, Infinity]
  ];
  const caption = (g, t) => {
    for (const [line, from, to] of LINES) {
      const size = fitWide(g, line, ROW.w, 104, 850);
      rollType(g, line, ROW.x - 4, TICKET.y + 106, {
        font: wide(size, 850),
        size,
        t,
        at: from < 0 ? -1 : from + 0.12,
        off: to - 0.1
      });
    }
  };
  const bar = (g, color, p = 1) => {
    g.fillStyle = color;
    g.fillRect(ROW.x, ROW.y, ROW.w * p, ROW.h);
  };
  const word = (g, text, fill, t, at, off) =>
    rollType(g, text, ROW.x + 34, ROW.y + 78, { font: wide(56), size: 60, fill, t, at, off });
  const row = (g, t) => {
    const i = lastOf(taps, a => t >= a);
    const [was, now] = [made[i].keys[0], made[i + 1].keys[0]];
    const saved = kept.keys[0];
    if (t < keep + 0.2) {
      bar(g, was);
      const p = hit((t - taps[i] - 0.05) / 0.3);
      bar(g, now, p);
      word(g, 'Generate', inkOn(p > 0.3 ? now : was), t, -1, keep - 0.1);
    }
    if (t >= keep) {
      bar(g, '#0c0c0e', hit((t - keep) / 0.4));
      if (t < love + 0.2) word(g, 'Save', '#fff', t, keep + 0.14, love);
      if (t < wear + 0.4) {
        bar(g, saved, hit((t - love) / 0.35));
        word(g, 'Saved', inkOn(saved), t, love + 0.08, wear - 0.1);
      }
    }
    if (t >= wear) {
      bar(g, saved);
      bar(g, '#0c0c0e', hit((t - wear) / 0.4));
      const filled = clamp01((t - impact) / 1.1);
      bar(g, saved, filled);
      // The word changes color where the bar has reached it
      if (t < impact + 1.1)
        for (const [from, part, fill] of [
          [0, filled, inkOn(saved)],
          [filled, 1 - filled, '#ffffff']
        ]) {
          g.save();
          g.beginPath();
          g.rect(ROW.x + ROW.w * +from, ROW.y, ROW.w * +part, ROW.h);
          g.clip();
          word(g, 'Printing', fill, t, impact - 0.25);
          g.restore();
        }
    }
    lockup(g, logo, { t, at: impact + 1.1, accent: saved });
  };
  // Whose picture it is, on the ticket's edge; its width follows the name
  const plate = (g, t) => {
    const done = t - impact;
    const i = lastOf(taps, a => t >= a);
    const turn = turned(t) / (2 * Math.PI);
    const side =
      ['Front', 'Left sleeve', 'Back', 'Right sleeve', 'Front'][Math.floor(turn * 4 + 0.5)] ??
      'Front';
    const say =
      done > 1.1
        ? side
        : done > 0
          ? `Printing ${Math.min(100, Math.round((done / 1.1) * 100))}%`
          : made[t - taps[i] > 0.12 ? i + 1 : i].name;
    const icon = done > 0 ? null : made[t - taps[i] > 0.12 ? i + 1 : i].emblem;
    g.font = wide(34);
    g.fillStyle = '#0c0c0e';
    g.fillRect(TICKET.x, TICKET.y - 72, g.measureText(say).width + (icon ? 122 : 52), 72);
    if (icon) g.drawImage(icon, TICKET.x + 22, TICKET.y - 63, 54, 54);
    g.fillStyle = '#fff';
    g.fillText(say, TICKET.x + (icon ? 94 : 26), TICKET.y - 24);
  };
  // It taps, and taps again, and saves, and goes
  const finger = (g, t) => {
    const presses = [...taps, love];
    const gone = clamp01((t - love - 0.35) / 0.4) ** 2;
    if (gone >= 1) return;
    const i = lastOf(presses, a => t >= a);
    const since = t - presses[i];
    const next = (presses[i + 1] ?? Infinity) - t;
    const down = Math.max(1 - hit((since - 0.05) / 0.25), 1 - clamp01(next / 0.09));
    const y = FINGER.y + 560 * gone;
    g.beginPath();
    g.arc(FINGER.x, y, lerp(54, 38, down), 0, 7);
    g.fillStyle = 'rgba(12,12,14,.92)';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = '#fff';
    g.stroke();
    // and leaves a ring
    const ring = clamp01(since / 0.45);
    if (ring < 1) {
      g.beginPath();
      g.arc(FINGER.x, y, lerp(44, 130, hit(ring)), 0, 7);
      g.lineWidth = 5 * (1 - ring);
      g.strokeStyle = `rgba(12,12,14,${1 - ring})`;
      g.stroke();
    }
  };

  // Everything drawn once now, so nothing is met for the first time while it plays
  const spare = document.createElement('canvas');
  [spare.width, spare.height] = [W, H];
  const warm = spare.getContext('2d');
  for (const m of made) warm.drawImage(m.art, 0, 0);
  for (const w of wall) warm.drawImage(w, 0, 0);
  for (let t = 0; t < total; t += 0.7) draw(warm, t);
  spare.width = 0;

  function draw(g, t) {
    if (t < keep) tapped(g, t);
    else if (t < wear) among(g, t);
    else wearing(g, t);
    ticket(g);
    caption(g, t);
    row(g, t);
    plate(g, t);
    finger(g, t);
  }
  return { draw, total, audioUrl: ad.music.audioUrl, name: EXPLAINER };
}
