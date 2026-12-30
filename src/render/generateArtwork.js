// Pure generation orchestrator — no React, no DOM. Turns a seed + palette + target
// size into a fully-resolved (but not-yet-rasterised) composition config. Because it
// is a plain function of its arguments, it runs identically in the browser and in a
// Node/headless context (for server-side print rendering), and the same seed always
// produces the same config at a given size.

import tinycolor from 'tinycolor2';
import GenerateLinearGradient from '../components/Canvas/GenerateLinearGradient';
import GenerateLargeRadialField from '../components/Canvas/GenerateLargeRadialField';
import { getElementSizeScale } from './scale';
import GenerateStarField from '../components/Canvas/GenerateStarField';
import GenerateGeometricShape from '../components/Canvas/GenerateGeometricShape';
import { makeRng, randomPalette, randomSeed, expandMonochromePalette, meanLuminance, BRIGHT_BACKDROP } from './prng';
import {
  getGeometrySettings,
  getGeometryPresence,
  compactSettings,
  resolveGeometryStyle,
  starTuning,
  FINISHES,
  pickFinish
} from './designSettings';
import { generateFinish } from './finish';
import { generateNebula } from './nebula';

// Bump when the generation algorithm changes in a way that alters output for a given
// seed, so old designs can be detected and (re)rendered with matching behaviour.
//
// v3: made the generators ratio-aware -- sizes off min(width, height) instead of width
// alone, counts off canvas area instead of fixed constants (see render/scale.js). This
// changes output for every existing seed (the count changes shift how many rng() calls
// each generator makes, desyncing the whole sequence downstream) -- old v2 saved designs
// render differently now and will fail render-service's version check for printing until
// re-saved. Accepted deliberately, same as how pre-seed (v1) designs are already treated
// as best-effort-only, not a blocker -- nothing is live to real customers yet.
//
// v4: widened the xl/large star size ranges in GenerateStarField.js (Aaron's request --
// the big "star-large"-sprite tiers should be able to fill out with noticeably bigger
// stars). Same rng() draw count as before, just larger resulting sizes from the same
// draws, so it's a values-only change -- but that's still "alters output for a given
// seed," same standard v3 was bumped for. Old v3 designs render with the previous
// (smaller) star range until re-saved -- same accepted-not-blocking treatment as v2->v3.
//
// v5: replaced the ad hoc "no palette given" color fallback in GenerateLinearGradient.js
// (background/star-field-internal-bg/overlay) and GenerateLargeRadialField.js (radial
// glow blobs) with prng.js's new randomPalette -- the old logic had a 50% chance of
// picking a near-zero hue spread (colorDistance = rng()*50, no floor), which was the
// dominant cause of "fully random" designs occasionally rendering as flat/monochrome
// (Aaron's report). randomPalette guarantees real hue spread and healthy
// saturation/lightness instead. Different rng() draw count than the old branches, so
// this changes output for every existing `colors: []` design -- old v4 designs render
// with the previous palette logic until re-saved, same accepted-not-blocking treatment
// as prior bumps.
//
// v6: v5 always forced a wide hue spread, which fixed monochrome but also removed the
// possibility of a deliberately muted/close-to-monochrome look Aaron liked having
// available. randomPalette's spread is now redrawn per call (8-180 degrees, uniform) so
// the background/radial-field CAN roll close to monochrome again (never literally flat --
// 8 degree floor) -- but to keep the "never truly monochrome" guarantee, the star field's
// own internal gradient (see GenerateStarField.js -- it's a genuinely separate composited
// layer, not just tinted stars) is now always biased to the background's complementary
// hue at a wide spread, regardless of how muted the rest of the piece rolled. New rng()
// draws (the spread roll, the star hue-bias jitter) change output for every existing
// `colors: []` design -- old v5 designs render with the previous always-wide, unbiased
// logic until re-saved, same accepted-not-blocking treatment as prior bumps.
//
// v6 -> v7 (2026-07-20): GenerateGeometricShape.js's chaotic-shape keepCount no longer
// slices by getCountScale(width, height) -- found via a live customer order where the
// mockup preview (rendered client-side, capped at RENDER_CAP=2000) showed visibly fewer
// geometry shapes than the real print file at true printfile resolution, for the same
// seed. No new rng() draws (this only changes how much of the already-generated,
// size-independent shape list survives the slice), but it does change rendered PIXELS for
// any canvas whose countScale was < 1 -- confirmed this affects real print resolutions too,
// not just thumbnails/previews: the pillow (all sizes but 22x22), 257/261's sleeves, 274's
// pocket, and 744's crossbody bag all have printfiles small enough to be affected.
//
// IMPORTANT, and corrected 2026-07-24 (this comment previously claimed old designs "keep
// rendering with the old sliced-down geometry until re-saved" -- that is NOT true and never
// was): generateArtwork takes no version parameter and never branches on one. There is no
// code path anywhere that renders a previous generator version. A stored design is only
// { seed, colors, settings }; it is ALWAYS regenerated with whatever code is in the bundle,
// and this constant is stamped onto the result. So a bump changes how every existing design
// renders, immediately -- the stored generatorVersion is a record of what it was SAVED
// under, not a rendering instruction. Its one real consumer is render-service's mismatch
// check, which exists to catch a stale render-service DEPLOY (see
// compactDesign.js's withCurrentGeneratorVersion for why stored rows must be re-stamped
// before they reach it, and the live bug that rule fixed).
//
// v7 -> v8 (2026-07-29): getElementSizeScale's aspect term is CLAMPED at 1, so it can shrink
// elements but never enlarge them (see render/scale.js for the measurements and the real
// Printful mockups that drove it). Consumes no rng() -- element COUNTS are untouched, only
// sizes -- so a design's structure is identical and only two canvases in the entire
// catalogue move: the mesh shorts sheet and the bomber's "details" strip, the only two above
// 16:9. Everything at or below 16:9 already sat under the clamp, which includes the studio
// canvas, all three export ratios, every thumbnail, and every other product.
// NOTE, deliberately: this bump does NOT invalidate stored thumbnails, unlike v6 -> v7.
// Thumbnails render square (a 2000px density floor) and square is below the clamp, so they
// are byte-identical -- verified by hash before and after. No backfill run is needed.
// The same change also adds renderContext.sizeFrame, which is opt-in per product and cannot
// affect anything that does not pass it.
//
// v8 -> v9 (2026-07-29, same day): GenerateGeometricShape's chaotic-shape minimum size is a
// FRACTION of the element size scale instead of an absolute `150 +` pixel constant. An
// absolute term in an otherwise resolution-relative formula made a design's composition
// depend on the pixel size it was rendered at, which broke the core guarantee that a mockup
// and its print are the same piece: previews render through capMockupRenderSize while print
// files render at true printfile dimensions, so previews showed systematically LARGER shapes
// than the print. Worst on the mesh shorts (11250px sheet capped to 2000px, a 5.6x ratio, the
// largest in the catalogue): the first shape spanned 37.6% of the sheet in the preview vs
// 22.9% in the print, +65%. Found by Aaron holding a Printful order preview (rendered from the
// real print file) next to the live product page and noticing the same elements "zoomed in".
// Consumes the SAME single rng() draw, so element counts, structure and every downstream
// layer are untouched -- only chaotic-shape sizes move. 150/2160 reproduces the old value
// exactly at the studio's default 3840x2160, so the canvas designs are made on is unchanged;
// every other render size is what shifts. See GenerateGeometricShape for the full note.
// Byte-identical where it should be, verified by PNG hash across 3 designs x 8 canvases:
// the studio's own 3840x2160 AND the 2160x3840 export (also reference aspect, also min 2160)
// are untouched; the square export, thumbnails, and every printfile move. A FULL-COHERENCE
// design is untouched everywhere -- at coherence 1 shapeSize collapses to exactly coherentSize,
// so chaoticSize's weight is 0 and this cannot reach it.
// NOTE: this bump DOES invalidate stored thumbnails (unlike v7 -> v8). Thumbnails render at a
// 2000px density floor, whose size scale is nowhere near the reference's 2160, so their
// chaotic shapes genuinely change size.
// Run the backfill with NO --generator-version filter:
//   node render-service/backfill-thumbnails.mjs      (37 rows as of this bump)
// The flag is the right tool when a bump only affects designs SAVED under one version (v6->v7
// was like that). This one affects every stored design regardless, because nothing ever renders
// a previous version -- every row is re-rendered by current code. And since the backfill is
// read-only on the `designs` table, a row's stored version never advances, so filtering by it
// would keep re-selecting the same subset and miss the rest.
// v9 -> v10 (2026-08-02): the star field was reworked so the stars actually contrast with what
// is under them (Aaron: they "fade into the background too much and never really pop except
// every now and then"). Three separate causes -- blend, colour, count/size -- fixed together;
// see CLAUDE.md's "Star field contrast" bullet and the comments on starBlendMode below,
// prng.js's contrastPalette/meanLuminance, and GenerateStarField's size skew for the full
// reasoning, including the three things that were reasoned wrong first (chroma not lightness,
// perceived luminance not HSL lightness, and why screen/hard-light are excluded).
// New rng() draws and a different draw count shift the whole downstream sequence
// (geometryChance, overlayChance, ...), so this changes output for EVERY seed -- same as
// v3/v5/v6.
// Operationally this bump needs BOTH follow-ups, unlike v8:
//   - redeploy render-service (flyctl deploy --config render-service/fly.toml, from the repo
//     root) or every Buy Now fails the generatorVersion mismatch check;
//   - re-run the thumbnail backfill with NO --generator-version filter
//     (node render-service/backfill-thumbnails.mjs), since this alters every stored design
//     regardless of what version it was saved under -- same reasoning as v9.
// v10 -> v11 (2026-08-20): the large stars' diffraction spikes (Aaron: they "lose their
// diffraction spikes quite a lot sometimes... it's odd because sometimes smaller ones will
// have them and larger ones will lose them"), plus a reworked fine-star field.
// The xl/large tiers no longer scale star-sprite-large.png down -- render/starSprite.js draws
// the star as vector paths at its real pixel size, with the arm width floored just above a
// device pixel and every element's alpha authored rather than baked in. That closes a REAL
// mockup-vs-print divergence: the raster's arm was 0.62% of the sprite, so at the median
// drawn size of 58px it covered a third of a pixel, and the two canvas engines disagreed
// about how much survived -- Chromium kept a weak line while @napi-rs/canvas (which Fly runs)
// erased it entirely below ~140px. Measured at 100px: alpha 47 in the browser against 3 on
// Fly. Now within 0.7-11.3% at every size, with a real arm in both.
// The fine speck layer gains a wider size ceiling (sizeScale/500 -> /300) and takes its scale
// from a value-noise field instead of a flat draw, so it clusters into knots and voids the way
// the 3D tunnel clusters its stars. It consumes EXACTLY the same three rng() draws per speck,
// in the same order, with the same value in the same role -- the size draw is simply held
// until x and y are known so the field can be sampled at the speck's own position.
// So the shared sequence is untouched and composition is unchanged: verified against all 74
// stored designs x 3 sizes via check-render-regression.mjs -- 74 unchanged, 0 changed, 0
// geometry lost or gained, star field changed on 74 (intended, --allow-stars).
// It bumps anyway because output for a given seed genuinely moves, and because the bump is
// what forces the render-service redeploy below -- without it, a browser on new code and a Fly
// machine on old code would silently disagree about star sizes, which is the exact class of
// failure the mismatch check exists to catch.
// Operationally this bump needs BOTH follow-ups, same as v9 and v10:
//   - redeploy render-service (flyctl deploy --config render-service/fly.toml, from the repo
//     root) or every Buy Now fails the generatorVersion mismatch check;
//   - re-run the thumbnail backfill with NO --generator-version filter
//     (node render-service/backfill-thumbnails.mjs), since this alters the star field of every
//     stored design regardless of what version it was saved under.
// v11 -> v12 (2026-08-20, same day): star SHAPE revisions after Aaron reviewed v11 live, plus
// the small four-point star becoming procedural too. No change to generation -- every one of
// these is a drawing change, consuming no rng() and touching no config, so
// check-render-regression.mjs reports 74 designs unchanged with 0 star fields changed. That
// clean result is NOT reassurance on its own here: that check compares generated configs, and
// this bump only changes how the stars are DRAWN, so it is blind to it by construction.
// The bump exists for the other reason a bump exists -- output for a given seed moves, and the
// version check is what stops a browser on new code rendering mockups against a Fly machine on
// old code. See CLAUDE.md's star-shape bullet for the four rounds of feedback and the three
// traps (edge hardness is not resolution; the fat rim was a coupling bug; a generated sprite
// must be flattened before it is blitted from, and its resolution must be a fixed constant).
// Operationally: redeploy render-service, and re-run backfill-thumbnails.mjs with NO
// --generator-version filter -- same as v9, v10 and v11.
// v12 -> v13 (2026-08-22): star shape tuning only, done by Aaron directly against real
// artwork -- glowR 0.62 -> 0.9, glowAlpha 0.2 -> 0.3, spikeHold 0.5 -> 0.2. The arms now hold
// full opacity over only the first fifth of their length and fade across the rest, with a
// wider and slightly stronger glow taking back the presence that removes. Same class of
// change as v12: purely how the star is DRAWN, consuming no rng() and touching no config, so
// check-render-regression.mjs reports every stored design unchanged and is blind to this by
// construction. The bump exists so a browser on new code cannot render mockups against a Fly
// machine on old code.
// Operationally: redeploy render-service, and re-run backfill-thumbnails.mjs with NO
// --generator-version filter -- same as v9 through v12. And pause the store for the window:
// the mismatch check is a strict equality, so EITHER deploy order fails live checkout until
// both sides match (see CLAUDE.md's operational-rule bullet).
//
// v14 (2026-09-17) -- THE COUNT SLICE IS GONE. GenerateStarField and GenerateLargeRadialField
// no longer keep a size-scaled subset of what they generate; every star and every radial blob
// survives at every canvas size. getCountScale is deleted (see render/scale.js, which keeps the
// full reasoning at the site).
// Why, in one line: a mockup renders through capMockupRenderSize and a print file renders at
// true printfile dimensions, so a density that varies with canvas size means THE PREVIEW A
// CUSTOMER APPROVES IS NOT THE GARMENT THEY RECEIVE. Measured before the change, t-shirt front,
// mockup render vs print file across all 101 stored designs: star counts differed on 101, radial
// blobs on 61. v7 removed exactly this from the geometry layer and stated the rule doing it --
// "density must never vary by resolution or a mockup lies about the print"; this finishes it.
// UNLIKE v11-v13 this is NOT a drawing-only change: it genuinely alters how every stored design
// composes below the reference resolution, and check-render-regression.mjs is EXPECTED to report
// that. Aaron's call, made explicitly ("i'm not worried about saving existing designs but I want
// to prevent this in the future"), from rendered comparisons of 12 real saved designs.
// What it does NOT move: both layers already generated their full fixed count and sliced
// afterwards, so rng() consumption is identical. Geometry presence, overlay presence and every
// blend roll are untouched -- a design cannot gain or lose its geometry layer from this.
// Operationally: redeploy render-service, re-run backfill-thumbnails.mjs with NO
// --generator-version filter, and pause the store for the window -- the mismatch check is a
// strict equality, so EITHER deploy order fails live checkout until both sides match.
//
// v15 (2026-10-19) -- THE NEBULA REPLACES THE RADIAL FIELD, on every design, old ones included
// (Aaron's call: he never liked the radial blobs). See render/nebula.js for the layer itself.
// config.nebulaConfig is computed from SIDE STREAMS only (`${seed}-nebula-*`), and the radial
// field is still GENERATED -- radialChance, firstBlend and every blob's draws -- and simply never
// drawn. Deleting it would remove draws upstream of geometryChance and re-roll every stored
// design's geometry coin, the 2026-08-02 incident. So geometry, stars, overlay and every blend roll
// are byte-identical; only the radial field's pixels are replaced by the nebula's.
// check-render-regression.mjs is EXPECTED to report the background change on every design that
// had a radial field or now gets a nebula; it must still report 0 geometry gained or lost.
// Operationally: redeploy render-service (it must have the CPU nebula), re-run
// backfill-thumbnails.mjs with NO --generator-version filter, and pause the store for the window
// -- the mismatch check is a strict equality, so EITHER deploy order fails live checkout.
//
// v16 (2026-12-08) -- THE OVERLAY BECOMES THE FINISH (render/finish.js). The overlay picked any
// blend at any opacity, and buried a friend's saved design under a 93% normal-blend copy of its own
// background. A finish is one of four palette-only treatments, each held to a safe strength, and a
// design states its own (settings.geometry.finish; the studio's Random picks per seed). Stored
// designs say nothing, which means 'legacy': a finish exactly where the old overlay rolled one (20
// of 244 saved designs on the day), so every other stored design is byte-identical. The bump is
// what lets render-service's mismatch check hold an order rather than print an overlay the mockup
// no longer showed. Operationally the v14/v15 sequence: pause the store, redeploy render-service,
// ship the frontend, re-run backfill-thumbnails.mjs (no filter needed for correctness, but only
// the overlay designs change).
export const GENERATOR_VERSION = 16;

const BLEND_MODES = [
  'screen',
  'overlay',
  'multiply',
  'hard-light',
  'lighten',
  'darken',
  'soft-light',
  'source-over'
];

// How Mosaic, Flower and Golden shapes lie on a piece saved with `settings.geometry.lay: 'dealt'`, which new work had
// for a few hours on 2026-12-29. Aaron rolled it back as too opaque: new work takes any of the eight modes again.
// The thinking then: any of the eight too often faded them out; always solid went too far (Aaron: "i did like when it was
// more subtle at times"). So this share is solid, and the rest take a mode that is soft but still shows on
// what is behind them: screen vanishes on a pale piece, multiply on a dark one, and soft-light on most;
// hard-light is as bold as solid.
const SOLID = 0.5;
const SUBTLE_ON_DARK = ['screen', 'lighten', 'overlay'];
const SUBTLE_ON_LIGHT = ['multiply', 'overlay'];

function randomBlendMode(rng) {
  return BLEND_MODES[Math.floor(rng() * BLEND_MODES.length)];
}

// The star field's own blend mode, biased so the stars actually survive being composited
// (Aaron, 2026-08-02: they "fade into the background too much and never really pop").
// It used to be a uniform pick from all eight BLEND_MODES, so a sizeable minority of designs
// (5 of a measured 16-seed sample) went down under a mode that erases the layer outright
// against the backdrop it landed on -- multiply/darken/soft-light/overlay. That alone was
// never the whole story, which is why cause 2 below matters just as much: a seed could roll
// 'screen' and STILL vanish, because the star colours matched the background's. Fixing only
// one of the two leaves the complaint standing. The direction follows the same
// measured background lightness contrastPalette uses, so the pair always agree: on a dark
// backdrop the stars are light and want a lightening mode; on a pale one they are deep and
// want a darkening one. 'source-over' is in both sets deliberately -- it draws the star's
// own colour untouched, which is the strongest contrast available.
//
// A minority of designs still take the fully unbiased pick, so the full range of looks is
// still reachable rather than every star field converging on one treatment. Exactly ONE
// rng() draw either way (the set is chosen from the same value), matching what the plain
// randomBlendMode call here consumed before.
// 'source-over' takes THREE of the four slots on purpose. It draws the star's own colour
// untouched, and it is the only mode that reliably preserves the saturation contrastPalette
// worked to put there -- every lightening mode risks washing a star toward white wherever the
// backdrop happens to be locally light, which is exactly the "near white and boring" result
// Aaron rejected. Measured on real renders: 'screen' and 'hard-light' blow a saturated
// mid-lightness star out to a white core outright, so neither appears here at all; 'lighten'
// holds its colour over a genuinely dark region and only drifts over a light one, so it keeps
// the single variety slot. Note the direction sets are chosen from the backdrop's MEAN
// luminance, while washing is driven by LOCAL luminance -- a gradient with a light corner can
// still wash there, which is the reason for weighting source-over this heavily rather than
// trusting the mode alone.
const STAR_BLEND_ON_DARK = ['source-over', 'source-over', 'source-over', 'lighten'];
const STAR_BLEND_ON_LIGHT = ['source-over', 'source-over', 'source-over', 'darken'];
const STAR_BLEND_BIAS = 0.9;

function starBlendMode(rng, backgroundLuminance) {
  const roll = rng();
  if (roll >= STAR_BLEND_BIAS) {
    // Remap the tail onto [0, 1) so the unbiased branch still spans every mode evenly.
    const t = (roll - STAR_BLEND_BIAS) / (1 - STAR_BLEND_BIAS);
    return BLEND_MODES[Math.min(BLEND_MODES.length - 1, Math.floor(t * BLEND_MODES.length))];
  }
  // Same exported threshold contrastPalette uses, imported rather than repeated -- if these
  // two ever disagreed, a design would get light stars under a darkening blend, or vice versa.
  const set = backgroundLuminance > BRIGHT_BACKDROP ? STAR_BLEND_ON_LIGHT : STAR_BLEND_ON_DARK;
  const t = roll / STAR_BLEND_BIAS;
  return set[Math.min(set.length - 1, Math.floor(t * set.length))];
}

// generateArtwork(seed, width, height, colorValues, settings, renderContext) -> composition
// config. The stored design is just { generatorVersion, seed, colors, settings? };
// everything else here is derived deterministically and can be regenerated at any
// (width, height). `settings` (see render/designSettings.js) is part of a design's identity
// the same way seed/colors are -- the same seed with different settings is a different
// design. At the default settings, output is byte-identical to the pre-settings generator
// (same rng() draws throughout), so absent-settings designs were unaffected and
// GENERATOR_VERSION did not bump for that change (it was 3 at the time; it is 7 now -- see
// the version history above the constant). Settings values must never vary rng() consumption BY SIZE
// (they're size-independent inputs, so they can't) -- see render/scale.js for why that
// matters. `renderContext` is deliberately NOT part of a design's identity/persistence --
// it's caller-supplied context about *this particular render*: includeGeometry, whether
// the geometry layer should appear at all on this specific placement -- see printful.js's
// renderAndUploadPrintFiles, the only caller that knows which merch placement is being
// rendered and which panels the customer chose at checkout via ProductPage.jsx's
// per-placement checkboxes; and geometryLayout ('single' | 'mirror', optional), the
// customer's choice for products whose front/back printfile is one flat canvas that gets
// physically cut into two garment legs (mesh shorts, joggers -- see
// GeometricShape.js/PRODUCT_MOCKUP_CONFIG's twoLegCanvas); and mirrorX (optional), which
// horizontally flips the finished raster so a garment's back panel continues its front's
// pattern across the side seams (see printful.js's mirrorPlacements). All three default to
// leaving existing behavior untouched so every other caller (studio canvas, thumbnails,
// share links) is unaffected.
export function generateArtwork(
  seed = randomSeed(),
  width,
  height,
  colorValues = [],
  settings = null,
  {
    includeGeometry = true,
    geometryLayout = null,
    mirrorX = false,
    sizeFrame = null,
    legSymmetry = false,
    geometryScale = 1,
    // Render context like the rest: the nebula field's area (render/nebula.js NEBULA_PIXELS_LITE)
    // for a decorative render. Consumes no rng(); null is the standard fixed area.
    nebulaPixels = null
  } = {}
) {
  const rng = makeRng(seed);
  // "Random" style becomes this seed's own style before anything reads the settings, so the
  // design built AND the settings it stores both name a real style (see resolveGeometryStyle).
  settings = resolveGeometryStyle(seed, settings);

  // A one-colour palette used to be special-cased inside three separate generators, each
  // improvising a random greyscale companion (see expandMonochromePalette for why that was
  // both wrong-looking and a hard crash on the print renderer). It's expanded ONCE here
  // instead, so every layer draws from the same derived set and the piece reads as one
  // coherent near-monochrome composition rather than each layer inventing its own companion.
  // Seeded off its OWN rng stream (`${seed}-palette`), not the main one, so this consumes
  // exactly zero draws from the sequence every other layer shares -- a multi-colour design
  // is byte-identical to before, and even a single-colour one keeps the same composition
  // structure it would have had, only recoloured. Same separate-stream discipline as
  // generateLabelMark.js.
  // NOTE the stored design keeps the customer's single colour (config.colors below) -- the
  // expansion is derived at render time, so it is not part of a design's identity and a
  // saved one-colour design stays a one-colour design.
  const paletteColors =
    colorValues.length === 1
      ? expandMonochromePalette(colorValues[0], makeRng(`${seed}-palette`))
      : colorValues;

  // Resolved once here rather than at the geometry block below, because config.starsOnTop
  // is needed while the config literal is built. Pure -- consumes no rng() -- so hoisting it
  // cannot shift the sequence.
  const geometry = getGeometrySettings(settings);

  const config = {
    generatorVersion: GENERATOR_VERSION,
    seed,
    width,
    height,
    // Pure render-time flag, consumed by renderArtwork -- see its comment. Consumes no
    // rng() and touches no layer generation, so a mirrored render is byte-for-byte the
    // same composition as its unmirrored twin, just flipped.
    mirrorX,
    // Same nature as mirrorX: a pure render-time raster operation consumed by renderArtwork,
    // consuming no rng() and touching no layer generation. Opt-in, so default output is
    // untouched and this needed no GENERATOR_VERSION bump.
    legSymmetry,
    // A design SETTING (see designSettings.js), not render context like the two above --
    // it is persisted and part of a design's identity. Sits on the config alongside them
    // because renderArtwork is the one place it takes effect: it swaps the star and
    // geometry layers' compositing order and nothing else. Consumes no rng().
    starsOnTop: geometry.starsOnTop,
    colors: colorValues.slice()
  };

  config.gradientBackgroundConfig = new GenerateLinearGradient(
    width,
    height,
    1,
    paletteColors.slice(),
    rng
  );

  // CHAOS (settings.geometry.coloring): every layer is still made with the piece's colors, so it takes the draws it
  // always did and nothing moves, then given colors of its own from streams of their own.
  const chaos = geometry.coloring === 'chaos' ? `${seed}-chaos-${geometry.colorSeed}` : null;
  if (chaos) config.gradientBackgroundConfig.colors = randomPalette(makeRng(`${chaos}-ground`), 3);

  // Pure: side streams only, so it moves nothing in the shared sequence (see the v15 note).
  config.nebulaConfig = generateNebula(chaos ? { ...config, colors: [] } : config, {
    linked: geometry.nebulaLinked,
    amount: geometry.nebulaAmount,
    shape: geometry.nebulaShape,
    style: geometry.nebulaStyle,
    size: geometry.nebulaSize,
    edges: geometry.nebulaEdges,
    seed: geometry.nebulaSeed
  });
  if (geometry.nebulaFront) config.nebulaFront = true;
  // Never for Contours: its lines follow the gas's fine detail, so a coarser field draws different
  // ones, and the shop's product photos (made this way) would show lines the print does not have.
  if (nebulaPixels && config.nebulaConfig.strength && config.nebulaConfig.style !== 'contours')
    config.nebulaConfig.pixels = nebulaPixels;

  // Still generated, never drawn (v15): the nebula took its slot, but these draws are upstream of
  // the geometry coin and must stay exactly where they are.
  let radialChance = rng();

  if (radialChance > 0.4) {
    config.firstBlend = randomBlendMode(rng);
    config.radialFieldConfig = new GenerateLargeRadialField(
      width,
      height,
      paletteColors.slice(),
      rng
    );
    // Never drawn here, but the 3D flight's first clouds
    if (chaos) {
      const own = makeRng(`${chaos}-clouds`);
      for (const blob of config.radialFieldConfig.radGradients)
        blob.colors = randomPalette(own, 2 + Math.round(own() * 3));
    }
  }

  // How bright the backdrop the star field lands on actually LOOKS (sRGB relative luminance,
  // not HSL lightness -- see meanLuminance for why that distinction is load-bearing). Pure arithmetic on
  // already-resolved colors -- no rng() draw, so it can't desync consumption. Both the star
  // blend mode and the star colours key off this ONE value so they can never disagree about
  // which direction "contrast" points. It measures the background gradient only; a radial
  // field may also sit between it and the stars, which shifts things locally but not enough
  // to flip the overall read.
  const backgroundLuminance = meanLuminance(config.gradientBackgroundConfig.colors);

  config.secondBlend = starBlendMode(rng, backgroundLuminance);

  // No rng() draw -- pure arithmetic on gradientBackgroundConfig's already-resolved
  // colors, so this can't desync consumption. Only meaningful with no user palette (see
  // GenerateStarField's own comment on why); a real user palette leaves this null and the
  // star field's internal gradient uses colorValues directly instead, unaffected.
  const backgroundHue =
    paletteColors.length === 0
      ? tinycolor(config.gradientBackgroundConfig.colors[0]).toHsl().h
      : null;

  // Layered stars (render/starLayers.js): drawing only, so it rides on the config and no rng() is
  // drawn. Every design has them since 2026-12-11; the classic star survives only in code paths
  // nothing reaches (getGeometrySettings reads a stored 'classic' as 'hubble').
  const layeredStars = !!geometry.starType && geometry.starType !== 'classic';
  const starsFrom = (from, own) =>
    new GenerateStarField(
      width,
      height,
      paletteColors.slice(),
      from,
      backgroundHue,
      sizeFrame,
      backgroundLuminance,
      own,
      layeredStars,
      geometry.starColors === true,
      {
        amount: geometry.starAmount,
        size: geometry.starSize,
        dust: geometry.starDust,
        cluster: geometry.starCluster,
        chaos: chaos && {
          key: `${chaos}-stars-${own}`,
          hue: tinycolor(config.gradientBackgroundConfig.colors[0]).toHsl().h
        }
      }
    );
  config.starFieldConfig = starsFrom(rng, seed);
  // Rerolled alone: the piece's own stars are still dealt, above, since what follows draws after them
  if (geometry.starSeed)
    config.starFieldConfig = starsFrom(makeRng(geometry.starSeed), geometry.starSeed);
  if (layeredStars)
    config.starFieldConfig.look = {
      telescope: geometry.starType,
      style: geometry.starStyle,
      links: geometry.starLinks === true,
      roundHalos: geometry.starRound === true,
      tuning: starTuning(geometry),
      // What a star measures itself against to know how near it is: the same scale
      // GenerateStarField sized it by.
      scale: getElementSizeScale(width, height, sizeFrame)
    };

  // Always exactly one draw regardless of the chance setting, so the rest of the sequence
  // (overlay draws below) stays aligned whether or not geometry appears. The default
  // chance of 0.4 makes the threshold 0.6 -- the exact pre-settings `>= 0.6` comparison.
  // chance 1 -> threshold 0 (always passes); chance 0 -> threshold 1 (never passes, since
  // the PRNG's range is [0, 1)).
  const geometryDraw = rng();
  // A design that already exists STATES whether it has this layer, and that statement is
  // final -- the draw above is still taken (the sequence must not move) but it decides
  // nothing. Only a design being made for the first time, or a legacy blob that states
  // nothing, falls through to the coin.
  const stated = getGeometryPresence(settings);
  const hasGeometry = stated === null ? geometryDraw >= 1 - geometry.chance : stated;

  if (hasGeometry) {
    const shapesFrom = (from, own) => {
      config.thirdBlend = randomBlendMode(from);
      // The draw above is still taken. The new one has its own stream.
      const dealt = geometry.lay === 'dealt' && geometry.model === 'lattice' && geometry.style !== 'lattice';
      const deal = makeRng(`${own}-lay`);
      const solid = dealt && deal() < SOLID;
      if (dealt) {
        const subtle = backgroundLuminance > BRIGHT_BACKDROP ? SUBTLE_ON_LIGHT : SUBTLE_ON_DARK;
        config.thirdBlend = solid ? 'source-over' : subtle[Math.floor(deal() * subtle.length)];
      }
      // Unscaled -- exactly one rng() draw, matching pre-fix behavior. GenerateGeometricShape
      // itself builds this many shapes (fixed, size-independent rng() consumption) and only
      // keeps a size-scaled subset -- see its own comment for why the trip count can't vary
      // by size directly.
      const shapeNum = 10 + Math.round(from() * 30);
      /** @type {any} The constructor returns its config */
      const made = new GenerateGeometricShape(
        width,
        height,
        shapeNum,
        paletteColors.slice(),
        from,
        settings,
        geometryLayout,
        sizeFrame,
        geometryScale,
        makeRng(`${own}-lattice`)
      );
      // A solid Mosaic's small triangles cover its large ones
      if (solid && geometry.style === 'mosaic') for (const shape of made.shapes) shape.single = true;
      return made;
    };
    // Constructed unconditionally (same rng() consumption whether or not it ends up
    // attached below) so a design rendered with includeGeometry=false on one placement
    // stays rng-aligned with its other placements -- same discipline as the geometry draw's
    // unconditional rng() call above.
    let geometryConfig = shapesFrom(rng, seed);
    // Rerolled alone, as the stars are: the overlay's draw comes after these
    if (geometry.shapeSeed)
      geometryConfig = shapesFrom(makeRng(geometry.shapeSeed), geometry.shapeSeed);
    if (includeGeometry) {
      config.geometryConfig = geometryConfig;
    }
  }

  // What gets persisted is the FACT -- `settings.geometry.present` -- and never the odds. A
  // finished design either has this layer or it does not; the coin was flipped once, at
  // generate time, and nothing about a design that already exists should depend on the odds
  // it was flipped at. `chance` therefore means exactly one thing everywhere in the app now
  // (a probability, live in the studio, never stored) and `present` means exactly one thing
  // (this design's own answer). Neither field has a second reading.
  //
  // The consequence worth having: the studio's chance slider is purely a knob for making NEW
  // work. Moving it -- or changing its default -- cannot alter a design that already exists,
  // because that design stores no odds for anything to re-roll.
  //
  // The probability itself is generation context, like width/height: never persisted, never
  // part of a design's identity (isSameDesign ignores it), and exposed here only so a
  // "generate more like this" path -- the mini-generator's Generate, the remembered studio
  // prefs -- can carry the user's setting forward instead of inheriting this design's answer.
  // See designSettings.js's getGenerationSettings.
  //
  // It is only meaningful when this call is making NEW work, because then the chance that
  // came in really was odds. A caller REPRODUCING a stored design passes that design's own
  // settings, so what lands here is that design's own resolved value -- which is why
  // DisplayCanvas.buildConfig overwrites this with the live slider value instead of trusting it.
  config.geometryChance = geometry.chance;
  const compactedSettings = compactSettings({
    ...settings,
    geometry: { ...geometry, present: hasGeometry }
  });
  if (compactedSettings) config.settings = compactedSettings;

  // The finish (v16, render/finish.js), in the old overlay's slot. The overlay's chance draw is
  // still taken, because a design saved before v16 ('legacy') is finished exactly when it rolled an
  // overlay: those 20 or so designs get a finish in place of their overlay, and every other stored
  // design is untouched. The overlay's own blend/alpha/gradient draws are gone, which is safe only
  // because they were the LAST draws on the shared stream: nothing generated after them can move.
  // New work states its finish ('none' included; Random is resolved per seed at the top).
  const overlayChance = rng();
  let finish = geometry.finish;
  if (finish === 'legacy') {
    finish =
      overlayChance >= 0.7 && paletteColors.length > 0
        ? pickFinish(makeRng(`${seed}-finish-kind`)())
        : 'none';
  }
  if (FINISHES.includes(finish)) {
    // The design's own palette: the chosen colours, or on Auto the ones the background rolled.
    const finishPalette = paletteColors.length > 0 && !chaos ? paletteColors : config.gradientBackgroundConfig.colors;
    config.finishConfig = generateFinish(seed, finish, finishPalette, width, height);
  }

  // The exact call, kept so the render worker (render/renderOffThread.js) can rebuild this
  // config on its own thread instead of copying ~100k star objects across. Non-enumerable, so
  // spreading, compacting or saving a config never carries it, and nothing reads it but that.
  Object.defineProperty(config, 'generatedBy', {
    value: [seed, width, height, colorValues.slice(), settings, { includeGeometry, geometryLayout, mirrorX, sizeFrame, legSymmetry, geometryScale, nebulaPixels }]
  });
  return config;
}
