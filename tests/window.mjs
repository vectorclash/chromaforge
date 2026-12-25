// The window dragged from wide to narrow: nothing may lie over anything else, or run off the side, at any width on
// the way. (The studio broke between 760 and 1180, which no test of set sizes saw.)
//   node tests/window.mjs [engine] [part of a name: only those]
import { BASE, open, report, row } from './site.mjs';

const [engine = 'chromium', only = ''] = process.argv.slice(2);
const ok = report(`window ${engine} ${only}`);
const press = (p, name) => p.getByRole('button', { name, exact: true }).last().click();
const PAGES = [
  ['home', '/'],
  ['studio', '/studio', 330, fill],
  ['studio, downloading', '/studio', 330, p => press(p, 'Download')],
  ['shop', '/shop'],
  ['tee', '/shop/257'],
  ['hat, signed out', '/shop/654'],
  ['phone case', '/shop/798'],
  ['gallery', '/gallery'],
  ['a piece opened', '/gallery', 330, p => p.locator('[data-piece]').nth(1).click()],
  ['account', '/account'],
  ['terms', '/terms']
];
// Nine recent pieces is as many as it keeps
async function fill(p) {
  for (let i = 0; i < 9; i++) {
    await press(p, 'Shuffle');
    await p.waitForTimeout(1300);
  }
}

// In the page: what is seen of each thing that is read or pressed, and which of them overlap
function overlaps() {
  const out = [];
  const side = document.documentElement.scrollWidth - innerWidth;
  if (side > 1) out.push(`runs ${side} off the side`);
  const seen = e => {
    const c = getComputedStyle(e);
    if (c.visibility === 'hidden' || c.opacity === '0') return null;
    // Larger than what is drawn on it: the shirt's
    if (e.tagName === 'CANVAS' && c.pointerEvents === 'none') return null;
    const r = e.getBoundingClientRect();
    let [l, t, x, b] = [r.left, r.top, r.right, r.bottom];
    for (let q = e.parentElement; q; q = q.parentElement) {
      if (getComputedStyle(q).opacity === '0') return null;
      if (!/auto|scroll|hidden|clip/.test(getComputedStyle(q).overflow)) continue;
      const k = q.getBoundingClientRect();
      [l, t] = [Math.max(l, k.left), Math.max(t, k.top)];
      [x, b] = [Math.min(x, k.right), Math.min(b, k.bottom)];
    }
    return x - l > 2 && b - t > 2 ? [l, t, x, b] : null;
  };
  const stuck = e => {
    for (let q = e; q; q = q.parentElement)
      if (/fixed|sticky/.test(getComputedStyle(q).position)) return true;
    return false;
  };
  const top = document.querySelector('dialog[open]') ?? document;
  const things = 'button, a, h1, h2, input, p, canvas, img, .colorbar';
  const all = [...top.querySelectorAll(things)]
    .filter(e => !e.closest('[inert], svg') && (top !== document || !e.closest('dialog')))
    .map(e => [e, seen(e)])
    .filter(e => e[1]);
  const name = e =>
    `${e.className?.split?.(' ')[0] || e.tagName} "${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 18)}"`;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const [[a, A], [c, C]] = [all[i], all[j]];
      if (a.contains(c) || c.contains(a) || stuck(a) !== stuck(c)) continue;
      // Meant: a piece's layers on its picture, the studio's controls on its artwork, a slider with two ends,
      // Play on the film's still
      if (!a.closest('.apart') !== !c.closest('.apart')) continue;
      if (!a.closest('.slip, .away') !== !c.closest('.slip, .away')) continue;
      if (!a.closest('.start') !== !c.closest('.start')) continue;
      if (a.tagName === 'INPUT' && a.parentElement === c.parentElement) continue;
      // A picture is often two, one laid over the other
      if (a.parentElement === c.parentElement && /CANVAS|IMG/.test(a.tagName)) continue;
      const wide = Math.min(A[2], C[2]) - Math.max(A[0], C[0]);
      const tall = Math.min(A[3], C[3]) - Math.max(A[1], C[1]);
      if (wide > 3 && tall > 3) out.push(`${name(a)} on ${name(c)}`);
    }
  // A button's own words fit it, and a product's photo is the largest thing on its page
  for (const [e] of all)
    if (e.matches('.btn') && e.scrollWidth > e.clientWidth + 1 && e.clientWidth)
      out.push(`${name(e)} is cut off`);
  const photo = document.querySelector('.shot-in')?.getBoundingClientRect().width;
  if (photo && photo < Math.min(innerWidth, 380) - 60) out.push(`a photo ${photo | 0} wide`);
  return out;
}

const jobs = PAGES.filter(([n]) => new RegExp(only).test(n));
let next = 0;
await Promise.all(
  [0, 1, 2].map(async () => {
    while (next < jobs.length) {
      const [name, at, least = 330, first] = jobs[next++];
      const rows = Array.from({ length: 24 }, (_, i) => row(i + 1));
      const site = await open({ engine, w: 1500, user: !/signed out/.test(name), rows });
      try {
        await site.p.goto(BASE + at);
        await site.p.waitForTimeout(4000);
        if (first) await first(site.p);
        await site.p.waitForTimeout(1200);
        const bad = [];
        for (let w = 1500; w >= least; w -= 47) {
          await site.p.setViewportSize({ width: w, height: w % 2 ? 1000 : 720 });
          await site.p.waitForTimeout(160);
          for (const x of await site.p.evaluate(overlaps)) bad.push(`${w}: ${x}`);
        }
        ok(name, !bad.length, bad.slice(0, 3).join(' | '));
      } catch (e) {
        ok(name, false, e.message.slice(0, 120));
      }
      await site.close();
    }
  })
);
ok.end();
