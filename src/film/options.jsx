// Three refined directions for the site (2026-12-22), after looking at how Marathon's own interface
// and website are really put together: neutral surfaces, ONE accent per screen on the thing to press,
// ordinary-sized controls, and small data held to the edges of a big picture. Switch between them with
// the bar at the bottom. Dev-server only (site-options.html).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import tinycolor from 'tinycolor2';
import '../tailwind.css';
import '../styles/components.css';
import './options.css';
import logoUrl from '../assets/images/logo.svg';
import { AuthProvider } from '../context/AuthContext';
import { StudioProvider, useStudio } from '../context/StudioContext';
import ProductPhoto from '../components/ui/ProductPhoto';
import ScrambleText from '../components/ui/ScrambleText';
import { SHOP_CATEGORIES } from '../components/ui/ShopFilter';
import TshirtPreview from '../components/TshirtPreview';
import { PRODUCT_SHORT_NAMES, blockPalette } from '../adBuilder/blockType';
import { randomSeed } from '../render/prng';
import { shuffleDesign } from '../render/shuffleDesign';
import { instantViews } from '../lib/instantMockupStore';
import { getCatalogProduct, getPrintfileSpecs } from '../lib/printful';
import { resolvePlacementEntries } from '../lib/printfulPlacements';
import { createWord, pinned } from './siteHero';
import { ArtWindow, Blueprint, Emblem, GasPlot, ShareBar, StarMap, useFacts } from './artData';

const LOOKS = { console: 'Console', proof: 'Proof', blocks: 'Blocks' };
const PRODUCTS = SHOP_CATEGORIES.flatMap(c => c.ids).map(id => ({ id, title: PRODUCT_SHORT_NAMES[id], image: null }));
const WHO = { 257: "Men's", 261: "Women's", 276: "Men's" };
const pad = n => String(n).padStart(2, '0');
const inkOn = fill => (tinycolor(fill).getLuminance() > 0.3 ? '#0c0c0e' : '#ffffff');

/* ---------- shared pieces ---------- */

function Facts({ rows }) {
  return (
    <dl className="facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
const factRows = f => [
  ['Seed', f.seed],
  ['Style', f.style],
  ['Symmetry', f.symmetry ? `${f.symmetry}%` : 'None'],
  ['Shapes', f.shapes],
  ['Stars', f.stars.toLocaleString('en-US')],
  ['Nebula', f.nebula]
];

function Swatches({ s }) {
  return (
    <div className="swatches" role="group" aria-label="Colors. Press one to change it">
      {s.facts.palette.map((c, i) => (
        <button key={i} onClick={() => s.recolor(i)} aria-label={`Change ${c}`}>
          <i style={{ background: c }} />
          <span>{c}</span>
        </button>
      ))}
    </div>
  );
}

function Actions({ s, big = false }) {
  return (
    <div className="actions">
      {!big && (
        <button className="primary" onClick={s.generate} aria-busy={s.waiting}>
          <ScrambleText text={s.waiting ? 'Generating' : 'Generate'} />
        </button>
      )}
      <button className="second" onClick={s.shuffle}>
        Shuffle
      </button>
      <button className="second" aria-pressed={s.saved} onClick={s.save}>
        {s.saved ? 'Saved' : 'Save'}
      </button>
    </div>
  );
}

function Shirt({ s, size }) {
  return (
    <div className="shirt">
      <TshirtPreview size={size} waiting={s.waiting} revealed={s.landed} onShopClick={() => s.go('shop')} />
      <button className="textlink" onClick={() => s.go('product')}>
        Print it
      </button>
    </div>
  );
}

const Title = ({ f }) => (
  <div className="piece">
    <Emblem seed={f.seed} palette={f.palette} size={44} />
    <h1>{f.name}</h1>
  </div>
);

const Corners = () => (
  <div className="corners" aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </div>
);

/* ---------- the three heroes ---------- */

function ConsoleHero({ s, art }) {
  const f = s.facts;
  return (
    <section className="hero hero-console">
      <div className="rail">
        <Title f={f} />
        <Facts rows={factRows(f)} />
        <Swatches s={s} />
        <div className="rail-plot">
          <Blueprint cfg={f.cfg} />
        </div>
        <Actions s={s} />
      </div>
      <div className="stage">
        {art(<Corners />)}
        <Shirt s={s} size={s.phone ? 150 : 230} />
      </div>
    </section>
  );
}

function ProofHero({ s, art }) {
  const f = s.facts;
  return (
    <section className="hero hero-proof">
      <div className="plate">
        <Corners />
        {art()}
        <div className="colorbar">
          <ShareBar palette={f.palette} shares={s.shares} label />
        </div>
      </div>
      <div className="caption">
        <div className="cap-main">
          <Title f={f} />
          <Actions s={s} />
        </div>
        <Facts rows={factRows(f)} />
        <Swatches s={s} />
        <Shirt s={s} size={s.phone ? 150 : 200} />
      </div>
    </section>
  );
}

function BlocksHero({ s, art }) {
  const f = s.facts;
  const box = useRef(null);
  const letters = useRef([]);
  const word = useRef(null);
  useEffect(() => {
    const w = (word.current = createWord(box.current, letters.current));
    const ro = new ResizeObserver(() => w.resize());
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      w.stop();
    };
  }, []);
  useEffect(() => word.current?.busy(s.waiting), [s.waiting]);
  return (
    <section className="hero hero-blocks">
      <div className="stage">
        {art()}
        <div className="notch">
          <Title f={f} />
          <span>{f.seed}</span>
        </div>
      </div>
      <Shirt s={s} size={s.phone ? 150 : 250} />
      <div className="sheet">
        <Facts rows={factRows(f).slice(1)} />
        <Swatches s={s} />
        <Actions s={s} big />
      </div>
      <button
        ref={box}
        className="primary word"
        aria-label={s.waiting ? 'Generating' : 'Generate'}
        onClick={s.generate}
        onPointerMove={e => word.current?.pointer(e.clientX - e.currentTarget.getBoundingClientRect().left)}
        onPointerLeave={() => word.current?.pointer(null)}
      >
        {[...'GENERATE'].map((c, i) => (
          <span key={i} aria-hidden="true" ref={el => (letters.current[i] = el)}>
            {c}
          </span>
        ))}
      </button>
    </section>
  );
}

/* ---------- the rest of the page ---------- */

// The piece taken apart into its real layers
function Anatomy({ s }) {
  const f = s.facts;
  const parts = [
    { t: 'Color', n: `${f.palette.length} colors`, note: 'Each bar is as wide as its share of the piece.', plot: <ShareBar palette={f.palette} shares={s.shares} label /> },
    { t: 'Nebula', n: f.nebula === 'None' ? 'None in this one' : `${f.nebula}, ${f.nebulaShape.toLowerCase()}`, note: 'The color underneath, before anything lands on it.', plot: <GasPlot design={s.shown} /> },
    { t: 'Shapes', n: f.shapes ? `${f.shapes} in ${f.style}` : 'None in this one', note: !f.shapes ? 'Some pieces are only color and stars.' : f.symmetry ? `Built with ${f.symmetry}% symmetry.` : 'Placed freely, with no symmetry.', plot: <Blueprint cfg={f.cfg} /> },
    { t: 'Stars', n: f.stars.toLocaleString('en-US'), note: `Drawn the way ${f.scope} sees them. The largest twelve are circled.`, plot: <StarMap cfg={f.cfg} /> }
  ];
  return (
    <section className="anatomy" aria-labelledby="anatomy-title">
      <header className="sec-head">
        <h2 id="anatomy-title">What {f.name} is made of</h2>
      </header>
      <div className="parts">
        {parts.map(p => (
          <article key={p.t}>
            <div className="plotbox">{p.plot}</div>
            <h3>{p.t}</h3>
            <p className="data">{p.n}</p>
            <p>{p.note}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Cards({ s, products }) {
  return (
    <div className="cards">
      {products.map(p => (
        <button className="card" key={p.id} onClick={() => s.go('product')}>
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
  const art = kids => (
    <ArtWindow design={s.design} renderDesignBlob={s.renderDesignBlob} minWait={s.minWait} onLanded={s.onLanded}>
      {kids}
    </ArtWindow>
  );
  const Hero = { console: ConsoleHero, proof: ProofHero, blocks: BlocksHero }[s.look];
  return (
    <>
      <Hero s={s} art={art} />
      <Anatomy s={s} />
      <section>
        <header className="sec-head">
          <h2>Wear it</h2>
          <button className="textlink" onClick={() => s.go('shop')}>
            All {PRODUCTS.length} products
          </button>
        </header>
        <Cards s={s} products={[PRODUCTS[0], PRODUCTS[4], PRODUCTS[9], PRODUCTS[12]]} />
      </section>
    </>
  );
}

function Shop({ s }) {
  const [key, setKey] = useState(null);
  const active = SHOP_CATEGORIES.find(c => c.key === key);
  const list = active ? PRODUCTS.filter(p => active.ids.includes(p.id)) : PRODUCTS;
  return (
    <>
      <header className="shop-head">
        <div>
          <h1>Shop</h1>
          <p>Everything here is wearing {s.facts.name}.</p>
        </div>
        <div className="shop-plot">
          <Blueprint cfg={s.facts.cfg} />
        </div>
      </header>
      <nav className="tabs" aria-label="Product type">
        {[{ key: null, label: 'All', ids: PRODUCTS }, ...SHOP_CATEGORIES].map(c => (
          <button key={c.label} aria-pressed={c.key === key} onClick={() => setKey(c.key)}>
            {c.label} <span className="data">{c.ids.length}</span>
          </button>
        ))}
      </nav>
      <Cards s={s} products={list} />
    </>
  );
}

const PANEL = { default: 'Front', front: 'Front', back: 'Back', sleeve_left: 'Left sleeve', sleeve_right: 'Right sleeve' };

function Product({ s }) {
  const f = s.facts;
  const product = PRODUCTS[0];
  const views = useMemo(() => instantViews(product.id).slice(0, 6), [product.id]);
  const [view, setView] = useState(views[0]?.id ?? 'card');
  const [variants, setVariants] = useState([]);
  const [specs, setSpecs] = useState(null);
  const [size, setSize] = useState('M');
  const [qty, setQty] = useState(1);
  useEffect(() => {
    getCatalogProduct(product.id)
      .then(r => setVariants(r.variants ?? []))
      .catch(() => {});
    getPrintfileSpecs(product.id)
      .then(setSpecs)
      .catch(() => {});
  }, [product.id]);
  const variant = variants.find(v => v.size === size);
  const panels = (specs && variant && resolvePlacementEntries(specs, variant)) || [];
  const files = panels
    .map(([key, id]) => ({ key, file: specs.printfiles.find(p => p.printfile_id === id) }))
    .filter(p => p.file && PANEL[p.key]);
  const sizes = variants.length ? variants.map(v => v.size) : ['XS', 'S', 'M', 'L', 'XL', '2XL'];
  const price = Number(variant?.price ?? 0);
  const at = views.findIndex(v => v.id === view);
  return (
    <>
      <section className="product">
        <div className="shots">
          <div className="shot">
            <ProductPhoto product={product} view={view} lazy={false} />
            <span className="data shot-note">
              {views[at]?.name || views[at]?.display_name || 'Front'} {at + 1}/{views.length}
            </span>
          </div>
          <div className="thumbs">
            {views.map(v => (
              <button key={v.id} aria-pressed={v.id === view} aria-label={v.name || v.display_name} onClick={() => setView(v.id)}>
                <ProductPhoto product={product} view={v.id} lazy={false} thumb shimmer={false} />
              </button>
            ))}
          </div>
        </div>
        <div className="buybox">
          <div>
            <h1>Men&apos;s all-over tee</h1>
            <p className="price">{price ? `$${price.toFixed(2)}` : ' '}</p>
          </div>
          <div className="wearing">
            <Emblem seed={f.seed} palette={f.palette} size={48} />
            <div>
              <strong>{f.name}</strong>
              <span className="data">{f.seed}</span>
            </div>
            <button className="textlink">Change</button>
          </div>
          <div>
            <div className="field-head">
              <span id="opt-size">Size</span>
              <button className="textlink">Size guide</button>
            </div>
            <div className="sizes" role="group" aria-labelledby="opt-size">
              {sizes.map(z => (
                <button key={z} aria-pressed={z === size} onClick={() => setSize(z)}>
                  {z}
                </button>
              ))}
            </div>
          </div>
          <div className="field-head">
            <span>Quantity</span>
            <span className="qty">
              <button aria-label="One fewer" disabled={qty === 1} onClick={() => setQty(q => q - 1)}>
                −
              </button>
              <b aria-live="polite">{qty}</b>
              <button aria-label="One more" disabled={qty === 10} onClick={() => setQty(q => q + 1)}>
                +
              </button>
            </span>
          </div>
          <button className="primary buy">
            <span>Buy now</span>
            <span>{price ? `$${(price * qty).toFixed(2)}` : ''}</span>
          </button>
          <p className="fine">Shipping and tax are added at checkout.</p>
        </div>
      </section>
      <section className="printinfo">
        <header className="sec-head">
          <h2>How it prints</h2>
        </header>
        <div className="parts">
          {files.map(({ key, file }) => (
            <article key={key}>
              <div className="plotbox">
                <div className="panel" style={{ aspectRatio: `${file.width} / ${file.height}`, [file.height > file.width ? 'height' : 'width']: '100%' }}>
                  <PanelArt s={s} file={file} mirrorX={key === 'back'} />
                </div>
              </div>
              <h3>{PANEL[key]}</h3>
              <p className="data">
                {file.width} × {file.height} px, {file.dpi} DPI
              </p>
              <p>
                {(file.width / file.dpi).toFixed(1)} × {(file.height / file.dpi).toFixed(1)} inches
              </p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

// The artwork as this panel's own print file composes it. The back is mirrored, as it is by default
// in an order, so the two meet at the side seams.
function PanelArt({ s, file, mirrorX }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let on = true;
    let made = null;
    const k = 420 / Math.max(file.width, file.height);
    s.renderDesignBlob(s.design, Math.round(file.width * k), Math.round(file.height * k), { highDensity: true, mirrorX })
      .then(b => {
        if (!on) return;
        made = URL.createObjectURL(b);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      on = false;
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.design, file]);
  return url && <img src={url} alt="" />;
}

/* ---------- the shell ---------- */

function Site() {
  const { currentDesign, setCurrentDesign, chosenSettings, renderDesignBlob } = useStudio();
  const params = new URLSearchParams(location.search);
  const [look, setLook] = useState(LOOKS[params.get('look')] ? params.get('look') : 'console');
  const [page, setPage] = useState(location.hash.slice(1) || 'home');
  const [phone] = useState(() => innerWidth < 760);
  const [shown, setShown] = useState(currentDesign);
  const [shares, setShares] = useState(null);
  const [landed, setLanded] = useState(false);
  const [saved, setSaved] = useState(false);
  const kind = useRef('new');
  const again = useRef(null);
  const waiting = page === 'home' && kind.current !== 'tune' && (shown !== currentDesign || !landed);
  const live = page === 'home' ? shown : currentDesign;
  const facts = useFacts(live);

  // The visit's opening piece rolls automatic colours; state them (see `pinned`)
  useEffect(() => {
    if (currentDesign.colors.length < 2) setCurrentDesign(pinned(currentDesign.seed, currentDesign.colors, currentDesign.settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const make = (what, build) => {
    if (waiting) {
      again.current = () => make(what, build);
      return;
    }
    kind.current = what;
    setSaved(false);
    setCurrentDesign(build());
  };
  useEffect(() => {
    if (waiting || !again.current) return;
    const run = again.current;
    again.current = null;
    run();
  }, [waiting]);
  const go = to => {
    history.replaceState(null, '', `?look=${look}#${to}`);
    setPage(to);
    scrollTo(0, 0);
  };
  const pick = to => {
    if (to === look) return;
    history.replaceState(null, '', `?look=${to}#${page}`);
    setLook(to);
    setLanded(false);
    kind.current = 'new';
  };
  const s = {
    look,
    page,
    phone,
    go,
    facts,
    shares,
    waiting,
    landed,
    saved,
    shown: live,
    design: currentDesign,
    renderDesignBlob,
    minWait: () => (kind.current === 'tune' ? 0 : 380),
    onLanded: (d, sh) => {
      setShown(d);
      setShares(sh);
      setLanded(true);
    },
    save: () => setSaved(v => !v),
    generate: () => make('new', () => pinned(randomSeed(), chosenSettings.colors, { geometry: chosenSettings.geometry })),
    shuffle: () =>
      make('new', () => {
        const p = shuffleDesign(chosenSettings);
        return pinned(randomSeed(), p.colors ?? chosenSettings.colors, { geometry: p.geometry });
      }),
    recolor: i =>
      make('tune', () => {
        const h = tinycolor(facts.palette[i]).toHsl().h;
        const next = tinycolor({ h: (h + 60 + Math.random() * 240) % 360, s: 0.65 + Math.random() * 0.35, l: 0.4 + Math.random() * 0.28 }).toHexString();
        return pinned(currentDesign.seed, facts.palette.map((c, n) => (n === i ? next : c)), currentDesign.settings);
      })
  };
  const accent = blockPalette(facts.palette).keys[0];
  const link = (to, label) => (
    <button aria-current={page === to ? 'page' : undefined} onClick={() => go(to)}>
      {label}
    </button>
  );
  return (
    <div className="opt" data-look={look} style={/** @type {any} */ ({ '--accent': accent, '--on-accent': inkOn(accent) })}>
      <header className="top">
        <button className="brand" onClick={() => go('home')}>
          <img src={logoUrl} alt="" />
          Chromaforge
        </button>
        <nav aria-label="Main">
          {link('home', 'Create')}
          {link('shop', 'Shop')}
          {link('product', 'Product')}
        </nav>
        <button className="chip" onClick={() => go('home')} aria-label={`Current artwork: ${facts.name}`}>
          <Emblem seed={facts.seed} palette={facts.palette} size={28} />
          <span>{facts.name}</span>
        </button>
      </header>
      <main key={`${page}-${look}`}>{page === 'shop' ? <Shop s={s} /> : page === 'product' ? <Product s={s} /> : <Home s={s} />}</main>
      <footer className="foot">
        <ShareBar palette={facts.palette} shares={shares} />
        <div>
          <Emblem seed={facts.seed} palette={facts.palette} size={28} />
          <span className="data">
            {facts.name}, seed {facts.seed}
          </span>
          <span className="data">chromaforge.app</span>
        </div>
      </footer>
      <div className="switch" role="group" aria-label="Design option">
        {Object.entries(LOOKS).map(([k, v], i) => (
          <button key={k} aria-pressed={k === look} onClick={() => pick(k)}>
            {i + 1} {v}
          </button>
        ))}
      </div>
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
