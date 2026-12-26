// Where Stripe sends people back to. The order is confirmed on the server, usually before they arrive, so this
// asks until it hears. "Not yet" is never called a failure, and a failure after payment says the money is safe.
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { getOrder } from '../lib/checkout';
import Shell from './Shell';
import { money } from './account/Orders';
import { Set } from './motion';
import { Button, Making } from './parts';
import { useWorn } from './piece';
import { plainTitle } from './product/Card';
import './account.css';

const KEY = 'chromaforge:lastOrderId';
const PICTURE = 'chromaforge:lastOrderPicture'; // the photo they bought from: an order's row has none
const EVERY = 2000;
const TRIES = 45; // 90 seconds: print files are made after payment
// The ones to stop asking at. Not every ending: a canceled or refunded order must never read as confirmed here.
const SETTLED = ['submitted', 'fulfilled', 'failed'];

export default function OrderPage() {
  usePageMeta({ title: 'Order confirmation', path: '/checkout/success', noindex: true });
  const navigate = useNavigate();
  const worn = useWorn('order');
  // Kept for the tab's life: a phone may reload this page by itself, and it has to show the order again
  const [id] = useState(() => sessionStorage.getItem(KEY));
  const [picture] = useState(() => sessionStorage.getItem(PICTURE));
  const [order, setOrder] = useState(null);
  const [slow, setSlow] = useState(false); // long enough to say that it is being confirmed
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!id) return undefined;
    let on = true;
    let tries = 0;
    let next;
    const grace = setTimeout(() => setSlow(true), 1200);
    const ask = async () => {
      try {
        const row = await getOrder(id);
        if (!on) return;
        setOrder(row);
        if (SETTLED.includes(row.status)) return;
      } catch {
        // The row can be a moment behind the redirect
      }
      if (!on) return;
      if (++tries >= TRIES) setLate(true);
      else next = setTimeout(ask, EVERY);
    };
    ask();
    return () => {
      on = false;
      clearTimeout(grace);
      clearTimeout(next);
    };
  }, [id]);
  const paid = order?.status === 'paid';
  const failed = order?.status === 'failed';
  const good = paid || (order && SETTLED.includes(order.status) && !failed);
  const [title, text] = !id
    ? ['No order here', 'This page shows an order you just placed. Yours are all in your account.']
    : failed
      ? [
          'We hit a snag',
          'Your payment went through, but something went wrong sending your order to production. We’re looking into it. There’s nothing you need to do.'
        ]
      : good
        ? [
            'Order confirmed',
            paid
              ? 'Your payment went through. We’re preparing your print files now.'
              : 'Your order is on its way to production.'
          ]
        : late
          ? [
              'Still confirming',
              'This is taking longer than usual. We’ll keep at it. Look in your account in a few minutes.'
            ]
          : slow
            ? ['Confirming', 'We’re checking your payment and sending your order to production.']
            : [' ', ' '];
  const item = order?.order_items?.[0];
  return (
    <Shell page="ordered" worn={worn}>
      <header className="page-head" role="status">
        <h1>
          <Set text={title} />
        </h1>
        <p key={text}>{text}</p>
      </header>
      {id && (
        <div className="order-card">
          <span className="order-pic">
            {item && picture && (
              <img className="pic-sharp" src={picture} alt={item.product_title} />
            )}
            <Making on={!order && !late} palette={worn.palette} />
          </span>
          {item && (
            <dl>
              <dt>{plainTitle(item.product_title)}</dt>
              <dd className="dim">{item.variant_label}</dd>
              <dd className="dim">Quantity {item.quantity}</dd>
              <dd className="data">{money(order.total_cents)}</dd>
            </dl>
          )}
        </div>
      )}
      <div className="order-next">
        <Button kind="main" onClick={() => navigate('/account')}>
          See your orders
        </Button>
        <Link to="/shop">Keep shopping</Link>
      </div>
    </Shell>
  );
}
