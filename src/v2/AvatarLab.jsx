// TEMPORARY: options for avatars in the new style, to choose from. Goes once one is picked.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { generateAvatar } from '../render/generateAvatar';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { makeRng, randomSeed } from '../render/prng';
import renderAvatar from '../render/renderAvatar';
import Shell from './Shell';
import { inkOn, inksOf } from './ink';
import { Button, Emblem } from './parts';
import { useWorn } from './piece';

const NAMES = ['Aaron', 'Sofia', 'Marcus', 'June', 'Theo', 'Priya', 'Wes', 'Noor'];
/** @param {any} v */
const vars = v => v;

// A person's colors: one of the site's own palettes, in an order of their own
function colorsOf(seed) {
  const rng = makeRng(`${seed}-colors`);
  const p = PALETTE_PRESETS[Math.floor(rng() * PALETTE_PRESETS.length)].colors;
  const inks = inksOf(p);
  const turn = Math.floor(rng() * inks.length);
  return [...inks.slice(turn), ...inks.slice(0, turn)];
}

function Today({ seed, size }) {
  const c = useRef(null);
  useEffect(() => {
    const art = renderAvatar(generateAvatar(seed, 256));
    const g = c.current.getContext('2d');
    g.drawImage(art, 0, 0, 192, 192);
  }, [seed]);
  return (
    <canvas
      ref={c}
      width={192}
      height={192}
      style={{ width: size, height: size, borderRadius: '50%' /* style-ok */ }}
    />
  );
}

function OnColor({ seed, size }) {
  const [ground, ...rest] = colorsOf(seed);
  const inks = [inkOn(ground), ...rest.slice(0, 2)];
  return (
    <span style={{ ...box(size), background: ground }}>
      <Emblem seed={seed} palette={inks} size={size * 0.78} />
    </span>
  );
}
const box = size =>
  vars({ display: 'inline-grid', placeItems: 'center', width: size, height: size });

// Squares, mirrored left to right, the way Shuffle breaks a picture up
function Blocks({ seed, size }) {
  const [ground, a, b] = colorsOf(seed);
  const cells = useMemo(() => {
    const rng = makeRng(`${seed}-blocks`);
    const out = [];
    for (let y = 0; y < 6; y++)
      for (let x = 0; x < 3; x++) {
        const v = rng();
        const c = v < 0.42 ? 0 : v < 0.74 ? 1 : v < 0.92 ? 2 : 3;
        if (c) out.push([x, y, c], [5 - x, y, c]);
      }
    return out;
  }, [seed]);
  const fill = [ground, inkOn(ground), a, b ?? a];
  return (
    <svg width={size} height={size} viewBox="0 0 6 6" shapeRendering="crispEdges">
      <rect width="6" height="6" fill={ground} />
      {cells.map(([x, y, c]) => (
        <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill={fill[c]} />
      ))}
    </svg>
  );
}

// Four tiles, each one plain form
const FORMS = [
  c => <path d="M0 0h1A1 1 0 0 1 0 1z" fill={c} />,
  c => <path d="M0 0L1 1H0z" fill={c} />,
  c => <path d="M0 0h1v.2H0zM0 .4h1v.2H0zM0 .8h1v.2H0z" fill={c} />,
  c => <circle cx=".5" cy=".5" r=".34" fill={c} />,
  c => <path d="M0 0h.5v.5H0zM.5 .5H1V1H.5z" fill={c} />,
  c => <path d="M0 0h1A1 1 0 0 1 0 1V.62A.62 .62 0 0 0 .62 0z" fill={c} />
];
function Tiles({ seed, size }) {
  const inks = colorsOf(seed);
  const tiles = useMemo(() => {
    const rng = makeRng(`${seed}-tiles`);
    const forms = FORMS.map((_, i) => i).sort(() => rng() - 0.5);
    return [0, 1, 2, 3].map(i => ({
      form: forms[i],
      turn: Math.floor(rng() * 4) * 90,
      on: rng() < 0.55
    }));
  }, [seed]);
  return (
    <svg width={size} height={size} viewBox="0 0 2 2">
      {tiles.map((t, i) => {
        const ground = inks[i % inks.length];
        const mark = t.on ? inkOn(ground) : inks[(i + 1) % inks.length];
        return (
          <g key={i} transform={`translate(${i % 2} ${i >> 1})`}>
            <rect width="1.01" height="1.01" fill={ground} />
            <g transform={`rotate(${t.turn} .5 .5)`}>{FORMS[t.form](mark)}</g>
          </g>
        );
      })}
    </svg>
  );
}

function Letter({ seed, size, name }) {
  const [ground, a] = colorsOf(seed);
  const cut = 25 + Math.floor(makeRng(`${seed}-letter`)() * 4) * 15;
  return (
    <span
      style={{
        ...box(size),
        background: `linear-gradient(${ground} ${cut}%, ${a} ${cut}%)`,
        color: inkOn(ground),
        font: `900 ${size * 0.72}px/1 var(--sans)`,
        fontStretch: '125%'
      }}
    >
      {name[0]}
    </span>
  );
}

const OPTIONS = [
  ['1', 'Today’s, in a circle', 'What everyone has now, smaller and round again.', Today],
  ['2', 'Emblem', 'The same mark a piece gets, on a solid color so it reads as a person.', OnColor],
  [
    '3',
    'Blocks',
    'Squares mirrored down the middle, like the ones Shuffle breaks a picture into.',
    Blocks
  ],
  ['4', 'Tiles', 'Four plain printed forms. Nothing else on the site looks like it.', Tiles],
  ['5', 'Letter', 'Their initial, set like a title bar.', Letter]
];

export default function AvatarLab() {
  const worn = useWorn('avatars');
  const [seeds, setSeeds] = useState(() => NAMES.map((_, i) => `person${i}x`));
  return (
    <Shell page="avatars" worn={worn}>
      <style>{`.avatars{padding:32px;display:grid;gap:48px}.av-set{display:grid;grid-template-columns:260px minmax(0,1fr);gap:24px;border-top:1px solid var(--line);padding-top:24px}.av-row{display:flex;flex-wrap:wrap;align-items:center;gap:16px 24px}.av-row+.av-row{margin-top:24px}.av-who{display:flex;align-items:center;gap:10px}.av-who.small{gap:6px}.avatars svg,.avatars canvas{display:block;flex:none}@media(max-width:759px){.avatars{padding:24px 16px}.av-set{grid-template-columns:1fr}}`}</style>
      <header className="page-head">
        <h1>Avatars</h1>
        <p className="dim">Five ways, for the same eight people.</p>
        <div>
          <Button onClick={() => setSeeds(NAMES.map(() => randomSeed()))}>New ones</Button>
        </div>
      </header>
      {OPTIONS.map(([n, title, note, A]) => (
        <section className="av-set" key={n}>
          <div>
            <h2>
              {n}. {title}
            </h2>
            <p className="dim">{note}</p>
          </div>
          <div>
            <div className="av-row">
              {seeds.map((s, i) => (
                <A key={i} seed={s} size={A === Today ? 72 : 80} name={NAMES[i]} />
              ))}
            </div>
            <div className="av-row">
              {seeds.slice(0, 5).map((s, i) => (
                <span className="av-who" key={i}>
                  <A seed={s} size={36} name={NAMES[i]} />
                  <strong>{NAMES[i]}</strong>
                </span>
              ))}
            </div>
            <div className="av-row">
              {seeds.map((s, i) => (
                <span className="av-who small data dim" key={i}>
                  <A seed={s} size={18} name={NAMES[i]} />
                  {NAMES[i]}
                </span>
              ))}
            </div>
          </div>
        </section>
      ))}
    </Shell>
  );
}
