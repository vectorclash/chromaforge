import React from 'react';
import ScrambleText from './ui/ScrambleText';
import { gsap, TextPlugin } from 'gsap/all';
import tinycolor from 'tinycolor2';
import saveAs from 'file-saver';
import { encodeMp4, exportBitrate, EncoderUnsupportedError } from '../lib/videoEncode';

import { getDesignIdFromUrl, getShareUrlPrefix, buildShareUrl } from '../utils/urlConfig';
import { getDesign } from '../lib/designs';
import { randomSeed } from '../render/prng';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { generateArtwork } from '../render/generateArtwork';
import { rollAutoPalette, colorsForNewWork, chosenColors } from '../render/autoPalette';
import { shuffleDesign } from '../render/shuffleDesign';
import renderArtwork from '../render/renderArtwork';
import { prepareNebula } from '../render/nebula';
import { renderConfigOffThread, isRenderCancelled } from '../render/renderOffThread';
import { toCompactDesign } from '../render/compactDesign';
import { geometrySvgBlob } from '../render/geometrySvg';
import { recentDesignKey, RECENT_MAX } from '../lib/recentDesigns';
import {
  STUDIO_DEFAULT_GEOMETRY_SETTINGS,
  GEOMETRY_STYLES,
  NEBULA_AMOUNTS,
  getGeometrySettings,
  getGeometryPresence,
  getStudioGeometrySettings,
  resolveGeometryStyle,
  FINISHES,
  randomFinish
} from '../render/designSettings';
import { DURATION_FAST, DURATION_BASE, DURATION_SLOW } from '../utils/motionTokens';
import { rampTime, rampRush, RAMP_FLOOR_3D } from '../utils/speedRamp';
import { generateLogoMark } from '../render/generateLogoMark';
import { logoBackdrop3D, darkInkFor } from '../render/logoInk';
import { yieldToPaint } from '../utils/yieldToPaint';
import { build3DAnimationData, is3DAnimation, storedVideo } from '../lib/savedAnimation';
import { isMobileDevice } from '../utils/device';
import {
  readDesignPrefs,
  readVideoPrefs,
  writeVideoPrefs,
  readImagePrefs,
  writeImagePrefs,
  clearStudioPrefs,
  DEFAULT_VIDEO_PREFS,
  DEFAULT_IMAGE_PREFS
} from '../lib/studioPrefs';
import {
  RATIOS,
  VIDEO_SIZES,
  SIZE_LABELS,
  LIMITS,
  imageSizesFor,
  imageDims,
  videoDims,
  clampCustomSize,
  imageFileName,
  GEOMETRY_SVG_ARTWORK,
  videoFileName,
  previewDims
} from '../lib/downloadOptions';
import { densityFloorSize } from '../render/scale';
import { subscribeScrollLock } from '../hooks/useScrollLock';

import Copyright from './Copyright';
import DotRipple, { RIPPLE_BEAT } from './DotRipple';

// Rings the hero's ripple plays before its artwork may arrive (see queueHeroReveal)
const HERO_MIN_RINGS = 2;
import HexagonLoader, { HEXAGON_DRAWN, HEXAGON_CYCLE } from './HexagonLoader';
import Animation3DPreview from './Animation3DPreview';
import TshirtPreview from './TshirtPreview';
import ShuffleBurst from './ShuffleBurst';
import CloseButton from './buttons/CloseButton';
import SettingsRange from './ui/SettingsRange';

// The Geometry tab's lattice controls; editing any of them switches a design to that model.
// The Finish row's names (render/finish.js describes each).
const FINISH_NAMES = {
  partial: 'Partial recolour',
  tint: 'Tint',
  saturate: 'Saturation boost',
  recolour: 'Recolour'
};

// The Layers tab's names (render/starLayers.js, render/nebula.js's tiers).
const GEOMETRY_STYLE_NAMES = { lattice: 'Lattice', mosaic: 'Mosaic', flower: 'Flower', golden: 'Golden' };
const NEBULA_NAMES = { none: 'None', faint: 'Faint', medium: 'Medium', full: 'Full' };
const NEBULA_SHAPE_NAMES = { cloud: 'Cloud', swirl: 'Swirl', spiral: 'Spiral', kaleidoscope: 'Kaleidoscope', mirror: 'Mirror', streaks: 'Streaks' };
const NEBULA_STYLE_NAMES = { photo: 'Photo', contours: 'Contours', lines: 'Lines', halftone: 'Halftone', hexagons: 'Hexagons', paper: 'Cut paper' };
const STAR_TYPE_NAMES = { hubble: 'Hubble', webb: 'Webb', roman: 'Roman' };
const STAR_STYLE_NAMES = {
  photo: 'Photo',
  chord: 'Chord',
  mirror: 'Mirror',
  orbit: 'Orbit',
  echo: 'Echo',
  pixel: 'Pixel',
  spiro: 'Spiro',
  lens: 'Lens'
};

const LATTICE_KEYS = ['pointsMin', 'pointsMax', 'ringsMin', 'ringsMax', 'scaleMin', 'scaleMax', 'style', 'density', 'coherence'];
import { TELESCOPES, STAR_STYLES } from '../render/starLayers';
import { NEBULA_SHAPES } from '../render/nebulaShapes';
import { NEBULA_STYLES } from '../render/nebulaStyles';
import LayerSection from './ui/LayerSection';
import PalettePicker from './ui/PalettePicker';
import ConfirmDialog from './ui/ConfirmDialog';
import FileName from './FileNameGenerator';
import SettingsButton from './buttons/SettingsButton';
import RecentButton from './buttons/RecentButton';
import PlayPauseButton from './buttons/PlayPauseButton';
import AddColorButton from './buttons/AddColorButton';
import ShirtIcon from './buttons/ShirtIcon';
import ArrowIcon from './buttons/ArrowIcon';
import ColorField from './ColorField';
import { track, visibleMs } from '../lib/track';

import { StudioWordmark } from './ui/Wordmark';
import { isChunkLoadError, reloadForNewBuild } from '../utils/staleChunk';
import {
  HERO_WAIT,
  HERO_REVEAL,
  HERO_REVEAL_CAP,
  HERO_REVEAL_END,
  heroIntroEnabled,
  heroIntroStyle,
  notifyHeroReveal,
  resetHeroReveal
} from '../utils/heroIntro';

gsap.registerPlugin(TextPlugin);

// The hero entrance's phases in order (see render()'s heroBeat and utils/heroIntro.js).
const HERO_PHASE_ORDER = { wait: 0, reveal: 1, off: 2 };

// Shape-matches a real Supabase row id (a UUID) so the share-link box's id slot always has
// *something* the right size/shape to show the instant a save starts, rather than looking
// like a chunk of the URL is simply missing. Also gives the "fill in" animation a consistent
// state to animate FROM every single time (see saveToGallery's GSAP TextPlugin call) --
// previously it animated from whatever this.shareDesignId happened to still hold from a
// prior save, which was empty on a true first save (no visible animation at all) and a
// stale real id on any save after a Generate click that hadn't cleared it (see
// onGenerateButtonClick's own fix for that).
const SHARE_LINK_ID_PLACEHOLDER = 'XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX';

// ─── Animation limits ────────────────────────────────────────────────────────────────
// The studio's animation is the 3D flight alone since 2026-11-21 (Aaron: "let's drop the 2d
// animation entirely. it's just not interesting compared to the 3d mode now"). A flight's scene is
// bounded by construction (5.6MB of geometry at any duration -- content length caps and the camera
// laps it), so what these limit is the EXPORT: mp4-muxer holds the whole file in memory
// (ArrayBufferTarget + fastStart: 'in-memory'), which grows with Duration and frame rate. Phones
// stay at 30s / 30fps, where that measured 89MB at the mobile 25Mbps bitrate.
const ANIM_LIMITS = {
  desktop: { duration: 60, fps: [24, 30, 60] },
  mobile: { duration: 30, fps: [24, 30] }
};
// Resolved once: the UA cannot change mid-session.
const ANIM_LIMIT = ANIM_LIMITS[isMobileDevice() ? 'mobile' : 'desktop'];

// The Video tab's settings, i.e. exactly the state fields componentDidUpdate mirrors into
// localStorage. Derived from the stored shape's own defaults so the two cannot drift: adding
// a field to DEFAULT_VIDEO_PREFS is all it takes for it to be remembered.
const VIDEO_PREF_KEYS = Object.keys(DEFAULT_VIDEO_PREFS);
const IMAGE_PREF_KEYS = Object.keys(DEFAULT_IMAGE_PREFS);
// What changes the Download panel's preview. Size never does: within one ratio the composition
// is identical at every resolution, so the preview is the same picture. Format does only for
// SVG, which previews the geometry layer alone (JPG and PNG share one preview).
// How long a preview layer takes to fade out when the stage changes kind; components.css's
// .download-preview-layer rules carry the same 0.35s (DURATION_BASE), to match the rows.
const PREVIEW_LAYER_FADE_MS = 350;
const PREVIEW_KEYS = ['downloadVisible', 'imageRatio', 'imageFormat', 'customWidth', 'customHeight', 'exportAspect', 'animationMode', 'threeDDesign', 'cycleDuration', 'speedRamp'];
// The Video-tab settings a saved animation records (see lib/savedAnimation's compactVideo)
const SAVED_PLAYBACK_KEYS = ['cycleDuration', 'speedRamp', 'logoMark'];

// The Recent panel's thumbnails, by design (recentDesignKey), for the visit: shared by every
// canvas, so a design generated in the homepage hero already has one when the studio opens.
// Released only when its design drops off the list.
const RECENT_THUMBS = new Map();
// Thumbnail renders for a restored list wait for a quiet moment rather than taking a frame.
// Safari has no requestIdleCallback.
const idleMoment = () =>
  new Promise(resolve =>
    typeof requestIdleCallback === 'function' ? requestIdleCallback(() => resolve(), { timeout: 1000 }) : setTimeout(resolve, 60)
  );

// Homepage-hero parallax overscale. This single number sets how far the artwork can drift:
// the offset is capped at the (scale - 1) / 2 of container height the overscale hides on
// each side, so an edge can never slide into view no matter how the hero is sized. At 1.3
// that is 15% of the hero's height, spent evenly across the whole time the hero is leaving
// the viewport. See componentDidMount for the progress mapping.
const HERO_PARALLAX_SCALE = 1.3;

// MP4 framing: the ratios and sizes live in lib/downloadOptions.js (RATIOS, VIDEO_SIZES), shared
// with the still-image download; phones always get 1080p. The flight renders natively at whichever
// ratio is picked -- the scene is built at export size and the camera aspect follows, so
// portrait/square is a genuine recompose, not a crop. '4:5' is Instagram's feed portrait.


export default class DisplayCanvas extends React.Component {
  constructor(props) {
    super(props);
    this.setRasterRows = this.setRasterRows.bind(this);
    this.previewLayerSeq = 0;
    // The visitor's chosen settings (StudioContext's chosenSettings, passed down by StudioPage;
    // lib/studioPrefs.js directly for a mount without the provider). The palette and sliders
    // show them, EXCEPT while a loaded design is on screen whose settings differ, when they show
    // that design's so it can be edited from where it is (showDesignSettings). Loading never
    // changes the chosen settings, and Generate always goes back to them. The Video tab is
    // playback/export state, never part of a design, so its restore path is the store alone.
    // Whether this mount is the first beat-driven paint of the homepage hero. Decided once,
    // here, so a scroll during the sequence cannot retract it half way through; compact-only,
    // because the full studio at /studio is a tool the visitor navigated INTO, not a landing
    // composition being introduced. See utils/heroIntro.js.
    this.playIntro = props.compact && heroIntroEnabled();
    if (this.playIntro) resetHeroReveal();
    const designPrefs = props.chosenSettings
      ? { colors: props.chosenSettings.colors, settings: { geometry: props.chosenSettings.geometry } }
      : readDesignPrefs();
    this.chosen = {
      colors: designPrefs?.colors ?? [],
      geometry: getStudioGeometrySettings(designPrefs?.settings)
    };
    const videoPrefs = readVideoPrefs(ANIM_LIMIT, Object.keys(RATIOS));
    const imagePrefs = readImagePrefs(Object.keys(RATIOS), imageSizesFor(isMobileDevice()));
    this.state = {
      // 'wait' while the first artwork renders (only the dot grid and its ripple are on
      // screen), 'reveal' from the moment it paints, 'off' when this mount is not introducing
      // anything -- the full studio, or a hero restored mid-page. See utils/heroIntro.js.
      heroPhase: this.playIntro ? 'wait' : 'off',
      generateDisabled: false,
      isLoading: false,
      isSaving: false,
      isSaved: false,
      controlsAreOpen: true,
      controlsBlurred: false,
      saveVisible: false,
      // The Recent panel (renderRecentPanel) and its thumbnails, by design (recentDesignKey)
      recentVisible: false,
      recentThumbs: Object.fromEntries(RECENT_THUMBS),
      colors: (designPrefs?.colors ?? []).map((value, id) => ({ id, value })),
      linkCopied: false,
      linkCopyFailed: false,
      animationMode: false,
      isExporting: false,
      exportProgress: 0,
      // 5s, the stepper's own minimum (Aaron, 2026-08-12: it's what he reaches for). Nothing
      // downstream assumed 10 -- 3D still builds one lap of unique content (FLIGHT_SPEED x 5
      // is under MAX_CONTENT_LENGTH, and over MIN_CONTENT_LENGTH), the logo mark's two half-second windows still fit, and
      // a 5s export never reaches the bitrate cap, so it always encodes at full quality.
      cycleDuration: videoPrefs.cycleDuration,
      // MP4 export framing/frame rate. Export-only (never part of a design, never written
      // to a gallery row -- though remembered locally, like the rest of this tab, see
      // lib/studioPrefs.js), and applied at export time, so changing either is instant and
      // needs no rebuild.
      exportAspect: videoPrefs.exportAspect,
      exportFps: videoPrefs.exportFps,
      exportSize: videoPrefs.exportSize,
      // The Download panel (see renderDownloadPanel). The image choices are remembered like
      // the video ones; the custom size is edited as text and only committed (clamped to the
      // device's budget) on blur or Enter, so typing is never rewritten under the cursor.
      ...imagePrefs,
      customWidthInput: String(imagePrefs.customWidth),
      customHeightInput: String(imagePrefs.customHeight),
      customSizeNote: null,
      downloadVisible: false,
      imageDownloading: false,
      downloadDone: false,
      // The stage's picture, as a layer { id, url, kind }. kind is 'raster' (a JPG of the still
      // or a video frame), 'vector' (the transparent SVG) or 'empty' (the no-geometry message).
      // Reshaping the same kind keeps the layer and swaps its picture; a change of KIND mounts a
      // new layer that fades in while the old one, moved to downloadPreviewLeaving, fades out.
      downloadPreview: null,
      downloadPreviewLeaving: null,
      downloadPreviewBusy: false,
      // The SVG's real size (the geometry's bounds), learned when its preview is built.
      downloadSvgDims: null,
      // Speed ramp: playback-time warp (see utils/speedRamp) -- each loop accelerates
      // through its whole first half and decelerates through its whole second half, still
      // looping seamlessly; the flight nearly stops at the seam and peaks at 2.16x. Pure
      // playback timing, so it applies live -- which is also why defaulting it ON costs
      // nothing: toggling it off is instant.
      speedRamp: videoPrefs.speedRamp,
      // The animation: a real-time three.js flight through the design's own artwork -- its 2D
      // layers pulled apart in depth (src/animation3d/tunnelScene.js). threeDDesign is the
      // compact { seed, colors, settings } identity of the current scene -- the same shape as a
      // still's design, which is what a saved animation stores (lib/savedAnimation).
      threeDDesign: null,
      // Stamp the design's own vectorclash mark onto the animation's loop seam -- see
      // utils/logoIntro.js for the motion. Like speedRamp this
      // is playback/export state, never part of the design, and it is not persisted on save.
      logoMark: videoPrefs.logoMark,
      animationPaused: false,
      settingsTab: 'color',
      // The Layers tab: which section is open, and which have their Fine-tune rows out. Every
      // opening of the panel starts with all of them closed (onSettingsButtonClick).
      openLayer: null,
      fineTune: {},
      // Studio defaults, not the resolution defaults: this is the panel about to make NEW
      // work, and nothing stored is being reproduced here.
      geometrySettings: { ...this.chosen.geometry },
      // True while the panel shows a loaded design's settings rather than the visitor's own
      // (showDesignSettings). designFact is that design's stated geometry (`present`, or its own
      // odds for a legacy row), so editing it never re-flips its coin with the visitor's odds.
      showingDesign: false,
      designFact: null,
      // The hero's Shuffle: presses (its icon's spin and its burst), and bursts that have reached
      // the shirt (its glitch).
      shuffles: 0,
      shirtHits: 0,
      // Which points-slider thumb was most recently grabbed -- the two thumbs are separate
      // native range inputs stacked on one track, so when their values sit close together
      // they visually overlap and only the higher-z-index one is hit-testable. Tracking the
      // last successful grab (set on pointerdown, before any drag) keeps repeated nearby
      // touches landing on the thumb the user is actually working with, instead of a fixed
      // rule that can leave one thumb permanently unreachable once they're close.
      pointsActiveThumb: null,
      galleryStatus: null,
      galleryError: null,
      // One-time notice: the first time a *loaded* design (isSaved was true) diverges via a
      // geometry setting change, tell the user editing branches a new design rather than
      // touching the one they opened -- see onGeometrySettingChange.
      showBranchNotice: false,
      // Presentation state for every block that comes and goes inside the controls column,
      // keyed by name -> { mounted, open } and driven off the real conditions by
      // componentDidUpdate's syncCollapse. `mounted` keeps a block in the DOM for the length
      // of its exit transition after its condition has already gone false, and `open` is
      // applied a frame after mount so the collapse has a closed state to run from.
      collapse: {},
      // "Reset to defaults" is behind a confirmation because it throws away a palette that
      // can represent real work and cannot be undone -- the same bar the gallery's delete
      // uses, and the same shared dialog.
      confirmResetOpen: false,
    };
    this.nextColorId = this.state.colors.length;
    // Bumped by every buildImage. setImage captures the value its own build started under
    // and drops the blob if it no longer matches, so a build that resolves out of order can
    // never paint over a newer one.
    //
    // This is not theoretical: the hero is the ONLY surface showing the active artwork that
    // isn't driven by StudioContext's previewUrl/currentDesign (which are both guarded
    // against stale results -- see StudioContext's render effect, useCrossfadeImage's epoch
    // counter and TshirtPreview's own cancelled flag). Two full-size builds can genuinely be
    // in flight at once, because the three MiniGenerator instances on the homepage (floating,
    // footer, mobile nav) can each change the design while the hero is mid-build and their
    // own Generate lock ends on the 480px preview landing, long before the hero's 2160px+
    // render and quality-0.98 JPEG encode finish. Nothing promises two canvas.toBlob() calls
    // resolve in the order they were made, so without this the older encode could land last
    // and leave the hero on a different design from every other surface, permanently --
    // reported live 2026-08-16 (hero disagreeing with the shirt, About blob, mini generator,
    // footer and mobile nav, all of which agreed with each other).
    this.buildToken = 0;
    this.recentThumbJob = 0;
    // The StudioContext design mainConfig was built from, when the canvas adopted it rather than
    // made it (see buildAdoptedDesign); null whenever mainConfig is a design of the canvas's own.
    // mainConfig is then a different, full-size object, so this is how the canvas recognises the
    // shared design it is already showing.
    this.adoptedDesign = null;
    // The name each piece goes by: its gallery title once it is saved or loaded from the
    // gallery, otherwise one minted the first time it is asked for. Keyed by the piece object
    // itself (pieceOnScreen), so a piece keeps its name across every export and into its save,
    // and anything that makes a new piece (Generate, a slider, a palette edit) starts a new one
    // without having to be told. Exports used to take a fresh random name per click, and the
    // save took yet another, so no two files of one piece matched each other or the gallery.
    this.pieceNames = new WeakMap();
    // The config the still on screen (this.blob) was rendered from, which can trail mainConfig
    // while a rebuild is in flight -- Download is live through it.
    this.blobConfig = null;
    // When the studio loader's strokes are (or were) fully drawn, on GSAP's clock -- the earliest
    // any artwork may replace it (see loaderShown). Set when the loader appears.
    this.loaderDrawnAt = 0;
    this.loaderMountedAt = 0;
  }

  componentDidMount() {
    // Cleared here, not only set in componentWillUnmount: React's StrictMode (dev) unmounts and
    // remounts the SAME instance, so a flag that is only ever set leaves a live studio believing
    // it is gone -- the Download panel's preview was dropped and its button stuck on
    // "Preparing...", and the production build (no double mount) never showed it.
    this.unmounted = false;
    // init() used to be the createjs LoadQueue's 'complete' callback, waiting on the two
    // star PNGs. Both star shapes are drawn from code now (render/starSprite.js), so the
    // render pipeline needs nothing preloaded and this runs straight away. Nothing in init
    // depends on settled layout -- it queries an already-mounted element, reads the URL, and
    // kicks off a build, and buildImage is token-guarded against overlap either way.
    this.init();
    // A list restored from an earlier visit, or filled by the mini generators, has no thumbnails yet
    this.scheduleRecentThumbs(300);

    // The reveal normally fires from the first artwork paint (see startHeroReveal). This is
    // the bound for when that never comes -- a pathologically slow render, or a build that
    // fails outright -- so the hero can never be left without a nav or a Generate button.
    if (this.playIntro) {
      this.heroCapTimer = setTimeout(() => this.startHeroReveal(), HERO_REVEAL_CAP);

      // A browser back-restore cannot be seen at mount: the document needs its full height
      // before the engine can scroll to the saved offset, so React renders first and the
      // scroll lands a frame or two later -- measured, a load that ends at y=1500 still reads
      // scrollY 0 here. That matters because this mount HOLDS its controls, so getting it
      // wrong means a hero with no Generate button until its artwork lands. Two checks, both
      // inside the wait: the next frame catches a same-frame restore, the timeout a slower one.
      const standDownIfRestored = () => {
        if (window.scrollY > 40 && this.state.heroPhase === 'wait') {
          this.setState({ heroPhase: 'off' });
        }
      };
      this.heroRestoreRaf = requestAnimationFrame(standDownIfRestored);
      this.heroRestoreTimer = setTimeout(standDownIfRestored, 250);
    }

    // Compact (homepage hero) only: the artwork renders oversized (HERO_PARALLAX_SCALE)
    // and drifts downward as the hero scrolls up -- a parallax against the rest of the
    // homepage scrolling past. Transform only -- every GSAP tween on .image-container
    // animates alpha, so nothing fights this. rAF-throttled; skipped under
    // prefers-reduced-motion.
    //
    // The offset is driven by the hero's own EXIT PROGRESS rather than by a fixed fraction
    // of scrollTop, so the artwork keeps moving for the entire time any part of it is on
    // screen and lands on its full travel exactly as the section clears the viewport --
    // the earlier `min(scrollTop * 0.15, 6%)` form hit its ceiling less than half a
    // viewport in and then sat frozen for the rest of the scroll, which on a phone (where
    // the hero is most of what you see) read as the effect switching off. Total travel is
    // whatever the overscale can cover ((scale - 1) / 2 of the height per direction), so
    // an edge still never slides into view: raising the scale is what buys more movement.
    //
    // Progress is measured off this component's own root, NOT off .image-container -- the
    // latter is the element being translated, so reading its rect would feed the offset
    // back into its own input. (The root is `position: fixed` but Hero.jsx's
    // `contain: layout` makes the hero section its containing block, so it scrolls with
    // the section and its rect tracks the page normally.)
    if (this.props.compact && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Listens on the window: the document is the scroller site-wide (see tailwind.css).
      // This used to walk up to a `.overflow-y-auto` ancestor because HomePage kept its own
      // scroll viewport, which left window.scrollY pinned at 0 -- that is no longer true,
      // and the old lookup would now find nothing and silently attach no listener at all.
      //
      // Progress is driven by `window.scrollY` against geometry measured ONCE (and re-measured
      // on resize), not by re-reading the host's rect every frame. Two reasons, both real:
      // scrollY is exactly the value the user's finger controls, so it cannot disagree with
      // what the page is doing, whereas a rect measured mid-scroll can (that disagreement is
      // what made this jerk on iOS Safari); and a rect read inside a rAF forces a synchronous
      // layout on every scrolled frame, which is worth not doing on a phone.
      let raf = 0;
      let heroTop = 0;
      let heroHeight = 0;
      let maxTravel = 0;
      // Both heights are viewport-derived (`h-screen`, i.e. the LARGE viewport), so they do
      // not change as iOS Safari's toolbar retracts -- only on a real resize/rotation.
      //
      // Every measurement here has to be a REAL one, not merely non-zero -- and the whole
      // cache has to stay correctable, because ONE bad snapshot used to be permanent. Both
      // guards below were added 2026-08-11 after measuring the mount in WebKit: it runs
      // while layout is still settling, where the host already reports a height (534 of its
      // eventual 900) but the artwork layer inside it is still 0 tall. The old
      // `if (!rect.height) return false` accepted exactly that frame, cached `maxTravel: 0`
      // and a `heroTop` measured against a mid-layout position, and returned true -- so the
      // one retry below never fired and the parallax stayed inert, or wrongly anchored, for
      // the entire session. Chromium settles before the mount and never showed it, which is
      // why this reads as intermittent rather than broken.
      const measure = () => {
        const host = this.mount;
        const el = host && host.querySelector('.image-container');
        if (!el) return false;
        const rect = host.getBoundingClientRect();
        if (!rect.height || !el.clientHeight) return false;
        art = el;
        heroTop = rect.top + window.scrollY;
        heroHeight = rect.height;
        maxTravel = (el.clientHeight * (HERO_PARALLAX_SCALE - 1)) / 2;
        publish();
        return true;
      };
      let art = null;
      // THE BROWSER DRIVES THE MOTION WHERE IT CAN (2026-09-25, Aaron: "constant jankiness when
      // scrolling" on his phone -- unchanged with the t-shirt's shadow off, its canvas back to
      // its old size, and the whole shirt removed). iOS Safari scrolls the page on its own
      // thread, so a transform written from a scroll handler always lands at least a frame
      // behind the page, at uneven intervals, and no amount of tuning the handler fixes that.
      // A CSS scroll-driven animation (`.hero-parallax-timeline`, components.css) runs where
      // the scroll does and cannot lag. JS keeps the part it is good at -- measuring -- and
      // hands the numbers over as custom properties; the mapping is the same one `apply`
      // computes below (progress over [heroTop, heroTop + heroHeight], clamped, times
      // maxTravel), so the motion is unchanged, only its timing. A desktop hides this
      // entirely: scroll there is fast enough that the handler keeps up, which is why every
      // measurement on one came back clean. Browsers without scroll timelines keep the handler.
      const useTimeline = typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()');
      const publish = () => {
        if (!useTimeline || !art) return;
        art.style.setProperty('--hero-top', `${heroTop}px`);
        art.style.setProperty('--hero-end', `${heroTop + heroHeight}px`);
        art.style.setProperty('--hero-travel', `${maxTravel}px`);
        art.style.setProperty('--hero-scale', String(HERO_PARALLAX_SCALE));
        art.classList.add('hero-parallax-timeline');
        // A scroll-driven animation that has just been (re)attached can take a frame to find
        // its position, and for that frame the element falls back to its base style. Measured in
        // Chromium when a modal's scroll lock released: ONE frame at no transform at all --
        // unscaled and undrifted -- between two frames at the right offset. So the frozen value
        // the lock wrote inline stays underneath until the animation has resolved (the animation
        // outranks it once it has), and is cleared after. Skipped if a new lock froze it again.
        if (art.style.transform) {
          const el = art;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (el.classList.contains('hero-parallax-timeline')) el.style.transform = '';
            })
          );
        }
      };
      // A full-screen overlay's scroll lock pins the body with `position: fixed`, which
      // makes the document report scroll 0 and shifts the hero's own rect by the saved
      // offset (see useScrollLock). Acting on either would slide the artwork by up to the
      // full travel and then slide it back on close -- visible through any overlay that
      // isn't fully opaque -- or cache a `heroTop` measured against the displaced body.
      // Both are suppressed for the duration, and the resume re-measures.
      let locked = false;
      const apply = () => {
        raf = 0;
        const el = art;
        if (!el || !heroHeight || locked || useTimeline) return;
        // 0 while the hero sits at the top of the viewport, 1 once its bottom edge has
        // passed the top of the viewport (i.e. it has fully left the screen).
        const progress = Math.max(0, Math.min(1, (window.scrollY - heroTop) / heroHeight));
        // Positive (downward) offset: the section scrolls up past the viewport while the
        // artwork inside it lags behind, i.e. the background moves slower than the page.
        el.style.transform = `translateY(${progress * maxTravel}px) scale(${HERO_PARALLAX_SCALE})`;
      };
      this.onHeroParallaxScroll = () => {
        if (!raf) raf = requestAnimationFrame(apply);
      };
      // The travel distance is a fraction of the hero's height, which is viewport-derived
      // (h-screen) -- so a rotation changes it with no scroll event to recompute it against.
      // Re-measuring is always followed by re-applying, so a correction lands immediately
      // rather than waiting for the user's next scroll to reveal it.
      this.onHeroParallaxResize = () => {
        if (locked) return;
        measure();
        this.onHeroParallaxScroll();
      };
      this.unsubscribeHeroParallaxLock = subscribeScrollLock(isLocked => {
        // A scroll timeline reads the document's scroll position like everything else, so it
        // would believe the lock too. Freeze the artwork at the offset it has right now (this
        // runs BEFORE the body moves, so scrollY is still the real value) by writing it inline
        // and dropping the animation; unlocking republishes, which clears the inline value and
        // restores the animation against a scroll position put back exactly where it was.
        if (isLocked && useTimeline && art && heroHeight) {
          const progress = Math.max(0, Math.min(1, (window.scrollY - heroTop) / heroHeight));
          art.style.transform = `translateY(${progress * maxTravel}px) scale(${HERO_PARALLAX_SCALE})`;
          art.classList.remove('hero-parallax-timeline');
        }
        locked = isLocked;
        if (!isLocked) this.onHeroParallaxResize();
      });
      if (!useTimeline) window.addEventListener('scroll', this.onHeroParallaxScroll, { passive: true });
      window.addEventListener('resize', this.onHeroParallaxResize, { passive: true });
      // A ResizeObserver rather than a single mount-time snapshot plus one rAF retry: it
      // fires an initial observation immediately (covering the normal case), fires again
      // whenever the layout that these numbers are derived from actually changes (covering
      // the settling case above, however many frames it takes), and needs no guess about
      // when "settled" is. Both boxes are observed because they can arrive at their real
      // size on different frames -- the WebKit mount measured the host at a partial height
      // while the artwork layer was still 0 tall, so watching either one alone can miss the
      // frame that makes the other correct.
      this.heroParallaxObserver = new ResizeObserver(this.onHeroParallaxResize);
      this.heroParallaxObserver.observe(this.mount);
      const artLayer = this.mount && this.mount.querySelector('.image-container');
      if (artLayer) this.heroParallaxObserver.observe(artLayer);
      this.onHeroParallaxResize();
    }
  }

  componentWillUnmount() {
    this.unmounted = true;
    this.buildAbort?.abort();
    clearTimeout(this.downloadPreviewTimer);
    clearTimeout(this.recentThumbTimer);
    this.recentThumbJob++;
    clearTimeout(this.downloadDoneTimer);
    if (this.downloadPreviewUrl) URL.revokeObjectURL(this.downloadPreviewUrl);
    clearTimeout(this.previewLeaveTimer);
    if (this.state.downloadPreviewLeaving?.url) URL.revokeObjectURL(this.state.downloadPreviewLeaving.url);
    this.heroRevealFallback?.kill();
    this.pendingHeroReveal = null;
    if (this.boundOnKeyUp) window.removeEventListener('keyup', this.boundOnKeyUp);
    if (this.onHeroParallaxScroll) {
      window.removeEventListener('scroll', this.onHeroParallaxScroll);
      window.removeEventListener('resize', this.onHeroParallaxResize);
      this.heroParallaxObserver?.disconnect();
      this.unsubscribeHeroParallaxLock?.();
    }
    clearTimeout(this.heroCapTimer);
    clearTimeout(this.heroPhaseTimer);
    clearTimeout(this.heroRestoreTimer);
    cancelAnimationFrame(this.heroRestoreRaf);
    clearTimeout(this.geometryRegenTimer);
    clearTimeout(this.threeDColorTimer);
    clearTimeout(this.adoptDesignTimer);
    Object.values(this.collapseTimers || {}).forEach(t => clearTimeout(t));
    Object.values(this.collapseRafs || {}).forEach(r => r && cancelAnimationFrame(r));
    // Nothing can show these once the canvas is gone.
    if (this.displayedImageUrl) URL.revokeObjectURL(this.displayedImageUrl);
    if (this.imageModeState?.blobUrl) URL.revokeObjectURL(this.imageModeState.blobUrl);
  }

  componentDidUpdate(prevProps, prevState) {
    if (this.props.recentDesigns !== prevProps.recentDesigns) this.scheduleRecentThumbs();
    // The loader's cycle starts the moment it mounts (HexagonLoader's componentDidMount runs in
    // this same commit, on the same GSAP tick), so its strokes are full HEXAGON_DRAWN from now.
    if (this.loaderShown() && !this.loaderShown(prevState)) {
      this.loaderMountedAt = gsap.ticker.time;
      this.loaderDrawnAt = this.loaderMountedAt + HEXAGON_DRAWN;
    }
    // Remember the Video tab's own settings across visits. Unlike the palette and geometry
    // sliders -- reported to StudioContext below and persisted there, centrally -- nothing
    // carries these anywhere, so this is where they are written.
    // Diffed rather than written on every update because this component re-renders on
    // animation progress, export progress and loading flags, none of which touch them.
    if (prevState && VIDEO_PREF_KEYS.some(key => prevState[key] !== this.state[key])) {
      writeVideoPrefs(this.state);
    }
    if (prevState && IMAGE_PREF_KEYS.some(key => prevState[key] !== this.state[key])) {
      writeImagePrefs(this.state);
    }
    // While the panel shows the visitor's own settings, every edit (a slider, a swatch, a preset,
    // Reset) is a change to them: it reaches StudioContext, which persists them and makes every
    // Generate from them. While it shows a loaded design's (showingDesign), edits change that
    // design only.
    if (
      prevState &&
      !this.state.showingDesign &&
      (prevState.colors !== this.state.colors ||
        prevState.geometrySettings !== this.state.geometrySettings ||
        prevState.showingDesign)
    ) {
      this.chosen = {
        colors: this.state.colors.map(c => c.value || c),
        geometry: this.state.geometrySettings
      };
      this.props.onChosenSettingsChange?.(this.chosen);
    }
    if (this.state.downloadVisible && prevState && PREVIEW_KEYS.some(key => prevState[key] !== this.state[key])) {
      this.queueDownloadPreview();
    }
    if (prevState && (prevState.imageFormat === 'svg') !== (this.state.imageFormat === 'svg')) {
      this.applyRasterRows(this.state.downloadVisible);
    }
    // A 3D flight is the studio's live work too, so it reaches StudioContext like a still does. Every change to it (Generate, a palette or slider edit, a
    // loaded row) makes a new threeDDesign, and none of those paths go through buildConfig, so
    // without this the homepage, footer and mini-generator stayed on whatever design was there
    // before 3D -- with the old palette. Built at the same 1080 square generateRandom uses, with
    // the panel's odds stamped the way buildConfig stamps them.
    //
    // Only while the flight is what is SHOWING (the Animation tab), and again on entering it. On
    // the Image tab the still is the live work: a palette edit there also updates the waiting flight
    // (syncThreeDColors, so it is current when you switch), and publishing THAT made StudioContext
    // hand the flight's design back to the canvas as a new design -- which adopted it, rebuilt the
    // still as the flight's seed under a fresh loader right after the palette's own render, and left
    // the swatches invisible (Aaron, 2026-10-19: change a palette in Animation, go back to Image,
    // change it again).
    const flightShowing = s => !!(s.animationMode && s.threeDDesign);
    if (
      prevState &&
      flightShowing(this.state) &&
      (this.state.threeDDesign !== prevState.threeDDesign || !flightShowing(prevState))
    ) {
      const { seed, colors, settings, autoPalette } = this.state.threeDDesign;
      const config = generateArtwork(seed, 1080, 1080, colors, settings);
      config.geometryChance = this.state.geometrySettings.chance;
      if (autoPalette) config.autoPalette = true;
      this.props.onDesignChange?.(config);
    }
    // The large buttons wear the palette of the artwork on screen. Stills set it as they build;
    // a flight has no build of its own here, so it follows the flight -- a new or reshaped one,
    // or entering Animation.
    if (
      prevState &&
      this.state.animationMode &&
      (prevState.animationMode !== this.state.animationMode || prevState.threeDDesign !== this.state.threeDDesign)
    ) {
      this.syncAnimationButtons();
    }
    // A saved animation records how it plays (lib/savedAnimation), so changing any of that makes
    // what is on screen no longer the saved row -- same as a palette or slider edit.
    if (
      prevState &&
      this.state.animationMode &&
      this.state.isSaved &&
      // Already saved BEFORE this update: a load sets the row's playback settings and isSaved
      // in one go, which must not read as an edit
      prevState.isSaved &&
      SAVED_PLAYBACK_KEYS.some(key => prevState[key] !== this.state[key])
    ) {
      this.shareUrl = null;
      this.shareDesignId = null;
      // It no longer plays the way the saved row does, so it is no longer that row and must not
      // carry its title -- saved, it would be a second gallery row with the same name.
      this.pieceNames.delete(this.pieceOnScreen());
      this.setState({ isSaved: false });
    }
    if (
      this.props.initialDesign &&
      this.props.initialDesign !== prevProps.initialDesign &&
      this.props.initialDesign !== this.mainConfig &&
      this.props.initialDesign !== this.adoptedDesign
    ) {
      this.adoptInitialDesign();
    }
    this.syncPanelCollapses();
  }

  // Keep every collapsible block in the controls column in step with the condition that
  // decides whether it belongs on screen. Named rather than per-block state so a new block
  // costs one line here and one renderCollapse() call in the JSX -- see the .panel-collapse
  // rules in components.css for the transition itself and why the two-frame open is needed.
  syncPanelCollapses() {
    const { showBranchNotice, animationMode, isExporting } = this.state;
    this.syncCollapse('branchNotice', showBranchNotice);
    // Only an export shows the bar: a flight builds in milliseconds and is then held for the
    // loader's beat, so a Generate has nothing to measure (Aaron, 2026-10-10).
    this.syncCollapse('animationProgress', animationMode && isExporting);
  }

  syncCollapse(name, shouldShow) {
    const current = this.state.collapse[name] ?? { mounted: false, open: false };
    this.collapseRafs = this.collapseRafs || {};
    this.collapseTimers = this.collapseTimers || {};

    if (shouldShow) {
      clearTimeout(this.collapseTimers[name]);
      this.collapseTimers[name] = null;
      if (!current.mounted) {
        this.setCollapse(name, { mounted: true, open: false });
        return;
      }
      if (!current.open && !this.collapseRafs[name]) {
        // Two frames, for the same reason FadeImage's reveal defers twice: an element that
        // has never been painted in its closed state has no previous value to transition
        // from, and would land open with no animation.
        this.collapseRafs[name] = requestAnimationFrame(() => {
          this.collapseRafs[name] = requestAnimationFrame(() => {
            this.collapseRafs[name] = null;
            this.setCollapse(name, { mounted: true, open: true });
          });
        });
      }
      return;
    }

    if (this.collapseRafs[name]) {
      cancelAnimationFrame(this.collapseRafs[name]);
      this.collapseRafs[name] = null;
    }
    if (current.open) {
      this.setCollapse(name, { mounted: true, open: false });
      clearTimeout(this.collapseTimers[name]);
      this.collapseTimers[name] = setTimeout(() => {
        this.collapseTimers[name] = null;
        this.setCollapse(name, { mounted: false, open: false });
      }, DURATION_BASE * 1000);
    } else if (current.mounted && !this.collapseTimers[name]) {
      // Switched off before it ever opened (e.g. a Generate landing inside the two-frame
      // deferral) -- nothing has been painted, so there is nothing to animate out.
      this.setCollapse(name, { mounted: false, open: false });
    }
  }

  setCollapse(name, value) {
    this.setState(s => ({ collapse: { ...s.collapse, [name]: value } }));
  }

  // Wrap a collapsible block in the grid the transition runs on, or render nothing at all
  // while it is neither open nor exiting.
  renderCollapse(name, children) {
    const state = this.state.collapse[name];
    if (!state?.mounted) return null;
    return (
      <div className={'panel-collapse' + (state.open ? ' is-open' : '')}>
        <div className="panel-collapse-clip">{children}</div>
      </div>
    );
  }

  // Render whatever StudioContext now says is the active design. Called whenever the
  // initialDesign prop changes under us -- i.e. someone generated from one of the three
  // MiniGenerator instances (floating, footer, mobile nav) while this canvas was mounted.
  //
  // Defers rather than starting a parallel build, the same way regenerateCurrentSeed does for
  // the geometry sliders. The build token in setImage is what makes a race *correct* (the
  // newest build always wins); this is what stops two full-size renders existing at once in
  // the first place, which on a phone is exactly the memory pressure that makes canvas.toBlob
  // return null. The newest design is re-read from props on each retry, so a burst of
  // generates collapses to one build of the latest one instead of a queue of stale ones.
  adoptInitialDesign() {
    clearTimeout(this.adoptDesignTimer);
    const design = this.props.initialDesign;
    if (!design || design === this.mainConfig || design === this.adoptedDesign) return;
    // Not while Animation is showing. A still adopted there is never shown -- setImage drops it so
    // the Image tab keeps the still the visitor left (2026-10-10) -- so building it was a full-size
    // render and JPEG encode thrown away. Every 3D Generate hands its design to StudioContext and
    // landed here: with the 2D nebula in that render (v15) it was the bulk of the freeze after
    // Generate (Aaron, 2026-10-19), measured 67-341ms against 50-83ms without it.
    if (this.state.animationMode) return;
    if (this.state.generateDisabled) {
      this.adoptDesignTimer = setTimeout(() => this.adoptInitialDesign(), 350);
      return;
    }
    // The design being handed off may already be saved (e.g. saved once via the
    // mini-generator widget, then opened into the Studio from its thumbnail) -- StudioPage
    // passes StudioContext's own isCurrentDesignSaved/savedDesignId fact down as
    // isDesignSaved/savedDesignId so this continuity path doesn't have to guess "false"
    // and produce a duplicate save. See init()'s initialDesign branch below for the same
    // logic and the bug this fixes.
    const alreadySaved = !!this.props.isDesignSaved;
    this.shareUrl = alreadySaved && this.props.savedDesignId ? buildShareUrl(this.props.savedDesignId) : null;
    this.shareDesignId = alreadySaved && this.props.savedDesignId ? this.props.savedDesignId : null;
    // Unlike init()'s own initialDesign branch (first mount -- nothing on screen yet to
    // fade), this path replaces an image that's already showing at full opacity. Without
    // this fade-out (which onGenerateButtonClick's own Generate click already does), the
    // hexagon loader spun over the OLD, still fully-opaque artwork, and the swap to the
    // new one at the end was a hard pop -- there was nothing for setImage's later
    // gsap.to(alpha: 1) to visibly fade FROM, since alpha never left 1. This is why
    // generating from the mini-generator widget while the hero was still on screen never
    // looked like it animated, even though the hero's data (seed/colors) genuinely updated.
    this.fadeArtwork({ duration: DURATION_FAST, alpha: 0, ease: 'power2.inOut' });
    this.setState({
      isLoading: true,
      generateDisabled: true,
      isSaved: alreadySaved,
      showBranchNotice: false,
      ...this.designPanelState(design)
    });
    const adopted = this.buildAdoptedDesign(design);
    if (alreadySaved) this.namePiece(adopted, this.props.savedDesignTitle);
    this.buildImage(adopted);
  }

  init() {
    // Compact mode doesn't render .controls-open (the legacy reopen icon) at all.
    if (!this.props.compact) {
      gsap.to('.controls-open', { opacity: 1, duration: DURATION_BASE, delay: 0.2 });
    }

    const designId = getDesignIdFromUrl();
    if (designId) {
      this.setState({ isLoading: true, generateDisabled: true });
      getDesign(designId)
        .then(row => {
          this.shareUrl = buildShareUrl(designId);
          this.shareDesignId = designId;
          const config = row.data;
          if (is3DAnimation(config)) {
            // A 3D flight replays from its one design and the playback it was saved with
            const video = storedVideo(config);
            const design = { seed: config.design.seed, colors: config.design.colors || [], settings: config.design.settings ?? null };
            this.namePiece(design, row.title);
            this.setState({
              ...this.designPanelState(design),
              animationMode: true,
              threeDDesign: design,
              cycleDuration: Math.min(ANIM_LIMIT.duration, video.cycleDuration),
              speedRamp: video.speedRamp,
              logoMark: video.logoMark,
              isSaved: true,
              isLoading: false,
              generateDisabled: false,
              ...this.threeDBuildState()
            });
          } else {
            this.loadImageFromUrl(config, designId, row.title);
          }
        })
        .catch(err => {
          // A dead link (deleted design, mistyped id) shouldn't strand the user on a
          // permanent loading state -- fall back to a fresh random design, same as
          // visiting /studio with no query param at all. onGenerateButtonClick no-ops
          // unless generateDisabled is currently false (it assumes it's firing from an
          // idle state, e.g. a real click), so the generateDisabled: true set above --
          // needed to show a loading state while the fetch was in flight -- has to be
          // cleared first or this fallback silently does nothing and leaves the loading
          // state stuck forever. Confirmed live: without this reset, a dead id hung on
          // "Generating" indefinitely.
          console.error('Failed to load shared design:', err);
          this.setState({ generateDisabled: false }, () => this.onGenerateButtonClick());
        });
    } else if (this.props.initialDesign) {
      // Continuity with whatever's already "active" (e.g. the homepage hero's showcase,
      // via StudioContext.currentDesign) -- render that exact design instead of a fresh
      // random one, so expanding into the full tool doesn't swap the artwork out from
      // under the user. Same seed + colors is a pure function (generateArtwork), so this
      // reproduces it pixel-for-pixel rather than approximating it.
      // Same already-saved check as componentDidUpdate's initialDesign branch above -- this
      // is the path taken on a fresh /studio mount (e.g. navigating in from the
      // mini-generator's thumbnail), whereas componentDidUpdate handles it changing while
      // already mounted. Real bug this fixes: hardcoding isSaved: false here meant a design
      // already saved via the mini-generator showed "Save" (not "Saved") once opened into
      // the Studio, and clicking it inserted a duplicate row.
      const alreadySaved = !!this.props.isDesignSaved;
      this.shareUrl = alreadySaved && this.props.savedDesignId ? buildShareUrl(this.props.savedDesignId) : null;
      this.shareDesignId = alreadySaved && this.props.savedDesignId ? this.props.savedDesignId : null;
      this.setState({
        isLoading: true,
        generateDisabled: true,
        isSaved: alreadySaved,
        showBranchNotice: false,
        ...this.designPanelState(this.props.initialDesign)
      });
      const adopted = this.buildAdoptedDesign(this.props.initialDesign);
      if (alreadySaved) this.namePiece(adopted, this.props.savedDesignTitle);
      this.buildImage(adopted);
    } else {
      this.onGenerateButtonClick();
    }

    this.boundOnKeyUp = this.onKeyUp.bind(this);
    window.addEventListener('keyup', this.boundOnKeyUp);
  }

  // The mark that flies through the animation's loop seam. Opt-in for everyone: it is
  // derived from the design's own seed and resolved palette (the same mark that design's
  // printed tag carries), so it identifies the piece rather than watermarking it.
  logoMarkConfig() {
    if (!this.state.logoMark) return null;
    const design = this.state.threeDDesign;
    if (!design?.seed) return null;
    // The palette the mark's accent spins from has to be the one the animation ACTUALLY
    // renders with, and `design.colors` is not that -- it's the stored identity, empty for
    // every auto-palette design, which sent the accent to generateLabelMark's fallback
    // (#ccff00) and made the mark come out yellow-green on most designs. The flight paints its
    // sky with the seed's 2D palette, and its design is compact, so it is regenerated from the
    // seed.
    const palette = resolveDesignPalette(design);
    // Light or dark ink, from the artwork at the loop seam (render/logoInk). The seam frame also
    // depends on the design's settings and the Duration, so those are part of its key.
    const inkKey = `3d|${design.seed}|${palette.join(',')}|${JSON.stringify(design.settings ?? null)}|${this.state.cycleDuration}`;
    const darkInk = this.logoDarkInk(design, inkKey);
    // Memoized because render() calls this every pass and the result is a prop: a fresh object
    // each time would make the preview rebuild its mark on every unrelated state change. Keyed on
    // the palette too, not the seed alone -- palette edits apply live against an unchanged seed.
    const key = `${inkKey}|${darkInk}`;
    if (this._logoMarkSeed !== key) {
      this._logoMarkSeed = key;
      this._logoMark = generateLogoMark(design, { palette, darkInk });
    }
    return this._logoMark;
  }

  // Cached per design. The real seam frame is rendered in a throwaway WebGL context, so it
  // resolves later: the mark stays light until then and re-renders once known -- well inside the
  // loader's hold on a Generate. The export waits for it (ensureLogoInk), so a file never
  // disagrees with the preview.
  logoDarkInk(design, key) {
    this._logoInk = this._logoInk || new Map();
    this._logoInkPending = this._logoInkPending || new Map();
    if (this._logoInk.has(key)) return this._logoInk.get(key);
    if (!this._logoInkPending.has(key)) {
      this._logoInkPending.set(
        key,
        logoBackdrop3D(design, this.state.cycleDuration).then(luminance => {
          this._logoInk.set(key, darkInkFor(luminance));
          this._logoInkPending.delete(key);
          if (!this.unmounted) this.forceUpdate();
        })
      );
    }
    return false;
  }

  async ensureLogoInk() {
    this.logoMarkConfig();
    await Promise.all([...(this._logoInkPending?.values() ?? [])]);
  }

  // A scene build counts only while the flight is actually showing, so leaving animation mode
  // mid-build can never strand the Generate button on "Generating".
  isBuilding3D() {
    const { threeDBuilding, animationMode, threeDDesign } = this.state;
    return !!(threeDBuilding && animationMode && threeDDesign);
  }

  // ── The studio loader's handoff, the same for every kind of artwork ─────────────────────
  // Aaron, 2026-09-30: "I just want things to be consistent." Whatever is being made -- a still
  // or a flight -- the hexagon loader shows from the click, the artwork
  // is revealed once it is ready but never before the loader's strokes are fully drawn
  // (loaderDrawnAt), and it fades in OVER the loader while the strokes retract underneath. The
  // loader leaves only once the artwork covers it (`loaderHeld`, released by that layer's own
  // fade-in), so it is never cut off and there is no empty beat between the two.
  //
  // It relies on every artwork layer sitting above the loader, which they do: the still's
  // .image-container shares the loader's z and comes later in the DOM, and the flight's preview
  // sits at z-[1].
  //
  // Before this, a still held a flat DURATION_HOLD after it was ready and the loader vanished as
  // it began to fade in; a 3D scene waited for a whole loader cycle, strokes drawn out to nothing
  // (~0.43s of empty screen). The homepage hero is untouched: it
  // has the dot ripple, not this loader, and its shirt and entrance are timed against the old hold.
  //
  // `loaderHeld` names the layer it waits for, so a mode switch mid-fade can never strand it: it
  // only counts while that layer is the one being shown.
  loaderShown(state = this.state) {
    if (this.props.compact) return false;
    if (state.isLoading) return true;
    const { animationMode, threeDDesign, threeDBuilding, loaderHeld } = state;
    if (animationMode && threeDDesign) return !!threeDBuilding || loaderHeld === '3d';
    if (animationMode) return false;
    return loaderHeld === 'image';
  }

  releaseLoader(kind) {
    if (this.state.loaderHeld !== kind) return;
    // A Generate clicked while this artwork was fading in runs now, under a fresh loader
    this.setState({ loaderHeld: null }, () => {
      if (!this.pendingGenerate) return;
      const { shuffled } = this.pendingGenerate;
      this.pendingGenerate = null;
      this.onGenerateButtonClick(null, shuffled);
    });
  }

  // The loader is up only to sit under artwork that is already fading in over it.
  loaderRevealing(state = this.state) {
    if (!this.loaderShown(state) || state.isLoading) return false;
    if (state.loaderHeld === '3d') return !state.threeDBuilding;
    return state.loaderHeld === 'image';
  }

  // A new build that starts while the loader is still up for the LAST one -- Generate comes back
  // as the previous artwork begins to fade in, in step with it -- never sees the loader appear, so
  // loaderDrawnAt still held the previous build's moment, already past, and the new artwork was
  // shown the instant it rendered: no beat, it just popped in (Aaron, 2026-10-10, generating
  // quickly). It waits for the loader's NEXT fully drawn moment instead. The loader loops on
  // HEXAGON_CYCLE from when it mounted, so that is a real moment in its animation: the strokes
  // finish retracting, draw back in, and the artwork arrives on them like any other Generate.
  //
  // Generate itself takes no click during that fade-in (onGenerateButtonClick), so this is the net
  // for anything else that starts a build then.
  restartLoaderBeat() {
    if (this.props.compact || !this.loaderRevealing()) return;
    const now = gsap.ticker.time;
    const first = this.loaderMountedAt + HEXAGON_DRAWN;
    this.loaderDrawnAt = now <= first ? first : first + Math.ceil((now - first) / HEXAGON_CYCLE) * HEXAGON_CYCLE;
  }

  // Resolves once the loader's strokes have been fully drawn -- straight away if they already
  // have. On GSAP's clock, the one the loader animates on: GSAP pauses through a long stall rather
  // than jumping ahead, so a wall-clock wait could let a stall eat into the stroke.
  loaderDrawn() {
    const wait = this.loaderDrawnAt - gsap.ticker.time;
    return wait > 0 ? new Promise(resolve => gsap.delayedCall(wait, resolve)) : Promise.resolve();
  }

  // State for any path that puts a scene build in front of the visitor -- Generate, entering the
  // Animation tab, loading a saved animation. The loader shows while it is set, and the preview
  // holds the new scene until the loader's strokes are fully drawn (see Animation3DPreview). A
  // loader that is already up (switching tabs mid-reveal) keeps its own clock.
  threeDBuildState() {
    const now = gsap.ticker.time;
    const revealAt = this.loaderShown() ? Math.max(this.loaderDrawnAt, now) : now + HEXAGON_DRAWN;
    return { threeDBuilding: true, loaderHeld: '3d', threeDRevealAt: revealAt };
  }

  buildThreeDDesign(seed = randomSeed()) {
    // A new flight on Auto can land on a curated palette, like a new still (render/autoPalette.js).
    // A new seed is new work, so it is made from the visitor's settings even while the panel is
    // showing a loaded design's (the caller puts the panel back, see chosenPanelState).
    const own = !this.state.showingDesign;
    const picked = colorsForNewWork(seed, own ? this.state.colors.map(c => c.value || c) : this.chosen.colors);
    return {
      seed,
      colors: picked.colors,
      settings: { geometry: own ? this.state.geometrySettings : { ...this.chosen.geometry } },
      ...(picked.autoPalette ? { autoPalette: true } : {})
    };
  }

  // Thin wrapper over the pure generateArtwork() orchestrator. Defaults to a fresh seed
  // at the live on-screen size with the current UI palette + geometry sliders; pass
  // explicit args to regenerate a stored design at any size (e.g. portrait print)
  // deterministically. `settings` distinguishes "not given" (undefined -> use the live
  // slider state) from "this design has none" (null -> generator defaults) -- load paths
  // pass the stored design's own settings so a loaded design never picks up whatever the
  // sliders happen to be set to.
  //
  // Auto colour (an empty panel palette, no colours passed) can land on a curated palette --
  // see render/autoPalette.js. A NEW seed rolls; the same seed reshaped (a slider release)
  // keeps what it rolled; explicit colours are never touched. `autoPalette` lets a caller
  // reproducing a design whose colours were rolled (an adopted or recalled one) say so.
  buildConfig(
    seed = null,
    width = this.props.width,
    height = this.props.height,
    colorValues = null,
    settings = undefined,
    autoPalette = false
  ) {
    const isNew = seed == null;
    if (isNew) seed = randomSeed();
    if (!colorValues) {
      colorValues = this.state.colors.map(c => c.value || c);
      if (colorValues.length === 0) {
        const prev = this.mainConfig;
        const rolled = isNew
          ? rollAutoPalette(seed)
          : prev?.autoPalette && prev.seed === seed
            ? prev.colors
            : null;
        if (rolled) {
          colorValues = rolled.slice();
          autoPalette = true;
        }
      }
    }
    if (settings === undefined) {
      settings = { geometry: this.panelGeometry() };
    }
    const config = generateArtwork(seed, width, height, colorValues, settings);
    // The panel's slider is the only thing in the app that knows the user's ODDS, so it
    // stamps them here rather than letting generateArtwork's own value stand. That value is
    // whatever chance went IN, which is right when this is making new work and wrong the
    // moment it is REPRODUCING a stored design: a load path passes that design's settings,
    // where chance is that design's own resolved value, not the user's odds. Left alone it rode
    // out through StudioContext's prefs mirror and came back as a remembered preference of
    // "always" or "never" -- caught in a real browser, where opening the app wrote 0.7 and
    // then immediately overwrote it with 1 as the hero adopted its own first design.
    config.geometryChance = this.state.geometrySettings.chance;
    if (autoPalette) config.autoPalette = true;
    this.mainConfig = config;
    // Any new mainConfig replaces what the canvas had adopted; buildAdoptedDesign re-marks its own.
    this.adoptedDesign = null;
    // Mirror the current design into StudioContext (via StudioPage) so store routes can
    // render mockups of it without the canvas being mounted. No-op when rendered outside
    // the router (defensive).
    if (!this.suppressDesignSync) this.props.onDesignChange?.(config);
    return config;
  }

  // Build the design StudioContext already holds, at this canvas's size, WITHOUT handing a copy
  // back. buildConfig's mirror is right when the canvas MAKES a design (Generate, a slider, a
  // gallery load); adopting one runs the other way. The design is already the shared one, and
  // every surface showing it (the preview, the footer band, the shirt, the About blob) has already
  // started rendering it. The mirrored full-size copy was a new object, so it reached every one of
  // them as ANOTHER new design and each rendered the identical image again, discarding the first:
  // 13 renders where 7 do, on every homepage load and every homepage mini-generator Generate.
  //
  // So one design object means one design everywhere, and nothing has to compare designs to learn
  // that it is not new: the canvas follows. `adoptedDesign` is how it knows mainConfig was built
  // from this exact object, now that mainConfig is its own full-size one -- and only for as long as
  // that is true, since every other build clears it. Nothing else needs the canvas's copy: it is
  // regenerated from this design's own seed, colours and settings. The one field it can differ in
  // is geometryChance -- buildConfig stamps the slider's odds -- and the shared design already
  // carries the odds the panel last published.
  buildAdoptedDesign(design) {
    const suppressed = this.suppressDesignSync;
    this.suppressDesignSync = true;
    try {
      const config = this.buildConfig(
        design.seed,
        this.props.width,
        this.props.height,
        design.colors,
        design.settings ?? null,
        !!design.autoPalette
      );
      this.adoptedDesign = design;
      return config;
    } finally {
      this.suppressDesignSync = suppressed;
    }
  }

  buildImage(config) {
    // Any still started while the last one is still fading in (a recall, a slider release) keeps
    // the loader's beat too
    this.restartLoaderBeat();
    this.setState({
      generateDisabled: true,
      linkCopied: false
    });

    // change buttons to match backgroundImage
    this.changeGradient(config.gradientBackgroundConfig.colors);

    const token = ++this.buildToken;
    // A build superseded by this one, or a canvas that unmounts (componentWillUnmount), takes its
    // render out of the worker's queue: a Featured card leaves the homepage the moment it changes
    // the design, and the hero's full-size render of that design used to sit ahead of every print
    // on the shop it went to (2026-11-19).
    this.buildAbort?.abort();
    const abort = new AbortController();
    this.buildAbort = abort;
    // Drawn in the render worker (render/renderOffThread.js), so the old artwork's fade-out and
    // the loader keep moving while it is drawn; drawn here, the render froze them for its whole
    // length on every Generate. A page render is the fallback when the worker is unavailable,
    // with its nebula made off the main thread first (render/nebula.js prepareNebula).
    // Posted a paint later: the surfaces that change with it (StudioContext.ambientRender, the
    // shirt) ask for their renders from the effects of this same click, which run after this
    // handler -- posted first, the hero was already being drawn when theirs arrived, and the
    // worker's priorities could not put them ahead of a job already under way. The hero is held
    // for its loader beat regardless, so it has the slack.
    yieldToPaint()
      .then(() => (token === this.buildToken ? renderConfigOffThread(config, 0.98, abort.signal) : null))
      .then(blob => {
        if (token !== this.buildToken || abort.signal.aborted) return; // superseded while it was being drawn
        if (blob) return this.setImage(blob, token, config);
        prepareNebula(config).then(() => {
          if (token !== this.buildToken) return; // superseded while its nebula was being made
          const canvas = renderArtwork(config);
          canvas.toBlob(b => this.setImage(b, token, config), 'image/jpeg', 0.98);
          this.clearElement(canvas);
        });
      })
      .catch(err => {
        if (!isRenderCancelled(err)) throw err;
      });
  }

  clearElement(element) {
    element.width = 0;
    element.height = 0;
    element = null;
  }

  syncAnimationButtons() {
    let colors = null;
    const design = this.state.threeDDesign;
    if (design?.seed) {
      // The palette depends only on the seed and the chosen colours (it is drawn before anything
      // reads the settings), so a slider drag in 3D does not regenerate it on every tick.
      const key = `${design.seed}|${(design.colors || []).join(',')}`;
      if (this.threeDPalette?.key !== key) this.threeDPalette = { key, colors: resolveDesignPalette(design) };
      colors = this.threeDPalette.colors;
    }
    // Only on a real change: changeGradient also re-rolls the border colour
    if (colors?.length && colors.join(',') !== this.buttonPalette) this.changeGradient(colors);
  }

  changeGradient(colors) {
    this.buttonPalette = colors.join(',');
    let buttonGradient =
      'linear-gradient(42deg, ' + colors[0] + ', ' + colors[colors.length - 1] + ')';
    let buttonColor;

    if (tinycolor(colors[0]).isLight() && tinycolor(colors[colors.length - 1]).isLight()) {
      buttonColor = '#333333';
    } else {
      buttonColor = '#FAFAFA';
    }

    gsap.set('.button-large, .text-container, .mini-generate-button', {
      backgroundImage: buttonGradient,
      color: buttonColor
    });

    // Shuffle is a section of the hero's Generate button, so its arrows take the label's colour
    gsap.set('.hero-shuffle', { color: buttonColor });

    let borderColor = colors[Math.floor(Math.random() * colors.length)];

    // The hero's Print it button (.button-wear) keeps its fixed accent border, so the way to buy
    // never blends into Save beside it.
    // .button-danger (the settings panel's RESET) is deliberately excluded: it is the one
    // control whose colour carries meaning rather than decoration. Tinted like the rest it
    // would take a random palette stop on every build -- occasionally the very same stop its
    // BACK sibling gets, which is precisely the confusion the warm treatment exists to
    // prevent. Its border stays what components.css sets.
    gsap.set('.button-small:not(.button-danger):not(.button-wear), .button-medium,  input', {
      borderColor: borderColor
    });
  }

  // Persist the design to the signed-in user's gallery -- the primary save action. Silently
  // no-ops when signed out -- there's no longer a share link available for an unsaved design
  // at all (see utils/urlConfig.js), only Download. Delegates the actual save + thumbnail
  // upload to StudioContext.saveCurrentDesign (passed down by StudioPage), shared with the
  // mini-generator widget's Save button.
  async saveToGallery(kind, data, title) {
    if (!this.props.user) return;

    this.setState({ galleryStatus: 'saving', galleryError: null });
    try {
      const row = await this.props.saveCurrentDesign(kind, data, title);
      // isSaved/shareUrl flip together, only once the real row (and therefore a real,
      // permanent id to link to) exists -- see onSaveButtonClick's own comment.
      this.shareUrl = buildShareUrl(row.id);
      this.shareDesignId = row.id;
      this.setState({ galleryStatus: 'saved', isSaved: true });
      // Pulse the confirmation in, and type the id onto the share-link box's already-visible
      // prefix, once React has actually rendered both -- same "delayedCall after setState"
      // pattern used elsewhere in this file for exactly this (querying a class name
      // immediately after setState can run before the DOM update it targets exists, since
      // setState doesn't re-render synchronously). The confirmation element itself has a
      // static opacity-0 class in the JSX below so it's already invisible the instant React
      // mounts it -- without that, this 50ms delay meant the confirmation was fully visible
      // first, then this fromTo yanked it to invisible before animating back in (a real,
      // visible flash/flicker, confirmed by sampling computed opacity frame-by-frame).
      // No panel-height animation needed alongside this -- the JSX below always reserves
      // the confirmation block's full height from the very first 'saving' frame (see its
      // own comment), so the panel never needs to resize across this transition at all;
      // an earlier version tried to smooth that resize instead of avoiding it and never
      // quite lost a residual pop no matter how its timing/easing was tuned.
      //
      // The confirmation itself now transitions via GSAP's TextPlugin (same mechanism as
      // ProductPage.jsx's mockup status narration and the share-link box below) rather than
      // a crossfade between two blocks: the title + subtitle "type" from their 'saving'
      // copy to their 'saved' copy in place, and the check draws + pops in after the title
      // lands. The animated spans render their 'saving' text statically in the JSX so
      // React never overwrites what these tweens type on. The id likewise types onto the
      // .share-link-id span (rendered with no text child, so its empty-while-saving
      // textContent is what that tween types from).
      const savedSubline = this.state.animationMode
        ? 'Your animation is in your gallery — view it any time.'
        : 'Your design is in your gallery — view it any time or put it on a product.';
      gsap.delayedCall(0.05, () => {
        gsap.to('.gallery-status-title', {
          duration: 0.5,
          ease: 'none',
          text: 'Saved to your gallery'
        });
        gsap.to('.gallery-status-sub', {
          duration: 0.6,
          ease: 'none',
          text: savedSubline
        });
        // Check: draw its stroke + pop its scale in, landing just as the title finishes
        // typing. autoAlpha/scale/rotate is GSAP's; the JSX starts it at opacity 0.
        const check = this.mount?.querySelector?.('.gallery-saved-check');
        const checkPath = check?.querySelector('path');
        if (check) {
          gsap.fromTo(
            check,
            { autoAlpha: 0, scale: 0, rotate: -25 },
            { autoAlpha: 1, scale: 1, rotate: 0, duration: 0.4, ease: 'back.out(2.5)', delay: 0.4 }
          );
        }
        if (checkPath) {
          const len = checkPath.getTotalLength();
          gsap.fromTo(
            checkPath,
            { strokeDasharray: len, strokeDashoffset: len },
            { strokeDashoffset: 0, duration: 0.32, ease: 'power2.out', delay: 0.46 }
          );
        }
        gsap.to('.share-link-id', { duration: 1, ease: 'none', text: this.shareDesignId });
      });
    } catch (err) {
      this.setState({ galleryStatus: null, galleryError: err.message });
    }
  }

  // `designId` is the gallery row this design came from, when it came from one. It is passed
  // up to StudioContext so the shared "is the current design saved" fact agrees with the
  // isSaved: true set just below -- otherwise the studio panel reads Saved while every
  // MiniGenerator elsewhere still offers Save for a design already in the gallery.
  // The panel's geometry as a design reproduces it: while a loaded design is showing, plus that
  // design's own stated geometry (designFact), so reshaping it never re-flips its coin.
  // The Finish row's readout: what the piece on screen got, when the select itself doesn't say
  // (Random, or a design saved before finishes, which keeps what its old overlay roll gives it).
  finishNote(finish) {
    if (finish !== 'random' && finish !== 'legacy') return '';
    const seed = this.state.animationMode ? this.state.threeDDesign?.seed : this.mainConfig?.seed;
    if (!seed) return '';
    const kind =
      finish === 'random'
        ? randomFinish(seed)
        : this.state.animationMode
          ? null
          : this.mainConfig?.finishConfig?.kind || 'none';
    if (!kind) return '';
    return kind === 'none' ? 'none' : FINISH_NAMES[kind].toLowerCase();
  }

  panelGeometry(s = this.state) {
    return s.showingDesign && s.designFact ? { ...s.geometrySettings, ...s.designFact } : s.geometrySettings;
  }

  // The panel back on the visitor's own settings. Fresh colour ids remount the swatches, so
  // their entrance is run again.
  chosenPanelState() {
    gsap.delayedCall(0.05, () => this.animateColors());
    return {
      colors: this.chosen.colors.map(value => ({ id: this.nextColorId++, value })),
      geometrySettings: { ...this.chosen.geometry },
      showingDesign: false,
      designFact: null
    };
  }

  // The panel for a design about to be shown: its own settings when they differ from the
  // visitor's (a featured card, a share link, a gallery load, a Recent pick from other settings),
  // so editing it continues from where it is -- otherwise the visitor's own. Nothing here
  // changes the visitor's settings (componentDidUpdate reports only while showingDesign is
  // false). Odds are not a design's, so the chance slider keeps the visitor's value and reads
  // "—" while a design is showing. The hero has no panel and always holds the visitor's.
  designPanelState(design) {
    if (this.props.compact || !design) return {};
    const colors = chosenColors(design);
    const { chance: ownChance, ...dna } = getGeometrySettings(design.settings);
    const mine = this.chosen;
    // "Random" names no style, so a design matches it when it has the style Random gives its
    // seed: a design the visitor's own settings just made, or one the panel can reshape as-is
    // (any edit regenerates this seed under Random, which lands on that same style).
    const mineGeometry = resolveGeometryStyle(design.seed, { geometry: mine.geometry }).geometry;
    // A new flight carries the panel's settings as they are, "Random" and all, so it is resolved
    // the same way: left as it was, the first flight of a visit never matched the visitor's own
    // settings, and edits made in Animation were taken for edits to someone else's design.
    const theirs = getGeometrySettings(resolveGeometryStyle(design.seed, design.settings));
    const same =
      colors.length === mine.colors.length &&
      colors.every((c, i) => String(c).toLowerCase() === String(mine.colors[i]).toLowerCase()) &&
      Object.keys(dna).every(key => theirs[key] === mineGeometry[key]);
    if (same) return this.state.showingDesign ? this.chosenPanelState() : {};
    const present = getGeometryPresence(design.settings);
    gsap.delayedCall(0.05, () => this.animateColors());
    const panel = {
      colors: colors.map(value => ({ id: this.nextColorId++, value })),
      geometrySettings: { ...dna, chance: mine.geometry.chance }
    };
    // What the panel looked like when the design arrived -- see panelEdited
    this.designPanel = panel;
    return {
      ...panel,
      showingDesign: true,
      designFact: present !== null ? { present } : { chance: ownChance }
    };
  }

  // Whether the visitor has changed the panel since it began showing a loaded design's settings.
  // Every edit (a swatch, a preset, Add or Remove, a slider) replaces state.colors or
  // state.geometrySettings with a new object, so identity says it.
  panelEdited() {
    const shown = this.designPanel;
    if (!this.state.showingDesign || !shown) return false;
    return this.state.colors !== shown.colors || this.state.geometrySettings !== shown.geometrySettings;
  }

  showDesignSettings(design) {
    const patch = this.designPanelState(design);
    if (Object.keys(patch).length) this.setState(patch);
  }

  loadImageFromUrl(config, designId = null, title = null) {
    this.setState({
      isLoading: true,
      isSaved: true
    });

    this.fadeArtwork({
      duration: DURATION_FAST,
      alpha: 0,
      ease: 'power2.inOut'
    });

    // `config` from a share link / gallery row is the compact { seed, colors, settings? }
    // form -- buildConfig regenerates the full composition (and sets this.mainConfig)
    // before we render it, same as the `initialDesign` continuity path in init(). The panel
    // shows the design's own settings so it can be edited (showDesignSettings).
    this.showDesignSettings(config);
    const built = this.buildConfig(
      config.seed,
      this.props.width,
      this.props.height,
      config.colors,
      config.settings ?? null
    );
    // After buildConfig, so the object marked saved is the exact one it just handed to
    // setCurrentDesign -- comparing a raw row against a built config would have to agree
    // about a normalised `settings` and an auto-palette's empty `colors`.
    this.namePiece(built, title);
    if (designId) this.props.markDesignSaved?.(built, designId, title);
    this.buildImage(built);
  }

  // A build that can't produce a usable image: put the artwork that's already on screen back
  // Opens the hero's reveal phase (utils/heroIntro.js). Called from the first artwork paint --
  // the instant .image-container starts its fade up, which is the one moment that genuinely
  // means "the piece is on screen" -- and from the cap timer if that never arrives.
  //
  // Idempotent, and it must be: setImage runs on every build, the cap can fire alongside a
  // paint, and a failed build recovers through a third path. Only the first caller opens the
  // phase; the rest are no-ops, so a Generate click a minute later cannot re-run the entrance.
  startHeroReveal() {
    clearTimeout(this.heroCapTimer);
    if (this.state.heroPhase !== 'wait') return;
    this.setState({ heroPhase: 'reveal' });
    // The nav lives in HomePage, three components up, with no path to this event.
    notifyHeroReveal();
    // Drop the entrance classes once the last beat has finished. This panel re-renders for
    // reasons unrelated to the sequence (isLoading flipping on every generate), and a later
    // render must not hand a fresh entrance to a control that arrived a minute ago.
    // fade-slide-up's `backwards` fill holds no end state, so removing it changes no pixel.
    this.heroPhaseTimer = setTimeout(
      () => this.setState({ heroPhase: 'off' }),
      HERO_REVEAL_END + 100
    );
  }

  // (every build path fades .image-container out before starting, so without this the user is
  // left staring at a blank canvas) and hand the controls back. Guarded on the token like
  // everything else -- a failed build that has already been superseded should do nothing at
  // all, since the newer one owns the screen.
  recoverFromFailedBuild(token) {
    if (token !== this.buildToken) return;
    this.fadeArtwork({ duration: DURATION_FAST, alpha: 1, ease: 'power2.inOut' });
    this.setState({ isLoading: false, generateDisabled: false });
    // A first build that dies must not also cost the hero its nav and controls. The cap timer
    // would get there eventually; this hands them back at the moment we know to.
    this.startHeroReveal();
  }

  // Puts a still on screen and releases the one it replaces. Every Generate used to leave the
  // previous full-size JPEG (several MB at 3840x2160) pinned by a live blob URL until the tab
  // closed -- a real cost on a phone after a few dozen generates. The one exception is the
  // still stashed for animation mode (imageModeState), which comes back when the visitor
  // switches back and must survive until then.
  showImageUrl(imageContainer, url) {
    imageContainer.style.backgroundImage = 'url(' + url + ')';
    const previous = this.displayedImageUrl;
    this.displayedImageUrl = url;
    if (previous && previous !== url && previous !== this.imageModeState?.blobUrl) {
      URL.revokeObjectURL(previous);
    }
  }

  // `token` is the buildImage generation this blob belongs to (see this.buildToken). Every
  // step below re-checks it, not just the entry: this method spans an encode, an image decode
  // and a DURATION_HOLD delayed call, and a newer build can start at any point in that span.
  setImage(blob, token, config) {
    if (token !== this.buildToken) return;

    // A null blob is a real WebKit behaviour (canvas.toBlob giving up under memory pressure at
    // these canvas sizes), not a can't-happen. It used to throw straight out of the toBlob
    // callback at URL.createObjectURL(null), unhandled -- so the artwork silently never
    // updated. On its own that stranded the loader, but overlapping an earlier build whose
    // callback had already cleared isLoading it looked like nothing was wrong at all: no
    // loader, Generate live, hero holding a design every other surface had moved on from.
    // Same for a decode failure below. Neither is recoverable by retrying the same encode, so
    // both fall back to putting the previous artwork back on screen and re-enabling Generate.
    if (!blob) {
      console.error('Artwork encode failed (canvas.toBlob returned null).');
      this.recoverFromFailedBuild(token);
      return;
    }

    let url = URL.createObjectURL(blob);
    let imageLoader = document.createElement('img');
    imageLoader.addEventListener('error', () => {
      console.error('Artwork blob failed to decode.');
      URL.revokeObjectURL(url);
      this.recoverFromFailedBuild(token);
    });
    imageLoader.src = url;

    imageLoader.addEventListener('load', () => {
      // A build superseded before it reached the screen never will: release its full-size
      // JPEG now rather than holding it for the life of the tab.
      if (token !== this.buildToken) return URL.revokeObjectURL(url);
      const reveal = () => {
        if (token !== this.buildToken) return URL.revokeObjectURL(url);
        let imageContainer = document.querySelector('.image-container');
        // This delayed call isn't cancelled on unmount, so it can still fire after the
        // route has changed away from whatever page mounted this DisplayCanvas (e.g. a
        // password-recovery link redirecting straight to /account) -- guard the same way
        // '#controls-main' already is a few lines below.
        if (!imageContainer) return URL.revokeObjectURL(url);
        // Animation was entered while this still was on its way. It is the still the Image tab
        // comes back to, so it replaces the one onModeToggle stashed -- revealed here instead, it
        // faded in BEHIND the animation and showed through every 3D Generate's fade-out. (That
        // stashed url is still the container's background; returning to Image releases it.)
        //
        // Except a still the canvas only ADOPTED: entering Animation hands the 3D flight's design
        // to StudioContext, the canvas follows it with a still of the flight, and that used to
        // replace the still the visitor had left -- so the Image tab came back on a different
        // design (Aaron, 2026-10-10). Only a still somebody asked for takes the Image tab's place.
        if (this.state.animationMode) {
          const adopted = !!this.adoptedDesign && this.mainConfig === config;
          if (this.imageModeState && !adopted) Object.assign(this.imageModeState, { blob, blobUrl: url, config });
          else URL.revokeObjectURL(url);
          // The flight never took these over, so they are this build's to hand back
          this.setState({ generateDisabled: false, isLoading: false });
          return;
        }
        // Adopted as "the artwork" only once it is actually on screen, so Download and the
        // animation-mode stash always refer to what the visitor is looking at.
        this.blob = blob;
        this.blobConfig = config;
        this.imageBlobUrl = url;
        this.showImageUrl(imageContainer, url);
        // Every still that reaches the screen joins the Recent list (lib/recentDesigns.js), and
        // gives it its thumbnail once the reveal is over
        this.props.onStillShown?.(config);
        setTimeout(() => this.thumbFromBlob(blob, config), (DURATION_SLOW + 0.1) * 1000);

        // Everything below runs in the setState CALLBACK, which is the whole point: this
        // code executes inside GSAP's ticker (a rAF callback), and dropping the panel's
        // backdrop-filter here synchronously would take effect a frame before React removes
        // the loader. A default-priority setState from a rAF callback is committed in a
        // LATER macrotask, i.e. after this frame paints -- so the browser painted exactly one
        // frame (measured) showing the hexagon loader at full opacity, suddenly unblurred,
        // through clear glass with the artwork still at alpha 0. Reported 2026-08-15 as a
        // flash of the loader as the panel animates.
        // A setState callback fires after React has mutated the DOM and before the browser
        // paints that commit, so the loader's removal, the unblur and the image's fade all
        // land in one frame. flushSync would also work but forces a synchronous re-render of
        // this whole tree mid-rAF, which is a real jank risk right at the end of a generate.
        this.setState({
          generateDisabled: false,
          isLoading: false,
          loaderHeld: this.props.compact ? null : 'image'
        }, () => {
          // The compact Save and Print it buttons (.controls-compact .button-small) carry its own
          // permanent backdrop-filter (components.css). Same iOS staleness bug as the studio
          // panel (see fadeArtwork): it needs a per-frame inline write to force a recomposite
          // once the artwork behind it changes, or it stays dark until the next scroll.
          const glassBtns = this.props.compact ? document.querySelectorAll('.controls-compact .button-small') : [];
          glassBtns.forEach(saveBtn => {
            saveBtn.style.backdropFilter = 'none';
            const b = { blur: 0 };
            gsap.to(b, {
              blur: 4,
              duration: DURATION_SLOW,
              ease: 'power2.inOut',
              onUpdate: () => { saveBtn.style.backdropFilter = `blur(${b.blur}px)`; },
              onComplete: () => { saveBtn.style.backdropFilter = ''; }
            });
          });

          const revealed = () => this.releaseLoader('image');
          this.fadeArtwork({
            duration: DURATION_SLOW,
            alpha: 1,
            ease: 'power2.inOut',
            onComplete: revealed,
            onInterrupt: revealed
          });
          // Beat zero of the hero's entrance: the artwork is on screen, so the rest of the
          // hero can land into it. No-op after the first paint, and on every non-hero mount.
          this.startHeroReveal();
          // How long a visitor waited for the first artwork (lib/track.js): here, at the real
          // paint, not in startHeroReveal, which a timeout or a failed build can also open.
          if (this.props.compact) {
            // `visible_ms`: how much of that wait was on screen -- a page loaded or held hidden
            // (Instagram's in-app browser) pauses its frames, so `ms` alone overstates the wait.
            track(
              'hero_shown',
              { ms: Math.round(performance.now()), visible_ms: visibleMs() },
              { once: 'hero_shown' }
            );
          }
        });
      };
      // The studio reveals as soon as its loader has drawn (see loaderShown). The homepage hero
      // reveals on its dot ripple's beat (onHeroRippleBeat).
      if (this.props.compact) this.queueHeroReveal(reveal);
      else gsap.delayedCall(Math.max(0, this.loaderDrawnAt - gsap.ticker.time), reveal);
    });
  }

  // The homepage hero's artwork arrives ON its dot ripple's beat, the way the studio's arrives
  // once its hexagon has drawn: never before HERO_MIN_RINGS rings have launched, and then exactly
  // where the next ring would have started (DotRipple's onBeat; see its header). It used to hold a
  // flat DURATION_HOLD after the artwork was ready, so the ring count drifted with render time --
  // two on desktop, three on most phone Generates (Aaron, 2026-10-01: "sometimes I see one ring,
  // usually two"). The fallback only exists for a ripple that is not running at all; when it is,
  // a beat always comes first.
  queueHeroReveal(reveal) {
    this.pendingHeroReveal = reveal;
    this.heroRevealFallback?.kill();
    this.heroRevealFallback = gsap.delayedCall(RIPPLE_BEAT * (HERO_MIN_RINGS + 1), () => this.runHeroReveal());
  }

  runHeroReveal() {
    const reveal = this.pendingHeroReveal;
    this.pendingHeroReveal = null;
    this.heroRevealFallback?.kill();
    this.heroRevealFallback = null;
    reveal?.();
  }

  // n: rings this loading has launched so far. Returning false ends the loading on this beat.
  onHeroRippleBeat = n => {
    if (!this.pendingHeroReveal || n < HERO_MIN_RINGS) return true;
    this.runHeroReveal();
    return false;
  };

  animateSettingsTab() {
    gsap.set('#controls-settings .color-container', { opacity: 1 });
    // .palette-picker is neither a .settings-field nor a .row (it is its own label +
    // strip block), so it has to be named explicitly or it is the one control in the panel
    // that hard-cuts in while everything around it flies up. A comma selector resolves in
    // document order, so it still takes its own place in the stagger.
    // The Layers tab's closed sections are left out: rows nobody can see would spend the stagger.
    const els = gsap.utils
      .toArray(
        '#controls-settings .settings-field, #controls-settings .row, #controls-settings .palette-picker, #controls-settings .layer-head, #controls-settings .layer-fine, #controls-settings .layer-note'
      )
      .filter(el => !el.closest('.disclosure-panel:not(.is-open)'));
    // The entrance starts every row 20px low, and a transform still counts toward a scroll
    // container's scrollable overflow -- so .settings-scroll briefly gains 20px it doesn't
    // have at rest and flashes a scrollbar on every tab switch, at ANY viewport size, not
    // just the short ones that genuinely scroll. Locking overflow for the duration costs
    // nothing: a list that is still flying in isn't scrollable in any useful sense. Set on
    // entry as well as cleared onComplete, so a tween interrupted by a fast second tab
    // switch can't strand the scroller hidden.
    const scroller = this.mount?.querySelector('#controls-settings .settings-scroll');
    if (scroller) {
      scroller.scrollTop = 0;
      scroller.style.overflowY = 'hidden';
    }
    gsap.set(els, { alpha: 0, y: 20 });
    gsap.to(els, {
      duration: DURATION_BASE,
      alpha: 1,
      y: 0,
      stagger: 0.06,
      ease: 'back.out(1.7)',
      onComplete: () => {
        if (scroller) scroller.style.overflowY = '';
      }
    });
  }

  animateColors() {
    if (this.state.colors.length > 0) {
      gsap.fromTo(
        '.color-container',
        {
          y: -10,
          alpha: 0
        },
        {
          duration: DURATION_FAST,
          y: 0,
          alpha: 1,
          stagger: 0.02,
          ease: 'back.out(1.7)'
        }
      );
    }
  }

  updateColors() {
    let colorFields = document.querySelectorAll('.color');
    let colors = this.state.colors.map((colorObj, index) => ({
      ...colorObj,
      value: colorFields[index] ? colorFields[index].value : colorObj.value
    }));
    // Unchanged swatches keep the same array: closing the panel is not an edit (panelEdited)
    if (colors.every((c, i) => c.value === this.state.colors[i].value)) return;

    this.setState({
      colors: colors
    });
  }

  openSavePanel() {
    this.stepMainPanelBack();

    gsap.from('#controls-save', {
      duration: DURATION_FAST,
      alpha: 0,
      scale: 1.2,
      ease: 'back.out(1.7)'
    });

    this.setState({
      saveVisible: true
    });
  }

  wiggleLoadField() {
    gsap.to('input', {
      duration: 0.1,
      scaleX: 1.2,
      scaleY: 1.4,
      rotation: -0.5 + Math.random() * 1,
      skewY: -5 + Math.random() * 10,
      ease: 'bounce.out'
    });

    gsap.to('input', {
      duration: 0.1,
      scale: 1,
      rotation: 0,
      skewY: 0,
      ease: 'bounce.out',
      delay: 0.1
    });
  }

  // event handlers

  onLoadButtonClick(e) {
    // This function is no longer used since we load from URL automatically
    // Keeping it for potential future use
  }

  onSaveButtonClick(e) {
    const { isSaving, isSaved, animationMode } = this.state;

    if (isSaved) {
      // isSaved is only ever set true alongside this.shareUrl -- once by init()'s
      // getDesign() load, once by saveToGallery()'s own success handler below -- so there's
      // no "isSaved but no shareUrl yet" case left to patch over here.
      this.openSavePanel();
      return;
    }

    // A flight saves as its one design plus how it plays (see lib/savedAnimation): the
    // Duration/ramp/logo it was saved with, so the gallery and share links replay it as made.
    const kind = animationMode ? 'animation' : 'image';
    const data = animationMode ? build3DAnimationData(this.state.threeDDesign, this.state) : toCompactDesign(this.mainConfig);
    const ready = animationMode ? !!this.state.threeDDesign && !this.isBuilding3D() : !!this.mainConfig;
    if (!ready || isSaving) return;

    // The gallery (DB) save is now the only source of a share link -- unlike the old
    // generateShareUrl approach, there's no data to eagerly encode client-side anymore, so
    // isSaved/shareUrl can't flip true until saveToGallery's real row comes back. The panel
    // still opens immediately (openSavePanel, below) showing its own "Saving…" state
    // (galleryStatus) in the meantime -- see the share-link box's isSaved gate in the JSX,
    // which naturally covers this in-flight moment the same way it covers signed-out users.
    this.setState({ showBranchNotice: false });
    this.openSavePanel();
    // Under the name its exports already carry, so the file and the gallery card match
    this.saveToGallery(kind, data, this.pieceName(this.pieceOnScreen())); // no-ops when signed out
  }

  // Download opens a panel of choices rather than downloading straight away (Aaron,
  // 2026-10-01): a still gets ratio, size (or a custom width x height) and format, a video its
  // ratio, size and frame rate. Every choice is remembered (lib/studioPrefs.js), so a repeat
  // download is two clicks, and the panel's own Download button does the work.
  onDownloadButtonClick() {
    const { animationMode, threeDDesign } = this.state;
    if (animationMode && !threeDDesign) return;
    if (!animationMode && !this.mainConfig) return;
    this.openDownloadPanel();
  }

  // Same entrance as the Save panel (main controls blur back, this pops forward), then its
  // rows fly up on the settings tabs' stagger, so it reads as one of the studio's own panels.
  openDownloadPanel() {
    this.stepMainPanelBack();
    gsap.from('#controls-download', { duration: DURATION_FAST, alpha: 0, scale: 1.2, ease: 'back.out(1.7)' });
    // A preview of a DIFFERENT piece or mode must not be shown while this one renders (Aaron,
    // 2026-10-01: download a still, switch to Animation, open Download, and the still flashed
    // up before the flight's frame replaced it; a Generate did the same). Holding the previous
    // picture is only right while reshaping the same piece, which is what flicking between
    // ratios does -- so it is kept for that and dropped here otherwise.
    const stale =
      this.downloadPreviewUrl &&
      (this.downloadPreviewPiece !== this.pieceOnScreen() || this.downloadPreviewMode !== this.state.animationMode);
    if (stale) {
      URL.revokeObjectURL(this.downloadPreviewUrl);
      this.downloadPreviewUrl = null;
      if (this.state.downloadPreviewLeaving?.url) URL.revokeObjectURL(this.state.downloadPreviewLeaving.url);
    }
    this.setState(() => ({
      downloadVisible: true,
      downloadDone: false,
      ...(stale ? { downloadPreview: null, downloadPreviewLeaving: null } : null)
    }), () => {
      const els = '#controls-download .download-preview, #controls-download .settings-field, #controls-download .row';
      // Rows start 20px low, which counts toward the scroller's overflow: measured, it ran up to
      // 14px over for ~14 frames of every open while fitting exactly at rest, so a classic
      // scrollbar came in, narrowed every row, and left again as they landed (Aaron: "you see a
      // scroll bar while it's animating in and then ... everything pops into place"). Locked for
      // the entrance, as animateSettingsTab and the Recent panel already do.
      const scroller = this.mount?.querySelector('#controls-download .settings-scroll');
      if (scroller) scroller.style.overflowY = 'hidden';
      gsap.set(els, { alpha: 0, y: 20 });
      gsap.to(els, {
        duration: DURATION_BASE,
        alpha: 1,
        y: 0,
        stagger: 0.05,
        ease: 'back.out(1.7)',
        onComplete: () => {
          if (scroller) scroller.style.overflowY = '';
        }
      });
    });
  }

  // The size the still will actually be, for these choices on this device.
  downloadImageDims() {
    return imageDims(this.state, isMobileDevice());
  }

  downloadVideoDims() {
    return videoDims(this.state, isMobileDevice());
  }

  // Commit a typed custom size: clamp it to what this device can render and say why if it
  // had to change. Runs on blur, Enter and the Download click -- never per keystroke.
  commitCustomSize() {
    // An emptied or non-numeric box means "not finished typing", not "32px": it goes back to
    // the last size that was valid.
    const typed = (raw, last) => {
      const n = Number(raw);
      return raw !== '' && Number.isFinite(n) && n > 0 ? n : last;
    };
    const { width, height, note } = clampCustomSize(
      typed(this.state.customWidthInput, this.state.customWidth),
      typed(this.state.customHeightInput, this.state.customHeight),
      isMobileDevice()
    );
    this.setState({
      customWidth: width,
      customHeight: height,
      customWidthInput: String(width),
      customHeightInput: String(height),
      customSizeNote: note
    });
    return { width, height };
  }

  // Debounced so typing a custom size or flicking through ratios renders once it settles.
  queueDownloadPreview() {
    clearTimeout(this.downloadPreviewTimer);
    this.downloadPreviewTimer = setTimeout(() => this.buildDownloadPreview(), 180);
  }

  // The preview is the reason the panel can offer ratios at all: each ratio is its own
  // composition, not a crop, so without it a 9:16 download is a layout nobody has seen.
  //  - still: the real renderer at the chosen shape
  //  - 3D video: a real frame of the flight at the chosen shape (the seam, as gallery stills)
  //  - 2D video: the actual cover-crop of its first frame, since 2D CAN only crop
  async buildDownloadPreview() {
    if (!this.state.downloadVisible) return;
    const token = (this.downloadPreviewToken = (this.downloadPreviewToken || 0) + 1);
    const { animationMode, threeDDesign } = this.state;
    const piece = this.pieceOnScreen();
    const target = animationMode ? this.downloadVideoDims() : this.downloadImageDims();
    const { width, height } = previewDims(target.width, target.height);
    this.setState({ downloadPreviewBusy: true });
    // Let the busy state paint before a render can hold the main thread.
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    let blob = null;
    let svgDims = null;
    const vector = !animationMode && this.state.imageFormat === 'svg';
    try {
      if (vector) {
        // The SVG previews as itself, scaled by the <img>: the preview IS the file.
        const svg = this.geometrySvgDownload();
        blob = svg?.blob ?? null;
        svgDims = svg && { width: svg.width, height: svg.height };
      } else if (!animationMode) {
        blob = await this.renderStillBlob(width, height, 'image/jpeg', 0.9);
      } else if (threeDDesign) {
        const { render3DStill } = await import('../animation3d/renderStill');
        blob = await render3DStill(threeDDesign, {
          duration: this.state.cycleDuration,
          speedRamp: this.state.speedRamp,
          width,
          height
        });
      }
    } catch (e) {
      console.warn('[Chromaforge] Download preview failed:', e);
      // A tab older than the last deploy: the frame renderer's code file is gone from the server.
      // The reload keeps the design (utils/staleChunk.js); without it the preview stays empty.
      if (isChunkLoadError(e) && reloadForNewBuild('animation3d')) return;
    }
    if (this.unmounted || token !== this.downloadPreviewToken) return;
    const old = this.downloadPreviewUrl;
    const url = blob ? URL.createObjectURL(blob) : null;
    this.downloadPreviewUrl = url;
    this.downloadPreviewPiece = piece;
    this.downloadPreviewMode = animationMode;
    const kind = vector ? (url ? 'vector' : 'empty') : url ? 'raster' : null;
    const prev = this.state.downloadPreview;
    const next = !kind ? null : prev && prev.kind === kind ? { ...prev, url } : { id: ++this.previewLayerSeq, url, kind };
    const replaced = prev && prev !== next && (!next || next.id !== prev.id);
    const update = { downloadPreview: next, downloadPreviewBusy: false, downloadSvgDims: svgDims };
    if (replaced) {
      // The old layer fades out over the new one rather than vanishing; its picture is
      // released once it has gone. A layer still leaving from a quick earlier switch goes now.
      if (this.state.downloadPreviewLeaving?.url) URL.revokeObjectURL(this.state.downloadPreviewLeaving.url);
      update.downloadPreviewLeaving = prev;
      clearTimeout(this.previewLeaveTimer);
      this.previewLeaveTimer = setTimeout(() => {
        if (this.unmounted) return;
        this.setState(s => (s.downloadPreviewLeaving === prev ? { downloadPreviewLeaving: null } : null));
        if (prev.url) URL.revokeObjectURL(prev.url);
      }, PREVIEW_LAYER_FADE_MS + 50);
    }
    this.setState(update, () => {
      if (old && !replaced && old !== url) URL.revokeObjectURL(old);
    });
  }

  // Ratio and Size have no meaning for the SVG (see lib/downloadOptions' GEOMETRY_SVG_ARTWORK),
  // so they fold away rather than unmount: the rows close up and the panel shrinks around them,
  // on the same beat as the preview's crossfade. `inert` keeps folded selects out of the tab
  // order. Applied without animation when the wrapper mounts, so a panel opening on a
  // remembered SVG choice starts folded.
  setRasterRows(el) {
    this.rasterRowsEl = el;
    if (el) this.applyRasterRows(false);
  }

  applyRasterRows(animate) {
    const el = this.rasterRowsEl;
    if (!el) return;
    const hide = this.state.imageFormat === 'svg';
    el.inert = hide;
    const settled = { clearProps: 'height,opacity,visibility,overflow' };
    if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.killTweensOf(el);
      gsap.set(el, hide ? { height: 0, autoAlpha: 0, overflow: 'hidden' } : settled);
      return;
    }
    gsap.set(el, { overflow: 'hidden' });
    gsap.to(el, {
      height: hide ? 0 : 'auto',
      autoAlpha: hide ? 0 : 1,
      duration: DURATION_BASE,
      ease: 'power2.inOut',
      overwrite: true,
      // Open again, the rows hand their size back to layout, and the select shadows are no
      // longer clipped by the overflow the fold needed.
      onComplete: hide ? undefined : () => gsap.set(el, settled)
    });
  }

  // The still at any size, from the design on screen. Below the density floor it renders at
  // DISPLAY_RENDER_CAP and steps down in halves: drawing thousands of sub-pixel specks straight
  // into a 256px canvas aliases, which is why gallery thumbnails are made the same way. Within
  // one ratio the composition is the same at every size (render/scale.js), so a small avatar
  // is the same picture as the 8K.
  async renderStillBlob(width, height, type, quality) {
    const config = this.mainConfig;
    if (!config) throw new Error('Nothing to download yet.');
    // The on-screen still IS this file when the choice matches it -- exactly what Download
    // produced before it had options -- so it costs nothing.
    if (
      type === 'image/jpeg' &&
      this.blob &&
      this.blobConfig === config &&
      width === this.props.width &&
      height === this.props.height
    ) {
      return this.blob;
    }
    const design = toCompactDesign(config);
    const gen = densityFloorSize(width, height);
    const built = generateArtwork(design.seed, gen.width, gen.height, design.colors, design.settings);
    await prepareNebula(built);
    let canvas = renderArtwork(built);
    while (canvas.width > width) {
      const next = document.createElement('canvas');
      next.width = Math.max(width, Math.round(canvas.width / 2));
      next.height = next.width === width ? height : Math.round(canvas.height / 2);
      const ctx = next.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, next.width, next.height);
      this.clearElement(canvas);
      canvas = next;
    }
    const blob = await new Promise(r => canvas.toBlob(r, type, quality));
    this.clearElement(canvas);
    // WebKit gives up on very large canvases under memory pressure and hands back null.
    if (!blob) throw new Error('The browser could not encode an image this large.');
    return blob;
  }

  // The design's geometry layer alone, as vectors framed by its own bounds
  // (render/geometrySvg.js): { blob, width, height }. Regenerated at GEOMETRY_SVG_ARTWORK
  // rather than taken from the on-screen config, whose size differs by device. Null for a
  // design with no geometry layer: presence is part of the design (settings.geometry.present),
  // so it is the same at every size.
  geometrySvgDownload() {
    const config = this.mainConfig;
    if (!config) throw new Error('Nothing to download yet.');
    if (!config.geometryConfig) return null;
    const design = toCompactDesign(config);
    const { width, height } = GEOMETRY_SVG_ARTWORK;
    const built = generateArtwork(design.seed, width, height, design.colors, design.settings);
    if (!built.geometryConfig) return null;
    return geometrySvgBlob(built.geometryConfig, { title: this.pieceName(this.blobConfig ?? config) });
  }

  async onDownloadConfirm() {
    const { animationMode, isExporting, imageDownloading } = this.state;
    if (isExporting || imageDownloading) return;
    if (animationMode) {
      await this.exportAnimationVideo();
      if (!this.unmounted) this.flashDownloadDone();
      return;
    }
    const format = this.state.imageFormat;
    const name = this.pieceName(this.blobConfig ?? this.mainConfig);
    if (format === 'svg') {
      const svg = this.geometrySvgDownload();
      if (!svg) return; // the button is off for a design with no geometry layer
      saveAs(svg.blob, imageFileName(name, svg.width, svg.height, 'svg'));
      this.flashDownloadDone();
      return;
    }
    const custom = this.state.imageRatio === 'custom';
    const { width, height } = custom ? this.commitCustomSize() : this.downloadImageDims();
    this.setState({ imageDownloading: true });
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      const blob = await this.renderStillBlob(width, height, format === 'png' ? 'image/png' : 'image/jpeg', 0.98);
      saveAs(blob, imageFileName(name, width, height, format));
      this.flashDownloadDone();
    } catch (e) {
      console.warn('[Chromaforge] Image download failed:', e);
      alert('The download didn\u2019t finish. Try a smaller size.');
    } finally {
      // Unconditional: setState after a real unmount is a harmless no-op, while a guard here is
      // exactly what once stranded the button on "Preparing..." (see componentDidMount).
      this.setState({ imageDownloading: false });
    }
  }

  // A short "Downloaded" on the panel's button, so the click visibly did something even when
  // the browser saves silently.
  flashDownloadDone() {
    clearTimeout(this.downloadDoneTimer);
    this.setState({ downloadDone: true });
    this.downloadDoneTimer = setTimeout(() => !this.unmounted && this.setState({ downloadDone: false }), 1800);
  }

  // What Save and Download act on: the flight, or the still's config.
  pieceOnScreen() {
    const { animationMode, threeDDesign } = this.state;
    return animationMode ? threeDDesign : this.mainConfig;
  }

  pieceName(piece) {
    if (!piece) return FileName();
    let name = this.pieceNames.get(piece);
    if (!name) {
      name = FileName();
      this.pieceNames.set(piece, name);
    }
    return name;
  }

  // A piece that IS a gallery row goes by that row's title. Rows saved before titles existed
  // have none, and simply get a minted name like an unsaved piece.
  namePiece(piece, title) {
    if (piece && title) this.pieceNames.set(piece, title);
  }

  async exportAnimationVideo() {
    // WebCodecs (VideoEncoder / VideoFrame) is required for MP4 export.
    // It is unavailable in all iOS browsers on iOS < 17.4, and in Firefox on iOS
    // (which is WebKit-based and shares Safari's feature set).
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
      alert('Downloading an MP4 needs WebCodecs, which this browser doesn\u2019t support.\n\nTry Chrome or Edge on a desktop or laptop.');
      return;
    }

    this.setState({ isExporting: true, exportProgress: 0 });
    // Whatever the export acquires registers its release here, and the finally runs them
    // however it ends. It used to release only on the success path: an encoder that died
    // mid-export (its `error` callback only logs, so the next encode() throws) escaped as an
    // unhandled rejection and left the studio on "Exporting..." until a reload -- Download
    // disabled, previews frozen, RESET disabled -- with the 3D renderer's WebGL context and
    // the in-flight VideoFrame never released. Simulated by closing the encoder at frame 20.
    const releases = [];
    let ok = true;
    try {
      await this.encodeAnimationVideo(releases);
    } catch (e) {
      ok = false;
      console.error('[Chromaforge] Export failed:', e);
      // A stale tab cannot load the 3D code, and trying again would fail the same way: reload
      // for the current build instead, keeping the design (utils/staleChunk.js)
      if (!(isChunkLoadError(e) && reloadForNewBuild('animation3d'))) {
        alert('The download didn\u2019t finish. Please try again.');
      }
    } finally {
      for (const release of releases.reverse()) {
        try {
          release();
        } catch {
          /* already released */
        }
      }
      this.setState({ isExporting: false, exportProgress: 0 });
    }
    return ok;
  }

  async encodeAnimationVideo(releases) {
    const { threeDDesign, speedRamp } = this.state;
    if (!threeDDesign) return;
    const isMobile = isMobileDevice();

    // Export framing comes from the Download panel, not from the studio canvas, so the same
    // design exports identically from any screen. Phones always get 1080p: full 4K encoding
    // needs ~500MB+ of GPU/RAM, which iOS WebViews don't allow (see videoDims).
    const { width, height } = this.downloadVideoDims();
    const CYCLE_DURATION = this.state.cycleDuration;
    const PERIOD = CYCLE_DURATION;
    // Export exactly one cycle, starting one period in so start and end states are identical
    const OFFSET = PERIOD;
    // Validated against the DEVICE's list, not the full one: a phone must not encode 60fps
    // just because the value survived from somewhere else.
    const FPS = ANIM_LIMIT.fps.includes(this.state.exportFps) ? this.state.exportFps : ANIM_LIMIT.fps[0];
    const TOTAL_FRAMES = Math.ceil(CYCLE_DURATION * FPS);
    // The piece's own name, then what makes this file different from others made from the
    // same piece: pixel size, frame rate and loop length (see videoFileName).
    const filename = videoFileName(this.pieceName(threeDDesign), width, height, FPS, CYCLE_DURATION);

    // The scene renders into its own WebGL canvas at export size, one exact frame per moment;
    // `canvas` is what VideoFrame captures. The logo mark is a real plane in the flight, so the
    // scene is only told whether to show it.
    await this.ensureLogoInk();
    const logoCfg = this.logoMarkConfig();
    let cleanup3D = null;
    releases.push(() => cleanup3D?.());
    const [{ WebGLRenderer }, { createTunnelScene }] = await Promise.all([
      import('three'),
      import('../animation3d/tunnelScene')
    ]);
    const renderer = new WebGLRenderer({ antialias: true });
    let world = null;
    // Set before anything below can throw, and idempotent: it also runs early, before the
    // flush, to hand the GPU memory back while the muxer finalizes. forceContextLoss because
    // dispose() alone leaves the context alive until GC -- measured, every export left one
    // behind (3 exports: 4 contexts made, 0 lost), the same leak TshirtPreview had.
    cleanup3D = () => {
      cleanup3D = null;
      world?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    world = createTunnelScene({
      seed: threeDDesign.seed,
      colors: threeDDesign.colors || [],
      settings: threeDDesign.settings ?? null,
      duration: CYCLE_DURATION,
      width,
      height,
      logoMark: logoCfg,
      renderer,
      // Redraw every plate every frame: the preview reuses a plate's render across a few
      // frames (scaled), which is invisible live but would make the file inexact.
      exact: true
    });
    const canvas = renderer.domElement;
    // Star sprite textures decode async -- without this, the first ~second of encoded
    // frames renders starless and the stars visibly pop in.
    await world.ready;
    // setTime is periodic in CYCLE_DURATION, and the VideoFrame is constructed in the
    // same task as the render (no await in between), so no preserveDrawingBuffer needed.
    const drawAt = (elapsed, rush = 0, logo = false) => {
      world.setTime(elapsed, rush, logo);
      world.render(renderer);
    };

    // Codec choice, bitrate rule and the encode loop live in lib/videoEncode, shared with the
    // local ad builder -- see that file for why each is the way it is.
    const bitrate = exportBitrate({ width, height, fps: FPS, durationSec: CYCLE_DURATION, mobile: isMobile });
    let crawl = null;
    let blob;
    try {
      blob = await encodeMp4({
        width,
        height,
        fps: FPS,
        totalFrames: TOTAL_FRAMES,
        bitrate,
        releases,
        renderFrame: f => {
          // Speed ramp: warp the linear frame time through the same rampTime the live preview
          // uses (Animation3DPreview, with the same floor), so the exported motion matches it
          // exactly. rampTime maps [0, PERIOD] onto itself monotonically with equal velocity at
          // both ends, so the export still covers exactly one seamless loop.
          const linear = f / FPS;
          const elapsed = OFFSET + (speedRamp ? rampTime(linear, PERIOD, RAMP_FLOOR_3D) : linear);
          drawAt(elapsed, speedRamp ? rampRush(linear, PERIOD) : 0, !!logoCfg);
          return canvas;
        },
        // The render phase fills 0-90% of the bar.
        onFrame: f => this.setState({ exportProgress: Math.round((f / TOTAL_FRAMES) * 90) }),
        beforeFlush: () => {
          cleanup3D?.();
          // encoder.flush() has no progress callbacks — animate the bar while we wait.
          const crawlTarget = 99;
          let fakeProgress = 90;
          crawl = setInterval(() => {
            fakeProgress += (crawlTarget - fakeProgress) * 0.15;
            this.setState({ exportProgress: Math.round(fakeProgress) });
          }, 200);
          releases.push(() => clearInterval(crawl));
        }
      });
    } catch (e) {
      // A failure partway through reaches exportAnimationVideo's catch, which reports it and
      // resets; only "this browser cannot encode at all" gets its own message here.
      if (!(e instanceof EncoderUnsupportedError)) throw e;
      alert('Downloading an MP4 isn\u2019t supported in this browser. Try Chrome or Edge on a desktop.');
      return;
    }
    clearInterval(crawl);
    this.setState({ exportProgress: 100 });
    saveAs(blob, filename);
  }

  // Geometry setting changed. Update the state immediately (the value readout and the fill
  // track follow the thumb live), then regenerate the CURRENT seed with the new settings --
  // so a slider visibly reshapes the artwork on screen rather than only affecting the next
  // Generate. Settings are part of a design's identity (see StudioContext.isSameDesign), so
  // the result counts as unsaved. In animation mode the flight is reshaped instead (below).
  //
  // `committed` is false for the stream of values arriving mid-drag (see SettingsRange). A still's
  // regenerate is a full studio-resolution render that also disables Generate, so it waits for
  // the release: a 350ms debounce alone never made it wait, because any pause longer than that
  // WHILE STILL DRAGGING fired one -- so aiming slowly at a value was the case that thrashed
  // hardest. The pending timer is cleared on every uncommitted tick too, so a regenerate
  // queued by the previous release can't land in the middle of the next drag. The discrete
  // controls (the Stars-in-front toggle) commit by default, since a click has no mid-state.
  //
  // The flight deliberately still follows the drag: its scenes rebuild instantly, so there is
  // nothing to protect the user from -- the same split onColorSwatchEdit makes.
  //
  // isSaved flips false here immediately (not just later inside regenerateCurrentSeed) so
  // a burst of slider ticks within one debounce window only ever sees the "was this saved"
  // transition once -- wasSaved, captured before the flip, is what gates showBranchNotice.
  // Because it's derived from a real state transition rather than a separate remembered
  // flag, it naturally fires exactly once per saved-design edit: the same design's next
  // slider tick already has isSaved === false, and a freshly loaded/saved design starts
  // this cycle over again.
  onGeometrySettingChange(patch, committed = true) {
    const wasSaved = this.state.isSaved;
    this.setState(
      s => ({
        // Any edit to the lattice controls makes this a lattice design -- a classic design
        // shown in the panel has no Rings or Scale of its own to edit, so changing one is the
        // moment it becomes the new model. Chance and the toggles leave the model alone.
        geometrySettings: {
          ...s.geometrySettings,
          ...patch,
          ...(LATTICE_KEYS.some(k => k in patch) ? { model: 'lattice' } : null)
        },
        isSaved: false,
        showBranchNotice: s.showBranchNotice || wasSaved
      }),
      () => {
        if (this.state.animationMode) {
          // Scenes rebuild instantly, so sliders apply live (same debounce as image mode) --
          // same seed, new settings, the "same" scene reshaped.
          if (this.state.threeDDesign) {
            clearTimeout(this.geometryRegenTimer);
            this.geometryRegenTimer = setTimeout(() => {
              this.setState(s => ({
                threeDDesign: s.threeDDesign && {
                  ...s.threeDDesign,
                  settings: { geometry: this.panelGeometry(s) }
                }
              }));
            }, 350);
          }
          return;
        }
        clearTimeout(this.geometryRegenTimer);
        if (!committed) return;
        this.geometryRegenTimer = setTimeout(() => this.regenerateCurrentSeed(), 350);
      }
    );
  }

  // 3D scenes rebuild instantly, so palette changes apply live too (same 350ms debounce
  // as the geometry sliders) -- without this, color edits only reached the 3D scene on
  // the next Generate, which read as colors doing nothing. Reads values from the DOM the
  // same way updateColors() does, since jscolor edits live in the uncontrolled inputs.
  syncThreeDColors() {
    if (!this.state.threeDDesign) return;
    clearTimeout(this.threeDColorTimer);
    this.threeDColorTimer = setTimeout(() => {
      const colorFields = document.querySelectorAll('.color');
      const colors = this.state.colors.map((colorObj, index) =>
        colorFields[index] ? colorFields[index].value : colorObj.value || colorObj
      );
      this.setState(s => {
        // Still on Auto with a rolled palette: nothing was chosen, so the flight keeps it.
        if (colors.length === 0 && s.threeDDesign?.autoPalette) return null;
        return {
          threeDDesign: s.threeDDesign && { ...s.threeDDesign, colors, autoPalette: false },
          isSaved: false
        };
      });
    }, 350);
  }

  // Queues a live 2D regenerate for a color-LIST edit that's already reflected in
  // state.colors (add/remove/clear/rainbow/reorder all update state synchronously before
  // calling this) -- same 350ms-debounced, shared-timer treatment onGeometrySettingChange
  // gives the geometry sliders, so a burst of edits across colors and geometry within one
  // window collapses into a single regenerate instead of racing. Previously colors had no
  // live-2D counterpart to syncThreeDColors, so an edit only reached mainConfig/
  // StudioContext on the next Generate click -- meaning navigating away from the Studio and
  // back silently dropped an unsaved palette edit while a geometry-slider edit survived.
  queueColorRegen() {
    // In Animation the flight takes the edit live (syncThreeDColors); the still is regenerated
    // on return to Image (onModeToggle's restyle check).
    if (this.state.animationMode || this.state.isExporting) return;
    const wasSaved = this.state.isSaved;
    this.setState(s => ({
      isSaved: false,
      showBranchNotice: s.showBranchNotice || wasSaved
    }));
    clearTimeout(this.geometryRegenTimer);
    this.geometryRegenTimer = setTimeout(() => this.regenerateCurrentSeed(), 350);
  }

  // Forget every remembered studio setting and put the live panel back to the values a
  // first-ever visit would show: no palette, default geometry sliders, default Video tab.
  // Clearing storage alone would only show up on the next load, so both halves are needed --
  // and the live half is what re-persists the defaults through StudioContext's own write, so
  // there is no window where the panel and the store disagree.
  //
  // The SEED is deliberately untouched: this resets settings, not the artwork. The design on
  // screen keeps its identity and is simply regenerated in the default style, the same way
  // moving a slider does -- which also means it is exactly as recoverable (re-pick the
  // colours) rather than gone.
  resetStudioSettings() {
    clearStudioPrefs();
    this.nextColorId = 0;
    this.setState(
      () => ({
        confirmResetOpen: false,
        colors: [],
        geometrySettings: { ...STUDIO_DEFAULT_GEOMETRY_SETTINGS },
        showingDesign: false,
        designFact: null,
        ...DEFAULT_VIDEO_PREFS,
        ...DEFAULT_IMAGE_PREFS,
        customWidthInput: String(DEFAULT_IMAGE_PREFS.customWidth),
        customHeightInput: String(DEFAULT_IMAGE_PREFS.customHeight),
        customSizeNote: null,
        isSaved: false
      }),
      () => {
        // One regenerate covers both halves: it reads the live palette AND the live geometry
        // sliders off state (see regenerateCurrentSeed); in animation mode the flight takes the
        // reset palette live (syncThreeDColors).
        this.onColorsChanged();
      }
    );
  }

  // The panel's palette (live swatch values) and geometry settings, as one comparable string.
  panelStyleKey() {
    return JSON.stringify([this.liveSwatchValues(), this.state.geometrySettings]);
  }

  // Color-list edit (add/remove/clear/rainbow/reorder) -- syncs the 3D scene (unchanged)
  // and queues the 2D live regenerate above.
  onColorsChanged() {
    this.syncThreeDColors();
    this.queueColorRegen();
  }

  // A swatch's own VALUE changed (jscolor drag/typed edit, via ColorField's onEdit).
  // jscolor edits live in the swatch's uncontrolled input (see updateColors), so
  // state.colors lags the DOM until this runs -- read it only once, inside the debounced
  // callback, the same way syncThreeDColors already does, so frequent input events during
  // a drag don't each trigger a read/setState/regenerate.
  //
  // `committed` is false while the picker is still being dragged (see ColorField). The two
  // halves cost wildly different amounts, so they answer that differently: a scene rebuild is
  // instant, so the flight follows the drag live -- while a still's regenerate is a full
  // studio-resolution render that also disables Generate, so it waits for the release.
  onColorSwatchEdit(committed = true) {
    this.syncThreeDColors();
    if (this.state.animationMode || this.state.isExporting) return;
    if (!committed) return;
    const wasSaved = this.state.isSaved;
    clearTimeout(this.geometryRegenTimer);
    this.geometryRegenTimer = setTimeout(() => {
      const colorFields = document.querySelectorAll('.color');
      const colors = this.state.colors.map((colorObj, index) => ({
        ...colorObj,
        value: colorFields[index] ? colorFields[index].value : colorObj.value
      }));
      this.setState(s => ({
        colors,
        isSaved: false,
        showBranchNotice: s.showBranchNotice || wasSaved
      }), () => this.regenerateCurrentSeed());
    }, 350);
  }

  onDismissBranchNotice() {
    this.setState({ showBranchNotice: false });
  }

  regenerateCurrentSeed() {
    if (!this.mainConfig || this.state.animationMode || this.state.isExporting) return;
    if (this.state.generateDisabled || this.loaderRevealing()) {
      // A build is already in flight (e.g. the previous slider tick's regen), or the last one is
      // still fading in over the loader -- try again
      // shortly instead of dropping the newest slider position on the floor.
      this.geometryRegenTimer = setTimeout(() => this.regenerateCurrentSeed(), 350);
      return;
    }
    this.setState({ isLoading: true, generateDisabled: true, isSaved: false });
    // Same seed, live palette + settings (buildConfig reads the live slider state) -- the
    // "same" piece, reshaped. Colors come from state.colors, not mainConfig.colors, so a
    // pending color edit (see onColorsChanged/onColorSwatchEdit) is picked up here too,
    // not just a pending geometry-slider edit -- the two previously had separate sources
    // of truth and could regenerate against stale palettes.
    // No colours passed, so buildConfig reads the panel itself and, on Auto, keeps a palette
    // this seed rolled.
    const config = this.buildConfig(this.mainConfig.seed, this.props.width, this.props.height);
    this.buildImage(config);
  }

  // The buttons' own click handlers: a person pressing them, as opposed to the many places that
  // call onGenerateButtonClick/onSaveButtonClick in code. Only these are recorded (lib/track.js).
  onGenerateTap = e => {
    track('generate', { surface: this.props.compact ? 'hero' : 'studio' });
    this.onGenerateButtonClick(e);
  };

  // The hero's Shuffle: one piece from settings of its own (render/shuffleDesign.js). Nothing is
  // written to the visitor's settings, so the next Generate is theirs again; in the studio the piece
  // shows its own, like any design that arrives with them (designPanelState).
  onShuffleTap = () => {
    track('generate', { surface: 'hero_shuffle' });
    if (this.state.generateDisabled) return;
    // Before the build below replaces it
    this.shufflePalette = this.mainConfig?.gradientBackgroundConfig?.colors;
    this.setState(s => ({ shuffles: s.shuffles + 1 }));
    this.onGenerateButtonClick(null, shuffleDesign(this.chosen));
  };

  onSaveTap = e => {
    track('save_click', { surface: this.props.compact ? 'hero' : 'studio' });
    this.onSaveButtonClick(e);
  };

  onGenerateButtonClick(e, shuffled = null) {
    const { generateDisabled, animationMode } = this.state;

    // Held until the last artwork has finished fading in over the loader, so every Generate gets a
    // fresh loader and its full beat. The button LOOKS ready from the moment that artwork starts to
    // appear -- it changes with the image, as it always has -- and a click in that half second is
    // remembered and runs the moment the fade is over (releaseLoader), so none is lost (Aaron,
    // 2026-10-10). Held on "Generating" instead, the button came back after the image it belonged
    // to and read as out of sync; ignoring the click instead swallowed half of a quick run of them.
    if (!generateDisabled && !this.isBuilding3D() && this.loaderRevealing()) {
      this.pendingGenerate = { shuffled };
      return;
    }
    if (!generateDisabled && !this.isBuilding3D() && this.state.showingDesign) {
      // New work is made from the visitor's own settings: put the panel back on them first, then
      // generate (Aaron, 2026-11-18: "returning to generate should always go back to your chosen
      // settings"). Unless the visitor has EDITED the panel since the design arrived: then what it
      // shows is their choice, and it becomes their settings (Aaron, 2026-12-12: picked the
      // Chromaforge palette on a loaded design, added a colour, hit Generate, and it went back
      // to Auto). Activating an artwork still never changes them; only an edit does.
      const patch = this.panelEdited() ? { showingDesign: false, designFact: null } : this.chosenPanelState();
      this.designPanel = null;
      this.setState(patch, () => this.onGenerateButtonClick(e, shuffled));
      return;
    }
    if (!generateDisabled && !this.isBuilding3D()) {
      // Before anything below shows the loader -- see restartLoaderBeat
      this.restartLoaderBeat();
      // Clear URL when generating new image
      window.history.pushState({}, '', window.location.pathname);
      // isSaved (React state, below) isn't enough on its own -- this.shareUrl/shareDesignId
      // are plain instance fields, so without this they'd keep pointing at whatever design
      // was last saved/loaded, surviving straight through a brand new, never-saved
      // generation. Confirmed live: this let the share-link box's ref callback (meant only
      // for a design that arrived already-saved via ?id=) fire on stale data the instant the
      // panel reopened, skipping the GSAP fill-in animation entirely -- and made the *next*
      // save's animation look like it was transitioning from a real previous id, when it was
      // actually transitioning from this leftover one.
      this.shareUrl = null;
      this.shareDesignId = null;

      if (animationMode) {
        // A new flight is just a new seed -- built by the preview component, no frame rendering.
        // threeDBuilding holds the button on "Generating" until Animation3DPreview reports the
        // new scene is on screen (onSceneReady). Without it the button never changed and the page
        // simply froze for the build (Aaron, 2026-09-29). Artwork out, loader, artwork in
        // (threeDBuildState), the same as a still.
        this.setState({
          threeDDesign: this.buildThreeDDesign(),
          ...this.threeDBuildState(),
          isSaved: false,
          showBranchNotice: false
        });
      } else {
        this.fadeArtwork({
          duration: DURATION_FAST,
          alpha: 0,
          ease: 'power2.inOut'
        });

        this.setState({
          isLoading: true,
          generateDisabled: true,
          isSaved: false,
          showBranchNotice: false
        });

        const config = shuffled
          ? this.buildConfig(null, this.props.width, this.props.height, shuffled.colors, { geometry: shuffled.geometry })
          : this.buildConfig();
        this.buildImage(config);
      }
    }
  }

  onModeToggle(mode) {
    const { animationMode, isSaved } = this.state;
    // A Generate remembered from the fade-in belonged to the mode being left
    this.pendingGenerate = null;

    if (mode === animationMode) return;

    if (mode) {
      // Switching TO animation — snapshot image mode state
      this.imageModeState = {
        blob: this.blob,
        blobUrl: this.imageBlobUrl,
        config: this.mainConfig,
        isSaved,
        shareUrl: this.shareUrl,
        shareDesignId: this.shareDesignId,
        // What the panel said when this still was left -- see the restore below
        panel: this.panelStyleKey(),
        // ...and, when it was showing a loaded design's settings, those settings, so coming back
        // puts them back rather than restyling the design in the visitor's own
        panelState: this.state.showingDesign
          ? {
              colors: this.state.colors,
              geometrySettings: this.state.geometrySettings,
              showingDesign: true,
              designFact: this.state.designFact,
              designPanel: this.designPanel
            }
          : null
      };

      // Entering animation mode needs no build here -- just a design for the preview to mount.
      this.shareUrl = null;
      this.shareDesignId = null;
      this.fadeArtwork({ duration: DURATION_FAST, alpha: 0, ease: 'power2.inOut' });
      // The panel follows the flight now on screen: a new one is the visitor's own work
      const flight = this.state.threeDDesign || this.buildThreeDDesign();
      this.setState({
        animationMode: true,
        isSaved: false,
        threeDDesign: flight,
        ...this.designPanelState(flight),
        ...this.threeDBuildState()
      });
    } else {
      // What the Image tab falls back to when there is no still to restore (the studio was
      // opened on a shared animation): the flight's own design.
      const fallbackDesign = this.state.threeDDesign ?? null;

      // A Recent tile picked from the Animation tab (onRecentPick): show THAT design rather than
      // the still the Image tab was holding. The stash is dropped unshown -- its url is still the
      // container's background, and showImageUrl releases it once the recalled still replaces it.
      const recall = this.pendingRecall;
      this.pendingRecall = null;
      if (recall) {
        this.imageModeState = null;
        this.setState(
          {
            animationMode: false,
            isSaved: false,
            generateDisabled: false,
            isLoading: false
          },
          () => this.recallRecent(recall)
        );
        return;
      }

      // Restore previous image state if available
      if (this.imageModeState && this.imageModeState.blobUrl) {
        const { blob, blobUrl, config, isSaved: wasSaved, shareUrl, shareDesignId, panel, panelState } =
          this.imageModeState;
        // The palette and geometry sliders are one studio-wide choice: an edit on the Image tab
        // already reaches the waiting flight (syncThreeDColors), and an edit made in Animation has
        // to reach this still the same way, or the Image tab came back on the old palette with the
        // new one lit in the panel (Aaron, 2026-10-19). Restored first, then reshaped in place by
        // the same regenerate a palette change runs.
        // A still that was showing its own (loaded) settings gets them back and is not restyled;
        // the visitor's own still follows the visitor's settings, wherever they were edited.
        let panelPatch = {};
        let restyle;
        if (panelState) {
          const { designPanel, ...rest } = panelState;
          panelPatch = rest;
          this.designPanel = designPanel;
          restyle = false;
          gsap.delayedCall(0.05, () => this.animateColors());
        } else if (this.state.showingDesign) {
          panelPatch = this.chosenPanelState();
          restyle = panel !== JSON.stringify([this.chosen.colors.map(c => String(c).toLowerCase()), this.chosen.geometry]);
        } else {
          restyle = panel !== this.panelStyleKey();
        }
        this.imageModeState = null;
        this.blob = blob;
        this.blobConfig = config;
        this.imageBlobUrl = blobUrl;
        this.mainConfig = config;
        // Published by hand below as the canvas's own, so it is no longer following an adopted one.
        this.adoptedDesign = null;
        this.shareUrl = shareUrl || null;
        this.shareDesignId = shareDesignId || null;
        this.changeGradient(config.gradientBackgroundConfig.colors);
        // This is the one place mainConfig is restored without going through buildConfig, so
        // it is also the one place that has to mirror the design into StudioContext by hand --
        // or every previewUrl-driven surface stays on the flight's design while the canvas shows
        // the restored still. Also bump the build token: the artwork on screen is now this
        // restored blob, so any build still in flight from before the mode switch must not paint
        // over it.
        this.buildToken++;
        this.props.onDesignChange?.(config);
        this.props.onStillShown?.(config);

        // A still about to be reshaped is never shown first (2026-12-11, Aaron: it came back, then
        // changed "a moment later", which read as a glitch): the switch goes straight to the loader
        // and the reshaped still arrives through it, as any change of artwork does.
        const imageContainer = document.querySelector('.image-container');
        if (imageContainer && !restyle) {
          this.showImageUrl(imageContainer, blobUrl);
          gsap.set('.image-container', { alpha: 1, overwrite: 'auto' });
        } else if (imageContainer) gsap.set('.image-container', { alpha: 0, overwrite: 'auto' });

        this.setState({
          ...panelPatch,
          animationMode: false,
          isSaved: restyle ? false : wasSaved || false,
          generateDisabled: false,
          isLoading: false,
        }, () => {
          if (restyle) this.regenerateCurrentSeed();
        });
      } else {
        this.shareUrl = null;
        this.shareDesignId = null;
        // No still to restore -- a studio opened straight onto a shared animation never had
        // one, and the Image tab showed an empty canvas. Show the flight's own design instead,
        // or a fresh one if there is none.
        const hasStill = !!this.mainConfig && !!this.imageBlobUrl;
        this.setState(
          {
            animationMode: false,
            isSaved: false,
            ...(hasStill ? {} : { isLoading: true, generateDisabled: true })
          },
          () => {
            if (hasStill) return;
            if (fallbackDesign?.seed) {
              this.fadeArtwork({ duration: DURATION_FAST, alpha: 0, ease: 'power2.inOut' });
              this.showDesignSettings(fallbackDesign);
              this.buildImage(
                this.buildConfig(
                  fallbackDesign.seed,
                  this.props.width,
                  this.props.height,
                  fallbackDesign.colors || [],
                  fallbackDesign.settings ?? null,
                  !!fallbackDesign.autoPalette
                )
              );
            } else {
              this.setState({ generateDisabled: false }, () => this.onGenerateButtonClick());
            }
          }
        );
      }
    }

    // Pulse the newly active button after React re-renders
    gsap.delayedCall(0.05, () => {
      gsap.fromTo('.panel-tab.active',
        { opacity: 0.3, scale: 0.94 },
        { duration: DURATION_BASE, opacity: 1, scale: 1, ease: 'back.out(1.7)' }
      );
    });
  }

  // Every fade of the artwork goes through here, so the studio panel's glass keeps up with it.
  //
  // iOS Safari caches a snapshot of what sits behind a backdrop-filter and does not refresh it
  // while the content underneath animates, so the frosted panel went on showing artwork that had
  // already faded away. The fix that used to live in setImage animated the panel's blur from 0 and
  // its brightness from 1 back to their CSS values on every reveal -- a per-frame inline write does
  // force the refresh, but it also CHANGED the glass: for half a second the panel showed the
  // artwork behind it sharp, and it only ran on the fade-in, never the fade-out (Aaron: "now you
  // see the artwork in the ui panel for a moment after it's gone. let's try not changing the
  // panel's settings").
  //
  // So the write is kept and the change is not: for exactly as long as the artwork fades, the
  // panel's own blur and brightness are rewritten every frame, alternating by a thousandth of a
  // pixel of blur so each write is a real change the engine has to recomposite, then handed back
  // to the stylesheet. In and out alike.
  fadeArtwork(vars) {
    // overwrite: the newest fade wins. GSAP lets overlapping tweens run side by side by default,
    // so entering Animation within the still's 0.5s fade-in left that fade-in running past the
    // fade-out, and the still sat at full opacity behind the 3D scene for the rest of the visit
    // -- showing through every 3D Generate's fade-out.
    const tween = gsap.to('.image-container', { ...vars, overwrite: 'auto' });
    // Whichever panel is in front of the artwork: the main one is hidden behind any other
    const panel = this.props.compact
      ? null
      : document.querySelector('.controls-settings.controls-visible') || document.querySelector('#controls-main');
    if (!panel) return tween;
    this.backdropRefresh?.kill();
    // The stylesheet's values, read once while nothing inline is set -- never mid-tween, and
    // without clearing an inline value the panel's own open/close transition may be writing.
    if (!this.panelBackdrop && !panel.style.backdropFilter) this.panelBackdrop = this.readBackdropValues(panel);
    if (!this.panelBackdrop) return tween;
    const { blur, brightness } = this.panelBackdrop;
    let flip = false;
    const write = value => {
      panel.style.backdropFilter = value;
      panel.style.webkitBackdropFilter = value;
    };
    this.backdropRefresh = gsap.to({}, {
      duration: (vars.duration ?? 0) + (vars.delay ?? 0),
      onUpdate: () => {
        flip = !flip;
        write(`blur(${blur + (flip ? 0.001 : 0)}px) brightness(${brightness})`);
      },
      onComplete: () => write(''),
      onInterrupt: () => write('')
    });
    return tween;
  }

  readBackdropValues(el) {
    const raw = getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter || '';
    const blur = parseFloat((raw.match(/blur\(([\d.]+)px\)/) || [])[1]) || 6;
    const brightness = parseFloat((raw.match(/brightness\(([\d.]+)\)/) || [])[1]) || 0.95;
    return { blur, brightness };
  }

  onCloseButtonClick(e) {
    // Compact mode (the homepage hero) has its own minimal/expanded toggle below -- this
    // legacy "hide the whole panel, click anywhere to bring it back" interaction would
    // otherwise still fire on background clicks with no visible way to undo it once the
    // compact-mode reopen icon is hidden.
    //
    // Dismissing an OPEN save panel is the one half of this that does belong in compact, and
    // is what the full studio's background click already does first. It carries none of the
    // objection above -- the panel's own Save button reopens it, so there is an obvious way
    // back -- and without it the hero's save panel is the only dismissable surface on the
    // site that a background click does nothing to.
    if (this.props.compact) {
      if (this.state.saveVisible) this.onSettingsCloseButtonClick();
      return;
    }

    const { controlsAreOpen } = this.state;
    this.onSettingsCloseButtonClick();

    if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') {
      if (controlsAreOpen) {
        this.setState({ controlsAreOpen: false });

        gsap.to('#copyright', { duration: DURATION_BASE, alpha: 0.2, scale: 0.9, ease: 'power2.inOut' });
        // The two notices are conditionally rendered, so they're usually absent -- GSAP
        // no-ops on a selector that matches nothing. Left out of this group they simply
        // stayed put at full opacity while every row around them faded.
        gsap.to('.row, .logo, .panel-tabs, .branch-notice, .go-to-studio-btn', { duration: DURATION_FAST, alpha: 0, ease: 'power2.inOut' });
        // the small Generate takes their place once they have gone
        gsap.fromTo('.mini-generate', { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: DURATION_BASE, delay: DURATION_FAST, ease: 'back.out(1.7)', overwrite: true });

        const el = document.querySelector('.controls-inner');
        const { blur: cssBlur, brightness: cssBrightness } = this.readBackdropValues(el);
        const panelOut = { blur: cssBlur, brightness: cssBrightness, bgAlpha: 0.15, shadow: 40, shadowAlpha: 0.4 };
        gsap.to(panelOut, {
          blur: 0, brightness: 1, bgAlpha: 0, shadow: 0, shadowAlpha: 0,
          duration: DURATION_FAST,
          ease: 'power2.inOut',
          onUpdate: () => {
            el.style.backdropFilter = `blur(${panelOut.blur}px) brightness(${panelOut.brightness})`;
            el.style.background = `rgba(0, 0, 0, ${panelOut.bgAlpha})`;
            el.style.boxShadow = `0 4px ${panelOut.shadow}px rgba(0, 0, 0, ${panelOut.shadowAlpha})`;
          },
          onComplete: () => {
            gsap.set('.controls-container', { display: 'none' });
            el.style.backdropFilter = '';
            el.style.background = '';
            el.style.boxShadow = '';
            el.style.removeProperty('--border-opacity');
          }
        });

        // Border exits faster so it doesn't linger after the rest of the panel fades
        const borderOut = { v: 0.75 };
        gsap.to(borderOut, {
          v: 0, duration: 0.1, ease: 'power2.inOut',
          onUpdate: () => { el.style.setProperty('--border-opacity', borderOut.v); }
        });
      } else {
        this.setState({ controlsAreOpen: true });

        gsap.to('#copyright', { duration: 1, alpha: 0.5, scale: 1, ease: 'back.out(1.7)' });
        gsap.to('.mini-generate', { autoAlpha: 0, y: 12, duration: DURATION_FAST, ease: 'power2.inOut', overwrite: true });
        gsap.set('.controls-container', { display: 'flex' });

        const elIn = document.querySelector('.controls-inner');
        const { blur: cssBlurIn, brightness: cssBrightnessIn } = this.readBackdropValues(elIn);
        const panelIn = { blur: 0, brightness: 1, bgAlpha: 0, shadow: 0, shadowAlpha: 0, borderOpacity: 0 };
        gsap.to(panelIn, {
          blur: cssBlurIn, brightness: cssBrightnessIn, bgAlpha: 0.15, shadow: 40, shadowAlpha: 0.4, borderOpacity: 0.75,
          duration: DURATION_BASE,
          ease: 'power2.inOut',
          onUpdate: () => {
            elIn.style.backdropFilter = `blur(${panelIn.blur}px) brightness(${panelIn.brightness})`;
            elIn.style.background = `rgba(0, 0, 0, ${panelIn.bgAlpha})`;
            elIn.style.boxShadow = `0 4px ${panelIn.shadow}px rgba(0, 0, 0, ${panelIn.shadowAlpha})`;
            elIn.style.setProperty('--border-opacity', panelIn.borderOpacity);
          },
          onComplete: () => {
            elIn.style.backdropFilter = '';
            elIn.style.background = '';
            elIn.style.boxShadow = '';
            elIn.style.removeProperty('--border-opacity');
          }
        });

        // .go-to-studio-btn is rendered FIRST in the DOM (see its own comment, above, in
        // the non-compact JSX -- needed so .row:last-child's CSS margin still targets the
        // real last row), which meant a plain combined selector (staggering in DOM order)
        // animated it first, not last. A two-tween timeline fixed the ordering but queued
        // the button a full DURATION_SLOW after the group finished -- the group's own last
        // element doesn't land until (count-1)*stagger into ITS tween, so the button's tween
        // only starting then reads as a separate, delayed second animation instead of one
        // continuous cascade. Passing one explicit element array (button last) to a single
        // fromTo keeps it all one stagger, one duration, same as before this ever needed a
        // fix -- the button just lands in the correct position within it now.
        gsap.fromTo(
          [...gsap.utils.toArray('.row, .logo, .panel-tabs, .branch-notice'), ...gsap.utils.toArray('.go-to-studio-btn')],
          { alpha: 0, y: 42 },
          { duration: DURATION_SLOW, alpha: 1, y: 0, stagger: 0.05, ease: 'back.out(1.7)' }
        );
      }
    }
  }

  onSettingsButtonClick(e) {
    this.stepMainPanelBack();

    gsap.from('#controls-settings', {
      duration: DURATION_FAST,
      alpha: 0,
      scale: 1.2,
      ease: 'back.out(1.7)'
    });

    // The Layers tab's sections start closed every time it opens (Aaron, 2026-12-10); the tab
    // itself is kept
    this.setState({ controlsBlurred: true, openLayer: null, fineTune: {} }, () => this.animateSettingsTab());
  }

  // The main controls while another panel is up: half faded and blurred behind it
  stepMainPanelBack() {
    gsap.to('#controls-main', {
      duration: DURATION_FAST,
      alpha: 0.5,
      scale: 0.9,
      filter: 'blur(3px)',
      ease: 'back.out(1.7)'
    });
  }

  onSettingsCloseButtonClick(e) {
    gsap.to('#controls-main', {
      duration: DURATION_FAST,
      alpha: 0.9,
      scale: 1,
      filter: 'blur(0px)',
      ease: 'back.out(1.7)',
      onComplete: () => {
        this.updateColors();
      }
    });

    this.setState({
      controlsBlurred: false,
      saveVisible: false,
      downloadVisible: false,
      recentVisible: false,
      linkCopied: false,
      linkCopyFailed: false,
      galleryStatus: null,
      galleryError: null
    });
  }

  // ── Recent panel ────────────────────────────────────────────────────────────────────────
  // The studio's recent generations (lib/recentDesigns.js, kept by StudioContext), opened from
  // the clock beside the settings icon. Same entrance as the Download panel: the main controls
  // step back, this pops forward, and its three blocks (the grid, the note, the buttons) fly up
  // the way Download's preview, fields and buttons do.
  //
  // Two things here were built wrong first (Aaron, 2026-10-10: "they animate in and out"). The
  // grid moves as ONE block: flown in tile by tile, twenty pictures arriving separately read as
  // noise. And its blocks are hidden BEFORE the panel is shown: hidden in the setState callback,
  // the grid painted for a frame at full strength from the last time it was open, then dropped
  // and flew in again.
  onRecentButtonClick() {
    if (this.state.isExporting) return;
    const els = gsap.utils.toArray('#controls-recent .recent-grid, #controls-recent .recent-note, #controls-recent .row');
    gsap.set(els, { alpha: 0, y: 20 });
    // Rows start 20px low, which would flash a scrollbar on the scroller for the length of the
    // entrance (see animateSettingsTab)
    const scroller = this.mount?.querySelector('#controls-recent .settings-scroll');
    if (scroller) scroller.style.overflowY = 'hidden';
    this.stepMainPanelBack();
    gsap.from('#controls-recent', { duration: DURATION_FAST, alpha: 0, scale: 1.2, ease: 'back.out(1.7)' });
    this.setState({ recentVisible: true }, () => {
      gsap.to(els, {
        duration: DURATION_BASE,
        alpha: 1,
        y: 0,
        stagger: 0.05,
        ease: 'back.out(1.7)',
        onComplete: () => {
          if (scroller) scroller.style.overflowY = '';
        }
      });
      // Normally every thumbnail is ready by now; this only fills any still missing
      this.fillRecentThumbs();
    });
  }

  recentThumbSize() {
    const width = 256;
    return { width, height: Math.round((width * this.props.height) / this.props.width) };
  }

  // Thumbnails are made BEFORE the panel opens, so a tile never arrives empty and fills in after.
  // A still the canvas just showed gives its own: the full image, scaled down (decoded off the
  // main thread where the browser can), so it is exactly the picture that was on screen and costs
  // no render. Kept for the visit across canvases, so the hero's Generates reach the studio ready.
  async thumbFromBlob(blob, config) {
    if (!blob || !config?.seed) return;
    const key = recentDesignKey(config);
    if (RECENT_THUMBS.has(key)) return;
    const { width, height } = this.recentThumbSize();
    let bitmap;
    try {
      bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
    } catch {
      try {
        bitmap = await createImageBitmap(blob);
      } catch {
        return;
      }
    }
    const url = await this.encodeRecentThumb(bitmap, width, height);
    bitmap.close?.();
    this.storeRecentThumb(key, url);
  }

  // Designs with no image this visit (the list as restored after a reload) are rendered small,
  // one per idle moment, newest first -- or one per frame if the panel is already open.
  async fillRecentThumbs() {
    const job = ++this.recentThumbJob;
    const entries = [...(this.props.recentDesigns || [])].reverse();
    const live = new Set(entries.map(e => recentDesignKey(e.design)));
    // Release thumbnails of designs that have dropped off the end of the list
    RECENT_THUMBS.forEach((url, key) => {
      if (!live.has(key)) {
        URL.revokeObjectURL(url);
        RECENT_THUMBS.delete(key);
      }
    });
    for (const entry of entries) {
      const key = recentDesignKey(entry.design);
      if (RECENT_THUMBS.has(key)) continue;
      await (this.state.recentVisible ? yieldToPaint() : idleMoment());
      if (job !== this.recentThumbJob || this.unmounted) return;
      if (RECENT_THUMBS.has(key)) continue;
      this.storeRecentThumb(key, await this.renderRecentThumb(entry.design));
    }
  }

  // The canvas's own shape, rendered small. Generated 2-3x the size it is drawn at and scaled
  // down, since a direct render this small aliases its finest specks (the same reason
  // renderDesignBlob has a density floor). Counts are size-independent, so it is the same
  // composition the studio shows, only smaller.
  async renderRecentThumb(design) {
    const { width, height } = this.recentThumbSize();
    const scale = isMobileDevice() ? 2 : 3;
    const config = generateArtwork(design.seed, width * scale, height * scale, design.colors, design.settings ?? null);
    await prepareNebula(config);
    const source = renderArtwork(config);
    return this.encodeRecentThumb(source, width, height).finally(() => this.clearElement(source));
  }

  async encodeRecentThumb(source, width, height) {
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/jpeg', 0.85));
    this.clearElement(out);
    return blob ? URL.createObjectURL(blob) : null;
  }

  storeRecentThumb(key, url) {
    if (!url) return;
    if (RECENT_THUMBS.has(key)) {
      URL.revokeObjectURL(url);
      return;
    }
    RECENT_THUMBS.set(key, url);
    // The homepage hero makes one per Generate and never runs fillRecentThumbs (the only other
    // place they are released), so a long session there would keep every one. Nothing outside
    // the list is ever shown, so it never holds more than the list does.
    if (RECENT_THUMBS.size > RECENT_MAX) {
      const live = new Set((this.props.recentDesigns || []).map(e => recentDesignKey(e.design)));
      RECENT_THUMBS.forEach((stale, k) => {
        if (k !== key && !live.has(k)) {
          URL.revokeObjectURL(stale);
          RECENT_THUMBS.delete(k);
        }
      });
    }
    if (!this.unmounted) this.setState(s => ({ recentThumbs: { ...s.recentThumbs, [key]: url } }));
  }

  // The list changed (or the studio just opened on a restored one): fill in anything with no
  // thumbnail once things settle. A fresh Generate's own image has usually supplied it by then.
  // Designs from the mini generators never had a full-size image here, so they are always drawn
  // this way -- which is why it starts soon after the studio opens rather than waiting.
  scheduleRecentThumbs(delay = 1500) {
    if (this.props.compact) return;
    clearTimeout(this.recentThumbTimer);
    this.recentThumbTimer = setTimeout(() => this.fillRecentThumbs(), delay);
  }

  onRecentPick(entry) {
    const { generateDisabled, isExporting, animationMode } = this.state;
    // A pick while a still is still building waits for the next tap, like Generate
    if (generateDisabled || isExporting || this.isBuilding3D() || this.loaderRevealing()) return;
    if (!animationMode && entry.id === this.props.recentDesignId) return;
    if (animationMode) {
      // Recent holds stills, so a pick from the Animation tab goes back to Image and shows it
      // there (onModeToggle builds it in place of the still that tab was holding)
      this.pendingRecall = entry;
      this.onModeToggle(false);
      return;
    }
    this.recallRecent(entry);
  }

  // Bring a recent design back: the same rebuild a gallery load does (loadImageFromUrl), with the
  // same loader handoff as every other new artwork. A saved one comes back saved, share link and
  // gallery name included, so Save can't make a second row of it.
  recallRecent(entry) {
    const { design, savedId, savedTitle } = entry;
    this.shareUrl = savedId ? buildShareUrl(savedId) : null;
    this.shareDesignId = savedId || null;
    this.setState({ isLoading: true, isSaved: !!savedId, showBranchNotice: false, ...this.designPanelState(design) });
    this.fadeArtwork({ duration: DURATION_FAST, alpha: 0, ease: 'power2.inOut' });
    const built = this.buildConfig(design.seed, this.props.width, this.props.height, design.colors, design.settings ?? null, !!design.autoPalette);
    if (savedId) {
      this.namePiece(built, savedTitle);
      this.props.markDesignSaved?.(built, savedId, savedTitle);
    }
    this.buildImage(built);
  }

  // Save from the panel saves what is on screen, through the main Save button's own path (which
  // opens the Save panel in this one's place)
  onRecentSave() {
    if (this.state.animationMode) return;
    this.setState({ recentVisible: false });
    this.onSaveButtonClick();
  }

  // The palette as the swatches show it right now. A swatch edit lives in its uncontrolled jscolor
  // input and reaches state.colors only after onColorSwatchEdit's debounce, so state alone could
  // still hold a palette the visitor has just changed.
  liveSwatchValues() {
    const fields = document.querySelectorAll('.row.colors .color');
    return this.state.colors.map((c, i) => String(fields[i]?.value || c.value || c).toLowerCase());
  }

  onClearColors() {
    // Auto while already on Auto is not a change (Aaron, 2026-10-19: clicking the active palette
    // regenerated the artwork for nothing).
    if (this.state.colors.length === 0) return;
    this.setState({ colors: [] }, () => this.onColorsChanged());
    this.nextColorId = 0;
  }

  // Replace the whole palette with a curated one (render/palettePresets.js, surfaced as the
  // Color tab's PALETTES strip -- this is the old ADD 🌈 button generalised, and Spectrum is
  // that same rainbow).
  //
  // Fresh ids, continuing from nextColorId, so the keys can never collide with the colours
  // being replaced -- otherwise React reuses those ColorField instances and their UNCONTROLLED
  // jscolor inputs keep their old values, leaving only the non-colliding slots actually
  // showing the new palette. That was a real bug in the rainbow button before this.
  //
  // A preset is a discrete choice with no mid-state, so it commits immediately: one full
  // regenerate per click, no debounce, matching every other click-once control in the panel
  // (see SettingsRange for why the continuous ones are the exception, not this).
  onApplyPalette(colors) {
    // The palette already on screen: nothing to apply, so no remount of the swatches and no
    // regenerate of an identical artwork.
    const live = this.liveSwatchValues();
    if (live.length === colors.length && colors.every((hex, i) => hex.toLowerCase() === live[i])) return;
    const base = this.nextColorId;
    this.setState(
      { colors: colors.map((value, i) => ({ id: base + i, value })) },
      () => this.onColorsChanged()
    );
    this.nextColorId = base + colors.length;
    gsap.delayedCall(0.05, () => this.animateColors());
  }

  onAddColorButtonClick(e) {
    let colors = [...this.state.colors];
    colors.push({
      id: this.nextColorId++,
      value: new tinycolor.random().toHexString()
    });
    this.setState({ colors: colors }, () => this.onColorsChanged());

    gsap.delayedCall(0.05, () => {
      this.animateColors();
    });
  }

  onRemoveColorbuttonClick(colorId) {
    // Update all color values from DOM first
    let colorFields = document.querySelectorAll('.color');
    let colors = this.state.colors.map((colorObj, index) => ({
      ...colorObj,
      value: colorFields[index] ? colorFields[index].value : colorObj.value
    }));

    // Filter out the color to remove by ID
    colors = colors.filter(colorObj => colorObj.id !== colorId);

    this.setState({ colors: colors }, () => this.onColorsChanged());
  }

  onReorderColors(draggedColorId, targetColorId) {
    // Update all color values from DOM first by matching data-color-id
    let colors = this.state.colors.map(colorObj => {
      const colorField = document.querySelector(
        `.color-container[data-color-id="${colorObj.id}"] .color`
      );
      return {
        ...colorObj,
        value: colorField ? colorField.value : colorObj.value
      };
    });

    // Find indices
    const draggedIndex = colors.findIndex(c => c.id === draggedColorId);
    const targetIndex = colors.findIndex(c => c.id === targetColorId);

    if (draggedIndex === -1 || targetIndex === -1 || draggedIndex === targetIndex) return;

    // Swap the dragged and target colors so dropping onto a swatch always takes its
    // exact slot. The previous remove-then-insert-before approach always left the
    // target at its own original index when dragging forward (earlier -> later) onto
    // it, which made the LAST swatch look stuck -- there's nothing after it to absorb
    // the displacement, so it could never be "replaced".
    [colors[draggedIndex], colors[targetIndex]] = [colors[targetIndex], colors[draggedIndex]];

    this.setState({ colors: colors }, () => this.onColorsChanged());
  }

  onKeyUp(e) {
    if (e.key === 'Enter' && !this.state.controlsAreOpen) {
      this.onGenerateButtonClick();
    }
  }

  onDirectLinkClick(e) {
    const { isSaved } = this.state;
    if (!isSaved || !this.shareUrl) return;
    this.copyToClipboard(this.shareUrl);
  }

  onCopySuccess() {
    this.setState({ linkCopied: true, linkCopyFailed: false });
    // This was already here, but with no matching .alert element in the JSX below (a
    // rename drifted at some point) -- gsap.fromTo on a selector with zero matches is a
    // silent no-op, so "Copied to clipboard" was just popping in with no animation at all.
    // Also needed the same "wait a tick for React to render" delayedCall already used
    // elsewhere in this file -- querying a class immediately after setState can run before
    // the DOM update it targets actually exists. The span itself has a static opacity-0
    // class below so it's already invisible from React's very first render of it --
    // without that, this 50ms gap meant the text was fully visible first, then this
    // fromTo snapped it to invisible before animating back in (confirmed by sampling
    // computed opacity frame-by-frame: opacity:1 for ~40ms, then a hard cut to 0).
    gsap.delayedCall(0.05, () => {
      gsap.fromTo('.alert', { alpha: 0, y: 10 }, { alpha: 1, y: 0, duration: DURATION_BASE, ease: 'bounce.out' });
    });
  }

  // Neither copy mechanism can succeed without browser/OS cooperation (e.g. the document
  // must be focused) -- when that happens, surface it instead of swallowing it silently, so
  // the user knows to fall back to manually selecting the link text shown right above.
  onCopyFailure() {
    this.setState({ linkCopyFailed: true });
  }

  // navigator.clipboard.writeText silently rejects in some real-world contexts (no document
  // focus, an embedding iframe without clipboard-write permission delegated, non-secure
  // context) -- it was failing "most of the time" with no fallback, just a swallowed
  // console.log. Fall back to the legacy execCommand technique, which copies synchronously
  // via a real text selection rather than the async permission-gated Clipboard API.
  copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => this.onCopySuccess(),
        () => this.copyViaExecCommand(text)
      );
    } else {
      this.copyViaExecCommand(text);
    }
  }

  copyViaExecCommand(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    try {
      if (document.execCommand('copy')) this.onCopySuccess();
      else this.onCopyFailure();
    } catch (err) {
      this.onCopyFailure();
    }
    document.body.removeChild(textarea);
  }

  //


  // ── Layers tab ──────────────────────────────────────────────────────────────────────────
  // Geometry, stars and nebula, one collapsible section each (2026-12-10, Aaron: the stars had
  // outgrown the Geometry tab). One opens at a time; a closed one says what it is set to. Each
  // shows the two or three controls that change the look most, with the rest behind Fine-tune
  // (Aaron: "a lot on mobile"), and a shuffle that re-rolls that layer alone on the same seed.
  layerSeed() {
    return this.state.animationMode ? this.state.threeDDesign?.seed : this.mainConfig?.seed;
  }

  layerSummary(id) {
    const g = this.state.geometrySettings;
    const seed = this.layerSeed();
    const piece = seed ? resolveGeometryStyle(seed, { geometry: g }).geometry : g;
    const still = this.state.animationMode ? null : this.mainConfig;
    if (id === 'geometry') {
      if (still && !still.geometryConfig) return 'None this time';
      const name = GEOMETRY_STYLE_NAMES[piece.style] || 'Random';
      return g.style === 'random' && piece.style !== 'random' ? `Random · ${name}` : name;
    }
    if (id === 'stars') {
      return `${STAR_TYPE_NAMES[piece.starType] || 'Random'} · ${STAR_STYLE_NAMES[piece.starStyle] || 'Random'}`;
    }
    const tier = NEBULA_NAMES[g.nebulaAmount] || (still?.nebulaConfig && NEBULA_NAMES[still.nebulaConfig.tier]);
    // With anything but the plain gas, how it is drawn and where it goes say more than how much
    const drawn = [
      piece.nebulaStyle !== 'photo' && (NEBULA_STYLE_NAMES[piece.nebulaStyle] || 'Random'),
      piece.nebulaShape !== 'cloud' && (NEBULA_SHAPE_NAMES[piece.nebulaShape] || 'Random')
    ].filter(Boolean);
    if (drawn.length && tier !== NEBULA_NAMES.none) return drawn.join(' · ');
    return g.nebulaAmount === 'auto' ? (tier ? `Random · ${tier}` : 'Random') : tier;
  }

  // Opens a section, its rows flying up the way a tab's do, and brings it into view once it has
  // finished unfolding if its end is below the fold.
  toggleLayer(id) {
    const open = this.state.openLayer === id ? null : id;
    this.setState({ openLayer: open }, () => {
      clearTimeout(this.layerScrollTimer);
      if (!open) return;
      const section = this.mount?.querySelector(`[data-layer="${id}"]`);
      const scroller = this.mount?.querySelector('#controls-settings .settings-scroll');
      if (!section || !scroller) return;
      this.flyRows(section.querySelectorAll('.layer-rows > .settings-field, .layer-rows > .layer-fine'));
      this.layerScrollTimer = setTimeout(() => this.revealLayer(section, scroller, section), 440);
    });
  }

  toggleFineTune(id) {
    const open = !this.state.fineTune[id];
    this.setState(
      st => ({ fineTune: { ...st.fineTune, [id]: open } }),
      () => {
        clearTimeout(this.layerScrollTimer);
        if (!open) return;
        const section = this.mount?.querySelector(`[data-layer="${id}"]`);
        const scroller = this.mount?.querySelector('#controls-settings .settings-scroll');
        if (!section || !scroller) return;
        this.flyRows(section.querySelectorAll('.layer-more .settings-field'));
        this.layerScrollTimer = setTimeout(() => this.revealLayer(section, scroller, section.querySelector('.layer-fine')), 440);
      }
    );
  }

  // Scrolls an opened section's rows into view: `anchor` to the top if they don't all fit, but
  // never past the section's last row. Bounded by that row, not by the scroller's extent:
  // iOS Safari reported the list taller than it was after a Fine-tune opened, and pinning the
  // Fine-tune button to the top then left a screen of empty panel under the Nebula's three rows
  // (Aaron, 2026-12-12; Chromium clamped it correctly).
  revealLayer(section, scroller, anchor) {
    const rows = section.querySelectorAll('.disclosure-panel.is-open > .disclosure-inner > section > :not(.disclosure-panel)');
    const last = rows[rows.length - 1];
    if (!anchor || !last) return;
    const v = scroller.getBoundingClientRect();
    const end = last.getBoundingClientRect().bottom - v.bottom + 8;
    if (end <= 1) return;
    scroller.scrollBy({ top: Math.min(anchor.getBoundingClientRect().top - v.top, end), behavior: 'smooth' });
  }

  flyRows(els) {
    if (!els.length) return;
    gsap.fromTo(
      els,
      { alpha: 0, y: 14 },
      { duration: DURATION_BASE, alpha: 1, y: 0, stagger: 0.04, ease: 'back.out(1.7)', overwrite: 'auto' }
    );
  }

  shuffleLayer(id) {
    const r = Math.random;
    const pick = list => list[Math.floor(r() * list.length)];
    const near = (lo, hi, step) => Math.round((lo + r() * (hi - lo)) / step) * step;
    if (id === 'geometry') {
      const pointsMin = 3 + Math.floor(r() * 6);
      const ringsMin = 1 + Math.floor(r() * 4);
      const scaleMin = near(0, 0.6, 0.01);
      this.onGeometrySettingChange({
        style: pick(GEOMETRY_STYLES),
        coherence: near(0, 1, 0.01),
        density: near(0.4, 1, 0.01),
        pointsMin,
        pointsMax: Math.min(12, pointsMin + Math.floor(r() * 5)),
        ringsMin,
        ringsMax: Math.min(6, ringsMin + Math.floor(r() * 3)),
        scaleMin,
        scaleMax: Math.min(1, scaleMin + near(0.1, 0.5, 0.01)),
        // A piece whose coin gave it no geometry would shuffle to nothing
        ...(!this.state.animationMode && !this.state.showingDesign && this.mainConfig && !this.mainConfig.geometryConfig
          ? { chance: 1 }
          : null)
      });
    } else if (id === 'stars') {
      this.onGeometrySettingChange({
        starType: pick(TELESCOPES),
        starStyle: pick(STAR_STYLES),
        starLength: near(1.8, 4.5, 0.1),
        starDetail: near(0.7, 1.8, 0.1),
        starRipple: near(0, 1, 0.05),
        starEffects: near(0.5, 1, 0.05),
        starFade: near(0.4, 0.9, 0.05),
        starRound: r() < 0.3,
        starLinks: r() < 0.4,
        starsOnTop: r() < 0.75
      });
    } else {
      this.onGeometrySettingChange({
        nebulaAmount: pick(NEBULA_AMOUNTS.filter(n => n !== 'none')),
        nebulaLinked: r() < 0.4,
        nebulaFront: r() < 0.5,
        nebulaShape: pick(NEBULA_SHAPES),
        nebulaStyle: pick(NEBULA_STYLES),
        nebulaSize: near(0.6, 1.8, 0.1),
        nebulaEdges: near(-0.6, 0.8, 0.1)
      });
    }
  }

  // One slider row for a setting held as a plain number; `steps` is how many slider steps make 1.
  renderSettingSlider(label, key, min, max, { steps = 100, format = v => `${Math.round(v * 100)}%`, aria = label } = {}) {
    const value = this.state.geometrySettings[key];
    const at = v => Math.round(v * steps);
    return (
      <div className="settings-field">
        <span className="settings-label">
          {label}
          <span className="settings-label-note"> {format(value)}</span>
        </span>
        <SettingsRange
          className="settings-range"
          min={at(min)}
          max={at(max)}
          value={at(value)}
          style={{ '--range-fill': `${((value - min) / (max - min)) * 100}%` }}
          aria-label={aria}
          onDrag={v => this.onGeometrySettingChange({ [key]: v / steps }, false)}
          onCommit={v => this.onGeometrySettingChange({ [key]: v / steps })}
        />
      </div>
    );
  }

  renderSettingToggle(label, key, aria) {
    const on = this.state.geometrySettings[key];
    return (
      <div className="settings-field">
        <span className="settings-label">{label}</span>
        <button
          className={'settings-toggle' + (on ? ' on' : '')}
          onClick={() => this.onGeometrySettingChange({ [key]: !on })}
          aria-label={`${aria || label} ${on ? 'on' : 'off'}`}
        >
          <span className="settings-toggle-thumb" />
        </button>
      </div>
    );
  }

  renderLayers() {
    const { geometrySettings, openLayer, fineTune, animationMode } = this.state;
    const section = (id, name, rows, more) => (
      <LayerSection
        key={id}
        id={id}
        name={name}
        summary={this.layerSummary(id)}
        open={openLayer === id}
        onToggle={() => this.toggleLayer(id)}
        onShuffle={() => this.shuffleLayer(id)}
        more={more}
        moreOpen={!!fineTune[id]}
        onToggleMore={() => this.toggleFineTune(id)}
      >
        {rows}
      </LayerSection>
    );
    const layered = geometrySettings.starType !== 'classic';
    const styleIs = (...list) => list.includes(geometrySettings.starStyle) || geometrySettings.starStyle === 'random';
    const times = v => `${v.toFixed(1)}×`;

    // On = the nebula takes the star field's gradient, so gas and stars read as one; off (the
    // default) = its own gradient plus colour pools (render/nebula.js).
    const matchStars = (
      <div className="settings-field">
        <span className="settings-label">Match star colors</span>
        <button
          className={'settings-toggle' + (geometrySettings.nebulaLinked ? ' on' : '')}
          onClick={() =>
            this.onGeometrySettingChange({ nebulaLinked: !geometrySettings.nebulaLinked })
          }
          aria-label={
            geometrySettings.nebulaLinked
              ? 'Nebula uses the star colors'
              : 'Nebula uses its own colors'
          }
        >
          <span className="settings-toggle-thumb" />
        </button>
      </div>
    );
    const gas = geometrySettings.nebulaAmount !== 'none';
    const nebulaSelect = (label, key, list, names) => (
      <div className="settings-field">
        <span className="settings-label">{label}</span>
        <select
          className="settings-select"
          value={geometrySettings[key]}
          onChange={e => this.onGeometrySettingChange({ [key]: e.target.value })}
          aria-label={`Nebula ${label.toLowerCase()}`}
        >
          {list.map(name => (
            <option key={name} value={name}>
              {names[name]}
            </option>
          ))}
          <option value="random">Random</option>
        </select>
      </div>
    );

    const starsInFront = (
      <div className="settings-field">
        <span className="settings-label">In front</span>
        <button
          className={'settings-toggle' + (geometrySettings.starsOnTop ? ' on' : '')}
          onClick={() =>
            this.onGeometrySettingChange({ starsOnTop: !geometrySettings.starsOnTop })
          }
          aria-label={
            geometrySettings.starsOnTop
              ? 'Stars in front of geometry'
              : 'Stars behind geometry'
          }
        >
          <span className="settings-toggle-thumb" />
        </button>
      </div>
    );

    return (
      <>
        {section(
          'geometry',
          'Geometry',
          <>
            {/* The lattice model's controls (2026-11-20). Each one describes the ring
                lattice directly and none changes another's meaning -- see
                GenerateGeometricShape.buildLattice. Sides, Shapes and Symmetry reuse the
                classic keys (pointsMin/Max, density, coherence); Rings and Scale are new.
                A classic design shown here is converted to the lattice model by the first
                edit to one of these (onGeometrySettingChange). */}
            <div className="settings-field">
              <span className="settings-label">Style</span>
              {/* Lattice: shapes from the ring lattice. Mosaic, Flower and Golden: a triangle
                  grid, Flower of Life petals and a golden spiral (GenerateGeometricShape's
                  build* methods), where Sides and Rings mean nothing and read "—". Random
                  picks one of the four per design, from its seed (resolveGeometryStyle);
                  Sides and Rings keep their values there, since they apply whenever it
                  lands on Lattice. */}
              <select
                className="settings-select"
                value={geometrySettings.style}
                onChange={e => this.onGeometrySettingChange({ style: e.target.value })}
                aria-label="Geometry style"
              >
                <option value="lattice">Lattice</option>
                <option value="mosaic">Mosaic</option>
                <option value="flower">Flower</option>
                <option value="golden">Golden</option>
                <option value="random">Random</option>
              </select>
            </div>
            <div className="settings-field">
              <span className="settings-label">
                Symmetry
                <span className="settings-label-note">
                  {' '}{`${Math.round(geometrySettings.coherence * 100)}%`}
                </span>
              </span>
              <SettingsRange
                className="settings-range"
                min="0"
                max="100"
                value={Math.round(geometrySettings.coherence * 100)}
                style={{ '--range-fill': `${Math.round(((geometrySettings.coherence * 100 - 0) / 100) * 100)}%` }}
                aria-label="Geometry symmetry"
                onDrag={v => this.onGeometrySettingChange({ coherence: v / 100 }, false)}
                onCommit={v => this.onGeometrySettingChange({ coherence: v / 100 })}
              />
            </div>
            <div className="settings-field">
              <span className="settings-label">
                Shapes
                <span className="settings-label-note">
                  {' '}{`${Math.round(geometrySettings.density * 100)}%`}
                </span>
              </span>
              <SettingsRange
                className="settings-range"
                min="10"
                max="100"
                value={Math.round(geometrySettings.density * 100)}
                style={{ '--range-fill': `${Math.round(((geometrySettings.density * 100 - 10) / 90) * 100)}%` }}
                aria-label="Geometry shapes"
                onDrag={v => this.onGeometrySettingChange({ density: v / 100 }, false)}
                onCommit={v => this.onGeometrySettingChange({ density: v / 100 })}
              />
            </div>
          </>,
          <>
            <div className="settings-field">
              <span className="settings-label">
                Chance
                <span className="settings-label-note">
                  {' '}
                  {this.state.showingDesign
                    ? '—'
                    : geometrySettings.chance <= 0
                    ? 'never'
                    : geometrySettings.chance >= 1
                      ? 'always'
                      : `${Math.round(geometrySettings.chance * 100)}%`}
                </span>
              </span>
              <SettingsRange
                className="settings-range"
                min="0"
                max="100"
                value={Math.round(geometrySettings.chance * 100)}
                style={{ '--range-fill': `${Math.round(geometrySettings.chance * 100)}%` }}
                aria-label="Geometry chance"
                onDrag={v => this.onGeometrySettingChange({ chance: v / 100 }, false)}
                onCommit={v => this.onGeometrySettingChange({ chance: v / 100 })}
              />
            </div>
            <div className="settings-field">
              <span className="settings-label">
                Sides
                <span className="settings-label-note">
                  {' '}
                  {geometrySettings.style !== 'lattice' && geometrySettings.style !== 'random'
                    ? '—'
                    : geometrySettings.pointsMin === geometrySettings.pointsMax
                    ? geometrySettings.pointsMin
                    : `${geometrySettings.pointsMin}–${geometrySettings.pointsMax}`}
                </span>
              </span>
              {/* Two stacked native ranges; only the thumbs take pointer events (see
                  components.css), so each thumb drags independently over the shared
                  track. Min and max may meet (pinning the value) but never cross. Whichever
                  thumb was grabbed last stays on top, so repeated touches in the same spot
                  keep reaching it once the two overlap. */}
              <div
                className="settings-range-dual"
                style={{
                  '--range-min': `${((geometrySettings.pointsMin - 3) / 9) * 100}%`,
                  '--range-max': `${((geometrySettings.pointsMax - 3) / 9) * 100}%`
                }}
              >
                <SettingsRange
                  min="3"
                  max="12"
                  value={geometrySettings.pointsMin}
                  aria-label="Minimum sides"
                  style={
                    this.state.pointsActiveThumb
                      ? this.state.pointsActiveThumb === 'min'
                        ? { zIndex: 4 }
                        : undefined
                      : geometrySettings.pointsMin > 7
                        ? { zIndex: 4 }
                        : undefined
                  }
                  onPointerDown={() => this.setState({ pointsActiveThumb: 'min' })}
                  onDrag={v =>
                    this.onGeometrySettingChange(
                      { pointsMin: Math.min(v, geometrySettings.pointsMax) },
                      false
                    )
                  }
                  onCommit={v =>
                    this.onGeometrySettingChange({
                      pointsMin: Math.min(v, geometrySettings.pointsMax)
                    })
                  }
                />
                <SettingsRange
                  min="3"
                  max="12"
                  value={geometrySettings.pointsMax}
                  aria-label="Maximum sides"
                  style={this.state.pointsActiveThumb === 'max' ? { zIndex: 4 } : undefined}
                  onPointerDown={() => this.setState({ pointsActiveThumb: 'max' })}
                  onDrag={v =>
                    this.onGeometrySettingChange(
                      { pointsMax: Math.max(v, geometrySettings.pointsMin) },
                      false
                    )
                  }
                  onCommit={v =>
                    this.onGeometrySettingChange({
                      pointsMax: Math.max(v, geometrySettings.pointsMin)
                    })
                  }
                />
              </div>
            </div>
            <div className="settings-field">
              <span className="settings-label">
                Rings
                <span className="settings-label-note">
                  {' '}
                  {geometrySettings.style !== 'lattice' && geometrySettings.style !== 'random'
                    ? '—'
                    : geometrySettings.ringsMin === geometrySettings.ringsMax
                    ? geometrySettings.ringsMin
                    : `${geometrySettings.ringsMin}–${geometrySettings.ringsMax}`}
                </span>
              </span>
              {/* Two stacked native ranges; only the thumbs take pointer events (see
                  components.css), so each thumb drags independently over the shared
                  track. Min and max may meet (pinning the value) but never cross. Whichever
                  thumb was grabbed last stays on top, so repeated touches in the same spot
                  keep reaching it once the two overlap. */}
              <div
                className="settings-range-dual"
                style={{
                  '--range-min': `${((geometrySettings.ringsMin - 1) / 5) * 100}%`,
                  '--range-max': `${((geometrySettings.ringsMax - 1) / 5) * 100}%`
                }}
              >
                <SettingsRange
                  min="1"
                  max="6"
                  value={geometrySettings.ringsMin}
                  aria-label="Minimum rings"
                  style={
                    this.state.ringsActiveThumb
                      ? this.state.ringsActiveThumb === 'min'
                        ? { zIndex: 4 }
                        : undefined
                      : geometrySettings.ringsMin > 3
                        ? { zIndex: 4 }
                        : undefined
                  }
                  onPointerDown={() => this.setState({ ringsActiveThumb: 'min' })}
                  onDrag={v =>
                    this.onGeometrySettingChange(
                      { ringsMin: Math.min(v, geometrySettings.ringsMax) },
                      false
                    )
                  }
                  onCommit={v =>
                    this.onGeometrySettingChange({
                      ringsMin: Math.min(v, geometrySettings.ringsMax)
                    })
                  }
                />
                <SettingsRange
                  min="1"
                  max="6"
                  value={geometrySettings.ringsMax}
                  aria-label="Maximum rings"
                  style={this.state.ringsActiveThumb === 'max' ? { zIndex: 4 } : undefined}
                  onPointerDown={() => this.setState({ ringsActiveThumb: 'max' })}
                  onDrag={v =>
                    this.onGeometrySettingChange(
                      { ringsMax: Math.max(v, geometrySettings.ringsMin) },
                      false
                    )
                  }
                  onCommit={v =>
                    this.onGeometrySettingChange({
                      ringsMax: Math.max(v, geometrySettings.ringsMin)
                    })
                  }
                />
              </div>
            </div>
            <div className="settings-field">
              <span className="settings-label">
                Scale
                <span className="settings-label-note">
                  {' '}
                  {Math.round(geometrySettings.scaleMin * 100) === Math.round(geometrySettings.scaleMax * 100)
                    ? `${Math.round(geometrySettings.scaleMin * 100)}%`
                    : `${Math.round(geometrySettings.scaleMin * 100)}–${Math.round(geometrySettings.scaleMax * 100)}%`}
                </span>
              </span>
              {/* A range like Sides and Rings: each design draws its own size from it,
                  weighted toward the top (GenerateGeometricShape.buildLattice). */}
              <div
                className="settings-range-dual"
                style={{
                  '--range-min': `${Math.round(geometrySettings.scaleMin * 100)}%`,
                  '--range-max': `${Math.round(geometrySettings.scaleMax * 100)}%`
                }}
              >
                <SettingsRange
                  min="0"
                  max="100"
                  value={Math.round(geometrySettings.scaleMin * 100)}
                  aria-label="Minimum scale"
                  style={
                    this.state.scaleActiveThumb
                      ? this.state.scaleActiveThumb === 'min'
                        ? { zIndex: 4 }
                        : undefined
                      : geometrySettings.scaleMin > 0.5
                        ? { zIndex: 4 }
                        : undefined
                  }
                  onPointerDown={() => this.setState({ scaleActiveThumb: 'min' })}
                  onDrag={v =>
                    this.onGeometrySettingChange({ scaleMin: Math.min(v / 100, geometrySettings.scaleMax) }, false)
                  }
                  onCommit={v =>
                    this.onGeometrySettingChange({ scaleMin: Math.min(v / 100, geometrySettings.scaleMax) })
                  }
                />
                <SettingsRange
                  min="0"
                  max="100"
                  value={Math.round(geometrySettings.scaleMax * 100)}
                  aria-label="Maximum scale"
                  style={this.state.scaleActiveThumb === 'max' ? { zIndex: 4 } : undefined}
                  onPointerDown={() => this.setState({ scaleActiveThumb: 'max' })}
                  onDrag={v =>
                    this.onGeometrySettingChange({ scaleMax: Math.max(v / 100, geometrySettings.scaleMin) }, false)
                  }
                  onCommit={v =>
                    this.onGeometrySettingChange({ scaleMax: Math.max(v / 100, geometrySettings.scaleMin) })
                  }
                />
              </div>
            </div>
          </>
        )}
        {section(
          'stars',
          'Stars',
          <>
            <div className="settings-field">
              <span className="settings-label">Type</span>
              <select
                className="settings-select"
                value={geometrySettings.starType}
                onChange={e => this.onGeometrySettingChange({ starType: e.target.value })}
                aria-label="Star type"
              >
                {TELESCOPES.map(t => (
                  <option key={t} value={t}>
                    {STAR_TYPE_NAMES[t]}
                  </option>
                ))}
                <option value="random">Random</option>
              </select>
            </div>
            {layered && (
              <div className="settings-field">
                <span className="settings-label">Style</span>
                <select
                  className="settings-select"
                  value={geometrySettings.starStyle}
                  onChange={e => this.onGeometrySettingChange({ starStyle: e.target.value })}
                  aria-label="Star style"
                >
                  {STAR_STYLES.map(name => (
                    <option key={name} value={name}>
                      {STAR_STYLE_NAMES[name]}
                    </option>
                  ))}
                  <option value="random">Random</option>
                </select>
              </div>
            )}
            {layered ? this.renderSettingToggle('Constellations', 'starLinks', 'Constellation lines') : starsInFront}
          </>,
          layered && (
            <>
              {starsInFront}
              {this.renderSettingSlider('Spikes', 'starLength', 1.3, 5, { steps: 10, format: times, aria: 'Star spike length' })}
              {this.renderSettingSlider('Detail', 'starDetail', 0.5, 2.5, { steps: 10, format: times, aria: 'How soon stars show detail' })}
              {styleIs('photo', 'pixel') && this.renderSettingSlider('Ripple', 'starRipple', 0, 1, { aria: 'Star spike ripple' })}
              {this.renderSettingSlider('Effects', 'starEffects', 0.1, 1, { aria: 'Star effects strength' })}
              {this.renderSettingSlider('Fade out', 'starFade', 0, 1, { aria: 'How far star effects fade' })}
              {styleIs('photo') && geometrySettings.starType !== 'hubble' && this.renderSettingToggle('Round halo', 'starRound', 'Round star halo')}
              {geometrySettings.starLinks && this.renderSettingSlider('Lines', 'starLines', 0.05, 0.6, { aria: 'Constellation line strength' })}
            </>
          )
        )}
        {section(
          'nebula',
          'Nebula',
          <>
            <div className="settings-field">
              <span className="settings-label">Amount</span>
              <select
                className="settings-select"
                value={geometrySettings.nebulaAmount}
                onChange={e => this.onGeometrySettingChange({ nebulaAmount: e.target.value })}
                aria-label="Nebula amount"
              >
                <option value="auto">Random</option>
                {NEBULA_AMOUNTS.map(name => (
                  <option key={name} value={name}>
                    {NEBULA_NAMES[name]}
                  </option>
                ))}
              </select>
            </div>
            {gas && (
              <>
                {nebulaSelect('Style', 'nebulaStyle', NEBULA_STYLES, NEBULA_STYLE_NAMES)}
                {nebulaSelect('Shape', 'nebulaShape', NEBULA_SHAPES, NEBULA_SHAPE_NAMES)}
                {this.renderSettingToggle('In front', 'nebulaFront', 'Nebula in front of geometry')}
              </>
            )}
          </>,
          gas && (
            <>
              {matchStars}
              {this.renderSettingSlider('Size', 'nebulaSize', 0.5, 2, { steps: 10, format: times, aria: 'Nebula size' })}
              {this.renderSettingSlider('Edges', 'nebulaEdges', -1, 1, {
                format: v => (v ? `${v < 0 ? 'Soft' : 'Sharp'} ${Math.round(Math.abs(v) * 100)}%` : 'Normal'),
                aria: 'Nebula edges, soft to sharp'
              })}
            </>
          )
        )}
      </>
    );
  }

  // The Download panel: a sibling of the Save and Settings panels, built from the same parts
  // (.controls-settings glass, .settings-field rows, .settings-select, the BACK rail).
  renderDownloadPanel() {
    const {
      animationMode,
      downloadVisible,
      imageRatio,
      imageSize,
      imageFormat,
      customWidthInput,
      customHeightInput,
      customSizeNote,
      exportAspect,
      exportFps,
      exportSize,
      isExporting,
      exportProgress,
      imageDownloading,
      downloadDone,
      downloadPreview,
      downloadPreviewLeaving,
      downloadPreviewBusy,
      downloadSvgDims
    } = this.state;
    const mobile = isMobileDevice();
    const vector = !animationMode && imageFormat === 'svg';
    // Nothing to put in an SVG: the panel says so and Download stays off.
    const noGeometry = vector && !this.mainConfig?.geometryConfig;
    // The Format note fades in once with its final words, and keeps them while it fades out.
    const svgNote = !vector
      ? null
      : noGeometry
        ? 'no geometry layer'
        : downloadSvgDims && `geometry only, ${downloadSvgDims.width} \u00d7 ${downloadSvgDims.height}`;
    if (svgNote) this.lastSvgNote = svgNote;
    const previewLayer = (layer, leaving) => {
      const cls =
        'download-preview-layer' +
        (leaving ? ' is-leaving' : downloadPreviewBusy ? ' is-busy' : '') +
        (layer.kind === 'vector' ? ' is-transparent' : '');
      return layer.kind === 'empty' ? (
        <span key={layer.id} className={cls + ' download-preview-empty'}>
          This design has no geometry layer
        </span>
      ) : (
        <img key={layer.id} src={layer.url} alt="" className={cls} />
      );
    };
    const busy = isExporting || imageDownloading;
    const blocked = busy || noGeometry;
    const dims = animationMode ? this.downloadVideoDims() : this.downloadImageDims();
    const dimsLabel = `${dims.width} \u00d7 ${dims.height}`;
    const custom = !animationMode && imageRatio === 'custom';
    const limit = mobile ? LIMITS.mobile : LIMITS.desktop;
    const onCustomKey = e => {
      if (e.key === 'Enter') e.currentTarget.blur();
    };

    return (
      <div
        id="controls-download"
        className={
          'controls-inner controls-settings absolute z-[1] flex min-w-[400px] flex-col justify-center rounded-2xl bg-black/15 p-8 opacity-90 shadow-[0_4px_40px_rgba(0,0,0,0.4)]' +
          (downloadVisible ? ' controls-visible' : '')
        }
        role="dialog"
        aria-label={animationMode ? 'Download video' : 'Download image'}
      >
        <h6 className="m-0 mb-4 font-display text-xl font-bold text-neutral-50">
          {animationMode ? 'Download video' : 'Download image'}
        </h6>

        <div className="settings-scroll">
          {/* A fixed-height stage so switching between a wide and a tall ratio never moves
              the rows below it. The preview keeps its own shape inside it. */}
          <div className="download-preview" aria-hidden="true">
            {/* One keyed list, so a layer that starts leaving keeps its element and fades from
                where it is instead of remounting. */}
            {[
              downloadPreviewLeaving && previewLayer(downloadPreviewLeaving, true),
              downloadPreview && previewLayer(downloadPreview, false)
            ]}
          </div>

          {animationMode ? (
            <>
              <div className="settings-field">
                <span className="settings-label">Ratio</span>
                <select
                  className="settings-select"
                  value={exportAspect}
                  onChange={e => this.setState({ exportAspect: e.target.value })}
                  aria-label="Video aspect ratio"
                >
                  {Object.keys(RATIOS).map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              {/* Phones always encode 1080p (see videoDims), so there is nothing to pick. */}
              {!mobile && (
                <div className="settings-field">
                  <span className="settings-label">
                    Size <span className="settings-label-note">{dimsLabel}</span>
                  </span>
                  <select
                    className="settings-select"
                    value={exportSize}
                    onChange={e => this.setState({ exportSize: e.target.value })}
                    aria-label="Video size"
                  >
                    {Object.keys(VIDEO_SIZES).map(k => (
                      <option key={k} value={k}>{SIZE_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="settings-field">
                <span className="settings-label">
                  Frame rate
                  {mobile && <span className="settings-label-note"> {dimsLabel}</span>}
                </span>
                <select
                  className="settings-select"
                  value={exportFps}
                  onChange={e => this.setState({ exportFps: Number(e.target.value) })}
                  aria-label="Video frame rate"
                >
                  {ANIM_LIMIT.fps.map(fps => (
                    <option key={fps} value={fps}>{fps} fps</option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              {/* An SVG is framed by its geometry and the figure is the same at every ratio
                  (lib/downloadOptions' GEOMETRY_SVG_ARTWORK), so neither choice applies: the
                  rows fold away (applyRasterRows). */}
              <div ref={this.setRasterRows} className="download-raster-rows">
              <div className="settings-field">
                <span className="settings-label">Ratio</span>
                <select
                  className="settings-select"
                  value={imageRatio}
                  onChange={e => this.setState({ imageRatio: e.target.value, customSizeNote: null })}
                  aria-label="Image aspect ratio"
                >
                  {Object.keys(RATIOS).map(r => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
              </div>
              {custom ? (
                <div className="settings-field">
                  <span className="settings-label">
                    Size
                    <span className="settings-label-note">
                      {' '}
                      {customSizeNote || `up to ${Math.round(limit.pixels / 1e5) / 10} MP`}
                    </span>
                  </span>
                  <div className="settings-selects download-custom">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={32}
                      max={limit.maxSide}
                      className="settings-select settings-number"
                      value={customWidthInput}
                      onChange={e => this.setState({ customWidthInput: e.target.value })}
                      onBlur={() => this.commitCustomSize()}
                      onKeyDown={onCustomKey}
                      aria-label="Width in pixels"
                    />
                    <span className="download-times" aria-hidden="true">{'\u00d7'}</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={32}
                      max={limit.maxSide}
                      className="settings-select settings-number"
                      value={customHeightInput}
                      onChange={e => this.setState({ customHeightInput: e.target.value })}
                      onBlur={() => this.commitCustomSize()}
                      onKeyDown={onCustomKey}
                      aria-label="Height in pixels"
                    />
                  </div>
                </div>
              ) : (
                <div className="settings-field">
                  <span className="settings-label">
                    Size <span className="settings-label-note">{dimsLabel}</span>
                  </span>
                  <select
                    className="settings-select"
                    value={imageSizesFor(mobile).includes(imageSize) ? imageSize : '4k'}
                    onChange={e => this.setState({ imageSize: e.target.value })}
                    aria-label="Image size"
                  >
                    {imageSizesFor(mobile).map(k => (
                      <option key={k} value={k}>{SIZE_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
              )}
              </div>
              <div className="settings-field">
                <span className="settings-label">
                  Format
                  <span className={'settings-label-note download-format-note' + (svgNote ? ' is-shown' : '')}>
                    {this.lastSvgNote ? ` ${this.lastSvgNote}` : ''}
                  </span>
                </span>
                <select
                  className="settings-select"
                  value={imageFormat}
                  onChange={e => this.setState({ imageFormat: e.target.value })}
                  aria-label="Image format"
                >
                  <option value="jpg">JPG</option>
                  <option value="png">PNG</option>
                  <option value="svg">SVG</option>
                </select>
              </div>
            </>
          )}

          {animationMode && (
            <div className={'animation-progress download-progress' + (isExporting ? ' is-active' : '')}>
              <div className="animation-progress-bar" style={{ width: `${isExporting ? exportProgress : 0}%` }} />
            </div>
          )}
        </div>

        <div className="row">
          <button onClick={this.onSettingsCloseButtonClick.bind(this)} className="button-small">
            BACK
          </button>
          <button
            onClick={this.onDownloadConfirm.bind(this)}
            className="button-small"
            disabled={blocked}
            style={blocked ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
          >
            {busy ? 'Preparing...' : downloadDone ? 'Downloaded' : 'Download'}
          </button>
        </div>
      </div>
    );
  }

  // The Recent panel, built from the Download panel's parts: newest first, the design on screen
  // ringed, saved ones marked. Tiles take the canvas's own shape.
  renderRecentPanel() {
    const { recentVisible, recentThumbs, animationMode, isSaving, isSaved } = this.state;
    const entries = this.props.recentDesigns || [];
    const currentId = animationMode ? null : this.props.recentDesignId;
    const aspect = `${this.props.width} / ${this.props.height}`;
    return (
      <div
        id="controls-recent"
        className={
          'controls-inner controls-settings absolute z-[1] flex min-w-[400px] flex-col justify-center rounded-2xl bg-black/15 p-8 opacity-90 shadow-[0_4px_40px_rgba(0,0,0,0.4)]' +
          (recentVisible ? ' controls-visible' : '')
        }
        role="dialog"
        aria-label="Recent designs"
      >
        <h6 className="m-0 mb-4 font-display text-xl font-bold text-neutral-50">Recent</h6>
        <div className="settings-scroll">
          {entries.length > 0 && (
            <div className="recent-grid">
              {[...entries].reverse().map(entry => {
                const key = recentDesignKey(entry.design);
                const thumb = recentThumbs[key];
                const isCurrent = entry.id === currentId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={'recent-tile' + (isCurrent ? ' is-current' : '')}
                    style={{ aspectRatio: aspect }}
                    onClick={() => this.onRecentPick(entry)}
                    aria-current={isCurrent || undefined}
                    aria-label={(isCurrent ? 'On screen' : 'Bring back this design') + (entry.savedId ? ', saved' : '')}
                  >
                    {thumb && <img src={thumb} alt="" onLoad={e => e.currentTarget.classList.add('is-loaded')} />}
                    {isCurrent && <span className="recent-chip">On screen</span>}
                    {entry.savedId && <span className="recent-chip is-saved">Saved</span>}
                  </button>
                );
              })}
            </div>
          )}
          <p className="recent-note">
            {entries.length > 0
              ? 'Kept on this device: the newest 9. Save one to keep it in your gallery.'
              : 'Designs you generate will show up here.'}
          </p>
        </div>
        <div className="row">
          <button onClick={this.onSettingsCloseButtonClick.bind(this)} className="button-small">
            BACK
          </button>
          <button
            onClick={this.onRecentSave.bind(this)}
            className="button-small"
            disabled={animationMode || isSaving}
            style={animationMode ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
          >
            {isSaving ? 'Saving' : isSaved ? 'Saved' : 'Save'}
          </button>
        </div>
      </div>
    );
  }

  render() {
    const {
      isLoading,
      isSaving,
      isSaved,
      controlsAreOpen,
      generateDisabled,
      controlsBlurred,
      colors,
      saveVisible,
      linkCopied,
      linkCopyFailed,
      animationMode,
      isExporting,
      exportProgress,
      cycleDuration,
      animationPaused,
      threeDDesign,
      speedRamp,
      logoMark,
      exportAspect,
      exportFps,
      settingsTab,
      geometrySettings,
      galleryStatus,
      galleryError,
      confirmResetOpen,
      heroPhase,
    } = this.state;

    // The hero's entrance (utils/heroIntro.js), as one helper the compact branch reads.
    // A part belongs to a phase; before that phase opens it is held unpainted and untabbable,
    // from the moment it opens it carries its animation and its delay, and once the whole
    // sequence is over the classes come off. The comparison is ordered rather than an equality
    // check because a phase, once open, stays open -- the dot grid must not be un-revealed the
    // instant the artwork arrives and moves the hero into its next phase.
    // The default is the site's shared entrance, so the hero speaks the same motion language
    // as every other route rather than being the one page that slides while the rest resolve.
    // Only the CHARACTER changed here; every beat and delay in heroIntro.js is untouched.
    //
    // The FLAT variant, not .intro-item, and that is a correctness requirement rather than a
    // preference: every control in this panel already draws with a `filter` -- the buttons
    // their drop shadow, the shirt preview its own, "Go to studio" its three-layer glow --
    // and an entrance that animates `filter` replaces that declaration for its whole run, so
    // the shadow is simply absent while the button arrives and snaps in the moment the
    // animation ends. It looks exactly like the backdrop-filter bug this hero already had
    // once, and is unrelated to it: an element's own filter does not break its own
    // backdrop-filter (measured). See tailwind.css.
    const heroBeat = (phase, delay, base, anim = 'intro-item-flat') => {
      if (heroPhase === 'off') return { className: base };
      if (HERO_PHASE_ORDER[heroPhase] < HERO_PHASE_ORDER[phase]) {
        return { className: base + ' hero-hold' };
      }
      return { className: base + ' hero-intro ' + anim, style: heroIntroStyle(delay) };
    };

    // Save needs its beat as a value rather than a spread -- it already carries a style of
    // its own, and the two have to merge.
    const saveBeat = heroBeat('reveal', HERO_REVEAL.save, 'button-small');

    // `user` now comes from the auth provider via props (StudioPage), not local state.
    const user = this.props.user;
    const compact = !!this.props.compact;
    const returnTo = this.props.returnTo ?? { path: '/', label: 'Back to home' };

    return (
      <div
        // bg-ink-900 (not the page's neutral bg-ink-950) so the loading/generating state
        // (before the canvas paints over it) reads as its own distinct surface -- both here
        // (the compact homepage hero, nested inside Hero.jsx's section) and standalone at
        // /studio (StudioPage renders this with no wrapping section of its own to carry a
        // background), so it belongs on this root rather than duplicated per-wrapper.
        // `absolute` when compact, `fixed` only standalone. Both fill the same box -- the
        // hero section is `relative`, so absolute positioning fills it directly, while
        // /studio has no wrapping section and needs the viewport. Compact used to be fixed
        // too, reaching this section via Hero.jsx's `contain: layout` (an ancestor with
        // layout containment becomes the containing block for fixed descendants). That is a
        // real behaviour, but it made the hero a compositor-managed fixed layer during
        // DOCUMENT scrolling, which iOS Safari does not keep in lockstep with the visual
        // scroll -- the hero's contents visibly jerked up and down as you scrolled (reported
        // 2026-08-11, right after scrolling moved to the document; it did not happen while
        // HomePage scrolled its own div, where that fast path never applied). Absolute
        // positioning is a plain in-flow-relative box with no such path. Don't put `fixed`
        // back on the compact branch.
        className={`display-canvas ${compact ? 'absolute' : 'fixed'} left-0 top-0 flex h-full w-full items-center justify-center overflow-hidden bg-ink-900`}
        ref={mount => {
          this.mount = mount;
        }}
      >
        {/* Studio loader. A box that flashed behind the panel here was blamed on the hexagon and
            it was briefly swapped for the hero's dot ripple -- but the cause was the panel's
            blur-from-zero reveal tween, confirmed by putting the hexagon back once that tween was
            gone (see fadeArtwork). */}
        {this.loaderShown() ? <HexagonLoader /> : ''}
        {!compact && (
          <div
            className="controls-open absolute right-[25px] top-[25px] z-10 flex h-[3.5em] w-[3.5em] cursor-pointer items-center justify-center opacity-0 mix-blend-hard-light transition-all duration-[var(--duration-base)] ease-[ease] [-webkit-tap-highlight-color:transparent]"
            onClick={this.onCloseButtonClick.bind(this)}
          >
            <CloseButton isOpen={controlsAreOpen} />
          </div>
        )}
        <div
          className="image-container absolute left-0 top-0 z-0 h-full w-full bg-cover bg-center bg-no-repeat opacity-0"
          onClick={this.onCloseButtonClick.bind(this)}
        ></div>
        {/* The preview freezes while encoding (paused || isExporting) -- a second live WebGL
            scene competing with the exporter for the GPU is wasted work; the user's own pause
            state is untouched and playback resumes when the export ends. */}
        {animationMode && threeDDesign && (
          <Animation3DPreview
            design={threeDDesign}
            cycleDuration={cycleDuration}
            onClick={this.onCloseButtonClick.bind(this)}
            paused={animationPaused || isExporting}
            speedRamp={speedRamp}
            logoMark={this.logoMarkConfig()}
            revealAt={this.state.threeDRevealAt}
            onSceneReady={() => {
              // A paused preview stays paused through the old scene's fade-out and plays once the
              // new one takes over -- clearing the pause when the build STARTED resumed the old
              // scene for the length of its fade (Aaron, 2026-10-01). Only builds that put a new
              // scene in front set threeDBuilding, so a slider change while paused stays paused.
              if (this.state.threeDBuilding) this.setState({ threeDBuilding: false, animationPaused: false });
            }}
            onSceneRevealed={() => this.releaseLoader('3d')}
            onInitError={err => {
              // No animation to show, so the studio goes back to the still. Only a refused WebGL
              // context is blamed on WebGL: every other failure (a scene that would not build, a
              // code file that would not load) used to say the same, which sent Aaron looking at
              // his browser for what was a stale tab (2026-12-08, utils/staleChunk.js).
              alert(
                err?.webglUnavailable
                  ? 'Animations need WebGL, which is unavailable in this browser.'
                  : "We couldn't load the animation. Reloading the page should fix it."
              );
              this.setState({ threeDBuilding: false, loaderHeld: null }, () => this.onModeToggle(false));
            }}
          />
        )}
        {animationMode && threeDDesign && (
          <button
            className="animation-pause absolute left-[25px] top-[25px] z-10 flex h-[3.5em] w-[3.5em] cursor-pointer items-center justify-center border-none bg-transparent p-0 mix-blend-hard-light transition-all duration-[var(--duration-base)] ease-[ease] [-webkit-tap-highlight-color:transparent]"
            onClick={e => { e.stopPropagation(); this.setState({ animationPaused: !animationPaused }); }}
            aria-label={animationPaused ? 'Play' : 'Pause'}
          >
            <PlayPauseButton paused={animationPaused} />
          </button>
        )}
        <div className="controls-container absolute left-0 top-0 z-[5] flex h-full w-full items-center justify-center bg-transparent">
          {controlsAreOpen ? (
            <div
              className="controls-background-click absolute left-0 top-0 z-0 h-full w-full"
              onClick={this.onCloseButtonClick.bind(this)}
            ></div>
          ) : (
            ''
          )}
          {compact ? (
            // Homepage hero: a fixed, minimal state -- no glass backing at all (see
            // .controls-compact in components.css): a live 3D shirt preview of the design
            // on the left, the (smaller) Generate/Save stack on the right, all floating
            // directly over the artwork. Image/Animation, Download, and Settings only
            // exist on the full standalone studio (compact=false, see the other branch /
            // pages/StudioPage.jsx's `compact` prop).
            <div
              id="controls-main"
              className={
                'controls-inner controls-compact absolute z-[1] flex flex-col items-center' +
                (controlsBlurred ? ' controls-blurred' : '')
              }
            >
              {/* The hero's entrance (utils/heroIntro.js). The dot grid and its ripple are the
                  WAIT phase -- during the first render they are the only thing on screen, and
                  they fade without sliding because they are an ambient field behind the
                  controls rather than an object arriving in it. Everything else belongs to the
                  REVEAL phase and is held until the artwork paints, so the hero assembles onto
                  the piece instead of waiting around on a black page for it.
                  The panel itself is never animated: with the glass backing gone it has no
                  visible surface of its own, so fading it would only stack a second opacity on
                  top of its children's. */}
              <div {...heroBeat('wait', HERO_WAIT.grid, 'dot-grid', 'animate-hero-fade-in')} aria-hidden />
              {/* Always mounted, driven by `active`: rings keep coming for as long as the hero
                  is loading, however long that is, and the last ones run out to the edge
                  instead of being cut off by an unmount. See DotRipple. */}
              <DotRipple active={isLoading} onBeat={this.onHeroRippleBeat} introDelay={heroPhase === 'wait' ? HERO_WAIT.grid : null} />
              <div className="hero-compact-row relative flex flex-row items-center gap-4">
                <TshirtPreview
                  size={190}
                  hits={this.state.shirtHits}
                  waiting={isLoading}
                  revealDelay={heroPhase === 'off' ? null : HERO_REVEAL.shirt}
                  revealed={heroPhase === 'reveal' || heroPhase === 'off'}
                  onShopClick={() => {
                    track('shop_click', { from: 'hero_shirt' });
                    this.props.onNavigate?.('/shop');
                  }}
                />
                <div className="flex w-[220px] flex-col gap-2.5">
                  {/* The entrance rides each BUTTON, never its .row wrapper. Save carries
                      backdrop-filter, and an ancestor at opacity < 1 becomes a backdrop root:
                      through the whole fade the blur would have nothing to sample, so the
                      button rendered as a flat dark slab and then snapped to frosted the
                      instant the animation ended (Aaron, 2026-09-08: "the drop shadows just
                      appear rather than animate in with the buttons"). An element's OWN
                      opacity does not do that -- the same fix MobileNav's mini-generator
                      needed, and the same reason the rule is worth keeping. */}
                  {/* Save is an icon, so the hero stays two rows tall, which matters on short
                      phones where the Scroll cue measures the space under it (Aaron, 2026-11-15).
                      Generate has the top row to itself (2026-11-18), as one split button:
                      Shuffle is the section at its right end (2026-12-10). The entrance rides the
                      pair, which has no backdrop-filter to break. */}
                  <div className="row">
                    <div {...heroBeat('reveal', HERO_REVEAL.generate, 'hero-split')}>
                      <button
                        onClick={this.onGenerateTap}
                        className={'button-large' + (generateDisabled ? ' disabled' : ' enabled')}
                      >
                        <ScrambleText text={generateDisabled ? 'Generating' : 'Generate'} />
                      </button>
                      <button
                        onClick={this.onShuffleTap}
                        className={'hero-shuffle' + (generateDisabled ? ' disabled' : '')}
                        aria-label="Shuffle"
                        title="Shuffle: something different"
                      >
                        <svg key={this.state.shuffles} className={this.state.shuffles ? 'is-spinning' : undefined} viewBox="0 0 24 24" width="20" height="20" strokeLinecap="round" aria-hidden="true">
                          <path d="M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5.5 5.5" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div className="row hero-print-row">
                    {/* Save first, Print it after it (2026-12-11, Aaron): the icon at the row's
                        left end, under Generate's label rather than under Shuffle. */}
                    <button
                      onClick={this.onSaveTap}
                      className={saveBeat.className + ' hero-save-icon' + (isSaved ? ' is-saved' : '') + (isSaving ? ' is-saving' : '')}
                      style={saveBeat.style}
                      aria-label={isSaving ? 'Saving' : isSaved ? 'Saved' : 'Save'}
                      title={isSaving ? 'Saving' : isSaved ? 'Saved' : 'Save'}
                    >
                      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                        <path d="M6 3h12v18l-6-4-6 4Z" />
                      </svg>
                    </button>
                    {/* The whole shop, not one product: a link to the tee alone read as
                        "the tee is all you can buy" (Aaron). Every product page opens on the
                        current design, carried by StudioContext like the shirt's own link.
                        Not .button-small's palette border: see changeGradient. */}
                    <button
                      onClick={() => {
                        track('shop_click', { from: 'hero_print' });
                        this.props.onNavigate?.('/shop');
                      }}
                      {...heroBeat('reveal', HERO_REVEAL.wear, 'button-small button-wear')}
                    >
                      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                        <path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a4 4 0 0 1-8 0Z" />
                      </svg>
                      Print it
                    </button>
                  </div>
                  <button
                    onClick={() => this.props.onNavigate?.('/studio', { state: { from: '/' } })}
                    {...heroBeat('reveal', HERO_REVEAL.studioLink, 'go-to-studio-btn')}
                  >
                    Go to studio <ArrowIcon />
                  </button>
                </div>
                <ShuffleBurst
                  press={this.state.shuffles}
                  palette={this.shufflePalette}
                  onImpact={() => this.setState(s => ({ shirtHits: s.shirtHits + 1 }))}
                />
              </div>
            </div>
          ) : (
            <div
              id="controls-main"
              className={
                'controls-inner absolute z-[1] flex min-w-[400px] flex-col justify-center rounded-2xl bg-black/15 p-8 opacity-90 shadow-[0_4px_40px_rgba(0,0,0,0.4)]' +
                (controlsBlurred ? ' controls-blurred' : '')
              }
            >
              {/* Rendered first (not after the last row) so that row stays .row:last-child
                  for the CSS-driven top-margin gap -- this button is position: absolute and
                  out of flow, so its DOM position doesn't affect visible layout. */}
              <button
                onClick={() => this.props.onNavigate?.(returnTo.path)}
                className="go-to-studio-btn"
              >
                <ArrowIcon direction="left" /> {returnTo.label}
              </button>
              <div className="panel-tabs">
                <button
                  className={'panel-tab' + (!animationMode ? ' active' : '')}
                  onClick={() => this.onModeToggle(false)}
                >
                  Image
                </button>
                <button
                  className={'panel-tab' + (animationMode ? ' active' : '')}
                  onClick={() => this.onModeToggle(true)}
                >
                  Animation
                </button>
                <span
                  className="panel-tabs-indicator"
                  style={{ transform: animationMode ? 'translateX(100%)' : 'translateX(0%)' }}
                />
              </div>
              <div className="row">
                <button
                  onClick={this.onGenerateTap}
                  className={'button-large' + (generateDisabled || this.isBuilding3D() ? ' disabled' : ' enabled')}
                >
                  <ScrambleText
                    text={
                      this.isBuilding3D() || generateDisabled ? 'Generating' : 'Generate'
                    }
                  />
                </button>
              </div>
              {/* The three blocks that come and go in this column all animate their own
                  height in and out (renderCollapse / .panel-collapse) rather than mounting
                  at full height and shoving the rows below them in one frame. Their real
                  conditions live in syncPanelCollapses, since a block has to outlive its own
                  condition by the length of its exit. */}
              {this.renderCollapse(
                'animationProgress',
                <div className="animation-progress">
                  <div
                    className="animation-progress-bar"
                    style={{
                      width: `${exportProgress}%`
                    }}
                  />
                </div>
              )}
              {this.renderCollapse(
                'branchNotice',
                <div className="branch-notice">
                  <span>Editing creates a new design — your saved version is{'\u00a0'}unchanged.</span>
                  <button
                    onClick={this.onDismissBranchNotice.bind(this)}
                    aria-label="Dismiss"
                    className="branch-notice-dismiss"
                  >
                    ×
                  </button>
                </div>
              )}
              <div className="row">
                <button
                  onClick={this.onSaveTap}
                  className="button-small"
                >
                  {isSaving ? 'Saving' : [isSaved ? 'Saved' : 'Save']}
                </button>
                <button
                  onClick={this.onDownloadButtonClick.bind(this)}
                  className="button-small"
                  disabled={
                    isExporting ||
                    (animationMode && !threeDDesign)
                  }
                  style={
                    isExporting ||
                    (animationMode && !threeDDesign)
                      ? { opacity: 0.4, cursor: 'not-allowed' }
                      : {}
                  }
                >
                  {/* One verb for both (2026-10-01): it used to read Download for a still
                      and Export MP4 for an animation, for the same action. "Preparing" while
                      the MP4 encodes -- nothing has downloaded yet at that point. */}
                  {isExporting ? 'Preparing...' : animationMode ? 'Download MP4' : 'Download'}
                </button>
              </div>
              <div className="row">
                {/* Plain clickable h1, not a <button> -- .controls-inner .row button has its
                    own hover treatment (uppercase, fixed height, glow shadow, lift) meant for
                    Generate/Save/Settings, which looked wrong applied to the wordmark. */}
                <StudioWordmark onNavigate={this.props.onNavigate} />
                <div className="panel-icons">
                  <button
                    onClick={this.onRecentButtonClick.bind(this)}
                    className="button-icon"
                    aria-label="Recent designs"
                  >
                    <RecentButton />
                  </button>
                  <button onClick={this.onSettingsButtonClick.bind(this)} className="button-icon">
                    <SettingsButton />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div
            id="controls-settings"
            className={
              'controls-inner controls-settings absolute z-[1] flex min-w-[400px] flex-col justify-center rounded-2xl bg-black/15 p-8 opacity-90 shadow-[0_4px_40px_rgba(0,0,0,0.4)]' +
              (controlsBlurred ? ' controls-visible' : '')
            }
          >
            <div className="settings-tabs">
              <button
                className={'settings-tab-btn' + (settingsTab === 'color' ? ' active' : '')}
                onClick={() => this.setState({ settingsTab: 'color' }, () => this.animateSettingsTab())}
              >
                Color
              </button>
              <button
                className={'settings-tab-btn' + (settingsTab === 'layers' ? ' active' : '')}
                onClick={() => this.setState({ settingsTab: 'layers' }, () => this.animateSettingsTab())}
              >
                Layers
              </button>
              <button
                className={'settings-tab-btn' + (settingsTab === 'video' ? ' active' : '')}
                onClick={() => this.setState({ settingsTab: 'video' }, () => this.animateSettingsTab())}
              >
                {/* "Animation", matching the main panel's Image / Animation tabs (2026-10-19).
                    The state key stays 'video'. */}
                Animation
              </button>
            </div>

            {/* Only the tab BODY scrolls. The tab strip above and the BACK row below stay put
                as fixed rails, which is the whole point: the panel is centred, so before this
                every pixel the screen lost took one off the tabs AND one off BACK at the same
                time -- and nothing in the chain could scroll (the panel was overflow: visible,
                .display-canvas is overflow: hidden, the document has no scroll height), so
                anything past the edge was unreachable rather than merely off-screen. Measured
                at 375x451 the tab strip cleared the top edge completely, stranding you on
                whichever tab you happened to open.

                A wrapper rather than `overflow` on the panel itself, because the panel is
                `justify-center`: a centred flex container that overflows pushes content past
                BOTH edges and scrollTop cannot go negative, so the top would have stayed
                unreachable even with a scrollbar. */}
            <div className="settings-scroll">
            {settingsTab === 'color' && (
              <>
                <div className="row colors">
                  {colors.map(colorObj => (
                    <ColorField
                      color={colorObj.value || colorObj}
                      key={colorObj.id}
                      colorId={colorObj.id}
                      callback={this.onRemoveColorbuttonClick.bind(this)}
                      onReorder={this.onReorderColors.bind(this)}
                      onEdit={committed => this.onColorSwatchEdit(committed)}
                    />
                  ))}
                  {colors.length < 6 ? (
                    <button onClick={this.onAddColorButtonClick.bind(this)} className="button-small">
                      ADD COLOR <AddColorButton />
                    </button>
                  ) : (
                    ''
                  )}
                </div>
                {/* The old full-width CLEAR button is the strip's first chip now, "Auto"
                    (2026-10-19, Aaron: it felt odd sitting between things). Emptying the palette
                    was never really a delete -- it is the mode where the generator picks its
                    own colours, i.e. one more palette to choose -- and as a chip it says so,
                    stops reading as destructive, and gives the tab back ~70px of height. */}
                <PalettePicker
                  colors={colors.map(c => c.value)}
                  onApply={c => this.onApplyPalette(c)}
                  onAuto={this.onClearColors.bind(this)}
                />
                {/* The finish (render/finish.js), the last pass over the piece, built from its
                    own palette. Random picks per design, from its seed, like Style; the note then
                    says what this piece got. A design saved before finishes existed keeps the
                    finish its old overlay roll gives it ('legacy', shown as "As saved"). */}
                <div className="settings-field">
                  <span className="settings-label">
                    Finish
                    <span className="settings-label-note"> {this.finishNote(geometrySettings.finish)}</span>
                  </span>
                  <select
                    className="settings-select"
                    value={geometrySettings.finish}
                    onChange={e => this.onGeometrySettingChange({ finish: e.target.value })}
                    aria-label="Finish"
                  >
                    {geometrySettings.finish === 'legacy' && (
                      <option value="legacy" hidden>
                        As saved
                      </option>
                    )}
                    <option value="none">None</option>
                    {FINISHES.map(kind => (
                      <option key={kind} value={kind}>
                        {FINISH_NAMES[kind]}
                      </option>
                    ))}
                    <option value="random">Random</option>
                  </select>
                </div>
              </>
            )}

            {settingsTab === 'layers' && this.renderLayers()}

            {settingsTab === 'video' && (
              <>
                {/* No note on the toggles in this tab (Speed ramp, Logo), matching Geometry's rule
                    that a toggle already IS its value; their one-line explanations live in hover
                    hints (2026-10-19). Notes in this panel are value readouts, and the stepper
                    shows its value in place. Duration applies live (the flight rebuilds
                    instantly). */}
                {/* Duration then Speed Ramp: how long a loop runs, then how that time is
                    paced. Both are timing, so they sit together at the end of the
                    scene group -- and the ramp reads as a modifier of the duration above
                    it rather than something unrelated wedged between the frame counts. */}
                <div className="settings-field">
                  <span className="settings-label">Duration</span>
                  <div className="settings-stepper">
                    <button onClick={() => this.setState({ cycleDuration: Math.max(5, cycleDuration - 1) })}>−</button>
                    <span>{cycleDuration}s</span>
                    <button onClick={() => this.setState({ cycleDuration: Math.min(ANIM_LIMIT.duration, cycleDuration + 1) })}>+</button>
                  </div>
                </div>
                {/* Playback-time warp only (see the speedRamp state comment) -- frame
                    content is untouched, so this applies live in both modes with no
                    "regenerate to apply" notice. */}
                <div className="settings-field" title="Ease in and out of each loop">
                  <span className="settings-label">Speed Ramp</span>
                  <button
                    className={'settings-toggle' + (speedRamp ? ' on' : '')}
                    onClick={() => this.setState({ speedRamp: !speedRamp })}
                    aria-label={speedRamp ? 'Speed ramp on' : 'Speed ramp off'}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>
                {/* Playback/export only, exactly like Speed Ramp, and not saved with the design
                    either -- the mark is derived from the seed, so there is nothing to persist.
                    In the SCENE group rather than the export group below, because the preview
                    draws it -- it is not something only the file gets. */}
                <div className="settings-field" title="The design's logo mark flies through the loop seam">
                  <span className="settings-label">Logo</span>
                  <button
                    className={'settings-toggle' + (logoMark ? ' on' : '')}
                    onClick={() => this.setState({ logoMark: !logoMark })}
                    aria-label={logoMark ? 'Logo on' : 'Logo off'}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>
                {/* The download ratio and frame rate used to be a row here. They moved into the
                    Download panel (2026-10-01) with the rest of the file's choices: they change
                    nothing on screen, only the file, and this tab is the tallest in the panel. */}
              </>
            )}
            </div>


            {/* Two .button-small halves rather than one full-width .button-medium: BACK
                never needed the whole rail, and the 48.5% pair is the split the Color tab's
                swatch grid already uses, so this needs no new width rule. RESET sits
                left, destructive-left, and carries .button-danger
                so it can't be mistaken for BACK at a glance.

                This row is a fixed rail OUTSIDE .settings-scroll, which is why the reset
                lives here and not per-tab: it costs no scroller height (the scarce axis --
                the 2D Video tab already needs 584px against an iPhone's ~636) and is
                reachable from whichever tab you happen to be on. */}
            <div className="row">
              <button
                onClick={() => this.setState({ confirmResetOpen: true })}
                className="button-small button-danger"
                // Mid-export the encoder is reading these settings frame by frame; the 3D
                // toggle already refuses for the same reason.
                disabled={isExporting}
                style={isExporting ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
              >
                RESET
              </button>
              <button
                onClick={this.onSettingsCloseButtonClick.bind(this)}
                className="button-small"
              >
                BACK
              </button>
            </div>
          </div>

          <div
            id="controls-save"
            className={
              'controls-inner controls-settings absolute z-[1] flex min-w-[400px] flex-col justify-center rounded-2xl bg-black/15 p-8 opacity-90 shadow-[0_4px_40px_rgba(0,0,0,0.4)]' +
              (saveVisible ? ' controls-visible' : '')
            }
          >
            {/* Confirmation message -- plain text on the glass, no nested gradient box. */}
            <div className="mb-6">
              {user ? (
                <>
                  {/* 'saving' and 'saved' are one continuous, animated transition (the same
                      session's save completing) -- they share this wrapper so the taller
                      "saved" content's height is reserved from the very first 'saving' frame
                      instead of appearing only once galleryStatus flips, which is what used
                      to force a height change (a container that changes height to fit new
                      content it's swapping in isn't itself smoothly animatable -- opacity is,
                      so the fix is to never need the container to resize at all). Every
                      attempt at timing/easing a height tween across that swap (measuring
                      before/after, then after the real async save) kept leaving some residual
                      pop/clip; not needing one is more robust than continuing to chase it.
                      The OTHER static case below (a design that was already saved when
                      loaded -- isSaved true, galleryStatus never leaves null this session) is
                      a completely separate, non-transitioning display and doesn't need this. */}
                  {(galleryStatus === 'saving' || galleryStatus === 'saved') ? (
                    <div className="relative">
                      {/* Height reserver: the FINAL saved content, in-flow but invisible, so
                          the panel's height is fixed to the (taller) saved copy from the very
                          first 'saving' frame -- the animated overlay below types in place
                          over it and the container never resizes. Same no-resize philosophy
                          as before; only the transition mechanism changed (TextPlugin type-
                          through + a popped-in check, in place of the old crossfade between
                          two separate blocks). */}
                      <div className="pointer-events-none opacity-0" aria-hidden="true">
                        <h6 className="m-0 font-display text-xl font-bold text-neutral-50">
                          Saved to your gallery
                        </h6>
                        <p className="mt-2 text-sm leading-snug text-white/60">
                          {animationMode
                            ? 'Your animation is in your gallery — view it any time.'
                            : 'Your design is in your gallery — view it any time or put it on a product.'}
                        </p>
                      </div>
                      {/* Animated overlay. The title span and subtitle both render their
                          'saving' text statically (never keyed to galleryStatus) so React
                          won't overwrite the text GSAP types onto them once 'saved' lands --
                          same trick as the .share-link-id box. saveToGallery drives the
                          TextPlugin type-through + the check's draw/pop-in. */}
                      <div className="absolute inset-0">
                        <h6 className="m-0 inline-flex items-center gap-2 font-display text-xl font-bold text-neutral-50">
                          <span className="gallery-status-title">Saving…</span>
                          <svg
                            className="gallery-saved-check text-[#a6e000]"
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            fill="none"
                            aria-hidden="true"
                            style={{ opacity: 0 }}
                          >
                            <path
                              d="M4 12.5 L10 18 L20 6"
                              stroke="currentColor"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </h6>
                        <p className="gallery-status-sub mt-2 text-sm leading-snug text-white/60">
                          Adding it to your gallery…
                        </p>
                      </div>
                    </div>
                  ) : (
                    <h6 className="m-0 inline-flex items-center gap-2 font-display text-xl font-bold text-neutral-50">
                      {galleryError && 'Save failed'}
                      {!galleryStatus && !galleryError && (
                        <>
                          Saved to your gallery
                          <svg
                            className="text-[#a6e000]"
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d="M4 12.5 L10 18 L20 6"
                              stroke="currentColor"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </>
                      )}
                    </h6>
                  )}
                  {galleryError && <p className="mt-2 text-sm text-red-300">{galleryError}</p>}
                </>
              ) : (
                <>
                  <h6 className="m-0 font-display text-xl font-bold text-neutral-50">
                    Save your design
                  </h6>
                  <p className="mt-2 text-sm leading-snug text-white/60">
                    Sign in to save this to your gallery, or use Download to keep a copy —
                    share links only exist for saved designs.
                  </p>
                </>
              )}
            </div>

            {/* Primary actions. Explicit gap -- .row's justify-content: space-between alone
                left these touching once both buttons' content filled most of the panel width. */}
            <div className="row gap-3">
              {user ? (
                <button onClick={() => this.props.onNavigate?.('/gallery')} className="button-medium">
                  Gallery
                </button>
              ) : (
                <button onClick={() => this.props.onNavigate?.('/account')} className="button-medium">
                  Sign in
                </button>
              )}
              {/* Animations aren't printable -- the merch pipeline expects a flat
                  { seed, colors } design, not a frames array (same reason the Gallery hides
                  its own "Print this" action for kind === 'animation'). Sending someone to
                  /shop right after saving an animation would land them on a picker that
                  correctly excludes the thing they just saved, which reads as broken rather
                  than intentional. */}
              {!animationMode && (
                <button onClick={() => this.props.onNavigate?.('/shop')} className="button-medium">
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <ShirtIcon size={14} /> Shop
                  </span>
                </button>
              )}
            </div>

            {/* Share link -- shown as soon as a save is in flight (galleryStatus === 'saving')
                or already exists (isSaved && this.shareUrl), never for a signed-out/unsaved
                design (saveToGallery no-ops before ever setting galleryStatus there -- see
                that method). The url prefix (origin + pathname + "?id=") is static and always
                visible the moment the box appears; the id itself -- and therefore the ability
                to actually copy a working link, since onDirectLinkClick checks this.shareUrl
                -- only exists once the real database row does. For a design that arrived
                already-saved (loaded via ?id=) that's instant (the ref callback below sets it
                directly, no animation, since nothing is "completing" this session). For a
                fresh save, it's typed onto the end of the already-visible prefix via GSAP's
                TextPlugin once saveToGallery's row comes back (see that method) -- the same
                text-reveal mechanism ProductPage.jsx's mockup status narration uses -- rather
                than the whole box popping in only once everything is ready. */}
            {(galleryStatus === 'saving' || (isSaved && this.shareUrl)) && (
              <div className="mt-4">
                <div
                  onClick={this.onDirectLinkClick.bind(this)}
                  style={{
                    cursor: this.shareUrl ? 'pointer' : 'default',
                    opacity: this.shareUrl ? 1 : 0.5,
                    transition: 'opacity 0.2s ease-out',
                    padding: '10px',
                    background: 'rgba(0,0,0,0.25)',
                    borderRadius: '4px',
                    maxHeight: '100px',
                    overflow: 'auto',
                    wordBreak: 'break-all',
                    fontSize: '12px',
                    color: 'white'
                  }}
                >
                  {getShareUrlPrefix()}
                  {/* Deliberately no text child here -- same reason as ProductPage.jsx's
                      ScrambleText: TextPlugin needs the DOM's current textContent to still
                      be there when the tween starts, and rendering the id here would let
                      React commit it first, making the tween a same-to-same no-op. First
                      mount always sets *something* directly (never left empty): the real id
                      if one already exists (a design loaded via ?id=, no animation needed),
                      otherwise the placeholder -- which saveToGallery's GSAP call then
                      always has to animate away from, on every save, not just some. */}
                  <span
                    className="share-link-id"
                    ref={el => {
                      if (el && !el.textContent) {
                        el.textContent = this.shareUrl ? this.shareDesignId : SHARE_LINK_ID_PLACEHOLDER;
                      }
                    }}
                  />
                </div>
                {linkCopied && (
                  <span className="alert mt-1.5 inline-flex items-center text-xs font-bold text-[#a6e000] opacity-0">
                    ✓ Copied to clipboard
                  </span>
                )}
                {linkCopyFailed && (
                  <p className="mt-1.5 text-xs text-white/50">
                    Couldn't copy automatically — select the text above and copy it manually.
                  </p>
                )}
              </div>
            )}

            <div className="row">
              <button
                onClick={this.onSettingsCloseButtonClick.bind(this)}
                className="button-medium"
              >
                BACK
              </button>
            </div>
          </div>

          {!compact && this.renderDownloadPanel()}
          {!compact && this.renderRecentPanel()}
        </div>
        {/* Homepage hero (compact) gets its copyright notice from the site's SiteFooter
            instead -- this tiny in-canvas notice is only needed on the standalone /studio
            page, which has no footer of its own. */}
        {!compact && <Copyright />}
        {/* A small Generate for when the whole UI is put away (2026-12-11, Aaron; a pill at the
            bottom centre, chosen over a round button there and one in the corner) */}
        {!compact && (
          <div className="mini-generate" style={{ opacity: 0, visibility: 'hidden' }}>
            {/* The Generate button, small: its gradient (changeGradient), its lift and shine, and its
                Generating state, so it is as alive as the big one */}
            <button
              type="button"
              className={'mini-generate-button' + (generateDisabled || this.isBuilding3D() ? ' disabled' : '')}
              onClick={e => {
                e.stopPropagation();
                if (!(generateDisabled || this.isBuilding3D())) this.onGenerateTap(e);
              }}
              aria-label="Generate"
            >
              <ScrambleText text={generateDisabled || this.isBuilding3D() ? 'Generating' : 'Generate'} />
            </button>
          </div>
        )}

        {/* Reuses the app's shared destructive-confirmation dialog rather than a bespoke
            inline two-step, so this reads like the gallery's delete. Rendered at the root of
            the canvas: it is fixed/inset-0, and the settings panel it is launched from sits
            at z-[1]. */}
        <ConfirmDialog
          open={confirmResetOpen}
          title="Reset studio settings?"
          message="Your palette, geometry sliders, video and download settings all go back to their defaults, on this browser. Saved designs are not affected."
          confirmLabel="Reset to defaults"
          onConfirm={this.resetStudioSettings.bind(this)}
          onCancel={() => this.setState({ confirmResetOpen: false })}
        />
      </div>
    );
  }
}
