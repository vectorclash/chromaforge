// A piece taken apart, over its own picture: its three layers along the bottom edge, and each of them, pressed, in
// place of the whole. Out of sight until the picture is touched; a tab in the corner says they are there, and the
// first pieces opened on a visit show them for a moment.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import StarField from '../../components/Canvas/StarField';
import { generateArtwork } from '../../render/generateArtwork';
import { NEBULA_PIXELS_LITE, prepareNebula } from '../../render/nebula';
import renderArtwork from '../../render/renderArtwork';
import { calm, tempo } from '../motion';
import { Blueprint } from '../studio/pictures';

const LAYERS = ['shapes', 'stars', 'nebula'];
const PEEKS = 2; // how many pieces show them by themselves on a visit
const PEEK = 1.7; // seconds
let peeked = 0;

const put = (canvas, img) => {
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d').drawImage(img, 0, 0);
};

// Which layer is which in `layer`, in the order they are always shown
export const layerId = i => LAYERS[i];

// The layers at the size of the picture, so each lies exactly where it does in the piece
export function Sheets({ design, layer: wanted }) {
  const box = useRef(null);
  const stars = useRef(null);
  const gas = useRef(null);
  const [cfg, setCfg] = useState(null);
  // One pressed before it is drawn comes up once it is
  const [ready, setReady] = useState({ of: null, ids: [] });
  // The one that was up leaves by the top as the next comes from under it
  const [last, setLast] = useState({ layer: null, was: null });
  const there = ready.of === design && ready.ids.includes(wanted);
  const layer = there || !wanted ? wanted : last.layer;
  if (last.layer !== layer) setLast({ layer, was: last.layer });
  useEffect(() => {
    let on = true;
    // Each in a task of its own, and none before the blocks have finished moving
    const later = ms => new Promise(r => setTimeout(r, ms));
    (async () => {
      await later(320 * tempo());
      if (!on) return;
      const px = Math.min(
        1200,
        Math.round(box.current.clientWidth * Math.min(2, devicePixelRatio))
      );
      const made = generateArtwork(design.seed, px, px, design.colors, design.settings, {
        nebulaPixels: NEBULA_PIXELS_LITE
      });
      setCfg(made);
      setReady({ of: design, ids: ['shapes'] });
      await later(30);
      if (!on) return;
      put(stars.current, StarField(made.starFieldConfig));
      setReady({ of: design, ids: ['shapes', 'stars'] });
      await prepareNebula(made);
      if (!on) return;
      put(
        gas.current,
        renderArtwork({
          ...made,
          geometryConfig: null,
          starFieldConfig: { ...made.starFieldConfig, stars: [], smallStars: [] }
        })
      );
      setReady({ of: design, ids: LAYERS });
    })().catch(() => {});
    return () => {
      on = false;
    };
  }, [design]);
  const what = {
    shapes: cfg && <Blueprint cfg={cfg} />,
    stars: <canvas ref={stars} className="plot" />,
    nebula: <canvas ref={gas} className="plot" />
  };
  return (
    <div className="sheets" ref={box} aria-hidden="true">
      {LAYERS.map(id => (
        <div
          key={id}
          className={`sheet sheet-${id}`}
          data-is={id === layer ? 'on' : id === last.was ? 'was' : undefined}
        >
          {what[id]}
        </div>
      ))}
    </div>
  );
}

/**
 * @param {{ design: any, layers: any[], open: boolean, setOpen: (v: boolean) => void, layer: string | null,
 *   setLayer: (id: string) => void, touched: boolean }} props `touched`: they already know
 */
export function Apart({ design, layers, open, setOpen, layer, setLayer, touched }) {
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    if (touched || calm() || peeked >= PEEKS) return undefined;
    peeked++;
    const a = setTimeout(() => setPeek(true), 500 * tempo());
    const b = setTimeout(() => setPeek(false), (0.5 + PEEK) * 1000 * tempo());
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      setPeek(false);
    };
  }, [design, touched]);
  const up = open || peek;
  const words = useMemo(() => layers.map(([name, note]) => `${name}, ${note}`), [layers]);
  return (
    <div className="apart" data-up={up || undefined}>
      <button
        type="button"
        className="apart-tab"
        aria-expanded={open}
        aria-label={open ? 'Put the piece back together' : 'Take the piece apart'}
        onClick={() => setOpen(!open)}
      >
        <i />
        <i />
        <i />
      </button>
      <div className="apart-row" role="group" aria-label="Layers" inert={!up}>
        {layers.map(([name, , art, short], i) => (
          <button
            type="button"
            key={name}
            aria-pressed={layer === LAYERS[i]}
            aria-label={words[i]}
            onClick={() => setLayer(LAYERS[i])}
          >
            <span className="apart-art">{art}</span>
            <span className="apart-name">
              {name}
              <span className="data">{short}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
