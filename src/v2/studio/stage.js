// What the studio's plate holds and in what shape: the artwork at a download's ratio, or the SVG on its own. A choice
// is made ready first, then the frame and what is in it change in one commit. Changing the frame at once left the
// old picture in the new shape until the new one came (Aaron: "it just feels weird somehow").
import { useEffect, useRef, useState } from 'react';
import { calm, tempo } from '../motion';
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
 * @param {{ design: any, a: number, b: number, full: boolean, vector: boolean, atOnce: boolean, window: { current: HTMLElement | null }, renderDesignBlob: any }} o
 *   `full`: a phone's whole screen, whatever the ratio. `atOnce`: a flight is what shows, and it redraws itself
 */
export function useStage({ design, a, b, full, vector, atOnce, window: win, renderDesignBlob }) {
  const [stage, setStage] = useState({ a, b, full, svg: '', fit: null });
  const [late, setLate] = useState(false);
  const now = useRef(stage);
  now.current = stage;
  const kept = useRef({ url: '', img: null });
  useEffect(() => {
    const old = now.current;
    const swap = next => {
      const was = kept.current;
      kept.current = { url: next.svg, img: next.fit?.img ?? null };
      setStage(next);
      // Once nothing shows them any more
      setTimeout(() => {
        if (was.url && was.url !== next.svg) URL.revokeObjectURL(was.url);
        was.img?.close();
      }, 1000);
    };
    if (!vector && (atOnce || calm())) {
      if (old.svg || old.full !== full || old.a !== a || old.b !== b)
        swap({ a, b, full, svg: '', fit: null });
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
      const dpr = Math.min(2, devicePixelRatio);
      const [w, h] = sizeAt(win.current, a / b, full).map(v => Math.round(v * dpr));
      const got = await picture(design, w, h, renderDesignBlob, gone.signal);
      if (gone.signal.aborted) return got.img.close();
      return swap({ a, b, full, svg: '', fit: { design, ...got } });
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
