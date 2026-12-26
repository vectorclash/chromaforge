// A product's photo under a finger: sideways turns it by one, up and down scrolls the page, two fingers do neither.
//   node tests/swipe.mjs [engine]
import { BASE, open, report } from './site.mjs';

const [engine = 'webkit'] = process.argv.slice(2);
const ok = report(`swipe ${engine}`);
const site = await open({ engine, w: 390, h: 760, context: { hasTouch: true, isMobile: true } });
const { p, db } = site;
try {
  await p.goto(`${BASE}/shop/257`);
  await p.waitForSelector('.shot-strip button img');
  await p.waitForTimeout(3000);
  // Chromium takes real touches; elsewhere the page is told of them
  const cdp = engine === 'chromium' ? await p.context().newCDPSession(p) : null;
  const touch = async (type, points) => {
    if (cdp)
      await cdp.send('Input.dispatchTouchEvent', {
        type: { touchstart: 'touchStart', touchmove: 'touchMove', touchend: 'touchEnd' }[type],
        touchPoints: points.map(([x, y], id) => ({ x, y, id }))
      });
    else
      await p.evaluate(
        ([t, at]) => {
          const e = new Event(t, { bubbles: true, cancelable: true });
          Object.defineProperty(e, 'touches', {
            value: at.map(([clientX, clientY]) => ({ clientX, clientY }))
          });
          document.querySelector('.shot canvas').dispatchEvent(e);
        },
        [type, points]
      );
    await p.waitForTimeout(16);
  };
  const at = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('.shot-strip button')].findIndex(
        b => b.getAttribute('aria-pressed') === 'true'
      )
    );
  const middle = async () => {
    const b = await p.locator('.shot').boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const drag = async (dx, dy, { lift = true, second = false } = {}) => {
    const [x, y] = await middle();
    const points = k => [[x + dx * k, y + dy * k], ...(second ? [[x - 60 - dx * k, y]] : [])];
    await touch('touchstart', points(0));
    for (let k = 1; k <= 10; k++) await touch('touchmove', points(k / 10));
    if (lift) await touch('touchend', []);
    await p.waitForTimeout(250);
  };
  const count = await p.locator('.shot-strip button').count();
  ok('it starts on the first photo', (await at()) === 0 && count > 2, `${await at()} of ${count}`);
  await drag(120, 0);
  ok('nothing before the first', (await at()) === 0);
  await drag(-150, 10, { lift: false });
  ok('left is the next one, before the finger lifts', (await at()) === 1, `${await at()}`);
  await touch('touchend', []);
  await drag(-300, 0);
  ok('a long swipe is still one photo', (await at()) === 2, `${await at()}`);
  await drag(120, -10);
  ok('right is the one before', (await at()) === 1, `${await at()}`);
  await drag(-12, 0);
  ok('a nudge is nothing', (await at()) === 1);
  await drag(-100, 0, { second: true });
  ok('nor are two fingers', (await at()) === 1);
  await p.evaluate(() => scrollTo(0, 0));
  await drag(-40, -160);
  ok('up and down does not turn it', (await at()) === 1);
  if (cdp) ok('it scrolls the page', (await p.evaluate(() => scrollY)) > 40);
  await p.evaluate(() => scrollTo(0, 0));
  await p.waitForTimeout(400);
  for (let i = 0; i < count + 2; i++) await drag(-120, 0);
  ok('it stops at the last', (await at()) === count - 1, `${await at()} of ${count}`);
  await p.waitForTimeout(1500);
  const seen = await p.evaluate(() => {
    const s = document.querySelector('.shot-strip').getBoundingClientRect();
    const b = document.querySelector('.shot-strip [aria-pressed="true"]').getBoundingClientRect();
    return b.left >= s.left - 1 && b.right <= s.right + 1;
  });
  ok('the strip has come along', seen);
  const said = await p.locator('.shot-note').innerText();
  ok('and so has the label', said.includes(`${count}/${count}`), said);
  ok('no errors', !db.errors.length, db.errors.slice(0, 2).join(' | '));
} catch (e) {
  ok('ran', false, e.message.split('\n')[0]);
} finally {
  await site.close();
}
ok.end();
