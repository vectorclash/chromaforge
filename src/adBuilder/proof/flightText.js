// The Flight mode's words over a looping flight: the piece's name on a title bar, its seed and colors above it.
// They come on after the loop starts and are gone before it ends, so where Instagram repeats it nothing jumps.
import { colorBar, emblemOf, hit, inkOn, inksOf, loadFonts, setFrame, spot } from './kit';
import { nameFor, plainName } from './names';
import { corners, data, title } from './shots';

/** @param {{ width: number, height: number, seed: string, palette: string[], title?: string | null, seconds: number }} o */
export async function createFlightText({
  width,
  height,
  seed,
  palette,
  title: named = null,
  seconds
}) {
  await loadFonts();
  // Laid out at an ad's own size, whatever the file is
  const k = Math.min(width, height) / 1080;
  const inks = inksOf(palette);
  const words = (named ? plainName(named) : nameFor(seed)).toUpperCase();
  const badge = emblemOf(seed, palette, 300);
  const bar = { palette, shares: palette.map(() => 1 / palette.length) };
  const [on, off] = [0.35, seconds - 0.4];
  return {
    /** @param {CanvasRenderingContext2D} g @param {number} t seconds into the loop */
    draw(g, t) {
      if (t < on || t > seconds - 0.1) return;
      setFrame(width / k, height / k);
      g.save();
      g.scale(k, k);
      g.textBaseline = 'alphabetic';
      // Clear of the buttons Instagram stands down the right of a Reel
      const w = spot.tall ? 840 : spot.tw;
      const [x, y, h] = [60, spot.bot(1430), 150];
      // The seed's emblem on black, and what it is made of beside it
      const s = 150;
      const p = hit((t - on) / 0.18) * (1 - hit((t - off) / 0.14));
      const top = y - s - 26;
      if (p > 0) {
        g.save();
        g.beginPath();
        g.rect(x, top + (s * (1 - p)) / 2, s, s * p);
        g.clip();
        g.fillStyle = '#0c0c0e';
        g.fillRect(x, top, s, s);
        g.drawImage(badge, x + 20, top + 20, s - 40, s - 40);
        g.restore();
      }
      corners(g, x, top, s, s, { t, at: on + 0.06, off, color: '#ffffff', reach: 60, node: 12 });
      data(g, [`SEED ${seed}`, `${palette.length} COLORS`], x + s + 22, top + 46, {
        t,
        at: on + 0.12,
        off
      });
      if (t < off) colorBar(g, bar, x + s + 22, top + s - 26, w - s - 22, 26, (t - on - 0.2) / 0.4);
      title(g, {
        t,
        at: on + 0.08,
        off,
        words: [[words, on + 0.18]],
        x,
        y,
        w,
        h,
        fill: inks[0],
        ink: inkOn(inks[0]),
        guide: '#ffffff'
      });
      g.restore();
    }
  };
}
