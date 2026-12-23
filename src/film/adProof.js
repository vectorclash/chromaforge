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
import { colorsForNewWork } from '../render/autoPalette';
import { RAMP_FLOOR_3D, rampRush, rampTime } from '../utils/speedRamp';
import { createScene } from './proofShirt';
import { pinned } from './siteHero';
import {
  H,
  INK,
  LINE,
  PAPER,
  RAISE,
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
  marks,
  mono,
  print,
  setType,
  tag,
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
  const people = images.map(img => figure(img, { top: 640, cx: 548 }));
  const sides = photos.map(p =>
    (/-(front|back|left|right)-/.exec(p.source)?.[1] ?? 'front').replace(/^./, c => c.toUpperCase())
  );
  const cells = photos.map((p, i) => blocks(W, H - 560, `cut${i}`, 13));
  const PLATE = { x: 90, y: 676, w: 836, h: 900 };
  const small = document.createElement('canvas');
  [small.width, small.height] = [54, 96];
  const sg = small.getContext('2d', { willReadFrequently: true });
  let read = { k: -1, c: '#000000' };

  // The flight, cropped to fill a rect
  const fill = (g, r) => {
    const s = Math.max(r.w / W, r.h / H);
    const [w, h] = [r.w / s, r.h / s];
    g.drawImage(flight.canvas, (W - w) / 2, (H - h) / 2, w, h, r.x, r.y, r.w, r.h);
  };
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
    // The last beat before the first product: the frame snaps back to a plate
    const back = hit((t - (tl.flight - tl.beat)) / (tl.beat * 0.55), 4);
    const r = {
      x: lerp(0, PLATE.x, back),
      y: lerp(0, PLATE.y, back),
      w: lerp(W, PLATE.w, back),
      h: lerp(H, PLATE.h, back)
    };
    paper(g);
    const i = lastOf(tl.products, p => t >= p.start);
    const group = i < 0 ? 0 : photos.findIndex(p => p.productId === photos[i].productId);
    const last = i < 0 ? photos.length : lastOf(photos, p => p.productId === photos[i].productId);
    const accent = piece.keys[(group ? 1 : 0) % piece.keys.length];

    // The product's name, as large as the sheet allows, behind the person wearing it
    if (back === 1) {
      const from =
        i < 0 ? tl.flight - tl.beat * 0.4 : tl.products[group].start - (group ? 0 : tl.beat * 0.4);
      const until =
        last + 1 < photos.length ? (tl.products[last + 1]?.start ?? Infinity) : Infinity;
      const word = PRODUCT_SHORT_NAMES[photos[i < 0 ? 0 : i].productId];
      const size = fitWide(g, word, 900, 385);
      setType(g, word, 82, 640, { font: wide(size, 900), t, at: from, off: until - 0.13 });
    }
    fill(g, r);
    if (back > 0) marks(g, r.x, r.y, r.w, r.h);
    if (back === 0) {
      inspect(g, t);
      marks(g, 60, H * FEED_CROP.top - 40, W - 120, H * (FEED_CROP.bottom - FEED_CROP.top) + 60, {
        gap: -30,
        color: '#fff',
        line: 4
      });
      const [first, ...rest] = piece.name.split(' ');
      [first, rest.join(' ')].forEach((line, k) => {
        g.save();
        g.font = wide(64);
        const w = g.measureText(line).width + 44;
        const p = hit((t - 0.12 - k * 0.08) / 0.12, 4);
        g.fillStyle = '#0c0c0e';
        g.fillRect(90, 1290 + k * 88, w * p, 88);
        g.restore();
        if (p === 1)
          setType(g, line, 112, 1356 + k * 88, {
            font: wide(64),
            fill: '#fff',
            t,
            at: 0.2 + k * 0.08
          });
      });
      tag(g, piece.seed, 90, 1478, { t, at: 0.4, fill: piece.keys[0], size: 34 });
    }

    // The color bar keeps score beside the plate
    if (back === 1)
      colorBar(g, piece, 954, PLATE.y, 44, PLATE.h, (t - (tl.flight - tl.beat * 0.4)) / 0.35);

    if (i >= 0) {
      const u = t - tl.products[i].start;
      const old = i > 0 ? people[i - 1] : null;
      const at = [0, 560];
      const sheet = (img, p, rest) =>
        through(g, cells[i], p, ...at, () => g.drawImage(img, 0, 0), rest);
      // out in blocks, the next one drawn in blocks, then inked
      if (old) sheet(old.photo, u / 0.16, true);
      if (u < 0.56) sheet(people[i].outline, (u - 0.04) / 0.2);
      sheet(people[i].photo, (u - 0.26) / 0.3);
      tag(
        g,
        `${String(i + 1).padStart(2, '0')}/${String(photos.length).padStart(2, '0')} ${sides[i]}`,
        PLATE.x,
        PLATE.y - 0,
        { t, at: tl.products[i].start + 0.1, fill: accent, size: 32 }
      );
    }
    lockup(g, logo, { t, at: tl.products[0].start + tl.beat, accent });
  }
  return { draw, total: tl.total, audioUrl: ad.music.audioUrl, name: REEL };
}

/* ---------- the Explainer ---------- */

async function createExplainer() {
  const ad = await loadAd(EXPLAINER);
  const design = ad.design.data;
  const tl = explainTimeline(ad.music.plan.state.tempo);
  const { beat, bar, taps, keep, wear, impact, total } = tl;
  // The picture runs off three sides of the sheet; the words and the one button sit under it, inside
  // what the Instagram feed keeps
  const PLATE = { x: 0, y: 0, w: W, h: 1130 };
  const fresh = i => {
    const seed = `proof-ad-${i}`;
    return pinned(seed, colorsForNewWork(seed, []).colors, {
      geometry: STUDIO_DEFAULT_GEOMETRY_SETTINGS
    });
  };
  const logo = await loadImage(logoUrl);
  const made = [];
  // The piece before the first tap, one for each tap, the last of them the one that is kept
  for (let i = 0; i <= taps.length; i++)
    made.push(await makePiece(i === taps.length ? design : fresh(i + 1), PLATE.w, PLATE.h));
  const kept = made.at(-1);
  const wall = [];
  for (let i = 0; i < 18; i++)
    wall.push(await makePiece(fresh(20 + i), 352, 274, { lines: false }));
  // The shirt, and its three prints
  const sheet = async (w, h) => (await makePiece(design, w, h, { lines: false })).art;
  const [body, sleeve] = [await sheet(1062, 1366), await sheet(728, 437)];
  const mount = document.createElement('div');
  const shirt = await createScene(mount, 760);
  shirt.load(composeShirtSheet(body, body, sleeve));
  const shirtCanvas = mount.querySelector('canvas');

  const caption = (g, t, lines, at, off) =>
    lines.forEach((line, k) => {
      const size = fitWide(g, line, 900, 116, 850);
      setType(g, line, 84, 1250 + k * 108, {
        font: wide(size, 850),
        t,
        at: at + k * 0.1,
        off,
        secs: 0.24
      });
    });

  const tapScene = (g, t) => {
    caption(g, t, ['Tap to', 'make art.'], -1, keep - 0.13);
    const i = lastOf(taps, a => t >= a);
    const from = taps[i];
    const room = (taps[i + 1] ?? keep) - from;
    // As many as fit: the whole print at first, quicker each time
    const secs = Math.min(1.25, room * 0.82);
    const u = clamp01((t - from - 0.06) / secs);
    print(g, made[i + 1], PLATE.x, PLATE.y, u, made[i]);
    const now = u > 0.5 ? made[i + 1] : made[i];
    const next = made[i + 1];
    // Whose picture it is, on the corner of the picture
    g.save();
    g.font = wide(36);
    const long = g.measureText(next.name).width + 122;
    g.restore();
    g.fillStyle = '#0c0c0e';
    g.fillRect(0, PLATE.h - 84, 90 + long * hit((t - from - 0.06) / 0.12, 4), 84);
    if (t > from + 0.18 || i === 0) g.drawImage(now.emblem, 90, PLATE.h - 74, 64, 64);
    setType(g, next.name, 172, PLATE.h - 29, { font: wide(36), fill: '#fff', t, at: from + 0.16 });
    // Generate, the one loud thing, in the piece's own color
    const accent = now.keys[0];
    const [bx, by, bw, bh] = [90, 1412, 900, 116];
    g.fillStyle = accent;
    g.fillRect(bx, by, bw, bh);
    const since = t - from;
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
  const [cw, ch, gap] = [352, 274, 12];
  const slot = i => ({ x: (i % 3) * (cw + gap), y: Math.floor(i / 3) * (ch + gap) });
  const MIDDLE = 7;
  const keepScene = (g, t) => {
    const u = t - keep;
    caption(g, t, ['Keep the', 'ones you love.'], keep + 0.05, wear - 0.13);
    const p = hit(u / 0.3, 5);
    const to = slot(MIDDLE);
    if (u > 0.1) {
      g.fillStyle = INK;
      g.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
    }
    for (let i = 0; i < 12; i++) {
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
      tag(g, 'Saved', to.x, to.y + ch - 56, { t, at: love + 0.05, fill: kept.keys[0], size: 32 });
    }
  };

  // The shirt, blank, then printed from the hem up; then shown from every side, one hit a beat
  const VIEWS = [
    [0, 'Front'],
    [-0.75, 'Left sleeve'],
    [Math.PI, 'Back'],
    [0.75, 'Right sleeve'],
    [0, 'Front']
  ];
  const CENTER = 716;
  const wearScene = (g, t) => {
    caption(g, t, ['Then', 'wear it.'], wear + 0.05);
    const accent = kept.keys[0];
    // The kept piece comes back up to fill the sheet, and leaves it for the shirt
    const p = hit((t - wear) / 0.24, 5);
    const from = slot(MIDDLE);
    g.fillStyle = p < 1 ? INK : accent;
    g.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h);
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
    const size = 1290 * (shirtCanvas.width / shirtCanvas.height);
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
    if (t >= impact) {
      tag(
        g,
        t < impact + 1.1
          ? `Printing ${String(Math.min(100, Math.round(((t - impact) / 1.1) * 100))).padStart(3, ' ')}%`
          : VIEWS[v][1],
        90,
        PLATE.h - 56,
        { t, at: impact, size: 32 }
      );
    } else tag(g, 'Blank', 90, PLATE.h - 56, { t, at: wear + 0.3, size: 32 });
    lockup(g, logo, { t, at: impact + bar * 0.5, y: 1412, h: 116, accent });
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
