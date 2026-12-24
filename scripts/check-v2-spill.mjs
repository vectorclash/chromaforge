#!/usr/bin/env node
/*
 * Does one page's stylesheet change another page?
 *
 *   node scripts/check-v2-spill.mjs            # starts the dev server, about a minute, reads the live gallery, writes nothing
 *   node scripts/check-v2-spill.mjs --url=http://localhost:5173
 *
 * Every page's CSS stays loaded once it has been fetched, and App.jsx fetches the others a few seconds after the first
 * settles, so a rule in one page's file that also matches something on another changes that page while it is being
 * looked at. That squashed the picture on the not-found page (2026-12-24) and only shows after a wait, which no other
 * check does. This compares every element's computed style before and after all the others arrive, on the same page at
 * the same moment.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const given = process.argv.find(a => a.startsWith('--url='))?.slice(6);
const base = given ?? 'http://localhost:5197';
const click = (sel, wait) => async p => {
  await p.locator(sel).first().click();
  await p.waitForTimeout(wait);
};
/** @type {[string, string, ((p: any) => Promise<any>)?, boolean?][]} */
const PAGES = [
  ['/', 'home'],
  ['/shop', 'shop'],
  ['/shop/654', 'product, options open', click('.fold-key', 700)],
  ['/shop/257', 'product, picker open', click('.worn-acts button:last-child', 1500)],
  ['/studio', 'studio'],
  ['/gallery', 'gallery'],
  ['/gallery', 'a piece opened', click('.pieces .card', 2000)],
  ['/account', 'signing in'],
  ['/account', 'account', undefined, true],
  ['/checkout/success', 'order'],
  ['/terms', 'terms'],
  ['/no/such/page', 'not found'],
  ['/style', 'style guide']
];
const OTHERS =
  'HomePage ShopPage ProductPage StudioPage GalleryPage AccountPage OrderPage LegalPage NotFoundPage StyleGuide'.split(
    ' '
  );

const server =
  !given &&
  spawn('npx', ['vite', '--port', '5197', '--strictPort'], {
    env: { ...process.env, CF_NO_OPEN: '1' },
    stdio: 'ignore',
    detached: true
  });
const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal'] });
let bad = 0;

async function check([path, name, act, signedIn], width) {
  const context = await browser.newContext({ viewport: { width, height: 860 } });
  const p = await context.newPage();
  try {
    // The app's own fetching of the others is held off: it is done here, on cue
    await p.addInitScript(() => {
      const wait = window.setTimeout;
      // @ts-ignore
      window.setTimeout = (f, ms, ...a) => (ms === 4000 ? 0 : wait(f, ms, ...a));
    });
    if (signedIn) {
      const user = { id: '11111111-1111-4111-8111-111111111111', email: 'test@example.com' };
      await p.route('**/*.supabase.co/**', r =>
        r.fulfill({
          json: r.request().url().includes('/auth/')
            ? user
            : r.request().headers().accept?.includes('object')
              ? {}
              : [],
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
        })
      );
      await p.goto(base + '/terms');
      const ref = await p.evaluate(
        async () => (await import(/* @vite-ignore */ '/src/lib/supabase.js')).supabase.supabaseUrl
      );
      await p.evaluate(
        ([key, u]) =>
          localStorage.setItem(
            key,
            JSON.stringify({
              access_token: `a.${btoa('{"sub":"1"}')}.c`,
              refresh_token: 'r',
              token_type: 'bearer',
              expires_in: 36000,
              expires_at: Math.floor(Date.now() / 1000) + 36000,
              user: u
            })
          ),
        [`sb-${new URL(ref).hostname.split('.')[0]}-auth-token`, user]
      );
    }
    await p.goto(base + path);
    await p.waitForSelector('.v2 main', { timeout: 20000 });
    await p.waitForTimeout(3500);
    if (act) await act(p);
    const found = await p.evaluate(async others => {
      const skip =
        /^(perspective-origin|transform-origin|animation|transition|opacity|-webkit-locale)/;
      const els = [...document.querySelectorAll('.v2, .v2 *')].filter(
        e => !e.closest('svg') || e.tagName === 'svg'
      );
      const look = () =>
        els.map(e =>
          [null, '::before', '::after'].map(part => {
            const c = getComputedStyle(e, part);
            const o = {};
            if (part && c.content === 'none') return o;
            for (const k of c) if (!skip.test(k)) o[k] = c.getPropertyValue(k);
            return o;
          })
        );
      // Until a second goes by with nothing changing: the artwork is still being drawn before that
      const rest = ms => new Promise(r => setTimeout(r, ms));
      let was = JSON.stringify(look());
      for (let i = 0; i < 12; i++) {
        await rest(1000);
        const now = JSON.stringify(look());
        if (now === was) break;
        was = now;
      }
      const first = look();
      await rest(300);
      const before = look(); // what differs already is moving by itself
      for (const m of others) await import(/* @vite-ignore */ `/src/v2/${m}.jsx`);
      await rest(700);
      const after = look();
      const out = [];
      els.forEach((e, i) => {
        if (!e.isConnected) return;
        const changed = [0, 1, 2].flatMap(k =>
          Object.keys(after[i][k])
            .filter(q => before[i][k][q] !== after[i][k][q] && first[i][k][q] === before[i][k][q])
            .map(q => `${q}: ${before[i][k][q]} -> ${after[i][k][q]}`.slice(0, 90))
        );
        if (changed.length)
          out.push(
            `${e.tagName.toLowerCase()}.${String(e.className).replace(/ /g, '.')}  ${changed.slice(0, 4).join('; ')}`
          );
      });
      return out;
    }, OTHERS);
    if (found.length) bad++;
    console.log(found.length ? 'FAIL' : ' ok ', width, name);
    for (const line of found.slice(0, 8)) console.log('       ', line);
  } catch (err) {
    bad++;
    console.log('FAIL', width, name, String(err.message).split('\n')[0]);
  } finally {
    await context.close();
  }
}

try {
  for (let i = 0; i < 40; i++) {
    if (
      await fetch(base).then(
        r => r.ok,
        () => false
      )
    )
      break;
    await new Promise(r => setTimeout(r, 250));
  }
  // Three at a time: more, and the pages are too slow to have settled
  const jobs = [1440, 390].flatMap(w => PAGES.map(page => () => check(page, w)));
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await job();
    })
  );
} finally {
  await browser.close();
  if (server) process.kill(-server.pid);
}
console.log(
  bad ? `\n${bad} pages changed by another page's styles` : '\nPASS: no page changes another'
);
process.exit(bad ? 1 : 0);
