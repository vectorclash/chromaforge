// Every product, all in the one piece. The bar at the foot stays put, so a new piece can be made from anywhere
// on the page and the whole shop is seen to change into it.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SHOP_CATEGORIES, shopCategoryFromSearch } from '../components/ui/ShopFilter';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { STARTER_PRODUCT_IDS, listCatalogProducts } from '../lib/printful';
import Footer from './Footer';
import Header from './Header';
import { Set, animate, calm } from './motion';
import { Button, Emblem, Tabs, V2Root } from './parts';
import { usePhone } from './phone';
import { useOpened, useWorn } from './piece';
import Card, { plainTitle } from './product/Card';
import { curve, time } from './tokens';
import './product.css';
import './shop.css';

function Shop() {
  const navigate = useNavigate();
  const phone = usePhone();
  const { design, palette, name, generate, shuffle } = useWorn('shop');
  const { recordRecentDesign } = useStudio();
  // Names, once the catalog says; the cards need nothing else from it
  const [titles, setTitles] = useState({});
  useEffect(() => {
    let on = true;
    listCatalogProducts().then(
      list => on && setTitles(Object.fromEntries(list.map(p => [p.id, plainTitle(p.title)]))),
      () => {}
    );
    return () => {
      on = false;
    };
  }, []);
  useEffect(() => {
    const t = setTimeout(() => recordRecentDesign(design), 800);
    return () => clearTimeout(t);
  }, [design, recordRecentDesign]);

  // The filter is in the address, so a link can open on one kind. Back leaves the shop rather than replaying them.
  const [search, setSearch] = useSearchParams();
  const active = shopCategoryFromSearch(search.toString());
  const shown = useMemo(
    () =>
      active ? STARTER_PRODUCT_IDS.filter(id => active.ids.includes(id)) : STARTER_PRODUCT_IDS,
    [active]
  );
  const count = (label, n) => (
    <>
      {label} <span className="data dim">{n}</span>
    </>
  );
  const kinds = [
    ['all', count('All', STARTER_PRODUCT_IDS.length)],
    ...SHOP_CATEGORIES.map(c => [c.key, count(c.label, c.ids.length)])
  ];

  // Cards that stay glide to their new places; the ones that come in just appear
  const grid = useRef(null);
  const places = useRef(new Map());
  const note = () => {
    places.current = new Map(
      [...grid.current.children].map(el => [el.dataset.id, { x: el.offsetLeft, y: el.offsetTop }])
    );
  };
  const kind = active?.key ?? 'all';
  const was = useRef(kind);
  useLayoutEffect(() => {
    if (was.current === kind) return;
    was.current = kind;
    if (calm()) return;
    for (const el of /** @type {any} */ ([...grid.current.children])) {
      const from = places.current.get(el.dataset.id);
      if (!from) animate(el, [{ opacity: 0 }, { opacity: 1 }], time.appear[0], 'linear');
      else if (from.x !== el.offsetLeft || from.y !== el.offsetTop)
        animate(
          el,
          [
            { translate: `${from.x - el.offsetLeft}px ${from.y - el.offsetTop}px` },
            { translate: '0 0' }
          ],
          time.open[0],
          `cubic-bezier(${curve})`
        ).onfinish = e => e.currentTarget.cancel();
    }
  }, [kind]);
  const pick = key => {
    note();
    setSearch(key === 'all' ? {} : { type: key }, { replace: true });
  };

  return (
    <V2Root palette={palette} data-page="shop">
      <Header phone={phone} palette={palette} piece={{ seed: design.seed, name, palette }} />
      <main className="shop">
        <header>
          <h1>Shop</h1>
          <p className="dim">
            Everything here is wearing{' '}
            <span className="whole">
              <Set text={name} />.
            </span>{' '}
            Printed for you when you order.
          </p>
        </header>
        <Tabs label="Kind of product" tabs={kinds} value={kind} onPick={pick} wrap />
        <div className="cards" ref={grid}>
          {shown.map(id => (
            <div key={id} data-id={id}>
              <Card id={id} title={titles[id] ?? ''} design={design} />
            </div>
          ))}
        </div>
      </main>
      <div className="wearbar">
        <button
          type="button"
          onClick={() => navigate('/studio')}
          aria-label={`Open ${name} in the studio`}
        >
          <Emblem seed={design.seed} palette={palette} size={36} />
          <span>
            <strong>
              <Set text={name} />
            </strong>
            <span className="data dim">
              <Set text={design.seed} />
            </span>
          </span>
        </button>
        <Button onClick={shuffle}>Shuffle</Button>
        <Button kind="main" onClick={generate}>
          Generate
        </Button>
      </div>
      <Footer palette={palette} />
    </V2Root>
  );
}

export default function ShopPage() {
  usePageMeta({
    title: 'Shop',
    description:
      'Put your favorite Chromaforge art on tees, hoodies, hats, bags and more, each one printed just for you.',
    path: '/shop'
  });
  const open = useOpened();
  if (!open)
    return (
      <V2Root palette={[]}>
        <p className="opening" role="status">
          Opening
        </p>
      </V2Root>
    );
  return <Shop />;
}
