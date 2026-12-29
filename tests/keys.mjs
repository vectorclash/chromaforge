// Without a mouse, or without seeing it: every page walked with Tab, and what a screen reader is given.
//   node tests/keys.mjs [engine] [width]
import { BASE, open, order, report, uid } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const ok = report(`keys ${engine} ${w}`);
const TAB = engine === 'webkit' ? 'Alt+Tab' : 'Tab'; // Safari's Tab skips links unless told otherwise
const site = await open({
  engine,
  w: Number(w),
  user: true,
  orders: [order(1, 'submitted'), order(2, 'delivered')],
  // Still pages: this is about what is there, not how it arrives
  context: { reducedMotion: 'reduce' }
});
const { p, db } = site;
const PAGES = [
  '/',
  '/studio',
  '/shop',
  '/shop/654',
  '/gallery',
  '/account',
  '/terms',
  '/privacy',
  '/nowhere'
];
try {
  for (const at of PAGES) {
    await p.goto(BASE + at);
    await p.waitForSelector('.v2 main');
    await p.waitForTimeout(1500);
    const given = await p.evaluate(() => {
      const seen = e =>
        e.getClientRects().length &&
        !e.closest('[inert], [aria-hidden=true]') &&
        !e.closest('[hidden]');
      const nameOf = e =>
        (
          e.getAttribute('aria-label') ||
          (e.getAttribute('aria-labelledby') || '')
            .split(' ')
            .map(i => document.getElementById(i)?.textContent ?? '')
            .join(' ') ||
          [...(e.labels ?? [])].map(l => l.textContent).join(' ') ||
          e.textContent ||
          [...e.querySelectorAll('img')].map(i => i.alt).join(' ') ||
          e.title ||
          ''
        ).trim();
      const say = e => e.outerHTML.replace(/\s+/g, ' ').slice(0, 90);
      const all = q => [...document.querySelectorAll(q)].filter(seen);
      const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
      return {
        unnamed: all(
          'a[href], button, input, select, textarea, [role=slider], [role=switch], [role=tab]'
        )
          .filter(e => !nameOf(e))
          .map(say),
        alts: all('img:not([alt])').map(say),
        heads: all('h1').length,
        twice: [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))],
        lost: [
          ...document.querySelectorAll('[aria-controls], [aria-labelledby], [aria-describedby]')
        ].flatMap(e =>
          ['aria-labelledby', 'aria-describedby']
            .flatMap(k => (e.getAttribute(k) ?? '').split(' ').filter(Boolean))
            .filter(i => !document.getElementById(i))
        ),
        nested: all('button button, a a, a button, button a').map(say),
        titled: document.title,
        lang: document.documentElement.lang
      };
    });
    ok(
      `${at}: everything you can press has a name`,
      !given.unnamed.length,
      given.unnamed.join('\n')
    );
    ok(`${at}: pictures say what they are`, !given.alts.length, given.alts.join('\n'));
    ok(`${at}: one main heading`, given.heads === 1, given.heads);
    ok(`${at}: no id used twice`, !given.twice.length, given.twice.join(' '));
    ok(`${at}: labels point at something`, !given.lost.length, given.lost.join(' '));
    ok(`${at}: no control inside another`, !given.nested.length, given.nested.join('\n'));
    ok(`${at}: titled`, given.titled && given.lang, given.titled);

    // Tab through it: focus always lands on something you can see, and shows where it is
    await p.evaluate(() => document.activeElement?.blur());
    const hidden = new Set();
    const plain = new Set();
    const stops = new Set();
    for (let i = 0; i < 45; i++) {
      await p.keyboard.press(TAB);
      const f = await p.evaluate(() => {
        const e = document.activeElement;
        if (!e || e === document.body) return null;
        const s = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        const marked =
          e.matches('.rule input') || // its handle thickens
          (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) ||
          s.boxShadow !== 'none';
        let shown = r.width > 0 && r.height > 0;
        for (let q = e; q; q = q.parentElement)
          if (getComputedStyle(q).opacity === '0') shown = false;
        // A control drawn by its label (a file button, a slider's own thumb) shows it there
        const around = e.matches('input') ? getComputedStyle(e.parentElement) : null;
        const by = around && (around.outlineStyle !== 'none' || around.boxShadow !== 'none');
        return {
          what: `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') || e.innerText || e.type || '').trim().slice(0, 30)}`,
          shown: shown || !!by,
          marked: marked || !!by
        };
      });
      if (!f) continue;
      stops.add(f.what);
      if (!f.shown) hidden.add(f.what);
      if (!f.marked) plain.add(f.what);
    }
    ok(`${at}: Tab moves through it`, stops.size > 5, [...stops].join(', '));
    ok(`${at}: Tab never lands out of sight`, !hidden.size, [...hidden].slice(0, 6).join(', '));
    ok(`${at}: you can see where you are`, !plain.size, [...plain].slice(0, 6).join(', '));
    await ok.steady(at, site);
  }

  // What opens can be closed, and gives the focus back
  await p.goto(`${BASE}/gallery`);
  await p.waitForSelector('.pieces .card');
  const card = p.locator('.pieces .card').nth(2);
  await card.focus();
  await p.keyboard.press('Enter');
  await p.waitForSelector('.opened');
  ok(
    'Enter opens a piece, and focus goes in',
    await p.evaluate(() => !!document.activeElement.closest('.opened, dialog'))
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('.opened', { state: 'detached' });
  await p.waitForTimeout(300);
  const back = await p.evaluate(() => document.activeElement.className);
  ok('Escape closes it, and focus comes back', /card/.test(back), back);

  await p.goto(`${BASE}/shop/654`);
  await p.waitForSelector('.fold-key');
  await p.waitForTimeout(600);
  await p.locator('.fold-key').first().focus();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(500);
  ok(
    'Enter opens Print options',
    (await p.locator('.fold-key').first().getAttribute('aria-expanded')) === 'true'
  );
  const pick = p.getByRole('button', { name: 'Pick another', exact: true }).first();
  await pick.focus();
  await p.keyboard.press('Enter');
  await p.waitForSelector('.sheet');
  await p.keyboard.press('Tab');
  ok(
    'the next Tab is in the picker',
    await p.evaluate(() => !!document.activeElement.closest('.sheet, dialog'))
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('.sheet', { state: 'detached' });
  await p.waitForTimeout(300);
  ok(
    'and back to what opened it',
    await pick.evaluate(e => e === document.activeElement),
    await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80))
  );

  await p.goto(`${BASE}/studio?id=${uid(3)}`);
  await p.waitForSelector('[data-phase=done]');
  const get = p.getByRole('button', { name: 'Download', exact: true });
  await get.first().focus();
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-sheet-title]');
  await p.waitForTimeout(300);
  ok(
    'focus goes into Download',
    await p.evaluate(() => document.activeElement.matches('[data-sheet-title]'))
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('[data-sheet-title]', { state: 'detached' });
  await p.waitForTimeout(300);
  ok(
    'and back to Download',
    await p.evaluate(() => /Download/.test(document.activeElement.textContent))
  );
  if (Number(w) >= 900) {
    // Where the controls lie on the artwork, they are put away until asked for
    const more = p.getByRole('button', { name: 'Settings', exact: true });
    if (await more.count()) {
      await more.press('Enter');
      await p.waitForTimeout(500);
    }
    const slide = p.locator('input[type=range]').first();
    await slide.focus();
    const was = await slide.inputValue();
    await p.keyboard.press(was === '0' ? 'ArrowRight' : 'ArrowLeft');
    await p.keyboard.press(was === '0' ? 'ArrowRight' : 'ArrowLeft');
    await p.waitForTimeout(900);
    ok('arrow keys move a slider', (await slide.inputValue()) !== was, was);
    await ok.steady('after a slider by key', site);
  } else {
    const menu = p.getByRole('button', { name: 'Menu', exact: true });
    await menu.focus();
    await p.keyboard.press('Enter');
    await p.waitForSelector('.menu');
    await p.waitForTimeout(500);
    ok(
      'focus goes into the menu',
      await p.evaluate(() => !!document.activeElement.closest('.menu, dialog, .top'))
    );
    await p.keyboard.press('Escape');
    await p.waitForTimeout(900);
    ok('Escape closes the menu', !(await p.locator('.menu').count()));
    await ok.steady('after the menu', site);
  }
  ok('no errors', !db.errors.length, [...new Set(db.errors)].slice(0, 3).join(' | '));
} catch (e) {
  ok('ran', false, `${e.message.slice(0, 300)} at ${p.url()}`);
} finally {
  await site.close();
  ok.end();
}
