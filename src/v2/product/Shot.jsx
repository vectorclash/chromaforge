// A product photo. A new piece prints onto it: the old print clears to the bare product, then the new one climbs
// it in blocks. The product, whoever wears it and the background are the same pixels in both, so only the print
// is seen to move. When the page opens the bare product fades in and its print climbs it, and that is all. Another view of the same piece simply comes down over this one.
import React, { useEffect, useRef, useState } from 'react';
import { animate, calm, clamp01, play, tempo } from '../motion';
import { Making } from '../parts';
import { blocks, FADE } from '../studio/plate';
import { color, time } from '../tokens';

const load = async url => {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
};
const SLOW = 0.8;
const ORDER = {
  any: b => b.t,
  climb: (b, h) => (1 - (b.y + b.h / 2) / h) * 0.75 + b.t * 0.25
};

/**
 * `url` is the finished photo, `bare` the product with no print on it, `mask` where
 * its print goes, `palette` the new piece's colors, `waiting` whether `url` is still the last
 * piece's, `view` which photo it is.
 * @param {{ url?: string, bare?: string, mask?: string, palette: string[], waiting?: boolean, view: string, label: string }} props
 */
export default function Shot({ url, bare, mask = null, palette, waiting = false, view, label }) {
  const canvas = useRef(null);
  const now = useRef({ img: null, src: null, view: null, printed: false });
  const src = (!waiting && url) || bare;
  const print = src === url;
  // Squares say a print is being made: at once where one has just been cleared for it, but on the way in only
  // if it is slow
  const [begun, setBegun] = useState('blank'); // then 'bare', then 'printed'
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting && begun !== 'blank') return setSlow(false);
    const t = setTimeout(() => setSlow(true), 1000 * tempo() * SLOW);
    return () => clearTimeout(t);
  }, [waiting, begun]);

  useEffect(() => {
    const c = canvas.current;
    const fit = () => {
      const px = Math.min(1400, Math.round(c.clientWidth * Math.min(2, devicePixelRatio)));
      if (!px || c.width === px) return;
      c.width = px;
      c.height = px;
      if (now.current.img) c.getContext('2d').drawImage(now.current.img, 0, 0, px, px);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => {
      ro.disconnect();
      c.width = c.height = 0; // its pixels go now, not whenever the browser next clears up
    };
  }, []);

  useEffect(() => {
    if (!src || now.current.src === src) return undefined;
    let on = true;
    let stop = () => {};
    load(src).then(
      img => {
        const c = canvas.current;
        if (!on || !c?.width) return; // gone, or going
        const g = c.getContext('2d');
        const was = now.current;
        // The first thing up, and the bare product when the page opens, are just there
        const first = !was.img;
        const turning = was.view !== view && print && was.printed;
        now.current = { img, src, view, printed: print };
        setBegun(b => (print ? 'printed' : b === 'blank' ? 'bare' : b));
        const [w, k] = [c.width, img.width / c.width];
        if (first || calm()) {
          g.drawImage(img, 0, 0, w, w);
          if (first) animate(c, [{ opacity: 0 }, { opacity: 1 }], time.press[0], 'linear');
          return;
        }
        const order = print && !turning ? ORDER.climb : ORDER.any;
        const secs = print && !turning ? time.blocks[0] * 1.6 : time.blocks[0] * 0.7;
        const cells = blocks(w, w, turning ? 9 : 16).map(b => ({ ...b, at: order(b, w), p: 0 }));
        stop = play(t => {
          for (const b of cells) {
            const p = clamp01((t - b.at * secs) / FADE);
            if (p <= b.p) continue;
            // Laid over what is already part way there, so the two add up to p
            g.globalAlpha = (p - b.p) / (1 - b.p);
            g.drawImage(img, b.x * k, b.y * k, b.w * k, b.h * k, b.x, b.y, b.w, b.h);
            b.p = p;
          }
          g.globalAlpha = 1;
          if (t < secs + FADE) return false;
          // Whole, without a seam where a block's edge fell inside a pixel
          g.drawImage(img, 0, 0, w, w);
          return true;
        });
      },
      () => {}
    );
    return () => {
      on = false;
      stop();
    };
  }, [src, view, print]);

  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className={begun === 'blank' && slow ? 'shot-late' : undefined}
        style={{ background: color.white[0] }}
      />
      <Making
        on={waiting && (begun === 'printed' || (begun === 'bare' && slow))}
        palette={palette}
        mask={mask}
      />
    </>
  );
}
