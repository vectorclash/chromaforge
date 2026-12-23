// The colors a page takes from the artwork on it. Only ever the piece's own.
import tinycolor from 'tinycolor2';
import { color } from './tokens';

const chroma = c => {
  const { r, g, b } = c.toRgb();
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
};
const far = (a, b) => {
  const [p, q] = [tinycolor(a).toRgb(), tinycolor(b).toRgb()];
  return Math.hypot(p.r - q.r, p.g - q.g, p.b - q.b);
};

// What reads best on a color: ink or white, whichever has more contrast
export const inkOn = fill =>
  tinycolor.readability(fill, color.black[0]) >= tinycolor.readability(fill, color.white[0])
    ? color.black[0]
    : color.white[0];

// Two to four strong inks from a palette, the most colorful first. A dark color is lifted until black reads
// on it; near-greys and near-twins are left out. The videos print in these same inks
// (adBuilder/proof/kit.js inksOf).
export function inksOf(palette) {
  const all = palette.map(c => tinycolor(c)).sort((a, b) => chroma(b) - chroma(a));
  const bright = c => c.getLuminance() >= 0.24;
  const inks = [];
  for (const c of [...all.filter(bright), ...all.filter(x => !bright(x))]) {
    if (chroma(c) < 0.22) continue;
    let ink = c.clone();
    for (let i = 0; i < 30 && ink.getLuminance() < 0.24; i++) ink = ink.lighten(3);
    const hex = ink.toHexString();
    if (inks.every(k => far(k, hex) > 90)) inks.push(hex);
  }
  if (!inks.length) inks.push(tinycolor(color.bg[0]).darken(12).toHexString());
  if (inks.length < 2) {
    const pale = tinycolor.mix(inks[0], color.white[0], 62).toHexString();
    inks.push(far(pale, inks[0]) > 60 ? pale : tinycolor(inks[0]).darken(22).toHexString());
  }
  return inks.slice(0, 4);
}
