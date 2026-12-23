// The film as far as it goes: its sections' shots, one after another. Each section is a list of
// [beat, shot, burst colors]; a shot is drawn from (g, beats into it, seconds, its start in seconds).
import { H, W, lastOf, loadFonts, setFrame } from '../adBuilder/proof/kit';
import { createPress } from '../adBuilder/proof/press';
import { burst } from '../adBuilder/proof/shots';
import { BPM, createOpening } from './opening';
import { createSettings } from './settings';
import { createWear } from './wear';
import { FILM_END, createClose } from './close';

/** @param {{ design: any, width?: number, height?: number, bpm?: number }} o */
export async function createFilm({ design, width = 1920, height = 1080, bpm = BPM }) {
  setFrame(width, height);
  await loadFonts();
  const beat = 60 / bpm;
  const press = createPress();
  const opening = await createOpening({ design, press, bpm });
  const settings = await createSettings({ design, press, bpm, opening });
  const wear = await createWear({ design, press, bpm, opening });
  const close = await createClose({ design, bpm, opening });
  /** @type {[number, Function, string[]?][]} */
  const cuts = [...opening.cuts, ...settings.cuts, ...wear.cuts, ...close.cuts];
  const total = FILM_END;
  const seconds = total * beat;

  function draw(g, t) {
    setFrame(width, height);
    g.setTransform(g.canvas.width / W, 0, 0, g.canvas.height / H, 0, 0);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.textAlign = 'left';
    const now = Math.min(t, seconds - 0.001) / beat;
    const [from, shot] = cuts[lastOf(cuts, ([b]) => now >= b)];
    shot(g, now - from, t, from * beat);
    for (const [b, , colors] of cuts)
      if (colors) burst(g, `film${b}`, (t - b * beat + 0.13) / 0.29, colors, 0.42);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  // Everything met once now, so nothing is drawn for the first time while it plays
  const spare = Object.assign(document.createElement('canvas'), { width, height });
  for (let b = 0; b < total; b += 0.37) draw(spare.getContext('2d'), b * beat);
  spare.width = 0;

  return {
    draw,
    seconds,
    piece: opening.piece,
    aligned: opening.aligned,
    figure: opening.figure,
    dispose() {
      opening.dispose();
      wear.dispose();
      press.dispose();
    }
  };
}
