import React, { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { gsap } from 'gsap';

import { AuthProvider } from './context/AuthContext';
import { StudioProvider } from './context/StudioContext';
import RenderLog from './components/ui/RenderLog';
import ErrorBoundary from './components/ui/ErrorBoundary';
import SiteLayout from './components/ui/SiteLayout';
import ScrollToTop from './components/ScrollToTop';
import HomePage from './pages/HomePage';
import StudioPage from './pages/StudioPage';
import lazyWithReload from './utils/lazyWithReload';
import { track, loadVisibility, hasBeenSeen, visibleMs } from './lib/track';
import { color } from './v2/tokens';
import { activeDesignRestoreOutcome } from './lib/activeDesignSession';

// Lazy: none of these are needed for the initial "/" or "/studio" load, and each pulls in
// its own real weight (Printful catalog/mockup code, Supabase designs/checkout/profiles
// code) that a visitor who only ever looks at the homepage/studio shouldn't have to
// download. HomePage and StudioPage stay eager -- HomePage's Hero statically imports
// StudioPage (it *is* the compact studio), so splitting that pair apart would just
// duplicate the same DisplayCanvas/GSAP/createjs code across two chunks instead of
// removing it from either.
//
// lazyWithReload (not React.lazy directly): a stale chunk reference from before a deploy
// otherwise 404s straight into the top-level ErrorBoundary -- see that util's header.
const ShopPage = lazyWithReload(() => import('./pages/ShopPage'), 'ShopPage');
const ProductPage = lazyWithReload(() => import('./pages/ProductPage'), 'ProductPage');
const GalleryPage = lazyWithReload(() => import('./pages/GalleryPage'), 'GalleryPage');
const AccountPage = lazyWithReload(() => import('./pages/AccountPage'), 'AccountPage');
// v2 (the Proof redesign, on its own branch until it replaces the site)
const V2Home = lazyWithReload(() => import('./v2/HomePage'), 'V2Home');
const V2Shop = lazyWithReload(() => import('./v2/ShopPage'), 'V2Shop');
const V2Product = lazyWithReload(() => import('./v2/ProductPage'), 'V2Product');
const V2Studio = lazyWithReload(() => import('./v2/StudioPage'), 'V2Studio');
const V2Gallery = lazyWithReload(() => import('./v2/GalleryPage'), 'V2Gallery');
const V2Account = lazyWithReload(() => import('./v2/AccountPage'), 'V2Account');
const V2Order = lazyWithReload(() => import('./v2/OrderPage'), 'V2Order');
const V2Legal = lazyWithReload(() => import('./v2/LegalPage'), 'V2Legal');
const V2NotFound = lazyWithReload(() => import('./v2/NotFoundPage'), 'V2NotFound');
const AvatarLab = lazyWithReload(() => import('./v2/AvatarLab'), 'AvatarLab');
const StyleGuide = lazyWithReload(() => import('./v2/StyleGuide'), 'StyleGuide');

// "/" is the multi-module homepage (hero: a simplified Generate/Save view of the studio,
// with a "Go to studio" link; about; gallery/shop previews; footer). "/studio" is the full
// standalone tool (the original immersive canvas -- no site chrome, matches the homepage
// hero's own full-bleed/fixed positioning since it's the same DisplayCanvas underneath, just
// not contained to a 100vh section). The store/account/gallery routes render under
// SiteLayout's dark site chrome (which owns the Suspense boundary for the lazy pages above --
// see SiteLayout.jsx). Providers wrap everything so auth + the current design are
// reachable from any route -- see context/AuthContext and context/StudioContext.
//
// BrowserRouter wraps AuthProvider (not the other way around) so AuthContext can call
// useNavigate itself -- needed to route a landed password-recovery link straight to
// /account regardless of which route it happened to redirect back to (see AuthContext's
// recoveryMode handling).
function navigationType() {
  try {
    return performance.getEntriesByType('navigation')[0]?.type || null;
  } catch {
    return null;
  }
}

// One page_view per route change (pathname only -- a ?id= share link and the same page without
// it are the same page). See lib/track.js.
let firstPageView = true;
function TrackPageViews() {
  const { pathname } = useLocation();
  useEffect(() => {
    // The page load's own first view says how it was loaded (a reload -- which is what an iPhone
    // does after killing a tab for memory -- or a fresh load or back/forward) and what became of
    // the tab's active design (lib/activeDesignSession.js). Neither carries the design itself.
    if (firstPageView) {
      firstPageView = false;
      track('page_view', {
        load: navigationType(),
        restore: activeDesignRestoreOutcome(),
        ...loadVisibility()
      });
    } else {
      track('page_view');
    }
  }, [pathname]);
  // Each time the page goes off screen after having been SEEN: how long since it loaded
  // (`seconds`), how long it has actually been on screen (`visible_seconds`), and which time this
  // is (`n`). Hidden is the last moment a phone reliably runs anything; Instagram's browser
  // closing, a tab switch and locking the phone all pass through it. Sent with keepalive, so it
  // survives the page going away.
  // Not once per load any more, and never before the page has been on screen (2026-12-05):
  // Instagram's in-app browser hides pages that are still open, so the FIRST hide was often not a
  // leave at all. Read a visit's last `leave` (its largest `visible_seconds`) as the real one.
  useEffect(() => {
    let sent = 0;
    let lastAt = -1;
    const leave = () => {
      if (!hasBeenSeen() || sent >= 20) return;
      const now = performance.now();
      // visibilitychange and pagehide both fire on a close: one event for the pair.
      if (now - lastAt < 500) return;
      lastAt = now;
      sent += 1;
      track('leave', {
        seconds: Math.round(now / 1000),
        visible_seconds: Math.round(visibleMs() / 1000),
        n: sent
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') leave();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // Some browsers fire pagehide on close while the page still reports itself visible.
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leave);
    };
  }, []);
  return null;
}

export default function App() {
  // The CSS-only prefers-reduced-motion rule in tailwind.css doesn't reach GSAP -- it
  // animates inline styles from JS, not via CSS transitions/animations. gsap.matchMedia()
  // is GSAP's own documented mechanism for this: scaling gsap.globalTimeline (a page-wide
  // singleton) instead of editing every individual gsap.to()/from()/fromTo() call's
  // duration across DisplayCanvas's panel morphs, ShopCarousel's loop, and ProductPage's
  // TextPlugin scramble keeps every onComplete-driven sequencing those already rely on
  // intact, while making the motion itself imperceptibly fast -- same "still fires
  // completion, just ~instant" approach the CSS side already takes (0.01ms, not 0).
  // Registered once here, not inside DisplayCanvas -- DisplayCanvas unmounts on most route
  // changes (only "/" and "/studio" render it), but the user's OS-level preference doesn't
  // change with the route, so this needs to outlive any single component's lifecycle.
  useEffect(() => {
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: reduce)', () => {
      gsap.globalTimeline.timeScale(100);
      return () => gsap.globalTimeline.timeScale(1);
    });
    return () => mm.revert();
  }, []);

  // The other pages, fetched once this one has settled, so a press changes page at once
  useEffect(() => {
    const t = setTimeout(() => {
      const pages = [
        () => import('./v2/HomePage'),
        () => import('./v2/ShopPage'),
        () => import('./v2/StudioPage'),
        () => import('./v2/ProductPage'),
        () => import('./v2/GalleryPage'),
        () => import('./v2/AccountPage')
      ];
      // One at a time, and never in the way: a page that fails to come is asked for again when it is opened
      pages.reduce((before, get) => before.then(get).catch(() => {}), Promise.resolve());
    }, 4000);
    return () => clearTimeout(t);
  }, []);

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <StudioProvider>
            <TrackPageViews />
            <ScrollToTop />
            {/* One boundary for every page: the one on screen stays until the next has loaded */}
            <Suspense fallback={<div style={{ minHeight: '100dvh', background: color.bg[0] }} />}>
              <Routes>
                <Route path="/" element={<V2Home />} />
                <Route path="/studio" element={<V2Studio />} />
                <Route path="/shop" element={<V2Shop />} />
                <Route path="/shop/:productId" element={<V2Product />} />
                <Route path="/gallery" element={<V2Gallery />} />
                <Route path="/account" element={<V2Account />} />
                <Route path="/checkout/success" element={<V2Order />} />
                <Route path="/terms" element={<V2Legal which="terms" />} />
                <Route path="/privacy" element={<V2Legal which="privacy" />} />
                <Route path="/avatars" element={<AvatarLab />} />
                <Route path="/style" element={<StyleGuide />} />
                {/* The pages v2 replaces, kept to compare the two until v2 goes live */}
                <Route path="/v1" element={<HomePage />} />
                <Route path="/v1/studio" element={<StudioPage compact={false} />} />
                <Route element={<SiteLayout />}>
                  <Route path="/v1/shop" element={<ShopPage />} />
                  <Route path="/v1/shop/:productId" element={<ProductPage />} />
                  <Route path="/v1/gallery" element={<GalleryPage />} />
                  <Route path="/v1/account" element={<AccountPage />} />
                </Route>
                <Route path="*" element={<V2NotFound />} />
              </Routes>
            </Suspense>
            <RenderLog />
          </StudioProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
