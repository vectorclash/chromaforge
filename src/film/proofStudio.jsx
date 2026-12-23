// The studio in Proof (2026-12-22). Two ideas carry it:
//   The tabs are the piece's own separations -- its colors, shapes, stars and nebula, each drawn
//   from what is on the plate -- so the way in to a layer is a picture of that layer.
//   Dragging plots, letting go prints. While a shape or star control moves, its line work follows
//   over the paper; the full piece is only made on release.
// The rules about whose settings these are match the real studio's (DisplayCanvas): the panel shows
// the piece on screen, a Shuffle or a recent piece never changes your own settings until you edit
// it, and Generate goes back to yours. Not here yet: custom sizes, SVG, MP4, saving to the gallery.
import React, {
  Children,
  Fragment,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import tinycolor from 'tinycolor2';
import SettingsRange from '../components/ui/SettingsRange';
import Animation3DPreview from '../components/Animation3DPreview';
import { generateLogoMark } from '../render/generateLogoMark';
import { PALETTE_PRESETS, isPresetPalette } from '../render/palettePresets';
import { colorsForNewWork } from '../render/autoPalette';
import { readySeed } from './proofSeed';
import { shuffleDesign } from '../render/shuffleDesign';
import { REROLL, rollColors } from './proofLayers';
import { Taken, Takeover, overrides } from './proofHack';
import { STAR_STYLES, TELESCOPES } from '../render/starLayers';
import { NEBULA_SHAPES } from '../render/nebulaShapes';
import { NEBULA_STYLES } from '../render/nebulaStyles';
import {
  FINISHES,
  GEOMETRY_STYLES,
  NEBULA_AMOUNTS,
  STUDIO_DEFAULT_GEOMETRY_SETTINGS,
  getGeometrySettings,
  isSameDesign,
  isSameSettings
} from '../render/designSettings';
import { dimsFor, imageFileName, RATIOS, SIZE_LABELS } from '../lib/downloadOptions';
import { recentDesignKey } from '../lib/recentDesigns';
import { RAMP_FLOOR_3D, rampTime } from '../utils/speedRamp';
import { useStudio } from '../context/StudioContext';
import { pinned } from './siteHero';
import { Blueprint, Emblem, GasPlot, ShareBar, StarClose, nameOf } from './artData';
import { Count, Guide, Marks, Plate, Press, Set } from './proofMotion';
import './proofStudio.css';

const cap = v => v.charAt(0).toUpperCase() + v.slice(1);
const named = (list, names = {}) => list.map(v => [v, names[v] ?? cap(v)]);
const RANDOM = ['random', 'Random'];
const pct = v => `${Math.round(v * 100)}%`;
const times = v => `${v.toFixed(1)}×`;
const range = (a, b, f = String) => (f(a) === f(b) ? f(a) : `${f(a)} to ${f(b)}`);
const FINISH_NAMES = {
  partial: 'Partial recolor',
  tint: 'Tint',
  saturate: 'Saturation boost',
  recolour: 'Recolor'
};

/* ---------- controls ---------- */

function Choice({ label, value, options, onPick }) {
  return (
    <div className="ctl choice" role="group" aria-label={label}>
      <span className="ctl-name">{label}</span>
      <div>
        {options.map(([v, name]) => (
          <button key={v} aria-pressed={v === value} onClick={() => v !== value && onPick(v)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function Check({ label, on, onToggle }) {
  return (
    <button className="ctl check" role="switch" aria-checked={on} onClick={() => onToggle(!on)}>
      <span className="ctl-name">{label}</span>
      <i aria-hidden="true" />
    </button>
  );
}

// `keys` is one setting, or the two ends of a range. `steps` slider steps make 1.
/** @param {any} props */
function Slide({ s, label, keys, min, max, steps = 1, format = String, off = false }) {
  const list = [].concat(keys);
  const geo = s.panel.geo;
  const at = v => ((v - min) / (max - min)) * 100;
  const vals = list.map(k => geo[k]);
  const put = (i, raw) => {
    const v = raw / steps;
    if (list.length === 1) return { [list[0]]: v };
    return { [list[i]]: i ? Math.max(v, vals[0]) : Math.min(v, vals[1]) };
  };
  const lo = list.length > 1 ? at(vals[0]) : at(Math.max(min, Math.min(0, max)));
  const hi = at(vals.at(-1));
  return (
    <div className={`ctl slide ${list.length > 1 ? 'two' : ''}`} data-off={off || undefined}>
      <span className="ctl-name">{label}</span>
      <span className="data">
        {off ? 'Lattice only' : list.length > 1 ? range(vals[0], vals[1], format) : format(vals[0])}
      </span>
      <div
        className="rule"
        style={
          /** @type {any} */ ({ '--lo': `${Math.min(lo, hi)}%`, '--hi': `${Math.max(lo, hi)}%` })
        }
      >
        {list.map((k, i) => (
          <SettingsRange
            key={k}
            min={Math.round(min * steps)}
            max={Math.round(max * steps)}
            value={Math.round(vals[i] * steps)}
            disabled={off}
            aria-label={list.length > 1 ? `${i ? 'Largest' : 'Smallest'} ${label}` : label}
            // Pushed against the far end together, the lower thumb has to stay reachable
            style={i === 0 && at(vals[0]) > 50 ? { zIndex: 2 } : undefined}
            onDrag={v => s.plot(put(i, v))}
            onCommit={v => s.edit(put(i, v))}
            onPointerUp={s.dropPlot}
            onPointerCancel={s.dropPlot}
          />
        ))}
      </div>
    </div>
  );
}

function More({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="more" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {open ? 'Fewer controls' : 'Fine tune'}
        <i aria-hidden="true" />
      </button>
      {open && children}
    </>
  );
}

/* ---------- color ---------- */

const HEX = /^#?([0-9a-f]{6})$/i;
const toHex = c => tinycolor(c).toHexString().toUpperCase();

// Colors that suit the others: hues in the widest gaps between them, light where the set is dark
function suggest(inks, at) {
  const rest = inks.filter((_, i) => i !== at).map(c => tinycolor(c).toHsl());
  const hues = rest
    .filter(c => c.s > 0.15)
    .map(c => c.h)
    .sort((a, b) => a - b);
  const gaps = hues.length
    ? hues.map((h, i) => [h, (hues[(i + 1) % hues.length] - h + 360) % 360 || 360])
    : [[0, 360]];
  gaps.sort((a, b) => b[1] - a[1]);
  const mean = rest.reduce((n, c) => n + c.l, 0) / (rest.length || 1);
  const l = mean > 0.55 ? 0.42 : 0.6;
  const [h, g] = gaps[0];
  const [h2, g2] = gaps[1] ?? [h + 40, g];
  return [
    { h: h + g / 2, s: 0.92, l },
    { h: h + g / 3, s: 0.9, l: l + 0.04 },
    { h: h2 + g2 / 2, s: 0.92, l },
    { h: h + g / 2, s: 0.75, l: 0.18 },
    { h: h2 + g2 / 2, s: 0.8, l: 0.94 }
  ].map(c => toHex({ ...c, h: c.h % 360 }));
}

function Tray({ inks, at, was, setDraft, commit, onRemove, onMove, onDone }) {
  const c = inks[at];
  const [hsl, setHsl] = useState(() => tinycolor(c).toHsl());
  const [text, setText] = useState(c);
  // Kept apart from the ink, since a gray has no hue of its own to read back
  useEffect(() => {
    setText(c);
    setHsl(v => (toHex(v) === c ? v : tinycolor(c).toHsl()));
  }, [c]);
  const others = useMemo(
    () => suggest(inks, at),
    [at, inks.filter((_, i) => i !== at).join()] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const slide = (key, label, max, track) => (
    <label className="hsl">
      <span className="ctl-name">{label}</span>
      <SettingsRange
        min="0"
        max={max}
        value={Math.round(hsl[key] * (key === 'h' ? 1 : 100))}
        style={{ background: track }}
        aria-label={label}
        onDrag={v => {
          const next = { ...hsl, [key]: key === 'h' ? v : v / 100 };
          setHsl(next);
          setDraft(toHex(next));
        }}
        onCommit={v => commit(toHex({ ...hsl, [key]: key === 'h' ? v : v / 100 }))}
      />
    </label>
  );
  const type = () => {
    const m = text.trim().match(HEX);
    if (m) commit(`#${m[1].toUpperCase()}`);
    else setText(c);
  };
  const css = v => tinycolor(v).toHexString();
  return (
    <div className="tray">
      <div className="tray-top">
        <input
          className="data"
          value={text}
          spellCheck="false"
          aria-label="Color code"
          onChange={e => setText(e.target.value)}
          onBlur={type}
          onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button onClick={() => onMove(-1)} disabled={at === 0} aria-label="Move color earlier">
          ←
        </button>
        <button
          onClick={() => onMove(1)}
          disabled={at === inks.length - 1}
          aria-label="Move color later"
        >
          →
        </button>
        <button onClick={onRemove} disabled={inks.length < 3}>
          Remove
        </button>
        <button className="done" onClick={onDone}>
          Done
        </button>
      </div>
      {slide(
        'h',
        'Hue',
        360,
        `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map(h => css({ h: h % 360, s: 1, l: 0.5 })).join()})`
      )}
      {slide(
        's',
        'Strength',
        100,
        `linear-gradient(90deg, ${css({ ...hsl, s: 0 })}, ${css({ ...hsl, s: 1 })})`
      )}
      {slide('l', 'Light', 100, `linear-gradient(90deg, #000, ${css({ ...hsl, l: 0.5 })}, #fff)`)}
      <div className="offers">
        {was && was !== c && (
          <button className="was" onClick={() => commit(was)} aria-label={`Go back to ${was}`}>
            <i style={{ background: was }} />
            Undo
          </button>
        )}
        {others.map((o, i) => (
          <button key={i} onClick={() => commit(o)} aria-label={`Use ${o}`} title={o}>
            <i style={{ background: o }} />
          </button>
        ))}
      </div>
    </div>
  );
}

function ColorPanel({ s }) {
  const [at, setAt] = useState(-1);
  const [draft, setDraft] = useState(null);
  const [was, setWas] = useState(null);
  const palette = s.palette;
  const inks = palette.map((c, i) => (i === at && draft ? draft : c));
  // A new piece has its own colors: close the tray rather than point it at a stranger's
  useEffect(() => {
    setAt(-1);
    setDraft(null);
    setWas(null);
  }, [s.design.seed]);
  const pick = i => {
    setAt(i === at ? -1 : i);
    setDraft(null);
    setWas(null);
  };
  const commit = c => {
    setDraft(null);
    if (c === palette[at]) return;
    setWas(palette[at]);
    s.recolorAll(palette.map((v, i) => (i === at ? c : v)));
  };
  const add = () => {
    s.recolorAll([...palette, suggest(palette, -1)[0]]);
    setAt(palette.length);
    setWas(null);
  };
  return (
    <>
      <>
        <div className="inks" role="group" aria-label="Colors. Press one to change it">
          {inks.map((c, i) => (
            <button
              key={i}
              aria-pressed={i === at}
              aria-label={`Edit ${c}`}
              onClick={() => pick(i)}
            >
              <i style={{ background: c }} />
            </button>
          ))}
          {inks.length < 6 && (
            <button className="add" onClick={add} aria-label="Add a color">
              +
            </button>
          )}
        </div>
        {at >= 0 && at < inks.length && (
          <Tray
            key={at}
            inks={inks}
            at={at}
            was={was}
            setDraft={setDraft}
            commit={commit}
            onDone={() => pick(at)}
            onRemove={() => {
              s.recolorAll(palette.filter((_, i) => i !== at));
              setAt(-1);
            }}
            onMove={d => {
              const next = palette.slice();
              [next[at], next[at + d]] = [next[at + d], next[at]];
              s.recolorAll(next);
              setAt(at + d);
              setWas(null);
            }}
          />
        )}
      </>
      <Check
        label="Keep these colors for the next piece"
        on={s.panel.colors.length > 0}
        onToggle={on => s.keepColors(on ? palette : [])}
      />
      <>
        <div className="ctl palettes" role="group" aria-label="Palettes">
          <span className="ctl-name">Palettes</span>
          <div>
            {PALETTE_PRESETS.map(p => (
              <button
                key={p.name}
                aria-pressed={isPresetPalette(p, palette)}
                onClick={() => s.recolorAll(p.colors.map(toHex))}
              >
                <span aria-hidden="true">
                  {p.colors.map(c => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {p.name}
              </button>
            ))}
          </div>
        </div>
      </>
      <Choice
        label="Finish"
        value={s.panel.geo.finish}
        options={[['none', 'None'], ...named(FINISHES, FINISH_NAMES), RANDOM]}
        onPick={finish => s.edit({ finish })}
      />
    </>
  );
}

/* ---------- the other layers ---------- */

function ShapePanel({ s }) {
  const geo = s.panel.geo;
  const flat = geo.style !== 'lattice' && geo.style !== 'random';
  if (!s.facts.shapes)
    return (
      <div className="empty">
        <p>This piece came up without shapes. A few always do, to let the nebula and stars show.</p>
        <button className="second" onClick={() => s.addShapes()}>
          Add shapes
        </button>
      </div>
    );
  return (
    <>
      <Choice
        label="Style"
        value={geo.style}
        options={[...named(GEOMETRY_STYLES), RANDOM]}
        onPick={style => s.edit({ style })}
      />
      <Slide s={s} label="Symmetry" keys="coherence" min={0} max={1} steps={100} format={pct} />
      <Slide s={s} label="Amount" keys="density" min={0.1} max={1} steps={100} format={pct} />
      <Slide
        s={s}
        label="Scale"
        keys={['scaleMin', 'scaleMax']}
        min={0}
        max={1}
        steps={100}
        format={pct}
      />
      <More>
        <Slide s={s} label="Sides" keys={['pointsMin', 'pointsMax']} min={3} max={12} off={flat} />
        <Slide s={s} label="Rings" keys={['ringsMin', 'ringsMax']} min={1} max={6} off={flat} />
        <Slide
          s={s}
          label="Pieces with shapes"
          keys="chance"
          min={0}
          max={1}
          steps={100}
          format={pct}
        />
      </More>
    </>
  );
}

function StarPanel({ s }) {
  const geo = s.panel.geo;
  const is = (...list) => list.includes(geo.starStyle) || geo.starStyle === 'random';
  const flip = (label, key) => (
    <Check label={label} on={geo[key]} onToggle={v => s.edit({ [key]: v })} />
  );
  return (
    <>
      <Choice
        label="Telescope"
        value={geo.starType}
        options={[...named(TELESCOPES), RANDOM]}
        onPick={starType => s.edit({ starType })}
      />
      <Choice
        label="Style"
        value={geo.starStyle}
        options={[...named(STAR_STYLES), RANDOM]}
        onPick={starStyle => s.edit({ starStyle })}
      />
      <Slide s={s} label="Spikes" keys="starLength" min={1.3} max={5} steps={10} format={times} />
      {flip('In front of the shapes', 'starsOnTop', 'In front')}
      {flip('Constellations', 'starLinks')}
      <More>
        {geo.starLinks && (
          <Slide
            s={s}
            label="Line strength"
            keys="starLines"
            min={0.05}
            max={0.6}
            steps={100}
            format={pct}
          />
        )}
        <Slide
          s={s}
          label="Detail"
          keys="starDetail"
          min={0.5}
          max={2.5}
          steps={10}
          format={times}
        />
        {is('photo', 'pixel') && (
          <Slide s={s} label="Ripple" keys="starRipple" min={0} max={1} steps={100} format={pct} />
        )}
        <Slide
          s={s}
          label="Effects"
          keys="starEffects"
          min={0.1}
          max={1}
          steps={100}
          format={pct}
        />
        <Slide s={s} label="Fade out" keys="starFade" min={0} max={1} steps={100} format={pct} />
        {is('photo') && geo.starType !== 'hubble' && flip('Round halo', 'starRound')}
      </More>
    </>
  );
}

function NebulaPanel({ s }) {
  const geo = s.panel.geo;
  const edges = v => (v ? `${v < 0 ? 'Soft' : 'Sharp'} ${pct(Math.abs(v))}` : 'Normal');
  return (
    <>
      <Choice
        label="Amount"
        value={geo.nebulaAmount}
        options={[...named(NEBULA_AMOUNTS), ['auto', 'Random']]}
        onPick={nebulaAmount => s.edit({ nebulaAmount })}
      />
      {geo.nebulaAmount !== 'none' && (
        <>
          <Choice
            label="Shape"
            value={geo.nebulaShape}
            options={[...named(NEBULA_SHAPES), RANDOM]}
            onPick={nebulaShape => s.edit({ nebulaShape })}
          />
          <Choice
            label="Style"
            value={geo.nebulaStyle}
            options={[...named(NEBULA_STYLES, { paper: 'Cut paper' }), RANDOM]}
            onPick={nebulaStyle => s.edit({ nebulaStyle })}
          />
          <Check
            label="In front of the shapes"
            on={geo.nebulaFront}
            onToggle={nebulaFront => s.edit({ nebulaFront })}
          />
          <More>
            <Slide
              s={s}
              label="Size"
              keys="nebulaSize"
              min={0.5}
              max={2}
              steps={10}
              format={times}
            />
            <Slide
              s={s}
              label="Edges"
              keys="nebulaEdges"
              min={-1}
              max={1}
              steps={10}
              format={edges}
            />
            <Check
              label="Match the star colors"
              on={geo.nebulaLinked}
              onToggle={nebulaLinked => s.edit({ nebulaLinked })}
            />
          </More>
        </>
      )}
    </>
  );
}

function FlightPanel({ flight, setFlight }) {
  const step = d => setFlight(f => ({ ...f, seconds: Math.min(60, Math.max(5, f.seconds + d)) }));
  return (
    <>
      <>
        <div className="ctl stepper">
          <span className="ctl-name">Loop length</span>
          <span>
            <button onClick={() => step(-1)} disabled={flight.seconds <= 5} aria-label="Shorter">
              −
            </button>
            <span className="data">{flight.seconds}s</span>
            <button onClick={() => step(1)} disabled={flight.seconds >= 60} aria-label="Longer">
              +
            </button>
          </span>
        </div>
      </>
      <Check
        label="Ease in and out of each loop"
        on={flight.ramp}
        onToggle={ramp => setFlight(f => ({ ...f, ramp }))}
      />
      <Check
        label="Fly the logo through"
        on={flight.logo}
        onToggle={logo => setFlight(f => ({ ...f, logo }))}
      />
    </>
  );
}

// Where the camera is through one loop: the ramp's own curve
function RampPlot({ ramp }) {
  const d = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    return `${i ? 'L' : 'M'}${(t * 100).toFixed(1)} ${(96 - (ramp ? rampTime(t, 1, RAMP_FLOOR_3D) : t) * 92).toFixed(1)}`;
  }).join('');
  return (
    <svg className="plot" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* ---------- the plate ---------- */

/** @param {{ s: any, flight: any, hidden?: boolean, onUp?: (design: any) => void }} props */
export function Flight({ s, flight, hidden = false, onUp }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => setPaused(false), [s.design.seed]);
  const [broken, setBroken] = useState(false);
  const logo = useMemo(
    () => (flight.logo ? generateLogoMark(s.design, { palette: s.design.colors }) : null),
    [flight.logo, s.design]
  );
  if (broken)
    return <p className="flight-note">Animations need WebGL, which this browser refused.</p>;
  return (
    <div className="flight" data-hidden={hidden || undefined}>
      <Animation3DPreview
        design={s.design}
        cycleDuration={flight.seconds}
        speedRamp={flight.ramp}
        logoMark={logo}
        paused={paused || hidden}
        onClick={() => setPaused(p => !p)}
        onInitError={() => {
          setBroken(true);
          onUp?.(s.design);
        }}
        onSceneReady={() => onUp?.(s.design)}
      />
      {paused && <span className="data flight-note">Paused</span>}
    </div>
  );
}

/* ---------- recent pieces, as a contact sheet ---------- */

const thumbs = new Map();
function Contact({ s }) {
  const { recentDesigns } = useStudio();
  const [, bump] = useState(0);
  useEffect(() => {
    let on = true;
    (async () => {
      const keys = recentDesigns.map(e => recentDesignKey(e.design));
      for (const [k, url] of thumbs)
        if (!keys.includes(k)) {
          URL.revokeObjectURL(url);
          thumbs.delete(k);
        }
      for (const [i, k] of keys.entries()) {
        if (thumbs.has(k)) continue;
        const { seed, colors, settings } = recentDesigns[i].design;
        const blob = await s.renderDesignBlob(pinned(seed, colors, settings), 256, 144, {
          priority: 0
        });
        if (!blob || thumbs.has(k)) continue;
        thumbs.set(k, URL.createObjectURL(blob));
        if (!on) return;
        bump(n => n + 1);
      }
    })().catch(e => console.warn('Recent thumbnails failed:', e));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentDesigns]);
  return (
    <div className="contact" role="group" aria-label="Recent pieces">
      {recentDesigns.map(e => {
        const url = thumbs.get(recentDesignKey(e.design));
        return (
          <button
            key={e.id}
            aria-pressed={isSameDesign(e.design, s.design)}
            aria-label={`Back to ${nameOf(e.design.seed)}`}
            onClick={() => s.recall(e.design)}
          >
            {url && <img src={url} alt="" />}
          </button>
        );
      })}
    </div>
  );
}

// Its tab on a phone: a strip of frames
const RecentPic = () => (
  <svg className="plot" viewBox="0 0 60 30" aria-hidden="true">
    <path
      d="M10 8h11v14H10zM24.5 8h11v14h-11zM39 8h11v14H39z"
      fill="none"
      stroke="currentColor"
      vectorEffect="non-scaling-stroke"
    />
  </svg>
);

/* ---------- download ---------- */

function DownloadPanel({ sheet, setSheet, dims }) {
  return (
    <>
      <>
        <div className="ctl ratios" role="group" aria-label="Ratio">
          <span className="ctl-name">Ratio</span>
          <div>
            {Object.entries(RATIOS).map(([k, [a, b]]) => (
              <button
                key={k}
                aria-pressed={sheet.ratio === k}
                onClick={() => setSheet(v => ({ ...v, ratio: k }))}
              >
                <span>
                  <i style={{ aspectRatio: `${a} / ${b}`, [a >= b ? 'width' : 'height']: 38 }} />
                </span>
                <span className="data">{k}</span>
              </button>
            ))}
          </div>
        </div>
      </>
      <Choice
        label="Size"
        value={sheet.size}
        options={[
          ['1080p', SIZE_LABELS['1080p']],
          ['4k', SIZE_LABELS['4k']]
        ]}
        onPick={size => setSheet(v => ({ ...v, size }))}
      />
      <Choice
        label="Format"
        value={sheet.format}
        options={[
          ['jpg', 'JPG'],
          ['png', 'PNG']
        ]}
        onPick={format => setSheet(v => ({ ...v, format }))}
      />
      <>
        <p className="ctl">
          <span className="ctl-name">File</span>
          <span className="data">
            {dims.width} × {dims.height}
          </span>
        </p>
      </>
    </>
  );
}

/* ---------- the page ---------- */

const KEYS = {
  color: ['finish'],
  shapes: [
    'style',
    'coherence',
    'density',
    'scaleMin',
    'scaleMax',
    'pointsMin',
    'pointsMax',
    'ringsMin',
    'ringsMax',
    'chance'
  ],
  stars: [
    'starType',
    'starStyle',
    'starLength',
    'starsOnTop',
    'starLinks',
    'starLines',
    'starDetail',
    'starRipple',
    'starEffects',
    'starFade',
    'starRound'
  ],
  nebula: [
    'nebulaAmount',
    'nebulaShape',
    'nebulaStyle',
    'nebulaFront',
    'nebulaSize',
    'nebulaEdges',
    'nebulaLinked'
  ]
};
// Tabs whose changes can be drawn before they are printed
const LINED = { shapes: 'shapes', stars: 'stars' };
const DOING = { plot: 'Plotting', ink: 'Printing', stars: 'Printing' };

/** @param {{ site: any }} props */
export default function Studio({ site }) {
  const { chosenSettings, setChosenSettings, recordRecentDesign } = useStudio();
  const [tab, setTab] = useState('shapes');
  const [flying, setFlying] = useState(false);
  const [flight, setFlight] = useState({ seconds: 5, ramp: true, logo: false });
  // Opened from an animation in the gallery: the same loop, still flying
  const { takeFlight } = site;
  useEffect(() => {
    const f = takeFlight();
    if (!f) return;
    setFlight(f);
    setFlying(true);
    setTab('flight');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(null);
  const [sure, setSure] = useState(false);
  // On a phone: the settings are out, or the whole ticket is put away
  const [open, setOpen] = useState(false);
  const [tucked, setTucked] = useState(false);
  const card = useRef(null);
  // What the controls show. `loaded` is a piece that was not made from your settings (a Shuffle, a
  // recent one); it only becomes yours once `edited`.
  const [panel, setPanel] = useState(() => {
    // A piece can arrive from another page already rerolled or shuffled: then it is a loaded one
    const { seed, colors, settings } = site.design;
    const mine = pinned(seed, colors, { geometry: chosenSettings.geometry });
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
  const { design, facts: f, phase, inks } = site;
  const palette = useMemo(() => design.colors.map(toHex), [design]);

  const keep = p => {
    setPanel(p);
    if (!p.loaded) setChosenSettings({ colors: p.colors, geometry: p.geo });
  };
  // A piece states whether it has shapes. A loaded one must not have that coin tossed again, and
  // `present` is set when shapes were asked for on a piece that came up without any.
  const geometryOf = p => {
    const present = p.present ?? (p.loaded ? design.settings?.geometry?.present : undefined);
    return present === undefined ? p.geo : { ...p.geo, present };
  };
  const madeOf = p => pinned(design.seed, p.inks ?? palette, { geometry: geometryOf(p) });
  const tune = next => {
    const { inks: _inks, ...rest } = next;
    keep({ ...rest, edited: true });
    // The line work is up at once, whatever the print takes
    if (!next.inks && LINED[tab])
      setGuide({
        layer: LINED[tab],
        seed: design.seed,
        colors: design.colors,
        settings: { geometry: geometryOf(next) }
      });
    site.make('tune', () => madeOf(next));
  };
  const committed = useRef(true);
  const s = {
    ...site,
    panel,
    palette,
    edit: patch => {
      committed.current = true;
      tune({ ...panel, geo: { ...panel.geo, ...patch } });
    },
    // Dragging: the readout and the line work follow, nothing is printed
    plot: patch => {
      const geo = { ...panel.geo, ...patch };
      committed.current = false;
      setPanel({ ...panel, geo });
      const layer = 'starLength' in patch ? 'stars' : tab === 'shapes' ? 'shapes' : null;
      if (layer)
        setGuide({
          layer,
          seed: design.seed,
          colors: design.colors,
          settings: { geometry: geometryOf({ ...panel, geo }) }
        });
    },
    // Let go where it started: no change event comes, so take the line work down here
    dropPlot: () => window.setTimeout(() => !committed.current && setGuide(null), 60),
    addShapes: patch => tune({ ...panel, present: true, geo: { ...panel.geo, ...patch } }),
    recolorAll: list => tune({ ...panel, colors: list, inks: list }),
    keepColors: colors => keep({ ...panel, colors, edited: true }),
    recall: d => {
      if (isSameDesign(d, design)) return;
      setPanel({
        geo: { ...getGeometrySettings(d.settings), chance: panel.geo.chance },
        colors: chosenSettings.colors,
        loaded: true,
        edited: false
      });
      site.make('new', () => pinned(d.seed, d.colors, d.settings));
    }
  };
  // The print is down: the line work over it has done its job
  useEffect(() => {
    setGuide(null);
  }, [site.inkedDesign]);
  useEffect(() => {
    if (phase === 'done') recordRecentDesign(design);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, design]);
  useEffect(() => setSure(false), [tab]);

  const reroll = layer => {
    if (layer === 'color') {
      // Only this piece's colors: whether they are kept for the next one stays as it was
      const list = rollColors(palette.length);
      tune({ ...panel, colors: panel.colors.length ? list : [], inks: list });
    } else (layer === 'shapes' ? s.addShapes : s.edit)(REROLL[layer]());
  };
  // What the next Generate is made from, and what Shuffle starts from
  const own =
    panel.loaded && !panel.edited
      ? { geo: { ...chosenSettings.geometry }, colors: chosenSettings.colors }
      : { geo: panel.geo, colors: panel.colors };
  const makeNew = () => {
    const seed = readySeed(own.geo);
    return pinned(seed, colorsForNewWork(seed, own.colors).colors, { geometry: own.geo });
  };
  const makeHack = () => {
    const mine = { colors: chosenSettings.colors, geometry: chosenSettings.geometry };
    const p = shuffleDesign(mine);
    const seed = readySeed(p.geometry);
    const colors = p.colors ?? colorsForNewWork(seed, mine.colors).colors;
    return { p, mine, next: pinned(seed, colors, { geometry: p.geometry }) };
  };
  const generate = () => {
    keep({ ...own, loaded: false, edited: false });
    site.make('new', makeNew);
  };
  const shuffle = () => {
    const { p, mine, next } = makeHack();
    setPanel({
      geo: { ...getGeometrySettings(next.settings), chance: mine.geometry.chance },
      colors: mine.colors,
      loaded: true,
      edited: false
    });
    site.make('hack', () => ({ design: next, taken: overrides(p, mine), mine }));
  };
  const reset = () => {
    if (!sure) return setSure(true);
    setSure(false);
    const geo = { ...panel.geo };
    for (const k of KEYS[tab]) geo[k] = STUDIO_DEFAULT_GEOMETRY_SETTINGS[k];
    return tune({ ...panel, geo, ...(tab === 'color' ? { colors: [] } : null) });
  };

  const ratio = sheet?.ratio ?? '16:9';
  const [a, b] = RATIOS[ratio] ?? [4, 3];
  const dims = dimsFor(sheet?.ratio ?? '16:9', sheet?.size === '1080p' ? 1080 : 2160);
  const download = async () => {
    setBusy(true);
    try {
      let blob = await site.renderDesignBlob(design, dims.width, dims.height);
      if (sheet.format === 'png') {
        const img = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        [c.width, c.height] = [img.width, img.height];
        c.getContext('2d').drawImage(img, 0, 0);
        img.close();
        blob = await new Promise(done => c.toBlob(done, 'image/png'));
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = imageFileName(
        f.name.replace(/ /g, ''),
        dims.width,
        dims.height,
        sheet.format
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch (e) {
      console.warn('Download failed:', e);
    }
    setBusy(false);
  };

  // The flight under the plate: which piece is up and playing, and who is waiting for one
  const aloft = useRef({ design: null, wait: [] }).current;
  const aired = flying && !sheet;
  const [mounted, setMounted] = useState(aired);
  if (aired && !mounted) setMounted(true);
  const air = {
    on: aired,
    ready: d =>
      aloft.design === d ? Promise.resolve() : new Promise(go => aloft.wait.push([d, go])),
    // The still is down over it
    landed: () => {
      aloft.design = null;
      setMounted(false);
    }
  };
  const onUp = d => {
    aloft.design = d;
    aloft.wait = aloft.wait.filter(([want, go]) => want !== d || go());
  };
  const inked = phase !== 'plot';
  // A reroll or an edit goes straight to ink, with the stars already in it
  const starred = phase !== 'plot' && (phase !== 'ink' || site.isTune());
  const plates = [
    [
      'color',
      'Color',
      `${f.palette.length} colors`,
      <ShareBar key="p" palette={f.palette} shares={inked ? site.shares : null} />
    ],
    [
      'shapes',
      'Shapes',
      f.shapes ? (
        <>
          <Count value={f.shapes} /> in {f.style}
        </>
      ) : (
        'None'
      ),
      <Blueprint key={f.seed} cfg={f.cfg} />
    ],
    [
      'stars',
      'Stars',
      <>
        {f.starStyle} by {f.scope}
      </>,
      site.rest === site.shown && <StarClose key={f.seed} cfg={f.cfg} />
    ],
    [
      'nebula',
      'Nebula',
      f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`,
      site.rest === site.shown && <GasPlot key={f.seed} design={site.shown} />
    ],
    ...(flying
      ? [['flight', 'Flight', `${flight.seconds}s loop`, <RampPlot key="p" ramp={flight.ramp} />]]
      : []),
    ...(site.phone ? [['recent', 'Recent', '', <RecentPic key="r" />]] : [])
  ];
  const on = plates.find(p => p[0] === tab) ?? plates[1];
  const Panel = { color: ColorPanel, shapes: ShapePanel, stars: StarPanel, nebula: NebulaPanel }[
    on[0]
  ];
  const mode = fly => {
    setFlying(fly);
    setSheet(null);
    setTab(t => (fly ? 'flight' : t === 'flight' ? 'shapes' : t));
  };

  const plate = (
    <div
      className="window"
      // On a phone a tap on the artwork puts the controls away, or brings them back
      onClickCapture={
        site.phone && !sheet
          ? e => {
              e.stopPropagation();
              setTucked(v => !v);
            }
          : undefined
      }
    >
      <div
        className="fit plate"
        data-free={(site.phone && !sheet) || undefined}
        style={/** @type {any} */ ({ '--a': a, '--b': b })}
      >
        <Marks />
        <Plate
          design={design}
          renderDesignBlob={site.renderDesignBlob}
          isTune={site.isTune}
          isHack={site.isHack}
          onPhase={site.onPhase}
          air={air}
        />
        <Guide guide={guide} />
        <Takeover phase={phase} taken={site.taken} air={aired} />
        {mounted && <Flight s={s} flight={flight} onUp={onUp} />}
        <div className="colorbar">
          <ShareBar palette={inks} shares={inked ? site.shares : null} label={inked} />
        </div>
      </div>
    </div>
  );
  const title = (
    <div className={`piece ${inked ? '' : 'lined'}`}>
      <Emblem seed={f.seed} palette={f.palette} size={40} />
      <div>
        <h1>
          <Set text={f.name} />
        </h1>
        <span className="data">
          <Set text={phase === 'hack' ? 'override' : f.seed} />
        </span>
      </div>
    </div>
  );
  const modes = (
    <div className="mode" role="group" aria-label="Still or animation">
      <button aria-pressed={!flying} onClick={() => mode(false)}>
        Still
      </button>
      <button aria-pressed={flying} onClick={() => mode(true)}>
        Animation
      </button>
    </div>
  );
  const tabs = (
    <div className="seps" role="tablist" aria-label="Layers">
      {plates.map(([id, name, , art], i) => (
        <button
          key={id}
          role="tab"
          id={`sep-${id}`}
          aria-selected={id === on[0]}
          aria-controls="ticket"
          onClick={() => setTab(id)}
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
  const actions = (
    <div className="actions">
      {sheet ? (
        <Press className="primary" onClick={download} aria-busy={busy} disabled={busy}>
          <Set text={busy ? 'Preparing' : `Download ${sheet.format.toUpperCase()}`} />
        </Press>
      ) : (
        <>
          <Press className="primary" onClick={generate} aria-busy={site.waiting}>
            <Set text={(site.waiting && DOING[phase]) || 'Generate'} />
          </Press>
          <Press className="second" onClick={shuffle}>
            Shuffle
          </Press>
          <Press className="second" aria-pressed={site.saved} onClick={site.save}>
            <Set text={site.saved ? 'Saved' : 'Save'} />
          </Press>
          <Press
            className="second"
            onClick={() => setSheet({ ratio: '16:9', size: '4k', format: 'jpg' })}
          >
            Download
          </Press>
        </>
      )}
    </div>
  );
  const again = Panel && (
    <button className="textlink" onClick={() => reroll(on[0])}>
      Reroll
    </button>
  );
  const back = Panel && (
    <button className="textlink" onClick={reset} onBlur={() => setSure(false)}>
      {sure ? 'Reset for sure?' : 'Reset'}
    </button>
  );
  const panelNow = Panel ? <Panel s={s} /> : <FlightPanel flight={flight} setFlight={setFlight} />;

  // While a slider is being dragged the ticket clears away around it, so what it does can be seen
  const clear = e => {
    const input = e.target;
    if (input.type !== 'range' || !card.current.dataset.touched) return;
    const row = input.closest('.hsl, .ctl');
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
  if (site.phone)
    return (
      <section
        className="studio over hero-proof"
        data-phase={phase}
        data-open={open || undefined}
        data-tucked={(tucked && !sheet) || undefined}
        data-sheet={!!sheet || undefined}
      >
        {plate}
        <div className="away" inert={!tucked || !!sheet}>
          <span>
            <Emblem seed={f.seed} palette={f.palette} size={22} />
            {f.name}
          </span>
          <Press className="primary" onClick={generate} aria-busy={site.waiting}>
            Generate
          </Press>
        </div>
        <div
          className="slip"
          ref={card}
          inert={tucked && !sheet}
          onPointerDown={() => (card.current.dataset.touched = 'yes')}
          onInput={clear}
          onPointerUp={settle}
          onPointerCancel={settle}
        >
          {sheet ? (
            <div className="getit">
              <header>
                <h2>Download</h2>
                <span className="data">
                  {dims.width} × {dims.height}
                </span>
                <button className="textlink" onClick={() => setSheet(null)}>
                  Back
                </button>
              </header>
              <DownloadPanel sheet={sheet} setSheet={setSheet} dims={dims} />
            </div>
          ) : (
            <>
              {modes}
              <div className="fold" data-out={!open || undefined} inert={open}>
                <div>
                  <div className="about">
                    {title}
                    <button className="textlink" aria-pressed={site.saved} onClick={site.save}>
                      <Set text={site.saved ? 'Saved' : 'Save'} />
                    </button>
                    <button
                      className="textlink"
                      onClick={() => setSheet({ ratio: '16:9', size: '4k', format: 'jpg' })}
                    >
                      Download
                    </button>
                  </div>
                </div>
              </div>
              <div className="fold" data-out={open || undefined} inert={!open}>
                <div>
                  {tabs}
                  <div className="now">
                    <span className="data">{on[2] || 'Your last nine'}</span>
                    {again}
                    {back}
                  </div>
                  <div
                    className="settings"
                    id="ticket"
                    role="tabpanel"
                    aria-labelledby={`sep-${on[0]}`}
                    key={on[0]}
                  >
                    {on[0] === 'recent' ? <Contact s={s} /> : panelNow}
                  </div>
                </div>
              </div>
            </>
          )}
          <div className="actions">
            {sheet ? (
              <Press className="primary" onClick={download} aria-busy={busy} disabled={busy}>
                <Set text={busy ? 'Preparing' : `Download ${sheet.format.toUpperCase()}`} />
              </Press>
            ) : (
              <>
                <Press className="primary" onClick={generate} aria-busy={site.waiting}>
                  <Set text={(site.waiting && DOING[phase]) || 'Generate'} />
                </Press>
                <Press className="second" onClick={shuffle}>
                  Shuffle
                </Press>
                <Press className="second" aria-expanded={open} onClick={() => setOpen(v => !v)}>
                  <Set text={open ? 'Done' : 'Settings'} />
                </Press>
              </>
            )}
          </div>
        </div>
      </section>
    );

  return (
    <section className="studio hero-proof" data-phase={phase}>
      <div className="bench">
        {plate}
        <div className="understrip">
          {title}
          <Contact s={s} />
        </div>
      </div>

      <div className="rail-proof">
        {sheet ? (
          <div className="ticket" key="sheet">
            <header>
              <h2>Download</h2>
              <button className="textlink" onClick={() => setSheet(null)}>
                Back
              </button>
            </header>
            <DownloadPanel sheet={sheet} setSheet={setSheet} dims={dims} />
          </div>
        ) : (
          <>
            {modes}
            {tabs}
            <div
              className="ticket"
              id="ticket"
              role="tabpanel"
              aria-labelledby={`sep-${on[0]}`}
              key={on[0]}
            >
              <header>
                <span className="data">{on[2]}</span>
                {again}
                {back}
              </header>
              {panelNow}
            </div>
          </>
        )}
        {actions}
      </div>
    </section>
  );
}
