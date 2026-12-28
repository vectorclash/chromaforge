import React, { useEffect, useRef, useState } from 'react';
import {
  getCatalogProduct,
  getPrintfileSpecs,
  getMockupConfigForProduct,
  getGeometryPlacementOptions,
  hasTwoLegCanvas,
  mockupPlacementEntries
} from '../lib/printful';
import { useMockup, BUSY_STATUSES } from '../hooks/useMockup';
import { defaultMockupOptions } from '../lib/mockupDefaults';
import { mockupVariesByVariant } from '../lib/printfulViewPolicy';
import { keepPrintfulImage, keepFile } from './devApi';
import { Button } from './ui';
import ScrollStrip from '../components/ui/ScrollStrip';

const STATUS_TEXT = {
  rendering: 'Rendering the print files',
  creating: 'Sending to Printful',
  polling: 'Printful is making the mockup'
};

// The same thumbnail sizing the product page's filmstrip uses.
const THUMB_SIZE = { max: 80, min: 64 };

// Whether a product offers the choice of panels at all -- exactly when its product page shows
// Geometry placement (more than one panel, and not a two-leg product, where the shop always
// prints geometry on every panel), so an ad can only show what a customer could order.
function offersGeometryChoice(productId) {
  const cfg = getMockupConfigForProduct(productId);
  return getGeometryPlacementOptions(cfg).length > 1 && !hasTwoLegCanvas(cfg);
}

// Which panels of a slot's product get the geometry layer. A slot with no `geometry` (every ad
// saved before this existed, and every new slot) is the product page's default: all of them.
// The pocket follows the front, as on the product page (includesGeometry in lib/printful).
export function slotGeometry(slot) {
  const keys = getGeometryPlacementOptions(getMockupConfigForProduct(slot.productId)).map(
    o => o.key
  );
  if (!offersGeometryChoice(slot.productId) || !Array.isArray(slot.geometry)) return keys;
  return keys.filter(k => slot.geometry.includes(k));
}

// The size a slot starts on, where the first is a poor one for an ad: Printful photographs the small bandana on
// a dog, and the others on people.
const FIRST_SIZE = { 630: 'M' };

// The sizes to choose from, in the product's first color, or none where every size is the same photo: Printful
// photographs most garments once, and their sizes share their print files.
function sizeChoices({ product, variants, printfileSpecs }) {
  const sizes = variants.filter(v => v.color === variants[0].color);
  if (mockupVariesByVariant(product.id)) return sizes.length > 1 ? sizes : [];
  const cfg = getMockupConfigForProduct(product.id);
  const files = sizes.map(v => JSON.stringify(mockupPlacementEntries(printfileSpecs, v, cfg)));
  return new Set(files).size > 1 ? sizes : [];
}

// A slot's chosen photos. Ads saved before a slot could hold several have a single `photo`.
export function slotPhotos(slot) {
  const list = slot.photos ?? (slot.photo ? [slot.photo] : []);
  return list.map(p => (p.source ? p : { ...p, source: p.url }));
}

// One product in the ad, and the photos of it the ad shows -- each photo is its own beat, in the
// order chosen, so one product can carry a whole ad (flat front, flat back, on model...). Photos
// are views from a real Printful mockup of the ad's design -- generated through the product
// page's own pipeline (useMockup, with the product page's default print options), so they are the
// photos the shop would show -- or photos of your own. Either way they are copied into .ads/media.
//
// Every mockup task adds a file to the Printful library for good and counts against the
// store-wide 10-a-minute limit customers share, so a mockup is only ever made on a click. One
// made in this browser in the last 12 hours comes straight back from useMockup's cache.
// `reel` is false for a feed post, whose slides are chosen from the photos.
export default function ProductSlot({
  index,
  slot,
  design,
  catalog,
  signedIn,
  onChange,
  onRemove,
  reel = true
}) {
  const { status, error, images, elapsedSeconds, retryWaitSeconds, generate, sync } = useMockup();
  const [detail, setDetail] = useState(null); // { product, variants } + printfileSpecs
  const [loadError, setLoadError] = useState(null);
  const [keeping, setKeeping] = useState(() => new Set());
  const fileRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setLoadError(null);
    Promise.all([getCatalogProduct(slot.productId), getPrintfileSpecs(slot.productId)])
      .then(([d, specs]) => !cancelled && setDetail({ ...d, printfileSpecs: specs }))
      .catch(e => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [slot.productId]);

  const geometryOptions = getGeometryPlacementOptions(getMockupConfigForProduct(slot.productId));
  const geometryOn = slotGeometry(slot);
  const geometryKey = geometryOn.join(',');
  const toggleGeometry = key =>
    onChange(s => {
      const on = slotGeometry(s);
      const next = on.includes(key) ? on.filter(k => k !== key) : [...on, key];
      // Back to "all" is stored as no choice at all, so the slot reads as the product page's default.
      return { ...s, geometry: next.length === geometryOptions.length ? undefined : next };
    });

  const sizes = detail ? sizeChoices(detail) : [];
  const size = slot.size ?? FIRST_SIZE[slot.productId];
  const variant = sizes.find(v => v.size === size) ?? detail?.variants[0];

  // Transparent 2000px PNGs: Printful cuts the product (and the model) out itself, which is what
  // the Cutout framing places. Cached separately from the shop's JPGs.
  const mockupArgs = () => ({
    product: detail.product,
    printfileSpecs: detail.printfileSpecs,
    variant,
    design,
    ...defaultMockupOptions(slot.productId),
    geometryPlacements: new Set(geometryOn),
    format: 'png',
    width: 2000,
    maxViews: Infinity
  });

  // Shows a mockup already made for this product, design and geometry choice, without spending a
  // task (or clears the strip when none exists, so a changed choice needs a Generate click).
  const designKey = design ? JSON.stringify(design) : '';
  useEffect(() => {
    if (detail && design) sync(mockupArgs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, designKey, geometryKey, variant?.id]);

  const photos = slotPhotos(slot);

  // A photo takes its place in the order the moment it is chosen, and gets its url once its file
  // is in .ads/media -- downloads finish in any order, and the ad must play in the order picked.
  // Updates go through a function of the slot as it is THEN, for the same reason.
  const keep = async (source, store) => {
    const seed = source.startsWith('own:') ? null : (design?.seed ?? null);
    setKeeping(k => new Set(k).add(source));
    onChange(s => ({
      ...s,
      photo: undefined,
      photos: [...slotPhotos(s), { url: null, seed, source }]
    }));
    try {
      const url = await store();
      onChange(s => ({
        ...s,
        photos: slotPhotos(s).map(p => (p.source === source && !p.url ? { ...p, url } : p))
      }));
    } catch (e) {
      setLoadError(e.message);
      onChange(s => ({ ...s, photos: slotPhotos(s).filter(p => p.source !== source || p.url) }));
    } finally {
      setKeeping(k => {
        const next = new Set(k);
        next.delete(source);
        return next;
      });
    }
  };
  const removeAt = i =>
    onChange(s => ({ ...s, photo: undefined, photos: slotPhotos(s).filter((_, k) => k !== i) }));
  const move = (i, by) =>
    onChange(s => {
      const list = [...slotPhotos(s)];
      const j = i + by;
      if (j < 0 || j >= list.length) return s;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...s, photo: undefined, photos: list };
    });
  const toggleView = view => {
    const at = photos.findIndex(p => p.source === view.mockup_url);
    if (at >= 0) removeAt(at);
    else if (!keeping.has(view.mockup_url))
      keep(view.mockup_url, () => keepPrintfulImage(view.mockup_url));
  };

  const busy = BUSY_STATUSES.includes(status);
  const staleSeed = design && photos.some(p => p.seed && p.seed !== design.seed);

  return (
    <div className=" border border-(--line)  p-3">
      <div className="flex items-center gap-2">
        <span className="w-5 shrink-0 text-xs text-(--dim)">{index + 1}</span>
        <select
          className="min-w-0 flex-1  border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
          value={slot.productId}
          onChange={e =>
            onChange(s => ({
              ...s,
              productId: Number(e.target.value),
              photo: undefined,
              photos: [],
              geometry: undefined,
              size: undefined
            }))
          }
        >
          {catalog.map(p => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="px-2 text-(--dim) hover:text-(--fg)"
          onClick={onRemove}
          aria-label="Remove product"
        >
          ✕
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-(--dim)">
        <Button
          size="sm"
          disabled={!detail || !design || !signedIn || busy}
          onClick={() => generate(mockupArgs())}
          title={signedIn ? '' : 'Sign in to generate mockups'}
        >
          {status === 'completed' ? 'Mockup ready' : busy ? 'Working…' : 'Generate mockup'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
          Own photo
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={e => {
            const files = [...(e.target.files || [])];
            e.target.value = '';
            files.forEach((file, n) =>
              keep(`own:${Date.now()}:${n}:${file.name}`, () => keepFile(file))
            );
          }}
        />
      </div>

      {sizes.length > 0 && (
        <label className="mt-3 flex items-center justify-between gap-3 text-xs">
          <span className="shrink-0 text-(--dim)">Size in the photos</span>
          <select
            className="min-w-0 border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
            value={variant.size}
            disabled={busy}
            onChange={e => {
              const picked = e.target.value;
              onChange(s => ({ ...s, size: picked }));
            }}
          >
            {sizes.map(v => (
              <option key={v.id} value={v.size}>
                {v.size}
              </option>
            ))}
          </select>
        </label>
      )}

      {offersGeometryChoice(slot.productId) && (
        <div className="mt-3 text-xs">
          <div className="flex items-start justify-between gap-3">
            <span className="shrink-0 pt-0.5 text-(--dim)">Geometry on</span>
            <div className="flex flex-wrap justify-end gap-1" role="group" aria-label="Geometry on">
              {geometryOptions.map(({ key, label }) => {
                const on = geometryOn.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on}
                    disabled={busy}
                    onClick={() => toggleGeometry(key)}
                    className={` px-2 py-0.5 ${on ? 'bg-(--fg) text-(--bg)!' : 'text-(--dim) hover:text-(--fg)'} disabled:opacity-50`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {busy && (
        <p className="mt-2 text-xs text-(--dim)">
          {status === 'queued'
            ? `Printful is busy, retrying in ${retryWaitSeconds ?? '…'}s`
            : `${STATUS_TEXT[status]} · ${elapsedSeconds}s`}
        </p>
      )}
      {(error || loadError) && <p className="mt-2 text-xs ad-wrong">{error || loadError}</p>}

      {status === 'completed' && images.length > 0 && (
        <>
          <p className="mt-3 text-xs text-(--dim)">
            Click views to add them, in the order they should play.
          </p>
          <ScrollStrip
            className="mt-1.5"
            railClassName="px-0.5 py-0.5"
            itemSize={THUMB_SIZE}
            dragToScroll
          >
            {images.map(view => {
              const order = photos.findIndex(p => p.source === view.mockup_url);
              const saving = keeping.has(view.mockup_url);
              return (
                <button
                  key={view.mockup_url}
                  type="button"
                  onClick={() => toggleView(view)}
                  aria-pressed={order >= 0}
                  className="relative text-left"
                  style={{ width: 'var(--strip-item, 80px)' }}
                  title={view.display_name}
                >
                  <img
                    src={view.mockup_url}
                    alt=""
                    draggable={false}
                    className={`aspect-square w-full bg-(--raise) object-contain ring-2 ${
                      order >= 0 ? 'ring-(--fg)' : 'ring-transparent hover:ring-(--line)'
                    } ${saving ? 'opacity-50' : ''}`}
                  />
                  {order >= 0 && (
                    <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center bg-(--fg) px-1 text-[11px] font-bold text-(--bg)!">
                      {order + 1}
                    </span>
                  )}
                  <span className="mt-1 block truncate text-[10px] text-(--dim)">
                    {saving ? 'Saving…' : view.display_name}
                  </span>
                </button>
              );
            })}
          </ScrollStrip>
        </>
      )}

      <div className="mt-3">
        {photos.length ? (
          <>
            <p className="mb-1.5 text-xs text-(--dim)">
              {reel ? 'In the ad, in order' : 'Chosen photos, ready to add as slides'}
              {staleSeed && <span className="ad-wrong"> · some show a different piece</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <div key={p.source} className="group relative">
                  {p.url ? (
                    <img
                      src={p.url}
                      alt=""
                      className={`h-16 w-16  bg-(--raise) object-contain ${p.seed && design && p.seed !== design.seed ? 'opacity-50' : ''}`}
                    />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center bg-(--raise) text-[10px] text-(--dim)">
                      Saving…
                    </div>
                  )}
                  <span className="absolute left-1 top-1  bg-(--bg) px-1 text-[10px] text-(--fg)">
                    {i + 1}
                  </span>
                  <div className="absolute inset-x-0 bottom-0 hidden justify-between bg-(--bg) text-[11px] group-hover:flex">
                    <button
                      type="button"
                      className="px-1.5 hover:underline"
                      onClick={() => move(i, -1)}
                      aria-label="Earlier"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="px-1.5 hover:underline"
                      onClick={() => removeAt(i)}
                      aria-label="Remove"
                    >
                      ✕
                    </button>
                    <button
                      type="button"
                      className="px-1.5 hover:underline"
                      onClick={() => move(i, 1)}
                      aria-label="Later"
                    >
                      ›
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-xs text-(--dim)">No photos yet.</p>
        )}
      </div>
    </div>
  );
}
