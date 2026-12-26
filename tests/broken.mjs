// Each thing behind the site failing, being slow, or not being there. The page says so in words, and still works.
//   node tests/broken.mjs [engine] [width]
import { BASE, health, open, order, report } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const ok = report(`broken ${engine} ${w}`);
const all = () => true;
const CASES = [
  [
    'gallery, no designs',
    '/gallery',
    /rest\/v1\/designs/,
    { status: 500 },
    /couldn’t load the gallery/
  ],
  ['gallery, offline', '/gallery', /./, 'abort', /couldn’t load the gallery/],
  ['gallery, no likes or picks', '/gallery', /likes|featured/, { status: 500 }, /pieces\. Drag/],
  ['gallery, slow', '/gallery', /rest\/v1\/designs/, { wait: 2500 }, /Reading every piece/],
  ['gallery, no thumbnails', '/gallery', /object\/public/, { status: 429 }, /pieces\. Drag/],
  ['home, offline', '/', /./, 'abort', /Generate/],
  ['shop, no catalog', '/shop', /printful-catalog/, { status: 500 }, /Reversible Bucket Hat/],
  ['shop, slow catalog', '/shop', /printful-catalog/, { wait: 3000 }, /Generate/],
  ['product, no catalog', '/shop/257', /printful-catalog/, { status: 502 }, /couldn’t|trouble/],
  ['product, no sizes', '/shop/257', /sizes=1/, { status: 500 }, /Printed panels/],
  ['product, no print sizes', '/shop/257', /printfiles=1/, { status: 500 }, /./],
  [
    'account, no orders',
    '/account',
    /rest\/v1\/orders/,
    { status: 500 },
    /couldn’t load your orders/
  ],
  [
    'account, no profile',
    '/account',
    /rest\/v1\/profiles/,
    { status: 500 },
    /couldn’t load your profile/
  ],
  [
    'account, no pieces',
    '/account',
    /rest\/v1\/designs/,
    { status: 500 },
    /couldn’t load your pieces/
  ],
  ['account, offline', '/account', /rest|functions/, 'abort', /couldn’t/],
  [
    'a shared piece, offline',
    '/studio?id=aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
    /rest\/v1\/designs/,
    'abort',
    /Generate/
  ],
  [
    'a dead shared piece',
    '/studio?id=aaaaaaaa-aaaa-4aaa-8aaa-000000009999',
    /^$/,
    null,
    /Generate/
  ],
  ['the style guide', '/style', /^$/, null, /Reset your password/],
  ['a bad address', '/studio?id=%27%22%3E%3Cb%3E', /^$/, null, /Generate/],
  ['a product that isn’t', '/shop/999999', /^$/, null, /isn’t here|couldn’t/],
  ['a product that isn’t a number', '/shop/../../x', /^$/, null, /./],
  ['a dead piece in the gallery', '/gallery?piece=nope&kind=zzz&show=mine', /^$/, null, /pieces/],
  [
    'an order whose answer never comes',
    '/checkout/success',
    /rest\/v1\/orders/,
    { status: 500 },
    /Confirming/
  ]
];
let next = 0;
async function one([name, path, match, what, want]) {
  const site = await open({
    engine,
    w: Number(w),
    user: true,
    orders: [order(1, 'paid')],
    quiet: /Failed to load resource|ERR_FAILED|net::|access control|CORS|NetworkError|Load failed/,
    answer: (url, method) => (what && match.test(url) && all(method) ? what : null),
    init: path.startsWith('/checkout')
      ? () =>
          sessionStorage.setItem('chromaforge:lastOrderId', '99999999-9999-4999-8999-000000000001')
      : undefined
  });
  const { p, db } = site;
  try {
    await p.goto(BASE + path);
    await p.waitForSelector('.v2 main', { timeout: 15000 });
    let said = '';
    for (let i = 0; i < 40 && !want.test(said); i++) {
      await p.waitForTimeout(250);
      said = await p.locator('.v2').innerText();
    }
    ok(`${name}: says it`, want.test(said), said.replace(/\s+/g, ' ').slice(0, 300));
    // The guide quotes one, as what not to say
    if (path === '/style') said = said.replace('Error: failed to fetch', '');
    await p.waitForTimeout(700);
    let wrong = await health(p);
    // A picture that never came is drawn from its seed, which takes a moment
    for (let i = 0; i < 20 && /pictures missing/.test(wrong.join()); i++) {
      await p.waitForTimeout(400);
      wrong = await health(p);
    }
    ok(`${name}: page is well`, !wrong.length, wrong.join(', '));
    ok(
      `${name}: no raw error shown`,
      !/fetch|JSON|status code|supabase|PGRST|broken on purpose|Edge Function/i.test(said),
      said.match(
        /.{0,40}(fetch|JSON|status code|supabase|PGRST|broken on purpose|Edge Function).{0,40}/i
      )?.[0]
    );
    ok(
      `${name}: nothing uncaught`,
      !db.errors.length,
      [...new Set(db.errors)].slice(0, 2).join(' | ')
    );
  } catch (e) {
    ok(name, false, e.message.split('\n')[0]);
  } finally {
    await site.close();
  }
}
await Promise.all(
  [0, 1, 2].map(async () => {
    while (next < CASES.length) await one(CASES[next++]);
  })
);
// A reload right after paying, which a phone may do by itself, still shows the order
{
  const site = await open({
    engine,
    w: Number(w),
    user: true,
    orders: [order(1, 'submitted')]
  });
  const { p } = site;
  await p.goto(BASE + '/checkout/success');
  await p.getByText('No order here').first().waitFor({ timeout: 15000 });
  await p.evaluate(() =>
    sessionStorage.setItem('chromaforge:lastOrderId', '99999999-9999-4999-8999-000000000001')
  );
  for (const time of ['first', 'second']) {
    await p.reload();
    const seen = await p
      .getByText('on its way to production')
      .waitFor({ timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    ok(`an order just placed: there on the ${time} load`, seen);
  }
  await p.goto(BASE + '/shop/257?checkout=canceled');
  const tall = await p.locator('.note').evaluate(e => e.offsetHeight);
  ok('a message with no button has room around it', tall >= 44, `${tall}px`);
  await site.close();
}
// Bought, paid, and back: the page they land on shows the photo they bought from
{
  const site = await open({
    engine,
    w: Number(w),
    user: true,
    orders: [order(77, 'submitted')]
  });
  const { p, db } = site;
  await p.route('https://checkout.test/**', r =>
    r.fulfill({ contentType: 'text/html', body: 'paying' })
  );
  await p.goto(BASE + '/shop/615');
  await p.getByRole('button', { name: 'L', exact: true }).click({ timeout: 20000 });
  await p.waitForFunction(
    () =>
      [...document.querySelectorAll('.photos img, main img')].some(i => i.src.startsWith('blob:')),
    null,
    { timeout: 30000 }
  );
  await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /^Buy/ }).filter({ visible: true }).first().click();
  await p.waitForURL('https://checkout.test/**', { timeout: 30000 });
  const sent = db.orderBodies.at(-1).mockupImageUrl;
  await p.goto(BASE + '/checkout/success');
  const pic = p.locator('.order-card .order-pic img');
  const src = await pic.getAttribute('src', { timeout: 15000 }).catch(() => null);
  ok('the order shows the photo it was bought from', src === sent && /instant-615/.test(src), src);
  const drawn = await pic
    .evaluate(i => i.decode().then(() => i.naturalWidth > 0))
    .catch(() => false);
  ok('and it loads', drawn);
  await site.close();
}
// The names the cards know by heart are still the catalog's
{
  const { NAMES } = await import('../src/v2/product/names.js');
  const site = await open({ engine });
  await site.p.goto(`${BASE}/shop/257`);
  for (const [id, name] of Object.entries(NAMES)) {
    await site.p.goto(`${BASE}/shop/${id}`);
    await site.p.waitForFunction(
      () => document.querySelector('.buying h1')?.innerText.trim(),
      null,
      { timeout: 15000 }
    );
    const said = await site.p
      .locator('.buying h1')
      .evaluate(e => (e.querySelector('.sr-only') ?? e).textContent.trim());
    ok(`${id} is called what the catalog calls it`, said === name, `${name}, not ${said}`);
  }
  await site.close();
}
ok.end();
