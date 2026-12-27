// The t-shirt's print: one design laid onto the 3D model's texture sheet, its seams carried across. Used by the home
// page's shirt (v2/Shirt.jsx) and the ad builder's explainer, which also uses the shockwave below.
import { capMockupRenderSize } from '../render/scale';

// Small live 3D garment preview for the homepage hero panel: the current design rendered
// as the base-color texture of a t-shirt model, slowly rotating. three.js is dynamically
// imported (same lazy-chunk treatment as Animation3DPreview) so it never loads for
// visitors who bounce before the hero settles.
//
// Model: "Tshirt" (https://sketchfab.com/3d-models/tshirt-a88d6e25d67c4b0c91b9ea013e679870)
// by khalilchahi99 (https://sketchfab.com/khalilchahi99), CC-BY-4.0 -- served from
// public/models/tshirt/ (fetched by URL, which Vite's import pipeline can't resolve from
// src/assets). license.txt ships alongside it and is a licence obligation, not optional.
//
// The .glb here is an OPTIMIZED build of the Sketchfab download, not the download itself:
// 4717KB across 5 requests (scene.gltf + scene.bin + 3 textures) -> 713KB in one. The
// source asset is scan-density -- 154,048 triangles -- so it is welded, simplified to 30%
// (46,211 tris), and meshopt-compressed (which quantizes too), with the textures embedded.
// Rebuild with:
//   gltf-transform dedup  in.gltf p1.glb   &&  gltf-transform weld     p1.glb p2.glb
//   gltf-transform simplify p2.glb p3.glb --ratio 0.3 --error 0.001
//   gltf-transform meshopt  p3.glb tshirt.glb --level medium
// NO prune after meshopt: prune decodes the compression and writes the file back out at full
// size. The unmodified original is kept at src/assets/models/tshirt/ as the archival source.
//
// It was simplified to 10% until 2026-10-26, which looked fine at a glance and broke the
// SLEEVE OPENINGS and HEM into sharp fragments (Aaron: "visibly broken with sharp bits"). The
// shards are the inside of the cuff seen through the opening, not the edge itself, so locking
// the mesh border does not help (tried at 10%, 15% and 20%); they are gone from 30% up,
// compared against full detail. Meshopt is what pays for it: 30% compressed is smaller than
// 10% was uncompressed (713KB against 726KB).
//
// Two properties this pipeline had to preserve, since everything below depends on them:
// the UV LAYOUT (island rects are measured in atlas space -- simplification must not move
// them; verified identical bounds before/after, modulo ~0.0002 of int16 quantization
// rounding, i.e. sub-pixel on a 2048 sheet) and the MATERIAL NAMES/mesh split, which the
// traverse below relies on. Both checked on the 30% build: the same two meshes and material,
// and the texture lands where it did. EXT_meshopt_compression needs three's decoder
// (setMeshoptDecoder, ~8KB gzipped, loaded in the same lazy chunk as three itself) -- skipped
// for the 10% build as not worth it for one small model, worth it once it bought the edges.
//
// Texture spec (from the model's own baseColor atlas): a single square 2048x2048 sheet
// holding the front/back body panels, two sleeves, and hem-strip UV islands as flat
// cut-pattern shapes. A naive full-bleed square render put an arbitrary off-center CROP
// of the artwork on each panel (each island samples its own region of the sheet) -- the
// design never read as centered on the shirt. Instead, each island gets its own
// recompose-per-ratio render (same philosophy as the print pipeline: a sibling
// composition generated fresh from the seed), composited into the island's measured
// rect. Rects were flood-fill measured off the model's own material_baseColor.jpeg
// (2048-space, generous bounding boxes; the curved neckline/hem edges just clip
// whatever falls outside the island -- invisible, same as any print overhang). Both body
// panels share one render, as do the sleeves (matching the real product's own printfile
// sharing -- see below).
//
// Each render has the ASPECT of the real printfile (product 257 -- All-Over Print Men's Crew
// Neck T-Shirt, the closest real product to this decorative model, from
// `scripts/printful-catalog-baseline.json`: front/back share printfile 94 at 4200x5400, both
// sleeves share printfile 95 at 3000x1800), so the shirt wears the composition that garment
// would print. Its SIZE is only about twice the texels its island covers in the sheet
// (heroRender, below). These renders used to be the full mockup size (1556x2000 and
// 2000x1200), because element counts once scaled with render area and a small render showed
// a sparser design than a real mockup. That stopped being true at GENERATOR_VERSION 14 (counts
// are size-independent), so the big renders only cost time (2026-12-12, measured: the shirt
// changes by under 1/255 on average in Chromium and WebKit across five designs, every view).
export const TEXTURE_SIZE = 1024;
const ATLAS = 2048;
// [0] is the FRONT panel, [1] is the BACK -- the order is load-bearing (the back is drawn
// mirrored, see the draw call) and is NOT guessable from the rects, so it was measured off
// the model rather than assumed: for every triangle whose UV lands inside each rect, the mean
// POSITION z is +0.170 for [0] and -0.198 for [1], and the camera sits at +z looking at the
// origin with no base rotation on the pivot. Normals are useless for this -- the mesh is a
// closed solid, so each panel carries an inner and an outer surface and the +z/-z counts come
// out even (2632 vs 2606 on [0]). Re-measure if the model is ever replaced.
const BODY_ISLANDS = [
  { x: 61, y: 440, w: 916, h: 1332 },
  { x: 1114, y: 520, w: 872, h: 1267 }
];
const SLEEVE_ISLANDS = [
  { x: 125, y: 30, w: 729, h: 385 },
  { x: 1196, y: 33, w: 729, h: 385 }
];
// Which islands draw horizontally mirrored, indexed the same way as BODY_ISLANDS/
// SLEEVE_ISLANDS -- the single source of truth STRIP_ISLANDS' `island` field reads from
// below, so a strip's flip can never drift out of sync with its panel's own (see the
// 2026-09-04 sleeve note past STRIP_ISLANDS for why that drift already happened once).
//
// BODY_FLIP[1] mirrors the back panel, matching every real order's own default
// (PRODUCT_MOCKUP_CONFIG[257].mirrorPlacements: ['back']) -- see the merch-pipeline
// section's seam-mirroring notes for why a mirrored back is correct on this product.
const BODY_FLIP = [false, true];
// SLEEVE_FLIP is [false, false] -- see the note below STRIP_ISLANDS for why NEITHER
// sleeve island is code-flipped, despite that reading like it reintroduces the
// left/right-mismatch bug a 2026-07-17 fix "corrected".
const SLEEVE_FLIP = [false, false];
// The thin trim strips, flood-fill measured like the islands above. `island` names which
// BODY_ISLANDS/SLEEVE_ISLANDS entry (0 or 1) each one is sewn to, and `edge` which end of
// the composition it sits at ('bottom' = the garment's hem/cuff, 'top' = its neckline).
//
// EVERY FIELD HERE IS MEASURED OFF THE MESH, not inferred from the atlas layout (2026-09-04,
// harness below). Atlas position tells you nothing: the two hems sit at nearly the same x
// despite belonging to opposite panels, and UV islands are packed wherever they fit. What
// was measured, per seam, by finding vertex POSITIONS shared between two islands and reading
// back each island's UV at those vertices:
//   * which panel each strip is actually sewn to, and along which edge of each one's rect;
//   * whether the two u-axes run the same direction across the seam (they all do -- fitted
//     u_strip = m * u_panel + c gives m = +1.00 on both hems and both cuffs, r^2 = 1.00);
//   * per-island TEXEL DENSITY (atlas px per world unit), from each triangle's UV area over
//     its 3D area: body 1774-1808, sleeves 1811-1813, hems 1765-1781, cuffs 1754-1756 --
//     uniform within ~3%, which is what makes atlas heights a valid stand-in for real-world
//     heights in the `continues` split below.
// Corrections it forced: the back collar was assigned to the FRONT panel, and two entries
// ("interior facings", 1219x1811 and 1209x1848) had ZERO triangles mapped to them -- unused
// atlas space, now dropped. The base layer underneath covers those pixels as it always did.
//
// `continues: true` marks a strip whose seam is a straight, full-width line lying on BOTH
// islands' rect edges (verified: within ~2px on all four) -- the precondition for the
// composition to genuinely run across it, see the split in the render effect. The collars
// are deliberately NOT marked: their seam is a CURVE (the neckline), spanning only a
// sub-range of the panel's width (front collar: panel u 358.6-674.7 mapped across the
// collar's full 494) and sitting well inside the panel's rect rather than on its edge, so
// no horizontal band of the composition corresponds to them. They keep a thin edge slice.
const STRIP_ISLANDS = [
  { x: 29, y: 1797, w: 918, h: 34, from: 'body', edge: 'bottom', island: 1, continues: true }, // back hem
  { x: 30, y: 1838, w: 917, h: 34, from: 'body', edge: 'bottom', island: 0, continues: true }, // front hem
  { x: 29, y: 1879, w: 725, h: 34, from: 'sleeve', edge: 'bottom', island: 1, continues: true }, // cuff
  { x: 29, y: 1919, w: 725, h: 34, from: 'sleeve', edge: 'bottom', island: 0, continues: true }, // cuff
  { x: 29, y: 1960, w: 494, h: 25, from: 'body', edge: 'top', island: 0 }, // collar (front)
  { x: 30, y: 1993, w: 329, h: 26, from: 'body', edge: 'top', island: 1 } // collar (back)
];
// The trim that continues a given panel past the composition's bottom edge, if any.
function continuationFor(from, island) {
  return STRIP_ISLANDS.find(s => s.continues && s.from === from && s.island === island) || null;
}
// How a panel and its continuing trim split one composition. The composition is cover-fit to
// the COMBINED region (the panel's width by panel.h + trim.h, both in atlas units, which the
// uniform texel density above makes proportional to real-world size), then cut at the seam:
// the panel takes the first `panel.h / combined` of it, the trim takes the rest. Because both
// slices come from one fit, they land at the same source-px-per-texture-px rate with no
// arithmetic needed to force it -- and the trim shows rows the panel never drew, which is
// what makes it a continuation rather than a second copy of the panel's own edge.
function compositionSplit(img, panel, trim) {
  const combinedH = panel.h + (trim ? trim.h : 0);
  const crop = coverSampleRect(img, panel.w / combinedH);
  return { ...crop, panelSh: crop.sh * (panel.h / combinedH) };
}
// SLEEVE_FLIP REVERSED, 2026-09-04 (Aaron: "the sleeves are both facing the same way, but
// one should be flipped like the actual Printful shirt sleeves"). The 2026-07-17 fix above
// (`flipX: i === 1`, see git history) assumed both sleeves should read identically and
// "corrected" a mismatch it found on the bare model into that. A real mockup task settles
// which was right: product 257's own checkout NEVER mirrors either sleeve file --
// PRODUCT_MOCKUP_CONFIG[257].mirrorPlacements only lists 'back' -- so `sleeve_left` and
// `sleeve_right` receive byte-identical uploads. Submitting one directional test image
// (arrow + 4 distinct corner colors) to both placements and pulling a real v1 "Flat" mockup
// shows the TWO SLEEVES COME BACK MIRRORED ANYWAY -- Printful's own garment construction
// mirrors the shared file between the two sewn sleeve pieces, the same way the back panel
// is mirrored by default. (Corner check: the source's top-right corner lands nearest the
// collar on the viewer-right sleeve in the flat photo, and the top-LEFT corner lands
// nearest the collar on the viewer-left sleeve -- opposite corners, i.e. a horizontal flip
// between the two, not a rotation.) This model's own "opposite orientation" UV winding
// (see the comment the old fix left, still true, git blame it) produces exactly that
// mirror for free when BOTH islands draw unflipped -- which is what identical-draws did
// before the 2026-07-17 fix, and is restored here. So the fix that shipped then had the
// right diagnosis (the two sleeve UV islands do wind oppositely) and the wrong target (it
// should have left that alone, not cancelled it).

const BODY_PRINTFILE = { width: 4200, height: 5400 }; // product 257, printfile 94 (front+back)
const SLEEVE_PRINTFILE = { width: 3000, height: 1800 }; // product 257, printfile 95 (both sleeves)
const bodyCap = capMockupRenderSize(BODY_PRINTFILE.width, BODY_PRINTFILE.height);
const sleeveCap = capMockupRenderSize(SLEEVE_PRINTFILE.width, SLEEVE_PRINTFILE.height);
// Mockup-size renders, for the ad builder's explainer (a 2048 sheet at video size).
export const BODY_RENDER = { w: bodyCap.width, h: bodyCap.height };
export const SLEEVE_RENDER = { w: sleeveCap.width, h: sleeveCap.height };

// The centered "cover" crop window that fills a `destAspect` rect from `img` with no
// stretching. Callers slice this window up themselves (see compositionSplit) rather than
// each computing their own fit, which is what lets a panel and its trim share one.
function coverSampleRect(img, destAspect) {
  const srcAspect = img.width / img.height;
  if (srcAspect > destAspect) {
    const sh = img.height;
    return { sx: (img.width - sh * destAspect) / 2, sy: 0, sw: sh * destAspect, sh };
  }
  const sw = img.width;
  return { sx: 0, sy: (img.height - sw / destAspect) / 2, sw, sh: sw / destAspect };
}

// Draws an explicit source rect into an explicit dest rect, optionally mirrored on either
// axis. Every body/sleeve/trim draw passes flipY, because every island in this model's atlas
// is UV-mapped VERTICALLY FLIPPED on the garment (confirmed on a headless harness with
// orientation-marked test textures -- a top-of-rect marker lands at the hem, and labels read
// as vertical mirrors, not 180° rotations; re-confirmed 2026-09-04 by measuring the seams
// directly, which put the front panel's hem seam on its rect's TOP edge and its neckline on
// the BOTTOM). Without it the design appears upside down on the shirt (user-caught).
function drawSlice(
  ctx,
  img,
  sx,
  sy,
  sw,
  sh,
  dx,
  dy,
  dw,
  dh,
  { flipX = false, flipY = false } = {}
) {
  ctx.save();
  ctx.translate(dx + (flipX ? dw : 0), dy + (flipY ? dh : 0));
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  ctx.restore();
}

// Generate-transition pass: chromatic aberration + a shockwave distortion, both scaled
// by one normalized strength uniform (uAmount 0..1) so they rise and fall together.
//
// The aberration is a uniform LATERAL RGB split (red left, blue right) rather than
// radial-from-center -- radial was tried first and didn't read as aberration at this
// size (nothing happens at the centered shirt's chest while the edges turn into
// misregistered anaglyph channels); a small constant split gives the classic crisp
// red/blue ghost edges everywhere. Alpha takes the max of the three taps so the fringe
// isn't clipped at the silhouette.
//
// The distortion replaced a scrolling two-octave sine "heat haze" (2026-08-24). Four
// candidates were built and compared live on the real hero; this one won. The lesson
// worth keeping from that pass: the FIRST version of this shockwave read as barely
// different from the haze it replaced, and randomizing its parameters harder did not
// help. The cause was the wavefront profile -- a sine inside a gaussian envelope packs
// 1.5 to 2.7 full oscillations into the band, i.e. fine corrugation, which is what the
// haze already was. Switching the profile to a derivative-of-gaussian (one compression,
// one rarefaction: a single lens sweeping outward, ~2.5x the peak displacement at a
// fraction of the spatial frequency) is what made it a different effect at all.
//
// One pulse is STRUCK on every raise of the effect (2026-09-25, Aaron: "occasionally it
// hardly moves at all"). The three ambient pulses run on the page's wall clock, so which
// part of their schedule a generate lands in was a lottery: a ~1 in 5 dud rate and
// amplitudes down to 0.35 meant that, simulated over 500 generates with the usual ~1.3s
// wait, 12% peaked under 5px of displacement on the 190px mount and some at 0. The struck
// pulse starts at the raise itself, is never a dud, and draws its strength from the top of
// the ambient range, while its origin, reach, width and lobes are still fresh random draws
// each time. Measured the same way: floor 0 -> 5.8px, none of 500 under 5px, median
// 8.4 -> 12.5px. It deliberately does not duck the ambient pulses -- a livelier average was
// fine by Aaron ("the effect is really fun to watch").
// The WebGL canvas is this many times the shirt's own layout box, overflowing it on every
// side, so the swirl particles (tshirtSwirl.js) have room to orbit the garment instead of
// being cut off by a square the shirt already nearly fills (its half-height is 91% of the
// old frame). Layout, the hit area and the shirt's own pixels are all unchanged: the canvas
// is absolutely positioned and pointer-events: none, the camera's field of view widens by
// the same factor (so the shirt projects to exactly the pixels it did before), and the
// aberration pass works in the shirt's box (uScale).
export const SWIRL_ROOM = 1.5;
const PULSE_RATE = 0.45; // pulse cycles per second, shared by the ambient and struck pulses
export const AberrationShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAmount: { value: 0 },
    uTime: { value: 0 },
    // uTime at the last strike; far in the past until the first one, so it never fires.
    uStrike: { value: -1e4 },
    // The struck pulse's random draws, made in JS per strike: origin/lobe phases (x, y),
    // reach (z) and strength (w). Same roles as an ambient pulse's h1/h2/h3.
    uStrikeShape: { value: [0.5, 0.5, 0.5, 0.5] },
    // Where the struck pulse starts, in the shirt's box (0..1, y up). Negative means "derive it
    // from uStrikeShape like an ambient pulse", which is what a generate strike and the explainer
    // Reel use; the press-and-hold release sets it to the finger.
    uStrikeOrigin: { value: [-1, -1] },
    // Canvas size over the shirt's own box (SWIRL_ROOM); see main().
    uScale: { value: 1 },
    // The swirl's spark layer, composited unsplit; see main().
    tSparks: { value: null }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAmount;
    uniform float uTime;
    uniform float uStrike;
    uniform vec4 uStrikeShape;
    uniform vec2 uStrikeOrigin;
    uniform float uScale;
    uniform sampler2D tSparks;
    varying vec2 vUv;

    const float PULSE_RATE = ${PULSE_RATE.toFixed(4)};

    float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }

    // One expanding wavefront at phase (0..1 through its life). h1..h3 are its random
    // draws: origin and lobe phases, width, reach.
    vec2 pulseAt(vec2 uv, vec2 origin, float phase, float h1, float h2, float h3, float amp) {
      vec2 oc = uv - origin;
      float od = length(oc);
      float ang = atan(oc.y, oc.x);
      // Low-order lobes at random phase, growing with the ring: near-round at the
      // origin, an irregular blob by the time it reaches the hem.
      float wobble = (0.060 * sin(ang * 2.0 + h1 * 6.28)
                    + 0.040 * sin(ang * 3.7 - h2 * 6.28)
                    + 0.025 * sin(ang * 6.3 + h3 * 6.28)) * (0.35 + phase);
      float r = phase * (0.60 + h3 * 0.60) + wobble;
      float width = 0.045 + h2 * 0.070;
      float x = (od - r) / width;
      // 1.6487 = e^0.5, normalizing the derivative-of-gaussian to a peak of 1.
      float profile = -x * exp(-x * x) * 1.6487;
      return (oc / max(od, 1e-4)) * profile * amp * (1.0 - phase);
    }
    vec2 pulse(vec2 uv, float phase, float h1, float h2, float h3, float amp) {
      return pulseAt(uv, vec2(0.5) + (vec2(h1, h2) - 0.5) * 0.34, phase, h1, h2, h3, amp);
    }

    void main() {
      // Measured in the SHIRT'S box, not the canvas: the canvas is uScale times wider than
      // the shirt (room for the swirl particles), so every distance in here -- pulse origin,
      // reach, width, tear rows, the RGB split -- is taken in shirt space and converted back
      // at the end. The effect lands on the garment exactly as it did on a shirt-sized
      // canvas, and simply carries on into the margin.
      vec2 uv = (vUv - 0.5) * uScale + 0.5;

      // Three pulses on staggered, incommensurate clocks so rings overlap irregularly
      // rather than marching. Everything about a pulse is hashed off its own cycle
      // index -- origin, reach, width, strength, lobe phases -- and some cycles don't
      // fire at all, so the rhythm never settles into a pattern.
      vec2 push = vec2(0.0);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float tt = uTime * PULSE_RATE + fi * 0.37;
        float k = floor(tt);
        float phase = fract(tt);
        float h1 = hash(k * 13.1 + fi * 7.7);
        float h2 = hash(k * 29.3 + fi * 3.1);
        float h3 = hash(k * 5.7 + fi * 11.9);
        float h4 = hash(k * 41.7 + fi * 2.3);
        // ~1 cycle in 5 is a dud, so pulses arrive in clusters and gaps.
        float gate = step(0.2, h4);
        push += pulse(uv, phase, h1, h2, h3, (0.35 + h1 * 1.30) * gate);
      }

      // The struck pulse: one cycle from the moment the effect was raised, never a dud,
      // strength 1.0 to 1.65 (the top of the ambient range). See the header comment.
      float sp = (uTime - uStrike) * PULSE_RATE;
      if (sp >= 0.0 && sp < 1.0) {
        vec2 so = uStrikeOrigin.x < 0.0
          ? vec2(0.5) + (uStrikeShape.xy - 0.5) * 0.34
          : uStrikeOrigin;
        push += pulseAt(uv, so, sp, uStrikeShape.x, uStrikeShape.y, uStrikeShape.z,
                        1.0 + uStrikeShape.w * 0.65);
      }

      // A little tearing on top, mostly where a wavefront is passing -- the shock is
      // what breaks the picture up, so the two read as one event rather than two
      // effects sharing a clock. Bands are NOT uniform: a coarse zone index picks its
      // own row density (5 to 26 rows), so tall slabs and thin slivers coexist and the
      // partition itself reshuffles as the zone offset drifts.
      float gt = floor(uTime * 14.0);
      float burst = step(0.72, hash(gt * 0.13)); // ~1 frame in 4 tears at all
      float zone = floor(uv.y * 5.0 + hash(gt * 3.3) * 3.0);
      float density = mix(5.0, 26.0, hash(zone * 7.1 + gt * 0.7));
      float row = floor(uv.y * density);
      float live = step(0.55, hash(row * 3.7 + gt * 1.73 + zone * 0.9));
      float shockBoost = smoothstep(0.2, 0.9, length(push));
      float tear = burst * live * (0.3 + 0.7 * shockBoost);
      vec2 shift = push * 0.045 * uAmount;
      shift.x += (hash(row * 1.31 + gt * 7.13 + zone) - 0.5) * 0.075 * tear * uAmount;
      uv = vUv + shift / uScale;

      vec2 off = vec2(0.06 * uAmount / uScale, 0.0);
      vec4 cr = texture2D(tDiffuse, uv - off);
      vec4 cc = texture2D(tDiffuse, uv);
      vec4 cb = texture2D(tDiffuse, uv + off);
      gl_FragColor = vec4(cr.r, cc.g, cb.b, max(max(cr.a, cc.a), cb.a));
      // The scene is in linear light; the screen wants sRGB. (The sparks are sRGB already.)
      vec3 lin = clamp(gl_FragColor.rgb / max(gl_FragColor.a, 1e-4), 0.0, 1.0);
      vec3 srgb = mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
      gl_FragColor.rgb = srgb * gl_FragColor.a;
      // The swirl sparks (tshirtSwirl.js): carried through the same warp and tearing, but not
      // the channel split, which would reduce every palette colour to red, green and blue.
      vec4 sparks = texture2D(tSparks, uv);
      gl_FragColor = vec4(gl_FragColor.rgb + sparks.rgb, min(1.0, gl_FragColor.a + sparks.a));
    }
  `
};

// The texture sheet for one design: `body` and `sleeve` (portrait and landscape renders of it)
// composited into the model's atlas, `size` square, over `base`, which is stretched across the
// whole sheet first. The base is not invisible: mipmapping and the generous island rects let
// it through along the hems, cuffs, collar and side seams, about 1% of the shirt's pixels
// (measured 2026-12-12 by making it magenta), so it must be the design. The hero passes its
// body render; a separate square render of the design measured identical within noise.
// Exported for the ad builder's explainer (adBuilder/explainShirt.js), which wears a design on
// this same model at a larger sheet size.
export function composeShirtSheet(base, body, sleeve, size = TEXTURE_SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const sc = size / ATLAS;
  ctx.drawImage(base, 0, 0, size, size);
  // ONE composition per island family, cut along the real garment seams (see
  // compositionSplit and STRIP_ISLANDS above): a panel takes the first
  // panel.h / (panel.h + trim.h) of the fitted composition, and the trim sewn to it
  // takes the remainder. So the design genuinely RUNS ACROSS the hem and cuff seams --
  // the trim is showing rows the panel never drew, at the panel's own scale, at the
  // panel's own horizontal registration, none of which needs forcing: it falls out of
  // both slices coming from a single cover-fit of the combined region.
  //
  // THREE EARLIER ATTEMPTS FAILED HERE, 2026-09-04, all reported against the running
  // component. Worth reading, because two of them looked convincing on their own
  // evidence and the third is only "correct" if you accept a smear:
  // (1) Aaron: "the lower strip at the bottom of the shirt is off a bit and you see the
  //     design repeat by a little bit". Fixed the trim's horizontal sample window to
  //     match its panel's crop. Real, necessary, and nowhere near sufficient.
  // (2) Aaron: "it doesn't appear that anything has changed". Diagnosed as a vertical
  //     SCALE mismatch (the old flat 6%-of-height band did compress ~1.9x harder than
  //     the body panel, and ~1.8x LESS on a cuff) and fixed by deriving the band from
  //     the panel's own rate. Verified on the real mesh with a ruler pattern, which is
  //     the one test that cannot see the actual bug: a ruler is uniform along x.
  // (3) Tested against a converging star with its apex at the seam: the trim showed the
  //     star fanning back OUT and re-converging to a SECOND, smaller apex. THE CAUSE,
  //     which no scale factor addresses: the panel was cover-fit to its OWN rect, so it
  //     consumed the whole composition, and every one of these attempts then had to
  //     invent trim content by re-sampling rows the panel had ALREADY drawn. Shrinking
  //     that band to a 3px sliver (attempt 3) does kill the repeat, but only by
  //     stretching one row flat -- Aaron: "the design appearing to melt across it".
  // The fix is to stop taking the whole composition for the panel in the first place.
  // Nothing is re-sampled, so nothing can repeat, and nothing is stretched, so nothing
  // melts.
  const drawPanels = (islands, flips, img, from) =>
    islands.forEach((r, i) => {
      const { sx, sy, sw, panelSh } = compositionSplit(img, r, continuationFor(from, i));
      drawSlice(ctx, img, sx, sy, sw, panelSh, r.x * sc, r.y * sc, r.w * sc, r.h * sc, {
        flipY: true,
        flipX: flips[i]
      });
    });
  // flipX per BODY_FLIP/SLEEVE_FLIP mirrors BODY_ISLANDS[1] (the back panel), matching
  // what a real order does by default (Aaron, 2026-08-02), and neither sleeve, matching
  // what a real order's identical sleeve_left/sleeve_right uploads produce once Printful
  // sews them (Aaron, 2026-09-04) -- see the long note below STRIP_ISLANDS.
  drawPanels(BODY_ISLANDS, BODY_FLIP, body, 'body');
  drawPanels(SLEEVE_ISLANDS, SLEEVE_FLIP, sleeve, 'sleeve');
  // A trim strip that `continues` its panel takes the leftover slice exactly; the
  // collars, whose seam is a curve rather than a rect edge (see STRIP_ISLANDS), keep a
  // thin edge slice, small enough that no 2D structure can show across it.
  const EDGE_SLICE_SRC_PX = 3;
  STRIP_ISLANDS.forEach(s => {
    const img = s.from === 'body' ? body : sleeve;
    const islands = s.from === 'body' ? BODY_ISLANDS : SLEEVE_ISLANDS;
    const flips = s.from === 'body' ? BODY_FLIP : SLEEVE_FLIP;
    const panel = islands[s.island];
    // The horizontal `flip` matches a strip to a panel that is itself drawn mirrored,
    // read from BODY_FLIP/SLEEVE_FLIP via `s.island` so it cannot go stale against its
    // panel's own flip the way a separately-hardcoded bool already did once. Measured
    // to be right rather than inherited: every hem/cuff seam runs its u-axis in the
    // SAME direction on both sides (fitted slope +1.00, r^2 = 1.00), so a mirrored
    // panel needs an equally mirrored trim to meet it.
    const flip = flips[s.island];
    const { sx, sy, sw, sh, panelSh } = compositionSplit(
      img,
      panel,
      continuationFor(s.from, s.island)
    );
    if (s.continues) {
      // Exactly the rows the panel did not draw. No overdraw on the seam edge: the
      // measured seam sits ~2px INSIDE both rects already, so the bbox is a hair
      // generous, and an exact edge is what keeps registration exact.
      drawSlice(
        ctx,
        img,
        sx,
        sy + panelSh,
        sw,
        sh - panelSh,
        s.x * sc - 2,
        s.y * sc,
        s.w * sc + 4,
        s.h * sc,
        { flipY: true, flipX: flip }
      );
      return;
    }
    // Collar: a thin slice off the composition's own top (the neckline end), stretched
    // over the band. flipY is NOT applied here -- measured, the collars are the one
    // family whose seam sits on their rect's TOP edge, so the seam-adjacent row has to
    // land at the top. Unobservable either way at a 3px slice, but correct costs
    // nothing. Overdraw stays on all four sides since this one is approximate anyway.
    drawSlice(
      ctx,
      img,
      sx,
      sy,
      sw,
      EDGE_SLICE_SRC_PX,
      s.x * sc - 2,
      s.y * sc - 2,
      s.w * sc + 4,
      s.h * sc + 4,
      { flipX: flip }
    );
  });
  return canvas;
}
