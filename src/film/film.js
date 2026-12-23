// The film's page: plays it, and saves it as a video. `?seed=` tries another piece.
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { encodeMp4, exportBitrate } from '../lib/videoEncode';
import { createOpening, openingNotes } from './opening';
import { standIn } from './standIn';

// The film's star: a Mosaic in Aurora, picked from 24 (2026-12-23)
export const STAR = {
  seed: new URLSearchParams(location.search).get('seed') || 'urt5x8up',
  colors: PALETTE_PRESETS.find(p => p.name === 'Aurora').colors,
  settings: {
    geometry: {
      ...STUDIO_DEFAULT_GEOMETRY_SETTINGS,
      chance: 1,
      present: true,
      style: 'mosaic',
      coherence: 0.25,
      nebulaAmount: 'full',
      nebulaShape: 'cloud',
      nebulaStyle: 'photo',
      starsOnTop: true,
      finish: 'none'
    }
  }
};

const $ = id => /** @type {any} */ (document.getElementById(id));
const g = $('stage').getContext('2d');
let film = null;
let music = null;
let audio = null;
let source = null;
let playing = false;
let from = 0;
let started = 0;
let saving = false;

const clock = () => audio.currentTime;
const position = () => (playing ? Math.min(film.seconds, from + clock() - started) : from);
function play(on) {
  if (!film || saving) return;
  if (on) {
    audio ??= new AudioContext();
    audio.resume();
    if (from >= film.seconds - 0.05) from = 0;
    started = clock();
    if (music && $('sound').checked) {
      source = audio.createBufferSource();
      source.buffer = music;
      source.connect(audio.destination);
      source.start(0, from);
    }
  } else {
    from = position();
    source?.stop();
    source = null;
  }
  playing = on;
  $('play').textContent = on ? 'Pause' : 'Play';
}
function seek(t) {
  const was = playing;
  if (was) play(false);
  from = t;
  if (was) play(true);
}

async function save() {
  play(false);
  saving = true;
  $('save').disabled = true;
  const releases = [];
  try {
    const [width, height, fps] = [1920, 1080, 60];
    const out = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = out.getContext('2d');
    const totalFrames = Math.round(film.seconds * fps);
    const blob = await encodeMp4({
      width,
      height,
      fps,
      totalFrames,
      bitrate: exportBitrate({ width, height, fps, durationSec: film.seconds }),
      audio: $('sound').checked ? music : null,
      releases,
      renderFrame(f) {
        film.draw(ctx, f / fps);
        return out;
      },
      onFrame: f => ($('note').textContent = `Saving ${Math.round((100 * f) / totalFrames)}%`)
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'chromaforge-film-opening.mp4';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    $('note').textContent = 'Saved.';
  } catch (e) {
    console.error(e);
    $('note').textContent = 'Saving failed. Try again.';
  } finally {
    releases.forEach(r => r());
    saving = false;
    $('save').disabled = false;
  }
}

$('play').onclick = $('stage').onclick = () => play(!playing);
$('seek').oninput = e => film && seek(e.target.value * film.seconds);
$('sound').onchange = () => playing && seek(position());
$('save').onclick = save;
addEventListener('keydown', e => {
  if (e.code !== 'Space' || /INPUT|BUTTON/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  play(!playing);
});

try {
  film = await createOpening({ design: STAR });
  music = await standIn(openingNotes());
  $('play').disabled = $('save').disabled = false;
  $('note').textContent = '';
  let last = -1;
  requestAnimationFrame(function tick() {
    requestAnimationFrame(tick);
    if (saving) return;
    const t = position();
    if (t === last) return;
    last = t;
    film.draw(g, t);
    $('seek').value = t / film.seconds;
    $('time').textContent = `${t.toFixed(1)} / ${film.seconds.toFixed(1)}s`;
    if (playing && t >= film.seconds) play(false);
  });
} catch (e) {
  console.error(e);
  $('note').textContent = 'The film could not be built.';
}
