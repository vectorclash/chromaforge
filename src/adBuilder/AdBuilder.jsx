import React, { useEffect, useMemo, useRef, useState } from 'react';
import saveAs from 'file-saver';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { listMyDesigns, getDesign, getThumbnailUrl } from '../lib/designs';
import { listCatalogProducts, STARTER_PRODUCT_IDS } from '../lib/printful';
import { toCompactDesign, withCurrentGeneratorVersion } from '../render/compactDesign';
import { isSameDesign } from '../render/designSettings';
import { encodeMp4, exportBitrate } from '../lib/videoEncode';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { Marks, Shares, Tabs, V2Root } from '../v2/parts';
import logoUrl from '../assets/images/logo.svg';
import { Button, Confirm, Row, Section, Segmented, Toggle } from './ui';
import ProductSlot, { slotPhotos } from './ProductSlot';
import InstagramOverlay from './InstagramOverlay';
import DesignThumb from './DesignThumb';
import PostCopy from './PostCopy';
import ShopLink from './ShopLink';
import InstagramPost from './InstagramPost';
import Cover from './Cover';
import { COVER_NOTES, coverOf, withCover } from './coverTime';
import FeedPreview, { FlightPlayer } from './FeedPreview';
import FeedSlides, { FlightOptions } from './FeedSlides';
import StockRender from './StockRender';
import ExportProgress from './ExportProgress';
import { readFlightQuality, writeFlightQuality, sceneQuality, clipQuality } from './flightQuality';
import FlightQuality from './FlightQualityPanel';
import {
  FEED_W,
  FEED_H,
  everyAngleSlides,
  renderSlideFiles,
  renderFlightClip,
  renderFlightFrame,
  flightOptions,
  isFlightOnly,
  loadImage
} from './feedPost';
import { DEFAULT_POST, fullCaption } from './postText';
import { createProofExplainer, proofExplainTimeline } from './proof/explainer';
import { nameFor } from './proof/names';
import { createProofReel } from './proof/reel';
import { adTimeline, AD_FPS, DEFAULT_TEMPO, AD_SIZES, adSize } from './adTimeline';
import { planFromLink, renderMusic, encodeWav, loadWav } from './orrery';
import { adNameFor } from './adName';
import { keepFile, listSavedAds, loadAd, saveAd, adSlug } from './devApi';

// The explainer's tapped pieces are fresh designs (`salt` picks a different set), and the garment it ends on.
const DEFAULT_EXPLAIN = { salt: 0, garment: 'tee' };
// Before there is a design to take them from
const HOUSE = ['#ff003d', '#0088ff', '#ffffff', '#59ff00', '#1f1f1f'];

// The local ad builder: an Instagram Reel of a design flying through 3D and landing on the
// products, cut to music from Orrery -- or a feed post of the same design and photos, as one image
// or a carousel (see feedPost.js). See ad-builder.html for how to open it.

// The preview is drawn at half the export size, in a frame of the export's shape: as tall as the
// window allows for 9:16, 4:5 and 1:1, as wide as it allows for 16:9.
const PREVIEW_HEIGHT = 'min(100dvh - 250px, 960px)';
const PREVIEW_WIDTH = 'min(100%, 1120px)';
const previewFrame = sz =>
  sz.width > sz.height
    ? { width: '100%', aspectRatio: `${sz.width} / ${sz.height}` }
    : { height: PREVIEW_HEIGHT, aspectRatio: `${sz.width} / ${sz.height}` };
// A wide frame takes its width from the stage around it, which takes it from the column.
const previewStage = sz => (sz.width > sz.height ? { width: PREVIEW_WIDTH } : undefined);
// The transport row under it, as wide as the frame (at least 360px).
const previewRow = sz =>
  sz.width > sz.height
    ? { width: PREVIEW_WIDTH }
    : { width: `max(360px, calc(${PREVIEW_HEIGHT} * ${sz.width} / ${sz.height}))` };
const nebulaStyleOf = design => design?.settings?.geometry?.nebulaStyle;
const FLIGHT_BARS = [1, 2, 3, 4];
// The Flight mode's lengths with music, in bars (those between 3s and 30s at the take's tempo).
const FLIGHT_BAR_COUNTS = [1, 2, 3, 4, 6, 8];
const PRODUCT_BARS = [0.5, 1, 2];
const MAX_PRODUCTS = 5;
const ROOT_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const AD_FILE_VERSION = 1;
const INSTAGRAM_VIDEO_BITRATE = 18_000_000;

const fmt = t => `${t.toFixed(2)}s`;

// Product slots carry a stable id so each keeps its own mockup state when one is removed.
// A slot's identity (its React key, and how an edit finds its slot). Random rather than a module
// counter: a counter restarts at 1 whenever the dev server hot-reloads this file, while the slots
// on screen keep their old ids, so the next slot added took the first one's id and every edit then
// changed both (Aaron, 2026-12-19, after this file was edited mid-session).
const slotId = () => crypto.randomUUID();
const newSlot = productId => ({ uid: slotId(), productId, photos: [] });

// The design a saved row prints: the row's own design for an image, an animation's one design.
function designOfRow(row) {
  if (row.kind === 'image') return row.data;
  return row.data?.design ?? null;
}

export default function AdBuilder() {
  const { user, authResolved } = useAuth();
  const { currentDesign } = useStudio();

  // ── What the ad is made of ──────────────────────────────────────────────────
  const [design, setDesign] = useState(null); // { title, id, data: compact design }
  const [slots, setSlots] = useState(() => [newSlot(STARTER_PRODUCT_IDS[0])]);
  const [music, setMusic] = useState({ link: '', plan: null, audioUrl: null, duration: null });
  const [musicBuffer, setMusicBuffer] = useState(null);
  const [timing, setTiming] = useState({ flightBars: 1, productBars: 1 });
  const [overlay, setOverlay] = useState({ show: true, text: 'chromaforge.app' });
  const [name, setName] = useState('');
  const [post, setPost] = useState(DEFAULT_POST);
  // 'reel' (the music ad), 'feed' (an image or carousel), 'flight': the flight on its own,
  // posted as a 9:16 Reel with its own length, ramp and objects (`flight`, flightOptions' shape),
  // or 'explain': a Reel showing how the site works -- tap, keep, wear (see proof/explainer.js).
  const [format, setFormat] = useState('reel');
  // The size the Reel, Flight and Explainer export at (AD_SIZES). Feed posts keep their own 4:5. An
  // ad saved before sizes has none, and is 9:16.
  const [size, setSize] = useState(AD_SIZES[0].id);
  const sz = adSize(size);
  // Instagram's UI overlay and posting are for Reels, which are 9:16.
  const isReelSize = sz.id === '9:16';
  const [explain, setExplain] = useState(DEFAULT_EXPLAIN);
  // `text`: the piece's name, seed and colors over the flight (proof/flightText.js). An ad saved before there
  // was any has none.
  const [flight, setFlight] = useState({ text: true });
  // The flight's quality in every export (flightQuality.js), remembered on this machine.
  const [flightQuality, setFlightQuality] = useState(readFlightQuality);
  useEffect(() => writeFlightQuality(flightQuality), [flightQuality]);
  const [feed, setFeed] = useState({ slides: [] });

  // ── Supporting data and UI state ────────────────────────────────────────────
  const [catalog, setCatalog] = useState(
    STARTER_PRODUCT_IDS.map(id => ({ id, title: `Product ${id}` }))
  );
  const [myDesigns, setMyDesigns] = useState(null);
  const [linkInput, setLinkInput] = useState('');
  const [designError, setDesignError] = useState(null);
  const [musicBusy, setMusicBusy] = useState(null); // null | 'loading' | progress 0..1
  const [musicError, setMusicError] = useState(null);
  // What the Orrery link field shows while it is being edited; null shows the loaded link. With a
  // track loaded, focusing the field empties it so a new link can be pasted straight in, and
  // leaving it empty puts the loaded link back.
  const [linkDraft, setLinkDraft] = useState(null);
  const [savedAds, setSavedAds] = useState([]);
  // The saved file this ad came from or was last saved to, and which opening of an ad this is. Work that
  // ends after another ad was opened checks it before writing anything into the one on screen.
  const [file, setFile] = useState({ slug: null, opening: 0 });
  const [replacing, setReplacing] = useState(null); // the other saved ad that Save would replace
  const [notice, setNotice] = useState(null);
  const [undoNew, setUndoNew] = useState(null); // the ad that New put away, while its Undo is offered
  const [showIg, setShowIg] = useState(true);
  const [previewState, setPreviewState] = useState('empty'); // empty | building | ready | error
  const [previewError, setPreviewError] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [exportState, setExportState] = useState(null); // null | { label, progress }
  const [stockBusy, setStockBusy] = useState(false); // the stock master is rendering or previewing
  const [slideIndex, setSlideIndex] = useState(0);
  const [feedImages, setFeedImages] = useState(() => new Map()); // photo url -> decoded image

  const flightDesign = useMemo(
    () =>
      design
        ? {
            seed: design.data.seed,
            colors: design.data.colors || [],
            settings: design.data.settings ?? null
          }
        : null,
    [design]
  );
  const mockupDesign = useMemo(
    () => (design ? withCurrentGeneratorVersion(design.data) : null),
    [design]
  );
  const photos = useMemo(
    // Every chosen photo is its own beat: slot by slot, in each slot's own order.
    () =>
      slots.flatMap(s =>
        slotPhotos(s)
          .filter(p => p.url)
          .map(p => ({
            url: p.url,
            productId: s.productId,
            source: p.source
          }))
      ),
    [slots]
  );
  // The Reel's flight only runs while the Reel is what is being made.
  const reelDesign = format === 'reel' ? flightDesign : null;

  // A feed post's slides, less any photo no longer in the products (a new design takes its
  // mockup photos away).
  const photoByUrl = useMemo(() => new Map(photos.map(p => [p.url, p])), [photos]);
  const feedSlides = useMemo(
    () => feed.slides.filter(s => s.type !== 'photo' || photoByUrl.has(s.url)),
    [feed.slides, photoByUrl]
  );
  const feedIndex = Math.min(slideIndex, Math.max(0, feedSlides.length - 1));

  const tempo = music.plan?.state?.tempo || DEFAULT_TEMPO;
  const timeline = useMemo(
    () =>
      adTimeline({
        tempo,
        flightBars: timing.flightBars,
        productBars: timing.productBars,
        productCount: photos.length
      }),
    [tempo, timing, photos.length]
  );
  // The Flight mode with music loops on a bar line, as the Reel's cuts land on one: its length is
  // a whole number of bars (`flight.bars`) at the take's tempo, from 3s (Instagram's shortest
  // Reel) to 30s. Without music it is the plain seconds choice.
  const barSec = 240 / tempo;
  const flightBarChoices = FLIGHT_BAR_COUNTS.filter(b => b * barSec >= 3 && b * barSec <= 30);
  const flightBars = music.plan
    ? flightBarChoices.includes(flight.bars)
      ? flight.bars
      : flightBarChoices.reduce((best, b) =>
          Math.abs(b * barSec - flightOptions(flight).seconds) <
          Math.abs(best * barSec - flightOptions(flight).seconds)
            ? b
            : best
        )
    : null;
  const flightPlay = flightBars ? { ...flight, seconds: flightBars * barSec } : flight;
  const flightSeconds = flightOptions(flightPlay).seconds;
  const flightTextOn = flight.text ? { title: design?.title ?? null } : null;
  const explainTL = useMemo(() => proofExplainTimeline(tempo), [tempo]);
  // The timeline the preview, export and music follow: the Reel's or the explainer's.
  const activeTimeline = format === 'explain' ? explainTL : timeline;
  // How long the music must be: the timeline, or the flight's loop.
  const adLength = format === 'flight' ? flightSeconds : activeTimeline.total;
  // Where a song's drop (or chorus) lands: the ad's payoff, on the bar line at or before it --
  // the first product in the Reel, Wear in the explainer (a beat off the bar), and the loop's
  // start in the Flight mode. A loop link has no drop, and ignores it.
  const hookAt = !music.plan?.song
    ? 0
    : format === 'reel'
      ? timeline.flight
      : format === 'explain'
        ? Math.floor(explainTL.wear / explainTL.bar + 1e-9) * explainTL.bar
        : 0;
  // The cover's moment: its format's default, or the frame chosen for it (coverTime.js)
  const cover =
    format === 'feed'
      ? null
      : coverOf(post, format, format === 'flight' ? { total: flightSeconds } : activeTimeline);
  const coverState = { timeline: activeTimeline, overlay, explain, cover: !cover?.own };
  const musicStale = !!musicBuffer && Math.abs((music.duration ?? 0) - adLength) > 0.001;

  useEffect(() => {
    listCatalogProducts()
      .then(all => {
        const byId = new Map(all.map(p => [p.id, p]));
        setCatalog(
          STARTER_PRODUCT_IDS.map(id => ({ id, title: byId.get(id)?.title ?? `Product ${id}` }))
        );
      })
      .catch(() => {});
    listSavedAds()
      .then(setSavedAds)
      .catch(() => {});
  }, []);

  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) {
      setMyDesigns(null);
      return;
    }
    listMyDesigns({ kind: 'image' })
      .then(setMyDesigns)
      .catch(e => setDesignError(e.message));
  }, [userId]);

  // Messages sit in the sticky header, so they clear themselves rather than staying for good.
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => {
      setNotice(null);
      setUndoNew(null);
    }, 8000);
    return () => clearTimeout(id);
  }, [notice]);

  // ── Preview ─────────────────────────────────────────────────────────────────
  const canvasRef = useRef(null);
  const composerRef = useRef(null);
  const scrubRef = useRef(null);
  const segsRef = useRef(null);
  const timeRef = useRef(null);
  const [placedKey, setPlacedKey] = useState(''); // the photos the Reel's preview has in place
  const drawState = useRef({ timeline: activeTimeline, overlay, explain });
  drawState.current = { timeline: activeTimeline, overlay, explain };
  // What playback loops over: the Reel's timeline, or the Flight mode's loop.
  const lengthRef = useRef(adLength);
  lengthRef.current = adLength;
  const photosKey = JSON.stringify(photos);
  const photosRef = useRef({ photos, key: photosKey });
  photosRef.current = { photos, key: photosKey };
  const musicRef = useRef(musicBuffer);
  musicRef.current = musicBuffer;
  const play = useRef({
    playing: false,
    t: 0,
    raf: 0,
    audio: null,
    source: null,
    audioStart: 0,
    wallStart: 0
  });

  const showTime = t => {
    if (scrubRef.current) scrubRef.current.value = String(t);
    if (timeRef.current) timeRef.current.textContent = `${fmt(t)} / ${fmt(lengthRef.current)}`;
    for (const el of segsRef.current?.children ?? [])
      el.toggleAttribute('data-on', t >= Number(el.dataset.start) && t < Number(el.dataset.end));
  };

  // `readout: false` is for playback, which updates the time and scrubber on its own schedule.
  const drawAt = (t, { readout = true } = {}) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (composerRef.current) composerRef.current.draw(ctx, t, drawState.current);
    else {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    if (readout) showTime(t);
  };

  const flightKey = reelDesign ? JSON.stringify([reelDesign, design?.title, size]) : '';
  useEffect(() => {
    if (!reelDesign) return;
    let cancelled = false;
    let built = null;
    setPreviewState('building');
    setPreviewError(null);
    // Drawn at its full size into the one canvas: it is nearly all flat color and cheap copies
    createProofReel({
      design: reelDesign,
      title: design?.title,
      width: sz.width,
      height: sz.height,
      exact: false,
      cancelled: () => cancelled
    })
      .then(async c => {
        built = c;
        if (cancelled) return c.dispose();
        // Until composerRef is set, the photos effect below has no composer to tell, so a change
        // that lands while these decode is picked up here instead of being lost.
        let placed;
        do {
          placed = photosRef.current;
          await c.setPhotos(placed.photos);
          if (cancelled) return;
        } while (placed.key !== photosRef.current.key);
        composerRef.current = c;
        setPlacedKey(placed.key);
        setPreviewState('ready');
        drawAt(play.current.t);
      })
      .catch(e => {
        if (cancelled) return;
        setPreviewState('error');
        setPreviewError(e.message);
      });
    return () => {
      cancelled = true;
      if (composerRef.current === built) composerRef.current = null;
      built?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flightKey]);

  useEffect(() => {
    const c = composerRef.current;
    if (!c) return;
    c.setPhotos(photos)
      .then(() => {
        if (composerRef.current !== c || photosRef.current.key !== photosKey) return;
        setPlacedKey(photosKey);
        drawAt(play.current.t);
      })
      .catch(e => setNotice(`A photo failed to load: ${e.message}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photosKey]);

  const explainKey =
    format === 'explain' && flightDesign
      ? JSON.stringify([flightDesign, design?.title, explain.salt, explain.garment, size])
      : '';
  useEffect(() => {
    if (!explainKey) return;
    let cancelled = false;
    let built = null;
    setPreviewState('building');
    setPreviewError(null);
    createProofExplainer({
      design: flightDesign,
      title: design?.title,
      width: sz.width,
      height: sz.height,
      salt: explain.salt,
      garment: explain.garment,
      exact: false,
      cancelled: () => cancelled
    })
      .then(c => {
        built = c;
        if (cancelled) return c.dispose();
        composerRef.current = c;
        setPreviewState('ready');
        drawAt(play.current.t);
      })
      .catch(e => {
        if (cancelled) return;
        console.error('[ad builder] explainer failed', e);
        setPreviewState('error');
        setPreviewError(e.message);
      });
    return () => {
      cancelled = true;
      if (composerRef.current === built) composerRef.current = null;
      built?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explainKey]);

  // No piece (New): nothing of the last one stays on screen
  const empty = !flightDesign;
  useEffect(() => {
    if (!empty) return;
    setPreviewState('empty');
    drawAt(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty]);

  // The Flight mode's loop changed length (or the mode changed): keep the playhead inside it and
  // the readout and scrubber honest.
  useEffect(() => {
    if (play.current.t > adLength) play.current.t = 0;
    showTime(play.current.t);
  }, [adLength, format]);

  // Timing, text or tempo changed while paused: redraw where the playhead is.
  const drawKey = JSON.stringify([activeTimeline.total, timing, overlay, format, explain]);
  useEffect(() => {
    if (play.current.t > activeTimeline.total) play.current.t = 0;
    if (!play.current.playing) drawAt(play.current.t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawKey]);

  // ── Playback: the music's clock when there is music, the wall clock otherwise ──
  // The audio context, made once per page (closed and forgotten on pagehide, below). Its state
  // changes are logged: Safari has gone silent on this page four times (2026-10-13, 10-27, 11-11,
  // 11-21), each time with the context running and a full quit of Safari the only fix.
  const ensureAudio = () => {
    const p = play.current;
    if (!p.audio) {
      p.audio = new AudioContext();
      p.audio.addEventListener('statechange', () => {
        console.info('[ad builder] audio context:', p.audio?.state);
      });
    }
    return p.audio;
  };
  const stopSource = () => {
    const p = play.current;
    try {
      p.source?.stop();
    } catch {
      /* not started */
    }
    p.source = null;
  };

  const startClock = t0 => {
    const p = play.current;
    stopSource();
    const buffer = musicRef.current;
    if (buffer) {
      ensureAudio().resume();
      const src = p.audio.createBufferSource();
      src.buffer = buffer;
      src.connect(p.audio.destination);
      src.start(0, Math.min(t0, buffer.duration));
      p.source = src;
      p.audioStart = p.audio.currentTime - t0;
    } else {
      p.wallStart = performance.now() - t0 * 1000;
    }
  };
  const clockNow = () => {
    const p = play.current;
    return p.source ? p.audio.currentTime - p.audioStart : (performance.now() - p.wallStart) / 1000;
  };

  const pause = () => {
    const p = play.current;
    p.playing = false;
    cancelAnimationFrame(p.raf);
    stopSource();
    setPlaying(false);
  };

  // Frame timing while playing: each frame's interval and what drawing it cost on the main
  // thread, for the readout under the preview (and window.__adPerf, for profiling).
  const perf = useRef({ frames: [], last: 0 });
  const fpsRef = useRef(null);
  if (typeof window !== 'undefined') window.__adPerf = perf.current;
  const recordFrame = (t, now, cost) => {
    const f = perf.current;
    if (f.last) f.frames.push({ t, interval: now - f.last, cost });
    if (f.frames.length > 240) f.frames.shift();
    f.last = now;
    if (fpsRef.current && f.frames.length && f.frames.length % 15 === 0) {
      const recent = f.frames.slice(-60);
      const median = key => recent.map(x => x[key]).sort((a, b) => a - b)[recent.length >> 1];
      fpsRef.current.textContent = `${Math.round(1000 / median('interval'))} fps · ${median('cost').toFixed(1)}ms`;
    }
  };

  const start = () => {
    const p = play.current;
    if (p.playing) return;
    p.playing = true;
    perf.current.last = 0;
    if (p.t >= lengthRef.current - 0.02) p.t = 0;
    // The audio context is made and unlocked HERE, inside the click, even with no take yet.
    // A take that lands mid-play starts its source from an effect; a context first created
    // there is outside any user gesture, and Safari keeps it suspended -- a silent preview
    // until the next pause and play.
    ensureAudio().resume();
    startClock(p.t);
    const tick = now => {
      if (!p.playing) return;
      let t = clockNow();
      // Loops like a Reel does.
      if (t >= lengthRef.current) {
        t = 0;
        startClock(0);
      }
      p.t = t;
      const before = performance.now();
      drawAt(t, { readout: false });
      recordFrame(t, now, performance.now() - before);
      // The time and scrubber about ten times a second, not every frame: every DOM change is a
      // style, layout and paint pass, and Safari was repainting far more than the change.
      if (now - (p.readoutAt || 0) > 100) {
        p.readoutAt = now;
        showTime(t);
      }
      p.raf = requestAnimationFrame(tick);
    };
    p.raf = requestAnimationFrame(tick);
    setPlaying(true);
  };

  // A new take (or none) while playing restarts the clock on it.
  useEffect(() => {
    if (play.current.playing) startClock(play.current.t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [musicBuffer]);

  // Audio is shut down cleanly before the page goes away or its code is swapped: the source
  // stopped, then the context closed AND forgotten. Two reasons (2026-11-21):
  //   - Forgotten: a dev-server hot update re-runs this cleanup without remounting, and a closed
  //     context left in play.current was reused by the next Play -- silent until a refresh.
  //   - Before, not during: Safari's output for this site has wedged four times, each in a
  //     session where the builder's code was being edited while it played (hot updates and
  //     dev-server restarts tearing the page down mid-playback). Unproven as the cause, but closing
  //     first costs nothing. vite:beforeFullReload covers a server restart; pagehide a refresh
  //     or a closed tab.
  useEffect(() => {
    const shut = () => {
      const p = play.current;
      p.playing = false;
      cancelAnimationFrame(p.raf);
      stopSource();
      const ctx = p.audio;
      p.audio = null;
      if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    };
    window.addEventListener('pagehide', shut);
    import.meta.hot?.on('vite:beforeFullReload', shut);
    return () => {
      window.removeEventListener('pagehide', shut);
      import.meta.hot?.off?.('vite:beforeFullReload', shut);
      shut();
      setPlaying(false);
    };
  }, []);

  // ── Feed post ───────────────────────────────────────────────────────────────
  // The photos the slides use, decoded once each. A new Map on every change, so the preview
  // re-renders the slide whose photo just arrived.
  const slidePhotoKey = feedSlides
    .filter(s => s.type === 'photo')
    .map(s => s.url)
    .join('|');
  useEffect(() => {
    if (format !== 'feed') return;
    let cancelled = false;
    const wanted = [...new Set(slidePhotoKey.split('|').filter(Boolean))];
    Promise.all(wanted.map(async url => [url, feedImages.get(url) ?? (await loadImage(url))]))
      .then(pairs => {
        if (cancelled) return;
        if (pairs.every(([url]) => feedImages.has(url)) && pairs.length === feedImages.size) return;
        setFeedImages(new Map(pairs));
      })
      .catch(e => !cancelled && setNotice(`A photo failed to load: ${e.message}`));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, slidePhotoKey]);

  // Switching to a feed post with no slides yet starts from every angle of what is chosen.
  const switchFormat = f => {
    if (f === format) return;
    pause();
    if (f === 'feed' && !feed.slides.length) {
      setFeed({ slides: everyAngleSlides(photos.map(p => p.url)) });
      setSlideIndex(0);
    }
    setFormat(f);
  };

  // ── Design ──────────────────────────────────────────────────────────────────
  // A mockup photo is a photo OF the design it was made from, so a different design takes every
  // one out of the ad -- left in, they kept playing the old artwork on the products. Your own
  // photos belong to no design and stay. Compared by the whole design, not the seed: the Studio
  // button can bring back the same seed in a new palette. Opening a saved ad sets its design
  // directly and keeps its photos, which were made of it.
  const chooseDesign = d => {
    if (!isSameDesign(design?.data, d.data)) {
      setSlots(s =>
        s.map(slot => ({
          ...slot,
          photo: undefined,
          photos: slotPhotos(slot).filter(p => p.source.startsWith('own:'))
        }))
      );
      // An ad already saved or posted is finished: another piece in it is the next one, with its products and
      // music but its own name, words, cover and file. Saving used to write over the one just posted.
      if (design && (file.slug || post.posted?.length)) {
        openToken.current++;
        if (adSlug(name) === file.slug) setName('');
        setFile(f => ({ slug: null, opening: f.opening + 1 }));
        setPost(p => ({ ...p, caption: null, covers: {}, posted: [] }));
      }
    }
    setDesign(d);
    setDesignError(null);
  };

  const useLink = async () => {
    setDesignError(null);
    const id = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(linkInput)?.[0];
    if (!id) return setDesignError('Paste a share link or a design id.');
    try {
      const row = await getDesign(id);
      const data = designOfRow(row);
      if (!data?.seed) throw new Error('That piece has no artwork to use.');
      chooseDesign({ id: row.id, title: row.title || nameFor(data.seed), data });
    } catch (e) {
      setDesignError(e.message);
    }
  };

  // ── Music ───────────────────────────────────────────────────────────────────
  const linkToken = useRef(0); // opening an ad, or clearing the music, drops a link still being read
  const loadMusicLink = async (link = linkDraft ?? music.link) => {
    link = link.trim();
    if (!link) return;
    const token = ++linkToken.current;
    setMusicError(null);
    setMusicBusy('loading');
    try {
      const plan = await planFromLink(link);
      if (token !== linkToken.current) return;
      if (!plan)
        throw new Error('That is not an Orrery share link. Use SHARE in Orrery’s Manual mode.');
      takes.current.clear();
      setMusic(m => ({ ...m, link, plan, audioUrl: null, duration: null }));
      setMusicBuffer(null);
      setLinkDraft(null);
    } catch (e) {
      if (token === linkToken.current) setMusicError(e.message);
    } finally {
      if (token === linkToken.current) setMusicBusy(null);
    }
  };

  // A take is a single render of the plan at exactly the ad's length. Only the latest request
  // counts: the length can change again while one is rendering, and an older take landing last
  // would be the wrong length.
  const renderToken = useRef(0);
  // Every take of the loaded plan this session, by length. The Reel and the Flight mode want takes
  // of different lengths, and so does changing a length and changing it back; without this, each
  // of those threw the take away for a new random one -- on a saved ad, its saved take. A re-roll
  // replaces the take of its own length only.
  // A song's take is also cut to where its drop lands (hookAt), so that is in the key too.
  const takes = useRef(new Map());
  const takeKey = (d, h) => `${d.toFixed(3)}@${h.toFixed(3)}`;
  const renderTake = async (plan, duration, hook) => {
    const token = ++renderToken.current;
    const current = () => token === renderToken.current;
    setMusicError(null);
    setMusicBusy(0);
    try {
      // Progress in 5% steps. Orrery reports after every 60ms of audio, and each report re-rendered
      // the whole builder -- ~190 renders for an 11s take, on the same main thread the render and
      // the preview share. Measured at 4x CPU, that is what made a re-roll stutter the preview.
      let shown = -1;
      const buffer = await renderMusic(
        plan,
        duration,
        f => {
          const step = Math.floor(f * 20) / 20;
          if (step !== shown && current()) {
            shown = step;
            setMusicBusy(step);
          }
        },
        hook
      );
      if (!current()) return;
      const audioUrl = await keepFile(encodeWav(buffer));
      if (!current()) return;
      takes.current.set(takeKey(duration, hook), { audioUrl, buffer });
      setMusic(m => ({ ...m, audioUrl, duration, hookAt: hook }));
      setMusicBuffer(buffer);
    } catch (e) {
      if (current()) setMusicError(e.message);
    } finally {
      if (current()) setMusicBusy(null);
    }
  };

  // Always have a take that fits the ad: one renders as soon as a link is loaded, and again
  // whenever the ad's length changes (a product added, the timing changed) -- otherwise the music
  // ran out partway through the loop until someone pressed Render. A short debounce, so a run of
  // edits renders once. A failed render is not retried until something changes.
  // The Flight mode's take is its loop's length, the Reel's the timeline's. A length that already
  // has a take this session gets that take back rather than a new one.
  // A take saved before songs were cut to the ad has no hookAt, and is kept as it is.
  const needsTake =
    !!music.plan &&
    (!musicBuffer ||
      Math.abs((music.duration ?? 0) - adLength) > 0.001 ||
      (music.hookAt !== undefined && Math.abs(music.hookAt - hookAt) > 0.001));
  useEffect(() => {
    if (!needsTake || format === 'feed') return;
    const kept = takes.current.get(takeKey(adLength, hookAt));
    if (kept) {
      renderToken.current++; // a render already under way is for some other length
      setMusicBusy(null);
      setMusic(m => ({ ...m, audioUrl: kept.audioUrl, duration: adLength, hookAt }));
      setMusicBuffer(kept.buffer);
      return;
    }
    const id = setTimeout(() => renderTake(music.plan, adLength, hookAt), 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsTake, music.plan, adLength, hookAt, format]);

  // A loop plays differently every time, so a re-roll renders it again. A song plays the same
  // every time, so a re-roll is another song from the same settings (Orrery's NEW SONG): a new
  // seed, kept in the plan so the other lengths' takes, and the saved ad, are that song too.
  const reroll = () => {
    if (!music.plan.song) return renderTake(music.plan, adLength, hookAt);
    const plan = {
      ...music.plan,
      song: { ...music.plan.song, seed: Math.floor(Math.random() * 2 ** 32) }
    };
    takes.current.clear();
    setMusic(m => ({ ...m, plan }));
    renderTake(plan, adLength, hookAt);
  };

  const clearMusic = () => {
    renderToken.current++;
    linkToken.current++;
    takes.current.clear();
    setMusicBusy(null);
    setMusic({ link: '', plan: null, audioUrl: null, duration: null });
    setMusicBuffer(null);
    setLinkDraft(null);
  };

  // ── Save, load, export ──────────────────────────────────────────────────────
  // An empty ad in the same format, keeping what the next one is likely to share: size, timing and music.
  const startNew = () => {
    pause();
    openToken.current++;
    setUndoNew({ slug: file.slug, name, design, slots, feed, post, explain });
    setFile(f => ({ slug: null, opening: f.opening + 1 }));
    setName('');
    setDesign(null);
    setDesignError(null);
    setSlots([newSlot(STARTER_PRODUCT_IDS[0])]);
    setFeed({ slides: [] });
    setSlideIndex(0);
    setPost(DEFAULT_POST);
    setExplain(DEFAULT_EXPLAIN);
    play.current.t = 0;
    setNotice('Started a new ad.');
  };
  const takeBackNew = () => {
    const was = undoNew;
    setUndoNew(null);
    setNotice(null);
    setFile(f => ({ slug: was.slug, opening: f.opening + 1 }));
    setName(was.name);
    setDesign(was.design);
    setSlots(was.slots);
    setFeed(was.feed);
    setPost(was.post);
    setExplain(was.explain);
  };

  // The ad's own name until one is typed, and what it is saved under. Saved, it keeps that name whatever changes.
  const fileBase = () => adSlug(name.trim() || autoName);
  // A Flight's downloads say so once
  const flightBase = () => {
    const base = fileBase();
    return /(^|-)flight(-|$)/.test(base) ? base : `${base}-flight`;
  };

  const adFile = (adName, adPost = post) => ({
    version: AD_FILE_VERSION,
    name: adName,
    format,
    size,
    design,
    slots,
    music,
    timing,
    overlay,
    feed: { slides: feedSlides },
    flight,
    explain,
    post: adPost
  });

  // What work that takes minutes finds when it ends: the ad as it is by then
  const live = useRef(null);
  live.current = { file, post, name, adFile };

  // Saving over the ad's own file is what Save is for; over another ad's, it asks first.
  const saveCurrent = async ({ replace = false } = {}) => {
    const slug = fileBase();
    setReplacing(null);
    try {
      if (!replace && slug !== file.slug && (await listSavedAds()).some(a => a.name === slug)) {
        setReplacing(slug);
        return;
      }
      await saveAd(slug, adFile(name.trim() || slug));
      if (live.current.file.opening === file.opening) {
        setFile(f => ({ ...f, slug }));
        setName(n => n.trim() || slug);
      }
      setSavedAds(await listSavedAds());
      setNotice(`Saved as ${slug}.`);
    } catch (e) {
      setNotice(`Save failed: ${e.message}`);
    }
  };

  const openToken = useRef(0);
  const openSaved = async slug => {
    if (!slug) return;
    const token = ++openToken.current;
    try {
      pause();
      const ad = await loadAd(slug);
      const savedTake = ad.music?.audioUrl ? await loadWav(ad.music.audioUrl) : null;
      if (token !== openToken.current) return; // another was opened meanwhile
      setFile(f => ({ slug, opening: f.opening + 1 }));
      setName(ad.name || slug);
      setDesign(ad.design);
      setSlots(
        ad.slots.map(slot => ({
          ...slot,
          photo: undefined,
          photos: slotPhotos(slot),
          uid: slotId()
        }))
      );
      // The saved take is decoded BEFORE any of the ad is applied, so the take arrives in the same
      // render as the plan -- otherwise the automatic render above would see a plan with no take
      // and replace the one that was saved.
      renderToken.current++;
      linkToken.current++;
      // A take still rendering is no longer the latest, so it won't clear this itself, and with it set
      // nothing can be exported
      setMusicBusy(null);
      setMusicError(null);
      setTiming(ad.timing);
      setOverlay({ show: ad.overlay?.show !== false, text: ad.overlay?.text ?? 'chromaforge.app' });
      setPost(ad.post ?? DEFAULT_POST);
      setFormat(ad.format ?? 'reel');
      setSize(adSize(ad.size).id);
      setFeed(ad.feed ?? { slides: [] });
      setFlight(ad.flight ?? {});
      setExplain({
        salt: ad.explain?.salt ?? 0,
        garment: ad.explain?.garment ?? DEFAULT_EXPLAIN.garment
      });
      setSlideIndex(0);
      takes.current.clear();
      if (savedTake && ad.music?.duration)
        takes.current.set(takeKey(ad.music.duration, ad.music.hookAt ?? 0), {
          audioUrl: ad.music.audioUrl,
          buffer: savedTake
        });
      setMusic(ad.music);
      setLinkDraft(null);
      setMusicBuffer(savedTake);
      play.current.t = 0;
      setNotice(`Opened ${slug}.`);
    } catch (e) {
      if (token === openToken.current) setNotice(`Couldn’t open ${slug}: ${e.message}`);
    }
  };

  // A full-size composer for the file: the Reel's (with its photos placed) or the explainer's.
  const fullComposer = async () => {
    if (format === 'explain')
      return createProofExplainer({
        design: flightDesign,
        title: design?.title,
        width: sz.width,
        height: sz.height,
        salt: explain.salt,
        garment: explain.garment,
        quality: sceneQuality(flightQuality)
      });
    const comp = await createProofReel({
      design: flightDesign,
      title: design?.title,
      width: sz.width,
      height: sz.height,
      exact: true,
      quality: sceneQuality(flightQuality)
    });
    try {
      await comp.setPhotos(photos);
    } catch (e) {
      comp.dispose();
      throw e;
    }
    return comp;
  };

  // One render for both the downloaded file and an Instagram post, which differ only in bitrate.
  const buildMp4 = async ({ bitrate, audioMaxBitrate }) => {
    pause();
    const releases = [];
    setExportState({ label: 'Building the scene', progress: 0 });
    try {
      const comp = await fullComposer();
      releases.push(() => comp.dispose());
      const canvas = document.createElement('canvas');
      canvas.width = sz.width;
      canvas.height = sz.height;
      releases.push(() => {
        canvas.width = 0;
        canvas.height = 0;
      });
      const ctx = canvas.getContext('2d');
      const state = { timeline: activeTimeline, overlay, explain };
      const totalFrames = Math.round(activeTimeline.total * AD_FPS);
      return await encodeMp4({
        width: sz.width,
        height: sz.height,
        fps: AD_FPS,
        totalFrames,
        bitrate,
        audioMaxBitrate,
        releases,
        audio: musicBuffer,
        renderFrame: f => {
          comp.draw(ctx, f / AD_FPS, state);
          return canvas;
        },
        onFrame: f => setExportState({ label: 'Rendering frames', progress: f / totalFrames }),
        beforeFlush: () => {
          comp.dispose();
          setExportState({ label: 'Finishing the file', progress: 1 });
        }
      });
    } finally {
      for (const release of releases.reverse()) {
        try {
          release();
        } catch {
          /* already released */
        }
      }
      setExportState(null);
    }
  };

  const exportVideo = async () => {
    try {
      const blob = await buildMp4({
        bitrate: exportBitrate({
          width: sz.width,
          height: sz.height,
          fps: AD_FPS,
          durationSec: activeTimeline.total
        })
      });
      saveAs(blob, `${fileBase()}-${sz.width}x${sz.height}.mp4`);
    } catch (e) {
      console.error('[ad builder] export failed', e);
      setNotice(`Export failed: ${e.message}`);
    }
  };

  // The cover as a JPEG at the export size.
  const buildCover = async () => {
    pause();
    setExportState({ label: 'Rendering the cover', progress: 0 });
    let comp = null;
    try {
      comp = await fullComposer();
      const canvas = document.createElement('canvas');
      canvas.width = sz.width;
      canvas.height = sz.height;
      comp.draw(canvas.getContext('2d'), cover.t, coverState);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
      if (!blob) throw new Error('The frame could not be encoded.');
      return blob;
    } finally {
      comp?.dispose();
      setExportState(null);
    }
  };

  const exportCover = async () => {
    try {
      saveAs(await buildCover(), `${fileBase()}-cover.jpg`);
    } catch (e) {
      setNotice(`Cover failed: ${e.message}`);
    }
  };

  // What Instagram gets: its API refuses video over 25 Mbps and audio over 128 kbps. 18 Mbps (the
  // file measures ~17.5) is the cleanest source with headroom under that cap -- Instagram
  // re-encodes it, and a re-encode loses less from a cleaner input. Measured on a real ad against a
  // near-lossless export: 10 Mbps was 47.2 dB mean / 42.0 worst PSNR, 18 Mbps 50.3 / 44.9.
  const buildInstagramFiles = async () => ({
    video: await buildMp4({ bitrate: INSTAGRAM_VIDEO_BITRATE, audioMaxBitrate: 128_000 }),
    cover: await buildCover()
  });

  // A post is recorded on the ad, and saved straight away when the ad has been saved before, so
  // reopening it later says it already went out. `file` here is the ad that was posted: a post takes
  // minutes, and by the end another ad may be open, which must not be marked (2026-12-26).
  const recordPost = async record => {
    const add = p => ({ ...p, posted: [...(p?.posted || []), record] });
    const now = live.current;
    const open = now.file.opening === file.opening || (!!file.slug && now.file.slug === file.slug);
    const slug = open ? now.file.slug : file.slug;
    if (open) setPost(add);
    if (!slug)
      return setNotice(
        open
          ? 'Posted. Save the ad to remember that it was.'
          : 'Posted, from an ad that was not saved.'
      );
    try {
      if (open) {
        // A name typed since but not saved yet stays unsaved: it may be another ad's
        const own = adSlug(now.name) === slug ? now.name : slug;
        await saveAd(slug, now.adFile(own, add(now.post)));
      } else {
        const saved = await loadAd(slug);
        await saveAd(slug, { ...saved, post: add(saved.post ?? DEFAULT_POST) });
      }
    } catch (e) {
      setNotice(`Posted, but saving the ad failed: ${e.message}`);
    }
  };

  // Every slide as a file, with progress, for both Download and Post.
  const buildSlideFiles = async () => {
    pause();
    setExportState({ label: 'Rendering slides', progress: 0 });
    try {
      return await renderSlideFiles(
        feedSlides,
        flightDesign,
        feedImages,
        setExportState,
        clipQuality(flightQuality),
        design?.title ?? null
      );
    } finally {
      setExportState(null);
    }
  };

  const downloadSlides = async () => {
    try {
      const files = await buildSlideFiles();
      files.forEach((f, i) => {
        const ext = f.type === 'video' ? 'mp4' : 'jpg';
        saveAs(
          f.blob,
          `${fileBase()}-${String(i + 1).padStart(2, '0')}-${FEED_W}x${FEED_H}.${ext}`
        );
      });
    } catch (e) {
      console.error('[ad builder] slides failed', e);
      setNotice(`Download failed: ${e.message}`);
    }
  };

  const busy = !!exportState;
  const canExport =
    // Never while a take is missing or the wrong length: that would export the old take, or none.
    !!flightDesign && previewState === 'ready' && !busy && !needsTake && musicBusy === null;
  // The scrubber's labelled stretches: the flight and each product, or the explainer's three beats.
  const segments =
    format === 'explain'
      ? explainTL.segments
      : [
          { label: 'Flight', start: 0, end: timeline.flight },
          ...timeline.products.map((p, i) => ({ label: String(i + 1), start: p.start, end: p.end }))
        ];
  const isFeed = format === 'feed';
  const isFlight = format === 'flight';
  const isExplain = format === 'explain';
  const photoLabel = url => {
    const p = photoByUrl.get(url);
    return (
      catalog.find(c => c.id === p?.productId)?.title?.replace(/^All-Over Print\s*/, '') ?? 'Photo'
    );
  };
  // A slide's name: its product, and which of that product's photos it is when there are several.
  const slideLabel = url => {
    const p = photoByUrl.get(url);
    const same = photos.filter(q => q.productId === p?.productId);
    return same.length > 1
      ? `${photoLabel(url)} · photo ${same.findIndex(q => q.url === url) + 1}`
      : photoLabel(url);
  };
  const feedPhotosReady = feedSlides.every(s => s.type !== 'photo' || feedImages.has(s.url));
  const canExportFeed = !!flightDesign && feedSlides.length > 0 && feedPhotosReady && !busy;
  const feedKind = feedSlides.length === 1 ? 'image' : 'carousel';
  // Instagram has no single-video feed post: one video IS a Reel, which is the Flight mode.
  const feedBlocked = isFlightOnly(feedSlides)
    ? 'A post with only the flight clip goes out as a Reel. Add a still slide, or use Flight.'
    : null;

  // The Flight mode: the flight on its own as a 9:16 Reel, with the take when there is music, and
  // its own cover.
  const canExportFlight = !!flightDesign && !busy && !needsTake && musicBusy === null;
  const buildFlightClip = async ({ audioMaxBitrate = Infinity } = {}) => {
    pause();
    setExportState({ label: 'Rendering the flight clip', progress: 0 });
    try {
      return await renderFlightClip(flightDesign, {
        slide: flightPlay,
        width: sz.width,
        height: sz.height,
        audio: music.plan ? musicBuffer : null,
        audioMaxBitrate,
        quality: clipQuality(flightQuality),
        text: flightTextOn,
        onProgress: f => setExportState({ label: 'Rendering the flight clip', progress: f })
      });
    } finally {
      setExportState(null);
    }
  };
  // The Flight mode's cover, at full size.
  const buildFlightCover = async () => {
    pause();
    setExportState({ label: 'Rendering the cover', progress: 0 });
    try {
      return await renderFlightFrame(
        flightDesign,
        flightPlay,
        cover.t,
        sz.width,
        sz.height,
        clipQuality(flightQuality),
        flightTextOn
      );
    } finally {
      setExportState(null);
    }
  };
  const downloadFlightCover = async () => {
    try {
      saveAs(await buildFlightCover(), `${flightBase()}-cover.jpg`);
    } catch (e) {
      setNotice(`Cover failed: ${e.message}`);
    }
  };
  // The cover in the panel. The Reel's and the explainer's come from the preview's own composer, which draws any
  // moment at any size; the flight's is rendered as the file is, at half its size.
  const coverReady =
    !!cover &&
    !!flightDesign &&
    !busy &&
    !stockBusy &&
    (isFlight || (previewState === 'ready' && (isExplain || placedKey === photosKey)));
  const coverKey = coverReady
    ? JSON.stringify([
        format,
        size,
        cover,
        flightDesign,
        design?.title,
        isFlight ? [flightPlay, flightQuality] : [activeTimeline, overlay, explain, placedKey]
      ])
    : '';
  const drawCover = async () => {
    if (isFlight)
      return createImageBitmap(
        await renderFlightFrame(
          flightDesign,
          flightPlay,
          cover.t,
          sz.width / 2,
          sz.height / 2,
          clipQuality(flightQuality),
          flightTextOn
        )
      );
    if (!composerRef.current) return null;
    const canvas = document.createElement('canvas');
    canvas.width = sz.width / 2;
    canvas.height = sz.height / 2;
    composerRef.current.draw(canvas.getContext('2d'), cover.t, coverState);
    return canvas;
  };
  const chooseFrame = () => {
    pause();
    const t = play.current.t;
    setPost(p => withCover(p, format, t));
  };
  const downloadFlight = async () => {
    try {
      saveAs(
        await buildFlightClip(),
        `${flightBase()}-${sz.width}x${sz.height}-${Number(flightSeconds.toFixed(2))}s.mp4`
      );
    } catch (e) {
      console.error('[ad builder] flight clip failed', e);
      setNotice(`Download failed: ${e.message}`);
    }
  };
  // The products this ad shows, in order: the store link offers them first.
  const adProductIds = [
    ...new Set(
      (isFeed
        ? feedSlides.filter(s => s.type === 'photo').map(s => photoByUrl.get(s.url)?.productId)
        : isFlight
          ? []
          : isExplain
            ? [explain.garment === 'hoodie' ? 388 : 257]
            : photos.map(p => p.productId)
      ).filter(Boolean)
    )
  ];
  // What the post shows, for its caption and hashtags
  /** @type {import('./postText').About} */
  const about = {
    kind: isFeed ? 'feed' : isFlight ? 'flight' : isExplain ? 'explain' : 'reel',
    products: adProductIds,
    garment: explain.garment,
    closeUp: feedSlides.some(s => s.type === 'macro'),
    seedLast: isFeed && feedSlides.length > 1 && feedSlides[feedSlides.length - 1].type === 'seed'
  };
  const caption = fullCaption(post, design, about);
  const autoName = adNameFor(
    design,
    about,
    feedSlides.length,
    savedAds.map(a => a.name).filter(n => n !== file.slug)
  );

  const palette = useMemo(
    () => (flightDesign ? resolveDesignPalette(flightDesign) : HOUSE),
    [flightDesign]
  );
  const making = isFeed
    ? `${FEED_W} × ${FEED_H}, ${feedSlides.length === 1 ? 'one image' : `${feedSlides.length} slides`}`
    : `${sz.width} × ${sz.height}, ${fmt(adLength)}${music.plan ? `, ${Math.round(tempo)} bpm` : ', silent'}`;

  // ── Layout ──────────────────────────────────────────────────────────────────
  return (
    <V2Root palette={palette} data-page="ads">
      <header className="ad-top-bar">
        <span className="ad-brand">
          <img src={logoUrl} alt="" />
          <h1>Ad builder</h1>
        </span>
        <Tabs
          label="What to make"
          tabs={[
            ['reel', 'Reel'],
            ['feed', 'Feed post'],
            ['flight', 'Flight'],
            ['explain', 'Explainer']
          ]}
          value={format}
          onPick={switchFormat}
        />
        <div className="ad-file">
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={autoName || 'Name this ad'}
            title="Leave it empty to use the name shown"
            aria-label="Ad name"
          />
          <Button size="sm" variant="ghost" disabled={!design} onClick={() => saveCurrent()}>
            Save
          </Button>
          <Button size="sm" variant="ghost" disabled={!design || busy} onClick={startNew}>
            New
          </Button>
          <select value="" onChange={e => openSaved(e.target.value)} aria-label="Open a saved ad">
            <option value="">Open…</option>
            {savedAds.map(a => (
              <option key={a.name} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </header>
      {notice && (
        <p className="ad-notice" role="status">
          {notice}
          {/* Only until the new ad has a piece: after that it would throw work away */}
          {undoNew && !design && (
            <button type="button" className="ml-3 underline" onClick={takeBackNew}>
              Undo
            </button>
          )}
        </p>
      )}
      <div id="ad-top" />
      {replacing && (
        <Confirm
          title={`Replace ${replacing}?`}
          confirmLabel="Replace"
          onConfirm={() => saveCurrent({ replace: true })}
          onCancel={() => setReplacing(null)}
        >
          Another saved ad has this name. To keep both, cancel and give this one its own name.
        </Confirm>
      )}
      <aside
        // Its own compositing layer, as are the thumbnail grid and the preview: in Safari the
        // preview animating repainted this whole panel every frame -- 20fps with the thumbnails in
        // view, 60 with them scrolled away -- and separate layers keep each one's repaints its own.
        className="ad-scroll ad-panel will-change-transform"
      >
        <section className="ad-section">
          <p className="data dim">{making}</p>
          {!isFeed && (
            <Row name="Size">
              <Segmented
                label="Size"
                value={size}
                options={AD_SIZES.map(x => [x.id, x.label])}
                onChange={v => {
                  pause();
                  setSize(v);
                }}
              />
            </Row>
          )}
        </section>
        <Section title="Piece">
          {authResolved && !user && (
            <p className="mb-3 text-sm text-(--dim)">
              <a href="/account" target="_blank" rel="noreferrer" className="text-(--fg) underline">
                Sign in on this server
              </a>{' '}
              to use your saved pieces and generate mockups, then reload.
            </p>
          )}
          {design && (
            <p className="mb-3 truncate text-sm">
              <span className="text-(--dim)">Using</span> {design.title}{' '}
              <span className="text-(--dim)">· seed {design.data.seed}</span>
            </p>
          )}
          {myDesigns && (
            <p className="mb-1.5 text-xs text-(--dim)">
              {myDesigns.length} saved design{myDesigns.length === 1 ? '' : 's'}
            </p>
          )}
          {myDesigns && (
            // The scroller wraps the grid rather than being it: a height-capped grid shrinks its rows
            // to fit, and every square thumbnail then spills over the rows below it.
            <div className="ad-scroll max-h-56 overflow-y-auto p-0.5 pr-2 will-change-transform">
              <div className="grid grid-cols-5 gap-1.5">
                {myDesigns.map(row => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() =>
                      chooseDesign({ id: row.id, title: row.title || 'Untitled', data: row.data })
                    }
                    className={`aspect-square overflow-hidden ring-2 ${
                      design?.id === row.id ? 'ring-(--fg)' : 'ring-transparent hover:ring-(--line)'
                    }`}
                    title={row.title || ''}
                  >
                    <DesignThumb src={getThumbnailUrl(row.user_id, row.id)} size={73} />
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input
              value={linkInput}
              onChange={e => setLinkInput(e.target.value)}
              placeholder="Share link or piece id"
              className="min-w-0 flex-1  border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
            />
            <Button size="sm" variant="ghost" onClick={useLink}>
              Use
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!currentDesign}
              onClick={() =>
                chooseDesign({
                  id: null,
                  title: nameFor(currentDesign.seed),
                  data: toCompactDesign(currentDesign)
                })
              }
              title="The piece the studio last showed in this browser"
            >
              Studio
            </Button>
          </div>
          {designError && <p className="mt-2 text-xs ad-wrong">{designError}</p>}
          <ShopLink
            design={design}
            post={post}
            onChange={setPost}
            catalog={catalog}
            adProductIds={adProductIds}
            format={format}
            adName={name.trim() || autoName}
          />
        </Section>

        {isExplain && (
          <Section
            title="How it works"
            aside={
              <Toggle
                on={overlay.show}
                onClick={() => setOverlay(o => ({ ...o, show: !o.show }))}
                aria-label="Show the brand lockup"
              />
            }
          >
            <p className="text-sm text-(--dim)">
              Tap, keep, wear: three fresh pieces are tapped up, then your piece, which is kept into
              a grid of saved pieces and put on the{' '}
              {explain.garment === 'hoodie' ? 'hoodie' : 'shirt'}. {Math.round(tempo)} bpm,{' '}
              {fmt(explainTL.total)}.
            </p>
            <div className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span className="text-(--dim)">Wears it on</span>
              <Segmented
                label="Garment"
                value={explain.garment}
                options={[
                  ['hoodie', 'Hoodie'],
                  ['tee', 'Tee']
                ]}
                onChange={v => setExplain(x => ({ ...x, garment: v }))}
              />
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Button
                size="sm"
                variant="ghost"
                disabled={!design || previewState === 'building'}
                onClick={() => setExplain(x => ({ ...x, salt: x.salt + 1 }))}
                title="A different set of fresh pieces before yours"
              >
                Shuffle the taps
              </Button>
              <input
                value={overlay.text}
                onChange={e => setOverlay(o => ({ ...o, text: e.target.value }))}
                aria-label="Line under the wordmark"
                className="min-w-0 flex-1  border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
              />
            </div>
          </Section>
        )}

        {!isFlight && !isExplain && (
          <Section
            title="Products"
            aside={
              <Button
                size="sm"
                variant="ghost"
                disabled={slots.length >= MAX_PRODUCTS}
                onClick={() =>
                  setSlots(s => [
                    ...s,
                    newSlot(STARTER_PRODUCT_IDS[(s.length * 3) % STARTER_PRODUCT_IDS.length])
                  ])
                }
              >
                Add
              </Button>
            }
          >
            <div className="flex flex-col gap-2">
              {slots.map((slot, i) => (
                <ProductSlot
                  key={slot.uid}
                  index={i}
                  slot={slot}
                  design={mockupDesign}
                  catalog={catalog}
                  signedIn={!!user}
                  onChange={update =>
                    setSlots(s => s.map(x => (x.uid === slot.uid ? update(x) : x)))
                  }
                  onRemove={() => setSlots(s => s.filter(x => x.uid !== slot.uid))}
                  reel={!isFeed}
                />
              ))}
            </div>
            {!design && (
              <p className="mt-2 text-xs text-(--dim)">
                Choose a piece first: mockups are made from it.
              </p>
            )}
          </Section>
        )}

        {isFlight && (
          <Section title="Flight">
            <FlightOptions
              slide={flightPlay}
              design={flightDesign}
              // With music the slide's seconds are derived from the bars: keep the stored choice
              // for when the music goes. Without, the seconds ARE the choice.
              onChange={next => setFlight(flightBars ? { ...next, seconds: flight.seconds } : next)}
              title={null}
              boxed={false}
              length={
                flightBars
                  ? {
                      label: 'Bars',
                      value: flightBars,
                      options: flightBarChoices.map(b => [b, String(b)]),
                      onChange: bars => setFlight(f => ({ ...f, bars })),
                      note: `${flightBars} bar${flightBars > 1 ? 's' : ''} = ${fmt(flightSeconds)} at ${Math.round(tempo)} bpm, so the loop ends on a bar line.`
                    }
                  : null
              }
            />
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-sm">Seed and name</span>
              <Toggle
                on={!!flight.text}
                onClick={() => setFlight(f => ({ ...f, text: !f.text }))}
                aria-label="Show the piece's seed and name over the flight"
              />
            </div>
            <p className="mt-1 text-xs text-(--dim)">
              The piece&rsquo;s name, seed and colors. They come on after the loop starts and are
              gone before it ends.
            </p>
          </Section>
        )}

        {isFeed && (
          <Section
            title="Slides"
            aside={<span className="text-xs text-(--dim)">{feedSlides.length} of 10</span>}
          >
            <FeedSlides
              slides={feedSlides}
              onChange={slides => setFeed({ slides })}
              photos={photos}
              labelOf={slideLabel}
              index={feedIndex}
              onSelect={setSlideIndex}
              design={flightDesign}
            />
          </Section>
        )}

        {format !== 'feed' && (
          <Section
            title="Music"
            aside={
              music.plan && (
                <button
                  type="button"
                  className="text-xs text-(--dim) hover:text-(--fg)"
                  onClick={clearMusic}
                >
                  Remove
                </button>
              )
            }
          >
            <div className="flex gap-2">
              <input
                value={linkDraft ?? music.link}
                onFocus={() => setLinkDraft(music.plan ? '' : music.link)}
                onChange={e => setLinkDraft(e.target.value)}
                onBlur={() => {
                  // Left empty (or untouched): the loaded link comes back. Anything else typed
                  // stays put until Load, so clicking Load still sees it.
                  if (linkDraft !== null && (!linkDraft.trim() || linkDraft === music.link))
                    setLinkDraft(null);
                }}
                onPaste={e => {
                  // Pasting into an empty (or fully selected) field loads it straight away.
                  const el = e.currentTarget;
                  const whole =
                    !el.value || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
                  const text = e.clipboardData.getData('text').trim();
                  if (!whole || !text) return;
                  e.preventDefault();
                  setLinkDraft(text);
                  if (musicBusy === null) loadMusicLink(text);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && musicBusy === null) loadMusicLink();
                  if (e.key === 'Escape') {
                    setLinkDraft(null);
                    e.currentTarget.blur();
                  }
                }}
                placeholder={
                  music.plan
                    ? 'Paste a new link to replace (Esc keeps the current one)'
                    : 'Orrery share link (SHARE in Edit mode)'
                }
                className="min-w-0 flex-1  border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={!(linkDraft ?? music.link).trim() || musicBusy !== null}
                onClick={() => loadMusicLink()}
              >
                Load
              </Button>
            </div>
            {music.plan && (
              <div className="mt-3 text-sm">
                <p>
                  {Math.round(music.plan.state.tempo)} bpm ·{' '}
                  {ROOT_NAMES[music.plan.state.rootMidi % 12]} ·{' '}
                  <span className="text-(--dim)">
                    {music.plan.voices.join(', ') || 'no voices'}
                  </span>
                  {music.plan.bassStyle && (
                    <span className="text-(--dim)">, bass ({music.plan.bassStyle})</span>
                  )}
                  {music.plan.song && (
                    <span className="text-(--dim)">
                      {' '}
                      · song,{' '}
                      {format === 'reel'
                        ? 'its hook on the first product'
                        : format === 'explain'
                          ? 'its hook on Wear'
                          : 'from its hook'}
                    </span>
                  )}
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={musicBusy !== null}
                    onClick={reroll}
                    title={
                      music.plan.song
                        ? 'Another song from the same settings'
                        : 'Orrery plays it differently every time'
                    }
                  >
                    Re-roll
                  </Button>
                  <span className="text-xs text-(--dim)">
                    {typeof musicBusy === 'number'
                      ? `Rendering ${Math.round(musicBusy * 100)}%`
                      : musicBuffer && !musicStale
                        ? `${fmt(music.duration)} take, playing with the preview.`
                        : 'Rendering…'}
                  </span>
                </div>
              </div>
            )}
            {musicBusy === 'loading' && (
              <p className="mt-2 text-xs text-(--dim)">Reading the link…</p>
            )}
            {musicError && <p className="mt-2 text-xs ad-wrong">{musicError}</p>}
          </Section>
        )}

        {format === 'reel' && (
          <>
            <Section
              title="Timing"
              aside={
                <span className="text-xs text-(--dim)">
                  {fmt(timeline.total)} · {Math.round(tempo)} bpm
                </span>
              }
            >
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-(--dim)">Flight</span>
                <Segmented
                  label="Flight length"
                  value={timing.flightBars}
                  options={FLIGHT_BARS.map(b => [b, `${b} bar${b > 1 ? 's' : ''}`])}
                  onChange={v => setTiming(t => ({ ...t, flightBars: v }))}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                <span className="text-(--dim)">Each product</span>
                <Segmented
                  label="Bars per product"
                  value={timing.productBars}
                  options={PRODUCT_BARS.map(b => [
                    b,
                    b === 0.5 ? '½ bar' : `${b} bar${b > 1 ? 's' : ''}`
                  ])}
                  onChange={v => setTiming(t => ({ ...t, productBars: v }))}
                />
              </div>
            </Section>

            <Section
              title="Brand"
              aside={
                <Toggle
                  on={overlay.show}
                  onClick={() => setOverlay(o => ({ ...o, show: !o.show }))}
                  aria-label="Show the brand lockup"
                />
              }
            >
              <div className="flex items-center gap-3">
                <input
                  value={overlay.text}
                  onChange={e => setOverlay(o => ({ ...o, text: e.target.value }))}
                  className="min-w-0 flex-1  border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
                />
              </div>
              <p className="mt-2 text-xs text-(--dim)">
                The wordmark and this line go up a beat after the first product and stay. The
                opening shows the piece&rsquo;s name.
              </p>
            </Section>
          </>
        )}

        {(!isFeed || feedSlides.some(s => s.type === 'flight')) && (
          <Section title="Flight quality">
            <FlightQuality
              value={flightQuality}
              onChange={setFlightQuality}
              blurs={isFlight || isFeed}
              drawn={isFlight || (nebulaStyleOf(flightDesign) ?? 'photo') !== 'photo'}
            />
          </Section>
        )}

        {isFlight && (
          <Section title="Stock master">
            <StockRender
              design={flightDesign}
              options={flightOptions(flightPlay, flightDesign)}
              aspect={sz}
              playhead={() => play.current.t}
              baseName={fileBase}
              quality={flightQuality}
              disabled={!flightDesign || busy}
              onBusyChange={setStockBusy}
              designTitle={design?.title}
              exporting={!!exportState}
            />
          </Section>
        )}

        <Section title="Export">
          {isFlight ? (
            <div className="flex items-center gap-3">
              <Button className="shrink-0" disabled={!canExportFlight} onClick={downloadFlight}>
                Download MP4
              </Button>
              <span className="text-xs text-(--dim)">
                {sz.width}×{sz.height} · {fmt(flightSeconds)} ·{' '}
                {music.plan ? 'with music' : 'silent'}
              </span>
            </div>
          ) : isFeed ? (
            <div className="flex items-center gap-3">
              <Button disabled={!canExportFeed} onClick={downloadSlides}>
                Download{' '}
                {isFlightOnly(feedSlides) ? 'clip' : feedSlides.length === 1 ? 'image' : 'slides'}
              </Button>
              <span className="text-xs text-(--dim)">
                JPGs{feedSlides.some(s => s.type === 'flight') ? ' and a silent MP4' : ''}, in order
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button disabled={!canExport} onClick={exportVideo}>
                Export MP4
              </Button>
            </div>
          )}
          {exportState && (
            <p className="mt-2 text-xs text-(--dim)">
              {exportState.label}{' '}
              {exportState.progress > 0 && `${Math.round(exportState.progress * 100)}%`}
            </p>
          )}
          {exportState && (
            <ExportProgress
              label={exportState.label}
              progress={
                exportState.progress > 0 && exportState.progress < 1 ? exportState.progress : null
              }
            />
          )}
          {!isFeed && !music.plan && design && (
            <p className="mt-2 text-xs text-(--dim)">No music: the file will be silent.</p>
          )}
        </Section>

        {!isFeed && (
          <Section title="Cover">
            <Cover
              width={sz.width}
              height={sz.height}
              drawKey={coverKey}
              draw={drawCover}
              own={cover.own}
              note={COVER_NOTES[format]}
              disabled={isFlight ? !canExportFlight : !canExport}
              onUse={chooseFrame}
              onReset={() => setPost(p => withCover(p, format, null))}
              onDownload={isFlight ? downloadFlightCover : exportCover}
            />
          </Section>
        )}

        <Section title="Post">
          <PostCopy design={design} about={about} post={post} onChange={setPost} />
          <InstagramPost
            kind={isFeed ? feedKind : 'reel'}
            blocked={
              isFeed
                ? feedBlocked
                : isReelSize
                  ? null
                  : `A Reel is 9:16. Switch Size to 9:16 to post; ${sz.label} is for download.`
            }
            canPost={isFeed ? canExportFeed : isFlight ? canExportFlight : canExport}
            caption={caption}
            posted={post.posted || []}
            ad={file.opening}
            buildFiles={
              isFeed
                ? async () => ({ items: await buildSlideFiles() })
                : isFlight
                  ? async () => ({
                      video: await buildFlightClip({ audioMaxBitrate: 128_000 }),
                      cover: await buildFlightCover()
                    })
                  : buildInstagramFiles
            }
            onPosted={recordPost}
            progress={exportState}
            durationSec={isFlight ? flightSeconds : activeTimeline.total}
          />
        </Section>
      </aside>

      {isFlight ? (
        <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-10 p-6">
          <div className="ad-stage" style={previewStage(sz)}>
            <Marks open={playing} />
            <div
              className="ad-frame relative isolate overflow-hidden bg-black will-change-transform"
              style={previewFrame(sz)}
            >
              {flightDesign ? (
                <FlightPlayer
                  design={flightDesign}
                  options={flightOptions(flightPlay, flightDesign)}
                  width={sz.width}
                  height={sz.height}
                  // The flight follows the transport -- the take's clock with music, the wall clock
                  // without -- so it can be scrubbed, and paused on a frame to use as the cover.
                  clock={() =>
                    play.current.playing ? Math.min(clockNow(), lengthRef.current) : play.current.t
                  }
                  frozen={busy || stockBusy}
                  text={flightTextOn}
                />
              ) : (
                <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-(--dim)">
                  Choose a piece to start.
                </p>
              )}
              {showIg && isReelSize && <InstagramOverlay />}
            </div>
            <Shares palette={palette} />
          </div>
          <div className="flex flex-col gap-2" style={previewRow(sz)}>
            <input
              ref={scrubRef}
              type="range"
              min="0"
              max={flightSeconds}
              step="0.01"
              defaultValue="0"
              className="w-full"
              aria-label="Playhead"
              onChange={e => {
                pause();
                play.current.t = Number(e.target.value);
                showTime(play.current.t);
              }}
            />
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                disabled={!flightDesign || busy || (!!music.plan && (!musicBuffer || musicStale))}
                onClick={playing ? pause : start}
              >
                {playing ? 'Pause' : 'Play'}
              </Button>
              <span ref={timeRef} className="text-xs tabular-nums text-(--dim)" />
              {isReelSize && (
                <label className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-(--dim)">
                  <Toggle
                    on={showIg}
                    onClick={() => setShowIg(v => !v)}
                    aria-label="Show Instagram's UI"
                  />
                  IG UI
                </label>
              )}
            </div>
          </div>
        </main>
      ) : isFeed ? (
        <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-10 p-6">
          <FeedPreview
            slides={feedSlides}
            design={flightDesign}
            title={design?.title ?? null}
            images={feedImages}
            index={feedIndex}
            onIndex={setSlideIndex}
            showIg={showIg}
          />
          <label className="flex items-center gap-2 text-xs text-(--dim)">
            <Toggle
              on={showIg}
              onClick={() => setShowIg(v => !v)}
              aria-label="Show Instagram's UI"
            />
            IG UI
          </label>
        </main>
      ) : (
        <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-10 p-6">
          <div className="ad-stage" style={previewStage(sz)}>
            <Marks open={playing} />
            <div
              className="ad-frame relative isolate overflow-hidden bg-black will-change-transform"
              style={previewFrame(sz)}
            >
              <canvas
                ref={canvasRef}
                width={sz.width}
                height={sz.height}
                className="absolute inset-0 h-full w-full"
              />
              {showIg && isReelSize && <InstagramOverlay />}
              {!flightDesign && (
                <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-(--dim)">
                  Choose a piece to start.
                </p>
              )}
              {previewState === 'building' && (
                <p className="absolute left-3 top-3  bg-(--bg) px-2 py-1 text-xs">
                  {isExplain ? 'Rendering the pieces and the shirt…' : 'Building the flight…'}
                </p>
              )}
              {previewState === 'error' && (
                <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm ad-wrong">
                  {previewError}
                </p>
              )}
            </div>
            <Shares palette={palette} />
          </div>

          {/* As wide as the preview: the scrubber on its own row, so it is never squeezed by the
              readouts, and the segments numbered like the photos in the products list. */}
          <div className="flex flex-col gap-2" style={previewRow(sz)}>
            <div className="relative pt-4">
              <div
                ref={segsRef}
                className="pointer-events-none absolute inset-x-0 top-0 flex text-[10px] text-(--dim)"
              >
                {segments.map((s, i) => (
                  <span
                    key={i}
                    style={{ width: `${((s.end - s.start) / activeTimeline.total) * 100}%` }}
                    className={`truncate pl-1 first:pl-0 data-on:text-(--fg) ${i ? 'border-l border-(--line)' : ''}`}
                    data-start={s.start}
                    data-end={s.end}
                    data-on={play.current.t >= s.start && play.current.t < s.end ? '' : undefined}
                  >
                    {s.label}
                  </span>
                ))}
              </div>
              <input
                ref={scrubRef}
                type="range"
                min="0"
                max={activeTimeline.total}
                step="0.01"
                defaultValue="0"
                className="w-full"
                aria-label="Playhead"
                onChange={e => {
                  pause();
                  play.current.t = Number(e.target.value);
                  drawAt(play.current.t);
                }}
              />
            </div>
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                disabled={previewState !== 'ready' || busy}
                onClick={playing ? pause : start}
              >
                {playing ? 'Pause' : 'Play'}
              </Button>
              <span ref={timeRef} className="text-xs tabular-nums text-(--dim)" />
              <span
                ref={fpsRef}
                className="ml-auto text-xs tabular-nums text-(--dim)"
                title="Preview frame rate, and what drawing a frame costs"
              />
              {isReelSize && (
                <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-(--dim)">
                  <Toggle
                    on={showIg}
                    onClick={() => setShowIg(v => !v)}
                    aria-label="Show Instagram's UI"
                  />
                  IG UI
                </label>
              )}
            </div>
          </div>
        </main>
      )}
    </V2Root>
  );
}
