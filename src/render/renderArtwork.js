// Pure compositor — rasterises a composition config (from generateArtwork) into a single
// canvas at config.width x config.height. The lone browser dependency is `document`
// (createElement) and the layer renderers; isolating it here means the same pipeline can
// be pointed at a screen-size, a thumbnail, or a 4200x5400 print canvas with no other
// changes. It takes no assets: both star shapes are drawn from code (render/starSprite.js),
// so a render needs nothing preloaded and can run the instant a config exists. This used to
// take an `images` argument carrying the two star PNGs through a createjs LoadQueue.

import LinearGradient from '../components/Canvas/LinearGradient';
import StarField from '../components/Canvas/StarField';
import GeometricShape from '../components/Canvas/GeometricShape';
import { drawNebula } from './nebula';

function clearElement(el) {
  el.width = 0;
  el.height = 0;
}

export default function renderArtwork(config) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  canvas.width = config.width;
  canvas.height = config.height;

  // config.mirrorX (set from generateArtwork's renderContext -- never part of a design's
  // identity) horizontally flips the whole composition. Used for the back half of a garment
  // whose front and back panels meet at visible side seams: printing the back mirrored makes
  // the pattern continue across BOTH seams instead of restarting at each (see
  // printful.js's mirrorPlacements). Deliberately a raster flip applied here, at the one
  // point every layer is composited, rather than a transform pushed into each layer
  // generator -- it's guaranteed to be a true mirror of exactly what would otherwise have
  // been drawn, it can't perturb any rng() draw or layer geometry, and because this file is
  // the SHARED compositor (render-service bundles and runs it verbatim) the browser mockup
  // and the real print file mirror identically with one implementation, not two kept in
  // sync. Every layer below is a drawImage(el, 0, 0), and nothing resets the transform, so
  // setting it once here covers all of them.
  if (config.mirrorX) {
    ctx.translate(config.width, 0);
    ctx.scale(-1, 1);
  }

  const gradientBackground = LinearGradient(config.gradientBackgroundConfig);
  ctx.drawImage(gradientBackground, 0, 0);
  clearElement(gradientBackground);

  // The nebula, in the slot the radial gradient field used to occupy (GENERATOR_VERSION 15 -- see
  // render/nebula.js). The radial field is still generated, so the shared rng sequence is
  // untouched, but it is never drawn. A design whose nebula tier is 'none' gets nothing here.
  // config.nebulaFront (a design setting) puts it over the geometry instead, which otherwise hides it
  // completely on a busy piece.
  if (!config.nebulaFront) drawNebula(ctx, config);

  // config.starsOnTop (a design SETTING -- see designSettings.js -- unlike mirrorX above,
  // which is per-render context) swaps these two layers' compositing order. The default
  // false draws stars first and geometry over them; true puts the star field above the
  // geometry so a large or high-coherence figure doesn't bury it. The overlay stays on top
  // either way, and nothing else moves: both layers are generated identically and keep
  // their own blend modes, so this is purely the order they are composited in.
  //
  // Worth knowing if the star treatment is ever revisited: starBlendMode picks
  // config.secondBlend from the BACKGROUND gradient's mean luminance, on the assumption the
  // backdrop the stars land on is that gradient. Under starsOnTop the stars composite
  // against the geometry layer instead, so that assumption no longer strictly holds. It
  // survives in practice because 'source-over' takes three of the four biased slots and is
  // backdrop-agnostic, but the 10% unbiased tail and the lighten/darken slot are reasoning
  // about a backdrop that is no longer directly underneath.
  const drawStars = () => {
    ctx.globalCompositeOperation = config.secondBlend;
    const starField = StarField(config.starFieldConfig);
    ctx.drawImage(starField, 0, 0);
    clearElement(starField);
  };

  const drawGeometry = () => {
    if (config.geometryConfig) {
      ctx.globalCompositeOperation = config.thirdBlend;
      const geometry = GeometricShape(config.geometryConfig);
      ctx.drawImage(geometry, 0, 0);
      clearElement(geometry);
    }
    if (config.nebulaFront) drawNebula(ctx, config);
  };

  if (config.starsOnTop) {
    drawGeometry();
    drawStars();
  } else {
    drawStars();
    drawGeometry();
  }

  // The finish (render/finish.js), last over everything, where the old overlay was.
  if (config.finishConfig) {
    const finish = config.finishConfig;
    ctx.globalCompositeOperation = finish.blend;
    ctx.globalAlpha = finish.alpha;
    const gradient = LinearGradient(finish.gradient);
    ctx.drawImage(gradient, 0, 0);
    clearElement(gradient);
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // config.legSymmetry (render context, like mirrorX above): reflects the finished raster's
  // LEFT half onto its right, so the two leg panels of a cut-in-half printfile become mirror
  // images and the pattern meets itself at the centre-front seam instead of restarting.
  // Applied last, after every layer is down, so it covers all of them -- the geometry layer
  // already mirrored itself (GeometricShape's legLayout), but the star field, radial field,
  // gradient and overlay run straight across the sheet and were the visible discontinuity.
  // It only lands a matching seam because the two leg panels are SYMMETRIC ABOUT THE SHEET
  // CENTRE -- flood-measured off Printful's CAD templates at 0.158-0.408 and 0.592-0.842 on
  // the shorts (exact reflections about 0.5), and inner edges 0.468/0.532 on the joggers. A
  // product without that symmetry would need a different transform, so this is gated on
  // twoLegCanvas rather than offered everywhere.
  // NOTE, and this was assumed wrong once before being measured: legLayout still MATTERS
  // when this is on. The reasoning that it wouldn't -- only the left half survives, and both
  // 'single' and 'mirror' put a copy at width/4 inside it -- misses that these shapes are
  // large enough to cross the centre line. 'mirror' adds a second copy at 3*width/4 whose
  // own extent bleeds back LEFT past width/2, so it changes the surviving half too.
  // Verified: 'single' and 'mirror' render differently under legSymmetry on all three test
  // designs, so ProductPage keeps that control visible.
  if (config.legSymmetry) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const half = Math.ceil(config.width / 2);
    ctx.save();
    ctx.translate(config.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(canvas, 0, 0, half, config.height, 0, 0, half, config.height);
    ctx.restore();
  }

  return canvas;
}
