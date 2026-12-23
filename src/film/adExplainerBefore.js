// The first Explainer in the Proof look, kept to compare adExplainer.js against.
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
  blocks,
  clamp01,
  dice,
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
  setType,
  strip,
  through,
  ticket,
  wide
} from './adProofKit';

const EXPLAINER = 'refracted-fluence-explainer';

export async function createExplainerBefore() {
  const ad = await loadAd(EXPLAINER);
  const design = ad.design.data;
  const tl = explainTimeline(ad.music.plan.state.tempo);
  const { beat, taps, keep, wear, impact, total } = tl;
  const PLATE = { x: 0, y: 0, w: W, h: H };
  // Picked by eye from forty, one palette after another
  const fresh = i => {
    const preset = PALETTE_PRESETS[i % 8];
    return pinned(`tap-${i}`, preset.colors, { geometry: STUDIO_DEFAULT_GEOMETRY_SETTINGS });
  };
  const TAPPED = [38, 25, 34, 15];
  const WALL = [
    8, 5, 9, 22, 7, 2, 31, 27, 12, 39, 0, 23, 6, 37, 33, 10, 3, 35, 17, 19, 36, 13, 26, 20
  ];
  const logo = await loadImage(logoUrl);
  const made = [];
  // The piece before the first tap, one for each tap, the last of them the one that is kept
  for (let i = 0; i <= taps.length; i++)
    made.push(
      await makePiece(
        i === taps.length ? design : fresh(TAPPED[i % TAPPED.length]),
        PLATE.w,
        PLATE.h
      )
    );
  const kept = made.at(-1);
  const flight = await createFlight(design);
  const wall = [];
  for (const i of WALL) wall.push(await makePiece(fresh(i), 352, 264, { lines: false }));
  // The shirt, and its three prints
  const sheet = async (w, h) => (await makePiece(design, w, h, { lines: false })).art;
  const [body, sleeve] = [await sheet(1062, 1366), await sheet(728, 437)];
  const mount = document.createElement('div');
  const shirt = await createScene(mount, Math.round(1500 / Math.min(2, devicePixelRatio || 1)));
  shirt.load(composeShirtSheet(body, body, sleeve));
  const shirtCanvas = mount.querySelector('canvas');

  const caption = (g, t, line, at, off) => {
    ticket(g);
    setType(g, line, ROW.x - 4, TICKET.y + 106, {
      font: wide(fitWide(g, line, ROW.w, 104, 850), 850),
      t,
      at,
      off,
      secs: 0.24
    });
  };

  const tapScene = (g, t) => {
    const i = lastOf(taps, a => t >= a);
    const from = taps[i];
    const since = t - from;
    const room = (taps[i + 1] ?? keep) - from;
    // As many as fit: the whole print at first, quicker each time
    const secs = Math.min(1.25, room * 0.82);
    const u = clamp01((t - from - 0.06) / secs);
    print(g, made[i + 1], PLATE.x, PLATE.y, u, made[i]);
    const now = u > 0.5 ? made[i + 1] : made[i];
    const next = made[i + 1];
    caption(g, t, 'Tap to make art.', -1, keep - 0.13);
    strip(g, next.name, { t, at: i === 0 && since < 0.06 ? -1 : from + 0.06, icon: now.emblem });
    // Generate, the one loud thing, in the piece's own color
    const accent = now.keys[0];
    const { x: bx, y: by, w: bw, h: bh } = ROW;
    g.fillStyle = accent;
    g.fillRect(bx, by, bw, bh);
    if (since < 0.3) {
      const roll = dice(`press${i}`);
      g.fillStyle = '#0c0c0e';
      for (let k = 0; k < 24; k++) {
        const d = roll() * 0.12;
        const v = since - d;
        if (v > 0 && (v < 0.05 || (v > 0.09 && v < 0.13)))
          g.fillRect(
            bx + (k % 12) * (bw / 12),
            by + Math.floor(k / 12) * (bh / 2),
            bw / 12 + 1,
            bh / 2 + 1
          );
      }
    }
    const word = u <= 0 || u >= 1 ? 'Generate' : u < 0.5 ? 'Plotting' : 'Printing';
    const wordAt =
      u <= 0 ? -1 : u < 0.5 ? from + 0.06 : u < 1 ? from + 0.06 + secs / 2 : from + 0.06 + secs;
    setType(g, word, bx + 36, by + 78, {
      font: wide(56),
      fill: inkOn(accent),
      t,
      at: wordAt,
      secs: 0.14
    });
    // The finger
    const down = since < 0.14 || taps.concat(keep).some(a => a - t > 0 && a - t < 0.05);
    const r = down ? 38 : 52;
    g.beginPath();
    g.arc(850, by + bh / 2 + 6, r, 0, 7);
    g.fillStyle = 'rgba(12,12,14,.92)';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = '#fff';
    g.stroke();
  };

  // The contact sheet: frames on black, the kept one in the middle
  const [cw, ch, gap] = [352, 264, 12];
  const slot = i => ({ x: (i % 3) * (cw + gap), y: Math.floor(i / 3) * (ch + gap) });
  const MIDDLE = 10;
  const keepScene = (g, t) => {
    const u = t - keep;
    const p = hit(u / 0.3);
    const to = slot(MIDDLE);
    g.fillStyle = INK;
    g.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
    for (let i = 0; i < 21; i++) {
      if (i === MIDDLE) continue;
      const s = slot(i);
      const beats = Math.floor(u / beat);
      const roll = dice(`frame${i}`);
      const on = 0.18 + roll() * 0.4;
      if (u < on) continue;
      // Every beat, a few of them turn over to something new
      let now = i;
      let turned = on;
      for (let b = 1; b <= beats; b++)
        if (dice(`turn${i}.${b}`)() < 0.34) [now, turned] = [i + b * 5, b * beat];
      const a = wall[now % wall.length];
      g.fillStyle = '#2b2b2b';
      g.fillRect(s.x, s.y, cw, ch);
      through(g, blocks(cw, ch, `w${i}${now}`, 5), (u - turned) / 0.2, s.x, s.y, () =>
        g.drawImage(a.art, s.x, s.y, cw, ch)
      );
    }
    const r = {
      x: lerp(PLATE.x, to.x, p),
      y: lerp(PLATE.y, to.y, p),
      w: lerp(PLATE.w, cw, p),
      h: lerp(PLATE.h, ch, p)
    };
    g.drawImage(kept.art, r.x, r.y, r.w, r.h);
    const love = keep + beat;
    if (t > love) {
      g.strokeStyle = kept.keys[0];
      g.lineWidth = 10;
      const o = 5 + 10 * (1 - hit((t - love) / 0.12));
      g.strokeRect(to.x - o, to.y - o, cw + 2 * o, ch + 2 * o);
    }
    // The same row Generate was on, now a Save that is pressed on the beat
    caption(g, t, 'Keep the ones you love.', keep + 0.05, wear - 0.13);
    const q = hit((t - love) / 0.14);
    g.fillStyle = '#0c0c0e';
    g.fillRect(ROW.x, ROW.y, ROW.w, ROW.h);
    g.fillStyle = kept.keys[0];
    g.fillRect(ROW.x, ROW.y, ROW.w * q, ROW.h);
    setType(g, t < love ? 'Save' : 'Saved', ROW.x + 36, ROW.y + 78, {
      font: wide(56),
      fill: t < love ? '#fff' : inkOn(kept.keys[0]),
      t,
      at: t < love ? keep : love + 0.08,
      secs: 0.14
    });
    g.drawImage(kept.emblem, ROW.x + ROW.w - 100, ROW.y + 18, 80, 80);
  };

  // The shirt, blank, then printed from the hem up; then shown from every side, one hit a beat
  const VIEWS = [
    [0, 'Front'],
    [-0.75, 'Left sleeve'],
    [Math.PI, 'Back'],
    [0.75, 'Right sleeve'],
    [0, 'Front']
  ];
  const CENTER = 850;
  const wearScene = (g, t) => {
    const accent = kept.keys[0];
    // The kept piece comes back up to fill the sheet, and leaves it for the shirt: under it, the same
    // piece in flight
    const p = hit((t - wear) / 0.24);
    const from = slot(MIDDLE);
    g.fillStyle = INK;
    g.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
    if (t >= impact) {
      flight.draw(t - impact, total - impact);
      g.drawImage(flight.canvas, 0, 0, W, H);
    }
    through(
      g,
      kept.cells,
      (t - impact) / 1.1,
      PLATE.x,
      PLATE.y,
      () =>
        g.drawImage(
          kept.art,
          lerp(from.x, PLATE.x, p),
          lerp(from.y, PLATE.y, p),
          lerp(cw, PLATE.w, p),
          lerp(ch, PLATE.h, p)
        ),
      true
    );
    const show = impact + 1.25 + beat * 0.5;
    const v = t < show ? 0 : Math.min(VIEWS.length - 1, 1 + Math.floor((t - show) / beat));
    shirt.climb(t < impact ? 0 : Math.min(1.3, ((t - impact) / 1.1) * 1.02));
    const size = 1600 * (shirtCanvas.width / shirtCanvas.height);
    const [x, y] = [W / 2 - size / 2, CENTER - size / 2];
    const cut = t < show ? wear + 0.25 : show + (v - 1) * beat;
    const landed = (t - cut) / 0.16;
    const side = (n, rest) => {
      shirt.draw({ yaw: VIEWS[n][0], pitch: 0, open: 0, seams: t < impact ? 0.8 : 0 });
      through(
        g,
        blocks(size, size, `view${v}`, 12),
        landed,
        x,
        y,
        () => g.drawImage(shirtCanvas, x, y, size, size),
        rest
      );
    };
    // One side leaves in the same blocks the next arrives in, so there is always a shirt
    if (v > 0 && landed < 1) side(v - 1, true);
    side(v, false);
    caption(g, t, 'Then wear it.', wear + 0.05);
    const done = t - impact;
    strip(
      g,
      done < 0
        ? 'Blank'
        : done < 1.1
          ? `Printing ${Math.min(100, Math.round((done / 1.1) * 100))}%`
          : VIEWS[v][1],
      { t, at: done < 0 ? wear + 0.3 : -1 }
    );
    const brand = impact + 1.1;
    if (t < brand) {
      // The press's own progress, on the row the address lands on
      g.fillStyle = '#0c0c0e';
      g.fillRect(ROW.x, ROW.y, ROW.w, ROW.h);
      g.fillStyle = accent;
      g.fillRect(ROW.x, ROW.y, ROW.w * clamp01(done / 1.1), ROW.h);
    }
    lockup(g, logo, { t, at: brand, accent });
  };

  function draw(g, t) {
    paper(g);
    if (t < keep) tapScene(g, t);
    else if (t < wear) keepScene(g, t);
    else wearScene(g, t);
  }
  return { draw, total, audioUrl: ad.music.audioUrl, name: `${EXPLAINER}-before` };
}
