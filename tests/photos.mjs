// A finished product photo is not freed while the page still shows it, or may go back to it, and the ones nothing
// shows do not pile up: the store (lib/instantMockupStore.js) keeps 48 and frees the oldest past that.
// It used to free the oldest whoever had it up: a shop card that had turned round could not turn back.
//   node tests/photos.mjs [engine] [width]
import { INSTANT_MOCKUPS } from '../src/lib/instantMockupIndex.js';
import { BASE, open, report, travel } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const ok = report(`photos ${engine} ${w}`);
const MOST = 48; // MAX_PHOTOS
const PIECES = 4;
const site = await open({ engine, w: Number(w) });
const { p, db } = site;

// Every picture made in the page until it is freed, and every time an image was pointed at one already freed.
// Asked here and not of the console: WebKit's message for it is also what it says of any page left early.
await p.addInitScript(() => {
  const live = new Map();
  const freed = new Set();
  const lost = [];
  window.pics = { live, freed, lost };
  // While this is off, no card makes its other side ahead of being pointed at, so the order photos are made in is
  // the test's to say
  window.ahead = false;
  const media = window.matchMedia;
  window.matchMedia = q =>
    q === '(hover: hover)' && !window.ahead ? media.call(window, 'not all') : media.call(window, q);
  const { createObjectURL: make, revokeObjectURL: free } = URL;
  URL.createObjectURL = b => {
    const url = make.call(URL, b);
    if (/^image\/(jpeg|png)/.test(b.type)) live.set(url, b);
    return url;
  };
  URL.revokeObjectURL = url => {
    if (live.delete(url)) freed.add(url);
    free.call(URL, url);
  };
  const look = url => freed.has(String(url)) && lost.push(location.pathname);
  const proto = HTMLImageElement.prototype;
  const src = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    ...src,
    set(url) {
      look(url);
      src.set.call(this, url);
    }
  });
  const attr = proto.setAttribute;
  proto.setAttribute = function (k, v) {
    if (k === 'src') look(v);
    attr.call(this, k, v);
  };
});

const until = (fn, arg = null, timeout = 30000) =>
  p.waitForFunction(fn, arg, { polling: 100, timeout });
const made = () => until(() => !document.querySelector('.making'));
const scroll = async y => {
  await p.evaluate(to => scrollTo({ top: to, behavior: 'instant' }), y);
  await p.waitForTimeout(250);
};
// Until no picture has come or gone for `ms`
const quiet = ms =>
  p.evaluate(async ms => {
    const all = () => [...window.pics.live.keys()].join();
    for (let was = all(), since = performance.now(); performance.now() - since < ms;) {
      await new Promise(r => setTimeout(r, 100));
      if (all() !== was) [was, since] = [all(), performance.now()];
    }
  }, ms);
// Past every card, as someone looking through the shop
const through = async () => {
  const [all, step] = await p.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  for (let y = 0; y < all; y += step * 0.8) {
    await scroll(y);
    await quiet(900);
  }
};
const product = async id => {
  await travel(p, `/shop/${id}`);
  await p.waitForSelector('.shot-strip');
  await quiet(900); // the strip can still be the last product's until now
  await until(() =>
    [...document.querySelectorAll('.shot-strip button')].every(
      b => b.querySelector('img')?.complete
    )
  );
};
const shop = async () => {
  await travel(p, '/shop');
  await p.waitForSelector('.shop .card');
  await p.waitForTimeout(300);
};
const none = async what => {
  const all = await p.evaluate(() => window.pics.lost.splice(0));
  ok(`${what}: nothing is pointed at a photo already freed`, !all.length, `${all.length} were`);
};
// How many photos there are. A bare product is as large as a photo, and comes with a mask, which is a PNG.
const count = async () => {
  await quiet(1800); // they are freed a second after
  return p.evaluate(async () => {
    let n = 0;
    for (const b of window.pics.live.values()) {
      if (b.type === 'image/png') n--;
      else {
        const pic = await createImageBitmap(b);
        if (pic.width > 300) n++;
        pic.close();
      }
    }
    return n;
  });
};
// A card's picture once it has stopped changing, small enough to compare
const picture = i =>
  p.evaluate(async n => {
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true });
    const now = () => {
      g.drawImage(document.querySelectorAll('.shop .card canvas')[n], 0, 0, 24, 24);
      return [...g.getImageData(0, 0, 24, 24).data];
    };
    let was = now();
    for (let same = 0, k = 0; same < 4 && k < 50; k++) {
      await new Promise(r => setTimeout(r, 60));
      const is = now();
      same = is.every((v, j) => v === was[j]) ? same + 1 : 0;
      was = is;
    }
    return was;
  }, i);
const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
// The card's picture when it is, or is no longer, `was`; or after three seconds, whatever it is
const turned = async (i, was, back) => {
  let is = await picture(i);
  for (let k = 0; k < 10 && apart(was, is) < 1 !== back; k++) is = await picture(i);
  return apart(was, is) < 1 === back;
};

try {
  await p.goto(`${BASE}/shop`);
  await p.waitForSelector('.shop .card');
  await p.waitForTimeout(500);

  // One piece on everything. The cards' photos are made first, then three products', which still fit; then, with the
  // cards on the page again, their other sides, which do not: the oldest are the ones being looked at
  await through();
  for (const id of [388, 257, 801]) await product(id);
  const before = await count();
  await shop();
  await p.evaluate(() => (window.ahead = true));
  await through();
  const freed = await p.evaluate(() => window.pics.freed.size);
  ok(
    `${before} photos, then too many: ${freed} are freed`,
    before > 35 && before <= MOST && freed > 5
  );
  const cards = await p
    .locator('.shop .card')
    .evaluateAll(all => all.map(a => a.getAttribute('href').split('/').pop()));
  const wrong = [];
  let round = 0;
  for (const [i, id] of cards.entries()) {
    if (INSTANT_MOCKUPS[id].configs[0].views.length < 2) continue; // it has no other side
    const card = p.locator('.shop .card').nth(i);
    await p.mouse.move(2, 2);
    await card.scrollIntoViewIfNeeded();
    await made();
    const was = await picture(i);
    await card.hover();
    if (!(await turned(i, was, false))) wrong.push(`${id} did not turn`);
    await p.mouse.move(2, 2);
    if (!(await turned(i, was, true))) wrong.push(`${id} did not turn back`);
    round++;
  }
  ok(`${round} cards turn round and back`, round > 15 && !wrong.length, wrong.join(', '));
  await none('turning them');

  // Many pieces, each on a few cards and a product
  const kept = [];
  const generate = p.getByRole('button', { name: 'Generate', exact: true });
  for (let i = 0; i < PIECES; i++) {
    await generate.click();
    await p.waitForTimeout(300 + (i % 3) * 300);
    await scroll(i % 2 ? 0 : 900);
    await generate.click();
    await made();
    await p.waitForTimeout(600);
    await product([388, 257][i % 2]);
    await shop();
    kept.push(await count());
  }
  await none('many pieces');
  ok(
    `${PIECES} pieces later, the shop keeps ${kept.at(-1)}`,
    kept.every(n => n <= MOST) && kept.at(-1) > MOST / 2,
    kept.join(' ')
  );
  await travel(p, '/terms');
  const left = await count();
  ok(`with no product on the page, ${left}`, left <= MOST && left > MOST / 2);
  await shop();
  await made();
  await ok.steady('the shop is whole', site);
  ok('no errors', !db.errors.length, [...new Set(db.errors)].slice(0, 2).join(' | '));
} catch (e) {
  ok('ran', false, e.message.split('\n')[0]);
} finally {
  await site.close();
  ok.end();
}
