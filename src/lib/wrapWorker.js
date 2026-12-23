// The hat and leg wraps, off the page (see wrapBlob in printful.js). On the page the hat's froze everything for
// 60-140ms a face, just as its print was about to change.
import { drawHatWrap } from '../render/hatWrap';
import { drawLegWrap } from '../render/legWrap';

// The wraps make their scratch canvases the way a page does
if (typeof document === 'undefined')
  /** @type {any} */ (globalThis).document = { createElement: () => new OffscreenCanvas(1, 1) };

self.onmessage = async e => {
  const { id, kind, blobs, geom, width, height, mirror } = e.data;
  try {
    const maps = await Promise.all(blobs.map(b => createImageBitmap(b)));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = /** @type {any} */ (canvas.getContext('2d'));
    if (kind === 'hat') drawHatWrap(ctx, maps[0], maps[1], geom, width, height, { mirror });
    else drawLegWrap(ctx, maps[0], geom, width, height, { mirror });
    maps.forEach(m => m.close());
    self.postMessage({ id, blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 }) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
