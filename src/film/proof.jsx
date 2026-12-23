// Proof: the direction Aaron picked for the site (2026-12-22), with its motion. A printer's proof sheet:
// paper, crop marks, a real colour bar, and one accent per screen on the thing to press. How it moves
// is in proofMotion.jsx. Dev-server only (site-proof.html).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import tinycolor from 'tinycolor2';
import '../tailwind.css';
import '../styles/components.css';
import './options.css';
import './proof.css';
import logoUrl from '../assets/images/logo.svg';
import { AuthProvider } from '../context/AuthContext';
import { StudioProvider, useStudio } from '../context/StudioContext';
import ProductPhoto from '../components/ui/ProductPhoto';
import { SHOP_CATEGORIES } from '../components/ui/ShopFilter';
import ProofShirt from './proofShirt';
import Gallery from './proofGallery';
import Product from './proofProduct';
import Studio from './proofStudio';
import { Taken, Takeover, overrides, settingsOf } from './proofHack';
import { REROLL, rollColors } from './proofLayers';
import { PRODUCT_SHORT_NAMES, blockPalette } from '../adBuilder/blockType';
import { shuffleDesign } from '../render/shuffleDesign';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { pinned } from './siteHero';
import { Blueprint, Emblem, GasPlot, ShareBar, StarClose, StarMap, useFacts } from './artData';
import { readySeed, stockSeeds } from './proofSeed';
import { logPress } from './proofLog';
import { useScrollLock } from '../hooks/useScrollLock';
import { Guide, Marks, Plate, Press, Set, setSlow, useSeen } from './proofMotion';

const PRODUCTS = SHOP_CATEGORIES.flatMap(c => c.ids).map(id => ({
  id,
  title: PRODUCT_SHORT_NAMES[id],
  image: null
}));
const WHO = { 257: "Men's", 261: "Women's", 276: "Men's" };
const pad = n => String(n).padStart(2, '0');
const inkOn = fill => (tinycolor(fill).getLuminance() > 0.3 ? '#0c0c0e' : '#ffffff');

/* ---------- shared pieces ---------- */

// The piece's own layers, each a picture of what is on the plate. Press one and only that layer is
// made again. They fill in as the press gets to them: line work first, then color, then stars.
function Layers({ s }) {
  const f = s.facts;
  const inked = s.phase !== 'plot';
  // A reroll or an edit goes straight to ink, with the stars already in it
  const starred = s.phase !== 'plot' && (s.phase !== 'ink' || s.isTune());
  // Drawn afresh when the piece changes or this layer is rerolled, and not when another one is
  const key = id => `${f.seed}-${s.rolls[id]}`;
  const list = [
    [
      'shapes',
      'Shapes',
      f.shapes ? `${f.shapes} in ${f.style}` : 'None',
      <Blueprint key={key('shapes')} cfg={f.cfg} />
    ],
    [
      'stars',
      'Stars',
      starred && `${f.starStyle} by ${f.scope}`,
      s.rest === s.shown && <StarClose key={key('stars')} cfg={f.cfg} />
    ],
    [
      'nebula',
      'Nebula',
      inked && (f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`),
      s.rest === s.shown && <GasPlot key={key('nebula')} design={s.shown} />
    ]
  ];
  return (
    <div className="layers" role="group" aria-label="Layers. Press one to reroll it">
      {list.map(([id, name, note, art], i) => (
        <Press key={id} className="layer" onClick={() => s.reroll(id)}>
          <span className="layer-art">
            {art}
            <Taken taken={s.taken} id={id} i={i} phase={s.phase} />
          </span>
          <span className="layer-name">
            {name} <u>Reroll</u>
          </span>
          <span className="data">{note ? <Set text={note} /> : '\u00a0'}</span>
        </Press>
      ))}
    </div>
  );
}

function Swatches({ s }) {
  // Where the codes don't all fit (see proof.css), one shows: the last color pointed at or pressed
  const [pick, setPick] = useState(0);
  const shown = Math.min(pick, s.inks.length - 1);
  return (
    <div className="swatches" role="group" aria-label="Colors. Press one to change it">
      {s.inks.map((c, i) => (
        <button
          key={i}
          style={/** @type {any} */ ({ '--i': i })}
          data-shown={i === shown || undefined}
          data-late={i >= s.inks.length / 2 || undefined}
          onPointerEnter={() => setPick(i)}
          onFocus={() => setPick(i)}
          onClick={() => {
            setPick(i);
            s.recolor(i);
          }}
          aria-label={`Change ${c}`}
        >
          <i key={c} style={{ background: c }} />
          <span>{c}</span>
        </button>
      ))}
    </div>
  );
}

const DOING = { plot: 'Plotting', ink: 'Printing', stars: 'Printing' };

function Actions({ s }) {
  return (
    <div className="actions">
      <Press className="primary" onClick={s.generate} aria-busy={s.waiting}>
        <Set text={(s.waiting && DOING[s.phase]) || 'Generate'} />
      </Press>
      <Press className="second" onClick={s.shuffle}>
        Shuffle
      </Press>
      <Press className="second" aria-pressed={s.saved} onClick={s.save}>
        <Set text={s.saved ? 'Saved' : 'Save'} />
      </Press>
    </div>
  );
}

function Hero({ s }) {
  const f = s.facts;
  return (
    <section className="hero hero-proof" data-phase={s.phase}>
      <div className="plate">
        <Marks />
        <Plate
          design={s.design}
          renderDesignBlob={s.renderDesignBlob}
          isTune={s.isTune}
          isHack={s.isHack}
          onPhase={s.onPhase}
        />
        <Guide guide={s.guide} />
        <Takeover phase={s.phase} taken={s.taken} />
        <div className="colorbar">
          <ShareBar
            palette={s.inks}
            shares={s.phase === 'plot' ? null : s.shares}
            label={s.phase !== 'plot'}
          />
        </div>
      </div>
      <div className="caption">
        <div className="cap-main">
          <div className={`piece ${s.phase === 'plot' ? 'lined' : ''}`}>
            <Emblem seed={f.seed} palette={f.palette} size={44} />
            <div>
              <h1>
                <Set text={f.name} />
              </h1>
              <span className="data">
                <Set text={s.phase === 'hack' ? 'override' : f.seed} />
              </span>
            </div>
          </div>
          <Actions s={s} />
        </div>
        <Layers s={s} />
        <div className="coloring">
          <div className="inkrow">
            <Swatches s={s} />
            <Taken taken={s.taken} id="color" i={3} phase={s.phase} />
          </div>
          <button className="layer-name" onClick={() => s.reroll('color')}>
            Color <u>Reroll</u>
          </button>
        </div>
        <div className="shirt">
          <ProofShirt
            size={s.phone ? 150 : 200}
            design={s.rest}
            renderDesignBlob={s.renderDesignBlob}
            onClick={() => s.go('shop')}
          />
          <button className="textlink" onClick={() => s.go('product')}>
            Print it
          </button>
        </div>
      </div>
    </section>
  );
}

/* ---------- the rest of the page ---------- */

// A section that plots itself in when it is first reached: heading set, boxes drawn, then filled
function Section({ title, more = null, className = '', children }) {
  const [ref, seen] = useSeen();
  return (
    <section ref={ref} className={className} data-seen={seen || undefined}>
      <header className="sec-head">
        <h2>
          <Set text={title} on={seen} />
        </h2>
        {more}
      </header>
      {children(seen)}
    </section>
  );
}

function Cards({ s, products }) {
  return (
    <div className="cards">
      {products.map((p, i) => (
        <button
          className="card"
          key={p.id}
          style={/** @type {any} */ ({ '--i': i % 8 })}
          onClick={() => s.go('product')}
        >
          <Marks />
          <span className="photo">
            <ProductPhoto product={p} />
          </span>
          <ShareBar palette={s.facts.palette} shares={s.shares} />
          <span className="card-foot">
            <span>{p.title}</span>
            <span className="data">{WHO[p.id] ?? ''}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function Home({ s }) {
  return (
    <>
      <Hero s={s} />
      <Section
        title="Wear it"
        more={
          <button className="textlink" onClick={() => s.go('shop')}>
            All {PRODUCTS.length} products
          </button>
        }
      >
        {() => <Cards s={s} products={[PRODUCTS[0], PRODUCTS[4], PRODUCTS[9], PRODUCTS[12]]} />}
      </Section>
    </>
  );
}

function Shop({ s }) {
  const [key, setKey] = useState(null);
  const active = SHOP_CATEGORIES.find(c => c.key === key);
  const list = active ? PRODUCTS.filter(p => active.ids.includes(p.id)) : PRODUCTS;
  return (
    <div data-seen>
      <header className="shop-head">
        <div>
          <h1>
            <Set text="Shop" />
          </h1>
          <p>
            <Set text={`Everything here is wearing ${s.facts.name}.`} delay={0.1} />
          </p>
        </div>
        <div className="shop-plot">
          {s.facts.shapes ? <Blueprint cfg={s.facts.cfg} /> : <StarMap cfg={s.facts.cfg} />}
        </div>
      </header>
      <nav className="tabs" aria-label="Product type">
        {[{ key: null, label: 'All', ids: PRODUCTS }, ...SHOP_CATEGORIES].map(c => (
          <button key={c.label} aria-pressed={c.key === key} onClick={() => setKey(c.key)}>
            {c.label} <span className="data">{c.ids.length}</span>
          </button>
        ))}
      </nav>
      <Cards key={key ?? 'all'} s={s} products={list} />
    </div>
  );
}

/* ---------- the shell ---------- */

// ?six: six colors on every Generate (Aurora), the most a piece can have.
const SIX = new URLSearchParams(location.search).has('six')
  ? ['#1b2a8f', '#ff3d6e', '#ffb000', '#12c2a9', '#7a3cff', '#e8f0ff']
  : null;

function Site() {
  const {
    currentDesign: shared,
    setCurrentDesign: share,
    chosenSettings,
    renderDesignBlob
  } = useStudio();
  const [currentDesign, setCurrentDesign] = useState(shared);
  // The last piece whose reveal is over. The shirt and the layers' pictures are made from this one.
  const [rest, setRest] = useState(null);
  const [page, setPage] = useState(location.hash.slice(1) || 'home');
  const [phone] = useState(() => innerWidth < 760);
  // `drawn` is the piece whose line work is up; `inked` is the one whose colours are
  const [drawn, setDrawn] = useState(currentDesign);
  const [inked, setInked] = useState(currentDesign);
  const [phase, setPhase] = useState('plot');
  const [shares, setShares] = useState(null);
  const [saved, setSaved] = useState(false);
  const [rolls, setRolls] = useState({ shapes: 0, stars: 0, nebula: 0, color: 0 });
  const [slow, setSlowOn] = useState(false);
  const [taken, setTaken] = useState(null);
  const [guide, setGuide] = useState(null);
  useEffect(() => setGuide(null), [inked]);
  const kind = useRef('new');
  const flightRef = useRef(null); // an opened animation's loop, for the studio to pick up
  const again = useRef(null);
  // The two pages that print the piece as it is made
  const home = page === 'home' || page === 'studio';
  const waiting = home && (phase !== 'done' || inked !== currentDesign) && kind.current !== 'tune';
  const finished = phase === 'done' && (!home || inked === currentDesign);
  useEffect(() => {
    if (!finished) return undefined;
    const a = setTimeout(() => setRest(currentDesign), home ? 140 : 0);
    // The product photos wear the site's shared design, so it hears last
    const b = setTimeout(() => share(currentDesign), home ? 1400 : 0);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [finished, home, currentDesign, share]);
  const amount = chosenSettings.geometry.nebulaAmount ?? 'auto';
  useEffect(() => (finished ? stockSeeds([amount, 'full']) : undefined), [finished, amount]);
  const facts = useFacts(home ? drawn : currentDesign);
  const inks = useMemo(
    () =>
      resolveDesignPalette(home ? inked : currentDesign).map(c =>
        tinycolor(c).toHexString().toUpperCase()
      ),
    [home, inked, currentDesign]
  );

  // The visit's opening piece rolls automatic colours; state them (see `pinned`)
  useEffect(() => {
    if (SIX || currentDesign.colors.length < 2)
      setCurrentDesign(
        pinned(currentDesign.seed, SIX ?? currentDesign.colors, currentDesign.settings)
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // `what`: 'new' prints a piece from its line work, 'tune' changes the one on the plate, 'hack' is
  // Shuffle taking over (proofHack), with what it overrode
  const make = (what, build) => {
    if (waiting) {
      again.current = () => make(what, build);
      return;
    }
    kind.current = what;
    logPress(what);
    setSaved(false);
    if (what === 'new') setPhase('plot');
    if (what === 'hack') setPhase('hack');
    const made = build();
    // With the new piece's own colour, which the page only takes on once it lands
    const ink = what === 'hack' && blockPalette(resolveDesignPalette(made.design)).keys[0];
    setTaken(
      ink ? { ...made.taken, ink, now: settingsOf(made.taken, made.mine, made.design) } : null
    );
    setCurrentDesign(what === 'hack' ? made.design : made);
  };
  useEffect(() => {
    if (waiting || !again.current) return;
    const run = again.current;
    again.current = null;
    run();
  }, [waiting]);
  // Off the pages that print it, a new piece has nothing to wait for
  useEffect(() => {
    if (home || phase === 'done') return undefined;
    const t = setTimeout(() => setPhase('done'), 400);
    return () => clearTimeout(t);
  }, [home, phase]);
  const go = to => {
    history.replaceState(null, '', `#${to}`);
    kind.current = 'new';
    setPhase(to === 'home' || to === 'studio' ? 'plot' : 'done');
    setPage(to);
    scrollTo(0, 0);
  };
  const makeNew = () =>
    pinned(readySeed(chosenSettings.geometry), SIX ?? chosenSettings.colors, {
      geometry: chosenSettings.geometry
    });
  const makeHack = () => {
    const p = shuffleDesign(chosenSettings);
    const design = pinned(readySeed(p.geometry), SIX ?? p.colors ?? chosenSettings.colors, {
      geometry: p.geometry
    });
    return {
      design,
      taken: overrides(SIX ? { ...p, colors: null } : p, chosenSettings),
      mine: chosenSettings
    };
  };
  const s = {
    page,
    phone,
    go,
    facts,
    inks,
    shares,
    phase,
    waiting,
    make,
    inkedDesign: inked,
    saved,
    shown: home ? drawn : currentDesign,
    design: currentDesign,
    // null from a press until its reveal is over, which also drops the last piece's unfinished work
    rest: finished && rest === currentDesign ? rest : null,
    renderDesignBlob,
    isTune: () => kind.current !== 'new',
    isHack: () => kind.current === 'hack',
    taken,
    onPhase: (to, d, sh) => {
      setPhase(to);
      setDrawn(d);
      if (to !== 'plot') setInked(d);
      if (sh) setShares(sh);
    },
    // A gallery piece becomes the current one, on its way to another page
    adopt: (d, to, flight = null) => {
      flightRef.current = flight;
      setCurrentDesign(d);
      go(to);
    },
    save: () => setSaved(v => !v),
    generate: () => make('new', makeNew),
    shuffle: () => make('hack', makeHack),
    takeFlight: () => {
      const f = flightRef.current;
      flightRef.current = null;
      return f;
    },
    rolls,
    guide,
    reroll: layer => {
      setRolls(v => ({ ...v, [layer]: v[layer] + 1 }));
      make('tune', () => {
        const { seed, settings } = currentDesign;
        const inksNow = currentDesign.colors;
        if (layer === 'color') return pinned(seed, rollColors(inksNow.length), settings);
        const geometry = { ...settings.geometry, ...REROLL[layer]() };
        // Asked for, so a piece that came up without shapes gets some
        if (layer === 'shapes') geometry.present = true;
        if (layer !== 'nebula') setGuide({ layer, seed, colors: inksNow, settings: { geometry } });
        return pinned(seed, inksNow, { geometry });
      });
    },
    recolor: i =>
      make('tune', () => {
        const h = tinycolor(inks[i]).toHsl().h;
        const next = tinycolor({
          h: (h + 60 + Math.random() * 240) % 360,
          s: 0.65 + Math.random() * 0.35,
          l: 0.4 + Math.random() * 0.28
        }).toHexString();
        return pinned(
          currentDesign.seed,
          inks.map((c, n) => (n === i ? next : c)),
          currentDesign.settings
        );
      })
  };
  const accent = blockPalette(inks).keys[0];
  // Phones: the header is the logo and one button (Aaron: four links across a phone are "a little
  // crowded after all"). What it opens has room to say what is on each page.
  const [menu, setMenu] = useState(false);
  useScrollLock(menu);
  useEffect(() => {
    if (!menu) return undefined;
    const key = e => e.key === 'Escape' && setMenu(false);
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [menu]);
  // The page is let go before it changes, or it would open at the old one's scroll position
  const leave = then => {
    setMenu(false);
    setTimeout(then, 0);
  };
  const place = (to, label, what) => (
    <button
      aria-current={page === to || (page === 'product' && to === 'shop') ? 'page' : undefined}
      onClick={() => leave(() => page !== to && go(to))}
    >
      <b>{label}</b>
      <span className="data">{what}</span>
    </button>
  );
  const link = (to, label) => (
    <button
      aria-current={page === to || (page === 'product' && to === 'shop') ? 'page' : undefined}
      onClick={() => go(to)}
    >
      {label}
    </button>
  );
  return (
    <div
      className="opt proof"
      data-look="proof"
      data-page={page}
      style={/** @type {any} */ ({ '--accent': accent, '--on-accent': inkOn(accent) })}
    >
      <header className="top">
        <button className="brand" onClick={() => leave(() => go('home'))}>
          <img src={logoUrl} alt="" />
          <span>Chromaforge</span>
        </button>
        <nav aria-label="Main">
          {link('home', 'Create')}
          {link('studio', 'Studio')}
          {link('shop', 'Shop')}
          {link('gallery', 'Gallery')}
        </nav>
        <button
          className={`chip ${home && phase === 'plot' ? 'lined' : ''}`}
          onClick={() => go('home')}
          aria-label={`Current artwork: ${facts.name}`}
        >
          <Emblem seed={facts.seed} palette={facts.palette} size={28} />
          <span>
            <Set text={facts.name} />
          </span>
        </button>
        <button
          className="menu-key"
          aria-expanded={menu}
          aria-controls="menu"
          onClick={() => setMenu(v => !v)}
        >
          <Set text={menu ? 'Close' : 'Menu'} />
        </button>
        <button className="account" aria-label="Account">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 4h8v8H8zM4 20v-5h16v5" />
          </svg>
        </button>
      </header>
      {menu && (
        <div className="menu" id="menu">
          <nav aria-label="Menu">
            {place('home', 'Create', 'Make a piece')}
            {place('studio', 'Studio', 'Every setting')}
            {place('shop', 'Shop', `${PRODUCTS.length} products`)}
            {place('gallery', 'Gallery', 'By everyone')}
            <button onClick={() => setMenu(false)}>
              <b>Account</b>
              <span className="data">Sign in</span>
            </button>
          </nav>
          <div className="menu-now">
            <Emblem seed={facts.seed} palette={facts.palette} size={44} />
            <div>
              <h2>{facts.name}</h2>
              <span className="data">{facts.seed}</span>
            </div>
            <Press
              className="primary"
              onClick={() =>
                leave(() => {
                  // The gallery shows other people's pieces, so a new one is watched on Create
                  if (page === 'gallery') go('home');
                  s.generate();
                })
              }
            >
              Generate
            </Press>
          </div>
        </div>
      )}
      <main key={page} inert={menu}>
        {page === 'studio' ? (
          <Studio site={s} />
        ) : page === 'shop' ? (
          <Shop s={s} />
        ) : page === 'gallery' ? (
          <Gallery s={s} />
        ) : page === 'product' ? (
          <>
            <Product s={s} />
            <Section
              title="Also wearing it"
              more={
                <button className="textlink" onClick={() => go('shop')}>
                  All {PRODUCTS.length} products
                </button>
              }
            >
              {() => <Cards s={s} products={PRODUCTS.slice(1, 5)} />}
            </Section>
          </>
        ) : (
          <Home s={s} />
        )}
      </main>
      <footer className="foot">
        <ShareBar palette={inks} shares={shares} />
        <div>
          <Emblem seed={facts.seed} palette={facts.palette} size={28} />
          <span className="data">
            {facts.name}, seed {facts.seed}
          </span>
          <span className="data">chromaforge.app</span>
        </div>
      </footer>
      <button
        className="slowmo"
        aria-pressed={slow}
        onClick={() => {
          setSlow(!slow);
          setSlowOn(!slow);
        }}
      >
        Slow motion {slow ? 'on' : 'off'}
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AuthProvider>
      <StudioProvider>
        <Site />
      </StudioProvider>
    </AuthProvider>
  </BrowserRouter>
);
