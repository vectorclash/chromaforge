import React, { useEffect, useRef, useState } from 'react';
import {
  FEED_W,
  FEED_H,
  SLIDE_LABELS,
  createFlightLoop,
  flightOptions,
  flightText,
  renderStillSlide
} from './feedPost';

// The feed post as Instagram shows it: one slide at a time in a 4:5 frame, with the carousel's
// count and dots. Still slides are rendered at full size by the same function the post uses, so
// the preview is the file. The flight clip plays live from the 3D scene (cached path) instead of
// being encoded, which only happens on export.

// The flight, looping, at half of `width` x `height`, with the slide's own length, ramp and
// objects. Also the Flight mode's preview. `clock`, when given, says which second to draw each
// frame (the Flight mode's music); without one it plays on its own from the start.
// `frozen`: hold the last frame and draw nothing (while an export renders on the same GPU: an
// idle preview still redrew the whole flight every animation frame).
// Draws of one unchanged moment before a still preview stops redrawing (see the tick below).
const SETTLE_FRAMES = 8;
// `text`: the Flight mode's words ({ title }), drawn on a full-size layer over the flight.
export function FlightPlayer({
  design,
  options,
  width,
  height,
  clock = null,
  frozen = false,
  text = null
}) {
  const host = useRef(null);
  const [error, setError] = useState(null);
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  const key = JSON.stringify([design, options, width, height, text]);
  useEffect(() => {
    let loop = null;
    let raf = 0;
    let cancelled = false;
    let layer = null;
    setError(null);
    Promise.all([
      createFlightLoop(design, width / 2, height / 2, options),
      text ? flightText(design, options, width, height, text) : null
    ])
      .then(([l, overlay]) => {
        if (cancelled) return l.dispose();
        loop = l;
        Object.assign(l.canvas.style, { width: '100%', height: '100%', display: 'block' });
        host.current?.appendChild(l.canvas);
        // The text at the export's size, so it is as sharp as the file (the flight is half size).
        if (overlay) {
          layer = document.createElement('canvas');
          layer.width = width;
          layer.height = height;
          Object.assign(layer.style, {
            position: 'absolute',
            inset: '0',
            width: '100%',
            height: '100%',
            pointerEvents: 'none'
          });
          host.current?.appendChild(layer);
        }
        const drawFrame = t => {
          l.draw(t);
          if (layer) {
            const g = layer.getContext('2d');
            g.clearRect(0, 0, width, height);
            overlay.draw(g, t);
          }
        };
        const t0 = performance.now();
        let drawn = false;
        let lastT = NaN;
        let still = 0; // frames drawn in a row at the same time
        const tick = now => {
          const t = clockRef.current ? clockRef.current() : (now - t0) / 1000;
          if (t !== lastT) still = 0;
          lastT = t;
          // A paused (or scrubbed-and-left) preview stops drawing once it has settled: the plate
          // cache refines over a few frames after a jump, so the same moment is drawn SETTLE_FRAMES
          // times, then left on screen. It used to redraw the same frame every refresh.
          if ((!frozenRef.current || !drawn) && still < SETTLE_FRAMES) {
            drawFrame(t);
            still++;
          }
          drawn = true;
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      })
      .catch(e => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      loop?.dispose();
      layer?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <div ref={host} className="absolute inset-0">
      {error && (
        <p className="flex h-full items-center justify-center p-6 text-center text-sm ad-wrong">
          {error}
        </p>
      )}
    </div>
  );
}

export default function FeedPreview({
  slides,
  design,
  title = null,
  images,
  index,
  onIndex,
  showIg
}) {
  // url of each rendered still, by slide content; cleared when the design changes.
  const cache = useRef(new Map());
  const designKey = design ? JSON.stringify([design, title]) : '';
  const [, bump] = useState(0);
  const [failed, setFailed] = useState(null);

  useEffect(() => {
    const c = cache.current;
    return () => {
      for (const v of c.values()) if (v.url) URL.revokeObjectURL(v.url);
      c.clear();
    };
  }, [designKey]);

  // Keyed by the design too, so a render that finishes after the design changed lands under a key
  // nothing asks for, rather than as the new design's slide.
  const keyOf = s => `${designKey}|${s.type}|${s.url ?? ''}`;
  const slide = slides[index] ?? null;
  const liveDesign = useRef(designKey);
  liveDesign.current = designKey;

  // Render the slide on screen, then its neighbours, one at a time. A render that has started
  // always finishes and is kept: a new run of this effect (a photo arriving, the slide changing)
  // skips the slide it finds in progress, so throwing that result away left it on "Rendering…".
  useEffect(() => {
    if (!design || !slides.length) return;
    let cancelled = false;
    const order = [index, index + 1, index - 1].filter(i => i >= 0 && i < slides.length);
    (async () => {
      for (const i of order) {
        const s = slides[i];
        const key = keyOf(s);
        if (s.type === 'flight' || cache.current.has(key)) continue;
        if (s.type === 'photo' && !images.get(s.url)) continue;
        cache.current.set(key, { url: null });
        try {
          const c = await renderStillSlide(s, design, images.get(s.url) ?? null, { title });
          const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
          c.width = 0;
          if (!blob) throw new Error('The slide could not be encoded.');
          if (!key.startsWith(`${liveDesign.current}|`)) {
            cache.current.delete(key);
            return;
          }
          cache.current.set(key, { url: URL.createObjectURL(blob) });
          bump(n => n + 1);
        } catch (e) {
          cache.current.delete(key);
          if (!cancelled) setFailed(e.message);
        }
        // Let the page breathe between renders.
        await new Promise(r => setTimeout(r, 0));
        if (cancelled) return;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designKey, index, slides.map(keyOf).join(','), images]);

  const shown = slide && cache.current.get(keyOf(slide))?.url;
  const n = slides.length;

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div
        className="w-[min(100%,calc(70dvh*0.8))] overflow-hidden bg-black "
        style={{ maxWidth: 600 }}
      >
        {showIg && (
          <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm font-bold text-white">
            <span className="h-7 w-7 rounded-full bg-gradient-to-br from-fuchsia-500 to-amber-300" />
            chromaforge.app
            <span className="ml-auto text-(--dim)">···</span>
          </div>
        )}
        <div className="relative isolate" style={{ aspectRatio: `${FEED_W} / ${FEED_H}` }}>
          {!design && (
            <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-(--dim)">
              Choose a piece to start.
            </p>
          )}
          {design && !slide && (
            <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-(--dim)">
              Add a slide.
            </p>
          )}
          {design && slide?.type === 'flight' && (
            <FlightPlayer
              design={design}
              options={flightOptions(slide, design)}
              width={FEED_W}
              height={FEED_H}
            />
          )}
          {design && slide && slide.type !== 'flight' && shown && (
            <img
              src={shown}
              alt={SLIDE_LABELS[slide.type]}
              className="absolute inset-0 h-full w-full animate-fade-in"
            />
          )}
          {design && slide && slide.type !== 'flight' && !shown && (
            <p className="absolute left-3 top-3  bg-black/60 px-2 py-1 text-xs text-white">
              {slide.type === 'photo' && !images.get(slide.url)
                ? 'Loading the photo…'
                : 'Rendering…'}
            </p>
          )}
          {n > 1 && (
            <span className="absolute right-3 top-3  bg-black/60 px-2.5 py-0.5 text-xs font-bold tabular-nums text-white">
              {index + 1}/{n}
            </span>
          )}
          {index > 0 && (
            <button
              type="button"
              onClick={() => onIndex(index - 1)}
              aria-label="Previous slide"
              className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center bg-(--bg) font-black text-(--fg)!"
            >
              ‹
            </button>
          )}
          {index < n - 1 && (
            <button
              type="button"
              onClick={() => onIndex(index + 1)}
              aria-label="Next slide"
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center bg-(--bg) font-black text-(--fg)!"
            >
              ›
            </button>
          )}
          {showIg && (
            // The profile grid shows a 3:4 crop of a 4:5 post: a little off each side.
            <div
              className="pointer-events-none absolute inset-y-0 border-x-2 border-dashed border-sky-300/70"
              style={{
                left: `${((1 - (FEED_H * 0.75) / FEED_W) / 2) * 100}%`,
                right: `${((1 - (FEED_H * 0.75) / FEED_W) / 2) * 100}%`
              }}
            />
          )}
        </div>
        <div className="flex items-center justify-center gap-1.5 py-2.5">
          {n > 1 &&
            slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Slide ${i + 1}`}
                onClick={() => onIndex(i)}
                className={`h-1.5 w-1.5 rounded-full ${i === index ? 'bg-white' : 'bg-white/35'}`}
              />
            ))}
        </div>
      </div>
      <p className="text-xs text-(--dim)">
        {slide?.type === 'flight'
          ? `Flight clip: a ${flightOptions(slide, design).seconds}s loop, rendered in full when you export or post.`
          : showIg
            ? 'The dashed lines show the 3:4 crop the profile grid uses.'
            : ' '}
      </p>
      {failed && <p className="text-xs ad-wrong">A slide failed to render: {failed}</p>}
    </div>
  );
}
