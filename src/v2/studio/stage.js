// What the studio's plate holds and in what shape: the artwork at a download's ratio, or the SVG on its own. A choice
// is made ready first, then the frame and what is in it change in one commit. Changing the frame at once left the
// old picture in the new shape until the new one came (Aaron: "it just feels weird somehow"). Every shape is made
// ahead while the panel is open, and the change is always the same short glide, one picture fading into the other:
// waiting on some and cutting on the rest still felt odd ("sometimes loading, but usually instant").
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { PRIORITY_LOW } from '../../render/renderOffThread';
import { calm, tempo } from '../motion';
import { curve, time } from '../tokens';
import { shapesFile } from './files';
import { picture } from './plate';
import { nameOf } from './pictures';

const LATE = 500; // then squares come over the old one

// The size the plate will be, by the same rules as .plate: a ratio inside its window, or all of a phone's screen. On a
// phone the window itself changes with it (.over[data-sheet]), so it is put that way to be measured, and put back.
function sizeAt(win, ratio, full) {
  const over = /** @type {HTMLElement | null} */ (win.closest('.over'));
  const was = over?.hasAttribute('data-sheet');
  over?.toggleAttribute('data-sheet', !full);
  const s = getComputedStyle(win);
  const w = win.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  const h = win.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom);
  over?.toggleAttribute('data-sheet', was);
  if (full) return [w, h];
  const wide = Math.min(w, h * ratio);
  return [wide, wide / ratio];
}

/**
 * @param {{ design: any, a: number, b: number, full: boolean, ahead: [number, boolean][] | null, vector: boolean, atOnce: boolean, window: { current: HTMLElement | null }, renderDesignBlob: any }} o
 *   `ahead`: the shapes to make ready, [ratio, full][], or null.
 *   `full`: a phone's whole screen, whatever the ratio. `atOnce`: a flight is what shows, and it redraws itself
 */
export function useStage({
  design,
  a,
  b,
  full,
  ahead,
  vector,
  atOnce,
  window: win,
  renderDesignBlob
}) {
  const [stage, setStage] = useState({ a, b, full, svg: '', fit: null });
  const [late, setLate] = useState(false);
  const now = useRef(stage);
  now.current = stage;
  const svgUrl = useRef('');
  const made = useRef(/** @type {Map<string, any>} */ (new Map())); // `w x h` -> { img, m }, of this piece
  const from = useRef(/** @type {DOMRect | null} */ (null));
  const glide = useRef(/** @type {Animation | null} */ (null));
  const plateOf = () => /** @type {HTMLElement} */ (win.current.querySelector('.plate'));
  const pixels = (ratio, all) => {
    const dpr = Math.min(2, devicePixelRatio);
    return sizeAt(win.current, ratio, all).map(v => Math.round(v * dpr));
  };
  // A new piece: none of these are of it
  useEffect(
    () => () => {
      const old = [...made.current.values()];
      made.current.clear();
      setTimeout(() => old.forEach(p => p.img.close()), 1000); // one may be on its way to the plate
    },
    [design]
  );
  const making = !!ahead;
  useEffect(() => {
    if (!making) return undefined;
    const gone = new AbortController();
    const start = setTimeout(async () => {
      for (const [ratio, all] of ahead) {
        if (gone.signal.aborted || !win.current) return;
        const [w, h] = pixels(ratio, all);
        if (made.current.has(`${w} ${h}`)) continue;
        try {
          const got = await picture(design, w, h, renderDesignBlob, gone.signal, PRIORITY_LOW);
          if (gone.signal.aborted) return got.img.close();
          made.current.set(`${w} ${h}`, got);
        } catch {
          return; // made when it is asked for, then
        }
      }
    }, 150);
    return () => {
      gone.abort();
      clearTimeout(start);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, making]);
  // From where the plate was to where it is now
  useLayoutEffect(() => {
    const was = from.current;
    from.current = null;
    if (!was || calm()) return;
    const el = plateOf();
    const to = el.getBoundingClientRect();
    if (Math.abs(was.width - to.width) < 2 && Math.abs(was.height - to.height) < 2) return;
    const size = r => ({ width: `${r.width}px`, height: `${r.height}px` });
    Object.assign(el.style, size(was));
    const at = el.getBoundingClientRect(); // where the page itself puts a plate of the old size
    Object.assign(el.style, { width: '', height: '' });
    glide.current = el.animate(
      [
        { ...size(was), translate: `${was.left - at.left}px ${was.top - at.top}px` },
        { ...size(to), translate: '0px 0px' }
      ],
      { duration: time.open[0] * 1000 * tempo(), easing: `cubic-bezier(${curve})` }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  useEffect(() => {
    const old = now.current;
    const swap = next => {
      const was = svgUrl.current;
      svgUrl.current = next.svg;
      from.current = plateOf().getBoundingClientRect();
      glide.current?.cancel(); // the plate below measures itself where it is going
      flushSync(() => setStage(next));
      if (was) setTimeout(() => URL.revokeObjectURL(was), 1000);
    };
    if (!vector && (atOnce || calm())) {
      if (old.svg || old.full !== full || old.a !== a || old.b !== b)
        queueMicrotask(() => swap({ a, b, full, svg: '', fit: null }));
      return undefined;
    }
    const same = old.full === full && (full || Math.abs(old.a / old.b / (a / b) - 1) < 0.005);
    if (!vector && same && !old.svg) return undefined;
    const gone = new AbortController();
    const slow = setTimeout(() => setLate(true), LATE * tempo());
    (async () => {
      // The pressed control answers first
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
      if (gone.signal.aborted) return;
      if (vector) {
        const file = shapesFile(design, nameOf(design.seed));
        if (!file) return swap({ a, b, full, svg: '', fit: null });
        const svg = URL.createObjectURL(file.blob);
        const img = new Image();
        img.src = svg;
        await img.decode().catch(() => {});
        if (gone.signal.aborted) return URL.revokeObjectURL(svg);
        return swap({ a: file.width, b: file.height, full, svg, fit: null });
      }
      const [w, h] = pixels(a / b, full);
      const key = `${w} ${h}`;
      if (!made.current.has(key)) {
        const got = await picture(design, w, h, renderDesignBlob, gone.signal);
        if (gone.signal.aborted) return got.img.close();
        made.current.set(key, got);
      }
      return swap({
        a,
        b,
        full,
        svg: '',
        // The SVG covered the plate, so the picture under it is not what this one takes over from
        fit: { design, ...made.current.get(key), fades: !old.svg }
      });
    })()
      // It could not be made ahead: the plate draws it in place, as it does for a resized window
      .catch(() => !gone.signal.aborted && swap({ a, b, full, svg: '', fit: null }))
      .finally(() => {
        clearTimeout(slow);
        if (!gone.signal.aborted) setLate(false);
      });
    return () => {
      gone.abort();
      clearTimeout(slow);
      setLate(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, a / b, full, vector, atOnce]);
  return { ...stage, late };
}
