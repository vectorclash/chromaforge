// Going back and forth leaves no WebGL behind. A browser allows a page 16 contexts and takes the oldest away for the
// 17th, which on an iPhone is a shirt or a flight gone blank. WebKit counts a lost one until its canvas is freed, and
// never frees an element that left the page with an animation still attached: cancel it first (Shirt.jsx).
//   node tests/contexts.mjs [engine] [width]
import { BASE, open, report, travel } from './site.mjs';

const [engine = 'webkit', w = '390'] = process.argv.slice(2);
const ok = report(`contexts ${engine} ${w}`);
const TRIPS = 18;
const LIMIT = 16;

const there = async (name, path, canvas, press) => {
  const site = await open({ engine, w: Number(w) });
  const { p, db } = site;
  let warned = 0;
  p.on('console', m => /too many active WebGL/i.test(m.text()) && warned++);
  // Not waitForSelector: the handle it returns would keep each canvas alive
  const up = () =>
    p.waitForFunction(s => !!document.querySelector(s), canvas, { polling: 50, timeout: 15000 });
  try {
    await p.goto(BASE + '/terms');
    await p.waitForSelector('.v2 main');
    await p.evaluate(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      const seen = new WeakSet();
      window.made = 0;
      HTMLCanvasElement.prototype.getContext = function (type, ...more) {
        const c = get.call(this, type, ...more);
        if (c && /webgl/.test(type) && !seen.has(c)) {
          seen.add(c);
          window.made++;
        }
        return c;
      };
    });
    for (let i = 0; i < TRIPS; i++) {
      await travel(p, path);
      await press?.(p);
      await up();
      await p.waitForTimeout(150);
      await travel(p, '/terms');
      await p.waitForTimeout(100);
      // These visits are quicker than anyone's, so what can be freed is freed as it would be in the time between
      if (i % 4 === 3) await p.requestGC();
    }
    const made = await p.evaluate(() => window.made);
    ok(`${name}: made ${made}`, made >= TRIPS);
    ok(`${name}: none is taken away`, !warned, `${warned} times`);
    for (let i = 0; i < 4; i++) {
      await p.requestGC();
      await p.waitForTimeout(100);
    }
    // How many the browser still counts: the limit, less what fits before it complains
    const before = warned;
    let fit = 0;
    while (warned === before && fit <= LIMIT) {
      await p.evaluate(() => {
        window.held = [
          ...(window.held ?? []),
          document.createElement('canvas').getContext('webgl2')
        ];
      });
      await p.waitForTimeout(50);
      fit++;
    }
    const left = LIMIT - (fit - 1);
    // A few are freed late, the same few after 8 visits as after 30. What is never freed is one a visit.
    ok(`${name}: ${left} still counted`, left <= 5);
    const errors = db.errors.filter(e => !/too many active WebGL|already lost/i.test(e));
    ok(`${name}: no errors`, !errors.length, errors.slice(0, 2).join(' | '));
  } catch (e) {
    ok(`${name} ran`, false, e.message.split('\n')[0]);
  } finally {
    await site.close();
  }
};

await Promise.all([
  there('the shirt', '/', '.tee canvas'),
  there('a flight', '/studio', '.flight canvas', async p => {
    const tab = p.getByRole('button', { name: 'Animation', exact: true });
    await tab.waitFor();
    if (!(await p.locator('.flight').count())) await tab.click();
  })
]);
ok.end();
