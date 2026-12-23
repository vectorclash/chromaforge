import React, { useEffect, useMemo, useRef, useState } from 'react';
import saveAs from 'file-saver';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { listMyDesigns, getDesign, getThumbnailUrl } from '../lib/designs';
import { listCatalogProducts, STARTER_PRODUCT_IDS } from '../lib/printful';
import { toCompactDesign, withCurrentGeneratorVersion } from '../render/compactDesign';
import { isSameDesign } from '../render/designSettings';
import { encodeMp4, exportBitrate } from '../lib/videoEncode';
import Button from '../components/ui/Button';
import Toggle from '../components/ui/Toggle';
import ProductSlot, { slotPhotos } from './ProductSlot';
import InstagramOverlay from './InstagramOverlay';
import DesignThumb from './DesignThumb';
import PostCopy from './PostCopy';
import ShopLink from './ShopLink';
import InstagramPost from './InstagramPost';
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
import { createAdComposer } from './adComposer';
import { createExplainComposer, explainTimeline, MOTION_BLUR } from './explainComposer';
import { createProofExplainer, proofExplainTimeline } from './proof/explainer';
import { createProofReel } from './proof/reel';
import { CAPTION_STYLES } from './captions';
import { adTimeline, AD_FPS, DEFAULT_TEMPO, AD_SIZES, adSize } from './adTimeline';
import { planFromLink, renderMusic, encodeWav, loadWav } from './orrery';
import { keepFile, listSavedAds, loadAd, saveAd, adSlug } from './devApi';

// The explainer's tapped pieces are fresh designs (`salt` picks a different set), and the
// garment it ends on: the homepage's tee or the hoodie. Tee and heavy blur since the first post
// (Aaron, 2026-10-26); a saved ad keeps the choices it was saved with.
const DEFAULT_EXPLAIN = {
  salt: 0,
  garment: 'tee',
  captionStyle: 'blocks',
  motionBlur: 'heavy'
};

// The local ad builder: an Instagram Reel of a design flying through 3D and landing on the
// products, cut to music from Orrery -- or a feed post of the same design and photos, as one image
// or a carousel (see feedPost.js). See ad-builder.html for how to open it.

// The preview is drawn at half the export size, in a frame of the export's shape: as tall as the
// window allows for 9:16, 4:5 and 1:1, as wide as it allows for 16:9.
const PREVIEW_HEIGHT = 'min(80dvh, 960px)';
const PREVIEW_WIDTH = 'min(100%, 1120px)';
const previewFrame = sz =>
  sz.width > sz.height
    ? { width: PREVIEW_WIDTH, aspectRatio: `${sz.width} / ${sz.height}` }
    : { height: PREVIEW_HEIGHT, aspectRatio: `${sz.width} / ${sz.height}` };
// The transport row under it, as wide as the frame (at least 360px).
const previewRow = sz =>
  sz.width > sz.height
    ? { width: PREVIEW_WIDTH }
    : { width: `max(360px, calc(${PREVIEW_HEIGHT} * ${sz.width} / ${sz.height}))` };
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
const newSlot = productId => ({ uid: slotId(), productId, photos: [], fit: 'full' });

// The design a saved row prints: the row's own design for an image, an animation's one design.
function designOfRow(row) {
  if (row.kind === 'image') return row.data;
  return row.data?.design ?? null;
}

function Section({ title, children, aside = null }) {
  return (
    <section className="border-b border-white/10 px-5 py-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-neutral-400">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Segmented({ value, options, onChange, label }) {
  return (
    <div className="flex gap-1" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm ${
            value === v
              ? 'bg-white/15 text-white'
              : 'text-neutral-400 hover:bg-white/5 hover:text-white'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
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
  // style: 'blocks' (blockType.js, the text system since 2026-12-19) or 'line' (lockup.js). An ad
  // saved before it existed opens as 'line', as it was made.
  const [overlay, setOverlay] = useState({
    show: true,
    text: 'chromaforge.app',
    position: 'bottom',
    style: 'blocks'
  });
  const [name, setName] = useState('');
  const [post, setPost] = useState(DEFAULT_POST);
  // 'reel' (the music ad), 'feed' (an image or carousel), 'flight': the flight on its own,
  // posted as a 9:16 Reel with its own length, ramp and objects (`flight`, flightOptions' shape),
  // or 'explain': a Reel showing how the site works -- tap, keep, wear (see explainComposer).
  const [format, setFormat] = useState('reel');
  // The size the Reel, Flight and Explainer export at (AD_SIZES). Feed posts keep their own 4:5. An
  // ad saved before sizes has none, and is 9:16.
  const [size, setSize] = useState(AD_SIZES[0].id);
  // How the Reel and the Explainer look: 'proof' (proof/, an edit of flat inks, halftone and line work
  // cut on the beat, since 2026-12-22) or 'glass' (adComposer / explainComposer). An ad saved before
  // there was a choice has none, and opens as 'glass', the way it was made.
  const [look, setLook] = useState('proof');
  const isProof = look === 'proof';
  const sz = adSize(size);
  const previewW = sz.width / 2;
  const previewH = sz.height / 2;
  // Instagram's UI overlay and posting are for Reels, which are 9:16.
  const isReelSize = sz.id === '9:16';
  const [explain, setExplain] = useState(DEFAULT_EXPLAIN);
  // `text`: the Blocks text over the flight (the DNA block and the name). On for new work; an ad
  // saved before it existed has none, so it stays as it was made.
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
  const [notice, setNotice] = useState(null);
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
            fit: s.fit || 'cutout',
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
  const explainTL = useMemo(
    () => (isProof ? proofExplainTimeline(tempo) : explainTimeline(tempo)),
    [tempo, isProof]
  );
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
    const id = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(id);
  }, [notice]);

  // ── Preview ─────────────────────────────────────────────────────────────────
  const canvasRef = useRef(null);
  const flightHostRef = useRef(null);
  const lockupHostRef = useRef(null);
  const composerRef = useRef(null);
  const scrubRef = useRef(null);
  const timeRef = useRef(null);
  const drawState = useRef({ timeline: activeTimeline, overlay, explain });
  drawState.current = { timeline: activeTimeline, overlay, explain };
  // What playback loops over: the Reel's timeline, or the Flight mode's loop.
  const lengthRef = useRef(adLength);
  lengthRef.current = adLength;
  // Products are placed clear of the lockup, so where the text sits is part of their layout.
  const photoLayout = { position: overlay.position, showText: overlay.show, style: overlay.style ?? 'line' };
  const photosKey = JSON.stringify([photos, photoLayout]);
  const photosRef = useRef({ photos, photoLayout, key: photosKey });
  photosRef.current = { photos, photoLayout, key: photosKey };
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

  const flightKey = reelDesign ? JSON.stringify([reelDesign, design?.title, size, look]) : '';
  useEffect(() => {
    if (!reelDesign) return;
    let cancelled = false;
    let built = null;
    setPreviewState('building');
    setPreviewError(null);
    // Layered: the flight shows on its own canvas under the frame canvas -- see createAdComposer.
    (isProof
      ? // Drawn at its full size into the one canvas: it is nearly all flat color and cheap copies
        createProofReel({
          design: reelDesign,
          title: design?.title,
          width: sz.width,
          height: sz.height,
          exact: false
        })
      : createAdComposer({
          design: reelDesign,
          title: design?.title,
          width: previewW,
          height: previewH,
          exact: false,
          layered: true,
          exportWidth: sz.width,
          exportHeight: sz.height
        })
    )
      .then(async c => {
        built = c;
        if (cancelled) return c.dispose();
        // Until composerRef is set, the photos effect below has no composer to tell, so a change
        // that lands while these decode is picked up here instead of being lost.
        let placed;
        do {
          placed = photosRef.current;
          await c.setPhotos(placed.photos, placed.photoLayout);
          if (cancelled) return;
        } while (placed.key !== photosRef.current.key);
        if (c.flightCanvas) flightHostRef.current?.appendChild(c.flightCanvas);
        // The Blocks name ticker sits just over the flight (a cut's layer goes over it).
        if (c.tickerCanvas) flightHostRef.current?.appendChild(c.tickerCanvas);
        if (c.lockupCanvas) lockupHostRef.current?.appendChild(c.lockupCanvas);
        if (c.blocksCanvas) lockupHostRef.current?.appendChild(c.blocksCanvas);
        composerRef.current = c;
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
    c.setPhotos(photos, photoLayout)
      .then(() => composerRef.current === c && drawAt(play.current.t))
      .catch(e => setNotice(`A photo failed to load: ${e.message}`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photosKey]);

  // The explainer draws every layer into the one preview canvas (its shirt is a small WebGL canvas
  // copied in), so it needs none of the Reel's layering.
  const explainKey =
    format === 'explain' && flightDesign
      ? JSON.stringify([flightDesign, design?.title, explain.salt, explain.garment, size, look])
      : '';
  useEffect(() => {
    if (!explainKey) return;
    let cancelled = false;
    let built = null;
    setPreviewState('building');
    setPreviewError(null);
    const build = isProof ? createProofExplainer : createExplainComposer;
    build({
      design: flightDesign,
      title: design?.title,
      width: isProof ? sz.width : previewW,
      height: isProof ? sz.height : previewH,
      salt: explain.salt,
      garment: explain.garment,
      // Fewer moments per frame live than in the file, so the preview keeps its frame rate; and the
      // flight's cached path rather than its exact one, as the Reel's preview does.
      blurSamples: 4,
      exact: false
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

  // The Flight mode's loop changed length (or the mode changed): keep the playhead inside it and
  // the readout and scrubber honest.
  useEffect(() => {
    if (play.current.t > adLength) play.current.t = 0;
    showTime(play.current.t);
  }, [adLength, format]);

  // Timing, text or tempo changed while paused: redraw where the playhead is.
  const drawKey = JSON.stringify([activeTimeline.total, timing, overlay, format, explain, look]);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      if (!data?.seed) throw new Error('That design has no artwork to use.');
      chooseDesign({ id: row.id, title: row.title || 'Shared design', data });
    } catch (e) {
      setDesignError(e.message);
    }
  };

  // ── Music ───────────────────────────────────────────────────────────────────
  const loadMusicLink = async (link = linkDraft ?? music.link) => {
    link = link.trim();
    if (!link) return;
    setMusicError(null);
    setMusicBusy('loading');
    try {
      const plan = await planFromLink(link);
      if (!plan)
        throw new Error('That is not an Orrery share link. Use SHARE in Orrery’s Manual mode.');
      takes.current.clear();
      setMusic(m => ({ ...m, link, plan, audioUrl: null, duration: null }));
      setMusicBuffer(null);
      setLinkDraft(null);
    } catch (e) {
      setMusicError(e.message);
    } finally {
      setMusicBusy(null);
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
    takes.current.clear();
    setMusicBusy(null);
    setMusic({ link: '', plan: null, audioUrl: null, duration: null });
    setMusicBuffer(null);
    setLinkDraft(null);
  };

  // ── Save, load, export ──────────────────────────────────────────────────────
  const fileBase = () => adSlug(name || design?.title || design?.data?.seed);

  const adFile = (adName, adPost = post) => ({
    version: AD_FILE_VERSION,
    name: adName,
    format,
    size,
    look,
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

  const saveCurrent = async () => {
    const slug = fileBase();
    try {
      await saveAd(slug, adFile(name || slug));
      setName(name || slug);
      setSavedAds(await listSavedAds());
      setNotice(`Saved as ${slug}.`);
    } catch (e) {
      setNotice(`Save failed: ${e.message}`);
    }
  };

  const openSaved = async slug => {
    if (!slug) return;
    try {
      pause();
      const ad = await loadAd(slug);
      const savedTake = ad.music?.audioUrl ? await loadWav(ad.music.audioUrl) : null;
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
      setTiming(ad.timing);
      setOverlay({ style: 'line', ...ad.overlay });
      setPost(ad.post ?? DEFAULT_POST);
      setFormat(ad.format ?? 'reel');
      setSize(adSize(ad.size).id);
      setLook(ad.look ?? 'glass');
      setFeed(ad.feed ?? { slides: [] });
      setFlight(ad.flight ?? {});
      setExplain({ ...DEFAULT_EXPLAIN, ...ad.explain });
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
      setNotice(`Couldn’t open ${slug}: ${e.message}`);
    }
  };

  // A full-size composer for the file: the Reel's (with its photos placed) or the explainer's.
  const fullComposer = async () => {
    if (format === 'explain')
      return (isProof ? createProofExplainer : createExplainComposer)({
        design: flightDesign,
        title: design?.title,
        width: sz.width,
        height: sz.height,
        salt: explain.salt,
        garment: explain.garment,
        quality: sceneQuality(flightQuality)
      });
    const comp = await (isProof ? createProofReel : createAdComposer)({
      design: flightDesign,
      title: design?.title,
      width: sz.width,
      height: sz.height,
      exact: true,
      quality: sceneQuality(flightQuality),
      flightBlur: flightQuality.blur
    });
    try {
      await comp.setPhotos(photos, photoLayout);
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

  // The frame under the playhead as a JPEG at the export size.
  const buildCover = async () => {
    pause();
    setExportState({ label: 'Rendering the cover', progress: 0 });
    let comp = null;
    try {
      comp = await fullComposer();
      const canvas = document.createElement('canvas');
      canvas.width = sz.width;
      canvas.height = sz.height;
      comp.draw(canvas.getContext('2d'), play.current.t, {
        timeline: activeTimeline,
        overlay,
        explain
      });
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
  // reopening it later says it already went out.
  const recordPost = async record => {
    const next = { ...post, posted: [...(post.posted || []), record] };
    setPost(next);
    if (!name) return setNotice('Posted. Save the ad to remember that it was.');
    try {
      await saveAd(adSlug(name), adFile(name, next));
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
        clipQuality(flightQuality)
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
  const seg = segments.findIndex(s => play.current.t >= s.start && play.current.t < s.end);
  const productNames = photos.map(p =>
    catalog.find(c => c.id === p.productId)?.title?.replace(/^All-Over Print\s*/, '')
  );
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
  const feedProductNames = feedSlides.filter(s => s.type === 'photo').map(s => photoLabel(s.url));
  const feedPhotosReady = feedSlides.every(s => s.type !== 'photo' || feedImages.has(s.url));
  const canExportFeed = !!flightDesign && feedSlides.length > 0 && feedPhotosReady && !busy;
  const feedKind = feedSlides.length === 1 ? 'image' : 'carousel';
  // Instagram has no single-video feed post: one video IS a Reel, which is the Flight mode.
  const feedBlocked = isFlightOnly(feedSlides)
    ? 'A post with only the flight clip goes out as a Reel. Add a still slide, or use Flight.'
    : null;

  // The Flight mode: the flight on its own as a 9:16 Reel, with the take when there is music, and
  // the frame under the playhead as its cover.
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
  // The frame under the playhead, at full size: the Flight mode's cover.
  const buildFlightCover = async () => {
    pause();
    setExportState({ label: 'Rendering the cover', progress: 0 });
    try {
      return await renderFlightFrame(
        flightDesign,
        flightPlay,
        Math.min(play.current.t, flightSeconds),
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
      saveAs(await buildFlightCover(), `${fileBase()}-flight-cover.jpg`);
    } catch (e) {
      setNotice(`Cover failed: ${e.message}`);
    }
  };
  const downloadFlight = async () => {
    try {
      saveAs(
        await buildFlightClip(),
        `${fileBase()}-flight-${sz.width}x${sz.height}-${Number(flightSeconds.toFixed(2))}s.mp4`
      );
    } catch (e) {
      console.error('[ad builder] flight clip failed', e);
      setNotice(`Download failed: ${e.message}`);
    }
  };
  const captionNames = isFeed ? feedProductNames : isFlight || isExplain ? [] : productNames;
  const captionOpts = isExplain ? { explain: explain.garment } : undefined;
  const caption = fullCaption(post, design, captionNames, captionOpts);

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

  // ── Layout ──────────────────────────────────────────────────────────────────
  return (
    <div className="flex min-h-dvh bg-[#0c0b12] text-neutral-200">
      <aside
        // Its own compositing layer, as are the thumbnail grid and the preview: in Safari the
        // preview animating repainted this whole panel every frame -- 20fps with the thumbnails in
        // view, 60 with them scrolled away -- and separate layers keep each one's repaints its own.
        className="ad-scroll w-[440px] shrink-0 overflow-y-auto border-r border-white/10 will-change-transform"
        style={{ maxHeight: '100dvh' }}
      >
        {/* Sticky: what is being made, which saved ad it is, and any message stay in view however
            far down the panel you are. */}
        <header className="sticky top-0 z-10 border-b border-white/10 bg-[#0c0b12] px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-[Exo] text-lg font-bold tracking-wide text-white">Ad builder</h1>
              <span className="block truncate text-xs text-neutral-500">
                {isFeed
                  ? `${FEED_W}×${FEED_H} · ${feedSlides.length === 1 ? 'image' : `${feedSlides.length} slides`}`
                  : isFlight
                    ? `${isReelSize ? 'Reel' : 'Flight'} · ${sz.width}×${sz.height} · ${Number(flightSeconds.toFixed(2))}s${music.plan ? '' : ', silent'}`
                    : isExplain
                      ? `${isReelSize ? 'Reel' : 'Explainer'} · how it works · ${sz.width}×${sz.height} · ${fmt(explainTL.total)}`
                      : `${isReelSize ? 'Reel' : 'Ad'} · ${sz.width}×${sz.height} · ${AD_FPS}fps`}
              </span>
            </div>
            <Segmented
              label="What to make"
              value={format}
              options={[
                ['reel', 'Reel'],
                ['feed', 'Feed post'],
                ['flight', 'Flight'],
                ['explain', 'Explainer']
              ]}
              onChange={switchFormat}
            />
          </div>
          {!isFeed && (
            <div className="mt-2 flex items-center justify-end gap-2">
              <span className="text-xs text-neutral-500">Size</span>
              <Segmented
                label="Size"
                value={size}
                options={AD_SIZES.map(s => [s.id, s.label])}
                onChange={v => {
                  pause();
                  setSize(v);
                }}
              />
            </div>
          )}
          {(format === 'reel' || isExplain) && (
            <div className="mt-2 flex items-center justify-end gap-2">
              <span className="text-xs text-neutral-500">Look</span>
              <Segmented
                label="Look"
                value={look}
                options={[
                  ['proof', 'Proof'],
                  ['glass', 'Glass']
                ]}
                onChange={v => {
                  pause();
                  setLook(v);
                }}
              />
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Name this ad"
              aria-label="Ad name"
              className="min-w-0 flex-1 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
            />
            <Button size="sm" variant="ghost" disabled={!design} onClick={saveCurrent}>
              Save
            </Button>
            <select
              className="w-28 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
              value=""
              onChange={e => openSaved(e.target.value)}
              aria-label="Open a saved ad"
            >
              <option value="">Open…</option>
              {savedAds.map(a => (
                <option key={a.name} value={a.name}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          {notice && <p className="mt-2 text-xs text-neutral-300">{notice}</p>}
        </header>

        <Section title="1 · Design">
          {authResolved && !user && (
            <p className="mb-3 text-sm text-neutral-400">
              <a
                href="/account"
                target="_blank"
                rel="noreferrer"
                className="text-[#d1ff1a] underline"
              >
                Sign in on this server
              </a>{' '}
              to use your saved designs and generate mockups, then reload.
            </p>
          )}
          {design && (
            <p className="mb-3 truncate text-sm">
              <span className="text-neutral-500">Using</span> {design.title}{' '}
              <span className="text-neutral-500">· seed {design.data.seed}</span>
            </p>
          )}
          {myDesigns && (
            <p className="mb-1.5 text-xs text-neutral-500">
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
                    className={`aspect-square overflow-hidden rounded ring-2 ${
                      design?.id === row.id
                        ? 'ring-[#d1ff1a]'
                        : 'ring-transparent hover:ring-white/30'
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
              placeholder="Share link or design id"
              className="min-w-0 flex-1 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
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
                  title: 'Studio design',
                  data: toCompactDesign(currentDesign)
                })
              }
              title="The design the studio last showed in this browser"
            >
              Studio
            </Button>
          </div>
          {designError && <p className="mt-2 text-xs text-red-300">{designError}</p>}
          <ShopLink
            design={design}
            post={post}
            onChange={setPost}
            catalog={catalog}
            adProductIds={adProductIds}
            format={format}
            adName={name}
          />
        </Section>

        {isExplain && (
          <Section
            title="2 · How it works"
            aside={
              <Toggle
                on={overlay.show}
                onClick={() => setOverlay(o => ({ ...o, show: !o.show }))}
                aria-label="Show the brand lockup"
              />
            }
          >
            <p className="text-sm text-neutral-400">
              Tap, keep, wear: three fresh pieces are tapped up, then your design, which is kept
              into a grid of saved pieces and put on the{' '}
              {explain.garment === 'hoodie' ? 'hoodie' : 'shirt'}. {Math.round(tempo)} bpm,{' '}
              {fmt(explainTL.total)}.
            </p>
            <div className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span className="text-neutral-400">Wears it on</span>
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
            {!isProof && (
              <>
            <div className="mt-2 flex items-center justify-between gap-3 text-sm">
              <span className="text-neutral-400">Captions</span>
              <Segmented
                label="Caption style"
                value={explain.captionStyle}
                options={CAPTION_STYLES}
                onChange={v => setExplain(x => ({ ...x, captionStyle: v }))}
              />
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 text-sm">
              <span className="text-neutral-400">Motion blur</span>
              <Segmented
                label="Motion blur"
                value={explain.motionBlur}
                options={MOTION_BLUR}
                onChange={v => setExplain(x => ({ ...x, motionBlur: v }))}
              />
            </div>
              </>
            )}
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
                className="min-w-0 flex-1 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
              />
            </div>
          </Section>
        )}

        {!isFlight && !isExplain && (
          <Section
            title="2 · Products"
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
                  framing={!isProof} // the Proof look frames each photo by what is in it
                />
              ))}
            </div>
            {!design && (
              <p className="mt-2 text-xs text-neutral-500">
                Choose a design first: mockups are made of it.
              </p>
            )}
          </Section>
        )}

        {isFlight && (
          <Section title="2 · Flight">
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
                aria-label="Show the design's seed and name over the flight"
              />
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              The design&rsquo;s seed and palette as a block, and its name sliding up the right edge
              (saved designs only). Both wipe on at the start of the loop and off at its end.
            </p>
          </Section>
        )}

        {isFeed && (
          <Section
            title="3 · Slides"
            aside={<span className="text-xs text-neutral-500">{feedSlides.length} of 10</span>}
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
            title="3 · Music"
            aside={
              music.plan && (
                <button
                  type="button"
                  className="text-xs text-neutral-500 hover:text-white"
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
                className="min-w-0 flex-1 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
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
                  <span className="text-neutral-400">
                    {music.plan.voices.join(', ') || 'no voices'}
                  </span>
                  {music.plan.bassStyle && (
                    <span className="text-neutral-400">, bass ({music.plan.bassStyle})</span>
                  )}
                  {music.plan.song && (
                    <span className="text-neutral-400">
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
                  <span className="text-xs text-neutral-400">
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
              <p className="mt-2 text-xs text-neutral-400">Reading the link…</p>
            )}
            {musicError && <p className="mt-2 text-xs text-red-300">{musicError}</p>}
          </Section>
        )}

        {format === 'reel' && (
          <>
            <Section
              title="4 · Timing"
              aside={
                <span className="text-xs text-neutral-500">
                  {fmt(timeline.total)} · {Math.round(tempo)} bpm
                </span>
              }
            >
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-neutral-400">Flight</span>
                <Segmented
                  label="Flight length"
                  value={timing.flightBars}
                  options={FLIGHT_BARS.map(b => [b, `${b} bar${b > 1 ? 's' : ''}`])}
                  onChange={v => setTiming(t => ({ ...t, flightBars: v }))}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                <span className="text-neutral-400">Each product</span>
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
              title="5 · Brand"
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
                  className="min-w-0 flex-1 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
                />
                {!isProof && (
                <Segmented
                  label="Text position"
                  value={overlay.position}
                  options={[
                    ['top', 'Top'],
                    ['bottom', 'Bottom']
                  ]}
                  onChange={v => setOverlay(o => ({ ...o, position: v }))}
                />
                )}
              </div>
              {isProof ? (
                <p className="mt-2 text-xs text-neutral-500">
                  The wordmark and this line go up a beat after the first product and stay. The
                  opening shows the design&rsquo;s name.
                </p>
              ) : (
                <>
              <div className="mt-3">
                <Segmented
                  label="Text style"
                  value={overlay.style ?? 'line'}
                  options={[
                    ['blocks', 'Blocks'],
                    ['line', 'Line']
                  ]}
                  onChange={v => setOverlay(o => ({ ...o, style: v }))}
                />
              </div>
              {(overlay.style ?? 'line') === 'blocks' ? (
                <p className="mt-2 text-xs text-neutral-500">
                  The design&rsquo;s seed and palette over the flight, a block naming each product as
                  it arrives, and the wordmark and this line as blocks a beat after the first
                  product. The design&rsquo;s name slides up the right edge behind it all (saved
                  designs only).
                </p>
              ) : (
                <p className="mt-2 text-xs text-neutral-500">
                  The Chromaforge wordmark, with this line under it, arrives a beat after the first
                  product. CHROMA&rsquo;s color wave marks new products, at most once every 2 bars.
                  Products are placed clear of it.
                </p>
              )}
                </>
              )}
            </Section>
          </>
        )}

        <Section title="Flight quality">
          <FlightQuality value={flightQuality} onChange={setFlightQuality} />
        </Section>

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

        <Section title={format === 'reel' ? '6 · Export' : '4 · Export'}>
          {isFlight ? (
            <div className="flex items-center gap-3">
              <Button className="shrink-0" disabled={!canExportFlight} onClick={downloadFlight}>
                Download MP4
              </Button>
              <Button
                variant="ghost"
                className="shrink-0"
                disabled={!canExportFlight}
                onClick={downloadFlightCover}
                title={`The frame under the playhead, as a ${sz.width}×${sz.height} JPG`}
              >
                Cover
              </Button>
              <span className="text-xs text-neutral-500">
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
              <span className="text-xs text-neutral-500">
                JPGs{feedSlides.some(s => s.type === 'flight') ? ' and a silent MP4' : ''}, in order
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button disabled={!canExport} onClick={exportVideo}>
                Export MP4
              </Button>
              <Button
                variant="ghost"
                disabled={!canExport}
                onClick={exportCover}
                title="The frame under the playhead, as a 1080×1920 JPG"
              >
                Cover
              </Button>
            </div>
          )}
          {exportState && (
            <p className="mt-2 text-xs text-neutral-400">
              {exportState.label}{' '}
              {exportState.progress > 0 && `${Math.round(exportState.progress * 100)}%`}
            </p>
          )}
          {exportState && (
            <ExportProgress
              label={exportState.label}
              progress={exportState.progress > 0 && exportState.progress < 1 ? exportState.progress : null}
            />
          )}
          {!isFeed && !music.plan && design && (
            <p className="mt-2 text-xs text-neutral-500">No music: the file will be silent.</p>
          )}
        </Section>

        <Section title={format === 'reel' ? '7 · Post' : '5 · Post'}>
          <PostCopy
            design={design}
            productNames={captionNames}
            captionOpts={captionOpts}
            post={post}
            onChange={setPost}
          />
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
        <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 p-6">
          <div
            className="relative isolate overflow-hidden rounded-xl bg-black shadow-2xl will-change-transform"
            style={previewFrame(sz)}
          >
            {flightDesign ? (
              <FlightPlayer
                design={flightDesign}
                options={flightOptions(flightPlay, flightDesign)}
                width={sz.width}
                height={sz.height}
                // The flight follows the transport -- the take's clock with music, the wall clock
                // without -- so it can be scrubbed, and paused on the frame the cover is taken from.
                clock={() =>
                  play.current.playing ? Math.min(clockNow(), lengthRef.current) : play.current.t
                }
                frozen={busy || stockBusy}
                text={flightTextOn}
              />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-neutral-400">
                Choose a design to start.
              </p>
            )}
            {showIg && isReelSize && <InstagramOverlay />}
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
              <span ref={timeRef} className="text-xs tabular-nums text-neutral-400" />
              {isReelSize && (
                <label className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-neutral-400">
                  <Toggle
                    on={showIg}
                    onClick={() => setShowIg(v => !v)}
                    aria-label="Show Instagram's UI"
                  />
                  IG UI
                </label>
              )}
            </div>
            <p className="text-xs text-neutral-500">
              The cover is the frame under the playhead. Rendered in full when you download or post.
            </p>
          </div>
        </main>
      ) : isFeed ? (
        <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 p-6">
          <FeedPreview
            slides={feedSlides}
            design={flightDesign}
            images={feedImages}
            index={feedIndex}
            onIndex={setSlideIndex}
            showIg={showIg}
          />
          <label className="flex items-center gap-2 text-xs text-neutral-400">
            <Toggle
              on={showIg}
              onClick={() => setShowIg(v => !v)}
              aria-label="Show Instagram's UI"
            />
            IG UI
          </label>
        </main>
      ) : (
        <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 p-6">
          <div
            className="relative isolate overflow-hidden rounded-xl bg-black shadow-2xl will-change-transform"
            style={previewFrame(sz)}
          >
            <div ref={flightHostRef} className="absolute inset-0" />
            <canvas
              ref={canvasRef}
              width={isProof && !isFlight ? sz.width : previewW}
              height={isProof && !isFlight ? sz.height : previewH}
              className="absolute inset-0 h-full w-full"
            />
            <div ref={lockupHostRef} className="pointer-events-none absolute inset-0" />
            {showIg && isReelSize && <InstagramOverlay />}
            {!flightDesign && (
              <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-neutral-400">
                Choose a design to start.
              </p>
            )}
            {previewState === 'building' && (
              <p className="absolute left-3 top-3 rounded bg-black/60 px-2 py-1 text-xs text-neutral-300">
                {isExplain ? 'Rendering the pieces and the shirt…' : 'Building the flight…'}
              </p>
            )}
            {previewState === 'error' && (
              <p className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-red-300">
                {previewError}
              </p>
            )}
          </div>

          {/* As wide as the preview: the scrubber on its own row, so it is never squeezed by the
              readouts, and the segments numbered like the photos in the products list. */}
          <div className="flex flex-col gap-2" style={previewRow(sz)}>
            <div className="relative pt-4">
              <div className="pointer-events-none absolute inset-x-0 top-0 flex text-[10px] text-neutral-500">
                {segments.map((s, i) => (
                  <span
                    key={i}
                    style={{ width: `${((s.end - s.start) / activeTimeline.total) * 100}%` }}
                    className={`truncate pl-1 first:pl-0 ${i ? 'border-l border-white/20' : ''} ${seg === i ? 'text-white' : ''}`}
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
              <span ref={timeRef} className="text-xs tabular-nums text-neutral-400" />
              <span
                ref={fpsRef}
                className="ml-auto text-xs tabular-nums text-neutral-500"
                title="Preview frame rate, and what drawing a frame costs"
              />
              {isReelSize && (
                <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-neutral-400">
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
    </div>
  );
}
