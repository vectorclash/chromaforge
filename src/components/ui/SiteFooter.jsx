import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStudio } from '../../context/StudioContext';
import { useCrossfadeImage } from '../../hooks/useCrossfadeImage';
import { subscribeScrollLock, isScrollLocked } from '../../hooks/useScrollLock';
import { useNearScreen } from '../../hooks/useNearScreen';
import DotRipple, { useRippleMounted } from '../DotRipple';
import MiniGenerator from './MiniGenerator';
import Wordmark from './Wordmark';

// Same 3.2:1 aspect as before -- the footer's framing is unchanged, only the pixel density.
// 1600 wide was an upscale on any retina screen (a full-bleed footer asks for ~2x the CSS
// width, and the parallax overscale asks for another 24% on top), which read soft against
// the crisp text over it.
const RENDER_WIDTH = 3200;
const RENDER_HEIGHT = 1000;

// Parallax overscale for the background artwork, mirroring the homepage hero's (see
// DisplayCanvas's HERO_PARALLAX_SCALE). This single number sets the travel: the offset is
// capped at the (scale - 1) / 2 of height the overscale hides on each side, so an edge can
// never slide into view however the footer is sized.
const PARALLAX_SCALE = 1.24;

// Grace period before a replaced background url is revoked -- see the setTimeout below.
const STALE_BG_REVOKE_MS = 5000;

export default function SiteFooter() {
  const { currentDesign, ambientRender, designChanging } = useStudio();
  const [bgUrl, setBgUrl] = useState(null);
  // The design bgUrl was rendered from
  const [bgDesign, setBgDesign] = useState(null);
  const bgUrlRef = useRef(null);
  const footerRef = useRef(null);
  const artRef = useRef(null);

  // Rendered only while on screen or approaching it (2026-12-12, Aaron: "many users probably
  // won't even get to the footer"). Measured on the live site: 12% of homepage visits ever
  // reached it, yet every Generate and Shuffle rendered its 3200x1000 band at the worker's top
  // priority, ahead of the hero and the shirt. Away from the screen it keeps the artwork it last
  // made and shows no loading state; coming near, it renders the current design, which nearly
  // always lands before it is seen. On screen it is exactly what it was, in step with the mini
  // generator docked inside it.
  const near = useNearScreen(footerRef);
  const heldDesignRef = useRef(null);
  if (near) heldDesignRef.current = currentDesign;
  const design = heldDesignRef.current;

  useEffect(() => {
    if (!design) return undefined;
    let cancelled = false;
    // Cancelled with the effect, so a footer that has gone (the homepage's, on a route change)
    // leaves the render queue rather than holding up the next page's renders.
    const abort = new AbortController();
    // ambientRender: lands in the same frame as the mini generator's preview (StudioContext)
    ambientRender(design, RENDER_WIDTH, RENDER_HEIGHT, { join: !isScrollLocked(), signal: abort.signal })
      .then(blob => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        const dead = bgUrlRef.current;
        bgUrlRef.current = url;
        setBgUrl(url);
        setBgDesign(design);
        // Delayed, for the same reason StudioContext's preview url is (see the comment
        // there): useCrossfadeImage is still loading the url it is revealing for ~1.7s
        // after a newer one lands, and revoking it out from under that stalls the reveal.
        if (dead) setTimeout(() => URL.revokeObjectURL(dead), STALE_BG_REVOKE_MS);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [design, ambientRender]);

  // Loading from the click, like every surface showing the design -- but only near the screen.
  // The second half covers catching up: a footer coming near on a design it has not rendered,
  // after the rest of the page has long finished changing.
  const pending = near && (designChanging || (!!bgUrl && bgDesign !== design));
  const { shown, incoming, shownRef, incomingRef, holding, revealReady } = useCrossfadeImage(bgUrl, { pending });
  const rippleMounted = useRippleMounted(holding);

  // The artwork drifts down into place as the footer scrolls in, lagging the page rather than
  // riding with it. Same construction as the hero's parallax, with two differences worth
  // knowing:
  //
  //   - Progress runs off the footer ENTERING the viewport, where the hero's runs off it
  //     leaving. It reaches 1 exactly when the page bottoms out, which is where a footer
  //     comes to rest -- so the artwork lands on its natural framing (offset 0) at the
  //     position anyone actually looks at it, and only the approach is offset.
  //   - Only the two <img> layers are transformed, not the whole background wrapper. That
  //     wrapper also holds the dark contrast gradient and the DotRipple, both of which have
  //     to stay pinned to the footer -- scaling the gradient would move the very edge it
  //     exists to keep text readable against.
  //
  // Transform only, so it can't collide with useCrossfadeImage, which animates opacity alone.
  // rAF-throttled and skipped entirely under prefers-reduced-motion.
  useEffect(() => {
    if (!shown) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const host = footerRef.current;
    if (!host) return undefined;

    // WHERE THE BROWSER SUPPORTS IT, CSS MOVES THE ARTWORK (2026-09-25, Aaron: the footer
    // parallax stutters on his phone, the same as the hero's). iOS Safari scrolls on its own
    // thread, so a transform written from a scroll handler always lands at least a frame
    // behind the page -- see DisplayCanvas's hero parallax for how that was pinned down.
    // `.footer-parallax-timeline` (components.css) is a view-timeline animation on the footer
    // whose `entry` range is exactly the handler's progress below, so it needs no measuring
    // and no ResizeObserver: the timeline tracks the footer however the page above lays out.
    if (typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()')) {
      const el = artRef.current;
      if (!el) return undefined;
      el.style.setProperty('--footer-scale', String(PARALLAX_SCALE));
      el.classList.add('footer-parallax-timeline');
      // A modal's scroll lock fixes the body, which the timeline would read as the page
      // jumping -- freeze the artwork at its current offset for the duration. On release, the
      // frozen value stays underneath for two frames: a re-attached scroll animation can
      // take one to resolve and shows its base style meanwhile (measured on the hero).
      const unsubscribe = subscribeScrollLock(isLocked => {
        if (isLocked) {
          el.style.transform = getComputedStyle(el).transform;
          el.classList.remove('footer-parallax-timeline');
        } else {
          el.classList.add('footer-parallax-timeline');
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (el.classList.contains('footer-parallax-timeline')) el.style.transform = '';
            })
          );
        }
      });
      return () => {
        unsubscribe();
        el.classList.remove('footer-parallax-timeline');
        el.style.transform = '';
      };
    }

    // The document is the scroller site-wide (see tailwind.css). This used to walk up to a
    // `.overflow-y-auto` ancestor, back when SiteLayout and HomePage each owned their own
    // scroll viewport; that lookup would now return null and this effect would silently
    // bail, taking the parallax with it.
    let raf = 0;
    const apply = () => {
      raf = 0;
      const el = artRef.current;
      if (!el) return;
      const rect = host.getBoundingClientRect();
      // The viewport in client coordinates -- what the scroller's own rect used to supply.
      const view = { height: window.innerHeight, bottom: window.innerHeight };
      if (!rect.height || !el.clientHeight) return;
      // How far the footer has come into view. The denominator is the smaller of the footer
      // and the viewport, because that is all the entry the page can actually deliver: with
      // a footer shorter than the screen it stops arriving once the page bottoms out, and
      // dividing by the full sweep would leave the drift permanently unfinished.
      const travel = Math.min(rect.height, view.height) || 1;
      const progress = Math.max(0, Math.min(1, (view.bottom - rect.top) / travel));
      const max = (el.clientHeight * (PARALLAX_SCALE - 1)) / 2;
      el.style.transform = `translateY(${(progress - 1) * max}px) scale(${PARALLAX_SCALE})`;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    // Travel is a fraction of the footer's height, which reflows with the viewport -- a
    // rotation or a mobile URL-bar collapse changes it with no scroll event to recompute on.
    window.addEventListener('resize', onScroll, { passive: true });

    // Recompute when anything ABOVE the footer changes height, which is not optional here.
    // Unlike the hero -- whose progress is measured against the top of the page and so is
    // correct from the first frame -- this one reads the footer's distance down the page, and
    // that keeps moving as the content above it lays out. Measured: the first pass computed
    // progress 1 and wrote translateY(0), then snapped to -39.6px the instant you scrolled.
    // Observing the page's own top-level children rather than a named element keeps this
    // from depending on SiteLayout's or HomePage's internal structure.
    const ro = new ResizeObserver(onScroll);
    for (const child of document.body.children) ro.observe(child);

    apply();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [shown]);

  return (
    <footer ref={footerRef} className="site-footer relative bg-ink-700 pt-16 pb-8 text-sm text-text-muted overflow-hidden shrink-0">
      {/* Active artwork as the footer's background */}
      {shown && (
        <div className="site-footer-bg absolute inset-0 opacity-75 z-0 pointer-events-none">
          {/* The parallax layer -- only the artwork moves; see the effect above. */}
          <div ref={artRef} className="absolute inset-0 will-change-transform">
            <img ref={shownRef} src={shown} alt="" className="absolute inset-0 h-full w-full object-cover" />
            {incoming && (
              <img
                ref={incomingRef}
                src={incoming}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
                style={{ opacity: 0 }}
              />
            )}
          </div>
          {/* The usual two rings, then more only while the new image is still not ready --
              so a long render keeps rippling instead of stopping partway (Aaron, 2026-10-19:
              "the loading animation stops 1 third of the way through"), and a quick one ends
              on its second ring as it always has, with the image arriving on the third beat. */}
          {rippleMounted && <DotRipple active={holding} onBeat={n => n < 2 || !revealReady()} />}
          {/* Subtle dark gradient overlay to ensure text contrast */}
          {/* Contrast scrim. Weighted to the bottom, where the legal/bottom bar sits on the
              smallest type in the app; the top is left far more open so the artwork reads. */}
          <div className="absolute inset-0 bg-gradient-to-t from-ink-950/95 via-ink-950/60 to-ink-950/15"></div>
        </div>
      )}

      <div className="relative z-10 mx-auto max-w-6xl px-6">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2">
          
          {/* Column 1: Brand & Socials */}
          <div className="flex flex-col gap-4">
            <Wordmark className="text-base sm:text-lg" />
            {/* Opens on the same line as the meta description (index.html), and closes on
                the same construction as the About section's intro, so the three places that
                describe the app in one breath agree. Deliberately says DESIGNS, not
                "algorithms": there is one generator, and what someone makes here is a design
                identified by a seed -- which is exactly what the About section explains. */}
            <p className="max-w-[240px] text-xs leading-relaxed">
              A generative art studio in your browser. Save the designs you like, share them, or
              print one on a garment.
            </p>
            {/* p-2 -m-2 on each link: grows the actual tappable box (the raw 18px svg icons
                were well under a usable touch target) while the matching negative margin
                cancels the padding back out, so the row's visual size/spacing is unchanged. */}
            <div className="mt-2 flex items-center gap-4 text-text-muted">
              {/* First: the brand's own account. Bluesky and GitHub are the maker's. */}
              <a href="https://www.instagram.com/chromaforge.app/" target="_blank" rel="noopener noreferrer" className="-m-2 p-2 transition hover:text-interactive" aria-label="Instagram">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="2" width="20" height="20" rx="5" />
                  <circle cx="12" cy="12" r="4.2" />
                  <circle cx="17.6" cy="6.4" r="0.6" fill="currentColor" stroke="none" />
                </svg>
              </a>
              <a href="https://bsky.app/profile/vectorclash.bsky.social" target="_blank" rel="noopener noreferrer" className="-m-2 p-2 transition hover:text-interactive" aria-label="Bluesky">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                  <path d="M5.202 2.857C7.954 4.922 10.913 9.11 12 11.358c1.087-2.247 4.046-6.436 6.798-8.501C20.783 1.366 24 .213 24 3.883c0 .732-.42 6.156-.667 7.037-.856 3.061-3.978 3.842-6.755 3.37 4.854.826 6.089 3.562 3.422 6.299-5.065 5.196-7.28-1.304-7.847-2.97-.104-.305-.152-.448-.153-.327 0-.121-.05.022-.153.327-.568 1.666-2.782 8.166-7.847 2.97-2.667-2.737-1.432-5.473 3.422-6.3-2.777.473-5.899-.308-6.755-3.369C.42 10.04 0 4.615 0 3.883c0-3.67 3.217-2.517 5.202-1.026"/>
                </svg>
              </a>
              <a href="https://github.com/vectorclash" target="_blank" rel="noopener noreferrer" className="-m-2 p-2 transition hover:text-interactive" aria-label="GitHub">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/>
                </svg>
              </a>
            </div>
          </div>

          {/* Column 2: the mini generator's dock. From `sm` up this is an EMPTY slot of the
              docked panel's exact size -- the site's one ambient MiniGenerator (rendered by
              SiteLayout/HomePage) morphs into it in step with the scroll -- starting as the
              footer's top edge appears, landing as this slot's bottom edge does -- rather than
              the footer carrying a second copy of its own. Below `sm` there is no floating
              widget to arrive, so the footer keeps a static inline one. */}
          <div className="flex justify-start sm:justify-end">
            <div data-mini-dock aria-hidden className="hidden h-[140px] w-[284px] shrink-0 sm:block" />
            <MiniGenerator inline className="sm:hidden" />
          </div>

        </div>

        {/* Bottom Bar */}
        <div className="mt-12 border-t border-hairline pt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between text-xs text-text-muted">
          <span>
            © {new Date().getFullYear()}{' '}
            <a
              className="font-bold text-text-muted no-underline hover:text-text"
              href="https://www.vectorclash.com"
              target="_blank"
              rel="noopener noreferrer"
            >
              Aaron Ezra Sterczewski
            </a>
          </span>
          <div className="flex gap-4">
            <Link to="/privacy" className="hover:text-text transition">Privacy</Link>
            <span>•</span>
            <Link to="/terms" className="hover:text-text transition">Terms</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
