// The phone's menu, pressed by hand: from every page, every place in it goes where it says.
//   node tests/menu.mjs [engine] [width]
import { BASE, open, report, travel } from './site.mjs';

const [engine = 'webkit', w = '390'] = process.argv.slice(2);
const ok = report(`menu ${engine} ${w}`);
const PLACES = {
  Create: '/',
  Studio: '/studio',
  Shop: '/shop',
  Gallery: '/gallery',
  Account: '/account'
};
const PAGES = [
  ...Object.values(PLACES),
  '/shop/257',
  '/shop/654',
  '/shop?type=accessories',
  '/terms',
  '/checkout/success',
  '/nowhere'
];
const site = await open({ engine, w: Number(w), h: 740, user: true });
const { p, db } = site;
try {
  await p.goto(`${BASE}/`);
  await p.waitForSelector('.menu-key');
  await p.waitForTimeout(900);
  for (const from of PAGES)
    for (const [name, to] of Object.entries(PLACES)) {
      await travel(p, from);
      await p.waitForTimeout(160);
      await p.locator('.menu-key').click({ timeout: 4000 });
      await p.locator('.menu button', { hasText: name }).click({ timeout: 4000 });
      const there = await p
        .waitForFunction(want => location.pathname === want, to, { timeout: 2500 })
        .then(
          () => true,
          () => false
        );
      // and the menu is out of the way again
      const clear = await p
        .waitForFunction(() => !document.querySelector('.menu, .menu-flood'), null, {
          timeout: 2500
        })
        .then(
          () => true,
          () => false
        );
      ok(`${from} to ${name}`, there && clear, `at ${p.url()}${clear ? '' : ', menu still up'}`);
    }
  // and the quick way back, without the menu
  await travel(p, '/shop/388');
  await p.getByRole('link', { name: 'All products' }).click({ timeout: 4000 });
  await p.waitForTimeout(500);
  ok('a product to All products', new URL(p.url()).pathname === '/shop', p.url());
  ok('no errors', !db.errors.length, [...new Set(db.errors)].slice(0, 4).join(' | '));
} catch (e) {
  ok('ran', false, e.message);
} finally {
  await site.close();
  ok.end();
}
