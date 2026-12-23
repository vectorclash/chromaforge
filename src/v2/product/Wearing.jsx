// Four more products in the same piece
import React, { useEffect, useState } from 'react';
import { STARTER_PRODUCT_IDS, listCatalogProducts } from '../../lib/printful';
import Card, { plainTitle } from './Card';

export default function Wearing({ id, design }) {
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
  const i = STARTER_PRODUCT_IDS.indexOf(id);
  const four = [1, 4, 7, 11].map(k => STARTER_PRODUCT_IDS[(i + k) % STARTER_PRODUCT_IDS.length]);
  return (
    <section className="also">
      <h2>Also wearing it</h2>
      <div className="cards">
        {four.map(p => (
          <Card key={p} id={p} title={titles[p] ?? ''} design={design} />
        ))}
      </div>
    </section>
  );
}
