import React, { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { gsap } from 'gsap';

import { AuthProvider } from './context/AuthContext';
import { StudioProvider } from './context/StudioContext';
import RenderLog from './components/ui/RenderLog';
import ErrorBoundary from './components/ui/ErrorBoundary';
import ScrollToTop from './components/ScrollToTop';
import lazyWithReload from './utils/lazyWithReload';
import { track, loadVisibility, hasBeenSeen, visibleMs } from './lib/track';
import { color } from './v2/tokens';
import { activeDesignRestoreOutcome } from './lib/activeDesignSession';

// Each page is its own download, so a visitor only waits for the one they opened. lazyWithReload rather than
// React.lazy: after a deploy, a tab still open from before it asks for files that are gone (see that file).
const Home = lazyWithReload(() => import('./v2/HomePage'), 'Home');
const Shop = lazyWithReload(() => import('./v2/ShopPage'), 'Shop');
const Product = lazyWithReload(() => import('./v2/ProductPage'), 'Product');
const Studio = lazyWithReload(() => import('./v2/StudioPage'), 'Studio');
const Gallery = lazyWithReload(() => import('./v2/GalleryPage'), 'Gallery');
const Account = lazyWithReload(() => import('./v2/AccountPage'), 'Account');
const Order = lazyWithReload(() => import('./v2/OrderPage'), 'Order');
const Legal = lazyWithReload(() => import('./v2/LegalPage'), 'Legal');
const NotFound = lazyWithReload(() => import('./v2/NotFoundPage'), 'NotFound');
const StyleGuide = lazyWithReload(() => import('./v2/StyleGuide'), 'StyleGuide');

// The providers wrap every page, so who is signed in and which piece is active are the same everywhere.
// BrowserRouter is outside AuthProvider because AuthContext navigates: a password-recovery link goes to /account
// wherever it lands.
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
  // Reduced motion for what GSAP moves: tailwind.css's rule only reaches CSS. Sped up rather than skipped, so
  // whatever waits for an animation to finish still runs.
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
                <Route path="/" element={<Home />} />
                <Route path="/studio" element={<Studio />} />
                <Route path="/shop" element={<Shop />} />
                <Route path="/shop/:productId" element={<Product />} />
                <Route path="/gallery" element={<Gallery />} />
                <Route path="/account" element={<Account />} />
                <Route path="/checkout/success" element={<Order />} />
                <Route path="/terms" element={<Legal which="terms" />} />
                <Route path="/privacy" element={<Legal which="privacy" />} />
                <Route path="/style" element={<StyleGuide />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
            <RenderLog />
          </StudioProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
