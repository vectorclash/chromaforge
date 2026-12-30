// The colors found in the picture of a chaos piece (settings.geometry.coloring), which is made from none (Aaron,
// 2026-12-29: a bar of colors "if none of those colors are even present"). They are saved beside the piece as `found`,
// for the pages that show its colors and not its picture. They draw nothing, are no part of what makes two pieces the
// same, and are never sent with an order. No React and no generator here.
import tinycolor from 'tinycolor2';
import { getGeometryPresence, getGeometrySettings } from './designSettings';

export const isChaos = design => design?.settings?.geometry?.coloring === 'chaos';

const MOST = 2000;
const found = new Map(); // which piece -> its colors
const told = new Set();
let count = 0;
export const foundCount = () => count;
export const onFound = fn => {
  told.add(fn);
  return () => told.delete(fn);
};

// By what it resolves to: the database gives a row's settings back in an order of its own
const keyOf = d => {
  const { chance: _odds, ...geometry } = getGeometrySettings(d.settings);
  return JSON.stringify([d.seed, d.colors, getGeometryPresence(d.settings), geometry]);
};
const HEX = /^#[0-9a-f]{6}$/i;
const valid = list =>
  Array.isArray(list) && list.length > 1 && list.length <= 6 && list.every(c => typeof c === 'string' && HEX.test(c));

export const foundIn = design => (isChaos(design) ? (found.get(keyOf(design)) ?? null) : null);

function keep(design, colors) {
  if (found.size >= MOST) found.delete(found.keys().next().value);
  found.set(keyOf(design), colors);
  count++;
  told.forEach(fn => fn());
}

/** Find a chaos piece's colors in `px`, its picture. The first picture settles them, whatever its shape. */
export function learn(design, px) {
  if (!isChaos(design) || foundIn(design)) return;
  // As many as it has on file: with more or fewer, changing one would move its shapes
  keep(design, findColors(px.data, design.colors?.length > 1 ? design.colors.length : 5));
}

/** Stored data, a still's or a flight's, with its piece's colors: what goes in the database or this browser. */
export function withFound(data) {
  if (data?.design) return { ...data, design: withFound(data.design) };
  const colors = foundIn(data);
  return colors ? { ...data, found: colors } : data;
}

/** The colors that came with stored data. Anyone can store anything, so only colors are taken. Returns the data. */
export function remember(data) {
  const design = data?.design ?? data;
  if (isChaos(design) && typeof design.seed === 'string' && valid(design.found) && !foundIn(design))
    keep(design, design.found);
  return data;
}

const looking = new Map(); // which piece -> the search for its colors
/** Its colors where no picture of it is up: found in a small one. `draw` is StudioContext's renderDesignBlob. */
export function lookFor(design, draw) {
  if (!isChaos(design) || foundIn(design)) return Promise.resolve();
  const key = keyOf(design);
  if (!looking.has(key))
    looking.set(
      key,
      draw(design, 480, 270, { highDensity: true })
        .then(createImageBitmap)
        .then(img => {
          const c = Object.assign(document.createElement('canvas'), { width: 240, height: 135 });
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(img, 0, 0, c.width, c.height);
          img.close();
          learn(design, g.getImageData(0, 0, c.width, c.height));
          c.width = 0;
        })
        .catch(() => {}) // it has its background's
        .finally(() => looking.delete(key))
    );
  return looking.get(key);
}

// OKLab, where a distance is about how different two colors look
const linear = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const lab = (r, g, b) => {
  const [x, y, z] = [linear[r], linear[g], linear[b]];
  const l = Math.cbrt(0.4122 * x + 0.5363 * y + 0.0815 * z);
  const m = Math.cbrt(0.2119 * x + 0.6807 * y + 0.1074 * z);
  const s = Math.cbrt(0.0883 * x + 0.2817 * y + 0.63 * z);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
};
const CELL = 0.05; // colors this close are counted as one
const NEAR = 0.09; // and these add to how much of the picture a color has
const APART = [0.2, 0.15, 0.11, 0.07, 0.03, 0]; // how different the ones picked are: as much as the picture allows

/** The `n` colors that stand out in RGBA `data`, the ones there is most of first. Each is really in the picture. */
export function findColors(data, n) {
  const cells = new Map();
  for (let i = 0; i < data.length; i += 8) {
    const at = lab(data[i], data[i + 1], data[i + 2]);
    const key = at.map(v => Math.round(v / CELL)).join();
    const c = cells.get(key) ?? { n: 0, sum: [0, 0, 0], rgb: [0, 0, 0] };
    c.n++;
    for (let k = 0; k < 3; k++) {
      c.sum[k] += at[k];
      c.rgb[k] += data[i + k];
    }
    cells.set(key, c);
  }
  const list = [...cells.values()].map(c => ({
    n: c.n,
    at: c.sum.map(v => v / c.n),
    rgb: c.rgb.map(v => Math.round(v / c.n)),
    has: 0,
    score: 0
  }));
  const gap = (a, b) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]);
  for (const c of list) {
    c.has = list.reduce((sum, d) => (gap(c, d) < NEAR ? sum + d.n : sum), 0);
    // A strong color stands out from less of the picture than a gray one
    c.score = Math.sqrt(c.has) * (0.25 + 4 * Math.hypot(c.at[1], c.at[2])) * (c.n / c.has) ** 0.25;
  }
  list.sort((a, b) => b.score - a.score);
  const least = (data.length / 8) * 0.012; // less than this of the picture is a fleck
  let out = [];
  for (const far of APART) {
    out = [];
    for (const c of list)
      if (out.length < n && (c.has >= least || !far) && out.every(o => o !== c && gap(o, c) >= far)) out.push(c);
    if (out.length === n) break;
  }
  // A picture of fewer colors than that
  while (out.length < n) out.push(out[out.length - 1]);
  return out
    .sort((a, b) => b.has - a.has)
    .map(c => tinycolor({ r: c.rgb[0], g: c.rgb[1], b: c.rgb[2] }).toHexString().toUpperCase());
}
