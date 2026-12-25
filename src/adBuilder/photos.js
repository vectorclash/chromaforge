// What the ads need to know about a product photo before it is placed.

// The opaque bounds of an image with transparency, and whether it runs off the image's bottom
// edge -- Printful frames its on-model shots at mid-thigh, so a person ends in a hard edge there.
export function analyseAlpha(img) {
  const s = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * s));
  const h = Math.max(1, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1,
    clear = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = d[(y * w + x) * 4 + 3];
      if (a < 24) {
        clear++;
        continue;
      }
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0)
    return {
      x: 0,
      y: 0,
      w: img.naturalWidth,
      h: img.naturalHeight,
      transparent: false,
      toBottom: false
    };
  const k = 1 / s;
  return {
    x: x0 * k,
    y: y0 * k,
    w: (x1 - x0 + 1) * k,
    h: (y1 - y0 + 1) * k,
    // A photo with no real transparency is placed like a card without the panel.
    transparent: clear / (w * h) > 0.02,
    toBottom: y1 >= h - 2
  };
}
