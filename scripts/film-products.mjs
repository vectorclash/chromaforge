// The YouTube film's product photos (src/film/wear.js): real Printful mockups of the film's piece, 2000px
// with the background already taken out, as the ad builder uses. One mockup task a product (free, but each
// leaves a file in Printful's library for good), so nothing already in .ads/film/products is made again.
//
//   node scripts/film-products.mjs [--url=http://localhost:5191]       # needs the dev server running
//
// The print files are made in the page by the same code a product page's preview uses. Reads .calib for each
// product's variant, options and photo groups (calibrate-instant-mockup.mjs), and keys from .env.local.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const URL_ = process.argv.find(a => a.startsWith('--url='))?.slice(6) || 'http://localhost:5191';
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, '.env.local'), 'utf8')
    .split('\n')
    .map(l => l.match(/^([A-Z_]+)=(.*)$/))
    .filter(Boolean)
    .map(m => [m[1], m[2].trim()])
);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal'] });
const jobs = [];
let seed;
try {
  const page = await browser.newPage();
  await page.goto(`${URL_}/film.html`);
  const wanted = await page.evaluate(async () => {
    const { STAR } = await import('/src/film/film.js');
    const { CAST, photoView } = await import('/src/film/wear.js');
    const { defaultInstantConfig } = await import('/src/lib/instantMockupStore.js');
    return {
      seed: STAR.seed,
      cast: CAST.map(id => ({ id, view: photoView(id), config: defaultInstantConfig(id) }))
    };
  });
  seed = wanted.seed;
  const dir = path.join(ROOT, '.ads/film/products', seed);
  fs.mkdirSync(dir, { recursive: true });
  for (const { id, view, config } of wanted.cast) {
    const file = path.join(dir, `${id}.png`);
    if (fs.existsSync(file)) continue;
    const facts = JSON.parse(
      fs.readFileSync(path.join(ROOT, '.calib', String(id), config, 'capture.json'), 'utf8')
    );
    const made = await page.evaluate(
      async ({ id, facts }) => {
        const { STAR } = await import('/src/film/film.js');
        const { blobOf } = await import('/src/film/wear.js');
        const { renderAndUploadPrintFiles, capRenderStrategy, getHatWrap } =
          await import('/src/lib/printful.js');
        const { stableDefaultMockupOptions } = await import('/src/lib/mockupDefaults.js');
        const { PRODUCT_MOCKUP_CONFIG } = await import('/src/lib/printfulMockupConfig.js');
        const all = facts.placements.map(p => [p.key, p.printfileId]);
        const blobs = await renderAndUploadPrintFiles(all, {
          printfileSpecs: {
            printfiles: facts.placements.map(p => ({
              printfile_id: p.printfileId,
              width: p.width,
              height: p.height
            })),
            variant_printfiles: [
              { variant_id: facts.variantId, placements: Object.fromEntries(all) }
            ]
          },
          design: STAR,
          renderOne: capRenderStrategy(blobOf, { sink: b => b }),
          labelSink: b => b,
          pocketCrop: PRODUCT_MOCKUP_CONFIG[id]?.pocketCrop || null,
          hatWrap: getHatWrap(PRODUCT_MOCKUP_CONFIG[id] || {}),
          ...stableDefaultMockupOptions(id)
        });
        const seen = new Map();
        const out = {};
        for (const [key, blob] of Object.entries(blobs)) {
          if (!blob) continue;
          if (!seen.has(blob))
            seen.set(
              blob,
              await new Promise(done => {
                const r = new FileReader();
                r.onload = () => done(r.result);
                r.readAsDataURL(blob);
              })
            );
          out[key] = seen.get(blob);
        }
        return out;
      },
      { id, facts }
    );
    jobs.push({ id, view, facts, file, made });
  }
} finally {
  await browser.close();
}

const printful = async (at, init) => {
  for (let i = 0; i < 8; i++) {
    const res = await fetch(`https://api.printful.com/mockup-generator${at}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${env.PRINTFUL_API_KEY}`,
        'Content-Type': 'application/json'
      }
    });
    const body = await res.json().catch(() => null);
    if (body?.result && typeof body.result === 'object') return body.result;
    if (res.status !== 429)
      throw new Error(`${at}: ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
    await sleep(12000);
  }
  throw new Error(`${at}: still rate limited`);
};
const uploaded = new Map();
async function upload(dataUrl) {
  if (uploaded.has(dataUrl)) return uploaded.get(dataUrl);
  const [, type, body] = dataUrl.match(/^data:([^;]+);base64,(.*)$/s);
  const bytes = Buffer.from(body, 'base64');
  const name = `film-products/${createHash('sha256').update(bytes).digest('hex').slice(0, 20)}.${type === 'image/png' ? 'png' : 'jpg'}`;
  const res = await fetch(`${env.VITE_SUPABASE_URL}/storage/v1/object/design-mockups/${name}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': type,
      'x-upsert': 'true'
    },
    body: bytes
  });
  if (!res.ok) throw new Error(`upload: ${res.status}`);
  const url = `${env.VITE_SUPABASE_URL}/storage/v1/object/public/design-mockups/${name}`;
  uploaded.set(dataUrl, url);
  return url;
}

// Started 7s apart: Printful allows ten a minute across the whole store, customers included
await Promise.all(
  jobs.map(async ({ id, view, facts, file, made }, n) => {
    await sleep(n * 7000);
    const files = [];
    for (const p of facts.placements)
      if (made[p.key])
        files.push({
          placement: p.key,
          image_url: await upload(made[p.key]),
          position: {
            area_width: p.width,
            area_height: p.height,
            width: p.width,
            height: p.height,
            top: 0,
            left: 0
          }
        });
    const task = await printful(`/create-task/${id}`, {
      method: 'POST',
      body: JSON.stringify({
        variant_ids: [facts.variantId],
        format: 'png',
        width: 2000,
        files,
        option_groups: facts.groups,
        ...(Object.keys(facts.options).length ? { product_options: facts.options } : {})
      })
    });
    let done = null;
    for (let i = 0; i < 60 && !done; i++) {
      await sleep(4000);
      const r = await printful(`/task?task_key=${task.task_key}`);
      if (r.status !== 'pending') done = r;
    }
    const photos = (done?.mockups ?? []).flatMap(m => [
      { id: m.generator_mockup_id, url: m.mockup_url },
      ...(m.extra ?? []).map(e => ({ id: e.generator_mockup_id, url: e.url }))
    ]);
    const hit = photos.find(p => String(p.id) === String(view));
    if (!hit)
      return console.log(
        `${id}: ${done?.status} ${done?.error ?? ''} no view ${view} in ${photos.map(p => p.id)}`
      );
    fs.writeFileSync(file, Buffer.from(await (await fetch(hit.url)).arrayBuffer()));
    console.log(`${id}: ok`);
  })
);
