// The film's last part, over the song's outro (2026-12-23): the way back. The piece comes apart into its
// four plates, they are the seed again, eight letters with the artwork inside them, and the letters are
// taken back out one by one until only the cursor is left. Then the last chord, and the name.
import { createLogoEntrance, LOGO_DRAWN } from '../adBuilder/logoPanels';
import logoUrl from '../assets/images/logo.svg';
import {
  H,
  PAPER,
  W,
  clamp01,
  hit,
  inkOn,
  lerp,
  loadImage,
  mono,
  setType,
  wide
} from '../adBuilder/proof/kit';
import { BLACK, data, ease, flood, spread } from '../adBuilder/proof/shots';

const APART = 114;
const LETTERS = 118;
const UNTYPED = [122, 122.5, 123, 123.5, 124, 124.5, 125, 125.5];
// How long the cursor takes over one, centred on its beat
const ERASE = 0.3;
const NAME = 126;
export const FILM_END = 138;

/** @param {{ design: any, bpm: number, opening: any }} o */
export async function createClose({ design, bpm, opening }) {
  const beat = 60 / bpm;
  const { inks, piece, apart, cells, run } = opening;
  const { seed } = design;
  const logo = await loadImage(logoUrl);
  const MARK = 300;
  const entrance = await createLogoEntrance(MARK, BLACK);
  const wave = spread('film-apart', W / 2, H / 2);
  const layer = Object.assign(document.createElement('canvas'), { width: W, height: H });

  const parting = (g, b) => {
    flood(g, BLACK);
    // Color first, then the four of them drift apart
    apart(g, 0.92 * ease((b - 0.9) / 3), { turn: 0.86 - 0.03 * b });
    if (b < 1.1) {
      const l = layer.getContext('2d');
      l.globalCompositeOperation = 'source-over';
      l.clearRect(0, 0, W, H);
      wave(l, 1, piece.art);
      l.globalCompositeOperation = 'destination-out';
      wave(l, clamp01(b / 1), piece.art);
      l.globalCompositeOperation = 'source-over';
      g.drawImage(layer, 0, 0);
    }
  };

  // The seed set as the film's first shot set it, its letters windows onto the piece
  const size = (100 * W * 0.8) / run;
  const line = H / 2 + size * 0.3;
  const caretAt = x => [x + 10, H / 2 - size * 0.5, size * 0.14, size * 1.04];
  const letters = (g, b, t, at) => {
    flood(g, BLACK);
    const now = LETTERS + b;
    const k = size / 100;
    const l = layer.getContext('2d');
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, W, H);
    l.font = wide(size, 900);
    l.fillStyle = '#ffffff';
    // The cursor takes them out: it runs back over each letter and there is nothing behind it
    let caret = W * 0.1;
    let ink = '#ffffff';
    [...seed].forEach((ch, i) => {
      const [left, w] = cells[i];
      // The last typed is the first to go
      const back = clamp01((now - UNTYPED[seed.length - 1 - i] + ERASE / 2) / ERASE);
      if (back >= 1) return;
      const kept = w * (1 - ease(back));
      const p = hit((b - i * 0.06) / 0.35);
      l.save();
      l.beginPath();
      l.rect(W * 0.1 + left * k, line - size * p, kept * k, size * 1.3 * p);
      l.clip();
      l.fillText(ch, W * 0.1 + left * k + 3 * k, line);
      l.restore();
      caret = W * 0.1 + (left + kept) * k;
      if (back > 0) ink = inks[i % 4];
    });
    l.globalCompositeOperation = 'source-in';
    const z = 1.02 + 0.035 * b;
    l.drawImage(piece.art, W / 2 - (W * z) / 2 - 26 * b, H / 2 - (H * z) / 2, W * z, H * z);
    l.globalCompositeOperation = 'source-over';
    g.drawImage(layer, 0, 0);
    if (now > 121) {
      g.fillStyle = ink;
      g.fillRect(...caretAt(caret));
    }
    const off = UNTYPED[2] * beat;
    data(g, ['STILL JUST A SEED'], 96, H - 150, {
      t,
      at: at + 0.6 * beat,
      off,
      size: 40,
      fill: '#ffffff',
      back: BLACK
    });
    data(g, ['EIGHT CHARACTERS'], W - 96, H - 150, {
      t,
      at: at + 2 * beat,
      off,
      size: 40,
      fill: inks[0],
      back: BLACK,
      align: 'right'
    });
  };

  const name = (g, b, t, at) => {
    flood(g, BLACK);
    // The cursor opens into the page
    const open = hit((b + 0.02) / 0.3);
    const [cx, cy, cw, ch] = caretAt(W * 0.1);
    g.fillStyle = PAPER;
    const x0 = lerp(cx, 0, open);
    const y0 = lerp(cy, 0, open);
    g.fillRect(x0, y0, lerp(cx + cw, W, open) - x0, lerp(cy + ch, H, open) - y0);
    const z = 1 + 0.012 * ease(b / 12);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    const s = t - at - 0.2 * beat;
    const LEFT = 210;
    const WIDE = W - 2 * LEFT;
    const my = 435;
    const mw = (MARK * logo.naturalWidth) / logo.naturalHeight;
    // Mark and name on one line, the name to the right edge
    if (s > 0) entrance.draw(g, LEFT + mw / 2, my, s);
    if (s >= LOGO_DRAWN) g.drawImage(logo, LEFT, my - MARK / 2, mw, MARK);
    g.font = wide(100, 900);
    const nx = LEFT + mw + 50;
    const ns = (100 * (LEFT + WIDE - nx)) / g.measureText('Chromaforge').width;
    setType(g, 'Chromaforge', nx, my + ns * 0.34, {
      font: wide(ns, 900),
      fill: BLACK,
      t,
      at: at + 0.6 * beat,
      secs: 0.35
    });
    const words = ['MAKE IT', 'KEEP IT', 'WEAR IT'];
    const [h, top, first] = [130, 655, WIDE * 0.46];
    const cell = (x, w, i, on, word, font) => {
      const q = hit((t - on) / 0.25);
      g.fillStyle = i ? inks[i] : BLACK;
      g.fillRect(x, top, w * q + (q ? 1 : 0), h);
      if (q > 0.95)
        setType(g, word, x + w / 2, top + h / 2 + 15, {
          font,
          fill: i ? inkOn(inks[i]) : '#ffffff',
          t,
          at: on + 0.05 * beat,
          secs: 0.15,
          align: 'center'
        });
    };
    cell(LEFT, first, 0, at + 1.5 * beat, 'chromaforge.app', mono(56));
    const bw = (WIDE - first) / 3;
    words.forEach((word, i) =>
      cell(LEFT + first + i * bw, bw, i + 1, at + (2 + i * 0.5) * beat, word, wide(40, 900))
    );
    g.restore();
    const dark = clamp01((b - (FILM_END - NAME - 1.6)) / 1.4);
    if (dark > 0) {
      g.globalAlpha = dark;
      flood(g, '#000000');
      g.globalAlpha = 1;
    }
  };

  return {
    /** @type {[number, Function, string[]?][]} */
    cuts: [
      [APART, parting],
      [LETTERS, letters, [BLACK]],
      [NAME, name]
    ]
  };
}
