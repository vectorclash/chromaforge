// Every product, all in the one piece. The bar at the foot stays put, so a new piece can be made from anywhere
// on the page and the whole shop is seen to change into it.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SHOP_CATEGORIES, shopCategoryFromSearch } from '../components/ui/ShopFilter';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { getCatalogProduct, STARTER_PRODUCT_IDS } from '../lib/printful';
import Footer from './Footer';
import Header from './Header';
import { Set } from './motion';
import { Button, Emblem, Tabs, V2Root } from './parts';
import { usePhone } from './phone';
import { useOpened, useWorn } from './piece';
import Card from './product/Card';
import './product.css';
import './shop.css';

function Shop() {
  const navigate = useNavigate();
  const phone = usePhone();
  const { design, palette, name, generate, shuffle } = useWorn('shop');
  const { recordRecentDesign } = useStudio();
  useEffect(() => {
    const t = setTimeout(() => recordRecentDesign(design), 800);
    return () => clearTimeout(t);
  }, [design, recordRecentDesign]);

  // Whether orders are being taken comes with any product, and is kept with it for ten minutes
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let here = true;
    getCatalogProduct(STARTER_PRODUCT_IDS[0])
      .then(p => here && setOpen(p.storeEnabled))
      .catch(() => {}); // not known is open: checkout asks again
    return () => {
      here = false;
    };
  }, []);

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

  // Finding is not a show: the mark glides to the kind pressed, and the products are simply the new ones
  const kind = active?.key ?? 'all';
  const pick = key => setSearch(key === 'all' ? {} : { type: key }, { replace: true });

  return (
    <V2Root palette={palette} data-page="shop">
      <Header phone={phone} palette={palette} piece={{ seed: design.seed, name, palette }} />
      <main className="shop">
        <header className="page-head">
          <h1>Shop</h1>
          <p className="dim">
            Everything here is wearing{' '}
            <span className="whole">
              <Set text={name} />.
            </span>{' '}
            {open && 'Printed for you when you order.'}
          </p>
          {!open && <p role="status">We’re not taking orders right now. Everything else works.</p>}
        </header>
        <Tabs label="Kind of product" tabs={kinds} value={kind} onPick={pick} wrap />
        <div className="cards">
          {shown.map(id => (
            <div key={id}>
              <Card id={id} design={design} />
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
      'Your own Chromaforge art on tees, hoodies, hats, bags and more. Each one is printed for you when you order.',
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
