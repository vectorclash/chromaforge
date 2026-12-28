import { PRODUCT_SHORT_NAMES } from './productNames';
import { plainName } from './proof/names';

// The words that go with a Reel: a caption written from the ad, one hashtag set, and a store link.
//
// Instagram caps a post at FIVE hashtags (announced 18 Dec 2025, replacing 30), counted across the
// caption and the first comment together, so each set is exactly five and a post takes one set.
// Every set leads with #chromaforge: it gathers every post under one tag, and the other four
// pick the audience. Specific tags over giant ones (#art, #fashion), whose feeds a small
// account's post drops out of within seconds. No #printondemand: that tag's audience is other
// sellers, not buyers.
const GARMENT_TAGS = {
  257: 'graphictee',
  261: 'graphictee',
  276: 'tanktop',
  320: 'sweatshirt',
  388: 'graphichoodie',
  717: 'graphichoodie',
  801: 'trackjacket',
  615: 'windbreaker',
  390: 'bomberjacket',
  693: 'shorts',
  784: 'joggers',
  604: 'widelegpants',
  654: 'buckethat',
  458: 'beanie',
  630: 'bandana',
  420: 'neckgaiter',
  274: 'totebag',
  744: 'crossbodybag',
  83: 'throwpillow',
  798: 'phonecase'
};

/**
 * What a post shows, for its words: `kind`, the ids of its products in order, the explainer's garment,
 * and for a carousel whether it has a close-up and ends on the seed card.
 * @typedef {{ kind: 'reel' | 'feed' | 'flight' | 'explain', products?: number[], garment?: string, closeUp?: boolean, seedLast?: boolean }} About
 */

/** The sets for this post: one tag names the product shown, one is only true of a looping flight. @param {About} about */
export const hashtagSets = about => [
  {
    id: 'art',
    label: 'Generative art',
    hint: 'The artwork itself, for people who follow code-made art',
    tags: ['chromaforge', 'generativeart', 'creativecoding', 'abstractart', 'geometricart']
  },
  {
    id: 'wear',
    label: 'Wearable art',
    hint: 'The product, for people looking for clothes that stand out',
    tags: [
      'chromaforge',
      'wearableart',
      'generativeart',
      'streetwear',
      GARMENT_TAGS[about.products?.[0]] ?? 'artapparel'
    ]
  },
  {
    id: 'motion',
    label: 'Motion',
    hint: 'The movement, for people who follow animation and 3D',
    tags: [
      'chromaforge',
      'motiondesign',
      'abstractanimation',
      'generativeart',
      about.kind === 'flight' ? 'seamlessloop' : '3danimation'
    ]
  },
  {
    id: 'indie',
    label: 'Indie brand',
    hint: 'The maker, for people who like buying from small shops',
    tags: ['chromaforge', 'indiebrand', 'madetoorder', 'shopsmall', 'wearableart']
  }
];

// The set chosen, or until one is, the one that suits the post
const SUITS = { reel: 'wear', flight: 'motion', explain: 'art', feed: 'art' };
/** @param {{ tagSet: string | null }} post @param {About} about */
export const tagSetFor = (post, about) => {
  const auto = about.kind === 'feed' && about.products?.length ? 'wear' : SUITS[about.kind];
  const sets = hashtagSets(about);
  return sets.find(s => s.id === post.tagSet) ?? sets.find(s => s.id === auto) ?? sets[0];
};

// `covers`: the frame chosen as each format's cover, in seconds (coverTime.js); none is its default
export const DEFAULT_POST = { caption: null, tagSet: null, covers: {} };

// The ad's link for its own call to action: the shop, or one product page, opening already wearing
// the ad's design (`?id=`, lib/linkedDesign.js). `target` is 'shop' or a product id. A design with no
// saved row cannot be linked; the bare shop is the honest fallback.
// `target`: 'home' (the homepage's hero, which loads `?id=` itself), 'shop', or a product id.
// `tag` ({ campaign, content }) adds ad tags (utm_*), which lib/track.js records on the visit's
// first page_view (source, campaign, content), so a boost's visits can be told from the rest.
export function shopLink(design, target = 'shop', tag = null) {
  const path = target === 'home' ? '/' : target === 'shop' ? '/shop' : `/shop/${target}`;
  const q = new URLSearchParams();
  if (design?.id) q.set('id', design.id);
  if (tag?.campaign) {
    q.set('utm_source', 'instagram');
    q.set('utm_medium', 'social');
    q.set('utm_campaign', tag.campaign);
    if (tag.content) q.set('utm_content', tag.content);
  }
  const qs = q.toString();
  return `https://chromaforge.app${path}${qs ? `?${qs}` : ''}`;
}

// A tag value: lower case, letters, digits and dashes only, so it survives being typed and read back.
export const tagSlug = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const listOf = names =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

// The 3D garments in the explainer are CC-BY 4.0, which asks for title, author, source and licence
// wherever the work is shared -- so an explainer's caption carries its garment's credit itself,
// and a post cannot go out without it. Words from each model's license.txt
// (public/models/tshirt, public/models/hoodie).
const GARMENT_CREDITS = {
  tee: '3D shirt: "Tshirt" by khalilchahi99 (sketchfab.com/3d-models/tshirt-a88d6e25d67c4b0c91b9ea013e679870), CC BY 4.0',
  hoodie:
    '3D hoodie: "Apricot printed hooded casual Hoodie" by Style3D CG (sketchfab.com/3d-models/apricot-printed-hooded-casual-hoodie-211f12b2949346e9ab24a20bf15528c8), CC BY 4.0'
};

// The bio's own words, so a post and the profile it sits on say the same thing. They close a product Reel's
// caption and a feed post's, as they did in nearly every one Aaron rewrote by hand: only the first line shows over a Reel, and the same first
// line on every post said nothing about any of them.
const TAGLINE = 'Hit Generate. Get art. Wear it.';

const PLURAL = new Set([693, 784, 604]);
const spoken = id => {
  const name = PRODUCT_SHORT_NAMES[id]?.toLowerCase();
  return name && (PLURAL.has(id) ? name : `a ${name}`);
};

// The first line says what a stranger is looking at, in words people search for; then the piece by name.
/** @param {{ seed?: string, title?: string | null, data?: any } | null} design @param {About} about */
export function captionFor(design, about) {
  const on = listOf([...new Set((about.products ?? []).map(spoken).filter(Boolean))]);
  const title = design?.title && !/^(untitled|studio design|shared design)$/i.test(design.title);
  const name = title ? plainName(design.title) : null;
  const lines = [];
  if (about.kind === 'explain') {
    lines.push('Tap to make generative art. Then wear it.', '');
    lines.push(
      'Change any color, swap the shapes, or just keep tapping. Making and saving art is free. You only pay if you want it printed.'
    );
  } else {
    if (about.kind === 'flight') lines.push('Flying through a piece of generative art.');
    else if (about.kind === 'feed') {
      const ways = [about.closeUp && 'up close', on && `on ${on}`].filter(Boolean).join(' and ');
      lines.push(`One piece of generative art${ways ? `, ${ways}` : ''}.`);
    } else lines.push(on ? `Generative art on ${on}.` : 'Generative art you can wear.');
    const more = [
      name && `This piece is called ${name}.`,
      about.kind === 'flight' && 'Make your own and you can fly through it too.',
      about.seedLast && 'Swipe to the end for the 8 characters that made it.'
    ].filter(Boolean);
    if (more.length) lines.push('', more.join(' '));
  }
  // Not after an explainer, whose first line already says it, nor a flight, which shows nothing to wear
  const tagline = about.kind === 'reel' || about.kind === 'feed';
  lines.push('', ...(tagline ? [TAGLINE] : []), 'chromaforge.app');
  const credit = about.kind === 'explain' && GARMENT_CREDITS[about.garment];
  if (credit) lines.push('', credit);
  return lines.join('\n');
}

export const tagLine = set => set.tags.map(t => `#${t}`).join(' ');

// Exactly what goes out: the caption (the ad's own until typed into) and the hashtag set.
// Shared by Copy caption and Post, so the two can never send different words.
/** @param {{ caption: string | null, tagSet: string | null }} post @param {About} about */
export const fullCaption = (post, design, about) =>
  `${(post.caption ?? captionFor(design, about)).trim()}\n\n${tagLine(tagSetFor(post, about))}`;
