/*
 * What every v2 test stands on: a browser, and a stand-in for everything behind the site.
 *
 * Nothing here reaches the real project. Accounts, pieces, orders, uploads and checkout are answered from `db`
 * below, so a test can save, delete and buy. The one real thing is Printful's catalog, read through our own function
 * once a day and kept in the system's temp folder.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as engines from 'playwright';

const root = path.join(import.meta.dirname, '..');
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, '.env.local'), 'utf8')
    .split('\n')
    .map(l => l.match(/^(\w+)=(.*)$/)?.slice(1))
    .filter(Boolean)
);
export const BASE = process.env.CF_TEST_URL ?? 'http://localhost:5196';
export const API = env.VITE_SUPABASE_URL;
const REF = new URL(API).hostname.split('.')[0];
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': '*'
};

/* ---------- the stand-in's contents ---------- */

export const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
export const uid = n => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const STYLES = ['lattice', 'mosaic', 'flower', 'golden'];
const PALETTES = [
  ['#1b2a8f', '#ff3d6e', '#ffb000', '#12c2a9'],
  ['#ffffff', '#f9ff00', '#00cdff', '#ff00d6', '#000000'],
  [],
  ['#752dff', '#0dd0ff', '#d3f292']
];
export const person = (id, over = {}) => ({
  id,
  username: id === ME ? 'tester' : 'someone',
  display_name: id === ME ? 'Test Person' : 'Someone Else',
  avatar_url: `https://x.test/a.jpg?v=${id === ME ? 111 : 222}`,
  is_admin: false,
  ...over
});
export const row = (n, over = {}) => ({
  id: uid(n),
  user_id: n % 4 === 0 ? ME : OTHER,
  title: `Test Piece ${n}`,
  kind: 'image',
  is_public: true,
  likes_count: n % 3,
  created_at: new Date(Date.UTC(2026, 10, 1) - n * 36e5).toISOString(),
  data: {
    generatorVersion: 16,
    seed: `test${String(n).padStart(4, '0')}`,
    colors: PALETTES[n % 4],
    settings: { geometry: { present: true, style: STYLES[n % 4], model: 'lattice' } }
  },
  ...over
});
export const flight = (n, over = {}) => {
  const r = row(n, over);
  return {
    ...r,
    kind: 'animation',
    data: {
      animation: true,
      mode: '3d',
      sceneVersion: 1,
      design: r.data,
      video: { duration: 6, speedRamp: true, logoMark: false }
    }
  };
};
export const order = (n, status, over = {}) => ({
  id: `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`,
  user_id: ME,
  status,
  total_cents: 4299 + n,
  created_at: new Date(Date.UTC(2026, 11, 20) - n * 864e5).toISOString(),
  printful_order_id: 100 + n,
  stripe_payment_intent_id: 'pi_test',
  shipments: [],
  order_items: [
    {
      product_title: 'All-Over Print Unisex Zip Hoodie',
      variant_label: 'XL',
      quantity: 1
    }
  ],
  ...over
});

/* ---------- Printful's catalog, once a day ---------- */

const KEEP = path.join(os.tmpdir(), 'chromaforge-test-catalog');
fs.mkdirSync(KEEP, { recursive: true });
const asked = new Map();
export async function catalog(url) {
  const file = path.join(
    KEEP,
    `${encodeURIComponent(url.split('printful-catalog')[1] || 'all')}.json`
  );
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 864e5)
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!asked.has(file))
    asked.set(
      file,
      (async () => {
        const key = env.VITE_SUPABASE_ANON_KEY;
        const r = await fetch(url, { headers: { apikey: key, authorization: `Bearer ${key}` } });
        const text = await r.text();
        if (!r.ok) return { status: r.status, body: JSON.parse(text) };
        const tmp = `${file}.${process.pid}`;
        fs.writeFileSync(tmp, text);
        fs.renameSync(tmp, file);
        return JSON.parse(text);
      })()
    );
  return asked.get(file);
}

/* ---------- the browser ---------- */

/**
 * @param {{ engine?: string, w?: number, h?: number, user?: boolean, admin?: boolean, rows?: any[], orders?: any[],
 *   answer?: (url: string, method: string, db: any) => any, context?: any, init?: any, quiet?: RegExp }} o
 *   `answer`: takes a request over: returns { status, body }, 'abort', { wait: ms }, or nothing to leave it alone
 */
export async function open(o = {}) {
  const engine = o.engine ?? 'chromium';
  const browser = await engines[engine].launch(
    engine === 'chromium' ? { args: ['--enable-gpu', '--use-angle=metal'] } : {}
  );
  const context = await browser.newContext({
    viewport: { width: o.w ?? 1440, height: o.h ?? ((o.w ?? 1440) < 760 ? 760 : 900) },
    ...o.context
  });
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  const me = {
    id: ME,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'test@example.com',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z'
  };
  const all = o.rows ?? [
    ...Array.from({ length: 34 }, (_, i) => row(i + 1)),
    ...[35, 36, 37, 38].map(n => flight(n))
  ];
  const db = {
    rows: all,
    likes: [all[2]?.id, all[5]?.id].filter(Boolean),
    picks: all
      .filter(r => r.kind === 'image')
      .slice(8, 14)
      .map(r => r.id),
    people: { [ME]: person(ME, { is_admin: !!o.admin }), [OTHER]: person(OTHER) },
    orders: o.orders ?? [],
    writes: [],
    orderBodies: [],
    errors: []
  };
  const session = () => ({
    access_token: `a.${Buffer.from('{"sub":"1"}').toString('base64url')}.c`,
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 36000,
    expires_at: Math.floor(Date.now() / 1000) + 36000,
    user: me
  });
  // What an engine says when a page is left while something of ours is still arriving (`health` looks for pictures
  // that never came). The last is Playwright's own code in Firefox, about a worker's request cut off: the same from a
  // file of ours still counts
  const LEFT =
    /due to access control checks|WebKitBlobResource error 1|downloadable font: download failed|^\[JavaScript Error: "NS_BINDING_ABORTED: " \{file: "chrome:\/\/juggler\//;
  const noise = o.quiet ?? /^$/;
  p.on('console', m => {
    const said = `${m.text()} ${m.location().url}`;
    if (
      m.type() === 'error' &&
      !/challenges\.cloudflare/.test(said) &&
      !noise.test(said) &&
      !LEFT.test(said)
    )
      db.errors.push(said.slice(0, 260));
  });
  p.on(
    'pageerror',
    e =>
      !noise.test(e.message) &&
      !LEFT.test(e.message) &&
      db.errors.push(`uncaught: ${e.message.slice(0, 260)}`)
  );

  await context.route('**/challenges.cloudflare.com/**', r => r.abort());
  await context.route('https://checkout.test/**', r =>
    r.fulfill({ contentType: 'text/html', body: '<h1>Stripe</h1>' })
  );
  await context.route(`${API}/**`, async r => {
    const q = r.request();
    const url = decodeURIComponent(q.url());
    const method = q.method();
    const json = (body, status = 200, more = {}) =>
      r
        .fulfill({
          status,
          contentType: 'application/json',
          headers: { ...CORS, ...more },
          body: JSON.stringify(body)
        })
        .catch(() => {});
    if (method === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS }).catch(() => {});
    if (method !== 'GET' && method !== 'HEAD')
      db.writes.push(`${method} ${url.replace(API, '').slice(0, 140)}`);
    const a = o.answer?.(url, method, db);
    if (a === 'abort') return r.abort().catch(() => {});
    if (a?.wait) await new Promise(s => setTimeout(s, a.wait));
    if (a?.status) return json(a.body ?? { message: 'broken on purpose' }, a.status);
    const post = () => q.postDataJSON();
    const one = (q.headers().accept ?? '').includes('pgrst.object');
    const eq = k => url.match(new RegExp(`[?&]${k}=eq\\.([\\w-]+)`))?.[1];
    const none = () => json({ code: 'PGRST116', message: 'no rows' }, 406);

    if (url.includes('/auth/v1/logout')) return r.fulfill({ status: 204, headers: CORS });
    if (url.includes('/auth/v1/token')) return json(session());
    if (url.includes('/auth/v1/')) return json(me);
    if (url.includes('/storage/v1/object/public')) {
      const hue = [...url].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
      return r
        .fulfill({
          contentType: 'image/svg+xml',
          headers: CORS,
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="hsl(${hue} 80% 55%)"/></svg>`
        })
        .catch(() => {});
    }
    if (url.includes('/storage/')) return json({ Key: 'x', path: 'x' });
    if (url.includes('printful-catalog')) {
      const got = await catalog(q.url());
      return got.body && got.status ? json(got.body, got.status) : json(got);
    }
    if (url.includes('printful-order-preview')) return json({ previews: [] });
    if (url.includes('create-checkout-session')) {
      db.orderBodies.push(post());
      return json({ url: 'https://checkout.test/pay', orderId: order(77, 'paid').id });
    }
    if (url.includes('/functions/')) return json({ error: 'not in the tests' }, 500);
    if (url.includes('/rest/v1/events')) return json([], 201);
    if (url.includes('/rest/v1/designs')) {
      const id = eq('id');
      if (method === 'POST') {
        const made = {
          ...row(900 + db.rows.length),
          likes_count: 0,
          created_at: new Date().toISOString(),
          ...post()
        };
        db.rows.unshift(made);
        return json(made, 201);
      }
      if (method === 'DELETE') {
        db.rows = db.rows.filter(d => d.id !== id);
        return r.fulfill({ status: 204, headers: CORS });
      }
      const by = eq('user_id');
      let list = db.rows.filter(d => (!id || d.id === id) && (!by || d.user_id === by));
      if (url.includes('kind=eq.')) list = list.filter(d => d.kind === eq('kind'));
      if (method === 'HEAD')
        return r.fulfill({
          status: 200,
          headers: { ...CORS, 'content-range': `0-0/${list.length}` }
        });
      if (url.includes('profiles'))
        list = list.map(d => ({ ...d, profiles: db.people[d.user_id] ?? null }));
      list = list.slice(0, Number(url.match(/limit=(\d+)/)?.[1] ?? 1e4));
      if (one) return list[0] ? json(list[0]) : none();
      return json(list, 200, { 'content-range': `0-${list.length}/${list.length}` });
    }
    if (url.includes('/rest/v1/featured_designs')) {
      if (method !== 'GET') return json([{ design_id: 'x' }]);
      return json(
        db.picks.map((id, i) => {
          const d = db.rows.find(x => x.id === id);
          return {
            position: i,
            design_id: id,
            designs: d ? { ...d, profiles: db.people[d.user_id] } : null
          };
        })
      );
    }
    if (url.includes('/rest/v1/likes')) {
      const id = eq('design_id');
      if (method === 'POST') db.likes.push(post().design_id);
      if (method === 'DELETE') db.likes = db.likes.filter(x => x !== id);
      const list = db.likes.filter(x => !id || x === id).map(x => ({ design_id: x }));
      return one ? json(list[0] ?? null) : json(list);
    }
    if (url.includes('/rest/v1/profiles')) {
      if (method === 'PATCH') Object.assign(db.people[ME], post());
      return json(one ? db.people[ME] : [db.people[ME]]);
    }
    if (url.includes('/rest/v1/orders')) {
      const id = eq('id');
      if (id) {
        const it = db.orders.find(x => x.id === id);
        return it ? json(it) : none();
      }
      const want =
        url
          .match(/status=in\.\(([^)]*)\)/)?.[1]
          .replace(/"/g, '')
          .split(',') ?? [];
      const before = url.match(/created_at=lt\.([^&]+)/)?.[1];
      return json(
        db.orders
          .filter(x => want.includes(x.status) && (!before || x.created_at < before))
          .slice(0, Number(url.match(/limit=(\d+)/)?.[1] ?? 100))
      );
    }
    return json([]);
  });
  if (o.user || o.admin)
    await context.addInitScript(
      ([key, s]) => {
        try {
          if (sessionStorage.getItem('test-session')) return;
          sessionStorage.setItem('test-session', '1');
          localStorage.setItem(key, s);
        } catch {
          // storage is off in this test
        }
      },
      [`sb-${REF}-auth-token`, JSON.stringify(session())]
    );
  if (o.init) await context.addInitScript(o.init);
  return { p, db, browser, context, close: () => browser.close() };
}

/* ---------- what is always true ---------- */

// The state of the page, whatever is on it: what is wrong, if anything
export const health = p =>
  p.evaluate(() => {
    const out = [];
    const v2 = document.querySelectorAll('.v2');
    if (document.body.innerText.includes('That broke')) out.push('error screen');
    else if (v2.length !== 1) out.push(`${v2.length} pages mounted`);
    else if (!document.querySelector('.v2 main')?.innerText.trim()) out.push('empty page');
    const wide = document.documentElement.scrollWidth - innerWidth;
    if (wide > 1) out.push(`scrolls sideways ${wide}px`);
    const open = document.querySelector('dialog[open], .menu, [aria-modal="true"]');
    if (!open && document.body.style.position === 'fixed') out.push('left scroll-locked');
    if (document.querySelectorAll('.note').length > 1) out.push('two notes');
    if (document.querySelector('.note')?.offsetHeight < 44) out.push('a squashed note');
    if (/undefined|NaN|\[object|null null/.test(document.querySelector('.v2')?.innerText ?? ''))
      out.push(
        `says ${document.querySelector('.v2').innerText.match(/.{0,20}(undefined|NaN|\[object|null null).{0,20}/)?.[0]}`
      );
    const blank = [...document.images].filter(
      i =>
        i.src &&
        i.complete &&
        !i.naturalWidth &&
        i.getClientRects().length &&
        i.getBoundingClientRect().top < innerHeight &&
        i.getBoundingClientRect().bottom > 0 &&
        !/x\.test/.test(i.src) &&
        !i.closest('.pic, .opened-still')?.querySelector('.pic-sharp')
    );
    if (blank.length) out.push(`${blank.length} pictures missing: ${blank[0].src.slice(0, 80)}`);
    return out;
  });
// The piece in the header, which every page has to agree on. The set word says it twice (once for screen readers).
export const pieceName = p =>
  p.evaluate(() => {
    const el =
      document.querySelector('.top-piece .sr-only') ?? document.querySelector('.top-piece');
    return el?.textContent.trim() ?? null;
  });

/** Goes there without loading the site again, as a link does */
export const travel = (p, to) =>
  p.evaluate(t => {
    history.pushState(
      { idx: (history.state?.idx ?? 0) + 1, key: String(Math.random()), usr: null },
      '',
      t
    );
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, to);

/* ---------- saying what happened ---------- */

export function report(name) {
  let bad = 0;
  const ok = (what, fine, more = '') => {
    if (!fine) bad++;
    if (!fine || process.env.CF_TEST_LOUD)
      console.log(
        `${fine ? ' ok ' : 'FAIL'}  ${name}: ${what}${more === '' ? '' : `  (${String(more).slice(0, 400)})`}`
      );
    return fine;
  };
  let count = 0;
  const wrapped = (...a) => (count++, ok(...a));
  wrapped.end = () => {
    console.log(`${bad ? 'FAIL' : 'PASS'}  ${name}: ${count - bad} of ${count}`);
    if (bad) process.exitCode = 1;
  };
  wrapped.steady = async (what, site) => {
    const wrong = await health(site.p).catch(e => [e.message.split('\n')[0]]);
    return wrapped(what, !wrong.length, wrong.join(', '));
  };
  return wrapped;
}

// Words that run past the edge of what holds them (an ellipsis is a choice, not a fault)
export const cutOff = (p, of) =>
  p.evaluate(sel => {
    const wrong = [];
    for (const e of document.querySelectorAll(sel)) {
      if (!e.getClientRects().length) continue;
      const box = e.getBoundingClientRect();
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        if (!t.data.trim() || t.parentElement.closest('.sr-only')) continue;
        let q = t.parentElement;
        while (q !== e && getComputedStyle(q).textOverflow !== 'ellipsis') q = q.parentElement;
        if (getComputedStyle(q).textOverflow === 'ellipsis') continue;
        const r = document.createRange();
        r.selectNodeContents(t);
        const b = r.getBoundingClientRect();
        if (b.width && (b.right > box.right + 2 || b.left < box.left - 2))
          wrong.push(
            `${t.data.trim().slice(0, 24)} by ${Math.round(Math.max(b.right - box.right, box.left - b.left))}`
          );
      }
    }
    return wrong;
  }, of);
