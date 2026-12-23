// The ad builder's Reel and Explainer, mocked up in the Proof look (2026-12-22, Aaron: "unify everything
// moving forward if we do decide to fully commit to this"). Made from his last saved ad of each kind --
// same design, photos, music and bar lines -- so they compare fairly with what he posted.
// The rules are the site's (proofMotion.jsx): hold then hit, plot then ink, type set in place, one accent
// at a time, and every readout is the piece's own. Dev-server only (ad-proof.html).
import '../tailwind.css';
import './adProof.css';
import logoUrl from '../assets/images/logo.svg';
import { loadAd } from '../adBuilder/devApi';
import { adTimeline, FEED_CROP, SCENE_DURATION, SEAM_LEAD } from '../adBuilder/adTimeline';
import { explainTimeline } from '../adBuilder/explainComposer';
import { PRODUCT_SHORT_NAMES } from '../adBuilder/blockType';
import { composeShirtSheet } from '../components/TshirtPreview';
import { encodeMp4 } from '../lib/videoEncode';
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { RAMP_FLOOR_3D, rampRush, rampTime } from '../utils/speedRamp';
import { createScene } from './proofShirt';
import { pinned } from './siteHero';
import {
  H,
  INK,
  PAPER,
  ROW,
  TICKET,
  W,
  blocks,
  clamp01,
  colorBar,
  dice,
  figure,
  fitWide,
  hit,
  inkOn,
  lerp,
  loadImage,
  lockup,
  makePiece,
  mono,
  print,
  setType,
  strip,
  tag,
  ticket,
  through,
  wide
} from './adProofKit';

const REEL = 'radiative-inclination-tee-hoodie';
const EXPLAINER = 'refracted-fluence-explainer';
const FPS = 30;

// The last index that passes, or -1
const lastOf = (list, ok) => list.reduce((k, v, i) => (ok(v) ? i : k), -1);

const paper = g => {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
};

/* ---------- the flight ---------- */

async function createFlight(design) {
  const [{ WebGLRenderer }, { createTunnelScene, warmTunnelStars }] = await Promise.all([
    import('three'),
    import('../animation3d/tunnelScene')
  ]);
  await warmTunnelStars(SCENE_DURATION);
  const renderer = new WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const world = createTunnelScene({
    seed: design.seed,
    colors: design.colors || [],
    settings: design.settings ?? null,
    duration: SCENE_DURATION,
    width: W,
    height: H,
    renderer
  });
  await world.ready;
  return {
    canvas: renderer.domElement,
    // As the Reel flies it: slowing into the first product, then drifting on behind
    draw(t, flight) {
      const cut = SCENE_DURATION - SEAM_LEAD;
      const tau = t < flight ? cut - flight + t : cut + (t - flight) * 0.35;
      world.setTime(
        rampTime(tau % SCENE_DURATION, SCENE_DURATION, RAMP_FLOOR_3D),
        rampRush(tau % SCENE_DURATION, SCENE_DURATION),
        false
      );
      world.render(renderer);
    }
  };
}

/* ---------- the Reel ---------- */

async function createReel() {
  const ad = await loadAd(REEL);
  const design = ad.design.data;
  const photos = ad.slots.flatMap(s => s.photos.map(p => ({ ...p, productId: s.productId })));
  const [piece, flight, logo, ...images] = await Promise.all([
    makePiece(design, 1080, 1350),
    createFlight(design),
    loadImage(logoUrl),
    ...photos.map(p => loadImage(p.url))
  ]);
  const tl = adTimeline({
    tempo: ad.music.plan.state.tempo,
    ...ad.timing,
    productCount: photos.length
  });
  const people = images.map(img => figure(img, { top: 440, cx: 540, zoom: 1.12 }));
  const sides = photos.map(p =>
    (/-(front|back|left|right)-/.exec(p.source)?.[1] ?? 'front').replace(/^./, c => c.toUpperCase())
  );
  const cells = photos.map((p, i) => blocks(W, H - 420, `cut${i}`, 14));
  const small = document.createElement('canvas');
  [small.width, small.height] = [54, 96];
  const sg = small.getContext('2d', { willReadFrequently: true });
  let read = { k: -1, c: '#000000' };

  // The inspector goes to a new spot every beat and reads the color under it
  const inspect = (g, t) => {
    const k = Math.floor(t / tl.beat);
    const spot = n => {
      const roll = dice(`spot${n}`);
      return [lerp(200, 700, roll()), lerp(620, 1180, roll())];
    };
    const p = hit((t - k * tl.beat) / 0.12, 3);
    const [a, b] = [spot(k - 1), spot(k)];
    const [x, y] = [lerp(a[0], b[0], p), lerp(a[1], b[1], p)];
    const now = Math.floor(t * 12);
    if (read.k !== now) {
      sg.drawImage(flight.canvas, 0, 0, 54, 96);
      const d = sg.getImageData(Math.floor(x / 20), Math.floor(y / 20), 1, 1).data;
      read = {
        k: now,
        c: `#${[...d]
          .slice(0, 3)
          .map(v => v.toString(16).padStart(2, '0'))
          .join('')}`.toUpperCase()
      };
    }
    g.fillStyle = 'rgba(255,255,255,.75)';
    g.fillRect(x - 1, 0, 2, H);
    g.fillRect(0, y - 1, W, 2);
    g.fillStyle = '#0c0c0e';
    g.fillRect(x + 18, y + 18, 372, 62);
    g.fillStyle = read.c;
    g.fillRect(x + 28, y + 28, 42, 42);
    g.fillStyle = '#fff';
    g.font = mono(30);
    g.fillText(
      `${read.c} ${String(Math.round(x)).padStart(3, '0')},${String(Math.round(y)).padStart(4, '0')}`.slice(
        0,
        16
      ),
      x + 84,
      y + 60
    );
  };

  function draw(g, t) {
    flight.draw(t, tl.flight);
    g.drawImage(flight.canvas, 0, 0, W, H);
    const i = lastOf(tl.products, p => t >= p.start);
    const first = tl.products[0].start;
    if (i < 0) inspect(g, t);
    else {
      const u = t - tl.products[i].start;
      const sheet = (img, p, rest) =>
        through(g, cells[i], p, 0, 420, () => g.drawImage(img, 0, 0), rest);
      // out in blocks, the next one drawn in blocks, then inked
      if (i > 0) sheet(people[i - 1].photo, u / 0.16, true);
      if (u < 0.56) sheet(people[i].outline, (u - 0.04) / 0.2);
      sheet(people[i].photo, (u - 0.26) / 0.3);
    }

    // The ticket, kept low and thin so the garment shows: whose picture it is, then where to get it,
    // with what it is printed on along its top edge
    const brand = first + tl.beat;
    const top = ROW.y - 52;
    ticket(g, top);
    colorBar(g, piece, ROW.x, top + 18, ROW.w, 16, t / 0.35);
    if (t < brand + 0.3) {
      const off = brand - 0.13;
      const size = fitWide(g, piece.name, ROW.w - 240, 62, 800);
      setType(g, piece.name, ROW.x, ROW.y + 78, { font: wide(size), t, at: -1, off });
      setType(g, piece.seed, ROW.x + ROW.w, ROW.y + 74, {
        font: mono(34),
        t,
        at: -1,
        off,
        align: 'right'
      });
    }
    lockup(g, logo, { t, at: brand, accent: piece.keys[0] });
    if (i >= 0)
      strip(g, `${PRODUCT_SHORT_NAMES[photos[i].productId]}, ${sides[i].toLowerCase()}`, {
        t,
        at: tl.products[i].start,
        size: 40,
        y: top
      });
  }
  return { draw, total: tl.total, audioUrl: ad.music.audioUrl, name: REEL };
}

/* ---------- the Explainer ---------- */

async function createExplainer() {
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
    const p = hit(u / 0.3, 5);
    const to = slot(MIDDLE);
    if (u > 0.1) {
      g.fillStyle = INK;
      g.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
    }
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
      const o = 5 + 10 * (1 - hit((t - love) / 0.12, 3));
      g.strokeRect(to.x - o, to.y - o, cw + 2 * o, ch + 2 * o);
    }
    // The same row Generate was on, now a Save that is pressed on the beat
    caption(g, t, 'Keep the ones you love.', keep + 0.05, wear - 0.13);
    const q = hit((t - love) / 0.14, 4);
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
    const p = hit((t - wear) / 0.24, 5);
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
      g.fillRect(ROW.x, ROW.y, ROW.w * hit(done / 1.1, 12), ROW.h);
    }
    lockup(g, logo, { t, at: brand, accent });
  };

  function draw(g, t) {
    paper(g);
    if (t < keep) tapScene(g, t);
    else if (t < wear) keepScene(g, t);
    else wearScene(g, t);
  }
  return { draw, total, audioUrl: ad.music.audioUrl, name: EXPLAINER };
}

/* ---------- the page ---------- */

const root = document.getElementById('ads');
root.innerHTML =
  ['Reel', 'Explainer']
    .map(
      (n, i) => `<section data-i="${i}">
      <header><h2>${n}</h2><button class="play" disabled>Making it…</button><button class="save" disabled>Save video</button></header>
      <div class="stage"><canvas width="${W}" height="${H}"></canvas><i class="crop" hidden></i></div>
      <input type="range" min="0" max="1" step="0.0005" value="0" aria-label="${n} position" />
    </section>`
    )
    .join('') +
  '<label class="guides"><input type="checkbox" /> Show what the Instagram feed crops off</label>';

let audio = null;
let playing = null; // { ad, source, started, from }
const stop = () => {
  if (!playing) return;
  playing.source?.stop();
  playing.ad.at = position(playing);
  playing.ad.button.textContent = 'Play';
  playing = null;
};
const position = p => (p.from + audio.currentTime - p.started) % p.ad.shot.total;

async function mountAd(section, build) {
  const canvas = section.querySelector('canvas');
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const [button, save, seek] = [
    section.querySelector('.play'),
    section.querySelector('.save'),
    section.querySelector('input')
  ];
  const ad = { button, at: 0, shot: null, show: null };
  await Promise.all(
    [wide(80, 900), wide(80, 850), wide(80), mono(30)].map(f => document.fonts.load(f))
  );
  const shot = (ad.shot = await build());
  ad.show = t => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    shot.draw(g, Math.min(shot.total - 0.001, t));
    seek.value = t / shot.total;
  };
  section.ad = ad;
  let take = null;
  const sound = async () => {
    audio ??= new AudioContext();
    audio.resume();
    take ??= await audio.decodeAudioData(await (await fetch(shot.audioUrl)).arrayBuffer());
    return take;
  };
  button.disabled = save.disabled = false;
  button.textContent = 'Play';
  ad.show(0);
  button.onclick = async () => {
    const mine = playing?.ad === ad;
    stop();
    if (mine) return;
    const buffer = await sound();
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopEnd = Math.min(buffer.duration, shot.total);
    source.connect(audio.destination);
    source.start(0, ad.at);
    playing = { ad, source, started: audio.currentTime, from: ad.at };
    button.textContent = 'Pause';
  };
  seek.oninput = () => {
    if (playing?.ad === ad) stop();
    ad.at = Number(seek.value) * shot.total;
    ad.show(ad.at);
  };
  save.onclick = async () => {
    stop();
    save.disabled = button.disabled = true;
    const releases = [];
    try {
      const frames = Math.round(shot.total * FPS);
      const blob = await encodeMp4({
        width: W,
        height: H,
        fps: FPS,
        totalFrames: frames,
        bitrate: 30e6,
        releases,
        audio: await sound(),
        renderFrame: f => {
          ad.show(f / FPS);
          return canvas;
        },
        onFrame: f => (save.textContent = `Saving ${Math.round((100 * f) / frames)}%`)
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${shot.name}-proof.mp4`;
      link.click();
    } catch (e) {
      console.warn('Save failed:', e);
    } finally {
      releases.forEach(r => r());
      save.textContent = 'Save video';
      save.disabled = button.disabled = false;
    }
  };
}
requestAnimationFrame(function tick() {
  if (playing) playing.ad.show(position(playing));
  requestAnimationFrame(tick);
});
/** @type {any} */ (root.querySelector('.guides input')).onchange = e =>
  root.querySelectorAll('.crop').forEach(c => c.toggleAttribute('hidden', !e.target.checked));
const [a, b] = root.querySelectorAll('section');
mountAd(a, createReel)
  .then(() => mountAd(b, createExplainer))
  .catch(e => {
    console.error(e);
    root.insertAdjacentHTML(
      'beforeend',
      '<p>These need the saved ads on this Mac, and one could not be opened.</p>'
    );
  });
