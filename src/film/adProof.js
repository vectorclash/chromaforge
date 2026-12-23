// The ad builder's Reel and Explainer, mocked up in the Proof look (2026-12-22, Aaron: "unify everything
// moving forward if we do decide to fully commit to this"). Made from his last saved ad of each kind --
// same design, photos, music and bar lines -- so they compare fairly with what he posted.
// This is the page that plays and saves them. Dev-server only (ad-proof.html).
import '../tailwind.css';
import './adProof.css';
import { encodeMp4 } from '../lib/videoEncode';
import { createExplainer } from './adExplainer';
import { createExplainerBefore } from './adExplainerBefore';
import { H, W, mono, wide } from './adProofKit';
import { createReel } from './adReel';
import { createReelBefore } from './adReelBefore';

const FPS = 30;

const root = document.getElementById('ads');
root.innerHTML =
  ['Explainer, new', 'Reel, new', 'Explainer, before', 'Reel, before']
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
const sections = [...root.querySelectorAll('section')];
const only = new URLSearchParams(location.search).get('only'); // one of them, for checking it
[createExplainer, createReel, createExplainerBefore, createReelBefore]
  .reduce(
    (wait, build, i) =>
      only === null || +only === i ? wait.then(() => mountAd(sections[i], build)) : wait,
    Promise.resolve()
  )
  .catch(e => {
    console.error(e);
    root.insertAdjacentHTML(
      'beforeend',
      '<p>These need the saved ads on this Mac, and one could not be opened.</p>'
    );
  });
