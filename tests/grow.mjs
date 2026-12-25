// What comes and goes in a column pushes the rest along smoothly: nothing jumps out of the way in one frame, and it
// is right at the end however fast it was pressed.
//   node tests/grow.mjs [engine] [width]
import { BASE, open, report, row, uid } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const phone = Number(w) < 760;
const ok = report(`grow ${engine} ${w}`);
const full = row(1);
Object.assign(full.data.settings.geometry, { nebulaAmount: 'full', style: 'lattice' });

// Where `at` is, every frame from the press until it has rested
const watch = (p, at, press, ms = 700) =>
  p.evaluate(
    async ([at, press, ms]) => {
      const find = s => {
        if (typeof s === 'string') return document.querySelector(s);
        const all = [...document.querySelectorAll(s[0])];
        return all.find(e =>
          (e.getAttribute('aria-label') ?? e.textContent).trim().startsWith(s[1])
        );
      };
      const el = find(at);
      const place = () => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top + (el.closest('.ticket, .settings')?.scrollTop ?? scrollY)];
      };
      const seen = [place()];
      for (const [i, s] of press.entries()) {
        // Pressed again while the first is on its way
        if (i) await new Promise(r => setTimeout(r, 90));
        find(s).click();
      }
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        await new Promise(r => requestAnimationFrame(r));
        seen.push(place());
      }
      const step = seen.slice(1).map((v, i) => Math.hypot(v[0] - seen[i][0], v[1] - seen[i][1]));
      const last = seen.at(-1);
      return {
        far: Math.round(Math.hypot(last[0] - seen[0][0], last[1] - seen[0][1])),
        worst: Math.round(Math.max(...step)),
        steps: step.filter(v => v > 0.4).length
      };
    },
    [at, press, ms]
  );
const smooth = (name, m) =>
  ok(
    `${name}: ${m.far}px, in ${m.steps} steps`,
    m.far > 20 && m.steps >= 5 && m.worst < m.far * 0.7,
    `the largest is ${m.worst}px`
  );
const at = async (path, o, go) => {
  const site = await open({
    engine,
    w: Number(w),
    h: phone ? 760 : 900,
    rows: [full, row(2)],
    ...o
  });
  try {
    await site.p.goto(BASE + path);
    await site.p.waitForSelector('.v2 main');
    await go(site.p);
    ok(`${path}: no errors`, !site.db.errors.length, site.db.errors.slice(0, 2).join(' | '));
  } catch (e) {
    ok(`${path} ran`, false, e.message.split('\n')[0]);
  } finally {
    await site.close();
  }
};
const layer = async (p, name) => {
  const key = p.getByRole('button', { name: 'Settings', exact: true });
  if (await key.count()) await key.first().click();
  await p.waitForTimeout(400);
  await p.getByRole('tab', { name }).click();
  await p.waitForTimeout(600);
};

await Promise.all([
  at(`/studio?id=${uid(1)}`, {}, async p => {
    await p.waitForTimeout(4000);
    await layer(p, 'Color');
    const box = (await p.locator('.ticket').count()) ? '.ticket' : '.settings';
    const next = `${box} .palettes`;
    const ink = ['.inks button', 'Edit #'];
    smooth('a color’s mixer opens', await watch(p, next, [ink]));
    smooth('and closes', await watch(p, next, ['.tray .done']));
    const twice = await watch(p, next, [ink]).then(() => watch(p, next, ['.tray .done', ink], 900));
    ok(
      'shut and opened at once, it ends open',
      (await p.locator('.tray').count()) === 1,
      `${twice.far}`
    );
    ok('and is no taller for it', twice.far <= 1, `${twice.far}px off`);
    await layer(p, 'Nebula');
    const reset = [`${box} > .link`, 'Reset everything'];
    smooth('no nebula, no settings for one', await watch(p, reset, [[`${box} button`, 'None']]));
    ok('they are gone', !(await p.locator(`${box} .fold`).count()));
    smooth('and back', await watch(p, reset, [[`${box} button`, 'Full']]));
  }),
  at(
    '/account',
    { quiet: /status of 400/, answer: u => (/\/token/.test(u) ? { status: 400, body: {} } : null) },
    async p => {
      await p.waitForTimeout(1200);
      const foot = '.signing-else';
      smooth('forgot password', await watch(p, foot, [['.signing-else button', 'Forgot']]));
      smooth('back to sign in', await watch(p, foot, [['.signing-else button', 'Back']]));
      await p.getByLabel('Email').fill('you@example.com');
      await p.getByLabel('Password').fill('wrong-one');
      const m = await watch(p, foot, ['form .btn-main'], 1500);
      ok('what went wrong is said', await p.locator('.said').isVisible());
      smooth('and makes its own room', m);
    }
  ),
  // What is not known yet does not push what is there around once it comes
  at(
    '/shop/257',
    { user: true, answer: u => (/printful-catalog|profiles/.test(u) ? { wait: 900 } : null) },
    async p => {
      const seen = await p.evaluate(async () => {
        const spots = ['.wearing', '.fine', '.checkout', '.top-piece'];
        const was = {};
        const jumps = [];
        const t0 = performance.now();
        while (performance.now() - t0 < 3500) {
          await new Promise(r => requestAnimationFrame(r));
          if (document.fonts.status !== 'loaded') continue;
          for (const s of spots) {
            const e = document.querySelector(s);
            if (!e || Number(getComputedStyle(e).opacity) < 0.05) {
              delete was[s];
              continue;
            }
            const r = e.getBoundingClientRect();
            const by = was[s] ? Math.hypot(r.left - was[s][0], r.top - was[s][1]) : 0;
            if (by > 6)
              jumps.push(`${s} ${Math.round(by)}px at ${Math.round(performance.now() - t0)}`);
            was[s] = [r.left, r.top];
          }
        }
        return jumps;
      });
      ok('a product’s page holds still as it fills in', !seen.length, seen.join(', '));
      ok(
        'and all of it is there',
        (await p.locator('.checkout').evaluate(e => getComputedStyle(e).opacity)) === '1'
      );
    }
  )
]);
ok.end();
