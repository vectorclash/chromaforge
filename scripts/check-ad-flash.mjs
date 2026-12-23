// How much a Proof-look ad flashes (src/adBuilder/proof). Its shots cut fast between bright flat colors, and
// a large area flashing more than three times in a second can be harmful to watch, so this plays a saved
// ad through and fails if more than a quarter of the frame does. A strict, simplified reading of the
// usual guideline (each 40px square judged by its own brightness), not a certified test.
//
//   node scripts/check-ad-flash.mjs <saved ad's name> [9:16|4:5|1:1|16:9] [--url=http://localhost:5173]
//
// Needs the dev server running and the ads saved on this machine (.ads/). Run it on a fast song and a
// bright palette after changing a shot's length, a burst's colors or how fast a flat-ink picture moves.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const url = args.find(a => a.startsWith('--url='))?.slice(6) ?? 'http://localhost:5173';
const [slug, size = '9:16'] = args.filter(a => !a.startsWith('--'));
if (!slug) {
  console.error('Which saved ad? node scripts/check-ad-flash.mjs <name> [size] [--url=...]');
  process.exit(2);
}
const LIMIT = 25;

const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal'] });
try {
  const page = await browser.newPage();
  await page.goto(`${url}/ad-builder.html`);
  const r = await page.evaluate(
    async ({ slug, size }) => {
      const from = path => import(/* @vite-ignore */ path);
      const { adSize, adTimeline } = await from('/src/adBuilder/adTimeline.js');
      const { loadAd } = await from('/src/adBuilder/devApi.js');
      const ad = await loadAd(slug);
      const { width, height } = adSize(size);
      const tempo = ad.music.plan?.state?.tempo || 120;
      const base = { design: ad.design.data, title: ad.design.title, width, height, exact: false };
      let comp;
      let timeline;
      if (ad.format === 'explain') {
        const m = await from('/src/adBuilder/proof/explainer.js');
        comp = await m.createProofExplainer({ ...base, ...ad.explain });
        timeline = m.proofExplainTimeline(tempo);
      } else {
        const m = await from('/src/adBuilder/proof/reel.js');
        const photos = ad.slots.flatMap(s =>
          (s.photos ?? []).map(p => ({ url: p.url, source: p.source, productId: s.productId }))
        );
        comp = await m.createProofReel(base);
        await comp.setPhotos(photos);
        timeline = adTimeline({ tempo, ...ad.timing, productCount: photos.length });
      }
      const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
      const frame = make(width, height);
      const g = frame.getContext('2d');
      const [cols, rows] = [Math.round(width / 40), Math.round(height / 40)];
      const q = make(cols, rows).getContext('2d', { willReadFrequently: true });
      q.imageSmoothingQuality = 'high';
      const linear = v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const n = cols * rows;
      const last = new Float32Array(n);
      const way = new Int8Array(n);
      const turns = Array.from({ length: n }, () => []);
      const state = { timeline, overlay: { show: true, text: 'chromaforge.app' } };
      for (let f = 0; f < Math.floor(timeline.total * 30); f++) {
        comp.draw(g, f / 30, state);
        q.drawImage(frame, 0, 0, cols, rows);
        const d = q.getImageData(0, 0, cols, rows).data;
        for (let k = 0; k < n; k++) {
          const l =
            0.2126 * linear(d[k * 4]) + 0.7152 * linear(d[k * 4 + 1]) + 0.0722 * linear(d[k * 4 + 2]);
          const was = last[k];
          if (!f || (way[k] === 1 && l >= was) || (way[k] === -1 && l <= was)) {
            last[k] = l;
            continue;
          }
          if (Math.abs(l - was) < 0.1 || Math.min(l, was) >= 0.8) continue;
          way[k] = l > was ? 1 : -1;
          last[k] = l;
          turns[k].push(f / 30);
        }
      }
      comp.dispose();
      // A flash is two turns, so more than three of them in a second is eight
      let [worst, at] = [0, 0];
      for (let a = 0; a < timeline.total; a += 0.1) {
        const share = turns.filter(t => t.filter(x => x >= a && x < a + 1).length >= 8).length / n;
        if (share > worst) [worst, at] = [share, a];
      }
      return { worst: 100 * worst, at, tempo };
    },
    { slug, size }
  );
  const ok = r.worst <= LIMIT;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}: ${slug} at ${size}, ${r.tempo} bpm: at most ${r.worst.toFixed(1)}% of the frame flashes more than 3 times in a second (limit ${LIMIT}%), at ${r.at.toFixed(1)}s.`
  );
  process.exitCode = ok ? 0 : 1;
} finally {
  await browser.close();
}
