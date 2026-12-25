// Every page to every other page, then all the way back and forward again. The piece stays the piece throughout.
//   node tests/travel.mjs [engine] [width]
import { BASE, open, pieceName, report, travel, uid } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const ok = report(`travel ${engine} ${w}`);
const PAGES = [
  '/',
  '/studio',
  '/shop',
  '/shop/257',
  '/shop/654',
  '/gallery',
  `/gallery?piece=${uid(3)}`,
  '/account',
  '/terms',
  '/checkout/success'
];
const site = await open({ engine, w: Number(w), user: true });
const { p, db } = site;
try {
  await p.goto(`${BASE}/shop`);
  await p.waitForSelector('.wearbar');
  await p.waitForTimeout(800);
  const piece = await p
    .locator('.wearbar strong .sr-only, .wearbar strong')
    .first()
    .evaluate(e => (e.querySelector('.sr-only') ?? e).textContent.trim());
  // A walk that takes every ordered pair once
  const left = new Set(
    PAGES.flatMap((_, a) => PAGES.map((_, b) => (a === b ? '' : `${a}>${b}`))).filter(Boolean)
  );
  let at = 2;
  const walk = [at];
  while (left.size) {
    const next = PAGES.findIndex((_, b) => left.has(`${at}>${b}`));
    const to = next < 0 ? Number([...left][0].split('>')[0]) : next;
    left.delete(`${at}>${to}`);
    walk.push(to);
    at = to;
  }
  for (let i = 1; i < walk.length; i++) {
    const [from, to] = [PAGES[walk[i - 1]], PAGES[walk[i]]];
    await travel(p, to);
    // Some moves come quickly, as they do from someone who knows the way
    await p.waitForTimeout(i % 3 ? 330 : 90);
    if (!(i % 3)) continue;
    await ok.steady(`${from} to ${to}`, site);
    const now = await pieceName(p);
    if (Number(w) > 1080)
      ok(`${from} to ${to} keeps the piece`, now === piece, `${piece} became ${now}`);
    if (new URL(p.url()).pathname !== '/gallery')
      ok(`${from} to ${to} starts at the top`, (await p.evaluate(() => scrollY)) === 0);
  }
  for (const [way, n] of [
    ['Back', 14],
    ['Forward', 9]
  ])
    for (let i = 0; i < n; i++) {
      await p.evaluate(d => history.go(d), way === 'Back' ? -1 : 1);
      await p.waitForTimeout(i % 2 ? 380 : 60);
      if (i % 2) await ok.steady(`${way} ${i + 1}, on ${new URL(p.url()).pathname}`, site);
    }
  await p.waitForTimeout(800);
  await ok.steady('after all of it', site);
  if (Number(w) > 1080)
    ok(
      'still the same piece',
      (await pieceName(p)) === piece,
      `${piece} became ${await pieceName(p)}`
    );
  // Every page's styles are loaded by now, and none may reach into another's (the gallery's once hid this)
  await travel(p, '/shop/654');
  await p.getByRole('button', { name: 'Pick another', exact: true }).first().click();
  await p.waitForTimeout(500);
  ok(
    'the artwork picker is there, below the photo or beside it',
    await p.evaluate(() => {
      const e = document.querySelector('section.sheet');
      const at = e && getComputedStyle(e);
      return at?.visibility === 'visible' && at.position === 'static' && e.offsetHeight > 100;
    })
  );
  ok(
    'nothing was written',
    !db.writes.some(x => !/events|auth/.test(x)),
    db.writes.filter(x => !/events|auth/.test(x)).slice(0, 3)
  );
  ok('no errors', !db.errors.length, [...new Set(db.errors)].slice(0, 4).join(' | '));
} catch (e) {
  ok('ran', false, e.message);
} finally {
  await site.close();
  ok.end();
}
