import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { Flip } from 'gsap/Flip';
import { Link, useNavigate } from 'react-router-dom';
import PageContainer from '../components/ui/PageContainer';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import GalleryThumbnail from '../components/ui/GalleryThumbnail';
import SkeletonGrid from '../components/ui/SkeletonGrid';
import {
  GALLERY_GRID_CLASS,
  GALLERY_HEADER,
  GALLERY_TILE_COUNT
} from '../components/ui/RouteSkeleton';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import GalleryModal from '../components/ui/GalleryModal';
import { useCrossfadeImage } from '../hooks/useCrossfadeImage';
import ShirtIcon from '../components/buttons/ShirtIcon';
import HeartIcon from '../components/buttons/HeartIcon';
import AnimationIcon from '../components/buttons/AnimationIcon';
import ArrowIcon from '../components/buttons/ArrowIcon';
import {
  listPublicDesigns,
  listMyDesigns,
  listMyLikedIds,
  toggleLike,
  deleteDesign,
  getThumbnailUrl,
  listFeaturedIds,
  listFeaturedDesigns,
  setFeaturedOrder,
  setDesignFeatured,
  MAX_FEATURED
} from '../lib/designs';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { introStyle } from '../utils/routeIntro';
import AuthorBadge from '../components/ui/AuthorBadge';
import { preloadImages } from '../utils/preloadImages';
import { DURATION_BASE, DURATION_SLOW } from '../utils/motionTokens';
import { humanError } from '../lib/errorMessage';
import { printableRow } from '../lib/savedAnimation';

// Kept in step with GALLERY_TILE_COUNT, which the route-level fallback uses to reserve the
// same grid before this page's chunk has even loaded.
const PAGE_SIZE = GALLERY_TILE_COUNT;

// One source of truth for the grid geometry, shared with SiteLayout's route-level fallback:
// three placeholders hand over to each other on a cold load (chunk download -> this page's
// own skeleton -> the real cards), and any divergence between their column counts or gaps
// would show up as the placeholder sliding sideways as it fades.
const GRID_CLASS = GALLERY_GRID_CLASS;

// Where the grid sits among PageContainer's children once the skeleton has handed over --
// [header, tab strip, grid] -- so the cards' own cascade continues the page's rhythm instead
// of restarting at zero. The empty state stands in the same slot and takes the same index.
const GRID_SECTION = 2;

// How many thumbnails to warm before revealing. Four columns x two rows is roughly the
// first screenful on a desktop viewport; the rest stream in under their own per-card
// placeholders, off-screen, where nobody watches them arrive.
const PRELOAD_COUNT = 8;

// The placeholder's tile count while the query is still in flight, i.e. the only moment we
// genuinely don't know how many cards are coming. Public is exact whenever the feed has a
// full page (it asks for PAGE_SIZE and gets it); `mine` is a guess for one render, and is
// replaced by the real count for every subsequent visit -- see lastCountRef.
gsap.registerPlugin(Flip);

const INITIAL_SKELETON_COUNT = { public: PAGE_SIZE, mine: 8, featured: MAX_FEATURED };

export default function GalleryPage() {
  usePageMeta({
    title: 'Gallery',
    description: 'Browse a shared gallery of generative art made in the Chromaforge studio, and print your favorites on real merch.',
    path: '/gallery'
  });
  const { user, isAdmin } = useAuth();
  const { activateSavedDesign, previewUrl, designChanging, markDesignDeleted } = useStudio();
  // Two stacked layers through the shared hook rather than a bare <img src={previewUrl}>:
  // MiniGenerator sits on this route, so generating from it used to crossfade the widget
  // while this empty-state thumbnail popped to the new design on the same beat.
  const emptyPreview = useCrossfadeImage(previewUrl, { pending: designChanging });
  const navigate = useNavigate();
  const [tab, setTab] = useState('public');
  const [designs, setDesigns] = useState([]);
  // Data has landed AND the first screenful of thumbnails has decoded -- the moment the
  // real grid is worth showing. This deliberately replaces a plain `loading` flag tracking
  // the query alone: dropping the placeholder the instant the rows arrived, while every
  // thumbnail was still in flight, is exactly what made the page flash a phantom grid
  // (see preloadImages.js).
  const [revealed, setRevealed] = useState(false);
  // The placeholder outlives `revealed` by one transition so it can fade out UNDER the
  // incoming cards rather than being cut away, leaving a blank frame where neither is
  // painted (the real cards start at opacity 0 -- `animate-fade-slide-up` is `backwards`).
  const [skeletonMounted, setSkeletonMounted] = useState(true);
  // Remembered per tab so a return visit or a tab switch reserves the right amount of
  // space immediately, instead of guessing and then correcting.
  const lastCountRef = useRef({});
  const loadTokenRef = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  // My designs arrives in one query (every design you own -- a few hundred bytes a row), but its
  // cards are SHOWN a page at a time, revealed by the same scroll sentinel as the public feed.
  // Rendering them all at once started every thumbnail download at once: ~140 simultaneous
  // requests, and Supabase Storage answered some with 429 Too Many Requests, which a card shows
  // as a black square (Aaron, 2026-10-19; the 429s are in Storage's edge logs).
  const [mineShown, setMineShown] = useState(PAGE_SIZE);
  const [error, setError] = useState(null);
  const [likedIds, setLikedIds] = useState(() => new Set());
  const [pendingDelete, setPendingDelete] = useState(null);
  // The homepage's featured picks (migration 0027), loaded for an admin only -- they are who picks
  // them, from the modal's Feature button. Null until loaded, so the button waits for the real
  // count rather than offering a 9th pick the table would refuse.
  const [featuredIds, setFeaturedIds] = useState(null);
  // Reordering the Featured tab. Moving a card re-inserts its DOM node, which restarts any CSS
  // animation on it -- so once the order has been touched the cards drop their entrance
  // (`.intro-item`, by then long finished) rather than replaying it on every move.
  const [orderEdited, setOrderEdited] = useState(false);
  const gridRef = useRef(null);
  const flipStateRef = useRef(null);
  // Order writes run one after another, so two quick moves cannot land out of order.
  const orderWriteRef = useRef(Promise.resolve());
  // The id, not the object -- so the modal always shows fresh data (e.g. a like-count
  // bump) from `designs` instead of a stale snapshot taken when it was opened.
  const [openDesignId, setOpenDesignId] = useState(null);
  const openDesign = designs.find(d => d.id === openDesignId) || null;
  // Exact as soon as the rows are in hand -- the guess only covers the query itself, so the
  // tile count never visibly corrects underneath the reveal.
  const skeletonCount = Math.min(
    designs.length || lastCountRef.current[tab] || INITIAL_SKELETON_COUNT[tab],
    tab === 'mine' ? PAGE_SIZE : Infinity
  );
  const visibleDesigns = tab === 'mine' ? designs.slice(0, mineShown) : designs;
  const moreToShow = tab === 'mine' ? mineShown < designs.length : hasMore;

  // Signed in, the Public tab excludes your own designs -- they already have their own
  // My Designs tab, and the same design appearing under both read as a duplicate.
  const load = useCallback(
    async which => {
      // Switching tabs mid-flight must not let the outgoing request finish over the top of
      // the incoming one. Worth guarding now specifically because waiting on the thumbnails
      // widens this window from "one query" to "one query plus an image fetch".
      const token = ++loadTokenRef.current;
      const isStale = () => token !== loadTokenRef.current;

      setRevealed(false);
      setSkeletonMounted(true);
      setError(null);
      setHasMore(false);
      setMineShown(PAGE_SIZE);
      setOrderEdited(false);
      try {
        // Featured (admin only) is every homepage pick in one place, whoever made it: Public
        // leaves out your own designs, so picks were otherwise split across two tabs.
        const rows =
          which === 'mine'
            ? await listMyDesigns()
            : which === 'featured'
              ? await listFeaturedDesigns()
              : await listPublicDesigns({ limit: PAGE_SIZE, excludeUserId: user?.id });
        if (isStale()) return;
        setDesigns(rows);
        lastCountRef.current[which] = rows.length;
        setHasMore(which === 'public' && rows.length === PAGE_SIZE);
        listMyLikedIds(rows.map(d => d.id))
          .then(ids => setLikedIds(new Set(ids)))
          .catch(() => {});
        // Hold the placeholder across the image fetch too, so the grid arrives complete.
        // Bounded, and never rejects, so neither a slow network nor a design with no stored
        // thumbnail can keep the page from appearing -- see preloadImages.js.
        await preloadImages(
          rows.slice(0, PRELOAD_COUNT).map(d => getThumbnailUrl(d.user_id, d.id))
        );
      } catch (err) {
        if (isStale()) return;
        setError(humanError(err, "We couldn't load the gallery."));
      } finally {
        if (!isStale()) setRevealed(true);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    load(tab);
  }, [tab, load]);

  // Drop the faded-out placeholder once its transition has run. A timer rather than
  // `transitionend`, which never fires if the element is display:none'd or the transition
  // is collapsed to ~0ms by prefers-reduced-motion -- either would strand it in the DOM.
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setSkeletonMounted(false), DURATION_SLOW * 1000);
    return () => clearTimeout(t);
  }, [revealed]);

  const onLoadMore = async () => {
    if (tab === 'mine') {
      setMineShown(n => n + PAGE_SIZE);
      return;
    }
    const cursor = designs[designs.length - 1]?.created_at;
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const more = await listPublicDesigns({ limit: PAGE_SIZE, before: cursor, excludeUserId: user?.id });
      setDesigns(d => [...d, ...more]);
      setHasMore(more.length === PAGE_SIZE);
    } catch (err) {
      setError(humanError(err, "We couldn't load any more designs."));
    } finally {
      setLoadingMore(false);
    }
  };

  // Kept in a ref (rather than relying on the effect's closure) so the observer always
  // calls the latest onLoadMore -- it captures that render's `designs` for the cursor --
  // without needing to tear down and recreate the observer on every render.
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  // Infinite scroll for the public feed (and the next page of My designs, which is only revealed,
  // never fetched): keyset (cursor) pagination already avoids the
  // "page 2 shifts under you" problem a live, growing feed has with offset-based numbered
  // pages, so auto-loading near the bottom is a more natural fit than page controls. The
  // sentinel sits just past the grid; while a fetch is in flight the effect skips attaching
  // an observer at all, so a slow request can't trigger a second overlapping one.
  const sentinelRef = useRef(null);
  useEffect(() => {
    if (!moreToShow || loadingMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    // Root is the viewport (null): the document scrolls site-wide, see tailwind.css. This
    // used to hunt for a `.overflow-y-auto` scroll ancestor, back when SiteLayout owned its
    // own scroll viewport.
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0].isIntersecting) onLoadMoreRef.current();
      },
      { root: null, rootMargin: '600px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // mineShown: revealing a page of My designs fetches nothing, so the sentinel may still be in
    // range afterwards -- re-observing is what lets it reveal the next page.
  }, [tab, moreToShow, loadingMore, designs.length, mineShown, revealed]);

  // `e` is only passed when this fires from a card's own hover-pill button (desktop only --
  // see the card markup) -- it needs stopPropagation so the click doesn't also bubble up to
  // the card's onClick and open the modal. The gallery modal's buttons call these with no
  // event at all, since there's no parent click handler to guard against there.
  const onDelete = (design, e) => {
    e?.stopPropagation();
    setPendingDelete(design);
  };

  const confirmDelete = async () => {
    const design = pendingDelete;
    setPendingDelete(null);
    // The design being deleted may be the one currently open in the modal (its Delete
    // button routes here too) -- close it, since there's nothing left to show.
    if (openDesignId === design.id) setOpenDesignId(null);
    try {
      await deleteDesign(design.id);
      setDesigns(d => d.filter(x => x.id !== design.id));
      // If this row was what the shared "current design is saved" fact pointed at, that fact
      // is now false everywhere (studio panel, mini-generator widgets). The artwork stays
      // active -- only its saved copy is gone.
      markDesignDeleted(design.id);
    } catch (err) {
      setError(humanError(err, "We couldn't delete that design."));
    }
  };

  // Load a saved design into the full studio by routing to its real database id -- /studio's
  // getDesignIdFromUrl/getDesign path fetches and reconstructs it on mount (see
  // utils/urlConfig.js). Every design in this list already has a real, permanent id, so
  // there's nothing to encode -- no need for generateShareUrl's old data-in-URL approach.
  // (Not "/" -- the homepage hero is the compact Generate/Save view now, not the full tool;
  // see StudioPage's `compact`.)
  const onOpenStudio = design => {
    navigate(`/studio?id=${design.id}`, { state: { from: '/gallery' } });
  };

  useEffect(() => {
    if (!isAdmin) {
      setFeaturedIds(null);
      // Signing out (or the flag lapsing) while on the Featured tab must not leave a tab with
      // no button selected.
      setTab(t => (t === 'featured' ? 'public' : t));
      return;
    }
    let cancelled = false;
    listFeaturedIds()
      .then(ids => !cancelled && setFeaturedIds(new Set(ids)))
      .catch(err => console.warn('Featured designs could not be loaded:', err?.message || err));
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // Optimistic like the like toggle, reverted if the table refuses (a 9th pick, an animation, or
  // a lapsed admin flag -- RLS is the real gate, this button only hides itself for non-admins).
  const onToggleFeatured = async design => {
    if (!featuredIds) return;
    const was = featuredIds.has(design.id);
    const flip = prev => {
      const next = new Set(prev);
      was ? next.delete(design.id) : next.add(design.id);
      return next;
    };
    setFeaturedIds(flip);
    try {
      await setDesignFeatured(design.id, !was);
    } catch (err) {
      setFeaturedIds(prev => {
        const next = new Set(prev);
        was ? next.add(design.id) : next.delete(design.id);
        return next;
      });
      setError(humanError(err, "We couldn't update the homepage picks."));
    }
  };

  // Featured tab: swap a pick with the neighbouring PICK (a card unfeatured this visit stays in
  // the list but is skipped -- it has no slot on the homepage), then save the whole order.
  const onMoveFeatured = (design, dir, e) => {
    e.stopPropagation();
    const picks = designs.filter(d => featuredIds?.has(d.id));
    const at = picks.findIndex(d => d.id === design.id);
    const other = picks[at + dir];
    if (at < 0 || !other) return;
    const before = designs;
    const next = designs.slice();
    const a = next.findIndex(d => d.id === design.id);
    const b = next.findIndex(d => d.id === other.id);
    [next[a], next[b]] = [next[b], next[a]];
    captureFlip();
    setOrderEdited(true);
    setDesigns(next);
    const ids = next.filter(d => featuredIds.has(d.id)).map(d => d.id);
    orderWriteRef.current = orderWriteRef.current
      .then(() => setFeaturedOrder(ids))
      .catch(err => {
        captureFlip();
        setDesigns(before);
        setError(humanError(err, "We couldn't save the new homepage order."));
      });
  };

  // The cards glide to their new places (GSAP Flip): measure before the reorder commits, animate
  // from there once it has.
  const captureFlip = () => {
    const cards = gridRef.current?.querySelectorAll('[data-flip-id]');
    if (cards?.length) flipStateRef.current = Flip.getState(cards);
  };
  useLayoutEffect(() => {
    const state = flipStateRef.current;
    if (!state) return;
    flipStateRef.current = null;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const cards = gridRef.current?.querySelectorAll('[data-flip-id]');
    if (!cards?.length) return;
    // .cf-card transitions `transform` for its hover lift, which would smear every frame GSAP
    // writes (the ShopCarousel lesson); .flip-moving drops it for the length of the move.
    cards.forEach(c => c.classList.add('flip-moving'));
    Flip.from(state, {
      targets: cards,
      duration: DURATION_BASE,
      ease: 'power2.inOut',
      onComplete: () => cards.forEach(c => c.classList.remove('flip-moving'))
    });
  }, [designs]);

  // "Print this" -- make the design the ACTIVE one, then go to the catalog, exactly as a
  // homepage Featured card does (2026-11-23, Aaron: it landed on the shop wearing a different
  // artwork). It used to queue the design for ProductPage's "Queued" tile, which only a product
  // page reads -- so every shop card kept showing whatever design was already active.
  const onPrint = (design, e) => {
    e?.stopPropagation();
    if (!activateSavedDesign(design)) return;
    navigate('/shop');
  };

  // Optimistic like toggle: flips the heart + adjusts the visible count immediately, reverts
  // both if the request fails. likes_count itself is server-authoritative (a DB trigger), so
  // this local adjustment is just to avoid a refetch -- it'll be exactly right next load.
  const onToggleLike = async (design, e) => {
    e?.stopPropagation();
    if (!user) {
      navigate('/account');
      return;
    }
    const wasLiked = likedIds.has(design.id);
    setLikedIds(prev => {
      const next = new Set(prev);
      wasLiked ? next.delete(design.id) : next.add(design.id);
      return next;
    });
    setDesigns(rows =>
      rows.map(d =>
        d.id === design.id ? { ...d, likes_count: (d.likes_count || 0) + (wasLiked ? -1 : 1) } : d
      )
    );
    try {
      await toggleLike(design.id);
    } catch {
      setLikedIds(prev => {
        const next = new Set(prev);
        wasLiked ? next.add(design.id) : next.delete(design.id);
        return next;
      });
      setDesigns(rows =>
        rows.map(d =>
          d.id === design.id
            ? { ...d, likes_count: (d.likes_count || 0) + (wasLiked ? 1 : -1) }
            : d
        )
      );
    }
  };

  // Each pick's 1-based homepage slot, in the order the cards are shown.
  const featuredSlots = new Map(
    designs.filter(d => featuredIds?.has(d.id)).map((d, i) => [d.id, i + 1])
  );

  const tabClass = active =>
    'cursor-pointer font-quicksand text-sm pb-2 border-b-2 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-interactive ' +
    (active ? 'border-accent text-text' : 'border-transparent text-text-muted hover:text-text');

  return (
    // Heading text comes from RouteSkeleton, which renders the identical header while this
    // page's chunk downloads -- one copy of the words, so the handover cannot shift.
    <PageContainer title={GALLERY_HEADER.title} subtitle={GALLERY_HEADER.subtitle}>
      <div className="mb-6 flex gap-6 border-b border-hairline">
        <button className={tabClass(tab === 'public')} onClick={() => setTab('public')}>
          Public
        </button>
        {user && (
          <button className={tabClass(tab === 'mine')} onClick={() => setTab('mine')}>
            My designs
          </button>
        )}
        {/* Admin only: every homepage pick in one place. Unfeaturing one here leaves its card
            in the list (just without the badge) until the next visit, so a mis-click can be
            undone from the same card. */}
        {isAdmin && (
          <button className={tabClass(tab === 'featured')} onClick={() => setTab('featured')}>
            Featured
            {featuredIds && (
              <span className="ml-1.5 text-xs text-text-muted">
                {featuredIds.size}/{MAX_FEATURED}
              </span>
            )}
          </button>
        )}
      </div>

      {/* The placeholder and the real grid live in one relative box and overlap for the
          length of the crossfade. While waiting, the placeholder is in normal flow and is
          what gives the page its height; on reveal it flips to absolute so the real grid
          takes over the layout without the page collapsing to zero height for a frame, and
          fades out on top. Both use GRID_CLASS, so the tiles it fades out of line up with
          the cards fading in. */}
      {skeletonMounted && !error && (
        <div className="relative">
          <SkeletonGrid
            count={skeletonCount}
            className={`${GRID_CLASS} transition-opacity duration-500 ease-out ${
              revealed ? 'pointer-events-none absolute inset-x-0 top-0 opacity-0' : 'opacity-100'
            }`}
          />
          {/* The infinite-scroll sentinel's own 80px, reserved up front. Without it the page
              grew by exactly that much the moment the grid revealed -- the only shift left
              on this page once the tile count and the thumbnail preloading were handled.
              A full page of tiles is the same evidence `hasMore` itself is set from, so this
              is right whenever that is; a public feed holding exactly PAGE_SIZE designs and
              no more is the one case it over-reserves, and it errs by the same 80px it
              otherwise saves. Stands down once `hasMore` is known, because the real sentinel
              mounts on that alone -- it is set when the rows land, which is BEFORE the
              thumbnails finish preloading and the grid reveals, so without this the two would
              both be in flow for that window and the page would overshoot by the same 80px. */}
          {!revealed && !hasMore && tab === 'public' && skeletonCount >= PAGE_SIZE && (
            <div className="py-10" aria-hidden="true" />
          )}
        </div>
      )}
      {error && (
        <p className="intro-skip animate-pop-in text-accent">
          {error}{' '}
          <button onClick={() => load(tab)} className="cursor-pointer underline">
            Retry
          </button>
        </p>
      )}
      {revealed && !error && designs.length === 0 && (
        <div
          className="intro-item flex flex-col items-center gap-5 py-12 text-center"
          style={introStyle(GRID_SECTION)}
        >
          {/* The studio's own live preview, not a stock illustration -- an empty gallery
              should still look like this is a generative art tool, not a blank state from
              any other app. Same previewUrl the ambient MiniGenerator widget shows. */}
          {emptyPreview.shown && (
            <div className="relative h-36 w-36 overflow-hidden rounded-2xl border border-hairline opacity-90">
              <img
                ref={emptyPreview.shownRef}
                src={emptyPreview.shown}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
              {emptyPreview.incoming && (
                <img
                  ref={emptyPreview.incomingRef}
                  src={emptyPreview.incoming}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                  style={{ opacity: 0 }}
                />
              )}
            </div>
          )}
          <p className="text-text-secondary">
            {tab === 'mine'
              ? 'You haven’t saved any designs yet.'
              : tab === 'featured'
                ? 'Nothing is featured yet. Open a design and press Feature to put it on the homepage.'
                : user
                ? 'No public designs from other artists yet.'
                : 'No public designs yet.'}
          </p>
          {tab === 'mine' && (
            <Button as={Link} to="/studio" variant="secondary" size="sm">
              Go create one
            </Button>
          )}
        </div>
      )}

      {revealed && designs.length > 0 && (
        <div ref={gridRef} className={`intro-skip ${GRID_CLASS}`}>
          {visibleDesigns.map((design, i) => (
            <Card
              key={design.id}
              data-flip-id={design.id}
              className={`group cursor-pointer ${orderEdited ? '' : 'intro-item'}`}
              style={orderEdited ? undefined : introStyle(GRID_SECTION, Math.min(i, 10))}
              onClick={() => setOpenDesignId(design.id)}
            >
              <div className="relative aspect-square overflow-hidden bg-ink-900">
                <GalleryThumbnail
                  design={design}
                  className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.08]"
                />
                {/* -inset-px, not inset-0: the overlay and the image are the same computed box, but
                    an aspect-square card resolves to a FRACTIONAL height at most widths, and on a
                    high-DPR screen the two can rasterise to different device-pixel extents --
                    leaving a hairline of undarkened image along the bottom edge, intermittently,
                    depending on how each card's width happens to round. Bleeding the overlay a
                    pixel past its box costs nothing (the card's own overflow-hidden clips it) and
                    removes the whole class of mismatch rather than the bottom edge alone. */}
                <div className="pointer-events-none absolute -inset-px bg-[linear-gradient(to_top,rgba(0,0,0,0.9)_0%,rgba(0,0,0,0.5)_28%,rgba(0,0,0,0.15)_50%,transparent_70%)]" />
                {/* Always visible (not hidden-until-hover like the like/print/delete pill) --
                    a thumbnail is a single still JPEG either way (see lib/designs.js's
                    uploadDesignThumbnail), so nothing else about the image itself hints this
                    is an animation. The title-text fallback ("Untitled animation") only
                    covered untitled ones and only surfaced on hover; this covers every
                    animation, titled or not, without needing to interact with the card. */}
                {design.kind === 'animation' && (
                  <div
                    className="pointer-events-none absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/40 px-2 py-1 text-text backdrop-blur-sm"
                    title="Animation"
                  >
                    <AnimationIcon size={12} />
                  </div>
                )}
                {/* Featured tab: the pick's homepage slot, with arrows to move it. */}
                {tab === 'featured' && featuredIds?.has(design.id) ? (
                  <FeaturedOrderPill
                    slot={featuredSlots.get(design.id)}
                    count={featuredSlots.size}
                    onMove={(dir, e) => onMoveFeatured(design, dir, e)}
                  />
                ) : /* Admin only: which designs are on the homepage, visible while browsing. */
                featuredIds?.has(design.id) && (
                  <div
                    className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/40 px-2 py-1 font-quicksand text-[10px] font-bold uppercase tracking-[0.12em] text-accent backdrop-blur-sm"
                    title="Featured on the homepage"
                  >
                    Featured
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 min-w-0 overflow-hidden p-3">
                  {/* Hidden-until-hover only on devices with a hover-capable pointer, same
                      reasoning and same pattern as the like/print/delete pill below -- on
                      touch there's no real `:hover` to ever reveal this, so without the
                      media-query gate the title/caption (and, worse, the "View design"
                      hint) would be permanently invisible on mobile instead of just
                      hover-deferred on desktop. */}
                  {/* space-y-1 rather than relying on line-height alone: the byline is a flex
                      row containing a 16px avatar circle, so it is taller than the plain text
                      lines it sits between and crowded them once the avatar landed there. */}
                  <div className="space-y-1 [@media(hover:hover)]:translate-y-5 transition-transform duration-300 ease-out [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-focus-within:translate-y-0">
                    <span className="block truncate text-sm font-bold text-text">
                      {design.title || (design.kind === 'animation' ? 'Untitled animation' : 'Untitled')}
                    </span>
                    <AuthorBadge profile={design.profiles} />
                    {/* Was "Open in studio" -- clicking a card now opens the gallery modal
                        (with its own explicit "Open in studio" link) instead of jumping
                        straight into the Studio, so the hint had to change to match. */}
                    <span className="block truncate text-xs text-accent [@media(hover:hover)]:opacity-0 transition-opacity duration-300 ease-out [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
                      View design &rarr;
                    </span>
                  </div>
                </div>
                {/* Desktop-only quick actions -- `hidden` by default (touch devices rely on
                    the gallery modal instead, opened by tapping the card, for these same
                    actions at a real touch-target size), shown as a hover-capable-only flex
                    pill so it behaves exactly as it did before the modal existed on devices
                    that actually have a mouse. */}
                <div
                  className="absolute right-2 top-2 hidden shrink-0 items-center gap-2 rounded-full bg-black/40 px-2 py-1 backdrop-blur-sm transition duration-200 ease-out [@media(hover:hover)]:flex [@media(hover:hover)]:-translate-y-1 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:translate-y-0 [@media(hover:hover)]:group-focus-within:opacity-100"
                >
                  <button
                    onClick={e => onToggleLike(design, e)}
                    className={
                      'flex cursor-pointer items-center gap-1 p-1 -m-1 ' +
                      (likedIds.has(design.id) ? 'text-accent' : 'text-text hover:text-accent')
                    }
                    aria-label={likedIds.has(design.id) ? 'Unlike this design' : 'Like this design'}
                    title={likedIds.has(design.id) ? 'Unlike' : 'Like'}
                  >
                    <HeartIcon filled={likedIds.has(design.id)} />
                    {design.likes_count > 0 && <span className="text-xs">{design.likes_count}</span>}
                  </button>
                  {/* Animations don't print -- see lib/savedAnimation's printableRow. */}
                  {printableRow(design) && (
                    <button
                      onClick={e => onPrint(printableRow(design), e)}
                      className="cursor-pointer p-1 -m-1 text-text hover:text-accent"
                      aria-label="Print this design"
                      title="Print this design"
                    >
                      <ShirtIcon size={14} />
                    </button>
                  )}
                  {tab === 'mine' && (
                    <button
                      onClick={e => onDelete(design, e)}
                      className="cursor-pointer p-1 -m-1 text-xs text-text hover:text-accent"
                      aria-label="Delete design"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {moreToShow && (tab === 'public' || revealed) && (
        <div ref={sentinelRef} className="flex justify-center py-10">
          {loadingMore && <p className="text-sm text-text-muted">Loading more…</p>}
        </div>
      )}

      <GalleryModal
        design={openDesign}
        liked={!!openDesign && likedIds.has(openDesign.id)}
        canDelete={tab === 'mine'}
        onClose={() => setOpenDesignId(null)}
        onToggleLike={onToggleLike}
        onPrint={onPrint}
        onDelete={onDelete}
        onOpenStudio={onOpenStudio}
        featured={!!openDesign && !!featuredIds?.has(openDesign.id)}
        featureFull={!!featuredIds && featuredIds.size >= MAX_FEATURED}
        onToggleFeatured={featuredIds ? onToggleFeatured : null}
      />

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this design?"
        message="This can’t be undone."
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </PageContainer>
  );
}

// The order control on a Featured-tab card. Always visible (not hover-gated like the quick-action
// pill): it is an admin tool, and on a phone there is no hover to reveal it.
function FeaturedOrderPill({ slot, count, onMove }) {
  const arrow =
    'flex cursor-pointer items-center justify-center rounded-full p-1.5 text-text transition-colors hover:text-accent disabled:cursor-default disabled:opacity-30 disabled:hover:text-text';
  return (
    <div
      className="absolute left-2 top-2 flex items-center rounded-full bg-black/40 backdrop-blur-sm"
      onClick={e => e.stopPropagation()}
    >
      <button
        className={arrow}
        disabled={slot <= 1}
        onClick={e => onMove(-1, e)}
        aria-label="Move earlier on the homepage"
        title="Move earlier"
      >
        <ArrowIcon direction="left" size={12} />
      </button>
      <span
        className="min-w-[1.1em] text-center font-quicksand text-[10px] font-bold tabular-nums text-accent"
        title="Position on the homepage"
      >
        {slot}
      </span>
      <button
        className={arrow}
        disabled={slot >= count}
        onClick={e => onMove(1, e)}
        aria-label="Move later on the homepage"
        title="Move later"
      >
        <ArrowIcon size={12} />
      </button>
    </div>
  );
}
