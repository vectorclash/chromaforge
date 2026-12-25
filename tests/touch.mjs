// The studio under a finger: a tap puts the controls away and nothing else, and the animation has its own Pause.
//   node tests/touch.mjs [engine]
import { BASE, open, report } from './site.mjs';

const [engine = 'webkit'] = process.argv.slice(2);
const ok = report(`touch ${engine}`);
const site = await open({ engine, w: 390, h: 760, context: { hasTouch: true, isMobile: true } });
const { p, db } = site;
try {
  await p.goto(`${BASE}/studio`);
  await p.waitForSelector('.v2 main');
  await p.waitForTimeout(5000);
  // Every frame's inspector: one that isn't `auto` was put there by the finger
  await p.evaluate(() => {
    window.led = 0;
    const look = () => {
      if (document.querySelector('.probe:not(.auto)')) window.led++;
      requestAnimationFrame(look);
    };
    look();
  });
  const tap = async () => {
    await p.touchscreen.tap(200, 250);
    await p.waitForTimeout(700);
  };
  const away = () => p.locator('[data-tucked]').count();
  await tap();
  ok('a tap puts the controls away', (await away()) === 1);
  await p.waitForTimeout(3000);
  ok('the inspector goes on by itself', (await p.locator('.probe.auto').count()) === 1);
  await tap();
  ok('and another brings them back', (await away()) === 0);
  ok('no inspector where it was tapped', !(await p.evaluate(() => window.led)));

  await p.getByRole('button', { name: 'Animation', exact: true }).tap();
  await p.waitForTimeout(5000);
  const clip = { x: 60, y: 120, width: 200, height: 150 };
  const moves = async () => {
    const a = await p.screenshot({ clip });
    await p.waitForTimeout(600);
    return !a.equals(await p.screenshot({ clip }));
  };
  ok('the animation plays', await moves());
  await p.locator('.mode .pause').tap();
  await p.waitForTimeout(500);
  ok('Pause stops it', !(await moves()));
  await tap();
  ok('it stays stopped with the controls away', (await away()) === 1 && !(await moves()));
  await p.locator('.away .pause').tap();
  await p.waitForTimeout(500);
  ok('and plays from there', await moves());
  // Paused, then Still: the flight must not set off again before it is covered
  await tap();
  await p.locator('.mode .pause').tap();
  await p.waitForTimeout(500);
  const began = await p.evaluate(async () => {
    const words = new Set();
    const t0 = performance.now();
    [...document.querySelectorAll('.mode button')].find(b => b.textContent === 'Still').click();
    while (performance.now() - t0 < 4000 && document.querySelector('.flight')) {
      words.add(document.querySelector('.flight').dataset.paused);
      await new Promise(r => requestAnimationFrame(r));
    }
    return [...words].join();
  });
  ok('going back to the still, it stays stopped', began === 'true', began);
  await p.waitForTimeout(1500);
  await p.getByRole('button', { name: 'Animation', exact: true }).tap();
  await p.waitForTimeout(5000);
  ok('and it plays the next time', await moves());
  // A new piece, asked for while it is stopped, plays
  await p.locator('.mode .pause').tap();
  await p.waitForTimeout(400);
  await p.locator('.actions .btn-main').tap();
  await p.waitForTimeout(6000);
  ok('a new piece plays', await moves());
  ok('no errors', !db.errors.length, db.errors.slice(0, 2).join(' | '));
} catch (e) {
  ok('ran', false, e.message.split('\n')[0]);
} finally {
  await site.close();
}
ok.end();
