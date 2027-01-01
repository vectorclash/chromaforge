// A chaos piece is made from no colors, so its own are found in its picture. They have to be saved with it, come back
// with it wherever it is shown, never be trusted, and never reach an order. And Generate does what it is set to.
//   node tests/chaos.mjs [engine] [width]
import { BASE, open, report, row, uid } from './site.mjs';

const [engine = 'chromium', w = '1440'] = process.argv.slice(2);
const phone = Number(w) < 760;
const ok = report(`chaos ${engine} ${w}`);
const FOUND = ['#C81E5A', '#1E5AC8', '#5AC81E', '#C8C81E'];
const HEX = /^#[0-9A-F]{6}$/;
const chaos = (n, found) => {
  const r = row(n);
  // The database gives settings back in an order of its own
  const geometry = Object.fromEntries(
    Object.entries({ ...r.data.settings?.geometry, present: true, coloring: 'chaos' }).reverse()
  );
  return {
    ...r,
    data: {
      ...r.data,
      colors: ['#1b2a8f', '#ff3d6e', '#ffb000', '#12c2a9'],
      settings: { geometry },
      ...(found && { found })
    }
  };
};
const rows = [
  chaos(1, FOUND),
  chaos(2),
  chaos(3, ['url(https://x.test/hacked)', '#fff', 7]),
  chaos(4, 'red'),
  chaos(5, Array(500).fill('#ffffff')),
  row(6)
];
const site = await open({ engine, w: Number(w), user: true, rows });
const { p, db } = site;
// Every color set on something in there, as hex
const worn = sel =>
  p.evaluate(s => {
    const hex = c =>
      '#' +
      (c.match(/\d+/g) ?? [])
        .slice(0, 3)
        .map(v => Number(v).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    return [...document.querySelectorAll(`${s} [style*="background"], ${s} [fill]`)].map(e =>
      e.hasAttribute('fill')
        ? e.getAttribute('fill').toUpperCase()
        : hex(getComputedStyle(e).backgroundColor)
    );
  }, sel);
const swatches = () =>
  p
    .locator('.inks button:not(.add)')
    .evaluateAll(l => l.map(b => b.getAttribute('aria-label').slice(5)));
const color = async () => {
  await p.waitForSelector('.v2 main');
  await p.waitForTimeout(1200);
  const settings = p.getByRole('button', { name: 'Settings', exact: true });
  if ((phone || (await p.locator('.over').count())) && (await settings.isVisible()))
    await settings.click();
  await p.getByRole('tab', { name: 'Color', exact: true }).click();
  await p.waitForSelector('.inks button');
};
const mode = () =>
  p.getByRole('group', { name: 'Chaotic colors' }).locator('[aria-pressed="true"]').innerText();
const press = async name => {
  // A sheet has its own Generate, over the page's: the one on top is the one a person presses
  const all = await p.getByRole('button', { name }).filter({ visible: true }).all();
  for (const b of all) {
    const free = await b.evaluate(e => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    if (!free) continue;
    await b.click();
    return p.waitForTimeout(3500);
  }
  throw new Error(`nothing to press called ${name}`);
};
try {
  await p.goto(`${BASE}/gallery?piece=${uid(1)}`);
  await p.waitForSelector('.opened:not([data-move]) .actions');
  await p.waitForTimeout(2500);
  const seen = await worn('.opened');
  ok(
    'in the gallery, in the colors saved with it',
    FOUND.every(c => seen.includes(c)),
    seen
  );
  for (const n of [2, 3, 4, 5]) {
    await p.goto(`${BASE}/gallery?piece=${uid(n)}`);
    await p.waitForSelector('.opened:not([data-move]) .actions');
    await p.waitForTimeout(1200);
    await ok.steady(`opened with ${n === 2 ? 'none' : 'nonsense'} saved, ${n}`, site);
  }

  await p.goto(`${BASE}/studio?id=${uid(1)}`);
  await color();
  ok('in the studio, the same ones', (await swatches()).join() === FOUND.join(), await swatches());
  ok('which says it is chaotic', (await mode()) === 'Everything', await mode());
  await p.goto(`${BASE}/studio?id=${uid(3)}`);
  await color();
  await p.waitForTimeout(3000);
  const own = await swatches();
  ok(
    'nonsense is not used, its own are found',
    own.length === 4 &&
      own.every(c => HEX.test(c)) &&
      own.join() !== '#1B2A8F,#FF3D6E,#FFB000,#12C2A9',
    own
  );

  await p.goto(`${BASE}/studio`);
  await color();
  for (let i = 0; i < 3; i++) await press(/^Generate/);
  ok('Generate is not chaotic unasked', (await mode()) === 'None', await mode());
  await p
    .getByRole('group', { name: 'Chaotic colors' })
    .getByText('Everything', { exact: true })
    .click();
  await p.waitForTimeout(3500);
  // Its found colors come after it, and its tile was lost for that. (Where the controls lie over the artwork they are behind a tab, and made when it opens)
  const tiles = await p
    .locator('.contact .pic')
    .evaluateAll(l => l.map(b => !!b.querySelector('img')?.naturalWidth));
  ok('every recent piece has its picture', tiles.every(Boolean) && (tiles.length > 1 || !!(await p.locator('.over').count())), tiles);
  await press(/^Generate/);
  ok('and is when set to be', (await mode()) === 'Everything', await mode());
  const last = await swatches();
  const over = phone || (await p.locator('.over').count());
  if (over) await press(/^Done/);
  const before = db.rows.length;
  await press(/^Save/);
  const saved = db.rows[0]?.data;
  ok('it is saved', db.rows.length === before + 1);
  ok('with its colors', saved?.found?.join() === last.join() && last.every(c => HEX.test(c)), [
    saved?.found,
    last
  ]);
  ok('and the ones on file as they were', saved?.colors?.length === last.length, saved?.colors);

  // Never drawn on this page: found there, and not sent
  await p.goto(`${BASE}/shop/257?id=${uid(2)}`);
  await p.waitForSelector('.v2 main');
  await p.waitForTimeout(4000);
  await ok.steady('a tee in one', site);
  await p.getByRole('button', { name: 'M', exact: true }).filter({ visible: true }).first().click();
  await p.getByRole('button', { name: /^Buy/ }).filter({ visible: true }).first().click();
  for (let i = 0; i < 80 && !db.orderBodies.length; i++) await p.waitForTimeout(250);
  const sent = JSON.stringify(db.orderBodies[0] ?? null);
  ok('it can be bought', /"coloring":"chaos"/.test(sent), sent);
  ok('without its found colors', !/"found"/.test(sent));
  const errors = db.errors.filter(e => !/x\.test/.test(e));
  ok('no errors', !errors.length, [...new Set(errors)].slice(0, 4).join(' | '));
} catch (e) {
  ok('ran', false, `${e.message.slice(0, 300)} at ${p.url()}`);
} finally {
  await site.close();
  ok.end();
}
