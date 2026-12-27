// The money: what every product sends to checkout, against what it was recorded sending (orders.json). The record
// was made on 2026-12-26, when the old product page and this one sent the same.
//   node tests/orders.mjs [ids, or a part like 1/3 of them all] [engine]
//   node tests/orders.mjs all --write    an order is meant to change: record it again, and read the diff
// Each product twice: as it opens, and with every option it has changed.
import fs from 'node:fs';
import { createServer } from 'vite';
import { validatePrintJobs } from '../supabase/functions/_shared/printJobs.ts';
import { API, BASE, ME, catalog, open, report, row, uid } from './site.mjs';

const ALL = [
  257, 261, 276, 320, 388, 717, 801, 615, 390, 693, 784, 604, 654, 458, 630, 420, 274, 744, 83, 798
];
const write = process.argv.includes('--write');
const [which = 'all', engine = 'chromium'] = process.argv.slice(2).filter(a => a !== '--write');
const [part, of] = which.split('/').map(Number);
const ids =
  which === 'all'
    ? ALL
    : of
      ? ALL.filter((_, i) => i % of === part - 1)
      : which.split(',').map(Number);
const FILE = new URL('orders.json', import.meta.url);
const known = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const ok = report(`orders ${which} ${engine}`);
// Settings left out mean the defaults, so both ways of writing them are the same piece
const vite = await createServer({
  root: new URL('..', import.meta.url).pathname,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});
const { getGeometrySettings } = await vite.ssrLoadModule('/src/render/designSettings.js');
await vite.close();
const piece = (n, seed, colors) => ({
  ...row(n),
  user_id: n === 1 ? ME : row(1).user_id,
  title: `Mock${n}`,
  data: {
    generatorVersion: 16,
    seed,
    colors,
    settings: { geometry: { present: true, style: 'mosaic', model: 'lattice' } }
  }
});
const SIZE = /^(M|S\/M|iPhone 17|17|18″×18″)$/;

async function buy(id, changed) {
  const site = await open({
    engine,
    user: true,
    rows: [piece(2, 'second22', []), piece(1, 'mockseed', ['#1b2a8f', '#ff3d6e', '#ffb000'])]
  });
  const { p, db } = site;
  const did = [];
  const tap = async (what, l) => {
    if (!(await l.count())) return;
    await l.first().click();
    did.push(what);
    await p.waitForTimeout(120);
  };
  const named = (role, name) =>
    p.getByRole(role, typeof name === 'string' ? { name, exact: true } : { name });
  try {
    await p.goto(`${BASE}/shop/${id}?id=${uid(1)}`);
    await p.waitForSelector('.checkout .btn-main', { timeout: 25000 });
    await p.waitForSelector('.shot-strip img, .sizes button', { timeout: 25000 });
    await p.waitForTimeout(700);
    const size = p.locator('.sizes button', { hasText: SIZE });
    if (await size.count()) await size.first().click();
    if (changed) {
      const fold = p.locator('.fold-key');
      if (await fold.count()) await fold.first().click();
      await p.waitForTimeout(400);
      await tap('back', named('button', 'Same as front'));
      await tap('logo', named('switch', /small logo/));
      await tap('stitch', named('button', 'Black'));
      await tap('legs', named('button', 'Detailed'));
      await tap('panel', named('switch', /^Back:/));
      await tap('panel 2', named('switch', /^Inside back:/));
      await tap('scale', named('button', 'Small'));
      await tap('finish', named('button', 'Matte'));
      if (id === 654) {
        await named('button', 'Pick another').first().click();
        await named('tab', 'Everyone’s').click();
        await p.locator('.wall button').first().click();
        await named('button', 'Done').first().click();
        did.push('inside');
      }
    }
    await p.waitForTimeout(1200);
    await p.locator('.checkout .btn-main').click();
    await p.waitForURL('https://checkout.test/**', { timeout: 20000 });
    return { body: db.orderBodies[0], did, sent: db.orderBodies.length, errors: db.errors };
  } finally {
    await site.close();
  }
}

const plain = ({ seed, colors, settings, generatorVersion }) => ({
  seed,
  colors: (colors ?? []).map(x => (x.hex ?? x).toLowerCase()),
  settings: getGeometrySettings(settings),
  generatorVersion
});
const tidy = o => {
  const k = structuredClone(o);
  for (const d of ['design', 'secondaryDesign'])
    if (k[d]) k[d] = plain(k[d]);
    else delete k[d];
  // A panel's design is the order's or its second one: said by name, or each would be written out eight times
  const same = d => JSON.stringify(d);
  for (const job of Object.values(k.printJobs ?? {})) {
    const d = plain(job.design);
    job.design =
      same(d) === same(k.design) ? 'design' : same(d) === same(k.secondaryDesign) ? 'second' : d;
  }
  delete k.mockupImageUrl; // which photo is on Stripe's page is a choice
  return k;
};
// What the server says to it, by its own rules (create-checkout-session): none means it is taken
const refused = async (id, o) => {
  const got = await catalog(`${API}/functions/v1/printful-catalog?id=${id}&printfiles=1`);
  const said = validatePrintJobs(o.printJobs, {
    specs: got.result ?? got,
    variantId: o.variantId,
    designs: o.secondaryDesign ? [o.design, o.secondaryDesign] : [o.design]
  });
  return 'error' in said ? said.error : '';
};
const flat = (o, at = '', out = {}) => {
  if (o && typeof o === 'object') for (const k of Object.keys(o)) flat(o[k], `${at}/${k}`, out);
  else out[at] = o;
  return out;
};

for (const id of ids)
  await Promise.all(
    [false, true].map(async changed => {
      const name = `${id}${changed ? ' with everything changed' : ''}`;
      try {
        const b = await buy(id, changed);
        ok(`${name}: one order`, b.sent === 1, `${b.sent}`);
        const got = { did: b.did, order: tidy(b.body) };
        if (write) known[name] = got;
        const [x, y] = [flat(known[name] ?? {}), flat(got)];
        const off = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => x[k] !== y[k]);
        ok(
          `${name}: the order it was recorded sending (${Object.keys(y).length} fields)`,
          !off.length && Object.keys(y).length > 15,
          off.map(k => `${k}: ${x[k]} | ${y[k]}`).join('\n')
        );
        const no = await refused(id, b.body);
        ok(`${name}: the server takes it`, !no, no);
        ok(`${name}: no errors`, !b.errors.length, b.errors[0]);
      } catch (e) {
        ok(`${name}: ran`, false, e.message.slice(0, 300));
      }
    })
  );
if (write)
  fs.writeFileSync(
    FILE,
    `${JSON.stringify(Object.fromEntries(Object.entries(known).sort()), null, 1)}\n`
  );
ok.end();
