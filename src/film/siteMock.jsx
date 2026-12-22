// A mockup of parts of the site in the film's cut-sheet look (menuLooks.js), for Aaron to judge
// whether Chromaforge could move this way (2026-12-22). Not a redesign: three pages' worth of layout
// over the real generator and real instant product photos. Dev-server only (site-mockup.html).
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import tinycolor from 'tinycolor2';
import '../tailwind.css';
import '../styles/components.css';
import './siteMock.css';
import logoUrl from '../assets/images/logo.svg';
import { AuthProvider } from '../context/AuthContext';
import { StudioProvider, useStudio } from '../context/StudioContext';
import ProductPhoto from '../components/ui/ProductPhoto';
import { SHOP_CATEGORIES } from '../components/ui/ShopFilter';
import { PRODUCT_SHORT_NAMES, blockPalette } from '../adBuilder/blockType';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { instantViews } from '../lib/instantMockupStore';
import { getCatalogProduct } from '../lib/printful';
import PlayHero from './siteHero';

const PRODUCTS = SHOP_CATEGORIES.flatMap(c => c.ids).map(id => ({ id, title: PRODUCT_SHORT_NAMES[id], image: null }));
const WHO = { 257: "Men's", 261: "Women's", 276: "Men's" };
const pad = (n, w = 2) => String(n).padStart(w, '0');
const inkOn = fill => (tinycolor(fill).getLuminance() > 0.3 ? '#0b0a0f' : '#f2f2ee');

// A word set as large as its box is wide, or as tall as `max` allows
function Fit({ children, max = 400, stretch = 'expanded', as: Tag = 'span' }) {
  const box = useRef(null);
  const [size, setSize] = useState(40);
  useLayoutEffect(() => {
    const el = box.current;
    const g = document.createElement('canvas').getContext('2d');
    const fit = () => {
      g.font = `900 ${stretch} 100px Archivo`;
      const w = g.measureText(String(children)).width * 0.97;
      setSize(Math.min(max, (100 * el.clientWidth) / w));
    };
    fit();
    document.fonts.load(`900 ${stretch} 100px Archivo`).then(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children, max, stretch]);
  return (
    <Tag ref={box} className={`fit ${stretch === 'expanded' ? 'wide' : 'tight'}`} style={{ fontSize: size }}>
      {children}
    </Tag>
  );
}

function Header({ page, go, children }) {
  const link = (to, label) => (
    <button className="cell nav" aria-current={page === to ? 'page' : undefined} onClick={() => go(to)}>
      {label}
    </button>
  );
  return (
    <header className="bar">
      <button className="cell brand" onClick={() => go('home')}>
        <img src={logoUrl} alt="" />
        <span className="wide">Chromaforge</span>
      </button>
      {children}
      {link('shop', 'Shop')}
      {link('product', 'Product')}
    </header>
  );
}

function Home({ onShown, go }) {
  return (
    <>
      <PlayHero onShown={onShown} go={go} />
      <section className="about">
        <div className="cell about-head">
          <h2 className="wide">I wanted to make art with code. Then I kept going.</h2>
        </div>
        <div className="cell about-text">
          <p>
            Chromaforge makes original artwork right in your browser. Hit Generate, get something new. Keep the ones you love,
            share them, or wear one.
          </p>
        </div>
      </section>
      <ShopGrid products={[PRODUCTS[4], PRODUCTS[7], PRODUCTS[9], PRODUCTS[12]]} go={go} />
    </>
  );
}

function ShopGrid({ products, go }) {
  return (
    <div className="grid-cells">
      {products.map(p => (
        <button className="cell card" key={p.id} onClick={() => go('product')}>
          <span className="photo">
            <ProductPhoto product={p} />
          </span>
          <span className="card-foot">
            <span className="mono">{pad(PRODUCTS.indexOf(p) + 1)}</span>
            <span className="wide">{p.title}</span>
            <span className="mono who">{WHO[p.id] ?? ''}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function Shop({ go }) {
  const [key, setKey] = useState(null);
  const active = SHOP_CATEGORIES.find(c => c.key === key);
  const list = active ? PRODUCTS.filter(p => active.ids.includes(p.id)) : PRODUCTS;
  return (
    <>
      <section className="title">
        <div className="cell title-word">
          <Fit max={300} as="h1">
            SHOP
          </Fit>
        </div>
        <div className="cell title-count">
          <Fit max={300} stretch="extra-condensed">
            {pad(list.length)}
          </Fit>
        </div>
      </section>
      <nav className="tabs" aria-label="Product type">
        {[{ key: null, label: 'All', ids: PRODUCTS }, ...SHOP_CATEGORIES].map(c => (
          <button key={c.label} className="cell" aria-pressed={c.key === key} onClick={() => setKey(c.key)}>
            <span>{c.label}</span>
            <span className="mono">{pad(c.ids.length)}</span>
          </button>
        ))}
      </nav>
      <ShopGrid products={list} go={go} />
    </>
  );
}

function Product({ design, palette }) {
  const product = PRODUCTS[0];
  const views = useMemo(() => instantViews(product.id).slice(0, 5), [product.id]);
  const [view, setView] = useState(views[0]?.id ?? 'card');
  const [variants, setVariants] = useState([]);
  const [size, setSize] = useState('M');
  const [qty, setQty] = useState(1);
  useEffect(() => {
    getCatalogProduct(product.id)
      .then(r => setVariants(r.variants ?? []))
      .catch(() => {});
  }, [product.id]);
  const sizes = variants.length ? variants.map(v => v.size) : ['XS', 'S', 'M', 'L', 'XL', '2XL'];
  const price = Number(variants.find(v => v.size === size)?.price ?? 36.54);
  return (
    <section className="product">
      <div className="cell product-photo">
        <ProductPhoto product={product} view={view} lazy={false} />
      </div>
      <div className="product-views">
        {views.map((v, i) => (
          <button key={v.id} className="cell" aria-pressed={v.id === view} aria-label={v.name || v.display_name} onClick={() => setView(v.id)}>
            <ProductPhoto product={product} view={v.id} lazy={false} thumb shimmer={false} />
            <span className="mono">{pad(i + 1)}</span>
          </button>
        ))}
      </div>
      <div className="cell product-side">
        <div className="product-name">
          <h1 className="wide">Tee</h1>
          <p>All-Over Print Men&apos;s Crew Neck T-Shirt</p>
        </div>
        <div className="choice">
          <div className="choice-head">
            <span>Artwork</span>
            <span className="mono">{design.seed}</span>
          </div>
          <div className="strip" aria-hidden="true">
            {palette.map((c, i) => (
              <i key={i} style={{ background: c }} />
            ))}
          </div>
        </div>
        <div className="choice">
          <div className="choice-head">
            <span id="size-label">Size</span>
            <button className="quiet">Size guide</button>
          </div>
          <div className="sizes" role="group" aria-labelledby="size-label">
            {sizes.map(s => (
              <button key={s} aria-pressed={s === size} onClick={() => setSize(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
        <div className="choice choice-line">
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
        <button className="buy">
          <span className="buy-line">
            <span>${(price * qty).toFixed(2)}</span>
            <span>plus shipping &amp; tax</span>
          </span>
          <Fit max={130}>BUY NOW</Fit>
        </button>
      </div>
    </section>
  );
}

function Mock() {
  const { currentDesign, generateRandom } = useStudio();
  const [page, setPage] = useState(location.hash.slice(1) || 'home');
  const [paper, setPaper] = useState(true);
  // The page's colours change with the artwork, on the frame it lands
  const [shown, setShown] = useState(currentDesign);
  const wearing = page === 'home' ? shown : currentDesign;
  const palette = useMemo(() => resolveDesignPalette(wearing), [wearing]);
  const c = blockPalette(palette);
  const key = c.keys[0];
  const second = c.keys[1] ?? c.darks[1] ?? c.pale;
  const go = to => {
    location.hash = to;
    setPage(to);
    scrollTo(0, 0);
  };
  return (
    <div
      className={`mock ${paper ? 'on-paper' : 'on-ink'}`}
      style={/** @type {any} */ ({ '--key': key, '--on-key': inkOn(key), '--second': second, '--on-second': inkOn(second), '--dark': c.darks[0], '--on-dark': inkOn(c.darks[0]) })}
    >
      <Header page={page} go={go}>
        <div className="cell mock-tools">
          <button onClick={() => setPaper(p => !p)}>{paper ? 'Try it dark' : 'Try it light'}</button>
          {page !== 'home' && <button onClick={generateRandom}>New artwork</button>}
        </div>
      </Header>
      <main key={page}>
        {page === 'shop' ? (
          <Shop go={go} />
        ) : page === 'product' ? (
          <Product design={currentDesign} palette={palette} />
        ) : (
          <Home onShown={setShown} go={go} />
        )}
      </main>
      <footer className="cell foot">
        <Fit max={600}>CHROMAFORGE</Fit>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AuthProvider>
      <StudioProvider>
        <Mock />
      </StudioProvider>
    </AuthProvider>
  </BrowserRouter>
);
