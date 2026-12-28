// An ad's name, for one nobody has named (2026-12-27, Aaron: "naming them is annoying"): the piece, what is in the
// ad, and a number only when that is taken. It names the saved file and the downloads, and tags the store link
// (utm_content), where the campaign already says the format and month.
//   radiative-inclination-tee-hoodie, radiative-inclination-explainer, radiative-inclination-tee-hoodie-02
import { adSlug } from './devApi';
import { PRODUCT_SHORT_NAMES } from './productNames';
import { nameFor, plainName } from './proof/names';

// Under the 60 characters a link's tag keeps (tagSlug), with room for the number
const LONGEST = 56;

/**
 * @param {{ title?: string | null, data: { seed: string } } | null} design
 * @param {import('./postText').About} about
 * @param {number} slides how many a feed post has
 * @param {string[]} taken the names of the other saved ads
 */
export function adNameFor(design, about, slides, taken) {
  if (!design) return '';
  const titled = design.title && !/^(untitled|studio design|shared design)$/i.test(design.title);
  const piece = adSlug(titled ? plainName(design.title) : nameFor(design.data.seed));
  const products = [
    ...new Set((about.products ?? []).map(id => PRODUCT_SHORT_NAMES[id]).filter(Boolean))
  ];
  const last = about.kind === 'feed' && (slides > 1 ? 'carousel' : 'post');
  const join = (...parts) => parts.filter(Boolean).map(adSlug).join('-');
  let name;
  if (about.kind === 'flight') name = join(piece, 'flight');
  else if (about.kind === 'explain')
    name = join(piece, 'explainer', about.garment === 'hoodie' && 'hoodie');
  else {
    name = join(piece, ...products, last);
    if (products.length > 3 || name.length > LONGEST)
      name = join(piece, `${products.length} products`, last);
    if (!products.length && about.kind === 'reel') name = join(piece, 'reel');
  }
  name = name.slice(0, LONGEST).replace(/-+$/, '');
  const used = new Set(taken);
  let next = name;
  for (let n = 2; used.has(next); n++) next = `${name}-${String(n).padStart(2, '0')}`;
  return next;
}
