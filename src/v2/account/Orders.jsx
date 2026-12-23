// Orders on their way, and the ones that are done
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import FadeImage from '../../components/ui/FadeImage';
import { getActiveOrderPreviews, listMyActiveOrders, listMyOrderHistory } from '../../lib/checkout';
import { humanError } from '../../lib/errorMessage';
import { Button, Making, Tabs } from '../parts';

const PAGE = 20;
// Printful holds an order for a check of its own, which is not the customer's to clear: it says so, no more.
const STATUS = {
  paid: 'Processing',
  submitted: 'In production',
  on_hold: 'On hold',
  fulfilled: 'Shipped',
  delivered: 'Delivered',
  refunded: 'Refunded',
  failed: 'Needs attention',
  canceled: 'Canceled'
};
export const money = cents => `$${(cents / 100).toFixed(2)}`;

// The latest package that can be followed. Checked here too: it ends up in a link.
const tracking = order =>
  [].concat(order.shipments ?? []).findLast(s => s?.tracking_url?.startsWith?.('https://'))
    ?.tracking_url;

function Order({ order, preview, pending, palette }) {
  const item = order.order_items?.[0];
  const follow = tracking(order);
  const [gone, setGone] = useState(false);
  return (
    <li className="order-row">
      {(preview || pending) && !gone && (
        <span className="order-pic">
          {preview && (
            <FadeImage
              src={preview}
              alt={`${item?.product_title ?? 'This order'}, as Printful will make it`}
              onError={() => setGone(true)}
            />
          )}
          <Making on={!preview} palette={palette} />
        </span>
      )}
      <div>
        <strong>{item?.product_title ?? 'Order'}</strong>
        <span className="dim">
          {[
            item?.variant_label,
            item && item.quantity > 1 && `${item.quantity} of them`,
            new Date(order.created_at).toLocaleDateString('en-US', {
              month: 'long',
              day: 'numeric',
              year: 'numeric'
            })
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
        {follow && (
          <a href={follow} target="_blank" rel="noopener noreferrer">
            Track package
          </a>
        )}
      </div>
      <div className="order-end">
        <span
          className="order-status"
          data-loud={['on_hold', 'failed'].includes(order.status) || undefined}
        >
          {STATUS[order.status] ?? STATUS.submitted}
        </span>
        <span className="data">{money(order.total_cents)}</span>
      </div>
    </li>
  );
}

/** @param {{ palette: string[], ready: boolean }} props */
export default function Orders({ palette, ready }) {
  const [tab, setTab] = useState('active');
  const [active, setActive] = useState(null);
  const [previews, setPreviews] = useState(null);
  const [past, setPast] = useState(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  useEffect(() => {
    if (!ready) return undefined;
    let on = true;
    listMyActiveOrders().then(
      rows => {
        if (!on) return;
        setActive(rows);
        // Asks Printful, so only when there is something to ask about
        if (rows.length) getActiveOrderPreviews().then(p => on && setPreviews(p));
      },
      err => on && setBad(humanError(err, 'We couldn’t load your orders.'))
    );
    return () => {
      on = false;
    };
  }, [ready]);
  const further = useCallback(async before => {
    setBusy(true);
    setBad('');
    try {
      const rows = await listMyOrderHistory({ limit: PAGE, before });
      setPast(list => (before ? [...list, ...rows] : rows));
      setMore(rows.length === PAGE);
    } catch (err) {
      setBad(humanError(err, 'We couldn’t load your orders.'));
    } finally {
      setBusy(false);
    }
  }, []);
  const pick = id => {
    setTab(id);
    setBad('');
    if (id === 'past' && !past && !busy) further(null);
  };
  const list = tab === 'active' ? active : past;
  return (
    <section className="orders">
      <h2>Orders</h2>
      <Tabs
        label="Orders"
        tabs={[
          ['active', 'On the way'],
          ['past', 'Past']
        ]}
        value={tab}
        onPick={pick}
      />
      <div className="orders-in" aria-busy={!list && !bad}>
        {bad && (
          <p className="said" data-bad="">
            {bad}
          </p>
        )}
        {!list && !bad && <p className="dim">Looking up your orders.</p>}
        {list && !list.length && (
          <p className="dim">
            {tab === 'active' ? (
              <>
                Nothing on the way. <Link to="/shop">See what your piece looks like worn.</Link>
              </>
            ) : (
              'No past orders.'
            )}
          </p>
        )}
        <ul>
          {(list ?? []).map(o => (
            <Order
              key={o.id}
              order={o}
              palette={palette}
              preview={tab === 'active' ? previews?.[o.id] : null}
              pending={tab === 'active' && !previews && !!o.printful_order_id}
            />
          ))}
        </ul>
        {tab === 'past' && more && (
          <Button onClick={() => further(past[past.length - 1].created_at)} disabled={busy}>
            {busy ? 'One moment' : 'Show more'}
          </Button>
        )}
      </div>
    </section>
  );
}
