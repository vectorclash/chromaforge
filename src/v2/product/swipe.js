// A sideways swipe on a photo. It counts as soon as it is clearly sideways, not when the finger lifts: nothing
// follows the finger, so waiting would feel like nothing had happened. One swipe, one photo.
import { useEffect, useRef } from 'react';

const FAR = 24; // how far across, in px, before it is a swipe
const SLOP = 8; // how far any way before it is decided which way it goes

/**
 * `onSwipe` is given 1 for the next photo (a finger going left) and -1 for the one before. Up and down stays the
 * page's own scroll, and two fingers, or a page already zoomed in, stay the browser's.
 * @param {{ current: HTMLElement | null }} ref
 * @param {(by: 1 | -1) => void} onSwipe
 */
export function useSwipe(ref, onSwipe) {
  const swiped = useRef(onSwipe);
  useEffect(() => {
    swiped.current = onSwipe;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let from = null; // where the finger came down, until it is known not to be a swipe
    const down = e => {
      const [t] = e.touches;
      const alone = e.touches.length === 1 && (window.visualViewport?.scale ?? 1) < 1.01;
      from = alone ? { x: t.clientX, y: t.clientY, across: false, done: false } : null;
    };
    const move = e => {
      if (!from) return;
      // Not cancelable: the page is already scrolling
      if (e.touches.length > 1 || !e.cancelable) return void (from = null);
      const x = e.touches[0].clientX - from.x;
      const y = e.touches[0].clientY - from.y;
      if (!from.across) {
        if (Math.hypot(x, y) < SLOP) return;
        if (Math.abs(x) < Math.abs(y) * 1.2) return void (from = null);
        from.across = true;
      }
      e.preventDefault(); // or the page would drift up and down under it
      if (from.done || Math.abs(x) < FAR) return;
      from.done = true;
      swiped.current(x < 0 ? 1 : -1);
    };
    const up = () => (from = null);
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [ref]);
}
