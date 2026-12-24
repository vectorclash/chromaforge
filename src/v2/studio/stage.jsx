// The Download panel's stage: what the file will be, in its own shape, in a box that never moves. Three versions
// changed the plate itself to the picked ratio, and each felt odd to Aaron whatever the transition: the frame, its
// crop marks and the color bar all moved with every press. The site before this one had a still box with only the
// picture changing in it, and that was right.
import React, { useEffect, useRef, useState } from 'react';
import { PRIORITY_LOW } from '../../render/renderOffThread';
import { isChunkLoadError, reloadForNewBuild } from '../../utils/staleChunk';
import { shapesFile } from './files';
import { nameOf } from './pictures';
import { PRIORITY_PLATE } from './seeds';

const vars = v => /** @type {any} */ (v);

/**
 * @param {{ design: any, renderDesignBlob: any, flight: any, vector: boolean, a: number, b: number, ratios: [number, number][] }} props
 *   `flight`: the loop's settings when that is what is being downloaded, else null. `ratios`: the ones offered, made
 *   ahead so that every press is answered at once.
 */
export function Stage({ design, renderDesignBlob, flight, vector, a, b, ratios }) {
  const box = useRef(null);
  const made = useRef(/** @type {Map<string, Promise<any>>} */ (new Map()));
  // The picture there is, and those on their way out
  const [layers, setLayers] = useState(/** @type {any[]} */ ([]));
  const seconds = flight?.seconds;
  const ramp = flight?.ramp;
  const flying = !!flight;
  const keyOf = (x, y, svg = false) =>
    svg ? 'svg' : `${flight ? 'flight ' : ''}${(x / y).toFixed(4)}`;
  const key = keyOf(a, b, vector);

  // Of this piece and these settings only
  useEffect(
    () => () => {
      const old = [...made.current.values()];
      made.current = new Map();
      // One may still be fading out
      setTimeout(
        () => old.forEach(p => p.then(v => URL.revokeObjectURL(v.url)).catch(() => {})),
        1500
      );
    },
    [design, seconds, ramp, flying]
  );

  const make = (x, y, svg, priority) => {
    const k = keyOf(x, y, svg);
    if (!made.current.has(k)) {
      const job = (async () => {
        if (svg) {
          const file = shapesFile(design, nameOf(design.seed));
          if (!file) throw new Error('no shapes');
          return { blob: file.blob, a: file.width, b: file.height, svg };
        }
        const dpr = Math.min(2, devicePixelRatio);
        const [w, h] = [box.current.clientWidth, box.current.clientHeight];
        const wide = Math.max(160, Math.min(w, (h * x) / y)) * dpr;
        const size = [Math.round(wide), Math.round((wide * y) / x)];
        if (!flight)
          return { blob: await renderDesignBlob(design, ...size, { priority }), a: x, b: y };
        const { render3DStill } = await import('../../animation3d/renderStill');
        const [width, height] = size;
        const blob = await render3DStill(design, {
          duration: seconds,
          speedRamp: ramp,
          width,
          height
        });
        return { blob, a: x, b: y };
      })().then(async ({ blob, ...v }) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.src = url;
        await img.decode().catch(() => {}); // so that it is all there when it fades in
        return { ...v, url };
      });
      made.current.set(k, job);
      job.catch(() => made.current.delete(k));
    }
    return made.current.get(k);
  };

  useEffect(() => {
    let on = true;
    (async () => {
      await new Promise(r => requestAnimationFrame(() => setTimeout(r))); // the pressed control answers first
      if (!on) return;
      try {
        const got = await make(a, b, vector, PRIORITY_PLATE);
        if (on)
          setLayers(l =>
            l.at(-1)?.url === got.url && !l.at(-1).leaving
              ? l
              : [...l.filter(v => v.url !== got.url).map(v => ({ ...v, leaving: true })), got]
          );
      } catch (e) {
        if (!on) return;
        console.warn('Download preview failed:', e);
        if (isChunkLoadError(e)) reloadForNewBuild('animation3d');
      }
      for (const [x, y] of ratios) if (on) await make(x, y, false, PRIORITY_LOW).catch(() => {});
    })();
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, key, seconds, ramp]);

  return (
    <div className="stage" data-on={layers.length > 0 || undefined}>
      <div className="stage-in" ref={box}>
        {layers.map(v => (
          <img
            key={v.url}
            src={v.url}
            alt={v.leaving ? '' : v.svg ? 'The shapes, on their own' : 'What the file will be'}
            data-leaving={v.leaving || undefined}
            data-svg={v.svg || undefined}
            style={vars({ '--a': v.a, '--b': v.b })}
            onTransitionEnd={() => v.leaving && setLayers(l => l.filter(x => x.url !== v.url))}
          />
        ))}
      </div>
    </div>
  );
}
