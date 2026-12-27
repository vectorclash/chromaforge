// The gallery's pieces, each with what the page sorts and shows them by. Read once for the visit and brought up to
// date on every arrival, so coming back is instant and still current.
import tinycolor from 'tinycolor2';
import { listPublicDesigns } from '../../lib/designs';
import { factsDesign, is3DAnimation } from '../../lib/savedAnimation';
import { getGeometryPresence, getGeometrySettings } from '../../render/designSettings';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { inksOf } from '../ink';
import { giveTitle, nameOf } from '../studio/pictures';

const authorName = profile => profile?.display_name || profile?.username || 'someone';

// OKLab, where distance is close to how different two colors look
export function lab(color) {
  const { r, g, b } = tinycolor(color).toRgb();
  const [x, y, z] = [r, g, b].map(v => {
    const c = v / 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  });
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Those nearest a piece's color first: mostly by what each leads with, then by whether it has it at all. */
export function nearest(list, want) {
  const score = p =>
    p === want ? -1 : apart(p.lab, want.lab) + Math.min(...p.labs.map(l => apart(l, want.lab)));
  return list
    .map(p => ({ p, s: score(p) }))
    .sort((a, b) => a.s - b.s)
    .map(q => q.p);
}

const known = new Map(); // row id -> piece
function piece(row, d) {
  const palette = (d.colors?.length > 1 ? d.colors : resolveDesignPalette(d)).map(c =>
    tinycolor(c).toHexString()
  );
  const g = getGeometrySettings(d.settings);
  giveTitle(d.seed, row.title);
  const main = inksOf(palette)[0];
  return {
    row,
    id: row.id,
    data: d,
    name: nameOf(d.seed),
    by: authorName(row.profiles),
    palette,
    main,
    lab: lab(main),
    labs: palette.map(lab),
    hue: tinycolor(main).toHsl().h,
    flies: is3DAnimation(row.data),
    style: getGeometryPresence(d.settings) === false ? null : (g.style ?? 'lattice')
  };
}

/** Rows to pieces, a few to a frame: one on automatic colors has to be worked out. */
export async function read(rows) {
  const out = [];
  let began = performance.now();
  for (let row of rows) {
    const d = factsDesign(row.data);
    if (!d?.seed) continue;
    if (!known.has(row.id)) {
      if (performance.now() - began > 8) {
        await new Promise(r => setTimeout(r));
        began = performance.now();
      }
      known.set(row.id, piece(row, d));
    }
    const p = known.get(row.id);
    // One of yours comes without who made it
    if (!row.profiles && p.row.profiles) row = { ...row, profiles: p.row.profiles };
    // A row can change without the piece changing: its likes, its maker's name
    if (p.row !== row) known.set(row.id, { ...p, row, by: authorName(row.profiles) });
    out.push(known.get(row.id));
  }
  return out;
}

let everyone = null;
export const last = () => everyone;
export async function load() {
  everyone = await read(await listPublicDesigns({ limit: 1000 }));
  return everyone;
}
export const forget = id => {
  known.delete(id);
  everyone = everyone?.filter(p => p.id !== id) ?? null;
};
