// A saved piece's picture. The stored thumbnail (640px) comes first; where the page shows it larger than that, the
// piece is drawn again from its seed at the size it is shown, and laid over it. They are the same composition. So is
// a piece whose thumbnail is missing or refused: a card is never left blank.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import GalleryThumbnail from '../components/ui/GalleryThumbnail';
import { useStudio } from '../context/StudioContext';
import { getThumbnailUrl } from '../lib/designs';
import { flightDesignOf, is3DAnimation } from '../lib/savedAnimation';
import { PRIORITY_LOW } from '../render/renderOffThread';
import { calm, tempo } from './motion';
import { time } from './tokens';

const STORED = 720; // it is 640: a little larger is not worth drawing again
const drawn = new Map(); // `id size` -> its address, for the visit

const met = new Set(); // pieces already seen this visit: they are just there
const STAND = 1000 * (time.open[0] + time.step[0]);

// Until its picture is in, a piece stands there as bars of its own colors; then they lift off it
export function Bars({ id, palette, nth }) {
  const own = useRef(null);
  const [step, setStep] = useState(() => (met.has(id) || calm() ? 'gone' : 'up'));
  useLayoutEffect(() => {
    if (step === 'gone') return undefined;
    const wait = Math.min(nth, 14) * 0.5 * time.step[0] * 1000;
    const since = performance.now();
    let t = 0;
    const lift = () => {
      const left = Math.max(0, (wait + STAND) * tempo() - (performance.now() - since));
      clearTimeout(t);
      t = window.setTimeout(() => {
        met.add(id);
        setStep('off');
        const all = time.open[0] + time.step[0] * palette.length;
        t = window.setTimeout(() => setStep('gone'), all * 1000 * tempo() + 60);
      }, left);
    };
    const el = own.current.parentElement;
    const img = el.querySelector('img');
    if (img?.complete && img.naturalWidth) lift();
    el.addEventListener('load', lift, { capture: true, once: true });
    return () => {
      clearTimeout(t);
      el.removeEventListener('load', lift, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (step === 'gone') return null;
  return (
    <span
      ref={own}
      className="bars"
      data-off={step === 'off' || undefined}
      style={/** @type {any} */ ({ '--n': Math.min(nth, 14) })}
      aria-hidden="true"
    >
      {palette.map((c, i) => (
        // In no order, but the same for a piece every time
        <i
          key={i}
          style={/** @type {any} */ ({ background: c, '--at': (i * 3 + 1) % palette.length })}
        />
      ))}
    </span>
  );
}

/** @param {{ row: any, palette?: string[], nth?: number }} props `palette`: it arrives as bars of these, the `nth` to do so */
export default function SavedPic({ row, palette = undefined, nth = 0 }) {
  const { renderDesignBlob } = useStudio();
  const box = useRef(null);
  const [sharp, setSharp] = useState(null);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const el = box.current;
    const px = Math.ceil((el.clientWidth * Math.min(2, devicePixelRatio)) / 80) * 80;
    // A flight's thumbnail is a frame of it, which its seed alone would not give
    const flies = is3DAnimation(row.data);
    const from = flies ? flightDesignOf(row.data) : row.data;
    if (!from?.seed || (!lost && (px <= STORED || flies))) return undefined;
    const key = `${row.id} ${px}`;
    if (drawn.has(key)) return setSharp(drawn.get(key));
    const gone = new AbortController();
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const { seed, colors = [], settings = null } = from;
        renderDesignBlob({ seed, colors, settings }, px, px, {
          highDensity: true,
          priority: PRIORITY_LOW,
          signal: gone.signal
        }).then(
          blob => {
            if (!blob || gone.signal.aborted) return;
            drawn.set(key, URL.createObjectURL(blob));
            setSharp(drawn.get(key));
          },
          () => {} // the thumbnail stays
        );
      },
      { rootMargin: '400px' }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      gone.abort();
    };
  }, [row, lost, renderDesignBlob]);
  return (
    <span className="pic" ref={box}>
      {palette && <Bars key={row.id} id={row.id} palette={palette} nth={nth} />}
      {getThumbnailUrl(row.user_id, row.id) && (
        <GalleryThumbnail design={row} className="" onFail={() => setLost(true)} />
      )}
      {sharp && <img className="pic-sharp" src={sharp} alt="" />}
    </span>
  );
}
