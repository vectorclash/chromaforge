// Every control, one at a time: each has to visibly do something. Signed in, with answers that take their time, and
// motion turned down so that whatever changes was changed by the press.
//   node tests/controls.mjs [engine] [width] [part of a place's name: only those]
import { BASE, health, open, order, report, row, uid } from './site.mjs';

const [engine = 'webkit', w = '1440', only = ''] = process.argv.slice(2);
const phone = Number(w) < 760;
const ok = report(`controls ${engine} ${w} ${only}`);
const tap = (role, name) => async p => {
  const it = p.getByRole(role, { name, exact: true }).first();
  if (await it.count()) await it.click();
};
const settings = tap('button', 'Settings');
const layer = n => async p => {
  if (phone || (await p.locator('.over').count())) await settings(p);
  const at = p
    .getByRole('tab', { name: n })
    .or(p.getByRole('button', { name: new RegExp(`^${n}`) }));
  if (await at.count()) await at.first().click();
  for (const f of await p
    .locator('button[aria-expanded="false"]:not(.menu-key, .apart-tab, [data-opens])')
    .all())
    if (await f.isVisible()) await f.click().catch(() => {});
};
// One piece with all of it strong, or a change to a layer could be there and not show
const full = row(1);
Object.assign(full.data.settings.geometry, {
  nebulaAmount: 'full',
  nebulaShape: 'cloud',
  nebulaStyle: 'photo',
  starType: 'hubble',
  starStyle: 'photo',
  coherence: 0.4,
  finish: 'none'
});
const STUDIO = `/studio?id=${uid(1)}`;
// name, where, what to press to get there, and the part of the page that is looked at
const PLACES = [
  ['home', '/', null, 'main'],
  ['header', '/terms', null, 'header'],
  ['studio', STUDIO, null, 'main'],
  ['studio color', STUDIO, layer('Color'), 'main'],
  ['studio shapes', STUDIO, layer('Shapes'), 'main'],
  ['studio stars', STUDIO, layer('Stars'), 'main'],
  ['studio nebula', STUDIO, layer('Nebula'), 'main'],
  ['studio download', STUDIO, tap('button', 'Download'), 'main'],
  ['studio animation', STUDIO, tap('button', 'Animation'), 'main'],
  [
    'studio mixer',
    STUDIO,
    async p => {
      await layer('Color')(p);
      await p.locator('[aria-label^="Edit #"]').nth(1).click();
    },
    'main'
  ],
  ['shop', '/shop', null, 'main'],
  ['picker', '/shop/257', tap('button', 'Change'), 'section.sheet'],
  ['size guide', '/shop/257', tap('button', 'Size guide'), 'section.sheet'],
  ['tee', '/shop/257', layer('Print options'), 'main'],
  ['shorts', '/shop/693', layer('Print options'), 'main'],
  ['hat', '/shop/654', layer('Print options'), 'main'],
  ['gallery', '/gallery', null, 'main'],
  [
    'gallery homepage',
    '/gallery',
    async p =>
      p
        .locator('main button', { hasText: /^Homepage/ })
        .first()
        .click(),
    'main'
  ],
  ['piece', `/gallery?piece=${uid(4)}`, null, 'dialog.opened'],
  ['account', '/account', null, 'main'],
  ['account history', '/account', tap('button', 'History'), 'main'],
  ['terms', '/terms', null, 'main'],
  ['footer', '/terms', null, 'footer']
].filter(([n]) => new RegExp(only).test(n));

const PRESS = 'button:not(:disabled), a[href^="/"], input, select, [role="slider"]';
// All that can be seen of a page: its words and states, and its pictures, small
const look = p =>
  p.evaluate(() => {
    let n = 0;
    const add = s => {
      for (let i = 0; i < s.length; i++) n = (Math.imul(n, 31) + s.charCodeAt(i)) | 0;
    };
    add(location.href + Math.round(scrollY));
    add(document.querySelector('.v2')?.outerHTML.replace(/blob:[^"')]+/g, '') ?? '');
    for (const i of document.querySelectorAll('.v2 input')) add(i.value);
    const t = document.createElement('canvas');
    t.width = t.height = 40;
    const g = t.getContext('2d', { willReadFrequently: true });
    let art = '';
    for (const c of document.querySelectorAll('.v2 canvas, .v2 img[src^="blob:"]')) {
      if (!c.getClientRects().length) continue;
      try {
        g.clearRect(0, 0, 40, 40);
        g.drawImage(c, 0, 0, 40, 40);
        const d = g.getImageData(0, 0, 40, 40).data;
        let m = 0;
        for (let k = 0; k < d.length; k++) m = (Math.imul(m, 31) + d[k]) | 0;
        add(String(m));
        art = `${art}${c.matches('.artwin canvas') ? 'A' : ''}${m},`;
      } catch {
        // drawn on by another site
      }
    }
    return { all: n, art };
  });
const still = async (p, ms = 9000) => {
  const end = Date.now() + ms;
  let was = await look(p);
  let same = 0;
  while (Date.now() < end && same < 3) {
    await p.waitForTimeout(150);
    const now = await look(p);
    same = now.all === was.all && !(await p.locator('.making').count()) ? same + 1 : 0;
    was = now;
  }
  return was;
};

for (const [name, url, prepare, scope] of PLACES) {
  const site = await open({
    engine,
    w: Number(w),
    h: phone ? 740 : 900,
    admin: true,
    ...(url === STUDIO ? { rows: [full, row(2), row(3)] } : null),
    orders: [order(1, 'fulfilled'), order(2, 'paid'), order(3, 'delivered'), order(4, 'canceled')],
    answer: u => (/events/.test(u) ? undefined : { wait: 350 }),
    context: { reducedMotion: 'reduce', acceptDownloads: true },
    init: () => {
      window.done = 0;
      try {
        // Nothing remembered from the last press
        for (const k of Object.keys(localStorage))
          if (k.startsWith('cf-')) localStorage.removeItem(k);
        sessionStorage.removeItem('cf-active-design');
      } catch {
        // storage is off
      }
      const c = navigator.clipboard;
      if (c) c.writeText = async () => void window.done++;
    }
  });
  const { p, db } = site;
  let saved = 0;
  p.on('download', () => saved++);
  const dead = [];
  const sick = [];
  const list = [];
  try {
    const go = async () => {
      await p.goto(BASE + url);
      await p.waitForSelector('.v2 main');
      await p.waitForTimeout(700);
      if (prepare) {
        await prepare(p);
        await p.waitForTimeout(300);
      }
      return still(p);
    };
    const all = () =>
      p.evaluate(
        ([q, s]) => {
          const box = document.querySelector(s);
          return [...(box?.querySelectorAll(q) ?? [])].map(e => {
            const r = e.getBoundingClientRect();
            const words = (e.getAttribute('aria-label') ?? e.textContent)
              .trim()
              .replace(/\s+/g, ' ');
            const from = e.closest('label, [role="group"], fieldset');
            return {
              what: (
                words ||
                from?.getAttribute('aria-label') ||
                from?.textContent ||
                e.tagName
              ).slice(0, 44),
              type: e.type,
              can: !!(
                r.width &&
                r.height &&
                !e.closest('[inert]') &&
                getComputedStyle(e).visibility !== 'hidden'
              ),
              chosen:
                e.getAttribute('aria-pressed') === 'true' ||
                !!e.getAttribute('aria-current') ||
                e.getAttribute('aria-selected') === 'true' ||
                e.getAttribute('aria-checked') === 'true'
            };
          });
        },
        [PRESS, scope]
      );
    let was = await go();
    const count = (await all()).length;
    const seen = {};
    let fresh = true;
    for (let i = 0; i < count; i++) {
      const it = (await all())[i];
      // Many of a kind (sizes, products, pieces on the wall) are tried three times and not two hundred
      if (!it?.can) continue;
      const kind = await p.evaluate(
        ([q, s, n]) => {
          const e = document.querySelector(s).querySelectorAll(q)[n];
          return `${e.className}${e.closest('[class]:not(button, a, input)')?.className}`;
        },
        [PRESS, scope, i]
      );
      const many = name.startsWith('studio') ? 99 : 4;
      seen[kind] = (seen[kind] ?? 0) + 1;
      if (seen[kind] > many || /Google|Sign out/.test(it.what)) continue;
      // In a panel of the studio, only what is in the panel: the rest is tried on its own
      if (
        /^studio ./.test(name) &&
        /^(Back to|Still$|Animation$|Generate|Shuffle|Save|Copy|Download$|Shapes$|Stars$|Nebula$|Color$|Settings$|Close$|Reset everything)/.test(
          it.what
        )
      )
        continue;
      const before = { writes: db.writes.length, saved, done: await p.evaluate(() => window.done) };
      const el = p.locator(scope).locator(PRESS).nth(i);
      if (scope === 'footer') {
        await el.scrollIntoViewIfNeeded();
        was = await look(p);
      }
      if (it.type === 'range')
        await el.evaluate(e => {
          const [a, b] = [Number(e.min), Number(e.max)];
          const v = Number(e.value) - a > (b - a) / 2 ? a + (b - a) * 0.15 : a + (b - a) * 0.85;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v);
          e.dispatchEvent(new Event('input', { bubbles: true }));
          e.dispatchEvent(new Event('change', { bubbles: true }));
        });
      else if (/^(text|email|password|number|search)$/.test(it.type ?? '')) await el.fill('7');
      else await el.evaluate(e => e.click());
      let now = was;
      const end = Date.now() + 2600;
      const did = async () =>
        saved > before.saved ||
        db.writes.length > before.writes ||
        (await p.evaluate(() => window.done).catch(() => 0)) > before.done;
      while (Date.now() < end && now.all === was.all && !(await did())) {
        await p.waitForTimeout(90);
        now = await look(p).catch(() => ({ all: -1, art: '' }));
      }
      if (now.all === was.all && !(await did()) && !it.chosen) dead.push(it.what);
      now = await still(p).catch(() => now);
      list.push(`${it.what}${now.art !== was.art ? ' *' : ''}`);
      const bad = await health(p).catch(() => []);
      if (bad.length) sick.push(`${it.what}: ${bad.join(', ')}`);
      const gone =
        !p.url().startsWith(BASE + url) || (await all().catch(() => [])).length !== count;
      const sheet = await p.locator('dialog[open]').count();
      if (gone || (sheet && scope === 'main')) {
        was = await go();
        fresh = true;
      } else was = now;
      void fresh;
    }
    if (process.env.LIST) console.log(`${name}: ${list.join(' | ')}`);
    ok(`${name}: ${list.length} controls do something`, !dead.length, dead.join(' / '));
    ok(`${name}: and leave it well`, !sick.length, sick.slice(0, 3).join(' | '));
    ok(`${name}: no errors`, !db.errors.length, [...new Set(db.errors)].slice(0, 3).join(' | '));
  } catch (e) {
    ok(`${name} ran`, false, `${e.message.slice(0, 200)} after ${list.slice(-3).join(' / ')}`);
  } finally {
    await site.close();
  }
}
ok.end();
