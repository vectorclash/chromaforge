// The explainer film's lab page (explainer-film.html): plays one shot, over any design, and saves it
// as a video. Two so far: the assembly (assembly.js) and the settings menu (menu.js), in three looks.
import '../tailwind.css';
import './lab.css';
import { generateArtwork } from '../render/generateArtwork';
import { randomSeed } from '../render/prng';
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { getDesign } from '../lib/designs';
import { encodeMp4, exportBitrate } from '../lib/videoEncode';
import { createAssembly, placeholderHits } from './assembly';
import { createMenu, MENU_HITS } from './menu';
import { LOOKS } from './menuLooks';
import { placeholderSound } from './placeholderSound';

const PREVIEW = [1280, 720];
const EXPORT = [1920, 1080];
const SOLID_BLENDS = new Set(['source-over', 'hard-light']);

const root = document.getElementById('lab');
root.innerHTML = `
  <canvas id="stage" width="${PREVIEW[0]}" height="${PREVIEW[1]}"></canvas>
  <input id="seek" type="range" min="0" max="1" step="0.001" value="0" aria-label="Position" />
  <div class="row">
    <label>Shot <select id="shot"><option value="menu">Settings menu</option><option value="assembly">Assembly</option></select></label>
    <span id="looks" role="group" aria-label="Look">${Object.entries(LOOKS).map(([k, l]) => `<button data-look="${k}">${l.label}</button>`).join(' ')}</span>
  </div>
  <div class="row">
    <button id="play">Play</button>
    <button id="fresh">New piece</button>
    <label class="assembly">Style <select id="style">
      <option value="random">Random</option><option value="lattice" selected>Lattice</option>
      <option value="mosaic">Mosaic</option><option value="flower">Flower</option><option value="golden">Golden</option>
    </select></label>
    <label class="assembly">Symmetry <input id="symmetry" type="range" min="0" max="1" step="0.05" value="0.75" /></label>
    <label>Tempo <input id="bpm" type="number" min="50" max="140" value="80" /></label>
    <label><input id="blur" type="checkbox" /> Motion blur in preview</label>
    <label><input id="sound" type="checkbox" checked /> Placeholder notes</label>
    <button id="save">Export MP4</button>
  </div>
  <form class="row" id="load">
    <label>Saved design <input id="link" type="text" placeholder="Share link or id" /></label>
    <button>Load</button>
    <span id="note" role="status"></span>
  </form>`;
const $ = id => /** @type {any} */ (document.getElementById(id));
const stage = $('stage');
const g = stage.getContext('2d');

let design = null;
let shot = null;
let take = null;
let audio = null;
let source = null;
let playing = false;
let from = 0; // the position playback started at
let startedAt = 0;
let build = 0;
let exporting = false;

const note = text => ($('note').textContent = text);
const now = () => (audio ? audio.currentTime : performance.now() / 1000);
const position = () => (playing ? (from + now() - startedAt) % shot.seconds : from);

function freshDesign() {
  const palette = Math.random() < 0.5 ? PALETTE_PRESETS[Math.floor(Math.random() * PALETTE_PRESETS.length)].colors : [];
  const style = $('style').value;
  const make = () => ({
    seed: randomSeed(),
    colors: palette,
    settings: {
      geometry: {
        ...STUDIO_DEFAULT_GEOMETRY_SETTINGS,
        chance: 1,
        style,
        nebulaAmount: 'full',
        coherence: Number($('symmetry').value),
        finish: 'none'
      }
    }
  });
  // Cast for the shot: the drop should be the brightest moment, and a design whose geometry blends as
  // screen or multiply fades into its own background right there
  let d = make();
  for (let i = 0; i < 40 && !SOLID_BLENDS.has(generateArtwork(d.seed, 320, 180, d.colors, d.settings).thirdBlend); i++) d = make();
  return d;
}

let look = 'cut';
const isMenu = () => $('shot').value === 'menu';
/** @returns {Promise<any>} */
const makeShot = (d, size, bpm) =>
  isMenu()
    ? createMenu(d, { width: size[0], height: size[1], bpm, look })
    : createAssembly(generateArtwork(d.seed, size[0], size[1], d.colors, d.settings), { bpm });
function showControls() {
  $('looks').hidden = !isMenu();
  document.querySelectorAll('#lab .assembly').forEach(el => (/** @type {HTMLElement} */ (el).hidden = isMenu()));
  document.querySelectorAll('[data-look]').forEach(el => el.setAttribute('aria-pressed', String(el.getAttribute('data-look') === look)));
}

function stopSound() {
  source?.stop();
  source = null;
}

function startSound(at) {
  stopSound();
  if (!take || !$('sound').checked) return;
  source = audio.createBufferSource();
  source.buffer = take;
  source.loop = true;
  source.loopEnd = shot.seconds;
  source.connect(audio.destination);
  source.start(0, at);
}

function play(on) {
  if (!shot) return;
  if (on) {
    audio ??= new AudioContext();
    audio.resume();
    startedAt = now();
    playing = true;
    startSound(from);
  } else {
    from = position();
    playing = false;
    stopSound();
  }
  $('play').textContent = playing ? 'Pause' : 'Play';
}

function seek(t) {
  const was = playing;
  if (was) play(false);
  from = t;
  if (was) play(true);
}

async function rebuild(restart = true) {
  const token = ++build;
  note('Building...');
  try {
    const bpm = Math.min(140, Math.max(50, Number($('bpm').value) || 80));
    const next = await makeShot(design, PREVIEW, bpm);
    const beat = 60 / bpm;
    const sound = await placeholderSound({ hits: isMenu() ? MENU_HITS : placeholderHits(), beat, drop: next.drop, seconds: next.seconds });
    if (token !== build) return next.dispose();
    const was = playing;
    if (was) play(false);
    shot?.dispose();
    shot = next;
    take = sound;
    if (restart || from > shot.seconds) from = 0;
    if (was) play(true);
    note(shot.shapeCount ? `${design.seed}, ${shot.shapeCount} shapes` : `Ready: ${design.seed}`);
  } catch (e) {
    console.error(e);
    if (token === build) note('That piece could not be built. Try another.');
  }
}

async function save() {
  if (!design || exporting) return;
  exporting = true;
  $('save').disabled = true;
  play(false);
  const releases = [];
  const { seed } = design;
  try {
    note('Preparing the export...');
    const [width, height] = EXPORT;
    const fps = 60;
    const full = await makeShot(design, EXPORT, Math.min(140, Math.max(50, Number($('bpm').value) || 80)));
    releases.push(() => full.dispose());
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    const totalFrames = Math.round(full.seconds * fps);
    const blob = await encodeMp4({
      width,
      height,
      fps,
      totalFrames,
      bitrate: exportBitrate({ width, height, fps, durationSec: full.seconds }),
      audio: $('sound').checked ? take : null,
      releases,
      renderFrame(f) {
        full.draw(ctx, f / fps, { samples: 8, shutter: 0.5 / fps });
        return out;
      },
      onFrame: f => note(`Exporting ${Math.round((100 * f) / totalFrames)}%`)
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${isMenu() ? `menu-${look}` : 'assembly'}-${seed}.mp4`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    note('Exported.');
  } catch (e) {
    console.error(e);
    note('The export failed. Try again.');
  } finally {
    releases.forEach(r => r());
    exporting = false;
    $('save').disabled = false;
  }
}

$('play').onclick = () => play(!playing);
stage.onclick = () => play(!playing);
$('seek').oninput = e => shot && seek(e.target.value * shot.seconds);
$('fresh').onclick = $('style').onchange = () => {
  design = freshDesign();
  rebuild();
};
// The same piece at another Symmetry, on release
$('symmetry').onchange = () => {
  design = { ...design, settings: { geometry: { ...design.settings?.geometry, coherence: Number($('symmetry').value) } } };
  rebuild();
};
$('shot').onchange = () => {
  showControls();
  rebuild();
};
$('looks').onclick = e => {
  const to = e.target.dataset.look;
  if (!to) return;
  look = to;
  showControls();
  rebuild(false); // stays at the same moment, to compare
};
$('bpm').onchange = () => rebuild();
$('sound').onchange = () => playing && seek(position());
$('save').onclick = save;
$('load').onsubmit = async e => {
  e.preventDefault();
  const id = $('link').value.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0];
  if (!id) return note('Paste a share link or a design id.');
  try {
    const { data } = await getDesign(id);
    const d = data.design ?? data.frames?.[0] ?? data;
    design = { seed: d.seed, colors: d.colors ?? [], settings: d.settings ?? null };
    rebuild();
  } catch (err) {
    console.error(err);
    note('That design could not be loaded.');
  }
};
addEventListener('keydown', e => {
  if (e.code !== 'Space' || /INPUT|SELECT|BUTTON/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  play(!playing);
});

requestAnimationFrame(function tick() {
  requestAnimationFrame(tick);
  if (!shot || exporting) return;
  const t = position();
  shot.draw(g, t, { samples: $('blur').checked ? 4 : 1 });
  if (document.activeElement !== $('seek') || playing) $('seek').value = t / shot.seconds;
});

showControls();
const asked = new URLSearchParams(location.search).get('seed');
design = freshDesign();
if (asked) design = { ...design, seed: asked, colors: [] };
rebuild();
