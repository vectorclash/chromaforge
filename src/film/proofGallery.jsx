// The gallery in Proof. Its color bar is the whole gallery: one stripe per piece, in order of hue,
// each in that piece's own colours. Drag it and the pieces nearest that color come to the front.
// Opening a piece shows it the way the rest of the site does, with its data and what you can do with
// it. Reads the live public designs; writes nothing.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { blockPalette } from '../adBuilder/blockType';
import { authorName } from '../components/ui/AuthorBadge';
import GalleryThumbnail from '../components/ui/GalleryThumbnail';
import SettingsRange from '../components/ui/SettingsRange';
import { useScrollLock } from '../hooks/useScrollLock';
import { getThumbnailUrl, listPublicDesigns } from '../lib/designs';
import { factsDesign, is3DAnimation, storedVideo } from '../lib/savedAnimation';
import { getGeometrySettings } from '../render/designSettings';
import { resolveDesignPalette } from '../render/resolvedPalette';
import {
  Blueprint,
  Emblem,
  GasPlot,
  ShareBar,
  StarClose,
  giveName,
  measure,
  useFacts
} from './artData';
import { Marks, Press, Set as Words } from './proofMotion';
import { Flight } from './proofStudio';
import { pinned } from './siteHero';

const PAGE = 24;
const inkOn = fill => (tinycolor(fill).getLuminance() > 0.3 ? '#0c0c0e' : '#ffffff');
const KINDS = [
  ['all', 'All'],
  ['lattice', 'Lattice'],
  ['mosaic', 'Mosaic'],
  ['flower', 'Flower'],
  ['golden', 'Golden'],
  ['animation', 'Animations']
];

/* ---------- the pieces ---------- */

// "CrystallineNadir-98f6" is "Crystalline Nadir"; a title someone typed is left as it is
const titleOf = row =>
  /^[A-Z][A-Za-z]+-[0-9a-f]{4}$/.test(row.title ?? '')
    ? row.title.replace(/-.*/, '').replace(/([a-z])([A-Z])/g, '$1 $2')
    : row.title || 'Untitled';

// OKLab, where distance is close to how different two colours look
function lab(color) {
  const { r, g, b } = tinycolor(color).toRgb();
  const [x, y, z] = [r, g, b].map(v => {
    const c = v / 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  });
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

let loaded = null; // for the visit: coming back is instant
async function load() {
  const rows = await listPublicDesigns({ limit: 500 });
  const out = [];
  let began = performance.now();
  for (const row of rows) {
    const d = factsDesign(row.data);
    if (!d?.seed) continue;
    // Only a piece on automatic colours has to be worked out, a few to a frame
    if (performance.now() - began > 10) {
      await new Promise(r => setTimeout(r));
      began = performance.now();
    }
    const palette = (d.colors?.length > 1 ? d.colors : resolveDesignPalette(d)).map(c =>
      tinycolor(c).toHexString()
    );
    const g = getGeometrySettings(d.settings);
    const name = titleOf(row);
    giveName(d.seed, name);
    const main = blockPalette(palette).keys[0];
    out.push({
      row,
      id: row.id,
      data: d,
      name,
      by: authorName(row.profiles),
      palette,
      main,
      lab: lab(main),
      labs: palette.map(lab),
      hue: tinycolor(main).toHsl().h,
      flies: is3DAnimation(row.data),
      style: g.present === false ? null : (g.style ?? 'lattice')
    });
  }
  return out;
}

/* ---------- the color bar ---------- */

function Spectrum({ pieces, picked, onPick, over }) {
  const canvas = useRef(null);
  const [at, setAt] = useState(null); // the stripe under the thumb while it is dragged
  const n = pieces.length;
  const shown = at ?? picked ?? over;
  useEffect(() => {
    const c = canvas.current;
    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const [w, h] = [c.clientWidth * dpr, c.clientHeight * dpr];
      if (!w) return;
      [c.width, c.height] = [w, h];
      const g = c.getContext('2d');
      pieces.forEach((p, i) => {
        const [x, end] = [Math.round((i * w) / n), Math.round(((i + 1) * w) / n)];
        const top = Math.round(h * 0.6);
        g.fillStyle = p.main;
        g.fillRect(x, 0, end - x, top);
        // The rest of its colours below
        p.palette.forEach((color, k) => {
          const y = top + Math.round((k * (h - top)) / p.palette.length);
          g.fillStyle = color;
          g.fillRect(x, y, end - x, h - y);
        });
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [pieces, n]);
  const p = shown === null ? null : pieces[shown];
  const x = shown === null ? 0 : ((shown + 0.5) / n) * 100;
  return (
    <div className="spectrum">
      <canvas ref={canvas} aria-hidden="true" />
      <SettingsRange
        aria-label="Find artwork by color"
        aria-valuetext={p ? `${p.name}, ${p.main}` : 'No color picked'}
        min={0}
        max={n - 1}
        step={1}
        value={at ?? picked ?? Math.floor(n / 2)}
        onDrag={setAt}
        onCommit={i => {
          setAt(null);
          onPick(i);
        }}
      />
      {p && (
        <div className="spec-mark" style={{ left: `${x}%` }} aria-hidden="true">
          <span
            className="data"
            style={{ transform: `translateX(-${Math.min(100, Math.max(0, x))}%)` }}
          >
            <i style={{ background: p.main }} />
            {p.name}
          </span>
        </div>
      )}
    </div>
  );
}

/* ---------- one piece, opened ---------- */

const FLOWN = { seconds: 10, ramp: true, logo: false };

function Piece({ s, piece, at, of, onStep, onClose }) {
  const box = useRef(null);
  useScrollLock(true);
  // Before the children's own effects: a flight sizes itself to the box it finds
  useLayoutEffect(() => {
    const d = box.current;
    d.showModal();
    d.focus();
    return () => d.close();
  }, []);
  const design = useMemo(() => {
    const { seed, colors, settings } = piece.data;
    return pinned(seed, colors ?? [], settings);
  }, [piece]);
  const f = useFacts(design);
  const [sharp, setSharp] = useState(null);
  const [shares, setShares] = useState(null);
  const { renderDesignBlob } = s;
  useEffect(() => {
    let on = true;
    let url = null;
    setSharp(null);
    setShares(null);
    if (piece.flies) return undefined;
    renderDesignBlob(design, 1400, 1400, { highDensity: true })
      .then(async blob => {
        const m = measure(await createImageBitmap(blob), resolveDesignPalette(design));
        if (!on) return;
        url = URL.createObjectURL(blob);
        setSharp(url);
        setShares(m.shares);
      })
      .catch(() => {});
    return () => {
      on = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [design, piece.flies, renderDesignBlob]);
  const flight = useMemo(() => {
    const v = piece.flies ? storedVideo(piece.row.data) : null;
    return v ? { seconds: v.cycleDuration, ramp: v.speedRamp, logo: v.logoMark } : FLOWN;
  }, [piece]);
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [piece]);
  const copy = () =>
    navigator.clipboard
      ?.writeText(`https://chromaforge.app/studio?id=${piece.id}`)
      .then(() => setCopied(true))
      .catch(() => {});
  const use = to => {
    onClose();
    s.adopt(design, to, piece.flies ? flight : null);
  };
  const sheet = [
    ['Shapes', f.shapes ? `${f.shapes} in ${f.style}` : 'None', <Blueprint key="b" cfg={f.cfg} />],
    ['Stars', `${f.starStyle} by ${f.scope}`, <StarClose key="s" cfg={f.cfg} />],
    [
      'Nebula',
      f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`,
      <GasPlot key="g" design={design} />
    ]
  ];
  return (
    <dialog
      ref={box}
      className="opened"
      tabIndex={-1}
      style={/** @type {any} */ ({ '--accent': piece.main, '--on-accent': inkOn(piece.main) })}
      aria-label={`${piece.name}, by ${piece.by}`}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => e.target === e.currentTarget && onClose()}
      onKeyDown={e => {
        if (e.key === 'ArrowRight') onStep(1);
        if (e.key === 'ArrowLeft') onStep(-1);
      }}
    >
      <div className="opened-in">
        <div className="opened-art">
          <Marks />
          <div className="opened-pic" key={piece.id}>
            <img src={getThumbnailUrl(piece.row.user_id, piece.row.id)} alt="" />
            {sharp && <img className="sharp" src={sharp} alt={piece.name} />}
            {piece.flies && <Flight s={{ design }} flight={flight} hidden={false} />}
          </div>
          <ShareBar palette={f.palette} shares={shares} label={Boolean(shares)} />
        </div>
        <div className="opened-side">
          <div className="piece">
            <Emblem seed={f.seed} palette={f.palette} size={44} />
            <div>
              <h1>
                <Words text={piece.name} />
              </h1>
              <span className="data">
                <Words text={`by ${piece.by}`} />
              </span>
            </div>
          </div>
          <div className="layers" key={piece.id}>
            {sheet.map(([name, note, art]) => (
              <div className="layer" key={name}>
                <span className="layer-art">{art}</span>
                <span className="layer-name">{name}</span>
                <span className="data">{note}</span>
              </div>
            ))}
          </div>
          <div className="actions">
            {piece.flies ? (
              <Press className="primary" onClick={() => use('studio')}>
                Open in studio
              </Press>
            ) : (
              <>
                <Press className="primary" onClick={() => use('product')}>
                  Wear it
                </Press>
                <Press className="second" onClick={() => use('studio')}>
                  Open in studio
                </Press>
              </>
            )}
            <Press className="second" onClick={copy}>
              <Words text={copied ? 'Copied' : 'Copy link'} />
            </Press>
          </div>
          <div className="stepper-row">
            <button className="textlink" onClick={() => onStep(-1)}>
              Previous
            </button>
            <span className="data">
              {at + 1} of {of}
            </span>
            <button className="textlink" onClick={() => onStep(1)}>
              Next
            </button>
          </div>
        </div>
        <button className="textlink opened-close" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}

/* ---------- the page ---------- */

export default function Gallery({ s }) {
  const [pieces, setPieces] = useState(loaded);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState('all');
  const [picked, setPicked] = useState(null);
  const [over, setOver] = useState(null);
  const [count, setCount] = useState(PAGE);
  const [open, setOpen] = useState(null);
  const end = useRef(null);

  const fetchAll = useCallback(() => {
    setFailed(false);
    load()
      .then(list => {
        loaded = list;
        setPieces(list);
      })
      .catch(err => {
        console.warn('Gallery:', err?.message ?? err);
        setFailed(true);
      });
  }, []);
  useEffect(() => {
    if (!loaded) fetchAll();
  }, [fetchAll]);

  const counts = useMemo(() => {
    const is = k => p => k === 'all' || (k === 'animation' ? p.flies : p.style === k && !p.flies);
    return Object.fromEntries(KINDS.map(([k]) => [k, (pieces ?? []).filter(is(k))]));
  }, [pieces]);
  const bar = useMemo(() => [...counts[kind]].sort((a, b) => a.hue - b.hue), [counts, kind]);
  const want = picked === null ? null : bar[picked];
  const list = useMemo(() => {
    if (!want) return counts[kind];
    // Mostly by the color a piece leads with, then by whether it has the one picked at all
    const score = p => apart(p.lab, want.lab) + Math.min(...p.labs.map(l => apart(l, want.lab)));
    return counts[kind]
      .map(p => [p === want ? -1 : score(p), p])
      .sort((a, b) => a[0] - b[0])
      .map(q => q[1]);
  }, [counts, kind, want]);
  const shown = list.slice(0, count);
  const fresh = `${kind}-${picked}`;

  useEffect(() => {
    const el = end.current;
    if (!el || count >= list.length) return undefined;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setCount(c => c + PAGE), {
      rootMargin: '700px'
    });
    io.observe(el);
    return () => io.disconnect();
  }, [count, list]);

  return (
    <div data-seen className="gallery">
      <header className="shop-head">
        <div>
          <h1>
            <Words text="Gallery" />
          </h1>
          <p>
            <Words
              text={
                pieces
                  ? `${pieces.length} pieces. Drag the colors to find one.`
                  : failed
                    ? 'We couldn’t load the gallery.'
                    : 'Reading every piece’s colors.'
              }
              delay={0.1}
            />
          </p>
        </div>
      </header>
      {failed && (
        <button className="textlink retry" onClick={fetchAll}>
          Try again
        </button>
      )}
      <div className="spec-hold">
        {bar.length > 1 && (
          <Spectrum
            key={kind}
            pieces={bar}
            picked={picked}
            over={over}
            onPick={i => {
              setPicked(i);
              setCount(PAGE);
            }}
          />
        )}
      </div>
      <nav className="tabs" aria-label="Kind of artwork">
        {KINDS.map(([k, label]) => (
          <button
            key={k}
            aria-pressed={k === kind}
            onClick={() => {
              setKind(k);
              setPicked(null);
              setOver(null);
              setCount(PAGE);
            }}
          >
            {label} <span className="data">{pieces ? counts[k].length : ''}</span>
          </button>
        ))}
        {want && (
          <button className="nearest" onClick={() => setPicked(null)}>
            <i style={{ background: want.main }} /> Clear color
          </button>
        )}
      </nav>
      <div className="cards wall" key={fresh}>
        {shown.map((p, i) => (
          <button
            className="card"
            key={p.id}
            style={/** @type {any} */ ({ '--i': i % 8 })}
            onClick={() => setOpen(p)}
            onPointerEnter={e => e.pointerType === 'mouse' && setOver(bar.indexOf(p))}
            onPointerLeave={() => setOver(null)}
          >
            <Marks />
            <span className="photo">
              <GalleryThumbnail
                design={p.row}
                className="absolute inset-0 h-full w-full object-cover"
              />
              {p.flies && <span className="data flies">Animation</span>}
            </span>
            <ShareBar palette={p.palette} shares={null} />
            <span className="card-foot">
              <span>{p.name}</span>
            </span>
            <span className="data by">{p.by}</span>
          </button>
        ))}
        {!pieces &&
          !failed &&
          Array.from({ length: 10 }, (_, i) => <span className="photo blank" key={i} />)}
      </div>
      <div ref={end} />
      {open && (
        <Piece
          s={s}
          piece={open}
          at={list.indexOf(open)}
          of={list.length}
          onStep={d => setOpen(list[(list.indexOf(open) + d + list.length) % list.length])}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
