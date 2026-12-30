// Studio settings remembered in localStorage across visits: the palette + geometry sliders
// (a design's own identity fields, minus the seed) and the Video tab's playback/export
// settings. Deliberately NOT the seed -- every visit still opens on fresh artwork, it just
// arrives in the colours and geometry style the user last chose.
//
// Two keys rather than one, because the two halves are written by different owners at
// different moments (StudioContext mirrors the active design; DisplayCanvas owns the Video
// tab's own state) and a single key would need a read-modify-write from both, where the
// later writer silently drops the other's changes.
//
// Everything here is best-effort in both directions: a browser with storage disabled, a
// quota error, or a hand-edited/stale entry must degrade to "no saved settings", never to a
// thrown error or -- worse -- a corrupt value reaching the renderer. Hence the explicit
// per-field validation below instead of trusting the parsed JSON's shape: these values flow
// into generateArtwork and, for colours, all the way to ctx.addColorStop, which is exactly
// the kind of "browsers are lenient until one isn't" surface that has bitten this project
// before (see GenerateLargeRadialField's alpha-as-a-string).
import {
  DEFAULT_GEOMETRY_SETTINGS,
  STUDIO_DEFAULT_GEOMETRY_CHANCE,
  STUDIO_DEFAULT_GEOMETRY_MODEL,
  STUDIO_DEFAULT_GEOMETRY_OUTER_RING,
  STUDIO_DEFAULT_GEOMETRY_BLOOM,
  STUDIO_DEFAULT_PETALS,
  STUDIO_DEFAULT_MOSAIC,
  STUDIO_DEFAULT_LAY,
  STUDIO_DEFAULT_GEOMETRY_SPREAD,
  STUDIO_DEFAULT_GEOMETRY_STARS_ON_TOP,
  STUDIO_DEFAULT_GEOMETRY_STYLE,
  STUDIO_DEFAULT_GEOMETRY_FINISH,
  STUDIO_DEFAULT_STAR_TYPE,
  STUDIO_DEFAULT_SYMMETRY,
  STUDIO_DEFAULT_SYMMETRY_MODE,
  SYMMETRY_MODES,
  FINISHES,
  NEBULA_AMOUNTS,
  getGeometrySettings
} from '../render/designSettings';
import { TELESCOPES, STAR_STYLES } from '../render/starLayers';
import { NEBULA_SHAPES } from '../render/nebulaShapes';
import { NEBULA_STYLES } from '../render/nebulaStyles';

const DESIGN_KEY = 'cf-studio:design';
const VIDEO_KEY = 'cf-studio:video';
// The Download panel's still-image choices. Its own key for the same reason as the split
// above: only DisplayCanvas writes it, but on a different change than the video settings.
const IMAGE_KEY = 'cf-studio:image';
// Bumped only if a stored shape changes meaning. A mismatch is discarded, not migrated --
// these are conveniences, and re-picking a palette costs the user seconds.
const VERSION = 1;

// The swatch panel's own ceiling (see DisplayCanvas's ADD COLOR button).
const MAX_COLORS = 6;
// What the app itself writes: tinycolor's toHexString and the rainbow presets are all
// '#rrggbb', and jscolor writes the same into its input. 3- and 8-digit forms are accepted
// so a hand-set or future shorthand value still loads; anything else is dropped rather than
// normalised, so what comes back out is always exactly what went in.
const HEX = /^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{4}$|^#[0-9a-fA-F]{6}$|^#[0-9a-fA-F]{8}$/;

function readKey(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeKey(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify({ v: VERSION, ...value }));
  } catch {
    /* storage unavailable or full -- remembering settings is never worth an error */
  }
}

// Requires an actual number rather than coercing, because JSON.parse only ever yields
// numbers, strings, booleans, null, arrays and objects -- and coercion maps null, '' and []
// to a perfectly finite 0, which would silently read a corrupt entry as "the minimum" instead
// of falling back to the default. A genuinely stored value is always already a number.
function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function clampInt(value, min, max, fallback) {
  const n = clampNumber(value, min, max, fallback);
  return Math.min(max, Math.max(min, Math.round(n)));
}

// Clamp ranges mirror the sliders in DisplayCanvas's Geometry tab exactly, so a restored
// value can always be represented by the control that produced it -- a stored value outside
// a slider's range would show a thumb pinned at an end while rendering something else.
function sanitizeGeometry(geometry, randomDefaults = true, shapesAlways = true, symmetryLoose = true) {
  if (!geometry || typeof geometry !== 'object') return null;
  const d = DEFAULT_GEOMETRY_SETTINGS;
  const pointsMin = clampInt(geometry.pointsMin, 3, 12, d.pointsMin);
  const pointsMax = clampInt(geometry.pointsMax, 3, 12, d.pointsMax);
  return {
    // The studio's own odds for new work, so its fallback is the studio default rather than
    // the legacy resolution default the rest of these keys use.
    // Every entry holds a chance, whether or not anyone moved the slider, so 0.9 (the default until
    // 2026-12-26) in one written before then is the old default, not a choice.
    chance:
      geometry.chance === 0.9 && !shapesAlways
        ? STUDIO_DEFAULT_GEOMETRY_CHANCE
        : clampNumber(geometry.chance, 0, 1, STUDIO_DEFAULT_GEOMETRY_CHANCE),
    // The dual slider's own invariant: the two thumbs may meet but never cross.
    pointsMin: Math.min(pointsMin, pointsMax),
    pointsMax: Math.max(pointsMin, pointsMax),
    // 'random' is what picking a mode by hand sets. For a day (2026-12-27) it was also the default, so in an
    // entry written before Symmetry was loose again it only counts beside a mode someone picked.
    coherence:
      geometry.coherence === 'random' &&
      (symmetryLoose || SYMMETRY_MODES.includes(geometry.symmetryMode))
        ? 'random'
        : clampNumber(geometry.coherence, 0, 1, STUDIO_DEFAULT_SYMMETRY),
    symmetryMode: ['random', ...SYMMETRY_MODES].includes(geometry.symmetryMode)
      ? geometry.symmetryMode
      : STUDIO_DEFAULT_SYMMETRY_MODE,
    size: clampNumber(geometry.size, 0, 1, d.size),
    // Falls back to the STUDIO default rather than the resolution one, like chance above --
    // this key is newer than the stored entries it has to read, so an absent value here means
    // "written before Spread existed", not "deliberately chose the old generator's 0.5".
    spread: clampNumber(geometry.spread, 0, 1, STUDIO_DEFAULT_GEOMETRY_SPREAD),
    density: clampNumber(geometry.density, 0.1, 1, d.density),
    // `=== true` would be wrong here for the same reason it is wrong in
    // getStudioGeometrySettings: it collapses "written before this defaulted on" and
    // "deliberately switched off" into one value, so the toggle could never be turned off
    // across a reload once the studio default became true. An explicit boolean is honoured
    // either way round; only an absent key takes the studio default.
    starsOnTop:
      typeof geometry.starsOnTop === 'boolean'
        ? geometry.starsOnTop
        : STUDIO_DEFAULT_GEOMETRY_STARS_ON_TOP,
    nebulaLinked: geometry.nebulaLinked === true,
    // Same rule as starsOnTop: only an absent key takes the studio default.
    outerRing: typeof geometry.outerRing === 'boolean' ? geometry.outerRing : STUDIO_DEFAULT_GEOMETRY_OUTER_RING,
    bloom: typeof geometry.bloom === 'boolean' ? geometry.bloom : STUDIO_DEFAULT_GEOMETRY_BLOOM,
    petals: STUDIO_DEFAULT_PETALS,
    mosaic: STUDIO_DEFAULT_MOSAIC,
    lay: STUDIO_DEFAULT_LAY,
    model: geometry.model === 'classic' || geometry.model === 'lattice' ? geometry.model : STUDIO_DEFAULT_GEOMETRY_MODEL,
    ringsMin: Math.min(clampInt(geometry.ringsMin, 1, 6, d.ringsMin), clampInt(geometry.ringsMax, 1, 6, d.ringsMax)),
    ringsMax: Math.max(clampInt(geometry.ringsMin, 1, 6, d.ringsMin), clampInt(geometry.ringsMax, 1, 6, d.ringsMax)),
    scaleMin: Math.min(clampNumber(geometry.scaleMin, 0, 1, d.scaleMin), clampNumber(geometry.scaleMax, 0, 1, d.scaleMax)),
    scaleMax: Math.max(clampNumber(geometry.scaleMin, 0, 1, d.scaleMin), clampNumber(geometry.scaleMax, 0, 1, d.scaleMax)),
    // Random became the studio's Style on 2026-12-08. Every entry written before then holds a
    // style, because the mirror writes every key, and almost all of them hold 'lattice' only
    // because that was the default -- so an entry without the `randomDefaults` stamp that says
    // 'lattice' reads as Random. Anyone who chose another style keeps it; someone who had
    // deliberately chosen Lattice is moved to Random once, which the same stamp then stops.
    style: ['lattice', 'mosaic', 'flower', 'golden', 'random'].includes(geometry.style) &&
      !(geometry.style === 'lattice' && !randomDefaults)
      ? geometry.style
      : STUDIO_DEFAULT_GEOMETRY_STYLE,
    // Newer than every entry it reads, so an absent or unknown value takes the studio's Random.
    finish: ['none', 'random', ...FINISHES].includes(geometry.finish) ? geometry.finish : STUDIO_DEFAULT_GEOMETRY_FINISH,
    coloring: ['wild', 'chaos'].includes(geometry.coloring) ? geometry.coloring : d.coloring,
    starType: ['random', ...TELESCOPES].includes(geometry.starType) ? geometry.starType : STUDIO_DEFAULT_STAR_TYPE,
    starStyle: ['random', ...STAR_STYLES].includes(geometry.starStyle) ? geometry.starStyle : d.starStyle,
    starColors: true,
    starLinks: geometry.starLinks === true,
    starLength: clampNumber(geometry.starLength, 1.3, 5, d.starLength),
    starDetail: clampNumber(geometry.starDetail, 0.5, 2.5, d.starDetail),
    starRipple: clampNumber(geometry.starRipple, 0, 1, d.starRipple),
    starEffects: clampNumber(geometry.starEffects, 0.1, 1, d.starEffects),
    starFade: clampNumber(geometry.starFade, 0, 1, d.starFade),
    starLines: clampNumber(geometry.starLines, 0.05, 0.6, d.starLines),
    starRound: geometry.starRound === true,
    starAmount: clampNumber(geometry.starAmount, 0.1, 3, d.starAmount),
    starSize: clampNumber(geometry.starSize, 0.5, 2, d.starSize),
    starDust: clampNumber(geometry.starDust, 0, 10, d.starDust),
    starCluster: clampNumber(geometry.starCluster, 0, 1, d.starCluster),
    nebulaAmount: NEBULA_AMOUNTS.includes(geometry.nebulaAmount) ? geometry.nebulaAmount : d.nebulaAmount,
    nebulaFront: geometry.nebulaFront === true,
    nebulaShape: ['random', ...NEBULA_SHAPES].includes(geometry.nebulaShape) ? geometry.nebulaShape : d.nebulaShape,
    nebulaStyle: ['random', ...NEBULA_STYLES].includes(geometry.nebulaStyle) ? geometry.nebulaStyle : d.nebulaStyle,
    nebulaSize: clampNumber(geometry.nebulaSize, 0.5, 2, d.nebulaSize),
    nebulaEdges: clampNumber(geometry.nebulaEdges, -1, 1, d.nebulaEdges)
  };
}

// The palette + geometry settings last used, in the shape a design carries them:
// `{ colors, settings }` where settings is undefined at the defaults (see compactSettings --
// keeping it absent is what makes a default-settings design byte-identical to a
// pre-settings one). Returns null when there is nothing valid stored.
export function readDesignPrefs() {
  const stored = readKey(DESIGN_KEY);
  if (!stored) return null;
  const colors = Array.isArray(stored.colors)
    ? stored.colors.filter(c => typeof c === 'string' && HEX.test(c)).slice(0, MAX_COLORS)
    : [];
  const geometry = sanitizeGeometry(
    stored.settings?.geometry,
    stored.randomDefaults === 1,
    stored.shapesAlways === 1,
    stored.symmetryLoose === 1
  );
  return { colors, settings: geometry ? { geometry } : undefined };
}

// The geometry block is always written out in FULL, even when it matches the resolution
// defaults and a design would therefore omit it (compactSettings). The two are answering
// different questions: an absent block on a DESIGN means "the legacy defaults, forever",
// while an absent entry here means "this browser has never been to the studio", which is what
// entitles a first visit to the studio defaults (see STUDIO_DEFAULT_GEOMETRY_SETTINGS).
// Storing nothing at the legacy defaults would conflate the two -- someone who deliberately
// pulls geometry chance back down to 0.4 would find it at 0.7 again on their next visit.
export function writeDesignPrefs({ colors, settings }) {
  writeKey(DESIGN_KEY, {
    colors: Array.isArray(colors) ? colors.slice(0, MAX_COLORS) : [],
    settings: { geometry: getGeometrySettings(settings) },
    // Written since Style defaulted to Random: a 'lattice' here was chosen (see sanitizeGeometry).
    randomDefaults: 1,
    // Written since every new piece has shapes: a chance of 0.9 here was chosen.
    shapesAlways: 1,
    // Written since Symmetry starts at 0 again: a 'random' here was chosen.
    symmetryLoose: 1
  });
}

// Video-tab defaults, kept here rather than inline in DisplayCanvas's constructor so the
// stored shape and the fallback can't drift apart. These are the same values the component
// used before any of this existed; see its state comments for why each is what it is.
// (The 2D animation mode and its 3D / Frames / Star Frames settings went on 2026-11-21; old entries
// still carrying those keys are simply read past.)
export const DEFAULT_VIDEO_PREFS = {
  cycleDuration: 5,
  speedRamp: true,
  logoMark: false,
  exportAspect: '16:9',
  exportFps: 24,
  // Short-edge size from lib/downloadOptions' VIDEO_SIZES. '4k' is what every export was
  // before the Download panel existed. Phones ignore it and always get 1080p.
  exportSize: '4k'
};

// The still-image download. '16:9' + '4k' + jpg is exactly the file Download produced before
// it had any options, so a visitor who never opens the choices gets the same image as ever.
export const DEFAULT_IMAGE_PREFS = {
  imageRatio: '16:9',
  imageSize: '4k',
  imageFormat: 'jpg',
  customWidth: 1080,
  customHeight: 1080
};

// `limits` is the caller's resolved ANIM_LIMIT (device-dependent: a phone caps duration and
// frame rate lower than a desktop). Passing it in rather than importing it keeps this module
// free of device detection, and means a preference saved on a desktop and synced to a phone
// lands inside that phone's caps.
export function readVideoPrefs(limits, aspects) {
  const stored = readKey(VIDEO_KEY);
  if (!stored) return { ...DEFAULT_VIDEO_PREFS };
  const d = DEFAULT_VIDEO_PREFS;
  return {
    cycleDuration: clampInt(stored.cycleDuration, 5, limits.duration, d.cycleDuration),
    speedRamp: stored.speedRamp !== false,
    logoMark: stored.logoMark === true,
    exportAspect: aspects.includes(stored.exportAspect) ? stored.exportAspect : d.exportAspect,
    exportFps: limits.fps.includes(stored.exportFps) ? stored.exportFps : d.exportFps,
    exportSize: ['1080p', '4k'].includes(stored.exportSize) ? stored.exportSize : d.exportSize
  };
}

// `ratios` and `sizes` are the caller's lists (sizes are device-dependent: no 8K on a phone),
// for the same reason readVideoPrefs takes its limits. Custom dimensions are only range-checked
// here; the device's pixel budget is applied where the image is made (clampCustomSize), so a
// desktop's 8000x8000 comes back to a phone as typed and is clamped visibly in the panel.
export function readImagePrefs(ratios, sizes) {
  const stored = readKey(IMAGE_KEY);
  const d = DEFAULT_IMAGE_PREFS;
  if (!stored) return { ...d };
  return {
    imageRatio: stored.imageRatio === 'custom' || ratios.includes(stored.imageRatio) ? stored.imageRatio : d.imageRatio,
    imageSize: sizes.includes(stored.imageSize) ? stored.imageSize : d.imageSize,
    imageFormat: ['png', 'svg'].includes(stored.imageFormat) ? stored.imageFormat : 'jpg',
    customWidth: clampInt(stored.customWidth, 1, 100000, d.customWidth),
    customHeight: clampInt(stored.customHeight, 1, 100000, d.customHeight)
  };
}

export function writeImagePrefs(image) {
  const out = {};
  for (const key of Object.keys(DEFAULT_IMAGE_PREFS)) out[key] = image[key];
  writeKey(IMAGE_KEY, out);
}

export function writeVideoPrefs(video) {
  const out = {};
  for (const key of Object.keys(DEFAULT_VIDEO_PREFS)) out[key] = video[key];
  writeKey(VIDEO_KEY, out);
}

// Forget everything -- what a "reset to defaults" control calls. Clearing storage alone
// only takes effect on the next load, so a caller must also put its own live state back to
// the defaults above (and to STUDIO_DEFAULT_GEOMETRY_SETTINGS / an empty palette).
export function clearStudioPrefs() {
  try {
    localStorage.removeItem(DESIGN_KEY);
    localStorage.removeItem(VIDEO_KEY);
    localStorage.removeItem(IMAGE_KEY);
  } catch {
    /* nothing stored is the same outcome as failing to clear an unreadable store */
  }
}
