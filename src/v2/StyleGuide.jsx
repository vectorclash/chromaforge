// /style: what Chromaforge looks like and how it moves, made of the real parts, so it cannot go out of date.
// It wears whichever artwork is current. Not linked from the site.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { generateArtwork } from '../render/generateArtwork';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { setFrame } from '../adBuilder/proof/kit';
import { createPress, tonesOf } from '../adBuilder/proof/press';
import { Blocks, Count, Set, animate, setSlow } from './motion';
import { inkOn, inksOf } from './ink';
import {
  Button,
  Check,
  Choice,
  Emblem,
  Fold,
  Grow,
  Making as Squares,
  Marks,
  Menu,
  Shares,
  Slide,
  Stepper,
  Tabs,
  TitleBar,
  Note,
  Shutter,
  V2Root
} from './parts';
import Person from './Person';
import confirmation from '../../supabase/templates/confirmation.html?raw';
import recovery from '../../supabase/templates/recovery.html?raw';
import { nameOf } from './studio/pictures';
import { Guide, Plate } from './studio/plate';
import { REROLL, rollColors } from './studio/reroll';
import { readySeed } from './studio/seeds';
import { Takeover } from './studio/shuffle';
import { build, newWork, shuffled, usePiece } from './studio/usePiece';
import { color, curve, data, space, time, type } from './tokens';
import './studio.css';
import './guide.css';

const RULES = [
  [
    'Everything answers at once',
    'Touch something and it changes now, and the change shows what happened. If the work takes longer, something says so while it does.'
  ],
  [
    'Only making something is a show',
    'Making a piece gets the full show. Changing one gets a quick answer that points at what changed. Finding something, like a filter, a tab or another page, is simply done: the thing pressed answers, and the result is there.'
  ],
  [
    'One loud thing on a screen',
    'The accent fills one button. Giant type appears once. Everything people read or choose from is plain and calm.'
  ],
  [
    'Things that move glide',
    'Fast, on one curve, with a soft landing. Things that appear cut in. Blocks each arrive by themselves.'
  ],
  [
    'The color is the artwork’s',
    'Paper and ink are ours. Every other color on a page comes from the piece on it.'
  ],
  [
    'Every fact is true',
    'Seeds, counts, sizes and color codes are read from the piece. Nothing technical is there only to look technical.'
  ],
  [
    'Fun but not silly',
    'An effect has a reason. If it would be funny the first time and tiring the tenth, it goes.'
  ]
];

const SAY = [
  ['Make a piece', 'Generate unique AI-style artwork'],
  ['We couldn’t load your orders. Try again.', 'Error: failed to fetch'],
  ['Shapes are off on the back.', 'Geometry placement: 3/4'],
  ['Made when you order it.', 'One of a kind, never reprinted'],
  ['Nothing was charged.', 'Your transaction was not completed'],
  ['A piece, its shapes, stars and nebula', 'A design, its geometry and layers']
];

const PLACES = [
  { id: '/', name: 'Create', note: 'Make a piece' },
  { id: '/studio', name: 'Studio', note: 'Every setting' },
  { id: '/shop', name: 'Shop', note: '20 products' },
  { id: '/gallery', name: 'Gallery', note: 'By everyone' },
  { id: '/account', name: 'Account', note: 'Orders' }
];

/** @param {any} v */
const vars = v => /** @type {any} */ (v);

function Part({ name, use, children, wide = false }) {
  return (
    <div className="g-part" data-wide={wide || undefined}>
      <h3>{name}</h3>
      <p className="dim">{use}</p>
      <div>{children}</div>
    </div>
  );
}

// The current artwork, drawn into any canvas that wants it
function useArt(design) {
  const { renderDesignBlob } = useStudio();
  const [art, setArt] = useState(null);
  useEffect(() => {
    let on = true;
    (async () => {
      const img = await createImageBitmap(await renderDesignBlob(design, 1600, 900));
      if (on) setArt({ img, design });
    })().catch(e => on && console.warn('Style guide artwork failed:', e));
    return () => {
      on = false;
    };
  }, [design, renderDesignBlob]);
  return art;
}

function Picture({ art, label, draw = null }) {
  const ref = useRef(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!art) return undefined;
    setRun(n => n + 1);
    // Under the blocks, once they are all down
    const t = setTimeout(() => {
      const c = ref.current;
      if (!c) return;
      const g = c.getContext('2d');
      if (draw) draw(g, c);
      else g.drawImage(art.img, 0, 0, c.width, c.height);
    }, time.blocks[0] * 1000);
    return () => clearTimeout(t);
  }, [art, draw]);
  return (
    <span className="g-pic">
      <canvas ref={ref} width={1600} height={900} role="img" aria-label={label} />
      <Blocks run={run} cols={16} rows={9} ink="var(--accent)" />
    </span>
  );
}

function Prints({ art, inks }) {
  const press = useRef(null);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    try {
      setFrame(1600, 900);
      press.current = createPress();
      setOk(true);
    } catch {
      // No WebGL2: the page is whole without them
    }
    return () => press.current?.dispose();
  }, []);
  const [a, b] = inks;
  const c = inks[2] ?? inks[0];
  const how = useCallback(
    (kind, set, extra) => (g, el) =>
      g.drawImage(
        press.current(art.img, { how: kind, ink: set, cut: tonesOf(art.img), ...extra }),
        0,
        0,
        el.width,
        el.height
      ),
    [art]
  );
  const flats = useMemo(
    () => how('flats', [color.black[0], a, color.white[0]], { cell: 8 }),
    [how, a]
  );
  const dots = useMemo(
    () => how('dots', [b, color.black[0], color.white[0]], { cell: 22 }),
    [how, b]
  );
  const lines = useMemo(
    () => how('lines', [color.black[0], c, color.white[0]], { cell: 15, amp: 90 }),
    [how, c]
  );
  if (!ok) return null;
  return (
    <div className="g-prints">
      {[
        ['Flat inks', flats],
        ['Halftone', dots],
        ['Contour lines', lines]
      ].map(([name, draw]) => (
        <figure key={String(name)}>
          <Picture art={art} draw={draw} label={`The artwork in ${String(name).toLowerCase()}`} />
          <figcaption>{String(name)}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/* ---------- motion ---------- */

function Demo({ name, use, token = '', children }) {
  const [run, setRun] = useState(0);
  return (
    <button
      type="button"
      className="g-demo"
      onClick={() => setRun(n => n + 1)}
      aria-label={`Play: ${name}`}
    >
      <span className="g-stage">{children(run)}</span>
      <span className="g-demo-name">
        {name}
        {token && <span className="data">{time[token][0]}s</span>}
      </span>
      <span className="dim">{use}</span>
    </button>
  );
}

function Glider({ run }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const there = run % 2;
    el.style.left = there ? 'calc(100% - 48px)' : '0px';
  }, [run]);
  return <i ref={ref} className="g-glider" />;
}

function Plotted({ run, seed, palette }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!run) return;
    [...ref.current.querySelectorAll('polygon')].forEach(p => {
      const ink = p.getAttribute('fill');
      const at = 0.45 + Math.random() * time.blocks[0];
      p.setAttribute('pathLength', '1');
      animate(
        p,
        [
          {
            fillOpacity: 0,
            stroke: color.fg[0],
            strokeWidth: 0.02,
            strokeDasharray: 1,
            strokeDashoffset: 1
          },
          {
            fillOpacity: 0,
            stroke: color.fg[0],
            strokeWidth: 0.02,
            strokeDasharray: 1,
            strokeDashoffset: 0,
            offset: 0.4
          },
          {
            fillOpacity: 0,
            stroke: color.fg[0],
            strokeWidth: 0.02,
            strokeDasharray: 1,
            strokeDashoffset: 0,
            offset: at
          },
          {
            fillOpacity: 1,
            stroke: ink,
            strokeWidth: 0.012,
            strokeDasharray: 1,
            strokeDashoffset: 0,
            offset: Math.min(1, at + 0.1)
          },
          {
            fillOpacity: 1,
            stroke: ink,
            strokeWidth: 0.012,
            strokeDasharray: 1,
            strokeDashoffset: 0
          }
        ],
        time.open[0] * 3,
        'linear'
      );
    });
  }, [run]);
  return (
    <span ref={ref}>
      <Emblem seed={seed} palette={palette} size={112} />
    </span>
  );
}

const WORDS = ['Lattice', 'Mosaic', 'Flower', 'Golden'];

function Motion({ design, palette, art }) {
  return (
    <div className="g-demos">
      <Demo name="Glide" token="glide" use={time.glide[1]}>
        {run => <Glider run={run} />}
      </Demo>
      <Demo name="Appear" token="appear" use={time.appear[1]}>
        {run => <i key={run} className="g-appear" />}
      </Demo>
      <Demo
        name="Blocks"
        token="blocks"
        use="A picture changes: each block by itself, in no order."
      >
        {run => (
          <span className="g-fill">
            <Crop art={art} />
            <Blocks run={run} cols={12} rows={6} ink="var(--accent)" />
          </span>
        )}
      </Demo>
      <Demo name="Set in place" token="set" use={time.set[1]}>
        {run => (
          <b className="g-word">
            <Set text={WORDS[run % WORDS.length]} />
          </b>
        )}
      </Demo>
      <Demo
        name="Lines, then color"
        token="open"
        use="Something is made: drawn first, then inked. Three opens long."
      >
        {run => <Plotted run={run} seed={design.seed} palette={palette} />}
      </Demo>
      <Demo
        name="Small black boxes"
        token="glide"
        use="Out of a line, and back into one. Every message and tag that comes and goes."
      >
        {run => (
          <Shutter>{run % 2 === 0 && <span className="data g-tag shutter">Paused</span>}</Shutter>
        )}
      </Demo>
      <Demo
        name="Waiting"
        use="A picture is on its way: squares of its colors, for as long as it takes."
      >
        {run => <Waiting run={run} art={art} palette={palette} />}
      </Demo>
      <Demo name="Open" token="open" use={time.open[1]}>
        {run => (
          <TitleBar key={run} ink="var(--accent)" on="var(--on-accent)">
            Hello
          </TitleBar>
        )}
      </Demo>
    </div>
  );
}

function Waiting({ run, art, palette }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!run) return undefined;
    setOn(true);
    const t = setTimeout(() => setOn(false), 2000);
    return () => clearTimeout(t);
  }, [run]);
  return (
    <span className="g-fill">
      <Crop art={art} />
      <Squares on={on} palette={palette} />
    </span>
  );
}

function Crop({ art }) {
  const ref = useRef(null);
  useEffect(() => {
    if (art) ref.current.getContext('2d').drawImage(art.img, 400, 200, 800, 400, 0, 0, 800, 400);
  }, [art]);
  return <canvas ref={ref} width={800} height={400} aria-hidden="true" />;
}

/* ---------- making a piece, as the first page does it ---------- */

const SHOWS = [
  [
    'Generate',
    'A new piece. The old one is covered, the lines plot, color lands under them, and the lines clear.',
    [['new', 'Generate']]
  ],
  [
    'Reroll',
    'One layer again, and the rest of the piece stays put. Shapes and stars draw their lines first.',
    [
      ['shapes', 'Shapes'],
      ['stars', 'Stars'],
      ['nebula', 'Nebula'],
      ['color', 'Color']
    ]
  ],
  [
    'Shuffle',
    'It ignores your settings and says so. The new piece breaks through the old one in squares.',
    [['hack', 'Shuffle']]
  ]
];
const PHASES = { plot: 'Plotting', hack: 'Overriding', ink: 'Printing', stars: 'Printing' };

function Maker({ design: shared }) {
  const { chosenSettings } = useStudio();
  const site = usePiece(shared);
  const { design, phase } = site;
  const [guide, setGuide] = useState(null);
  const lines = useRef(null);
  useEffect(() => {
    if (phase === 'done' && site.inked === design) setGuide(null);
  }, [phase, site.inked, design]);
  // The piece was changed at the top of the page
  const last = useRef(shared);
  useEffect(() => {
    if (last.current === shared) return;
    last.current = shared;
    if (shared !== design) site.make('new', shared);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared]);
  const go = what => {
    const mine = { colors: chosenSettings.colors, geometry: chosenSettings.geometry };
    if (what === 'new') {
      const own = { geo: { ...mine.geometry }, colors: mine.colors };
      return site.make('new', () => newWork(readySeed(own.geo), own));
    }
    if (what === 'hack') return site.make('hack', () => shuffled(mine));
    const colors = what === 'color' ? rollColors(site.inks.length) : design.colors;
    const patch = what === 'color' ? null : REROLL[what]();
    const geometry = {
      ...design.settings.geometry,
      ...patch,
      ...(what === 'shapes' ? { present: true, model: 'lattice' } : null)
    };
    if (what === 'shapes' || what === 'stars')
      setGuide({ layer: what, seed: design.seed, colors, settings: { geometry } });
    return site.make('tune', build(design.seed, colors, { geometry }));
  };
  return (
    <div className="g-maker" data-phase={phase}>
      <div className="plate">
        <Marks open={phase !== 'done'} />
        <Plate
          design={design}
          renderDesignBlob={site.renderDesignBlob}
          isTune={site.isTune}
          isHack={site.isHack}
          onPhase={site.onPhase}
          over={lines}
        />
        <Guide guide={guide} over={lines} />
        <Takeover phase={phase} taken={site.taken} />
      </div>
      <div className="g-shows">
        {SHOWS.map(([name, use, list]) => (
          <div key={String(name)}>
            <h3>{String(name)}</h3>
            <p className="dim">{String(use)}</p>
            <div className="g-row">
              {
                /** @type {string[][]} */ (list).map(([id, word]) => (
                  <Button key={id} onClick={() => go(id)}>
                    {word}
                  </Button>
                ))
              }
            </div>
          </div>
        ))}
        <p className="data dim">
          <Set text={PHASES[phase] ?? 'Done'} />
        </p>
      </div>
    </div>
  );
}

/* ---------- the account emails: the files that are sent ---------- */

function Email({ name, use, html }) {
  const [tall, setTall] = useState(700);
  const page = useMemo(
    () => html.replaceAll('https://chromaforge.app/email/', `${window.location.origin}/email/`),
    [html]
  );
  return (
    <figure>
      <iframe
        title={name}
        srcDoc={page}
        sandbox="allow-same-origin"
        tabIndex={-1}
        style={{ height: tall }}
        onLoad={e => {
          const doc = e.currentTarget.contentDocument;
          // Only to look at
          doc.querySelectorAll('a').forEach(a => a.removeAttribute('href'));
          // As tall as what is in it, which wraps differently at every width
          new ResizeObserver(() => setTall(Math.ceil(doc.body.offsetHeight) + 2)).observe(doc.body);
        }}
      />
      <figcaption>
        <h3>{name}</h3>
        <p className="dim">{use}</p>
      </figcaption>
    </figure>
  );
}

/* ---------- the parts, live ---------- */

const START = {
  style: 'mosaic',
  symmetry: 0.4,
  points: [3, 9],
  front: true,
  copies: 1,
  tab: 'shapes',
  mirrored: true,
  logo: false,
  stitch: 'white'
};

function Parts({ palette, seed }) {
  const [v, setV] = useState(START);
  const [undo, setUndo] = useState(null);
  const [phone, setPhone] = useState({ open: true, page: '/' });
  const set = patch => setV(now => ({ ...now, ...patch }));
  const close = useCallback(() => setPhone(p => ({ ...p, open: false })), []);
  const pct = n => `${Math.round(n * 100)}%`;
  const here = PLACES.find(p => p.id === phone.page);
  return (
    <div className="g-parts">
      <div>
        <Part
          name="Buttons"
          use="The accent goes on one button per screen. Everything else is plain, or a link."
        >
          <div className="g-row">
            <Button kind="main">Generate</Button>
            <Button>Shuffle</Button>
            <Button disabled>Saved</Button>
            <Button kind="link">Size guide</Button>
          </div>
        </Part>
        <Part
          name="Settings"
          use="One control to a line. A slider’s number follows your hand; the artwork is redrawn when you let go."
        >
          <Choice
            label="Style"
            value={v.style}
            onPick={style => set({ style })}
            options={WORDS.map(w => [w.toLowerCase(), w])}
          />
          <Slide
            label="Symmetry"
            min={0}
            max={1}
            steps={100}
            format={pct}
            value={v.symmetry}
            onDrag={symmetry => set({ symmetry })}
          />
          <Slide
            label="Points"
            min={3}
            max={12}
            value={v.points}
            onDrag={points => set({ points })}
          />
          <Check label="Stars in front" on={v.front} onToggle={front => set({ front })} />
          <Stepper
            label="Quantity"
            min={1}
            max={10}
            value={v.copies}
            onChange={copies => set({ copies })}
          />
          <div className="g-row g-end">
            <Button
              kind="link"
              onClick={() => {
                setUndo({ was: v, n: Date.now() });
                setV(START);
              }}
            >
              Reset settings
            </Button>
          </div>
        </Part>
        <Part
          name="Undo"
          use="In place of “Are you sure?” It is done at once, and can be taken back for six seconds. Try Reset settings."
        >
          <p className="g-row">
            <Button onClick={() => setUndo({ was: v, n: Date.now() })}>Show one</Button>
          </p>
        </Part>
      </div>
      <div>
        <Part name="Tabs" use="Two to five views of one thing. Arrow keys move between them.">
          <Tabs
            label="Example"
            value={v.tab}
            onPick={tab => set({ tab })}
            tabs={[
              ['color', 'Color'],
              ['shapes', 'Shapes'],
              ['stars', 'Stars'],
              ['nebula', 'Nebula']
            ]}
          />
        </Part>
        <Part
          name="Sections that open"
          use="Shut, one line says what is set inside. Opening, the page moves up if the controls would be out of sight. A setting that only suits some choices grows in and out: try Link lines."
        >
          <Fold
            title="Print options"
            summary={`Back ${v.mirrored ? 'mirrored' : 'same as front'}, ${v.logo ? 'logo' : 'no logo'}, ${v.stitch} stitching`}
          >
            <Choice
              label="Front and back"
              value={v.mirrored}
              onPick={mirrored => set({ mirrored })}
              options={[
                [true, 'Mirrored'],
                [false, 'Same']
              ]}
            />
            <Check label="Logo" on={v.logo} onToggle={logo => set({ logo })} />
            <Choice
              label="Stitching"
              value={v.stitch}
              onPick={stitch => set({ stitch })}
              options={[
                ['white', 'White'],
                ['black', 'Black'],
                ['clear', 'Clear']
              ]}
            />
          </Fold>
          <Fold title="Fine tune">
            <Slide
              label="Density"
              min={0}
              max={1}
              steps={100}
              format={pct}
              value={v.symmetry}
              onCommit={symmetry => set({ symmetry })}
            />
            <Check label="Link lines" on={!v.front} onToggle={off => set({ front: !off })} />
            <Grow>
              {!v.front && (
                <Slide
                  label="Line strength"
                  min={0}
                  max={1}
                  steps={100}
                  format={pct}
                  value={v.symmetry}
                  onCommit={symmetry => set({ symmetry })}
                />
              )}
            </Grow>
          </Fold>
        </Part>
        <Part
          name="The menu, on phones"
          use="Each page is a title bar. They open in the artwork’s inks, which draw back to a strip. Pick one and its color grows into the page. At the foot is the piece the inks are from."
        >
          <div className="g-phone">
            <div className="g-phone-top">
              <b>Chromaforge</b>
              <button
                type="button"
                aria-expanded={phone.open}
                onClick={() => setPhone(p => ({ ...p, open: !p.open }))}
              >
                <Set text={phone.open ? 'Close' : 'Menu'} />
              </button>
            </div>
            <div className="g-phone-page">
              <h2 key={phone.page}>{here.name}</h2>
              <p className="dim">{here.note}</p>
              <Menu
                open={phone.open}
                places={PLACES}
                current={phone.page}
                palette={palette}
                piece={{ seed, name: nameOf(seed), palette }}
                onGo={page => setPhone({ open: false, page })}
                onClose={close}
              />
            </div>
          </div>
        </Part>
      </div>
      <Shutter>
        {undo && (
          <Note
            key={undo.n}
            onDone={() => setUndo(null)}
            onAction={() => {
              setV(undo.was);
              setUndo(null);
            }}
          >
            Settings are back to their defaults.
          </Note>
        )}
      </Shutter>
    </div>
  );
}

/* ---------- the page ---------- */

const PARTS = [
  ['rules', 'Rules'],
  ['color', 'Color'],
  ['type', 'Type'],
  ['motion', 'Motion'],
  ['making', 'Making'],
  ['parts', 'Parts'],
  ['data', 'Artwork data'],
  ['emails', 'Emails'],
  ['words', 'Words']
];

export default function StyleGuide() {
  usePageMeta({
    title: 'Style guide',
    path: '/style',
    noindex: true,
    description: 'What Chromaforge looks like and how it moves.'
  });
  const { currentDesign, setCurrentDesign, generateRandom } = useStudio();
  const design = currentDesign;
  const palette = useMemo(() => resolveDesignPalette(design), [design]);
  const inks = useMemo(() => inksOf(palette), [palette]);
  const cfg = useMemo(
    () => generateArtwork(design.seed, 1600, 900, design.colors, design.settings),
    [design]
  );
  const art = useArt(design);
  const [slow, setSlowOn] = useState(false);
  useEffect(() => {
    setSlow(slow);
    return () => setSlow(false);
  }, [slow]);
  const wear = colors =>
    setCurrentDesign(generateArtwork(design.seed, 1080, 1080, colors, design.settings));
  const ready = art?.design === design;
  const shapes = cfg.geometryConfig?.shapes?.length ?? 0;
  const stars = cfg.starFieldConfig.stars.length + cfg.starFieldConfig.smallStars.length;
  return (
    <V2Root palette={palette}>
      <header className="g-top">
        <nav aria-label="On this page">
          {PARTS.map(([id, name]) => (
            <a key={id} href={`#${id}`}>
              {name}
            </a>
          ))}
        </nav>
        <Check label="Slow motion" on={slow} onToggle={setSlowOn} />
      </header>
      <main className="styleguide">
        <section className="g-cover">
          <div>
            <h1 className="g-loud">Style guide</h1>
            <p>
              What Chromaforge looks like and how it moves. Everything here is the real part the
              site uses, wearing the artwork beside it.
            </p>
            <Button kind="main" onClick={generateRandom}>
              New piece
            </Button>
            <div className="g-palettes" role="group" aria-label="Palettes">
              {PALETTE_PRESETS.map(p => (
                <button type="button" key={p.name} onClick={() => wear(p.colors)}>
                  <Shares palette={p.colors} />
                  {p.name}
                </button>
              ))}
            </div>
          </div>
          <div className="g-plate">
            <Picture art={art} label="The current artwork" />
            <Marks open={!ready} />
          </div>
        </section>

        <section id="rules">
          <h2>Rules</h2>
          <ol className="g-rules">
            {RULES.map(([name, why]) => (
              <li key={name}>
                <h3>{name}</h3>
                <p className="dim">{why}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="color">
          <h2>Color</h2>
          <div className="g-inks">
            {inks.map((c, i) => (
              <div key={i} style={vars({ background: c, color: inkOn(c) })}>
                <b>{i ? 'Ink' : 'Accent'}</b>
                <span className="data">
                  <Set text={c.toUpperCase()} />
                </span>
              </div>
            ))}
          </div>
          <p className="g-note dim">
            These come from the current artwork: its most colorful two to four, dark ones lifted
            until black reads on them. The first is the accent.
          </p>
          <div className="g-swatches">
            {Object.entries(color).map(([name, [value, use]]) => (
              <div key={name}>
                <i style={{ background: value }} />
                <b className="data">{name}</b>
                <span className="data dim">{value.toUpperCase()}</span>
                <span>{use}</span>
              </div>
            ))}
          </div>
        </section>

        <section id="type">
          <h2>Type</h2>
          <div className="g-type">
            {Object.entries(type).map(([name, [size, , weight, width, use]]) => (
              <div key={name}>
                <span style={vars({ font: `var(--t-${name})`, fontStretch: width })}>
                  {name === 'body'
                    ? 'Made when you order it, printed edge to edge.'
                    : name === 'loud'
                      ? 'Make it'
                      : 'Make a piece'}
                </span>
                <span>
                  <b>{name}</b> <span className="dim">{use}</span>
                  <br />
                  <span className="data dim">
                    Archivo {weight}, {width} wide,{' '}
                    {/clamp/.test(String(size))
                      ? `up to ${String(size).match(/(\d+px)\)$/)[1]}`
                      : size}
                  </span>
                </span>
              </div>
            ))}
            <div>
              <span className="data">
                {design.seed} · {shapes} shapes · {palette[0].toUpperCase()}
              </span>
              <span>
                <b>data</b> <span className="dim">{data[3]}</span>
                <br />
                <span className="data dim">
                  JetBrains Mono {data[2]}, {data[0]}
                </span>
              </span>
            </div>
          </div>
          <h3 className="g-sub">Space</h3>
          <p className="g-note dim">
            Every gap is one of these. The page’s edge is 32, and 16 on a phone. A page starts 32
            under the header, 24 on a phone. Between sections 80, 48 on a phone. Above the foot 48.
            A heading to what it heads 16, 8 inside a panel, 12 in the small print. A wall of
            pictures 24 down and 12 across. A picture to its words 8.
          </p>
          <div className="g-space">
            {Object.entries(space).map(([n, v]) => (
              <span key={n}>
                <i style={{ width: v, height: v }} />
                <span className="data dim">{v}</span>
              </span>
            ))}
          </div>
        </section>

        <section id="motion">
          <h2>Motion</h2>
          <p className="g-note dim">
            Press one to play it. Slow motion, at the top, slows the whole page.
          </p>
          <Motion design={design} palette={palette} art={art} />
          <div className="g-curve">
            <svg viewBox="-4 -4 108 108" aria-hidden="true">
              <path d="M0 0V100H100" />
              <path
                d={`M0 100C${curve[0] * 100} ${100 - curve[1] * 100} ${curve[2] * 100} ${100 - curve[3] * 100} 100 0`}
              />
            </svg>
            <div>
              <h3>One curve</h3>
              <p className="dim">
                Most of the way at once, then settling. Whatever moves, moves on this. No bounces
                and no blur. With reduced motion on, things are simply where they end up.
              </p>
              <p className="data">cubic-bezier({curve.join(', ')})</p>
            </div>
          </div>
        </section>

        <section id="making">
          <h2>Making</h2>
          <p className="g-note dim">The one real show. Slow motion makes each step easy to see.</p>
          <Maker design={design} />
        </section>

        <section id="parts">
          <h2>Parts</h2>
          <Parts palette={palette} seed={design.seed} />
        </section>

        <section id="data">
          <h2>Artwork data</h2>
          <div className="g-data">
            <div>
              <Emblem seed={design.seed} palette={palette} size={168} />
              <h3>Emblem</h3>
              <p className="dim">
                Every piece has one, made from its seed and colors. It stands for the piece wherever
                the piece is too small to show.
              </p>
            </div>
            <div>
              <div className="g-people">
                {['a', 'b', 'c', 'd'].map(k => (
                  <Person key={k} id={`${design.seed}${k}`} size={76} />
                ))}
              </div>
              <h3>Person</h3>
              <p className="dim">
                An emblem too, but on a color and round. A piece’s is always bare, and nothing else
                is round, so nobody mistakes one for the other.
              </p>
            </div>
            <dl>
              <div>
                <dt>Seed</dt>
                <dd className="data">
                  <Set text={design.seed} />
                </dd>
              </div>
              <div>
                <dt>Shapes</dt>
                <dd className="data">
                  <Count value={shapes} />
                </dd>
              </div>
              <div>
                <dt>Stars</dt>
                <dd className="data">
                  <Count value={stars} />
                </dd>
              </div>
              <div>
                <dt>Colors</dt>
                <dd>
                  <Shares palette={palette} />
                </dd>
              </div>
            </dl>
          </div>
          <h3 className="g-sub">Printed</h3>
          <p className="g-note dim">
            For videos, posters and title cards: the picture in the piece’s own inks. Never on a
            product, or over anything people need to read.
          </p>
          {art && <Prints art={art} inks={inks} />}
        </section>

        <section id="emails">
          <h2>Emails</h2>
          <p className="g-note dim">
            The same paper, ink and type, made to survive any mail app. Their color bar and button
            are not pictures, so they show even when pictures are blocked.
          </p>
          <div className="g-emails">
            <Email
              name="Confirm your email"
              use="Sent when someone signs up with a password."
              html={confirmation}
            />
            <Email
              name="Reset your password"
              use="Short and plain: people are wary of this one."
              html={recovery}
            />
          </div>
        </section>

        <section id="words">
          <h2>Words</h2>
          <p className="g-note dim">
            Light, plain and warm. Sentence case. Say what happens, not what it is called inside.
          </p>
          <div className="g-say">
            <b>Say</b>
            <b>Not</b>
            {SAY.map(([yes, no]) => (
              <React.Fragment key={yes}>
                <span>{yes}</span>
                <s className="dim">{no}</s>
              </React.Fragment>
            ))}
          </div>
        </section>
      </main>
    </V2Root>
  );
}
