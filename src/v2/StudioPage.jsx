// The studio. Two ideas carry it:
//   The tabs are the piece's own layers -- its colors, shapes, stars and nebula, each drawn from what is on the
//   plate -- so the way in to a layer is a picture of that layer.
//   Dragging plots, letting go prints. While a shape or star control moves, its line work follows; the full
//   piece is made on release.
// Whose settings these are: the panel shows the piece on screen. A Shuffle, a recent piece or a shared one never
// changes your own settings unless you edit it, and Generate goes back to yours.
// Phones: the artwork is the whole screen and one panel lies on it, which can be put away.
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { getDesign } from '../lib/designs';
import {
  RATIOS,
  clampCustomSize,
  imageDims,
  imageFileName,
  imageSizesFor,
  videoDims,
  videoFileName
} from '../lib/downloadOptions';
import { humanError } from '../lib/errorMessage';
import {
  build3DAnimationData,
  flightDesignOf,
  is3DAnimation,
  storedVideo
} from '../lib/savedAnimation';
import {
  DEFAULT_IMAGE_PREFS,
  DEFAULT_VIDEO_PREFS,
  readImagePrefs,
  readVideoPrefs,
  writeImagePrefs,
  writeVideoPrefs
} from '../lib/studioPrefs';
import { track } from '../lib/track';
import { EncoderUnsupportedError } from '../lib/videoEncode';
import { colorsForNewWork } from '../render/autoPalette';
import {
  STUDIO_DEFAULT_GEOMETRY_SETTINGS,
  STUDIO_DEFAULT_PETALS,
  STUDIO_DEFAULT_MOSAIC,
  STUDIO_DEFAULT_LAY,
  forNewWork,
  getGeometrySettings,
  isSameDesign,
  isSameSettings
} from '../render/designSettings';
import { randomSeed } from '../render/prng';
import { copyText } from '../utils/clipboard';
import { isMobileDevice } from '../utils/device';
import { isChunkLoadError, reloadForNewBuild } from '../utils/staleChunk';
import { buildStudioShareUrl, getDesignIdFromUrl } from '../utils/urlConfig';
import Header from './Header';
import { Count, Set } from './motion';
import { useOver, usePhone } from './phone';
import { isChaos, usePalette } from './found';
import { Button, Emblem, Marks, Note, Shares, Shutter, V2Root, useSheet } from './parts';
import { flightFile, saveFile, shapesFile, stillFile } from './studio/files';
import { Flight, RampPlot } from './studio/flight';
import {
  ColorPanel,
  Contact,
  DownloadPanel,
  FlightPanel,
  NebulaPanel,
  RecentPic,
  ShapePanel,
  StarPanel
} from './studio/panels';
import {
  GasPlot,
  ShapePlot,
  StarClose,
  giveTitle,
  nameOf,
  useFacts,
  useKept
} from './studio/pictures';
import { Guide, Plate } from './studio/plate';
import { useStage } from './studio/stage';
import { REROLL, rollColors } from './studio/reroll';
import { readySeed } from './studio/seeds';
import { Taken, Takeover } from './studio/shuffle';
import { newest, build, newWork, pinned, shuffled, usePiece } from './studio/usePiece';
import './studio.css';

const MOBILE = isMobileDevice();
// Lower on a phone: the whole file is held in memory while it is made
const LIMIT = MOBILE ? { duration: 30, fps: [24, 30] } : { duration: 60, fps: [24, 30, 60] };

const LATTICE = [
  'style',
  'symmetryMode',
  'coherence',
  'density',
  'scaleMin',
  'scaleMax',
  'pointsMin',
  'pointsMax',
  'ringsMin',
  'ringsMax'
];
const KEYS = {
  color: ['finish', 'coloring', 'colorSeed'],
  shapes: [
    'shapeSeed',
    ...LATTICE,
    'chance',
    'size',
    'spread',
    'model',
    'outerRing',
    'bloom',
    'petals',
    'mosaic',
    'lay'
  ],
  stars: [
    'starSeed',
    'starType',
    'starStyle',
    'starColors',
    'starLength',
    'starsOnTop',
    'starLinks',
    'starLines',
    'starDetail',
    'starRipple',
    'starEffects',
    'starFade',
    'starRound',
    'starAmount',
    'starSize',
    'starDust',
    'starCluster'
  ],
  nebula: [
    'nebulaSeed',
    'nebulaAmount',
    'nebulaShape',
    'nebulaStyle',
    'nebulaFront',
    'nebulaSize',
    'nebulaEdges',
    'nebulaLinked'
  ]
};
const PANELS = { color: ColorPanel, shapes: ShapePanel, stars: StarPanel, nebula: NebulaPanel };
const NAMES = { color: 'Colors', shapes: 'Shapes', stars: 'Stars', nebula: 'Nebula' };
const ARE = {
  color: 'Colors are',
  shapes: 'Shapes are',
  stars: 'Stars are',
  nebula: 'The nebula is'
};
// Tabs whose changes can be drawn before they are printed
const LINED = { shapes: 'shapes', stars: 'stars' };
const DOING = { plot: 'Plotting', ink: 'Printing', stars: 'Printing' };
const FLIGHT = {
  seconds: DEFAULT_VIDEO_PREFS.cycleDuration,
  ramp: DEFAULT_VIDEO_PREFS.speedRamp,
  logo: DEFAULT_VIDEO_PREFS.logoMark
};
const DEFAULT_GET = {
  ...DEFAULT_IMAGE_PREFS,
  exportAspect: '16:9',
  exportFps: DEFAULT_VIDEO_PREFS.exportFps,
  exportSize: '4k'
};

/** @param {any} v */
const vars = v => /** @type {any} */ (v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let notes = 0;

/** @param {{ first: any }} props `first`: what the studio opens on: { design, saved, flight, note } */
function Studio({ first }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const studio = useStudio();
  const {
    chosenSettings,
    setChosenSettings,
    recordRecentDesign,
    saveCurrentDesign,
    markDesignSaved,
    setCurrentDesign
  } = studio;
  const phone = usePhone();
  const over = useOver();
  const site = usePiece(first.design);
  const { design, phase, inks } = site;
  const f = useFacts(site.shown);
  const kept = useKept(site, f);
  const star = useKept(site, f, true);
  const [tab, setTab] = useState(first.flight ? 'flight' : 'shapes');
  const [flying, setFlying] = useState(!!first.flight);
  const [prefs] = useState(() => readVideoPrefs(LIMIT, Object.keys(RATIOS)));
  const [flight, setFlight] = useState(
    () =>
      first.flight ?? { seconds: prefs.cycleDuration, ramp: prefs.speedRamp, logo: prefs.logoMark }
  );
  const [get, setGet] = useState(() => ({
    ...readImagePrefs(Object.keys(RATIOS), imageSizesFor(MOBILE)),
    exportAspect: prefs.exportAspect,
    exportFps: prefs.exportFps,
    exportSize: prefs.exportSize
  }));
  useEffect(() => {
    writeImagePrefs(get);
    writeVideoPrefs({
      ...get,
      cycleDuration: flight.seconds,
      speedRamp: flight.ramp,
      logoMark: flight.logo
    });
  }, [get, flight]);
  // null, 'download' or 'signin'
  const [sheet, setSheet] = useState(null);
  // What is being made or sent: null, { what: 'file' | 'save', done: 0..1 }
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(first.note ? { id: ++notes, text: first.note } : null);
  const say = (text, action = '', onAction = null) =>
    setNote({ id: ++notes, text, action, onAction });
  const [guide, setGuide] = useState(null);
  const lines = useRef(null); // the plate's hold on it
  // On a phone: the settings are out, or the whole panel is put away
  const [open, setOpen] = useState(false);
  const [tucked, setTucked] = useState(false);
  const [paused, setPaused] = useState(false); // the animation
  const card = useRef(null);
  const palette = usePalette(design);

  // The gallery row this piece is, if it is one: a still, or a flight with its playback
  const [saved, setSaved] = useState(first.saved ?? null);
  const isSaved =
    !!saved &&
    isSameDesign(saved.design, design) &&
    !!saved.flight === flying &&
    (!flying || same(saved.flight, flight));

  /* ---------- settings ---------- */

  // What the controls show. `loaded` is a piece that was not made from your settings; it only becomes yours
  // once `edited`.
  const [panel, setPanel] = useState(() => {
    const { seed, colors, settings } = first.design;
    const mine = build(seed, colors, { geometry: chosenSettings.geometry });
    const loaded = !isSameSettings(mine.settings, settings);
    return {
      geo: loaded
        ? { ...getGeometrySettings(settings), chance: chosenSettings.geometry.chance }
        : { ...chosenSettings.geometry },
      colors: chosenSettings.colors,
      loaded,
      edited: false
    };
  });
  const keep = p => {
    setPanel(p);
    if (!p.loaded) setChosenSettings({ colors: p.colors, geometry: forNewWork(p.geo) });
  };
  // A piece states whether it has shapes, and changing it never tosses that coin again. `present` is set when
  // shapes were asked for on a piece that came up without any.
  const geometryOf = p => {
    const present = p.present ?? design.settings?.geometry?.present;
    return present === undefined ? p.geo : { ...p.geo, present };
  };
  const tune = next => {
    const { inks: list, ...rest } = next;
    keep({ ...rest, edited: true });
    // The line work is up at once, whatever the print takes
    if (!list && LINED[tab])
      setGuide({
        layer: LINED[tab],
        seed: design.seed,
        colors: design.colors,
        settings: { geometry: geometryOf(next) }
      });
    const made = build(design.seed, list ?? design.colors, { geometry: geometryOf(next) });
    if (design.autoPalette && !next.colors.length) made.autoPalette = true;
    site.make('tune', made);
  };
  const patched = (geo, patch) => ({
    ...geo,
    ...patch,
    // A design from before the lattice model becomes one with the first edit to it
    ...(LATTICE.some(k => k in patch) ? { model: 'lattice' } : null),
    // Shapes picked or rerolled now are today's, on an old piece too
    ...('style' in patch || 'shapeSeed' in patch
      ? { petals: STUDIO_DEFAULT_PETALS, mosaic: STUDIO_DEFAULT_MOSAIC, lay: STUDIO_DEFAULT_LAY }
      : null)
  });
  const chaotic = isChaos(design);
  const committed = useRef(true);
  const s = {
    ...site,
    panel,
    palette,
    facts: f,
    edit: patch => {
      committed.current = true;
      tune({ ...panel, geo: patched(panel.geo, patch) });
    },
    // Dragging: the readout and the line work follow, nothing is printed
    plot: patch => {
      const geo = patched(panel.geo, patch);
      committed.current = false;
      setPanel({ ...panel, geo });
      const layer = ['starLength', 'starAmount', 'starSize', 'starCluster'].some(k => k in patch)
        ? 'stars'
        : tab === 'shapes' && !('chance' in patch)
          ? 'shapes'
          : null;
      if (layer)
        setGuide({
          layer,
          seed: design.seed,
          colors: design.colors,
          settings: { geometry: geometryOf({ ...panel, geo }) },
          dragged: true
        });
    },
    // Let go where it started: no change event comes, so take the line work down here
    dropPlot: () => window.setTimeout(() => !committed.current && setGuide(null), 60),
    addShapes: patch => tune({ ...panel, present: true, geo: patched(panel.geo, patch ?? {}) }),
    // Colors picked on a chaos piece are for its other layers; the shapes stay random
    recolorAll: list =>
      tune({
        ...panel,
        geo: chaotic ? { ...panel.geo, coloring: 'wild' } : panel.geo,
        colors: list,
        inks: list
      }),
    keepColors: colors => keep({ ...panel, colors, edited: true }),
    recall: e => {
      if (isSameDesign(e.design, design)) return;
      const { seed, colors, settings } = e.design;
      const back = build(seed, colors, settings);
      if (e.design.autoPalette) back.autoPalette = true;
      if (e.savedId) {
        setSaved({ design: back, id: e.savedId, flight: null });
        markDesignSaved(back, e.savedId, e.savedTitle);
      }
      setPanel({
        geo: { ...getGeometrySettings(settings), chance: panel.geo.chance },
        colors: chosenSettings.colors,
        loaded: true,
        edited: false
      });
      site.make('new', back);
    }
  };
  // The print is down: the line work over it has done its job
  useEffect(() => {
    if (phase === 'done' && site.inked === design && committed.current) setGuide(null);
  }, [phase, site.inked, design]);
  useEffect(() => {
    if (phase === 'done' && !flying) recordRecentDesign(design);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, design, flying]);

  const reroll = layer => {
    if (layer === 'color') {
      // Only this piece's colors: whether they are kept for the next one stays as it was
      if (chaotic)
        return tune({ ...panel, geo: { ...panel.geo, colorSeed: randomSeed() } });
      const list = rollColors(palette.length);
      tune({ ...panel, colors: panel.colors.length ? list : [], inks: list });
    } else (layer === 'shapes' ? s.addShapes : s.edit)(REROLL[layer]());
  };
  // An address that names a piece stops being true once another is made
  const unlink = () => getDesignIdFromUrl() && navigate('/studio', { replace: true });
  const generate = () => {
    track('generate', { surface: 'studio' });
    unlink();
    const mine = panel.loaded && !panel.edited;
    const own = {
      geo: mine ? { ...chosenSettings.geometry } : forNewWork(panel.geo),
      colors: mine ? chosenSettings.colors : panel.colors
    };
    keep({ ...own, loaded: false, edited: false });
    site.make('new', () => newWork(readySeed(own.geo), own));
  };
  const shuffle = () => {
    track('generate', { surface: 'studio_shuffle' });
    unlink();
    const mine = { colors: chosenSettings.colors, geometry: chosenSettings.geometry };
    const deal = shuffled(mine);
    setPanel({
      geo: { ...getGeometrySettings(deal.design.settings), chance: mine.geometry.chance },
      colors: mine.colors,
      loaded: true,
      edited: false
    });
    site.make('hack', deal);
  };

  // Back to the defaults, at once, with a way back. `layer` null is everything the studio remembers.
  const reset = layer => {
    const was = { panel, design, flight, get, chosen: chosenSettings };
    const geo = { ...panel.geo };
    for (const k of layer ? KEYS[layer] : Object.keys(STUDIO_DEFAULT_GEOMETRY_SETTINGS))
      geo[k] = STUDIO_DEFAULT_GEOMETRY_SETTINGS[k];
    const colors = !layer || layer === 'color' ? [] : panel.colors;
    const still = same(geo, panel.geo) && same(colors, panel.colors);
    if (still && (layer || (same(flight, FLIGHT) && same(get, DEFAULT_GET))))
      return say(
        layer ? `${ARE[layer]} already at the defaults.` : 'Everything is already at the defaults.'
      );
    if (!layer) {
      setFlight(FLIGHT);
      setGet(DEFAULT_GET);
    }
    const next = { ...panel, geo, colors, edited: true, loaded: layer ? panel.loaded : false };
    keep(next);
    if (!still) {
      const list =
        colors.length || (layer && layer !== 'color')
          ? design.colors
          : colorsForNewWork(design.seed, []).colors;
      const made = pinned(design.seed, list, { geometry: geometryOf(next) });
      if (!colors.length) made.autoPalette = true;
      site.make('tune', made);
    }
    return say(
      layer ? `${ARE[layer]} back to the defaults.` : 'Everything is back to the defaults.',
      'Undo',
      () => {
        setFlight(was.flight);
        setGet(was.get);
        setPanel(was.panel);
        setChosenSettings(was.chosen);
        site.make('tune', was.design);
        setNote(null);
      }
    );
  };

  /* ---------- keeping it ---------- */

  const link = async id => {
    const ok = await copyText(buildStudioShareUrl(id));
    say(ok ? 'Link copied.' : 'We couldn’t copy the link. Your browser may be blocking it.');
  };
  const save = async () => {
    track('save_click', { surface: 'studio' });
    if (isSaved) return link(saved.id);
    if (!user) return setSheet('signin');
    if (busy) return undefined;
    setBusy({ what: 'save', done: 0 });
    try {
      const data = flying
        ? build3DAnimationData(design, {
            cycleDuration: flight.seconds,
            speedRamp: flight.ramp,
            logoMark: flight.logo
          })
        : design;
      if (!flying) setCurrentDesign(design);
      const row = await saveCurrentDesign(
        flying ? 'animation' : 'image',
        data,
        nameOf(design.seed)
      );
      setSaved({ design, id: row.id, flight: flying ? flight : null });
      say('Saved, and in the public gallery.', 'Copy link', () => link(row.id));
    } catch (e) {
      say(humanError(e, 'We couldn’t save this piece. Try again.'));
    }
    return setBusy(null);
  };

  const dims = flying ? videoDims(get, MOBILE) : imageDims(get, MOBILE);
  const clamped =
    !flying && get.imageRatio === 'custom'
      ? clampCustomSize(get.customWidth, get.customHeight, MOBILE).note
      : null;
  const vector = !flying && get.imageFormat === 'svg';
  const download = async () => {
    if (busy) return;
    const name = nameOf(design.seed).replace(/ /g, '');
    setBusy({ what: 'file', done: 0 });
    // The button gets to say so before a render holds the page
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      if (vector) {
        const svg = shapesFile(design, nameOf(design.seed));
        saveFile(svg.blob, imageFileName(name, svg.width, svg.height, 'svg'));
      } else if (flying) {
        const fps = LIMIT.fps.includes(get.exportFps) ? get.exportFps : LIMIT.fps[0];
        const blob = await flightFile(design, {
          ...flight,
          ...dims,
          fps,
          mobile: MOBILE,
          onProgress: done => setBusy({ what: 'file', done })
        });
        saveFile(blob, videoFileName(name, dims.width, dims.height, fps, flight.seconds));
      } else
        saveFile(
          await stillFile(design, { ...dims, format: get.imageFormat }),
          imageFileName(name, dims.width, dims.height, get.imageFormat)
        );
      say('Downloaded.');
    } catch (e) {
      console.warn('Download failed:', e);
      if (isChunkLoadError(e) && reloadForNewBuild('animation3d')) return;
      say(
        e instanceof EncoderUnsupportedError
          ? 'This browser can’t make video files. Try Chrome or Edge on a computer.'
          : flying
            ? 'The video didn’t finish. Try again.'
            : 'The download didn’t finish. Try a smaller size.'
      );
    }
    setBusy(null);
  };

  /* ---------- the plate ---------- */

  // The flight under it: which piece is up and playing, and who is waiting for one
  const aloft = useRef({ design: null, seed: '', wait: [] }).current;
  const [mounted, setMounted] = useState(flying);
  if (flying && !mounted) setMounted(true);
  const air = {
    on: flying,
    ready: d =>
      aloft.design === d ? Promise.resolve() : new Promise(go => aloft.wait.push([d, go])),
    // The still is down over it
    landed: () => {
      aloft.design = null;
      setMounted(false);
      setPaused(false);
    }
  };
  // Stopped, it stays so until it is out of sight, under the still or another piece's flight
  const onUp = d => {
    if (d.seed !== aloft.seed) setPaused(false);
    aloft.seed = d.seed;
    aloft.design = d;
    aloft.wait = aloft.wait.filter(([want, go]) => want !== d || go());
  };
  const inked = phase !== 'plot';
  const getting = sheet === 'download';
  const [a, b] =
    !getting || vector
      ? [16, 9]
      : flying
        ? RATIOS[get.exportAspect]
        : get.imageRatio === 'custom'
          ? [dims.width, dims.height]
          : RATIOS[get.imageRatio];
  const filled = over && !getting;
  const windowed = useRef(null);
  const stage = useStage({
    design,
    a,
    b,
    vector: getting && vector && !!f.shapes,
    full: filled,
    ahead:
      getting && !flying
        ? [
            ...Object.values(RATIOS).map(
              ([x, y]) => /** @type {[number, boolean]} */ ([x / y, false])
            ),
            ...(over ? [/** @type {[number, boolean]} */ ([1, true])] : [])
          ]
        : null,
    atOnce: flying,
    window: windowed,
    renderDesignBlob: site.renderDesignBlob
  });
  // Closed on a phone, the panel stays until the artwork is ready to take the screen back
  const up = over && !sheet && !stage.full ? 'download' : sheet;
  useSheet(up, () => setSheet(null));
  const plate = (
    <div
      className="window"
      ref={windowed}
      // On a phone a tap on the artwork puts the controls away, or brings them back
      onClickCapture={
        filled
          ? e => {
              e.stopPropagation();
              setTucked(v => !v);
            }
          : undefined
      }
    >
      <div
        className="plate"
        data-free={stage.full || undefined}
        style={vars({ '--a': stage.a, '--b': stage.b })}
      >
        <Marks open={phase !== 'done'} />
        <Plate
          design={design}
          renderDesignBlob={site.renderDesignBlob}
          isTune={site.isTune}
          isHack={site.isHack}
          onPhase={site.onPhase}
          over={lines}
          air={air}
          fit={stage.fit}
          waiting={stage.late}
        />
        <Guide guide={guide} over={lines} />
        {stage.svg && (
          <div className="shapes-file">
            <img src={stage.svg} alt="The shapes, on their own" />
          </div>
        )}
        <Takeover phase={phase} taken={site.taken} air={flying} />
        {mounted && (
          <Flight
            design={design}
            flight={flight}
            paused={paused}
            onPause={setPaused}
            frozen={busy?.what === 'file'}
            onUp={onUp}
          />
        )}
        <div className="colorbar">
          <Shares palette={inks} shares={inked ? site.shares : null} empty={!inked} />
        </div>
      </div>
    </div>
  );

  /* ---------- the controls ---------- */

  const plates = [
    [
      'color',
      'Color',
      `${palette.length} colors`,
      <Shares key="p" palette={palette} shares={inked ? site.shares : null} />
    ],
    [
      'shapes',
      'Shapes',
      f.shapes ? (
        <>
          <Count value={f.shapes} /> in {f.figure}
        </>
      ) : (
        'None'
      ),
      <ShapePlot key="p" cfg={f.cfg} />
    ],
    ['stars', 'Stars', `${f.starStyle} by ${f.scope}`, <StarClose key="p" kept={star} />],
    [
      'nebula',
      'Nebula',
      f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`,
      <GasPlot key="p" kept={kept} />
    ],
    ...(flying
      ? [['flight', 'Flight', `${flight.seconds}s loop`, <RampPlot key="p" ramp={flight.ramp} />]]
      : []),
    ...(over ? [['recent', 'Recent', 'Your last nine', <RecentPic key="r" />]] : [])
  ];
  const on = plates.find(p => p[0] === tab) ?? plates[1];
  const Panel = PANELS[on[0]];
  const mode = fly => {
    setFlying(fly);
    setTab(t => (fly ? 'flight' : t === 'flight' ? 'shapes' : t));
  };
  const title = (
    <div className="piece" data-lined={!inked || undefined}>
      <Emblem seed={f.seed} palette={f.palette} size={40} />
      <div>
        <h1>
          <Set text={f.name} />
        </h1>
        <span className="data dim">
          <Set text={phase === 'hack' ? 'override' : f.seed} />
        </span>
      </div>
    </div>
  );
  // Pressing the animation does it too, but over the artwork that puts the controls away. There it has a corner of
  // its own, the same one with the controls out or away
  const pause = (
    <Shutter>
      {flying && !(over && up) && (
        <button type="button" className="pause shutter" onClick={() => setPaused(v => !v)}>
          <Set text={paused ? 'Play' : 'Pause'} />
        </button>
      )}
    </Shutter>
  );
  const modes = (
    <div className="mode" role="group" aria-label="Still or animation">
      <button type="button" aria-pressed={!flying} onClick={() => mode(false)}>
        Still
      </button>
      <button type="button" aria-pressed={flying} onClick={() => mode(true)}>
        Animation
      </button>
      {!over && pause}
    </div>
  );
  const tabs = (
    <div className="seps" role="tablist" aria-label="Layers">
      {plates.map(([id, name, , art], i) => (
        <button
          type="button"
          key={String(id)}
          role="tab"
          id={`sep-${id}`}
          aria-selected={id === on[0]}
          aria-controls="ticket"
          onClick={() => setTab(String(id))}
        >
          <span className="sep">
            {art}
            <Taken taken={site.taken} id={id} i={i} phase={phase} />
          </span>
          {name}
        </button>
      ))}
    </div>
  );
  const now = (
    <div className="now">
      <span className="data">{on[2]}</span>
      {Panel && (
        <>
          <Button kind="link" onClick={() => reroll(on[0])}>
            Reroll
          </Button>
          <Button kind="link" onClick={() => reset(on[0])}>
            Reset {NAMES[on[0]].toLowerCase()}
          </Button>
        </>
      )}
    </div>
  );
  const settings = (
    <>
      {on[0] === 'recent' ? (
        <Contact s={s} />
      ) : Panel ? (
        <Panel s={s} />
      ) : (
        <FlightPanel flight={flight} setFlight={setFlight} max={LIMIT.duration} />
      )}
      {on[0] !== 'recent' && (
        <Button kind="link" onClick={() => reset(null)}>
          Reset everything
        </Button>
      )}
    </>
  );
  const sheetBody =
    sheet === 'signin' ? (
      <div className="signin">
        <p>
          Saving needs an account. It’s free, and it keeps your pieces, orders and likes together.
        </p>
        <p className="dim">This piece will be waiting in Recent when you come back.</p>
      </div>
    ) : (
      <DownloadPanel
        get={get}
        set={patch => setGet({ ...get, ...patch })}
        flying={flying}
        mobile={MOBILE}
        dims={dims}
        note={clamped}
        fpsList={LIMIT.fps}
        hasShapes={!!f.shapes}
      />
    );
  const sheetHead = (
    <header>
      <h2 tabIndex={-1} data-sheet-title="">
        {sheet === 'signin' ? 'Save this piece' : 'Download'}
      </h2>
      <Button kind="link" onClick={() => setSheet(null)}>
        Back
      </Button>
    </header>
  );
  const sheetMain =
    sheet === 'signin' ? (
      <Button kind="main" onClick={() => navigate('/account', { state: { from: '/studio' } })}>
        Sign in
      </Button>
    ) : (
      <Button
        kind="main"
        onClick={download}
        aria-busy={!!busy}
        disabled={busy?.what === 'file' || (vector && !f.shapes)}
      >
        {busy?.what === 'file' ? (
          `Making it${flying ? ` ${Math.round(busy.done * 100)}%` : ''}`
        ) : (
          <Set text={`Download ${flying ? 'MP4' : get.imageFormat.toUpperCase()}`} />
        )}
      </Button>
    );
  const makes = (
    <Button kind="main" onClick={generate} aria-busy={site.waiting}>
      <Set text={(site.waiting && DOING[phase]) || 'Generate'} />
    </Button>
  );
  // To the shop, with everything in it in this piece (as a still, if it is flying)
  const wear = () => {
    track('shop_click', { from: 'studio' });
    setCurrentDesign(design);
    navigate('/shop');
  };
  const saveWord = busy?.what === 'save' ? 'Saving' : isSaved ? 'Copy link' : 'Save';

  const said = (
    <Shutter>
      {note && (
        <Note
          key={note.id}
          action={note.action}
          onAction={note.onAction}
          onDone={() => setNote(null)}
        >
          {note.text}
        </Note>
      )}
    </Shutter>
  );
  // While a slider is dragged the panel clears away around it, so what it does can be seen
  const clear = e => {
    if (e.target.type !== 'range' || !card.current.dataset.touched) return;
    const row = e.target.closest('.hsl, .ctl');
    if (row) row.dataset.held = '';
    card.current.dataset.clear = '';
  };
  const settle = () => {
    const c = card.current;
    if (!c) return;
    delete c.dataset.touched;
    delete c.dataset.clear;
    c.querySelectorAll('[data-held]').forEach(el => delete el.dataset.held);
  };

  return (
    <V2Root palette={inks} data-page="studio">
      <Header
        phone={phone}
        palette={inks}
        piece={{ seed: f.seed, name: f.name, palette: f.palette }}
      />
      {over ? (
        <main
          className="studio over"
          data-phase={phase}
          data-open={open || undefined}
          data-tucked={(tucked && !up) || undefined}
          // The panel opens at once, over the artwork; the artwork takes its frame when the picture for it is ready
          data-sheet={!stage.full || undefined}
        >
          {plate}
          {pause}
          <div className="away" inert={!tucked || !!up}>
            <span>
              <Emblem seed={f.seed} palette={f.palette} size={22} />
              <Set text={f.name} />
            </span>
            {makes}
          </div>
          <div
            className="slip"
            ref={card}
            inert={tucked && !up}
            onPointerDown={() => (card.current.dataset.touched = 'yes')}
            onInput={clear}
            onPointerUp={settle}
            onPointerCancel={settle}
          >
            {up ? (
              <div className="getit">
                {sheetHead}
                <div>{sheetBody}</div>
              </div>
            ) : (
              <>
                {modes}
                <div className="drawer" data-out={!open || undefined} inert={open}>
                  <div>
                    <div className="about">
                      {title}
                      <Button kind="link" data-opens="signin" onClick={save}>
                        {saveWord}
                      </Button>
                      <Button
                        kind="link"
                        data-opens="download"
                        onClick={() => setSheet('download')}
                      >
                        Download
                      </Button>
                      <Button kind="link" onClick={wear}>
                        Wear it
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="drawer" data-out={open || undefined} inert={!open}>
                  <div>
                    {tabs}
                    {now}
                    <div
                      className="settings"
                      id="ticket"
                      role="tabpanel"
                      aria-labelledby={`sep-${on[0]}`}
                      key={String(on[0])}
                    >
                      {settings}
                    </div>
                  </div>
                </div>
              </>
            )}
            <div className="actions">
              {up ? (
                sheetMain
              ) : (
                <>
                  {makes}
                  <Button onClick={shuffle}>Shuffle</Button>
                  <Button aria-expanded={open} onClick={() => setOpen(v => !v)}>
                    <Set text={open ? 'Done' : 'Settings'} />
                  </Button>
                </>
              )}
            </div>
          </div>
        </main>
      ) : (
        <main className="studio" data-phase={phase}>
          <div className="bench">
            {plate}
            <div className="understrip">
              {title}
              <Contact s={s} />
            </div>
          </div>
          <div className="rail">
            {sheet ? (
              <div className="ticket" key="sheet">
                {sheetHead}
                {sheetBody}
              </div>
            ) : (
              <>
                {modes}
                {tabs}
                {now}
                <div
                  className="ticket"
                  id="ticket"
                  role="tabpanel"
                  aria-labelledby={`sep-${on[0]}`}
                  key={String(on[0])}
                >
                  {settings}
                </div>
              </>
            )}
            <div className="actions">
              {sheet ? (
                sheetMain
              ) : (
                <>
                  {makes}
                  <Button onClick={shuffle}>Shuffle</Button>
                  <Button data-opens="signin" onClick={save} aria-busy={busy?.what === 'save'}>
                    <Set text={saveWord} />
                  </Button>
                  <Button data-opens="download" onClick={() => setSheet('download')}>
                    Download
                  </Button>
                  <Button onClick={wear}>Wear it</Button>
                </>
              )}
            </div>
          </div>
        </main>
      )}
      {said}
    </V2Root>
  );
}

// A piece named in the address (?id=), or the one already on every other page
export default function StudioPage() {
  usePageMeta({
    title: 'Studio',
    description:
      'Make a piece and take it apart: shapes, stars, nebula and color, with every setting yours. Save it, share it or wear it.',
    path: '/studio'
  });
  const { currentDesign, isCurrentDesignSaved, savedDesignId, savedDesignTitle, markDesignSaved } =
    useStudio();
  const here = useCallback(() => {
    if (isCurrentDesignSaved && savedDesignTitle) giveTitle(currentDesign.seed, savedDesignTitle);
    return {
      design: newest(currentDesign),
      saved:
        isCurrentDesignSaved && savedDesignId
          ? { design: currentDesign, id: savedDesignId, flight: null }
          : null
    };
  }, [currentDesign, isCurrentDesignSaved, savedDesignId, savedDesignTitle]);
  const [first, setFirst] = useState(() => (getDesignIdFromUrl() ? null : here()));
  useEffect(() => {
    if (first) return undefined;
    let on = true;
    getDesign(getDesignIdFromUrl())
      .then(row => {
        if (!on) return;
        const flies = is3DAnimation(row.data);
        const { seed, colors, settings } = (flies ? flightDesignOf(row.data) : row.data) ?? {};
        if (!seed)
          return setFirst({
            ...here(),
            note: 'That piece can’t be opened any more. Here’s another.'
          });
        const design = build(seed, colors ?? [], settings ?? null);
        if (row.title) giveTitle(seed, row.title);
        let flight = null;
        if (flies) {
          const v = storedVideo(row.data);
          flight = {
            seconds: Math.min(LIMIT.duration, v.cycleDuration),
            ramp: v.speedRamp,
            logo: v.logoMark
          };
        } else markDesignSaved(design, row.id, row.title);
        setFirst({ design, saved: { design, id: row.id, flight }, flight });
      })
      // Not found, or saved in a way nothing here can read: never left on "Opening the piece"
      .catch(
        () => on && setFirst({ ...here(), note: 'That piece isn’t here any more. Here’s another.' })
      );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (first) return <Studio first={first} />;
  return (
    <V2Root palette={[]}>
      <p className="opening" role="status">
        Opening the piece
      </p>
    </V2Root>
  );
}
