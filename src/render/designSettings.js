// Studio-adjustable generation settings. A design's JSON is { generatorVersion, seed,
// colors, settings? } -- `settings` is optional and only ever stored when something is
// non-default, so every design saved before settings existed keeps its exact original
// meaning (absent settings == these defaults).
//
// The defaults are not arbitrary: each one reproduces the pre-settings generator behaviour
// EXACTLY, down to the same rng() draws (chance 0.4 is the old hardcoded `rng() >= 0.6`
// threshold; 3..12 is the old `3 + Math.round(rng() * 9)` vertex range; coherence 0 skips
// every new code path). That byte-identical-at-defaults property is why introducing
// settings did not require a GENERATOR_VERSION bump.
//
// This lives in its own module (not generateArtwork.js) because the Generate* classes need
// it too, and generateArtwork imports those -- putting it there would be a circular import.
import { TELESCOPES, STAR_STYLES, STAR_TUNING } from './starLayers';
import { NEBULA_SHAPES } from './nebulaShapes';
import { NEBULA_STYLES } from './nebulaStyles';
import { makeRng } from './prng';

// See scaleMin/scaleMax below; named so the tuning lives in one place.
const SCALE_MIN_DEFAULT = 0.3;
const SCALE_MAX_DEFAULT = 1;

export const DEFAULT_GEOMETRY_SETTINGS = {
  // Lattice vertex-count range (a "points" value of 6 makes hexagonal lattices). Equal
  // min/max pins the shape: min = max = 6 means every design gets a hexagon.
  pointsMin: 3,
  pointsMax: 12,
  // 0 = fully chaotic (unbounded size, random unrecognizable triangles, panels mostly
  // unfilled); 1 = a clean regular polygon, every lattice cell filled, sized per `size`
  // below.
  coherence: 0,
  // How large the coherent polygon is: 0 = fairly small (a third of the canvas's half-
  // dimension), 1 = a dramatic overflow well past the canvas edge. Only takes effect at
  // coherence > 0 -- see GenerateGeometricShape's shapeSize blend, which already
  // interpolates the coherent size in proportion to coherence, so this setting naturally
  // gains influence as coherence rises and has zero effect at coherence 0 (chaotic mode
  // has never had a size dial). Default 0.5 is deliberately the exact midpoint of
  // GenerateGeometricShape's ORIGINAL [0.15, 0.6] size-factor range (0 to 0.5 is still that
  // same line -- the high end was later extended further, size=1 now reaching 1.8, but
  // 0.5 stays the fixed boundary between the two so this default is untouched), reproducing
  // the original fixed 0.375 "12.5% margin, fits exactly" full-coherence look byte-for-byte.
  size: 0.5,
  // How large the CHAOTIC shapes tend to be -- the exact counterpart of `size` above, which
  // only ever governed the coherent lattice. 0.5 is today's behaviour exactly; higher values
  // make a design's shapes bigger on average AND make small ones rare, because the slider's
  // upper half both SKEWS the size draw's distribution and raises its ceiling.
  //
  // Added 2026-09-17 at Aaron's request ("the average geometry size fills the artwork and
  // smaller geometric shapes are much more rare", then "it can definitely go much larger"). The chaotic size draw was a flat
  // `rng() / 3` -- uniform, so the bottom of its range was exactly as likely as the top, and
  // a design that happened to draw low rendered as a small cluster marooned in the middle of
  // the canvas. That low tail is the whole complaint: measured over 400 seeds at the studio's
  // own 3840x2160, the per-design median shape spanned 1.81 short-edges at the 90th percentile
  // but only 0.43 at the 10th -- a 4x spread, entirely down to one uniform draw.
  //
  // It is deliberately a SEPARATE key from `size` rather than an extension of it, and that is
  // a correctness requirement, not tidiness: `size` is already stored on designs in the
  // gallery, so widening its meaning would re-render every one of those that carries a
  // non-default value at less than full coherence. A key that did not exist until now cannot
  // appear in any stored row, so every existing design resolves to the 0.5 default and is
  // byte-identical by construction -- which is the only way to make this change without
  // rewriting artwork customers have already saved (see check-render-regression.mjs).
  //
  // Consumes the SAME single rng() draw in the same position (the skew is arithmetic applied
  // to the value, not an extra draw), so no downstream layer shifts and no GENERATOR_VERSION
  // bump is needed -- same reasoning as `density` above. Verified by PNG hash across seeds
  // and sizes. Like `density` it is size-INDEPENDENT, so it cannot reintroduce the v7
  // mockup/print divergence.
  spread: 0.5,
  // What fraction of the generated chaotic shapes actually get drawn: 1 = all of them
  // (today's behaviour), lower = a sparser, brighter composition. Only affects the chaotic
  // triangles, not the coherent lattice cells (those are a complete figure -- slicing them
  // would leave a broken polygon; see the lattice path in GenerateGeometricShape).
  //
  // Added 2026-07-24 at Aaron's request, and it exists because of a genuinely useful
  // accident: before v7, keepCount was sliced by getCountScale(width, height), so SMALL
  // placements (a 3000x1800 t-shirt sleeve, countScale 0.807) silently dropped ~19% of the
  // shapes -- and that sparser version read dramatically brighter and more vivid than the
  // full-density front panel, because the shapes dropped are large translucent ones that
  // blend everything beneath them darker. v7 correctly removed that (density must not vary
  // by resolution, or a mockup lies about the print), which also removed the only way to
  // GET that look. This setting brings it back as a deliberate, size-INDEPENDENT choice:
  // every placement on a garment gets the same density, which is exactly what the v7 fix
  // guarantees and what the accident never could.
  //
  // Default 1 keeps output byte-identical to pre-density designs -- buildShape() already
  // runs shapeNum times unconditionally regardless of this value, so rng() consumption is
  // untouched and no GENERATOR_VERSION bump is needed (same reasoning as the original
  // settings block; verified by PNG hash across several seeds and sizes).
  density: 1,
  // Whether the star field composites ABOVE the geometry layer instead of below it.
  // false (default) keeps the original order: background -> radial field -> stars ->
  // geometry -> overlay. true swaps the middle pair only; the overlay stays on top either
  // way.
  //
  // Added 2026-08-18 at Aaron's request. The default order looks right while the geometry
  // is small, but a large or high-coherence figure covers most of the canvas -- the lattice
  // at coherence 1 is a near-complete fill of overlapping cells, not a sparse scatter -- so
  // the stars underneath are lost entirely. That is worst when the layer's own blend
  // (config.thirdBlend, still a uniform pick from all eight modes) happens to be a
  // darkening one, which is exactly the failure starBlendMode was introduced to fix for the
  // star layer itself and has never been applied to the layer sitting on top of it.
  //
  // Purely a compositing order, consumed by renderArtwork -- it consumes ZERO rng() and
  // touches no layer generation, so every layer's geometry, colours and blend modes are
  // byte-identical either way and default false is byte-identical to pre-setting output.
  // Hence no GENERATOR_VERSION bump. Unlike mirrorX/legSymmetry (render context, per-order)
  // this IS part of a design's identity: it changes how the design itself reads, so it is
  // persisted and compared by isSameDesign.
  starsOnTop: false,
  // Whether the nebula (render/nebula.js) takes the STAR FIELD's gradient, so gas and stars read
  // as one, instead of its own gradient plus colour pools. false (own colours) is the default:
  // Aaron, 2026-10-19 -- own colours + pools is what "really makes everything pop", but linking
  // them is a real look worth choosing, so it is the user's call rather than a per-seed roll.
  // Lives under geometry for the same pragmatic reason as starsOnTop (compactSettings and
  // isSameSettings iterate this block). Consumes no shared rng(); it is part of a design's
  // identity, persisted only when true. An absent key on every stored design reads as own
  // colours, which is intended -- v15 gave every design its nebula at once.
  nebulaLinked: false,
  // Which generator builds the layer. 'classic' (every design saved before 2026-11-20, and
  // anything that does not say) is the original chaotic/coherence generator, untouched;
  // 'lattice' is the rebuild (see GenerateGeometricShape.buildLattice) that the studio makes
  // new work with. The four keys after it only mean anything to 'lattice' -- there, pointsMin/
  // pointsMax are its Sides, density its Shapes and coherence its Symmetry, while size and
  // spread are classic-only.
  model: 'classic',
  // Lattice: how many rings deep the figure is (a range, like Sides).
  ringsMin: 3,
  ringsMax: 5,
  // Lattice: how far the figure reaches, as a RANGE each design draws its own size from
  // (weighted toward scaleMax, see buildLattice). 0 = the figure's radius is half the canvas's
  // short half, 1 = four times it. Defaults to the large end (Aaron, 2026-11-20: "prefer
  // large, with about 50% going beyond the edges to cover the entire artwork").
  scaleMin: SCALE_MIN_DEFAULT,
  scaleMax: SCALE_MAX_DEFAULT,
  // Lattice: 'lattice' (the ring lattice), 'mosaic' (an isometric triangle grid filled in
  // clusters), 'flower' (Flower of Life petals) or 'golden' (a golden spiral) -- see
  // GenerateGeometricShape's build* methods. Sides and Rings mean nothing to the last three.
  // Flower and Golden draw curves (render/shapePath.js). The studio's selector also offers
  // 'random', which is never a style of its own: see resolveGeometryStyle.
  style: 'lattice',
  // Mosaic and Flower: extra six-fold clusters out past the figure from Symmetry 0.5 up (see
  // GenerateGeometricShape's OUTER RING). Part of a design's identity. Off here so every stored
  // design keeps its figure; new studio work gets it on (STUDIO_DEFAULT_GEOMETRY_OUTER_RING).
  outerRing: false,
  // Flower: build it as a BLOOM (GenerateGeometricShape.buildBloom, 2026-12-01) -- one body of
  // petals grown from the centre through a symmetry group, with a half-size bloom in its heart --
  // instead of the original scattered rosettes. Part of a design's identity. Off here so every
  // stored Flower design keeps its figure; new studio work gets it on
  // (STUDIO_DEFAULT_GEOMETRY_BLOOM). Means nothing to the other styles.
  bloom: false,
  // Flower: 'clear' is the same circles with one panel in every spot (Canvas/flowerFigure.js, 2026-12-29);
  // 'layered' is what every Flower saved before then has, bloom or not. Part of a design's identity. All new
  // work is 'clear' (forNewWork). Means nothing to the other styles.
  petals: 'layered',
  // Mosaic: 'balanced' is the best balanced of several of its layouts (buildBalancedMosaic, 2026-12-29); 'original' is what every Mosaic saved before then has.
  // Works as `petals` does, and means nothing to the other styles.
  mosaic: 'original',
  // How Mosaic, Flower and Golden lie on the piece: 'any' is one of all eight blend modes; 'dealt' is solid or
  // subtle, by the seed, which new work had for a few hours on 2026-12-29 and what was saved then keeps (generateArtwork).
  lay: 'any',
  // How the piece uses its colors (2026-12-29). 'palette': every layer keeps to them. 'wild': three colors at random for
  // every shape, the other layers keep to them. 'chaos': no layer does, each finding its own, as pieces made with no
  // colors stated had until v2; the piece's colors stay on file, unused.
  // No shape or star moves between them. Generate does what it is set to; only Shuffle deals it (shuffleDesign).
  coloring: 'palette',
  // Set by a reroll of a chaos piece's colors: what its random colors are dealt from. Kept when it turns wild, so its
  // shapes keep theirs.
  colorSeed: '',
  // Lattice: what Symmetry builds toward (Canvas/latticeModes.js, 2026-12-27) -- 'crystal', 'sails',
  // 'kaleidoscope', or 'original', the web of panels every Lattice saved before then has. Part of a
  // design's identity. The studio's 'random' is resolved per seed, like Style (resolveGeometryStyle).
  // Means nothing to the other styles.
  symmetryMode: 'original',
  // The FINISH (2026-12-08): a last gradient pass over the whole piece, built from the design's own
  // palette -- see FINISHES below and generateArtwork's finish block, which replaced the old
  // overlay layer. 'legacy' is what every design saved before it means: its finish follows the old
  // overlay roll (only a design that rolled an overlay has one, so every design without one is
  // byte-identical), with the kind picked from the seed. New work states a concrete finish,
  // 'none' included; the studio's 'random' is resolved per seed like Style (resolveGeometryStyle).
  finish: 'legacy',
  // LAYERED STARS (PROTOTYPE, 2026-12-10, render/starLayers.js): which telescope's stars the piece
  // has -- 'hubble', 'webb' or 'roman' -- and how they are drawn, 'photo' or one of the stylised
  // sets. Drawing only: consumes no rng(). Part of a design's identity. The studio's 'random' is
  // resolved per seed, like Style (resolveGeometryStyle).
  // 'hubble' is also what a design that does not say means (2026-12-11, Aaron, having compared
  // saved designs both ways: "no need to preserve old designs with classic"). Every design saved
  // before the layered stars draws Hubble stars now; a stored 'classic' is read as 'hubble' by
  // getGeometrySettings, so nothing anywhere draws the old star any more.
  starType: 'hubble',
  starStyle: 'photo',
  // On Auto colours, more than one hue of star on most pieces (GenerateStarField's colourfulStops).
  // False is what every design saved before it means; all new work has it (there is no control).
  // Part of a design's identity; draws from its own stream, so nothing else moves.
  starColors: false,
  // Lines joining neighbouring stars (drawStarLinks).
  starLinks: false,
  // How the layered stars are drawn (render/starLayers.js): what STAR_TUNING holds, as a design's
  // own settings. Drawing only, and they mean nothing to the classic star.
  starLength: STAR_TUNING.length,
  starDetail: STAR_TUNING.detail,
  starRipple: STAR_TUNING.ripple,
  starEffects: STAR_TUNING.extras,
  starFade: STAR_TUNING.fade,
  starLines: STAR_TUNING.links,
  starRound: false,
  // How many stars, how large, and how much of the fine dust, against what the seed deals (2026-12-26).
  // 1 is the seed's own, so a piece saved before these existed is unchanged.
  starAmount: 1,
  starSize: 1,
  starDust: 1,
  starCluster: 0, // how many of them are gathered into a few groups
  // A seed for one layer alone, from a reroll in the studio (2026-12-26). Empty is the piece's own.
  shapeSeed: '',
  starSeed: '',
  nebulaSeed: '',
  // How much nebula: 'auto' is what the seed rolls, anything else one of nebula.js's tiers.
  nebulaAmount: 'auto',
  // The rest of the nebula (2026-12-10): over the geometry instead of behind it, where the gas goes
  // and how big its clouds are (nebulaShapes.js), how it is drawn (nebulaStyles.js), and its edges,
  // -1 softest to 1 sharpest. Drawing only. Shape and style may be 'random' in the studio, resolved
  // per seed (resolveGeometryStyle). The 3D flight draws the styles into its own volume
  // (animation3d/nebula3dForms.js).
  nebulaFront: false,
  nebulaShape: 'cloud',
  nebulaStyle: 'photo',
  nebulaSize: 1,
  nebulaEdges: 0
  // A `frontOnly` field used to live here (whether the geometry layer was suppressed on
  // non-front merch placements) but was removed 2026-07 -- baking that choice into the
  // saved design meant it was permanent for every product the design was ever printed on.
  // It's now a per-order choice instead: ProductPage.jsx's placement checkboxes, threaded
  // through as `includeGeometry` render context (see generateArtwork's renderContext
  // param) rather than a design setting. Old saved designs may still carry a stray
  // `settings.geometry.frontOnly` key; it's simply never read anymore.
};

// `geometry.chance` is deliberately NOT in the block above, because it is not a property of
// the artwork at all -- it is the odds of a coin flip, and it reads differently depending on
// which direction it is travelling.
//
// Going IN to generateArtwork it is a PROBABILITY: the odds the geometry layer appears, which
// is what the studio's slider sets. Coming back OUT on a generated design it is a resolved
// FACT -- exactly 1 (this design has geometry) or 0 (it does not) -- because the coin has been
// flipped and a design that already exists cannot un-flip it. Odds are never persisted.
//
// Hence two separate constants, neither of them a "default" for the block above:

// What an ABSENT chance means, and nothing else. It reproduces the original hardcoded
// `rng() >= 0.6` for a design blob that predates the resolved-fact change -- an old share
// link, an order's audit copy in order_items.design_data, a stale localStorage entry. Every
// row in the designs table states its own `present` instead (scripts/backfill-geometry-
// presence.mjs), so nothing in the gallery depends on this any more.
// It is a compatibility constant, not a tunable: changing it re-rolls the coin for every
// legacy blob still in circulation, which is exactly the class of change
// check-render-regression.mjs exists to block.
export const LEGACY_GEOMETRY_CHANCE = 0.4;

// The odds the studio's slider starts a fresh session (or a RESET) on. Free to move: a
// generated design records `present`, never the odds, so changing this cannot reach anything
// already made.
//
// 0.9 rather than the historical 0.4 (Aaron, 2026-08-26 raised it to 0.7, 2026-09-17 to 0.9):
// the geometry layer is the most distinctive thing the generator does, and below this a
// noticeable share of fresh generates still arrived without it. 1 since 2026-12-26
// (Aaron): a piece without shapes is mostly stripes, and almost none were ever saved. The studio's
// "Pieces with shapes" still turns it down. Browsers that remembered the old default are moved up
// once: see sanitizeGeometry in lib/studioPrefs.js.
export const STUDIO_DEFAULT_GEOMETRY_CHANCE = 1;

// The chaotic-shape size the studio's slider starts a fresh session (or a RESET) on. Free to
// move for exactly the same reason the chance default is: a stored design carries its own
// `spread`, and one saved before the key existed resolves to DEFAULT_GEOMETRY_SETTINGS.spread
// (0.5, today's behaviour), so nothing already made can be reached from here.
//
// 0.7 rather than the 0.5 that reproduces the original generator: picked from rendered sheets
// of real seeds rather than from the arithmetic, and deliberately well short of the ceiling,
// which the upper half of the slider now raises steeply (see GenerateGeometricShape's
// SPREAD_MAX_GAIN).
//
// It was 0.85 for a few hours, against a slider whose top end only SKEWED the old range. Once
// the ceiling was raised (Aaron, 2026-09-17: "it can definitely go much larger") the same
// number meant something much bigger, so the default was re-picked against the new curve
// rather than left to drift up with it. 0.7 lands on exactly the figure the original request
// was measured by -- 3.8% of designs whose typical shape covers less than half the canvas's
// short edge, against 18.5% for the original generator -- while the median such shape spans
// 1.69 short edges. ~0.6 reproduces the pre-ceiling default's own look if it is ever wanted
// back.
export const STUDIO_DEFAULT_GEOMETRY_SPREAD = 0.7;

// Whether the studio starts a fresh session (or a RESET) with the stars composited ON TOP of
// the geometry layer. True since 2026-09-17, and it is the direct consequence of the Spread
// default above: STUDIO_DEFAULT_GEOMETRY_SPREAD makes a typical fresh design's shapes span
// well over a whole short edge, and a figure that large is exactly the case the starsOnTop
// toggle was added for in the first place (see DEFAULT_GEOMETRY_SETTINGS.starsOnTop -- "a
// large or high-coherence figure covers most of the canvas, so the stars underneath are lost
// entirely"). Raising Spread without this would have made the star field invisible on most
// new work, which is the opposite of what v10's whole contrast rework was for.
//
// This is a STUDIO default, NOT a change to DEFAULT_GEOMETRY_SETTINGS.starsOnTop, and the
// distinction is a correctness requirement rather than a matter of taste. starsOnTop is part
// of a design's IDENTITY -- persisted, compared by isSameDesign -- so an absent key on a
// stored row resolves through the DNA default, and flipping THAT would re-composite every
// design already in the gallery. A studio default cannot reach anything already made, the
// same property that makes `chance` and `spread` free to move.
//
// Deliberately not derived from the live Spread value at generate time, which is the tempting
// version: the panel's settings are the input to the NEXT generate, so a toggle that moved
// itself would both surprise the user and make the studio's state depend on its own output.
// It is an ordinary default that a single click undoes.
export const STUDIO_DEFAULT_GEOMETRY_STARS_ON_TOP = true;

// What a surface making NEW work starts from: the DNA defaults plus the studio's odds. Read
// by StudioContext's first design of a session, DisplayCanvas's panel when nothing is stored,
// and RESET. Every path that reproduces a STORED design resolves through
// getGeometrySettings instead.
// New work is made with the lattice model; see DEFAULT_GEOMETRY_SETTINGS.model.
export const STUDIO_DEFAULT_GEOMETRY_MODEL = 'lattice';
// New work gets Mosaic's outer ring; stored designs, which never state it, keep the DNA default.
// Like starsOnTop, test it for `undefined`, never for falsiness.
export const STUDIO_DEFAULT_GEOMETRY_OUTER_RING = true;
// New Flower work is a bloom; stored Flower designs, which never state it, keep the original.
// Test it for `undefined`, never for falsiness (as outerRing).
export const STUDIO_DEFAULT_GEOMETRY_BLOOM = true;
// There is no control for it: new Flowers are clear, whatever piece the settings came from (forNewWork).
export const STUDIO_DEFAULT_PETALS = 'clear';
export const STUDIO_DEFAULT_MOSAIC = 'balanced'; // the same
export const STUDIO_DEFAULT_LAY = 'any'; // the same

// New work picks its Style and its Finish per design (2026-12-08, Aaron: "a lot of people are
// probably never going to touch the studio, and it would be nice for people to get those options").
export const STUDIO_DEFAULT_GEOMETRY_STYLE = 'random';
export const STUDIO_DEFAULT_GEOMETRY_FINISH = 'random';
// New work is loose: every style starts at Symmetry 0 (2026-12-28, Aaron; for a day Lattice's was dealt). The
// mode is still picked per design, and shows as soon as someone raises Symmetry.
export const STUDIO_DEFAULT_SYMMETRY_MODE = 'random';
/** @type {any} a number, or 'random' (what picking a mode by hand at 0 sets: see dealSymmetry) */
export const STUDIO_DEFAULT_SYMMETRY = 0;
// New work has the layered stars (2026-12-10, Aaron: "I don't think we need to hold on to classic").
// Since 2026-12-11 every stored design has them too (DEFAULT_GEOMETRY_SETTINGS.starType).
export const STUDIO_DEFAULT_STAR_TYPE = 'hubble';

export const STUDIO_DEFAULT_GEOMETRY_SETTINGS = {
  ...DEFAULT_GEOMETRY_SETTINGS,
  style: STUDIO_DEFAULT_GEOMETRY_STYLE,
  finish: STUDIO_DEFAULT_GEOMETRY_FINISH,
  starType: STUDIO_DEFAULT_STAR_TYPE,
  starColors: true,
  model: STUDIO_DEFAULT_GEOMETRY_MODEL,
  chance: STUDIO_DEFAULT_GEOMETRY_CHANCE,
  spread: STUDIO_DEFAULT_GEOMETRY_SPREAD,
  starsOnTop: STUDIO_DEFAULT_GEOMETRY_STARS_ON_TOP,
  outerRing: STUDIO_DEFAULT_GEOMETRY_OUTER_RING,
  bloom: STUDIO_DEFAULT_GEOMETRY_BLOOM,
  petals: STUDIO_DEFAULT_PETALS,
  mosaic: STUDIO_DEFAULT_MOSAIC,
  lay: STUDIO_DEFAULT_LAY,
  symmetryMode: STUDIO_DEFAULT_SYMMETRY_MODE,
  coherence: STUDIO_DEFAULT_SYMMETRY
};

// The geometry styles a design can have, in the studio selector's order.
export const GEOMETRY_STYLES = ['lattice', 'mosaic', 'flower', 'golden'];

// How often Random lands on each (2026-12-08). Lattice is the core look and the most likely single
// style; the other three still turn up within a few Generates for someone who never opens the
// studio (Aaron: "I don't like the idea of people that don't ever go into the studio, never seeing
// it"). It was an even 25% each until Random became the studio default. Changing these reaches
// nothing stored: a saved design always states its own style. Mosaic went from 0.2 to even with
// Lattice on 2026-12-26, being what gets saved most; it must never pass Lattice, the original (Aaron).
export const GEOMETRY_STYLE_WEIGHTS = { lattice: 0.3, mosaic: 0.3, flower: 0.2, golden: 0.2 };

// Which style, from a variate in [0, 1).
export function pickStyle(u) {
  let acc = 0;
  for (const style of GEOMETRY_STYLES) {
    acc += GEOMETRY_STYLE_WEIGHTS[style];
    if (u < acc) return style;
  }
  return GEOMETRY_STYLES[0];
}

// Lattice's symmetry modes, in the selector's order, and how often Random lands on each. The original is
// never dealt: it is there for the pieces that have it (see latticeModes.js for how these were picked).
export const SYMMETRY_MODES = ['crystal', 'sails', 'kaleidoscope', 'original'];
export const SYMMETRY_MODE_WEIGHTS = { crystal: 0.4, sails: 0.4, kaleidoscope: 0.2, original: 0 };
// Where Symmetry lands when a mode is picked by hand at 0: whoever picks Crystal wants to see one.
export const DEALT_SYMMETRY = [0.7, 1];

/** What a design's shapes are called: the style, or the mode of a Lattice whose symmetry shows. */
export function figureOf({ style, coherence, symmetryMode }) {
  return style === 'lattice' && coherence > 0 && symmetryMode !== 'original' ? symmetryMode : style;
}

function pickMode(u) {
  let acc = 0;
  for (const mode of SYMMETRY_MODES) {
    acc += SYMMETRY_MODE_WEIGHTS[mode];
    if (u < acc) return mode;
  }
  return SYMMETRY_MODES[0];
}

function dealSymmetry(seed, { style, model }) {
  if (style !== 'lattice' || model !== 'lattice') return 0;
  const r = makeRng(`${seed}-symmetry`);
  const [lo, hi] = DEALT_SYMMETRY;
  return Math.round((lo + (hi - lo) * r()) * 100) / 100;
}

const pickOne = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];

// The selector's "Random" (2026-11-20): the style is picked per design, from the design's own
// seed. It is a choice about making NEW work, like `chance`, never a style a design has --
// generateArtwork (and the 3D flight) resolve it before anything is built, so a generated
// design always STATES its concrete style, and that is what gets saved. Two things follow:
//   - The pick comes from its own stream (`${seed}-style`), so it moves no shared rng() draw,
//     and it is a pure function of the seed: a slider release on the same seed keeps the style,
//     and a mockup and its print agree.
//   - A stored design never says 'random', so adding a style to GEOMETRY_STYLES (which re-deals
//     every seed's pick) cannot reach anything already made. Should a stray 'random' ever be
//     stored, it still renders deterministically.
//
// It resolves the Finish's 'random' the same way, for the same reasons (its own `${seed}-finish`
// stream, never stored). Every caller that needs one resolved needs both, so it is one function.
export function resolveGeometryStyle(seed, settings) {
  const g = settings?.geometry;
  if (
    ![g?.style, g?.symmetryMode, g?.coherence, g?.finish, g?.starType, g?.starStyle, g?.nebulaShape, g?.nebulaStyle].includes('random')
  )
    return settings;
  const geometry = { ...g };
  if (g.style === 'random') geometry.style = pickStyle(makeRng(`${seed}-style`)());
  if (g.coherence === 'random') geometry.coherence = dealSymmetry(seed, geometry);
  if (g.symmetryMode === 'random') geometry.symmetryMode = pickMode(makeRng(`${seed}-symmetry-mode`)());
  if (g.finish === 'random') geometry.finish = randomFinish(seed);
  if (g.starType === 'random') geometry.starType = pickOne(TELESCOPES, makeRng(`${seed}-star-type`)());
  if (g.starStyle === 'random') geometry.starStyle = pickOne(STAR_STYLES, makeRng(`${seed}-star-style`)());
  if (g.nebulaShape === 'random') geometry.nebulaShape = pickOne(NEBULA_SHAPES, makeRng(`${seed}-nebula-shape-pick`)());
  if (g.nebulaStyle === 'random') geometry.nebulaStyle = pickOne(NEBULA_STYLES, makeRng(`${seed}-nebula-style-pick`)());
  return { ...settings, geometry };
}

// ── Finishes ──────────────────────────────────────────────────────────────────────────────
// The kinds a design can be finished with, in the selector's order, and how often Random (and a
// legacy overlay) lands on each. Chosen by Aaron from rendered comparisons of every saved design
// with an overlay (2026-12-08); capped wash, sweep and complement were also tried and dropped as
// doing almost nothing (mean change 8-9/255 against 32 for partial recolour). Every kind is built
// from the design's OWN palette: recolouring a chosen palette with foreign colours was ruled out.
export const FINISHES = ['partial', 'tint', 'saturate', 'recolour'];
export const FINISH_WEIGHTS = { partial: 0.5, tint: 0.3, saturate: 0.1, recolour: 0.1 };
// How often Random finishes a design at all: the old overlay's 30%, so a finish stays a surprise.
export const RANDOM_FINISH_CHANCE = 0.3;

// Which finish, from a variate in [0, 1).
export function pickFinish(u) {
  let acc = 0;
  for (const kind of FINISHES) {
    acc += FINISH_WEIGHTS[kind];
    if (u < acc) return kind;
  }
  return FINISHES[0];
}

// Random's answer for this seed: 'none' most of the time, else a weighted pick.
export function randomFinish(seed) {
  const r = makeRng(`${seed}-finish`);
  if (r() >= RANDOM_FINISH_CHANCE) return 'none';
  return pickFinish(r());
}

// Resolve a design's stored `settings` (possibly missing/partial) to a full geometry
// settings object.
export function getGeometrySettings(settings) {
  const resolved = { ...DEFAULT_GEOMETRY_SETTINGS, chance: LEGACY_GEOMETRY_CHANCE };
  const stored = settings?.geometry;
  // A whitelist, not a spread, and that is load-bearing rather than fastidious. This object
  // becomes DisplayCanvas's slider state, and slider state is the input to the NEXT generate
  // -- so anything that rides through here on a loaded design silently governs every design
  // made after it. A spread carried `present` through exactly that way (caught in a real
  // browser): opening a saved design put its stated geometry into the panel, and every
  // Generate from then on inherited it instead of flipping its own coin. The fact belongs to
  // one design; only the knobs below belong to the studio. It also drops the stray legacy
  // `frontOnly` key some old rows still carry, which nothing has read since 2026-07.
  if (stored) {
    for (const key of Object.keys(resolved)) {
      if (stored[key] !== undefined) resolved[key] = stored[key];
    }
  }
  // The classic star is retired (see DEFAULT_GEOMETRY_SETTINGS.starType): a design that chose it
  // explicitly draws Hubble stars like every other.
  if (resolved.starType === 'classic') resolved.starType = 'hubble';
  return resolved;
}

// The same resolution for a surface that is about to make NEW work rather than reproduce
// stored work: an absent/partial block falls back to the studio defaults instead of the
// legacy ones. Never use this to render a stored design -- see the note above.
export function getStudioGeometrySettings(settings) {
  const resolved = getGeometrySettings(settings);
  // Same whitelist (it is built on the resolver above, deliberately, so the two cannot drift
  // and neither can carry a design's `present` into the panel), differing only in what an
  // absent chance means: the studio's odds for new work rather than the legacy value.
  if (settings?.geometry?.chance === undefined) resolved.chance = STUDIO_DEFAULT_GEOMETRY_CHANCE;
  // And the same for spread, for the same reason plus one specific to it being new: a
  // returning visitor's stored prefs were written before this key existed, so an absent value
  // there means "never chose one", not "chose the old generator's 0.5". Falling back to the
  // resolution default instead would pin every existing browser to the old small-shape look
  // permanently, which is the one outcome this change exists to avoid.
  if (settings?.geometry?.spread === undefined) resolved.spread = STUDIO_DEFAULT_GEOMETRY_SPREAD;
  // Same again for the layer order. Tested for `undefined` specifically, never for
  // falsiness: a user who has turned the toggle OFF has stored a real `false`, and that has
  // to survive -- coercing it would make the control impossible to switch off across a
  // reload. (studioPrefs' sanitiser carries the same distinction, for the same reason.)
  if (settings?.geometry?.starsOnTop === undefined)
    resolved.starsOnTop = STUDIO_DEFAULT_GEOMETRY_STARS_ON_TOP;
  // A visitor whose remembered settings predate the lattice model starts making new work with
  // it; only a stored 'classic' (someone who chose it) stays classic.
  if (settings?.geometry?.model === undefined) resolved.model = STUDIO_DEFAULT_GEOMETRY_MODEL;
  if (settings?.geometry?.outerRing === undefined) resolved.outerRing = STUDIO_DEFAULT_GEOMETRY_OUTER_RING;
  if (settings?.geometry?.bloom === undefined) resolved.bloom = STUDIO_DEFAULT_GEOMETRY_BLOOM;
  if (settings?.geometry?.style === undefined) resolved.style = STUDIO_DEFAULT_GEOMETRY_STYLE;
  if (settings?.geometry?.symmetryMode === undefined) resolved.symmetryMode = STUDIO_DEFAULT_SYMMETRY_MODE;
  if (settings?.geometry?.coherence === undefined) resolved.coherence = STUDIO_DEFAULT_SYMMETRY;
  // 'legacy' means "follow the old overlay roll", which only a stored design can mean; new work
  // starts on Random.
  const finish = settings?.geometry?.finish;
  if (finish === undefined || finish === 'legacy') resolved.finish = STUDIO_DEFAULT_GEOMETRY_FINISH;
  resolved.starColors = true;
  resolved.petals = STUDIO_DEFAULT_PETALS;
  resolved.mosaic = STUDIO_DEFAULT_MOSAIC;
  resolved.lay = STUDIO_DEFAULT_LAY;
  return resolved;
}

// The settings to make MORE work in the style of a design already on screen -- what the
// mini-generator's Generate and the remembered studio prefs both want. Its DNA (points,
// coherence, size, density, layer order) carries over as-is, but `chance` is deliberately
// NOT taken from the design: a design states its geometry through `present` and stores no
// odds at all, so the only sensible source for the next roll is the user's own setting (and
// `present` itself is stripped by the resolver above, so it cannot ride along). Those odds
// come from the
// generation-context field generateArtwork hands back (config.geometryChance), falling back
// to the studio default for anything that did not come from a generate -- a raw stored
// gallery row, say.
export function getGenerationSettings(config) {
  const { chance: _resolved, ...dna } = getGeometrySettings(config?.settings);
  return {
    geometry: {
      ...forNewWork(dna),
      // 'legacy' belongs to a stored design (the old overlay roll); new work finishes at random.
      finish: dna.finish === 'legacy' ? STUDIO_DEFAULT_GEOMETRY_FINISH : dna.finish,
      starColors: true,
      chance:
        typeof config?.geometryChance === 'number'
          ? config.geometryChance
          : STUDIO_DEFAULT_GEOMETRY_CHANCE
    }
  };
}

// Whether a design STATES that it has the geometry layer: true, false, or null for a design
// that states nothing and must therefore fall back to flipping the coin (see generateArtwork).
//
// Deliberately read straight off the raw settings rather than being folded into
// getGeometrySettings' resolved object, and that is a correctness requirement, not a style
// choice: that object becomes DisplayCanvas's slider state, and slider state is the input to
// the NEXT generate. A `present` riding along in there would force every subsequent design
// off the same panel to the same answer, which is the opposite of what this field is for.
// The fact belongs to a design; the odds belong to the studio.
export function getGeometryPresence(settings) {
  const stated = settings?.geometry?.present;
  if (typeof stated === 'boolean') return stated;
  // A legacy blob written before `present` existed still states the fact when its odds are
  // absolute: chance 1 could only ever mean "this design has geometry" (threshold 0, the draw
  // always passes) and 0 only "it does not". Reading them as statements rather than odds is
  // not a courtesy -- it renders identically either way, but it makes those designs immune to
  // a shift in the shared rng sequence immediately, and it lets isSameDesign recognise such a
  // row and its own regenerated form as the same design (they differ only in which field
  // carries the answer). Anything strictly between stays real odds and falls through to the
  // coin, because nothing else can be recovered from a probability.
  const chance = settings?.geometry?.chance;
  if (chance === 1) return true;
  if (chance === 0) return false;
  return null;
}

// Normalize `settings` for persistence: undefined when everything is at its default (so
// compact designs stay minimal and old-format designs stay old-format), otherwise the full
// resolved geometry block. Idempotent.
export function compactSettings(settings) {
  const geometry = getGeometrySettings(settings);
  const { chance, ...dna } = geometry;
  const dnaIsDefault = Object.keys(DEFAULT_GEOMETRY_SETTINGS).every(
    key => dna[key] === DEFAULT_GEOMETRY_SETTINGS[key]
  );
  const present = getGeometryPresence(settings);

  // A design that states its geometry stores THAT and nothing about odds -- `chance` is
  // dropped outright, because a probability has no meaning on a piece that already exists.
  // Every design generated by this bundle takes this branch (generateArtwork always states
  // the resolved outcome), so odds cannot reach storage at all.
  if (present !== null) return { geometry: { ...dna, present } };

  // Legacy blob: it states nothing, so its `chance` is still the only signal of how the coin
  // would fall and has to be preserved exactly. Dropped only when it is the absent-value,
  // where it carries no information and keeping it would just bloat an old-format design.
  if (chance === LEGACY_GEOMETRY_CHANCE) return dnaIsDefault ? undefined : { geometry: dna };
  return { geometry: { ...dna, chance } };
}

// Two settings objects mean the same design if they resolve to the same values.
export function isSameSettings(a, b) {
  const ga = getGeometrySettings(a);
  const gb = getGeometrySettings(b);
  // Presence first: it is the statement of fact, and two designs that disagree about whether
  // they have a geometry layer are different designs whatever else matches. `chance` is only
  // consulted for legacy blobs that state nothing, where it is still the deciding input.
  if (getGeometryPresence(a) !== getGeometryPresence(b)) return false;
  if (getGeometryPresence(a) === null && ga.chance !== gb.chance) return false;
  return Object.keys(DEFAULT_GEOMETRY_SETTINGS).every(key => ga[key] === gb[key]);
}

// Two designs are "the same" if they'd regenerate identical artwork -- same seed, same
// palette, same generation settings -- regardless of whether they're literally the same
// object in memory (a saved design is always a distinct compacted object from whatever full
// generateArtwork() output produced it). Lives here (not StudioContext.jsx, where it
// originated) because mixing a plain function export in with a file that also exports a
// React hook (useStudio) breaks Vite's Fast Refresh boundary for that file -- confirmed live
// via the dev server's "Could not Fast Refresh" HMR warning once both were exported
// together. This file already has no React exports, so it's a clean, correct home.
export function isSameDesign(a, b) {
  if (!a || !b || a.seed !== b.seed) return false;
  const ac = a.colors || [];
  const bc = b.colors || [];
  if (!(ac.length === bc.length && ac.every((c, i) => c === bc[i]))) return false;
  return isSameSettings(a.settings, b.settings);
}

// The nebula amounts the panel offers beside 'auto': nebula.js's AMOUNT_TIERS by name.
export const LAYER_SEEDS = ['shapeSeed', 'starSeed', 'nebulaSeed', 'colorSeed'];

// Settings for the next piece, from one on screen: a rerolled layer is that piece's alone, or every new
// piece would come with the same stars.
export function forNewWork(geometry) {
  const out = { ...geometry };
  for (const key of LAYER_SEEDS) out[key] = '';
  out.petals = STUDIO_DEFAULT_PETALS;
  out.mosaic = STUDIO_DEFAULT_MOSAIC;
  out.lay = STUDIO_DEFAULT_LAY;
  return out;
}

export const NEBULA_AMOUNTS = ['none', 'faint', 'medium', 'full'];

/** A design's star settings, as render/starLayers.js's tuning. */
export function starTuning(g) {
  return {
    ...STAR_TUNING,
    length: g.starLength,
    detail: g.starDetail,
    ripple: g.starRipple,
    extras: g.starEffects,
    fade: g.starFade,
    links: g.starLines
  };
}
