import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { forgetScrollPosition } from '../hooks/useScrollLock';

// Restores the scroll reset a normal document navigation would give us -- React Router changes
// the URL without unloading anything, so without this a page opens at the previous page's scroll
// offset. It lived in SiteLayout until 2026-12-21, which only covers the store routes: "/" and
// "/studio" sit outside it, so going Home from a scrolled page opened the homepage that far down.
//
// Rendered BEFORE <Routes> and as a LAYOUT effect, so it runs before the new page's own effects
// (the hero's parallax, HomePage's intro and nav checks all read scrollY at mount) and before
// paint. The first run is skipped: on a full page load the browser may be restoring a saved
// offset (back from Stripe, a reload), and HomePage/DisplayCanvas handle that themselves.
export default function ScrollToTop() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    forgetScrollPosition();
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
