// Four more products in the same piece
import React from 'react';
import { STARTER_PRODUCT_IDS } from '../../lib/printful';
import Card from './Card';

export default function Wearing({ id, design }) {
  const i = STARTER_PRODUCT_IDS.indexOf(id);
  const four = [1, 4, 7, 11].map(k => STARTER_PRODUCT_IDS[(i + k) % STARTER_PRODUCT_IDS.length]);
  return (
    <section className="also">
      <h2>Also wearing it</h2>
      <div className="cards">
        {four.map(p => (
          <Card key={p} id={p} design={design} />
        ))}
      </div>
    </section>
  );
}
