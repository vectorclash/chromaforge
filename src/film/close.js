// The film's last part, over the song's outro (2026-12-23): the way back. The piece comes apart into its
// four plates, they are the seed again, eight letters with the artwork inside them, and the letters are
// taken back out one by one until only the cursor is left. Then the last chord, and the name.
import { createLogoEntrance, LOGO_DRAWN } from '../adBuilder/logoPanels';
import logoUrl from '../assets/images/logo.svg';
import { H, W, clamp01, hit, inkOn, loadImage, mono, setType, wide } from '../adBuilder/proof/kit';
import { BLACK, data, ease, flood, spread } from '../adBuilder/proof/shots';

const APART = 114;
const LETTERS = 118;
const UNTYPED = [122, 122.5, 123, 123.5, 124, 124.5, 125, 125.5];
const NAME = 126;
export const FILM_END = 138;

/** @param {{ design: any, bpm: number, opening: any }} o */
export async function createClose({ design, bpm, opening }) {
  const beat = 60 / bpm;
  const { inks, piece, apart, cells, run } = opening;
  const { seed } = design;
  const logo = await loadImage(logoUrl);
  const MARK = 300;
  const entrance = await createLogoEntrance(MARK);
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
    let caret = W * 0.1;
    [...seed].forEach((ch, i) => {
      // The last typed is the first to go
      const gone = UNTYPED[seed.length - 1 - i];
      if (now >= gone + 0.28) return;
      const [left, w] = cells[i];
      const p = hit((b - i * 0.06) / 0.35);
      l.save();
      l.beginPath();
      l.rect(W * 0.1 + left * k, line - size * p, w * k, size * 1.3 * p);
      l.clip();
      l.fillText(ch, W * 0.1 + left * k + 3 * k, line);
      l.restore();
      if (now < gone) caret = W * 0.1 + (left + w) * k;
    });
    l.globalCompositeOperation = 'source-in';
    const z = 1.02 + 0.035 * b;
    l.drawImage(piece.art, W / 2 - (W * z) / 2 - 26 * b, H / 2 - (H * z) / 2, W * z, H * z);
    l.globalCompositeOperation = 'source-over';
    g.drawImage(layer, 0, 0);
    // Each one leaves as a block of ink, the way it came
    [...seed].forEach((ch, i) => {
      const gone = UNTYPED[seed.length - 1 - i];
      const since = now - gone;
      if (since < 0 || since > 0.5) return;
      const [left, w] = cells[i];
      const p = hit(since / 0.4);
      const cover = hit(since / 0.12);
      g.fillStyle = inks[i % 4];
      g.fillRect(
        W * 0.1 + left * k,
        line - 80 * k,
        w * k * (since < 0.12 ? cover : 1 - p),
        104 * k
      );
    });
    if (now > 121 && (now > 125.5 ? (now * 2) % 1 < 0.6 : true)) {
      g.fillStyle = '#ffffff';
      g.fillRect(caret + 10, H / 2 - size * 0.5, size * 0.14, size * 1.04);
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
    const s = t - at;
    const y = 330;
    const z = 1 + 0.012 * ease(b / 12);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(z, z);
    g.translate(-W / 2, -H / 2);
    entrance.draw(g, W / 2, y, s);
    if (s >= LOGO_DRAWN) {
      const w = (MARK * logo.naturalWidth) / logo.naturalHeight;
      g.drawImage(logo, W / 2 - w / 2, y - MARK / 2, w, MARK);
    }
    const on = at + 0.5 * beat;
    setType(g, 'Chromaforge', W / 2, 720, {
      font: wide(190, 900),
      fill: '#ffffff',
      t,
      at: on,
      secs: 0.35,
      align: 'center'
    });
    // The address, and what it is for, on the piece's own inks
    const words = ['MAKE IT', 'KEEP IT', 'WEAR IT'];
    const [x0, w, h, top] = [W / 2 - 720, 1440, 112, 800];
    const p = hit((t - at - 1.5 * beat) / 0.3);
    g.fillStyle = inks[0];
    g.fillRect(x0, top, 660 * p, h);
    if (p > 0.98)
      setType(g, 'chromaforge.app', x0 + 330, top + 74, {
        font: mono(52),
        fill: inkOn(inks[0]),
        t,
        at: at + 1.6 * beat,
        align: 'center'
      });
    words.forEach((word, i) => {
      const q = hit((t - at - (2 + i * 0.5) * beat) / 0.25);
      const bw = (w - 660) / 3;
      g.fillStyle = inks[i + 1];
      g.fillRect(x0 + 660 + i * bw, top, bw * q + (q ? 1 : 0), h);
      if (q > 0.95)
        setType(g, word, x0 + 660 + (i + 0.5) * bw, top + 71, {
          font: wide(38, 900),
          fill: inkOn(inks[i + 1]),
          t,
          at: at + (2.05 + i * 0.5) * beat,
          secs: 0.12,
          align: 'center'
        });
    });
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
