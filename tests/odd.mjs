// Pieces and people that aren't tidy: very old, half empty, far too long, or trying it on.
//   node tests/odd.mjs [engine] [width]
import { BASE, ME, cutOff, flight, open, report, row, uid } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const ok = report(`odd ${engine} ${w}`);
const data = (n, d) => ({ data: { ...row(n).data, ...d } });
const long = 'Extraordinarily Long Piece Name That Simply Will Not Stop Going On And On';
const rows = [
  row(1, { title: null }),
  row(2, { title: long }),
  row(3, { title: 'Nospaces'.repeat(12) }),
  row(4, { title: '<img src=x onerror=window.hacked=1>' }),
  row(5, data(5, { settings: null })),
  row(6, data(6, { settings: undefined, colors: undefined, generatorVersion: 2 })),
  row(7, data(7, { settings: { geometry: { chance: 0.4 } } })),
  row(8, data(8, { settings: { geometry: { chance: 1, frontOnly: true } } })),
  row(9, data(9, { colors: ['#ff0055'] })),
  row(10, data(10, { colors: ['#FFF', '#000', '#Abc'] })),
  row(11, data(11, { colors: ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666'] })),
  row(12, data(12, { settings: { geometry: { present: false } } })),
  row(
    13,
    data(13, {
      settings: {
        geometry: { present: true, style: 'nonsense', nebulaShape: 'square', starType: 'classic' }
      }
    })
  ),
  row(14, data(14, { seed: 'a' })),
  row(15, data(15, { seed: 'a much longer seed than anyone has, 0123456789 ☃' })),
  row(16, { data: {} }),
  row(17, { data: null }),
  row(18, { likes_count: null, created_at: null }),
  row(19, { user_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }),
  {
    ...row(20),
    kind: 'animation',
    data: { animation: true, frames: [row(20).data, row(21).data] }
  },
  flight(22),
  { ...flight(23), data: { animation: true, mode: '3d', design: row(23).data } },
  row(24, { user_id: ME })
];
const site = await open({ engine, w: Number(w), user: true, rows });
const { p, db } = site;
db.people[ME].display_name = long;
db.people[ME].username = null;
try {
  await p.goto(`${BASE}/gallery`);
  await p.waitForSelector('.pieces .card');
  await p.waitForTimeout(1500);
  await ok.steady('the gallery', site);
  const shown = await p.locator('.pieces .card').count();
  ok('every readable piece is there', shown >= 19, shown);
  const spills = await cutOff(p, '.pieces .card');
  ok('no name spills out of its card', !spills.length, spills.slice(0, 4).join(' / '));
  for (let i = 0; i < shown; i++) {
    const name = (await p.locator('.pieces .card-name').nth(i).innerText()).slice(0, 24);
    await p.locator('.pieces .card').nth(i).click();
    // Landed, and what it is made of there
    await p.waitForSelector('.opened:not([data-move]) .actions', { timeout: 4000 });
    await p.waitForTimeout(250);
    const box = await p
      .locator('.opened')
      .evaluate(e => [e.scrollWidth - e.clientWidth, e.innerText.length]);
    ok(`opened: ${name}`, box[0] <= 1 && box[1] > 30, box);
    await ok.steady(`opened: ${name}`, site);
    await p.keyboard.press('Escape');
    await p.waitForSelector('.opened', { state: 'detached' });
  }
  ok('nothing in a name runs', !(await p.evaluate(() => window.hacked)));
  await p.goto(`${BASE}/account`);
  await p.waitForSelector('.facts-row');
  await p.waitForTimeout(900);
  await ok.steady('an account with a very long name', site);
  for (const n of [1, 5, 6, 7, 9, 10, 13, 14, 15, 16, 17, 20, 23]) {
    await p.goto(`${BASE}/studio?id=${uid(n)}`);
    await p.waitForSelector('.v2 main');
    await p.waitForTimeout(700);
    await ok.steady(`studio, piece ${n}`, site);
  }
  for (const n of [6, 9, 10, 15, 16]) {
    await p.goto(`${BASE}/shop/257?id=${uid(n)}`);
    await p.waitForSelector('.v2 main');
    await p.waitForTimeout(900);
    await ok.steady(`a tee in piece ${n}`, site);
  }
  db.rows = [];
  db.picks = [];
  for (const at of ['/', '/gallery', '/gallery?show=mine', '/account']) {
    await p.goto(BASE + at);
    await p.waitForSelector('.v2 main');
    await p.waitForTimeout(900);
    await ok.steady(`nothing in it at all: ${at}`, site);
  }
  const errors = db.errors.filter(e => !/x\.test/.test(e));
  ok('no errors', !errors.length, [...new Set(errors)].slice(0, 4).join(' | '));
} catch (e) {
  ok('ran', false, `${e.message.slice(0, 200)} at ${p.url()}`);
} finally {
  await site.close();
  ok.end();
}
