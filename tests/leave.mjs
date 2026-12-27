// Leaving in the middle of things. What was started finishes or doesn't, but never on the wrong page.
//   node tests/leave.mjs [engine] [width]
import { BASE, ME, open, pieceName, report, travel } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const ok = report(`leave ${engine} ${w}`);
const slow = { save: false, buy: false, gone: false };
const site = await open({
  engine,
  w: Number(w),
  user: true,
  answer: (url, method) => {
    if (slow.save && method === 'POST' && url.includes('/rest/v1/designs')) return { wait: 1500 };
    if (slow.buy && url.includes('create-checkout-session')) return { wait: 1500 };
    if (slow.gone && method === 'DELETE' && url.includes('/rest/v1/designs'))
      return { status: 500 };
    return null;
  }
});
const { p, db } = site;
const phone = Number(w) < 1280; // the studio's controls lie on the artwork
const wait = ms => p.waitForTimeout(ms);
const main = p.locator('main');
const press = name =>
  p.locator('main, .wearbar, .slip').getByRole('button', { name, exact: true }).first().click();
const home = async () => {
  await p.goto(BASE);
  await p.waitForSelector('[data-phase=done]', { timeout: 20000 });
  await wait(200);
};
try {
  // Generate, and gone before it lands: the shop wears what was asked for, and nothing else follows it there
  for (const after of [0, 60, 250, 700]) {
    await home();
    await press('Generate');
    await wait(after);
    await travel(p, '/shop');
    await p.waitForSelector('.wearbar');
    await wait(500);
    const first = await p.locator('.wearbar strong').first().innerText();
    await wait(1800);
    ok(
      `Generate, left after ${after}ms: the piece settles at once`,
      first === (await p.locator('.wearbar strong').first().innerText())
    );
    await ok.steady(`Generate, left after ${after}ms`, site);
  }
  // A layer changed, and gone at once: the next page opens on the change, and so does the one after
  const stars = () =>
    p.evaluate(
      () => JSON.parse(sessionStorage.getItem('cf-active-design')).settings.geometry.starSeed
    );
  for (const [from, to] of [
    ['/', '/studio'],
    ['/studio', '/']
  ]) {
    await home();
    await travel(p, '/studio');
    await wait(3500);
    if (from === '/') {
      await travel(p, '/');
      await wait(3500);
    } else {
      if (phone) await press('Settings');
      await p.getByRole('tab', { name: 'Stars' }).click();
      await wait(600);
    }
    const was = await stars();
    await p
      .getByRole('button', { name: from === '/' ? 'Reroll stars' : 'Reroll', exact: true })
      .first()
      .click();
    await wait(150);
    await travel(p, to);
    await wait(4000);
    const then = await stars();
    ok(`stars rerolled on ${from}, then ${to}: they came along`, then && then !== was, then);
    await travel(p, '/shop');
    await wait(800);
    ok(`and on to the shop`, (await stars()) === then);
  }

  // Shuffle takes the page over; leaving must not take the takeover along
  await home();
  await press('Shuffle');
  await wait(300);
  await travel(p, '/gallery');
  await wait(1500);
  ok('Shuffle stays behind', (await p.locator('.taken, .takeover-words').count()) === 0);
  await ok.steady('left during Shuffle', site);

  // A save that ends after its page has gone still saves once, and is known to be saved
  await home();
  slow.save = true;
  const before = db.rows.length;
  await press('Save');
  await wait(150);
  await travel(p, '/shop');
  await wait(2400);
  slow.save = false;
  ok('left during a save: saved once', db.rows.length === before + 1, db.rows.length - before);
  await ok.steady('left during a save', site);
  await travel(p, '/');
  await wait(1500);
  ok(
    'and Home knows it',
    await main.getByRole('button', { name: 'Copy link', exact: true }).first().isVisible()
  );

  // The studio, left while a flight is being built, and while a slider is held
  await travel(p, '/studio');
  await wait(1200);
  if (phone) await press('Settings').catch(() => {});
  await press('Animation');
  await wait(120);
  await travel(p, '/gallery');
  await wait(2500);
  await ok.steady('left while a flight was being built', site);

  // Checkout, left while it opens: nobody is pulled to Stripe from another page
  await travel(p, '/shop/257');
  await p.waitForSelector('.sizes button');
  await wait(600);
  await p.locator('.sizes button').nth(2).click();
  slow.buy = true;
  await p.locator('.checkout .btn-main').click();
  await wait(500);
  await travel(p, '/gallery');
  await wait(3000);
  ok('left during checkout: still in the gallery', p.url().includes('/gallery'), p.url());
  slow.buy = false;

  // Deleting, and the server says no
  await travel(p, '/gallery?show=mine');
  await wait(1200);
  const mine = await p.locator('.pieces .card').count();
  slow.gone = true;
  await p.locator('.pieces .card').first().click();
  await p.locator('.opened').getByRole('button', { name: 'Delete' }).click();
  await wait(7000);
  ok(
    'a delete that fails brings the piece back',
    (await p.locator('.pieces .card').count()) === mine,
    await p.locator('.pieces .card').count()
  );
  ok(
    'and says so',
    /couldn’t delete/.test(
      await p
        .locator('.note')
        .innerText()
        .catch(() => '')
    )
  );
  // A black box of words closes into a line; it is not just gone (Aaron, 2026-12-25)
  const least = await p.evaluate(
    () =>
      new Promise(done => {
        let closed = 0;
        const until = performance.now() + 9000;
        (function look() {
          const note = document.querySelector('.note');
          if (!note || performance.now() > until) return done(note ? -1 : closed);
          const clip = getComputedStyle(note).clipPath.match(/inset\(([\d.]+)%/);
          closed = Math.max(closed, clip ? +clip[1] : 0);
          return requestAnimationFrame(look);
        })();
      })
  );
  ok('its box closes before it goes', least > 40, least);
  slow.gone = false;

  // Signing out elsewhere while a page of yours is open
  await travel(p, '/account');
  await wait(1200);
  await p.getByRole('button', { name: 'Sign out' }).click();
  await travel(p, '/gallery?show=mine');
  await wait(1200);
  ok('signed out: the gallery shows everyone', (await p.locator('.pieces .card').count()) >= 24);
  ok('and nothing of theirs', !(await p.locator('.v2').innerText()).includes('test@example.com'));
  await ok.steady('signed out', site);
  ok(
    'only ever their own rows were touched',
    db.rows.every(r => r.user_id),
    ME
  );
  const errors = db.errors.filter(e => !/500/.test(e));
  ok('no errors', !errors.length, [...new Set(errors)].slice(0, 4).join(' | '));
  void pieceName;
} catch (e) {
  ok('ran', false, e.message);
  await p.screenshot({ path: `${process.env.TMPDIR ?? '/tmp'}/leave-${engine}-${w}.png` });
} finally {
  await site.close();
  ok.end();
}
