// Four more products in the same piece
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInstantBlank, useInstantMockup } from '../../hooks/useInstantMockup';
import { stableDefaultMockupOptions } from '../../lib/mockupDefaults';
import { STARTER_PRODUCT_IDS, listCatalogProducts } from '../../lib/printful';
import Shot from './Shot';

// Follows the piece only while near the screen: away from it, it makes nothing
export function ProductCard({ id, title, design }) {
  const box = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      rootMargin: '400px'
    });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);
  const last = useRef(null);
  if (near) last.current = design;
  const worn = last.current;
  const { url, settled } = useInstantMockup(
    worn ? id : null,
    worn,
    stableDefaultMockupOptions(id),
    { background: true }
  );
  const bare = useInstantBlank(worn ? id : null);
  return (
    <Link className="card" to={`/shop/${id}`} ref={box}>
      <span className="card-photo">
        <Shot url={url} bare={bare?.blank} waiting={!settled} view="card" label="" />
      </span>
      <span className="card-name">{title}</span>
    </Link>
  );
}

export default function Wearing({ id, design }) {
  const [titles, setTitles] = useState({});
  useEffect(() => {
    let on = true;
    listCatalogProducts().then(
      list =>
        on &&
        setTitles(
          Object.fromEntries(list.map(p => [p.id, p.title.replace(/^All-Over Print /, '')]))
        ),
      () => {}
    );
    return () => {
      on = false;
    };
  }, []);
  const i = STARTER_PRODUCT_IDS.indexOf(id);
  const four = [1, 4, 7, 11].map(k => STARTER_PRODUCT_IDS[(i + k) % STARTER_PRODUCT_IDS.length]);
  return (
    <section className="also">
      <h2>Also wearing it</h2>
      <div className="cards">
        {four.map(p => (
          <ProductCard key={p} id={p} title={titles[p] ?? ''} design={design} />
        ))}
      </div>
    </section>
  );
}
