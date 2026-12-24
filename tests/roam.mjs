// Someone pressing anything, anywhere, for a long time. Every page, one visit. The same number gives the same visit.
//   node tests/roam.mjs [engine] [width] [seconds] [seed]
import { BASE, health, open, order, report } from './site.mjs';

const [engine = 'chromium', w = '1440', seconds = '40', seed = String(Date.now() % 1e6)] =
  process.argv.slice(2);
const ok = report(`roam ${engine} ${w} (seed ${seed})`);
let n = Number(seed);
const random = () => {
  n = (n + 0x6d2b79f5) | 0;
  let t = Math.imul(n ^ (n >>> 15), 1 | n);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const site = await open({
  engine,
  w: Number(w),
  admin: true,
  orders: [order(1, 'fulfilled'), order(2, 'paid'), order(3, 'delivered')]
});
const { p, db } = site;
const did = [];
let wrong = [];
try {
  await p.goto(BASE);
  await p.waitForSelector('.v2 main');
  await p.waitForTimeout(1200);
  const end = Date.now() + Number(seconds) * 1000;
  while (Date.now() < end && !wrong.length) {
    const r = random();
    if (r < 0.05) {
      did.push('Back');
      await p.evaluate(() => history.length > 3 && history.back());
    } else {
      const said = await p
        .evaluate(
          ([a, b]) => {
            const box =
              document.querySelector('dialog[open]') ??
              document.querySelector('.menu') ??
              document.querySelector('.v2');
            if (!box) return null;
            const seen = e => {
              const q = e.getBoundingClientRect();
              return (
                q.width &&
                q.height &&
                !e.closest('[inert]') &&
                getComputedStyle(e).visibility !== 'hidden'
              );
            };
            const all = [
              ...box.querySelectorAll('button:not(:disabled), a[href^="/"], input[type=range]')
            ].filter(
              e => seen(e) && !/Google|^Download (JPG|PNG|SVG|MP4)|Sign out/.test(e.textContent)
            );
            const e = all[Math.floor(a * all.length)];
            if (!e) return null;
            const what =
              (e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 40) || e.tagName;
            if (e.type === 'range') {
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
                e,
                Number(e.min) + b * (e.max - e.min)
              );
              e.dispatchEvent(new Event('input', { bubbles: true }));
              e.dispatchEvent(new Event('change', { bubbles: true }));
            } else e.click();
            return what;
          },
          [random(), random()]
        )
        .catch(() => 'left the page');
      if (said) did.push(said);
    }
    await p.waitForTimeout(20 + random() ** 3 * 700);
    if (p.url().startsWith('https://checkout.test')) {
      did.push('(Stripe, and back)');
      await p.goto(`${BASE}/shop/257?checkout=canceled`);
      await p.waitForTimeout(800);
    }
    if (did.length % 5 === 0) {
      wrong = await health(p).catch(() => []);
      // Between two pages there can be a moment with neither
      if (wrong.length) {
        await p.waitForTimeout(700);
        wrong = await health(p).catch(e => [e.message]);
      }
    }
    if (db.errors.length) wrong.push('an error');
  }
  await p.waitForTimeout(2500);
  if (!wrong.length) wrong = await health(p);
  ok(
    `${did.length} presses`,
    !wrong.length,
    `${wrong.join(', ')}, on ${p.url().replace(BASE, '')}, after: ${did.slice(-9).join(' / ')}`
  );
  ok('no errors', !db.errors.length, [...new Set(db.errors)].slice(0, 3).join(' | '));
  // A slow machine may still be at it: stuck is what stays
  const making = () => p.evaluate(() => document.querySelectorAll('.making').length);
  const began = Date.now();
  let live = await making();
  while (live && Date.now() - began < 12000) {
    await p.waitForTimeout(300);
    live = await making();
  }
  ok('nothing is left being made', live === 0, `${live}, on ${p.url()}`);
} catch (e) {
  ok('ran', false, `${e.message} after: ${did.slice(-9).join(' / ')}`);
} finally {
  await site.close();
  ok.end();
}
