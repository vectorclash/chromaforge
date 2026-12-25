// A carousel's last slide: what the piece is made of, told the way Home's "8 characters" section tells it.
// The seed stands as eight columns, each as tall as its character's number, over the artwork those characters
// made, its emblem and its colors.
import logoUrl from '../../assets/images/logo.svg';
import {
  INK,
  PAPER,
  colorBar,
  emblemOf,
  inkOn,
  loadFonts,
  loadImage,
  lockup,
  makePiece,
  mono,
  setFrame,
  wide
} from './kit';
import { plainName } from './names';
import { data } from './shots';

const HEADLINE = ['8 characters', 'made this piece.'];
const DONE = 99; // every shot's arrival, long over

/** Laid out at 1080 x 1350. @param {CanvasRenderingContext2D} g @param {{ seed: string, colors?: string[], settings?: any }} design */
export async function drawSeedCard(g, design, w, h, title = null) {
  const [x, wd] = [60, 960];
  const pic = { y: 716, h: 326 };
  const [piece, logo] = await Promise.all([
    makePiece(design, wd * 2, pic.h * 2, { name: title ? plainName(title) : null }),
    loadImage(logoUrl),
    loadFonts()
  ]);
  setFrame(1080, 1350);
  g.save();
  g.scale(w / 1080, h / 1350);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, 1080, 1350);
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK;

  // Two lines, the longer one as wide as everything under it
  g.font = wide(100, 900);
  const size = (100 * wd) / g.measureText(HEADLINE[1]).width;
  g.font = wide(size, 900);
  HEADLINE.forEach((line, i) => g.fillText(line, x - size * 0.03, 60 + size * (0.76 + i * 1.02)));

  // The seed
  const key = piece.inks[0];
  const cell = wd / design.seed.length;
  const [floor, most] = [700, 390];
  [...design.seed].forEach((c, i) => {
    const code = c.charCodeAt(0);
    const tall = (code / 122) * most;
    const fill = piece.inks[i % piece.inks.length];
    const at = Math.round(x + i * cell);
    g.fillStyle = fill;
    g.fillRect(at, floor - tall, Math.round(x + (i + 1) * cell) - at, tall);
    g.fillStyle = inkOn(fill);
    g.font = wide(58, 900);
    g.fillText(c, at + 12, floor - tall + 62);
    g.font = mono(22);
    g.fillText(String(code), at + 12, floor - 14);
  });

  // The piece, its emblem on black, and its colors under it with their names
  g.imageSmoothingQuality = 'high';
  g.drawImage(piece.art, x, pic.y, wd, pic.h);
  const s = 150;
  g.fillStyle = '#0c0c0e';
  g.fillRect(x, pic.y + pic.h - s, s, s);
  g.drawImage(
    emblemOf(design.seed, piece.palette, 240),
    x + 18,
    pic.y + pic.h - s + 18,
    s - 36,
    s - 36
  );
  const facts = [piece.name.toUpperCase()];
  if (piece.shapes) facts.push(`${piece.shapes} SHAPE${piece.shapes === 1 ? '' : 'S'}`);
  data(g, facts, x + s + 16, pic.y + pic.h - (facts.length - 1) * 49 - 29, { t: DONE });
  const bar = pic.y + pic.h;
  colorBar(
    g,
    { palette: piece.palette, shares: piece.palette.map(() => 1 / piece.palette.length) },
    x,
    bar,
    wd,
    40
  );
  g.font = mono(24);
  g.fillStyle = INK;
  piece.palette.forEach((c, i) => g.fillText(c, x + (i * wd) / piece.palette.length, bar + 72));

  lockup(g, logo, { t: DONE, at: 0, y: 1172, w: wd, ink: key, url: 'chromaforge.app' });
  g.restore();
}
