// Going back and forth leaves no WebGL behind. A browser allows a page 16 contexts and takes the oldest away for the
// 17th, which on an iPhone is a shirt or a flight gone blank. WebKit counts a lost one until its canvas is freed, and
// never frees an element that left the page with an animation still attached: `animate` in motion.jsx cancels it.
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
      const wait = window.setTimeout;
      window.timers = 0;
      window.setTimeout = function (...a) {
        window.timers++;
        return wait.apply(window, a);
      };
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
      // Left at a different moment each time: a flight left while it was being made was kept for good
      await p.waitForTimeout((i % 6) * 40);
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
    // Something still waiting for what has gone asks again and again
    const [from, to] = await p.evaluate(async () => {
      const at = window.timers;
      const end = performance.now() + 1000;
      while (performance.now() < end) await new Promise(r => requestAnimationFrame(r));
      return [at, window.timers];
    });
    ok(`${name}: nothing goes on without it`, to - from < 100, `${to - from} timers in a second`);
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

// The same for everything else that is animated. A flat canvas has no limit to run into: its pixels just stay, in
// WebKit's GPU process, where neither the page's own memory nor a WeakRef shows them. So: whatever has left the page
// has no animation on it.
const letGo = async () => {
  const site = await open({ engine, w: Number(w) });
  const { p, db } = site;
  const till = (fn, arg = null) => p.waitForFunction(fn, arg, { polling: 50, timeout: 15000 });
  const press = said =>
    p.evaluate(
      t => [...document.querySelectorAll('.opened button')].find(b => b.textContent === t).click(),
      said
    );
  try {
    await p.addInitScript(() => {
      const was = Element.prototype.animate;
      window.all = [];
      Element.prototype.animate = function (...a) {
        const made = was.apply(this, a);
        window.all.push([this, made]);
        return made;
      };
    });
    await p.goto(BASE + '/terms');
    await p.waitForSelector('.v2 main');
    const left = async (name, least) => {
      await travel(p, '/terms');
      await p.waitForTimeout(300);
      const [gone, held] = await p.evaluate(() => {
        const off = window.all.filter(([el]) => !el.isConnected);
        window.all = [];
        return [off.length, off.filter(([, a]) => a.playState !== 'idle').length];
      });
      ok(`${name}: ${gone} animated things left the page`, gone >= least);
      ok(`${name}: none is still animated`, !held, `${held} are`);
    };
    const drawn = n =>
      till(k => window.all.filter(([el]) => el.tagName === 'CANVAS').length >= k, n);

    await travel(p, '/shop/257');
    await drawn(1);
    await left('a product', 1);
    await travel(p, '/studio');
    await drawn(2);
    await left('the studio', 2);
    await travel(p, '/gallery');
    await till(() => document.querySelectorAll('[data-piece] .pic').length > 3);
    await p.locator('[data-piece]').first().click();
    await till(() => !!document.querySelector('.opened-side .actions'));
    await press('Next');
    await p.waitForTimeout(600);
    await press('Close');
    await till(() => !document.querySelector('.opened'));
    await left('an opened piece', 3);
    ok('letting go: no errors', !db.errors.length, db.errors.slice(0, 2).join(' | '));
  } catch (e) {
    ok('letting go ran', false, e.message.split('\n')[0]);
  } finally {
    await site.close();
  }
};

await Promise.all([
  letGo(),
  there('the shirt', '/', '.tee canvas'),
  there('a flight', '/studio', '.flight canvas', async p => {
    const tab = p.getByRole('button', { name: 'Animation', exact: true });
    await tab.waitFor();
    if (!(await p.locator('.flight').count())) await tab.click();
  })
]);
ok.end();
