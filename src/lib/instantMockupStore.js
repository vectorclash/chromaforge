// Makes and caches instant mockups in the browser (the compositing itself is instantMockup.js,
// which stays free of browser and Supabase imports so Node can check it against real mockups).
//
// One photo per (product, view, design, print options), made once and shared: the homepage
// carousel repeats every card several times over, and the shop grid, the carousel and a product
// page can all want the same t-shirt at once. The panel renders behind them are shared too, per
// placement: a product page's five views of the tee come from three renders, and the card the
// visitor clicked to get there has usually made two of them already.
//
// The renders go through the SAME path a real mockup does -- renderAndUploadPrintFiles with
// capRenderStrategy -- only kept instead of uploaded. So the instant photo shows exactly the
// panels, mirroring, geometry choices, pocket crops and labels a Printful mockup or the order
// would, never a second idea of them.
import { composeInstantMockup } from './instantMockup';
import { INSTANT_MOCKUPS } from './instantMockupIndex';
import { renderAndUploadPrintFiles, capRenderStrategy, getHatWrap } from './printful';
import { frontPlacementKey, hideUnsubmittedViews } from './printfulPlacements';
import { MAX_VIEWS, orderViews } from './printfulViewPolicy';
import { PRODUCT_MOCKUP_CONFIG } from './printfulMockupConfig';
import { MODEL_GROUPS_BY_PRODUCT } from './printfulMockupStyleGroups';
import { PRIORITY_DEFAULT, PRIORITY_LOW, isRenderCancelled } from '../render/renderOffThread';
import { NEBULA_PIXELS_LITE } from '../render/nebula';
import { fetchRetry } from '../utils/fetchRetry';

// The long edge each print file is rendered at. The photo is 1000px and shows a panel at up to
// ~940px (the flat front); measured against real mockups, rendering at 685, 1000 and 2000 gives
// the same error, so this is the cheapest size that never upsamples. The quarter-area nebula for
// the same reason: at these sizes it cannot be told apart, and every surface then shares renders.
const RENDER_LONG_EDGE = 1000;
// Kept photos (object URLs of ~100KB JPEGs) and kept render sets (decoded pixels, a few MB each).
// The oldest is released past these -- of the photos, the oldest that no surface is using (trimPhotos).
const MAX_PHOTOS = 48;
const MAX_RENDER_SETS = 4;

export function hasInstantMockup(productId) {
  return !!INSTANT_MOCKUPS[String(productId)];
}

// CONFIGURATIONS. A product's photos can differ by variant (the tote's bag colour, the pillow's
// size) and by stitch colour, so it is calibrated once per distinct photo set; each configuration
// lists the variants it covers and the stitch colour it was photographed with (see
// scripts/calibrate-instant-mockup.mjs). The default is the one the shop card shows.
function configOf(productId, configId) {
  const configs = INSTANT_MOCKUPS[String(productId)]?.configs;
  if (!configs) return null;
  return configs.find(c => c.id === configId) || configs.find(c => c.default) || configs[0];
}

export function defaultInstantConfig(productId) {
  return configOf(productId, null)?.id ?? null;
}

// The configuration photographed for this variant and stitch colour, or null -- in which case the
// product page shows that selection the Printful way. A null stitch matches any.
export function instantConfigFor(productId, variantId, stitch) {
  const configs = INSTANT_MOCKUPS[String(productId)]?.configs;
  if (!configs) return null;
  return (
    configs.find(c => (!variantId || c.variants.includes(variantId)) && (!stitch || !c.stitch || c.stitch === stitch))?.id ?? null
  );
}

// A surface name ('card': the shop's on-model front) or a view id, within a configuration.
function resolveView(productId, viewOrSurface, configId) {
  const config = configOf(productId, configId);
  if (!config) return null;
  if (viewOrSurface === 'card') return config.card;
  return config.views.some(v => v.id === String(viewOrSurface)) ? String(viewOrSurface) : null;
}

export function instantCardViewId(productId, configId = null) {
  return configOf(productId, configId)?.card ?? null;
}

// The calibrated views a configuration's filmstrip shows, as { id, name }, by the same rules the
// Printful flow applies to Printful's photos (useMockup): the order printfulViewPolicy gives them
// (flats, then close-ups, then on-model), capped at MAX_VIEWS, and -- on the reversible bucket hat
// -- the inside faces only when a genuinely different second design is on them (with one design
// they are the outside photos again; the hat returns 18 views in all). On-model views are named
// "Front on model" and so on, as the Edge Function names Printful's (a suffix, so the angle order
// still reads the start of the name).
const orderedViews = new Map();
export function instantViews(productId, configId = null, { showsSecondary = false } = {}) {
  const config = configOf(productId, configId);
  if (!config) return [];
  const key = `${productId}:${config.id}:${showsSecondary}`;
  if (!orderedViews.has(key)) {
    const pid = String(productId);
    const named = config.views.map(v => ({
      id: v.id,
      display_name: v.group && v.group === MODEL_GROUPS_BY_PRODUCT[pid] ? `${v.name} on model` : v.name,
      generator_mockup_id: Number(v.id),
      shows: v.shows
    }));
    const placements = config.placements || [];
    const secondary = PRODUCT_MOCKUP_CONFIG[pid]?.secondaryDesign?.placements || [];
    // Labels never name a view (they carry the word "inside" on the hat, which kept its inside faces).
    const worthShowing = placements
      .filter(p => !p.startsWith('label_') && (showsSecondary || !secondary.includes(p)))
      .map(p => [p, 0]);
    const shown = hideUnsubmittedViews(named, worthShowing, {
      available_placements: Object.fromEntries(placements.map(p => [p, p]))
    });
    // A product may pick its strip by hand (PRODUCT_MOCKUP_CONFIG's instantViewPick -- the
    // reversible hat): exactly those photos, in that order, the inside ones only with a second design.
    const pick = PRODUCT_MOCKUP_CONFIG[pid]?.instantViewPick;
    const byId = new Map(named.map(v => [v.id, v]));
    const ordered = pick
      ? [...pick.outside, ...(showsSecondary ? pick.inside : [])].map(id => byId.get(id)).filter(Boolean)
      : orderViews(shown, showsSecondary ? MAX_VIEWS * 2 : MAX_VIEWS, pid);
    orderedViews.set(
      key,
      // `shows`: the placements this photo really shows (scripts/calibrate-instant-mockup.mjs)
      ordered.map(v => ({ id: v.id, name: v.display_name, shows: v.shows ?? byId.get(v.id)?.shows ?? [] }))
    );
  }
  return orderedViews.get(key);
}

const manifests = new Map();
function loadManifest(productId) {
  const id = String(productId);
  if (!manifests.has(id)) {
    const promise = fetchRetry(`/instant-mockups/${id}/manifest.json`).then(r => {
      if (!r.ok) throw new Error(`instant mockup manifest ${id}: ${r.status}`);
      return r.json();
    });
    manifests.set(id, promise);
    promise.catch(() => manifests.delete(id));
  }
  return manifests.get(id);
}

// Raw pixels, never colour-managed or premultiplied: the maps are numbers, not pictures.
async function pixelsOf(source) {
  const bitmap = await createImageBitmap(source, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const { width, height } = bitmap;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

// The view's maps decoded on the page -- only when the worker is unavailable (see composeView).
const views = new Map();
function loadView(productId, configId, viewId) {
  const key = `${productId}:${configId}:${viewId}`;
  if (!views.has(key)) {
    const promise = loadManifest(productId).then(async manifest => {
      const meta = manifest.configs[configId]?.views[viewId];
      if (!meta) throw new Error(`instant mockup ${key}: no such view`);
      const [base, gain, gamma, place, uv, uvplace, underplace, underuv, edge] = await Promise.all(
        ['base', 'gain', 'gamma', 'place', 'uv', 'uvplace', 'underplace', 'underuv', 'edge'].map(name =>
          !meta.files[name] ? null : fetchRetry(`/instant-mockups/${productId}/${meta.files[name]}`)
            .then(r => {
              if (!r.ok) throw new Error(`instant mockup ${meta.files[name]}: ${r.status}`);
              return r.blob();
            })
            .then(pixelsOf)
        )
      );
      return { ...meta, base, gain, gamma, place, uv, uvplace, underplace, underuv, edge };
    });
    views.set(key, promise);
    promise.catch(() => views.delete(key));
  }
  return views.get(key);
}

// The design's identity, the way isSameDesign reads it.
function designKey(design) {
  return `${design.seed}|${(design.colors || []).join(',')}|${JSON.stringify(design.settings ?? null)}`;
}

function optionsKey(o) {
  const opts = o || {};
  return JSON.stringify([
    opts.geometryPlacements ? [...opts.geometryPlacements].sort() : null,
    opts.geometryLayout ?? null,
    opts.sizeFrame ?? null,
    opts.geometryScale ?? 1,
    !!opts.legSymmetry,
    opts.legWrap ?? null,
    opts.mirrorPlacements ?? null,
    opts.labelOutsideRegion ?? null,
    opts.labelInsideRegion ?? null,
    opts.logo ?? true,
    opts.secondaryDesign ? designKey(opts.secondaryDesign) : null
  ]);
}

// What a photo shows apart from WHICH view it is: two keys equal here are the same design and
// options seen from different angles.
export function instantContentKey(design, options) {
  return design?.seed ? `${designKey(design)}:${optionsKey(options)}` : null;
}

// `detail`: the product page's photos, made from print files rendered at the size the views need
// (see renderEdges) -- a different photo from the shop card's of the same view.
export function instantMockupKey(productId, design, options, viewOrSurface = 'card', configId = null, detail = false) {
  const config = configOf(productId, configId);
  const viewId = resolveView(productId, viewOrSurface, config?.id);
  const content = instantContentKey(design, options);
  return config && viewId && content ? `${productId}:${config.id}:${viewId}:${detail ? 'd' : 'c'}:${content}` : null;
}

// The long edge each placement is rendered at. Shop cards and the carousel: RENDER_LONG_EDGE. The
// product page: what that placement's own views need (the calibration's `need` -- a close-up
// enlarges a print file several times, and drawn from a 1000px render it came out soft and
// blocky). renderAndUploadPrintFiles then draws each SHARED render at the largest size any
// placement sharing it needs, so one composition is still drawn once. It used to be the most any
// placement of the same PRINT FILE needed, which on the hoodie (every panel cut from one 6000px
// sheet) drew all three of its different renders -- front, mirrored back, lining -- at the
// close-up's 2500px when only the front is ever seen that close: ~100MB more decoded pixels on the
// page an iPhone kept killing (2026-12-03). Now the back is 1300px and the lining 1000px; compared
// photo by photo, the front's are identical and the rest move under 1/255 on average.
const edgesMemo = new WeakMap();
function renderEdges(c, detail) {
  if (!detail) return null;
  if (!edgesMemo.has(c)) {
    const edges = {};
    for (const v of Object.values(c.views)) {
      for (const [i, edge] of Object.entries(v.need || {})) {
        const key = c.placements[i].key;
        edges[key] = Math.max(edges[key] || RENDER_LONG_EDGE, edge);
      }
    }
    edgesMemo.set(c, edges);
  }
  return edgesMemo.get(c);
}

// WHO STILL WANTS A PHOTO. A photo and the renders behind it are shared -- by a shop card, the
// homepage carousel, a product page -- so one surface going away must not cancel what another is
// waiting on. Each photo (and each batch of renders) counts its holders: a request passing an
// AbortSignal holds it until that signal aborts, one without a signal holds it for good. The last
// holder letting go cancels the work and forgets it, so the render queue only ever holds prints
// someone can still see (2026-11-19, Aaron: the shop's prints came in slowly, one at a time,
// after flipping between designs -- every earlier visit's prints were still queued ahead).
function heldWork() {
  return { abort: new AbortController(), holders: 0, forever: false, done: false };
}
function hold(work, signal, onDrop) {
  if (!signal) {
    work.forever = true;
    return;
  }
  work.holders++;
  signal.addEventListener(
    'abort',
    () => {
      if (--work.holders > 0 || work.forever || work.done) return;
      onDrop();
      work.abort.abort();
    },
    { once: true }
  );
}

// Rendered print files, per (product, design, options): each placement's render as a promise of
// { key, blob } -- so a view needing a placement another view already asked for waits on that
// render, and the worker, given the key, decodes a render shared by several views once.
const renderSets = new Map();
// Each source's batch of renders and how to forget it (see heldWork).
const sourceWork = new WeakMap();
let nextSourceId = 0;
function placementSources(productId, config, design, options, keys, renderDesignBlob, priority, edges = null, holder = null) {
  // Per configuration as well: the pillow's sizes are different print files.
  const setKey = `${productId}:${config.variantId}:${instantContentKey(design, options)}`;
  let set = renderSets.get(setKey);
  if (set) {
    renderSets.delete(setKey);
  } else {
    set = new Map();
    while (renderSets.size >= MAX_RENDER_SETS) renderSets.delete(renderSets.keys().next().value);
  }
  renderSets.set(setKey, set);
  // Each placement keyed by the size it needs (`edges`, else RENDER_LONG_EDGE).
  const edgeOf = k => (edges && edges[k]) || RENDER_LONG_EDGE;
  const slot = k => `${k}@${edgeOf(k)}`;
  const missing = keys.filter(k => !set.has(slot(k)));
  const all = config.placements.map(p => [p.key, p.printfileId]);
  const printfileSpecs = {
    printfiles: [
      ...new Map(config.placements.map(p => [p.printfileId, { printfile_id: p.printfileId, width: p.width, height: p.height }])).values()
    ],
    variant_printfiles: [{ variant_id: config.variantId, placements: Object.fromEntries(all) }]
  };
  const keep = blob => blob;
  // Already rendering (or rendered) for another photo: this one holds that batch too.
  for (const k of keys) {
    const owner = missing.includes(k) ? null : sourceWork.get(set.get(slot(k)));
    if (owner) hold(owner.work, holder, owner.drop);
  }
  // One batch for everything missing, so placements sharing a render share it at its one size.
  if (missing.length) {
    const group = missing;
    const work = heldWork();
    const wanted = new Set(group);
    // A pocket is cropped from the front's render, so its batch needs the front's entry.
    if (wanted.has('pocket')) wanted.add(frontPlacementKey(all));
    const entries = all.filter(([key]) => wanted.has(key));
    const batch = renderAndUploadPrintFiles(entries, {
      printfileSpecs,
      design,
      renderOne: capRenderStrategy(renderDesignBlob, {
        sink: keep,
        cap: RENDER_LONG_EDGE,
        renderOptions: { priority, nebulaPixels: NEBULA_PIXELS_LITE, signal: work.abort.signal }
      }),
      labelSink: keep,
      // A hidden logo is a fully CLEAR mark here rather than none: the compositor draws a label
      // pixel as the mark over the measured print beneath it, so a clear mark shows just the print.
      // With no file at all those pixels would be left as the blank garment -- a white patch.
      hiddenLogo: clearMark,
      allEntries: all,
      renderEdges: edges,
      // Fixed properties of the PRODUCT, never per-order choices, so they are read here exactly as
      // useMockup reads them rather than carried in `options`. Leaving them out rendered the
      // hoodies' pouch as the whole front shrunk onto it and the bucket hat's faces unwrapped
      // (2026-11-16). calibrate's `verify` cannot see this: it sends Printful and the compositor
      // the same plain file, so it tests the mapping, not which file the pipeline makes.
      pocketCrop: PRODUCT_MOCKUP_CONFIG[productId]?.pocketCrop || null,
      hatWrap: getHatWrap(PRODUCT_MOCKUP_CONFIG[productId] || {}),
      ...options
    });
    // One key per distinct render (both sleeves share one).
    const ids = new Map();
    const sources = [];
    // Forgotten the moment its last holder lets go, so a later request starts a fresh render
    // instead of joining a cancelled one.
    const drop = () => {
      for (const [k, source] of sources) if (set.get(k) === source) set.delete(k);
    };
    batch.then(
      () => (work.done = true),
      () => (work.done = true)
    );
    for (const key of group) {
      const source = batch.then(blobs => {
        const blob = blobs[key];
        if (!blob) return null;
        if (!ids.has(blob)) ids.set(blob, `src${++nextSourceId}`);
        return { key: ids.get(blob), blob };
      });
      sourceWork.set(source, { work, drop });
      sources.push([slot(key), source]);
      set.set(slot(key), source);
      // A failed render must not stay cached as the answer.
      source.catch(() => {
        if (set.get(slot(key)) === source) set.delete(slot(key));
      });
    }
    hold(work, holder, drop);
  }
  return Promise.all(keys.map(k => set.get(slot(k))));
}

let clearMarkBlob = null;
function clearMark() {
  if (!clearMarkBlob) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    clearMarkBlob = new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  }
  return clearMarkBlob;
}

function encode(width, height, data, type = 'image/jpeg') {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => {
      canvas.width = 0;
      canvas.height = 0;
      if (b) resolve(b);
      else reject(new Error('instant mockup encode failed'));
    }, type, 0.9)
  );
}

// The worker that does the pixel work (instantMockupWorker.js), or null where it cannot run --
// no module workers or no OffscreenCanvas 2D (Safari before 16.4) -- or after it has failed once,
// in which case everything is done on the page, as before.
let WORKER = null;
let workerFailed = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined';
let nextJob = 0;
const jobs = new Map();
function worker() {
  if (workerFailed) return null;
  if (WORKER) return WORKER;
  try {
    WORKER = new Worker(new URL('./instantMockupWorker.js', import.meta.url), { type: 'module' });
    WORKER.onmessage = e => {
      const job = jobs.get(e.data.id);
      jobs.delete(e.data.id);
      if (!job) return;
      if (e.data.error) job.reject(new Error(e.data.error));
      else job.resolve(e.data);
    };
    WORKER.onerror = err => {
      console.warn('[instant mockup] worker failed, compositing on the page:', err.message);
      workerFailed = true;
      WORKER = null;
      for (const job of jobs.values()) job.reject(new Error('worker failed'));
      jobs.clear();
    };
  } catch {
    workerFailed = true;
  }
  return WORKER;
}
function inWorker(message) {
  const w = worker();
  if (!w) return null;
  return new Promise((resolve, reject) => {
    const id = ++nextJob;
    jobs.set(id, { resolve, reject });
    w.postMessage({ id, base: new URL(`/instant-mockups/${message.productId}`, location.href).href, ...message });
  });
}

// One view composed with these sources (per placement, { key, blob } or null), as a JPEG Blob.
const decodedOnPage = new Map();
async function composeView(productId, configId, viewId, manifest, sources) {
  const meta = manifest.configs[configId].views[viewId];
  const job = inWorker({ type: 'compose', productId, view: meta, sources });
  if (job) {
    try {
      return (await job).blob;
    } catch (err) {
      if (!workerFailed) throw err;
    }
  }
  const view = await loadView(productId, configId, viewId);
  const pixels = await Promise.all(
    sources.map(src => {
      if (!src) return null;
      if (!decodedOnPage.has(src.key)) {
        decodedOnPage.set(src.key, pixelsOf(src.blob));
        while (decodedOnPage.size > 8) decodedOnPage.delete(decodedOnPage.keys().next().value);
      }
      return decodedOnPage.get(src.key);
    })
  );
  return encode(view.width, view.height, composeInstantMockup(view, pixels));
}

// SMALL COPIES for the product page's filmstrip (2026-12-03). A thumbnail is the same ProductPhoto
// as the hero, and it showed the full 1000px blank garment, photo and fabric mask in a 64px tile:
// three 4MB decoded images per tile, ~100MB for the hoodie's strip of eight, on the page an iPhone
// kept killing. A tile now shows THUMB_PX copies (64px x the 1.2 hover zoom x a phone's 3x pixel
// density = 230). A photo's copy is made before the photo is handed out, so a thumbnail never
// waits on it and the strip still changes on the hero's beat; a blank's only when a thumbnail asks.
const THUMB_PX = 256;
const thumbOf = new Map(); // full-size object URL -> its small copy's object URL
export function instantThumbOf(url) {
  return (url && thumbOf.get(url)) || null;
}
async function shrink(blob) {
  // resizeWidth lets the browser decode straight to the small size; where it is ignored, the
  // drawImage below does the scaling.
  const bitmap = await createImageBitmap(blob, { resizeWidth: THUMB_PX, resizeQuality: 'high' });
  const width = THUMB_PX;
  const height = Math.max(1, Math.round((bitmap.height * THUMB_PX) / bitmap.width));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  // PNG for the fabric mask, whose alpha is the point; JPEG for photos.
  const type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
  try {
    return await new Promise((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('instant thumbnail encode failed'))), type, 0.9)
    );
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
// A small copy of an object URL's image, recorded against it. A failure leaves none, and the
// thumbnail shows the full-size image as it always did.
async function addThumb(url, blob) {
  try {
    const small = await shrink(blob || (await (await fetch(url)).blob()));
    thumbOf.set(url, URL.createObjectURL(small));
  } catch (err) {
    console.warn('instant thumbnail failed', err);
  }
}
function revokeWithThumb(url) {
  URL.revokeObjectURL(url);
  const small = thumbOf.get(url);
  if (small) {
    URL.revokeObjectURL(small);
    thumbOf.delete(url);
  }
}

// The view with no print at all -- the blank shirt -- and a mask of where the fabric is, both made
// from the calibration alone (no render), once per view. A design change shows the blank shirt
// between two prints, and the "printing" shimmer is confined to the fabric by the mask.
const WHITE = { width: 1, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) };
const blanks = new Map();
const blanksReady = new Map();
function blankKey(productId, viewOrSurface, configId) {
  const config = configOf(productId, configId);
  const viewId = resolveView(productId, viewOrSurface, config?.id);
  return viewId ? `${productId}:${config.id}:${viewId}` : null;
}
// The blank and mask if they are already made, else null -- so a card mounts showing its blank.
export function peekInstantBlank(productId, viewOrSurface = 'card', configId = null, thumb = false) {
  const key = blankKey(productId, viewOrSurface, configId);
  const ready = (key && blanksReady.get(key)) || null;
  if (!ready || !thumb) return ready;
  const blank = instantThumbOf(ready.blank);
  const mask = instantThumbOf(ready.mask);
  return blank && mask ? { blank, mask } : null;
}
// `thumb`: the small copies (see THUMB_PX), made the first time a thumbnail asks.
const blankThumbs = new Map();
export function requestInstantBlank(productId, viewOrSurface = 'card', configId = null, thumb = false) {
  if (thumb) {
    const key = blankKey(productId, viewOrSurface, configId);
    if (!key) return Promise.resolve(null);
    if (!blankThumbs.has(key)) {
      blankThumbs.set(
        key,
        requestInstantBlank(productId, viewOrSurface, configId).then(async full => {
          if (!full) return null;
          await Promise.all([addThumb(full.blank), addThumb(full.mask)]);
          return { blank: instantThumbOf(full.blank) || full.blank, mask: instantThumbOf(full.mask) || full.mask };
        })
      );
    }
    return blankThumbs.get(key);
  }
  const config = configOf(productId, configId);
  const viewId = resolveView(productId, viewOrSurface, config?.id);
  if (!viewId) return Promise.resolve(null);
  const key = `${productId}:${config.id}:${viewId}`;
  if (!blanks.has(key)) {
    const promise = loadManifest(productId).then(async manifest => {
      const c = manifest.configs[config.id];
      const job = inWorker({ type: 'blank', productId, view: c.views[viewId], placements: c.placements.length });
      if (job) {
        try {
          const { blank, mask } = await job;
          return { blank: URL.createObjectURL(blank), mask: URL.createObjectURL(mask) };
        } catch (err) {
          if (!workerFailed) throw err;
        }
      }
      const view = await loadView(productId, config.id, viewId);
      const blank = await encode(view.width, view.height, composeInstantMockup(view, c.placements.map(() => WHITE)));
      const mask = new Uint8ClampedArray(view.width * view.height * 4);
      const [cx, cy, cw, ch] = view.crop;
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const i = (y * cw + x) * 4;
          if (!view.place.data[i]) continue;
          const o = ((cy + y) * view.width + cx + x) * 4;
          mask[o] = mask[o + 1] = mask[o + 2] = mask[o + 3] = 255;
        }
      }
      const maskBlob = await encode(view.width, view.height, mask, 'image/png');
      return { blank: URL.createObjectURL(blank), mask: URL.createObjectURL(maskBlob) };
    });
    blanks.set(key, promise);
    promise.then(
      b => blanksReady.set(key, b),
      err => {
        console.warn('instant blank failed', err);
        blanks.delete(key);
      }
    );
  }
  return blanks.get(key).catch(() => null);
}

const photos = new Map(); // key -> { promise, url, blob }

// WHO STILL SHOWS A PHOTO. Past MAX_PHOTOS the oldest was freed whoever was showing it, and a shop
// card that had turned to its back could not turn round again (2026-12-31). So a photo is in use
// while anyone is asking for it (heldWork's holders: their signal has not aborted) or has it up, or
// to fade from (keepInstantMockup), and only the rest are freed. What is in use is what one page
// shows, so the total stays at MAX_PHOTOS unless a page alone shows more than that.
// tests/photos.mjs checks both halves.
const shownBy = new Map(); // photo URL -> how many surfaces have it up

// Keeps a photo from being freed until the function this returns is called. Take it before letting
// go of the signal the photo was asked for with.
export function keepInstantMockup(url) {
  shownBy.set(url, (shownBy.get(url) || 0) + 1);
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    const left = shownBy.get(url) - 1;
    if (left) shownBy.set(url, left);
    else shownBy.delete(url);
    trimPhotos();
  };
}
function trimPhotos() {
  for (const [key, entry] of photos) {
    if (photos.size <= MAX_PHOTOS) return;
    if (entry.work.holders > 0 || shownBy.has(entry.url)) continue;
    photos.delete(key);
    // Not at once: a surface that has just let go may not have drawn its next picture yet.
    if (entry.url) setTimeout(revokeWithThumb, 1000, entry.url);
  }
}

// The finished photo's URL if it has already been made, else null -- lets a surface mount
// already showing it instead of popping it in a frame later.
export function peekInstantMockup(key) {
  return (key && photos.get(key)?.url) || null;
}

// The finished photo as a JPEG Blob, for uploading (Stripe's line-item image), or null.
export function instantMockupBlob(key) {
  return (key && photos.get(key)?.blob) || null;
}

// The photo's object URL (cached), or null for a product with no calibration. `renderDesignBlob`
// is StudioContext's. `background` puts the renders behind everything else in the render queue
// -- right for shop cards, which are never the thing the visitor is waiting on. `signal` (an
// AbortSignal): this caller stops wanting the photo when it aborts -- see heldWork. A photo every
// caller has let go of is cancelled and resolves null.
export function requestInstantMockup(
  productId,
  design,
  options,
  renderDesignBlob,
  { view = 'card', background = false, config: configId = null, detail = false, signal = null } = {}
) {
  const key = instantMockupKey(productId, design, options, view, configId, detail);
  if (!key || signal?.aborted) return Promise.resolve(null);
  const existing = photos.get(key);
  if (existing) {
    // Most recently used goes to the back of the eviction order.
    photos.delete(key);
    photos.set(key, existing);
    hold(existing.work, signal, existing.drop);
    signal?.addEventListener('abort', trimPhotos, { once: true });
    return existing.promise.catch(() => null);
  }
  const entry = { url: null, blob: null, promise: null, work: heldWork() };
  entry.drop = () => {
    if (photos.get(key) === entry) photos.delete(key);
  };
  hold(entry.work, signal, entry.drop);
  signal?.addEventListener('abort', trimPhotos, { once: true }); // after hold's own, which counts it out
  entry.promise = (async () => {
    const config = configOf(productId, configId);
    const viewId = resolveView(productId, view, config.id);
    const manifest = await loadManifest(productId);
    const c = manifest.configs[config.id];
    const keys = c.views[viewId].shown.map(i => c.placements[i].key);
    const rendered = await placementSources(
      productId,
      c,
      design,
      options,
      keys,
      renderDesignBlob,
      background ? PRIORITY_LOW : PRIORITY_DEFAULT,
      renderEdges(c, detail),
      entry.work.abort.signal
    );
    const sources = c.placements.map(p => (keys.includes(p.key) ? rendered[keys.indexOf(p.key)] : null));
    const blob = await composeView(productId, config.id, viewId, manifest, sources);
    // Let go of while it was being made: nothing would ever release it.
    if (photos.get(key) !== entry) return null;
    const url = URL.createObjectURL(blob);
    // The product page's photos are also its filmstrip's thumbnails: small copy first.
    if (detail) await addThumb(url, blob);
    // Let go of while the copy was being made.
    if (photos.get(key) !== entry) {
      revokeWithThumb(url);
      return null;
    }
    entry.blob = blob;
    entry.url = url;
    entry.work.done = true; // it is kept from here on, whoever lets go of it
    return entry.url;
  })();
  photos.set(key, entry);
  entry.promise.then(
    () => (entry.work.done = true),
    err => {
      entry.work.done = true;
      if (!isRenderCancelled(err)) console.warn('instant mockup failed', err);
      if (photos.get(key) === entry) photos.delete(key);
    }
  );
  trimPhotos();
  return entry.promise.catch(() => null);
}
