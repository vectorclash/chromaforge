import { useEffect, useState } from 'react';

// How far ahead of the screen a surface counts as "near": one and a half screen heights above
// and below it. A percentage resolves against the viewport, so it scales from a phone to a
// desktop. Sized for a render: the footer's takes ~0.1-0.3s in the worker, and a fast flick
// covers about a screen in that time, so a surface starting this far out is almost always ready
// before anyone sees it.
export const NEAR_SCREEN_MARGIN = '150% 0px';

/**
 * Whether the element in `ref` is on screen or within `margin` of it, kept up to date while
 * mounted (2026-12-12). For a surface below the fold that shows the current design: it follows
 * the design only while this is true, and keeps what it last showed otherwise, so a visitor who
 * never scrolls there costs no renders. The rule ProductPhoto's lazy cards already follow.
 *
 * Starts false and reports on the observer's first callback, which arrives before the next
 * paint, so an element already on screen at mount loses nothing. Without IntersectionObserver
 * everything counts as near.
 *
 * @param {{ current: Element | null }} ref
 * @param {string} [margin] an IntersectionObserver rootMargin
 */
export function useNearScreen(ref, margin = NEAR_SCREEN_MARGIN) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return undefined;
    }
    const nearObserver = new IntersectionObserver(entries => setNear(entries.some(e => e.isIntersecting)), {
      rootMargin: margin
    });
    nearObserver.observe(el);
    return () => nearObserver.disconnect();
  }, [ref, margin]);
  return near;
}
