import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import tinycolor from 'tinycolor2';
import { generateArtwork } from '../render/generateArtwork';
import { newSeed } from '../render/newSeed';
import renderArtwork from '../render/renderArtwork';
import { lookFor, withFound } from '../render/foundColors';
import { prepareNebula } from '../render/nebula';
import { yieldToPaint } from '../utils/yieldToPaint';
import { renderOffThread, renderCancelled, logRender, PRIORITY_DEFAULT } from '../render/renderOffThread';
import { toCompactDesign } from '../render/compactDesign';
import { isSameDesign, getStudioGeometrySettings } from '../render/designSettings';
import { densityFloorSize } from '../render/scale';
import { shrink } from '../render/shrink';
import { resolvedPalette } from '../render/resolvedPalette';
import { saveDesign, uploadDesignThumbnail } from '../lib/designs';
import { loadLinkedDesign, waitForLinkedDesign, designFromRow } from '../lib/linkedDesign';
import { compactAnimationData, is3DAnimation, storedVideo } from '../lib/savedAnimation';
import { readDesignPrefs, writeDesignPrefs } from '../lib/studioPrefs';
import { readActiveDesign, writeActiveDesign } from '../lib/activeDesignSession';
import { isChunkLoadError } from '../utils/staleChunk';
import { colorsForNewWork } from '../render/autoPalette';
import { dealColors } from '../render/dealColors';
import {
  readRecentDesigns,
  writeRecentDesigns,
  recordRecentDesign as recordInList,
  markRecentSaved,
  markRecentDeleted,
  RECENT_STORAGE_KEY
} from '../lib/recentDesigns';
import { useAuth } from './AuthContext';
import FileName from '../components/FileNameGenerator';

// The active design and what can be done with it (render it at any size, save it), shared by every page, so the shop
// and the product pages wear what was last made. `currentDesign` is generateArtwork()'s output; its seed, colors and
// settings are all renderDesignBlob needs to draw it again.

// Sized to cover a gallery card on a 2x screen, which 320 did not: measured live, the cards
// occupy 259 CSS px on the gallery page and 227 on the homepage, so a retina display asks for
// 518 and 454 device pixels and a 320px JPEG was being upscaled ~1.6x. Mobile happened to land
// at 318 needed against 320 stored (101%), which is why this went unnoticed -- phones were
// always correct and only desktop was soft.
//
// It became visible rather than merely true at GENERATOR_VERSION 9: that made elements about
// a third of their previous size within a square frame (see CLAUDE.md's thumbnail note), and
// fine detail survives an upscale far worse than the large flat gradient shapes this used to
// carry.
//
// Verified rather than assumed. Scoring each encode against the 2000px render resampled to a
// real 518px card -- i.e. including the upscale the browser actually performs -- RMSE drops
// 8.22 -> 5.42, 7.27 -> 4.73 and 5.48 -> 3.67 across three seeds, about a third better in
// every case. Files go 11-26KB -> 29-66KB, so the whole designs table's thumbnails move from
// roughly 0.7MB to 1.7MB: nowhere near the scale at which the design-mockups bucket became a
// quota problem.
//
// Changing this needs `backfill-thumbnails.mjs` re-run (bare, no --generator-version filter)
// to reach existing rows; its own copy of the constant must be kept in sync.
const THUMBNAIL_SIZE = 640;

// A thumbnail is made after its row is saved, and nothing else will ever make it: if the render
// or upload fails, the gallery card stays empty for good (2026-10-28: a 3D save came back with no
// thumbnail; the same render succeeded later, so the failure was a moment in that browser, not
// the code). So one failure is retried after a pause, with a fresh render, before giving up --
// and if the owner later sees the card still empty, `repairThumbnail` makes it again.
const THUMBNAIL_RETRY_MS = 2000;

// One job per design for the whole visit, shared by Save and repair: a card that 404s while its
// save's own upload is still running waits on that upload instead of rendering a second copy, and
// a design whose repair failed is not re-rendered every time its card mounts. Each job resolves
// true once the thumbnail is in Storage, false if it gave up; it never rejects.
const THUMBNAIL_JOBS = new Map();

// A 3D thumbnail is drawn by code the page loads on demand, and a tab older than the last deploy
// cannot load it (utils/staleChunk.js): the file is gone, so retrying in this tab fails the same
// way. The row is already saved, so the page is not reloaded under the visitor for it; the job is
// written down here instead and made by the next page load that has this owner signed in
// (`runPendingThumbnails`). Kept in localStorage so a closed tab still gets it on the next visit.
const PENDING_THUMBS_KEY = 'cf-thumb-pending';
const PENDING_THUMBS_MAX = 20;

function readPendingThumbs() {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_THUMBS_KEY) || '[]');
    return Array.isArray(list) ? list.filter(e => e && typeof e.id === 'string' && typeof e.userId === 'string' && e.data) : [];
  } catch {
    return [];
  }
}

function writePendingThumbs(list) {
  try {
    if (list.length) localStorage.setItem(PENDING_THUMBS_KEY, JSON.stringify(list.slice(-PENDING_THUMBS_MAX)));
    else localStorage.removeItem(PENDING_THUMBS_KEY);
  } catch {
    // Full or blocked: the owner's gallery card repairs it instead, once it is seen empty
  }
}

function queuePendingThumb(entry) {
  writePendingThumbs([...readPendingThumbs().filter(e => e.id !== entry.id), entry]);
}

/**
 * @param {string} designId
 * @param {() => Promise<Blob>} render
 * @param {{ data?: any, userId?: string }} [pending] what to write down if this tab is stale
 */
function makeThumbnail(designId, render, pending = {}) {
  const attempt = () => render().then(blob => uploadDesignThumbnail(designId, blob));
  const job = attempt()
    .catch(err => {
      if (isChunkLoadError(err)) {
        console.warn('Thumbnail needs a newer build; queued for the next page load:', err);
        if (pending.data && pending.userId) queuePendingThumb({ id: designId, data: pending.data, userId: pending.userId });
        throw err;
      }
      console.warn('Thumbnail failed, retrying once:', err);
      return new Promise(resolve => setTimeout(resolve, THUMBNAIL_RETRY_MS)).then(attempt);
    })
    .then(
      () => true,
      err => {
        console.error('Thumbnail upload failed:', err);
        return false;
      }
    );
  THUMBNAIL_JOBS.set(designId, job);
  return job;
}

// How a stored (compact) row's thumbnail is drawn, or null if it has nothing to draw from. A 3D
// flight's is a real frame of the flight (its seam frame), not the 2D artwork it is built from --
// the card should show what opening it plays. A 2D animation's is its first frame.
function thumbnailRender(data, renderDesignBlob) {
  if (is3DAnimation(data)) {
    const { cycleDuration, speedRamp } = storedVideo(data);
    return () =>
      import('../animation3d/renderStill').then(({ render3DStill }) =>
        render3DStill(data.design, { duration: cycleDuration, speedRamp, width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE })
      );
  }
  if (data?.seed === undefined) return null;
  return () => renderDesignBlob(data, THUMBNAIL_SIZE, THUMBNAIL_SIZE, { highDensity: true });
}

// Repairs run one at a time: an owner's gallery with several empty cards must not start several
// full renders (and WebGL contexts) at once.
let repairQueue = /** @type {Promise<any>} */ (Promise.resolve());

const StudioContext = createContext(null);

export function StudioProvider({ children }) {
  // StudioProvider is nested inside AuthProvider (see App.jsx), so it's safe to read auth
  // state directly here rather than threading `user` through every caller of saveCurrentDesign.
  const { user } = useAuth();

  // The visitor's OWN chosen settings -- the palette and geometry sliders they last worked in,
  // restored from localStorage (lib/studioPrefs.js). Kept apart from currentDesign on purpose
  // (Aaron, 2026-11-18): activating an artwork (a featured card, a `?id=` link, a gallery or share
  // load, a Recent pick) changes what is ON SCREEN, never these. Only the studio panel writes them
  // (DisplayCanvas reports every edit through setChosenSettings), and every Generate anywhere --
  // the studio, the hero, the mini generators -- makes new work from them. Before, loading a design
  // copied its settings into the panel and the remembered prefs, so one look at a featured design
  // with a stored legacy chance of 40% left the visitor's generator making near-geometry-free work.
  const [chosenSettings, setChosen] = useState(() => {
    const prefs = readDesignPrefs();
    // Studio defaults with nothing stored: new work, not a stored design's legacy resolution.
    return { colors: prefs?.colors ?? [], geometry: getStudioGeometrySettings(prefs?.settings) };
  });
  const chosenRef = useRef(chosenSettings);
  chosenRef.current = chosenSettings;

  // Seed a random default so the store always has something to preview even on a cold
  // deep-link to /shop (no Studio visit), made from the chosen settings so the very first design
  // of the session is already in the visitor's style -- no "generate the default, then correct
  // it" flash, and every surface deriving from currentDesign starts out agreeing.
  //
  // The SEED is deliberately not restored: a visit still opens on artwork nobody has seen,
  // it just arrives in the style they chose. Only the settings persist, not the design.
  //
  // The exception is a RELOAD of this tab away from the homepage and the studio (an iOS memory
  // reload, Stripe's cancel link, a refresh on a product page): it comes back on the design it had
  // -- lib/activeDesignSession.js, written by the effect beside the chosen-settings one below.
  const [restored] = useState(readActiveDesign);
  const [currentDesign, setCurrentDesign] = useState(() => {
    if (restored) return restored.design;
    const seed = newSeed(chosenSettings.geometry.nebulaAmount);
    const picked = colorsForNewWork(seed, chosenSettings.colors);
    const colors = picked.colors.length ? picked.colors : dealColors(seed);
    let first = generateArtwork(seed, 1080, 1080, colors, { geometry: chosenSettings.geometry });
    // Its colors written down, like all of v2's new work (v2/studio/usePiece `pinned`), so changing one of them
    // moves nothing else
    const dealt = picked.autoPalette || !chosenSettings.colors.length;
    if (first.colors.length < 2) {
      const stated = resolvedPalette(first).map(c => tinycolor(c).toHexString().toUpperCase());
      first = generateArtwork(seed, 1080, 1080, stated.slice(0, 6), { geometry: chosenSettings.geometry });
    }
    if (dealt) first.autoPalette = true;
    return first;
  });
  // The design on screen as of the last render, for async work that must not land on a newer one.
  const currentDesignRef = useRef(currentDesign);
  currentDesignRef.current = currentDesign;
  // A design to put in the Recent list: the visit's opening one, a linked one, or a picked one. The studio and home
  // page record the ones they make themselves, and recording the same one twice changes nothing.
  const toRecordRef = useRef(currentDesign);
  // Last value written by the persistence effect below, so an unchanged design (an animation
  // frame build, a re-render) costs no localStorage write.
  const lastPersistedRef = useRef(null);
  // Tracks the exact image-design object (by reference -- see buildConfig's onDesignChange,
  // which hands the same object to setCurrentDesign that DisplayCanvas keeps as this.mainConfig)
  // that was last saved, so "is the CURRENT design already saved" is a single shared fact
  // rather than something each caller of saveCurrentDesign tracks separately. That sharing is
  // the fix for a real bug: saving from the studio's own panel didn't used to update the
  // mini-generator widget's (locally-tracked) saved state, so visiting /shop right after a
  // studio save still showed an enabled "Save" button and produced a duplicate row.
  const [savedDesign, setSavedDesign] = useState(() => (restored?.savedId ? restored.design : null));
  // The saved row's id alongside the design object above -- DisplayCanvas needs this to
  // rebuild a working share link when a design that was already saved (e.g. via the
  // mini-generator widget) is handed off into the Studio via initialDesign, rather than
  // loaded via a share/gallery URL (the only other path that used to set a share link).
  const [savedDesignId, setSavedDesignId] = useState(() => restored?.savedId ?? null);
  // ...and its title, so the studio's exports of a design saved elsewhere (the mini-generator)
  // carry the name it has in the gallery.
  const [savedDesignTitle, setSavedDesignTitle] = useState(() => restored?.savedTitle ?? null);
  // The studio's recent generations (lib/recentDesigns.js), restored from this device. `currentId`
  // is the entry on screen in the studio; it is never stored, since a visit opens on new artwork.
  const [recent, setRecent] = useState(() => ({ entries: readRecentDesigns(), currentId: null }));
  // The saved fact as of the last render, so recording a design can tell whether it is a gallery
  // row without recordRecentDesign changing identity on every save.
  const savedRef = useRef({ design: null, id: null, title: null });
  savedRef.current = { design: savedDesign, id: savedDesignId, title: savedDesignTitle };

  // Render any design config to a JPEG blob at the given size, off-canvas. Generalized from
  // DisplayCanvas.renderArtworkBlobAt -- recompose per ratio (regenerate from seed/colors),
  // not a downscaled screenshot. `includeGeometry`
  // (default true) and `geometryLayout` (default null) are render context, not part of the
  // design -- only merch placement rendering (lib/printful.js's capRenderStrategy) ever
  // passes these, driven by ProductPage.jsx's per-placement geometry checkboxes and
  // two-leg-canvas layout toggle respectively.
  //
  // `highDensity` (default false): when the output size is small display real estate (a
  // gallery thumbnail, a modal preview) rather than a size someone chose for a specific
  // reason (a merch placement's own printfile-matched size, or a live-preview size where
  // regenerating a much bigger canvas on every keystroke/generate would add real input lag),
  // generate at a denser canvas (render/scale.js's densityFloorSize) and downscale into the
  // requested output -- otherwise getCountScale's own area-based falloff makes a small
  // direct render genuinely sparser than "the same design at a size someone would call the
  // real image," not just smaller (see densityFloorSize's comment; caught the same way
  // TshirtPreview's identical issue was). Opt-in, not the default, specifically so this
  // doesn't add render cost to the hot paths that already call this on every design change
  // (the mini-generator/footer/mobile-nav previews) -- only callers that render once per
  // save or on-demand (thumbnails, the gallery modal) opt in. A number is a long edge of its own to
  // draw at, for pictures so small that the full floor would be wasted on them.
  const renderTurnRef = useRef(Promise.resolve());
  const renderDesignBlob = useCallback(
    async (
      config,
      width,
      height,
      {
        includeGeometry = true,
        geometryLayout = null,
        mirrorX = false,
        highDensity = false,
        sizeFrame = null,
        legSymmetry = false,
        geometryScale = 1,
        priority = PRIORITY_DEFAULT,
        nebulaPixels = null,
        // An AbortSignal: the caller no longer wants this render (it unmounted, or its design
        // changed). The promise then rejects with renderCancelled() and nothing more is drawn --
        // see render/renderOffThread.js for why that matters.
        signal = null
      } = {}
    ) => {
      const { width: genWidth, height: genHeight } = highDensity
        ? densityFloorSize(width, height, highDensity === true ? undefined : highDensity)
        : { width, height };
      const renderContext = { includeGeometry, geometryLayout, mirrorX, sizeFrame, legSymmetry, geometryScale, nebulaPixels };
      // In the render worker (render/renderOffThread.js) when there is one: the page then does
      // nothing for this render but receive the image.
      const offThread = await renderOffThread(
        [config.seed, genWidth, genHeight, config.colors || [], config.settings ?? null, renderContext],
        { width, height, quality: 0.85 },
        priority,
        signal
      );
      if (offThread) return offThread;
      if (signal?.aborted) throw renderCancelled();
      // On the page: one render at a time, each after a paint (2026-10-19, Aaron: a few lost
      // frames "right as you press generate"). Every surface showing the design asks for its
      // render from the same effect flush right after the click, so their generateArtwork calls
      // all ran in ONE task in the click's frame. Taking turns puts each in its own task.
      const pageStart = performance.now();
      const turn = renderTurnRef.current.then(yieldToPaint);
      renderTurnRef.current = turn;
      await turn;
      if (signal?.aborted) throw renderCancelled();
      const pageDrawStart = performance.now();
      const built = generateArtwork(config.seed, genWidth, genHeight, config.colors, config.settings, renderContext);
      await prepareNebula(built); // off the main thread (render/nebula.js)
      if (signal?.aborted) throw renderCancelled();
      const canvas = renderArtwork(built);
      let outputCanvas = canvas;
      if (genWidth !== width || genHeight !== height) {
        // genWidth/genHeight share width/height's exact aspect (densityFloorSize scales
        // uniformly) -- a plain scaled draw is a true downsample, no cropping needed.
        outputCanvas = shrink(canvas, width, height);
      }
      const pageDrawn = performance.now();
      const blob = await new Promise(resolve => outputCanvas.toBlob(resolve, 'image/jpeg', 0.85));
      logRender({
        size: `${width}x${height}`,
        priority,
        path: 'PAGE',
        wait: Math.round(pageDrawStart - pageStart),
        phases: `main-thread ${Math.round(pageDrawn - pageDrawStart)} (incl. nebula wait)`,
        total: Math.round(performance.now() - pageStart)
      });
      outputCanvas.width = 0;
      outputCanvas.height = 0;
      return blob;
    },
    []
  );

  // The list is written whenever it changes; a design re-recorded as current leaves the entries
  // array untouched, so most stills that land cost no write at all.
  const lastRecentRef = useRef(recent.entries);
  useEffect(() => {
    if (recent.entries === lastRecentRef.current) return;
    lastRecentRef.current = recent.entries;
    writeRecentDesigns(recent.entries);
  }, [recent.entries]);

  // Another tab changed the list: take its version, or the next write from this tab -- holding a
  // copy from before -- would put back what it had and drop the other tab's designs (measured: two
  // tabs generating in turn kept 4 of 7).
  useEffect(() => {
    const onStorage = e => {
      if (e.key !== RECENT_STORAGE_KEY) return;
      const entries = readRecentDesigns();
      lastRecentRef.current = entries;
      setRecent(prev => ({ entries, currentId: entries.some(x => x.id === prev.currentId) ? prev.currentId : null }));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // A still reached the screen (DisplayCanvas reports every one, hero and studio alike).
  const recordRecentDesign = useCallback(design => {
    if (!design?.seed) return;
    const saved = savedRef.current;
    const asSaved = saved.id && isSameDesign(saved.design, design) ? { id: saved.id, title: saved.title } : null;
    setRecent(prev => recordInList(prev.entries, prev.currentId, design, asSaved));
  }, []);

  // The chosen settings, from a panel edit. Either half may be omitted. An unchanged value keeps
  // the same object, so a re-report (DisplayCanvas reports on every state change touching them)
  // costs nothing downstream.
  const setChosenSettings = useCallback(({ colors, geometry }) => {
    setChosen(prev => {
      const next = { colors: colors ?? prev.colors, geometry: geometry ?? prev.geometry };
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
  }, []);

  // The tab's active design, for a reload to come back to (lib/activeDesignSession.js). With the
  // row it is, when it is one, so it comes back "Saved".
  useEffect(() => {
    const saved = isSameDesign(savedDesign, currentDesign) ? { id: savedDesignId, title: savedDesignTitle } : {};
    writeActiveDesign(currentDesign, saved);
  }, [currentDesign, savedDesign, savedDesignId, savedDesignTitle]);

  // Persist the chosen settings -- the single write point for `cf-studio:design`. Nothing about
  // the design on screen reaches it, which is the whole point (see chosenSettings above).
  useEffect(() => {
    const value = { colors: chosenSettings.colors, settings: { geometry: chosenSettings.geometry } };
    const serialized = JSON.stringify(value);
    if (serialized === lastPersistedRef.current) return;
    lastPersistedRef.current = serialized;
    writeDesignPrefs(value);
  }, [chosenSettings]);

  // A design waiting to go in the Recent list goes in once it is the one on screen. While a `?id=` link is still
  // loading, the visit's opening design is about to be replaced unseen, so it waits for that.
  useEffect(() => {
    if (toRecordRef.current !== currentDesign) return undefined;
    let on = true;
    waitForLinkedDesign().then(() => {
      if (!on || toRecordRef.current !== currentDesign) return;
      toRecordRef.current = null;
      recordRecentDesign(currentDesign);
    });
    return () => {
      on = false;
    };
  }, [currentDesign, recordRecentDesign]);

  // A fresh seed in the visitor's CHOSEN settings -- what Generate means everywhere, the studio's
  // own button included (DisplayCanvas's sliders are those same settings). Never the settings of
  // the design on screen: a featured card or a loaded design is something being looked at, not a
  // style the next Generate inherits.
  const generateRandom = useCallback(() => {
    setCurrentDesign(() => {
      const { colors, geometry } = chosenRef.current;
      const seed = newSeed(geometry.nebulaAmount);
      const picked = colorsForNewWork(seed, colors);
      const next = generateArtwork(seed, 1080, 1080, picked.colors, { geometry });
      if (picked.autoPalette) next.autoPalette = true;
      // Set from the updater so it names the design actually committed (StrictMode runs an
      // updater twice and keeps the second result)
      toRecordRef.current = next;
      return next;
    });
  }, []);

  // Persist a design to the signed-in user's gallery. Throws (rather than silently no-op'ing)
  // so callers -- the studio's save panel, the mini-generator widget -- can each show their own
  // error state. Ported from the old DisplayCanvas.saveToGallery/uploadThumbnailFor.
  //
  // Gives every save a generated name (the same astro-themed generator already used for
  // export filenames -- src/components/FileNameGenerator.js) rather than leaving the gallery
  // row title null, which is why every card read "Untitled". The studio passes the name its
  // exports of this piece already carry, so the downloaded file and the gallery card match.
  const saveCurrentDesign = useCallback(
    async (kind, data, title = null) => {
      if (!user) throw new Error('Sign in to save designs.');
      // Compact here -- not left to each caller -- so a future save path can't repeat a
      // real bug this fixed: the mini-generator widget's Save button passed the raw,
      // uncompacted generateArtwork() output straight through (no compaction at all),
      // which let some rows balloon to multi-megabyte jsonb (a resolved starFieldConfig
      // alone can be several MB) and was the dominant driver of this project's Supabase
      // egress. toCompactDesign is idempotent, so this is a no-op for callers (DisplayCanvas's
      // own Save button) that already compact before calling this.
      const plain = data.animation ? compactAnimationData(data) : toCompactDesign(data);
      // A chaos piece is saved with the colors found in it, for the pages that show them without its picture
      await lookFor(plain.design ?? plain, renderDesignBlob);
      const compactData = withFound(plain);
      const row = await saveDesign({ kind, data: compactData, title: title || FileName(), isPublic: true });
      if (kind === 'image') {
        setSavedDesign(data);
        setSavedDesignId(row.id);
        setSavedDesignTitle(row.title);
        setRecent(prev => ({ ...prev, entries: markRecentSaved(prev.entries, data, row.id, row.title) }));
      }
      // Best-effort: a thumbnail failure shouldn't undo the save that already succeeded.
      const render = thumbnailRender(compactData, renderDesignBlob);
      if (render) makeThumbnail(row.id, render, { data: compactData, userId: user.id });
      return row;
    },
    [user, renderDesignBlob]
  );

  // Makes a missing thumbnail again, for a gallery card whose image never loaded. Only the owner's
  // browser can: Storage takes uploads only into the uploader's own folder. Resolves true once the
  // thumbnail exists (the card then reloads it), false if it could not be made. Covers what the
  // save's own retry cannot -- a tab closed or left before the upload finished.
  const repairThumbnail = useCallback(
    design => {
      if (!user || design.user_id !== user.id) return Promise.resolve(false);
      const existing = THUMBNAIL_JOBS.get(design.id);
      if (existing) return existing;
      const render = thumbnailRender(design.data, renderDesignBlob);
      if (!render) return Promise.resolve(false);
      const job = repairQueue.then(() => makeThumbnail(design.id, render, { data: design.data, userId: user.id }));
      THUMBNAIL_JOBS.set(design.id, job);
      repairQueue = job;
      return job;
    },
    [user, renderDesignBlob]
  );

  // Thumbnails a stale tab could not make (see PENDING_THUMBS_KEY), made once this owner is signed
  // in on a page load that has the current build. Each is taken off the list before it runs, so
  // one that fails for any other reason is not retried on every load; a stale tab puts it back.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const all = readPendingThumbs();
    const mine = all.filter(e => e.userId === userId);
    if (!mine.length) return;
    writePendingThumbs(all.filter(e => e.userId !== userId));
    for (const entry of mine) {
      if (THUMBNAIL_JOBS.has(entry.id)) continue;
      const render = thumbnailRender(entry.data, renderDesignBlob);
      if (!render) continue;
      const job = repairQueue.then(() => makeThumbnail(entry.id, render, entry));
      THUMBNAIL_JOBS.set(entry.id, job);
      repairQueue = job;
    }
  }, [userId, renderDesignBlob]);

  // Record an EXISTING gallery row as the saved design, for the load-by-id path (a gallery
  // "Open in studio", or a share link). saveCurrentDesign is the only other thing that sets
  // this, so before this existed a loaded design left savedDesign at null and every
  // MiniGenerator widget offered "Save" for a design already sitting in the gallery --
  // clicking it inserted a duplicate row. The studio panel's own button was right, because
  // DisplayCanvas.loadImageFromUrl sets its local isSaved: true; it was only the shared fact
  // that never learned. Same shape as the isSameDesign bug below, different cause, which is
  // why fixing that one didn't cover this.
  //
  // Takes the design the canvas actually built (not the raw row), so it is the very object
  // handed to setCurrentDesign and isSameDesign cannot disagree about a normalised `settings`
  // or an auto-palette's empty `colors`.
  const markDesignSaved = useCallback((design, id, title = null) => {
    if (!design || !id) return;
    setSavedDesign(design);
    setSavedDesignId(id);
    setSavedDesignTitle(title);
    setRecent(prev => ({ ...prev, entries: markRecentSaved(prev.entries, design, id, title) }));
  }, []);

  // The inverse of markDesignSaved, for the Gallery's delete action: the row backing the
  // shared "this design is saved" fact is gone, so every surface reading it (the studio
  // panel's Save button and share link, every MiniGenerator widget) must stop claiming the
  // active design is in the gallery -- otherwise deleting the design you just made and
  // navigating back showed "Saved" with a share link pointing at a row that no longer
  // exists, and no way to save it again. The design itself stays active on purpose: what
  // was deleted is the saved copy, not the artwork on screen.
  //
  // Scoped by id rather than clearing unconditionally, so deleting some OTHER design from
  // the gallery leaves the active one's saved state alone.
  const markDesignDeleted = useCallback(
    id => {
      // Any deleted row, not only the active one: an older entry in the Recent list may be it.
      if (id) setRecent(prev => ({ ...prev, entries: markRecentDeleted(prev.entries, id) }));
      if (!id || id !== savedDesignId) return;
      setSavedDesign(null);
      setSavedDesignId(null);
      setSavedDesignTitle(null);
    },
    [savedDesignId]
  );

  // A link naming a saved design (`/shop?id=...`, see lib/linkedDesign.js) makes it the active
  // design once it loads -- unless the visitor has already moved on (a Generate before the row
  // arrived), which a late load must not undo. It arrives saved, so Save reads "Saved".
  useEffect(() => {
    const opening = currentDesignRef.current;
    let cancelled = false;
    loadLinkedDesign().then(linked => {
      if (cancelled || !linked || currentDesignRef.current !== opening) return;
      toRecordRef.current = linked.design;
      // Now, not on the next render: renders waiting on the link read it as soon as this returns.
      currentDesignRef.current = linked.design;
      setCurrentDesign(linked.design);
      markDesignSaved(linked.design, linked.id, linked.title);
    });
    return () => {
      cancelled = true;
    };
  }, [markDesignSaved]);

  // A saved row made the active design on a click -- the homepage's featured cards, which take the
  // visitor to the shop already wearing it. Exactly what a `?id=` link does once its row lands
  // (above), minus the wait: the row is already in hand. Returns false for a row that cannot be
  // printed (an animation), so the caller can decide what to do instead.
  const activateSavedDesign = useCallback(
    row => {
      const linked = designFromRow(row);
      if (!linked) return false;
      // Already on screen (picked twice, or the visitor generated it): keep the object every
      // surface has rendered, rather than a copy that would make each render it again.
      const design = isSameDesign(currentDesignRef.current, linked.design) ? currentDesignRef.current : linked.design;
      if (design === linked.design) {
        toRecordRef.current = design;
        currentDesignRef.current = design;
        setCurrentDesign(design);
      }
      markDesignSaved(design, linked.id, linked.title);
      return true;
    },
    [markDesignSaved]
  );

  const value = {
    currentDesign,
    setCurrentDesign,
    chosenSettings,
    setChosenSettings,
    renderDesignBlob,
    generateRandom,
    saveCurrentDesign,
    repairThumbnail,
    markDesignSaved,
    markDesignDeleted,
    activateSavedDesign,
    // By what the design is, never by object: a saved copy is a different object from the one on screen
    isCurrentDesignSaved: isSameDesign(savedDesign, currentDesign),
    savedDesignId,
    savedDesignTitle,
    recentDesigns: recent.entries,
    recordRecentDesign
  };
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used within a StudioProvider');
  return ctx;
}
