import LinearGradient from './LinearGradient';
import { buildSmallStarSprite, drawStarSprite } from '../../render/starSprite';
import { buildDotSprite, drawLayeredStar, drawStarLinks, DOT_PX, STAR_LOD } from '../../render/starLayers';

// Resolution of the generated four-point sprite. A FIXED CONSTANT, never derived from the
// canvas -- and that is load-bearing, not tidiness. Measured: a 3px speck blitted from a
// 64px sprite carries 466 ink against 885 from a 512px one, a 47% swing. Deriving the
// resolution from the render size would therefore make a print's fine field brighter than
// its own mockup, which is the exact mockup-vs-print divergence the large star was rebuilt
// to remove. The old PNG was safe from this only by accident, being a fixed 648.
// 256 is also what SMALL_STAR_SHAPE's numbers were fitted against, so the two must move
// together; the largest star this sprite ever draws is 35px (the mesh-shorts sheet), leaving
// 7x of headroom.
const SMALL_SPRITE_PX = 256;

// The sprite depends on nothing but SMALL_SPRITE_PX and SMALL_STAR_SHAPE, so it is built once per
// visit, not once per render (2026-10-19): the homepage renders the design for six surfaces per
// Generate, and building it costs a getImageData flatten -- a GPU read-back that stalled every one
// of them (~20ms each at 4x CPU). Nothing draws into it after it is built.
let SMALL_SPRITE = null;
function smallStarSprite() {
  if (!SMALL_SPRITE)
    SMALL_SPRITE = buildSmallStarSprite(SMALL_SPRITE_PX, (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });
  return SMALL_SPRITE;
}

// The layered stars' far-off dot, built once for the same reason.
let DOT_SPRITE = null;
function dotSprite() {
  if (!DOT_SPRITE)
    DOT_SPRITE = buildDotSprite(DOT_PX, (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });
  return DOT_SPRITE;
}

// THE SMALLEST A SPRITE IS EVER DRAWN, in pixels (2026-12-25). Under this a canvas draws a star as all or
// nothing: at 1px, 75% vanish and the rest land as one hard full-strength pixel (Chromium, Firefox and
// @napi-rs/canvas alike; WebKit shows none at 1px or under). That was the noise on dense pieces, whose
// specks are mostly under 2px in any square picture. At 3px none are lost in any engine, so a smaller star
// is drawn at 3px and dimmed by the area it should have covered: the same light, whatever the size.
const MIN_SPRITE = 3;

function drawSpeck(ctx, sprite, x, y, size, alpha = 1) {
  if (!(size > 0)) return;
  if (size >= MIN_SPRITE) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, x, y, size, size);
    return;
  }
  const out = (MIN_SPRITE - size) / 2;
  ctx.globalAlpha = alpha * (size / MIN_SPRITE) ** 2;
  ctx.drawImage(sprite, x - out, y - out, MIN_SPRITE, MIN_SPRITE);
}

export default function StarField(config) {
  let canvas = document.createElement('canvas');
  let context = canvas.getContext('2d');

  canvas.width = config.width;
  canvas.height = config.height;

  context.globalCompositeOperation = 'destination-atop';

  let gradient = LinearGradient(config.gradientConfig);
  context.drawImage(gradient, 0, 0);

  let starCanvas = document.createElement('canvas');
  let starContext = starCanvas.getContext('2d');

  starCanvas.width = config.width;
  starCanvas.height = config.height;

  // Built once and then blitted, unlike the large star which is drawn per-star. That split is
  // deliberate and measured -- see buildSmallStarSprite's header.
  // config.look (a layered design, see render/starLayers.js): every star that is too small to show
  // anything but a dot is one, and the rest are drawn layer by layer.
  const look = config.look;
  const smallSprite = look ? dotSprite() : smallStarSprite();

  for (let i = 0; i < config.stars.length; i++) {
    const star = config.stars[i];
    if (look) {
      const u = star.size / look.scale;
      if (u < STAR_LOD.spikes[0]) {
        drawSpeck(starContext, smallSprite, star.x, star.y, star.size);
      } else {
        starContext.globalAlpha = 1;
        drawLayeredStar(starContext, star.x + star.size / 2, star.y + star.size / 2, star.size, u, {
          ...look,
          seed: star.id ?? i
        });
      }
      continue;
    }
    if (star.image === 'star-large') {
      starContext.globalAlpha = 1;
      // Drawn as vector paths at this star's real pixel size rather than scaled down from a
      // 648px raster -- see render/starSprite.js for why (the raster's cross went sub-pixel
      // on most of these stars, and the two canvas engines disagreed about how much of it
      // survived, so print files lost spikes the studio preview showed).
      drawStarSprite(starContext, star.x + star.size / 2, star.y + star.size / 2, star.size);
      continue;
    }
    drawSpeck(starContext, smallSprite, star.x, star.y, star.size);
  }
  starContext.globalAlpha = 1;

  if (look?.links)
    drawStarLinks(
      starContext,
      config.stars.map(s => ({ x: s.x + s.size / 2, y: s.y + s.size / 2, size: s.size, u: s.size / look.scale })),
      look.scale,
      look
    );

  // Fine star layer is now pre-resolved (and seeded) in GenerateStarField, so the same
  // config always draws the identical field. Fall back to smallStarAmount for any legacy
  // config that predates config.smallStars.
  let smallStars = config.smallStars;
  if (!smallStars && config.smallStarAmount) {
    smallStars = [];
    let smallStarSizeMax = config.width / 500;
    let smallStarSizeMin = config.width / 5000;
    for (let i = 0; i < config.smallStarAmount; i++) {
      smallStars.push({
        x: -100 + Math.random() * config.width + 100,
        y: -100 + Math.random() * config.height + 100,
        size: smallStarSizeMin + Math.random() * smallStarSizeMax
      });
    }
  }

  if (smallStars) {
    for (const { x, y, size, alpha } of smallStars)
      drawSpeck(starContext, smallSprite, x, y, size, alpha);
    starContext.globalAlpha = 1;
  }

  context.drawImage(starCanvas, 0, 0);

  return canvas;
}
