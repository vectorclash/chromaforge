// What is in each of the studio's panels. `s` is the studio: `s.edit(patch)` changes settings and prints, `s.plot`
// follows a drag with line work only.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import SettingsRange from '../../components/ui/SettingsRange';
import { useStudio } from '../../context/StudioContext';
import { RATIOS, SIZE_LABELS, imageSizesFor } from '../../lib/downloadOptions';
import { recentDesignKey } from '../../lib/recentDesigns';
import {
  FINISHES,
  GEOMETRY_STYLES,
  NEBULA_AMOUNTS,
  SYMMETRY_MODES,
  isSameDesign
} from '../../render/designSettings';
import { NEBULA_PIXELS_LITE } from '../../render/nebula';
import { NEBULA_SHAPES } from '../../render/nebulaShapes';
import { NEBULA_STYLES } from '../../render/nebulaStyles';
import { PALETTE_PRESETS, isPresetPalette } from '../../render/palettePresets';
import { paletteOf } from '../found';
import { STAR_STYLES, TELESCOPES } from '../../render/starLayers';
import { Button, Check, Choice, Fold, Grow, Shares, Slide, Stepper, useGlides } from '../parts';
import { Bars } from '../SavedPic';
import { color } from '../tokens';
import { DRAWN, giveName, nameOf } from './pictures';
import { suggest } from './reroll';
import { build, toHex } from './usePiece';

const cap = v => v.charAt(0).toUpperCase() + v.slice(1);
const named = (list, names = {}) => list.map(v => [v, names[v] ?? cap(v)]);
const RANDOM = ['random', 'Random'];
const pct = v => `${Math.round(v * 100)}%`;
const times = v => `${v.toFixed(1)}×`;
const FINISH_NAMES = {
  partial: 'Partial recolor',
  tint: 'Tint',
  saturate: 'Stronger colors',
  recolour: 'Recolor'
};

// A slider on one setting, or on the two ends of a range (`keys`)
/** @param {any} props */
function Setting({ s, keys, dealt, ...rest }) {
  const list = [].concat(keys);
  // Dealt per piece until it is moved: `dealt` is what this one got
  const now = k => (s.panel.geo[k] === 'random' ? dealt : s.panel.geo[k]);
  const patch = v => (list.length > 1 ? { [list[0]]: v[0], [list[1]]: v[1] } : { [list[0]]: v });
  return (
    <Slide
      {...rest}
      value={list.length > 1 ? list.map(now) : now(list[0])}
      onDrag={v => s.plot(patch(v))}
      onCommit={v => s.edit(patch(v))}
      onRelease={s.dropPlot}
    />
  );
}

/* ---------- color ---------- */

const HEX = /^#?([0-9a-f]{6})$/i;

function Tray({ inks, at, was, setDraft, commit, onRemove, onMove, onDone }) {
  const c = inks[at];
  const [hsl, setHsl] = useState(() => tinycolor(c).toHsl());
  const [text, setText] = useState(c);
  // Kept apart from the ink, since a gray has no hue of its own to read back
  useEffect(() => {
    setText(c);
    setHsl(v => (toHex(v) === c ? v : tinycolor(c).toHsl()));
  }, [c]);
  // New ones each time the tray opens or another color changes, and still while it is open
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
      {slide(
        'l',
        'Light',
        100,
        `linear-gradient(90deg, ${color.black[0]}, ${css({ ...hsl, l: 0.5 })}, ${color.white[0]})`
      )}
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

export function ColorPanel({ s }) {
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
    s.recolorAll([...palette, suggest(palette, -1, 1)[0]]);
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
        <Grow>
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
        </Grow>
      </>
      <Choice
        label="Chaotic colors"
        value={s.panel.geo.coloring}
        options={[
          ['palette', 'None'],
          ['wild', 'Shapes'],
          ['chaos', 'Everything']
        ]}
        onPick={coloring => s.edit({ coloring })}
      />
      {/* Everything chaotic keeps to no colors, so there are none to keep */}
      {s.panel.geo.coloring !== 'chaos' && (
        <Check
          label="Keep these colors for the next piece"
          on={s.panel.colors.length > 0}
          onToggle={on => s.keepColors(on ? palette : [])}
        />
      )}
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

export function ShapePanel({ s }) {
  const geo = s.panel.geo;
  if (!s.facts.shapes)
    return (
      <div className="empty">
        <p>This piece came up without shapes. A few always do, to let the nebula and stars show.</p>
        <Button onClick={() => s.addShapes()}>Add shapes</Button>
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
      <Grow>
        {s.facts.style === 'Lattice' && (
          <Choice
            label="Symmetry mode"
            value={geo.symmetryMode}
            options={[...named(SYMMETRY_MODES), RANDOM]}
            // At 0 every mode is the same loose shapes, so picking one there brings some symmetry with it
            onPick={symmetryMode =>
              s.edit({ symmetryMode, ...(geo.coherence === 0 ? { coherence: 'random' } : null) })
            }
          />
        )}
      </Grow>
      <Setting
        s={s}
        label="Symmetry"
        keys="coherence"
        dealt={s.facts.symmetry / 100}
        min={0}
        max={1}
        steps={100}
        format={pct}
      />
      <Setting s={s} label="Amount" keys="density" min={0.1} max={1} steps={100} format={pct} />
      <Setting
        s={s}
        label="Scale"
        keys={['scaleMin', 'scaleMax']}
        min={0}
        max={1}
        steps={100}
        format={pct}
      />
      <Fold title="Fine tune">
        {/* Only a lattice has them, and a control that can do nothing isn't shown */}
        <Grow>
          {s.facts.style === 'Lattice' && (
            <>
              <Setting s={s} label="Sides" keys={['pointsMin', 'pointsMax']} min={3} max={12} />
              <Setting s={s} label="Rings" keys={['ringsMin', 'ringsMax']} min={1} max={6} />
            </>
          )}
        </Grow>
        <Setting
          s={s}
          label="Pieces with shapes"
          keys="chance"
          min={0}
          max={1}
          steps={100}
          format={pct}
        />
      </Fold>
    </>
  );
}

export function StarPanel({ s }) {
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
      <Setting s={s} label="Amount" keys="starAmount" min={0.1} max={3} steps={10} format={times} />
      <Setting s={s} label="Size" keys="starSize" min={0.5} max={2} steps={10} format={times} />
      <Setting s={s} label="Stardust" keys="starDust" min={0} max={10} steps={10} format={times} />
      <Setting
        s={s}
        label="Clustering"
        keys="starCluster"
        min={0}
        max={1}
        steps={100}
        format={pct}
      />
      <Setting s={s} label="Spikes" keys="starLength" min={1.3} max={5} steps={10} format={times} />
      {flip('In front of the shapes', 'starsOnTop')}
      {flip('Constellations', 'starLinks')}
      <Fold title="Fine tune">
        <Grow>
          {geo.starLinks && (
            <Setting
              s={s}
              label="Line strength"
              keys="starLines"
              min={0.05}
              max={0.6}
              steps={100}
              format={pct}
            />
          )}
        </Grow>
        <Setting
          s={s}
          label="Detail"
          keys="starDetail"
          min={0.5}
          max={2.5}
          steps={10}
          format={times}
        />
        <Grow>
          {is('photo', 'pixel') && (
            <Setting
              s={s}
              label="Ripple"
              keys="starRipple"
              min={0}
              max={1}
              steps={100}
              format={pct}
            />
          )}
        </Grow>
        <Setting
          s={s}
          label="Effects"
          keys="starEffects"
          min={0.1}
          max={1}
          steps={100}
          format={pct}
        />
        <Setting s={s} label="Fade out" keys="starFade" min={0} max={1} steps={100} format={pct} />
        <Grow>{is('photo') && geo.starType !== 'hubble' && flip('Round halo', 'starRound')}</Grow>
      </Fold>
    </>
  );
}

export function NebulaPanel({ s }) {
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
      <Grow>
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
            <Fold title="Fine tune">
              <Setting
                s={s}
                label="Size"
                keys="nebulaSize"
                min={0.5}
                max={2}
                steps={10}
                format={times}
              />
              <Setting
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
            </Fold>
          </>
        )}
      </Grow>
    </>
  );
}

/* ---------- recent pieces, as a contact sheet ---------- */

const thumbs = new Map();
export function Contact({ s }) {
  const { recentDesigns } = useStudio();
  recentDesigns.forEach(e => e.savedTitle && giveName(e.design.seed, e.savedTitle));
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
        if (!on) return;
        if (thumbs.has(k)) continue;
        const { seed, colors, settings } = recentDesigns[i].design;
        const blob = await s
          .renderDesignBlob(build(seed, colors, settings), 256, 144, {
            priority: 0,
            highDensity: DRAWN,
            nebulaPixels: NEBULA_PIXELS_LITE
          })
          .catch(e => console.warn('Recent thumbnail failed:', e));
        if (blob && !thumbs.has(k)) thumbs.set(k, URL.createObjectURL(blob));
        // Said even when it was there already: the list before this one may have drawn it meanwhile, and that one
        // is no longer listening
        if (on) bump(n => n + 1);
      }
    })();
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentDesigns]);
  const strip = useRef(null);
  useGlides(strip, recentDesigns.map(e => e.id).join());
  return (
    <div className="contact" ref={strip} role="group" aria-label="Recent pieces">
      {recentDesigns.map((e, i) => {
        const url = thumbs.get(recentDesignKey(e.design));
        return (
          <button
            type="button"
            className="pic"
            key={e.id}
            aria-pressed={isSameDesign(e.design, s.design)}
            aria-label={`Back to ${nameOf(e.design.seed)}${e.savedId ? ', saved' : ''}`}
            onClick={() => s.recall(e)}
          >
            {s.bars && (
              <Bars id={e.id} palette={paletteOf(e.design).map(toHex)} nth={i} />
            )}
            {url && <img src={url} alt="" />}
          </button>
        );
      })}
    </div>
  );
}

// Its tab on a phone: a strip of frames
export const RecentPic = () => (
  <svg className="plot" viewBox="0 0 60 30" aria-hidden="true">
    <path
      d="M10 8h11v14H10zM24.5 8h11v14h-11zM39 8h11v14H39z"
      fill="none"
      stroke="currentColor"
      vectorEffect="non-scaling-stroke"
    />
  </svg>
);

export function FlightPanel({ flight, setFlight, max }) {
  return (
    <>
      <Stepper
        label="Loop length"
        min={5}
        max={max}
        value={flight.seconds}
        format={v => `${v}s`}
        onChange={seconds => setFlight({ ...flight, seconds })}
      />
      <Check
        label="Ease in and out of each loop"
        on={flight.ramp}
        onToggle={ramp => setFlight({ ...flight, ramp })}
      />
      <Check
        label="Fly the logo through"
        on={flight.logo}
        onToggle={logo => setFlight({ ...flight, logo })}
      />
    </>
  );
}

/* ---------- download ---------- */

function Side({ label, value, onCommit }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => {
    const n = parseInt(text, 10);
    if (n > 0) onCommit(n);
    else setText(String(value));
  };
  return (
    <label>
      <span className="ctl-name">{label}</span>
      <input
        className="data"
        inputMode="numeric"
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={done}
        onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

// `get`: the remembered choices (lib/studioPrefs image and video)
export function DownloadPanel({ get, set, flying, mobile, dims, note, fpsList, hasShapes }) {
  const vector = !flying && get.imageFormat === 'svg';
  const ratio = flying ? get.exportAspect : get.imageRatio;
  const pick = r => set(flying ? { exportAspect: r } : { imageRatio: r });
  const formats = [
    ['jpg', 'JPG'],
    ['png', 'PNG'],
    ['svg', 'SVG, shapes only']
  ];
  return (
    <>
      {!flying && (
        <Choice
          label="Format"
          value={get.imageFormat}
          options={formats}
          onPick={imageFormat => set({ imageFormat })}
        />
      )}
      {vector ? (
        <p className="ctl dim">
          {hasShapes
            ? 'The shapes as clean vectors, on a clear background. They scale to any size.'
            : 'This piece came up without shapes, so there is nothing to put in an SVG.'}
        </p>
      ) : (
        <>
          <div className="ctl ratios" role="group" aria-label="Ratio">
            <span className="ctl-name">Ratio</span>
            <div>
              {Object.entries(RATIOS).map(([k, [a, b]]) => (
                <button type="button" key={k} aria-pressed={ratio === k} onClick={() => pick(k)}>
                  <span>
                    <i style={{ aspectRatio: `${a} / ${b}`, [a >= b ? 'width' : 'height']: 34 }} />
                  </span>
                  <span className="data">{k}</span>
                </button>
              ))}
              {!flying && (
                <button
                  type="button"
                  aria-pressed={ratio === 'custom'}
                  onClick={() => pick('custom')}
                >
                  <span>
                    <i className="any" />
                  </span>
                  <span className="data">Any</span>
                </button>
              )}
            </div>
          </div>
          {ratio === 'custom' && !flying ? (
            <div className="ctl sides">
              <Side
                label="Width"
                value={get.customWidth}
                onCommit={customWidth => set({ customWidth })}
              />
              <Side
                label="Height"
                value={get.customHeight}
                onCommit={customHeight => set({ customHeight })}
              />
              {note && <p className="dim">{note}</p>}
            </div>
          ) : (
            !(flying && mobile) && (
              <Choice
                label="Size"
                value={flying ? get.exportSize : get.imageSize}
                options={(flying ? ['1080p', '4k'] : imageSizesFor(mobile)).map(v => [
                  v,
                  SIZE_LABELS[v]
                ])}
                onPick={v => set(flying ? { exportSize: v } : { imageSize: v })}
              />
            )
          )}
          {flying && (
            <Choice
              label="Frames a second"
              value={get.exportFps}
              options={fpsList.map(v => [v, String(v)])}
              onPick={exportFps => set({ exportFps })}
            />
          )}
          <p className="ctl">
            <span className="ctl-name">File</span>
            <span className="data">
              {dims.width} × {dims.height}
            </span>
          </p>
        </>
      )}
    </>
  );
}
