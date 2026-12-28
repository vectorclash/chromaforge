// Dev-server routes for the local ad builder (ad-builder.html, src/adBuilder). Registered from
// vite.config.mjs with apply: 'serve', so none of this exists in a production build -- the
// builder is a local tool and is never deployed.
//
//   /orrery/*            Orrery's source, served raw from the sibling repo (ORRERY_DIR, default
//                        ../orrery). The builder renders its music with Orrery's own export
//                        renderer in an iframe, so the music code has one home: that repo.
//   POST /__ads/fetch    { url } -> downloads a Printful mockup photo into .ads/media. Printful's
//                        mockup URLs expire after a few days, and an image from another origin
//                        taints the canvas the exporter reads frames from.
//   POST /__ads/upload   raw image or audio bytes -> .ads/media (your own photos, rendered music)
//   GET  /__ads/media/*  those files
//   GET  /__ads/ads      saved ads, with what the Open window shows; GET/POST /__ads/ads/<name> load or save one
//   /__ads/covers/<name> an ad's picture in the Open window (GET, POST image/jpeg)
//   POST /__ads/delete   { name } -> moves the ad into .ads/deleted; POST /__ads/restore { id } brings it back
//   /__ads/instagram/*   posting a Reel to @chromaforge.app (scripts/ad-builder-instagram.mjs)
//   /__ads/stock/*       stock-video renders piped into ffmpeg, into .ads/stock (scripts/ad-builder-stock.mjs)
//   /__ads/queue/*       the stock-render queue and its headless runner (scripts/ad-builder-queue.mjs)
//
// Every POST must carry a non-simple Content-Type (JSON, image/*, audio/*), which makes a
// cross-site request preflight -- and nothing here answers a preflight -- so another website
// open in the same browser cannot drive these routes.
import { createHash } from 'node:crypto';
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import { createInstagramPoster, MAX_POST_FILE_BYTES } from './ad-builder-instagram.mjs';
import { createStockEncoder } from './ad-builder-stock.mjs';
import { createStockQueue } from './ad-builder-queue.mjs';

const MIME = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wav': 'audio/wav'
};
const EXT_FOR_TYPE = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'audio/wav': '.wav' };
// Printful's API and CDN, and the S3 bucket its mockup generator writes to.
const FETCHABLE_HOST = /(^|\.)(printful\.com|amazonaws\.com)$/;
const MAX_BYTES = 40 * 1024 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

function send(res, status, body, type = 'application/json') {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req, limit = MAX_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('Too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Resolves `rel` inside `root`, or null if it would escape it.
function inside(root, rel) {
  const full = path.resolve(root, '.' + path.sep + rel);
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

async function serveFile(res, file) {
  try {
    const data = await fs.readFile(file);
    send(res, 200, data, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

async function storeMedia(mediaDir, bytes, type) {
  const ext = EXT_FOR_TYPE[type];
  if (!ext) throw new Error(`Unsupported type ${type}`);
  const name = createHash('sha256').update(bytes).digest('hex').slice(0, 24) + ext;
  await fs.mkdir(mediaDir, { recursive: true });
  const file = path.join(mediaDir, name);
  if (!existsSync(file)) await fs.writeFile(file, bytes);
  return `/__ads/media/${name}`;
}

export default function adBuilderDev({ root = process.cwd() } = {}) {
  const orreryDir = path.resolve(root, process.env.ORRERY_DIR || '../orrery');
  const adsDir = path.join(root, '.ads');
  const mediaDir = path.join(adsDir, 'media');
  const savedDir = path.join(adsDir, 'ads');
  const coverDir = path.join(adsDir, 'covers');
  const deletedDir = path.join(adsDir, 'deleted');
  // What the Open window shows of a saved ad
  const summary = async f => {
    const name = f.slice(0, -5);
    const file = path.join(savedDir, f);
    const cover = await fs.stat(path.join(coverDir, `${name}.jpg`)).catch(() => null);
    const out = { name, savedAt: (await fs.stat(file)).mtimeMs, cover: cover ? Math.round(cover.mtimeMs) : null };
    try {
      const ad = JSON.parse(await fs.readFile(file, 'utf8'));
      const posted = ad.post?.posted ?? [];
      const photo = (ad.slots ?? []).flatMap(s => s.photos ?? (s.photo ? [s.photo] : [])).find(x => x.url);
      return { ...out, format: ad.format ?? 'reel', posted: posted[posted.length - 1]?.at ?? null, photo: photo?.url ?? null };
    } catch {
      return out;
    }
  };

  return {
    name: 'chromaforge-ad-builder-dev',
    apply: 'serve',
    configureServer(server) {
      const instagram = createInstagramPoster({ root, mode: server.config.mode });
      const stock = createStockEncoder({ root });
      const queue = createStockQueue({
        root,
        stockDir: stock.dir,
        port: () => server.httpServer?.address()?.port ?? server.config.server.port ?? 5173
      });
      server.httpServer?.once('close', () => queue.shutdown());
      const QUEUE_ACTIONS = ['add', 'remove', 'move', 'retry', 'clear', 'start', 'pause', 'preview', 'reveal', 'claim', 'progress', 'finished', 'failed', 'idle'];
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const p = decodeURIComponent(url.pathname);
        try {
          if (p.startsWith('/orrery/') && req.method === 'GET') {
            const file = inside(orreryDir, p.slice('/orrery/'.length));
            if (!file) return send(res, 403, { error: 'Forbidden' });
            if (!existsSync(orreryDir)) return send(res, 404, { error: `Orrery not found at ${orreryDir}` });
            return serveFile(res, file);
          }
          if (!p.startsWith('/__ads/')) return next();

          if (p.startsWith('/__ads/media/') && req.method === 'GET') {
            const file = inside(mediaDir, p.slice('/__ads/media/'.length));
            return file ? serveFile(res, file) : send(res, 403, { error: 'Forbidden' });
          }

          if (p === '/__ads/fetch' && req.method === 'POST') {
            if (req.headers['content-type'] !== 'application/json') return send(res, 415, { error: 'JSON only' });
            const { url: target } = JSON.parse((await readBody(req)).toString('utf8'));
            const t = new URL(target);
            if (t.protocol !== 'https:' || !FETCHABLE_HOST.test(t.hostname)) {
              return send(res, 400, { error: `Not a Printful image: ${t.hostname}` });
            }
            const r = await fetch(t);
            if (!r.ok) return send(res, 502, { error: `Printful answered ${r.status}` });
            const type = (r.headers.get('content-type') || '').split(';')[0].trim();
            const bytes = Buffer.from(await r.arrayBuffer());
            return send(res, 200, { url: await storeMedia(mediaDir, bytes, type) });
          }

          if (p === '/__ads/upload' && req.method === 'POST') {
            const type = (req.headers['content-type'] || '').split(';')[0].trim();
            if (!EXT_FOR_TYPE[type]) return send(res, 415, { error: `Unsupported type ${type}` });
            return send(res, 200, { url: await storeMedia(mediaDir, await readBody(req), type) });
          }

          if (p === '/__ads/instagram/status' && req.method === 'GET') {
            return send(res, 200, await instagram.status());
          }
          if (p === '/__ads/instagram/file' && req.method === 'POST') {
            const type = (req.headers['content-type'] || '').split(';')[0].trim();
            if (type !== 'video/mp4' && type !== 'image/jpeg') return send(res, 415, { error: `Unsupported type ${type}` });
            return send(res, 200, { id: await instagram.keepFile(await readBody(req, MAX_POST_FILE_BYTES), type) });
          }
          if (p === '/__ads/instagram/post' && req.method === 'POST') {
            if (req.headers['content-type'] !== 'application/json') return send(res, 415, { error: 'JSON only' });
            return send(res, 200, { job: instagram.startPost(JSON.parse((await readBody(req)).toString('utf8'))) });
          }
          const job = /^\/__ads\/instagram\/jobs\/([0-9a-f]{16})$/.exec(p);
          if (job && req.method === 'GET') {
            const j = instagram.job(job[1]);
            return j ? send(res, 200, j) : send(res, 404, { error: 'No such job (the dev server may have restarted)' });
          }

          if (p.startsWith('/__ads/stock/') && req.method === 'POST') {
            const action = p.slice('/__ads/stock/'.length);
            const type = (req.headers['content-type'] || '').split(';')[0].trim();
            if (action === 'start') {
              if (type !== 'application/json') return send(res, 415, { error: 'JSON only' });
              return send(res, 200, await stock.start(JSON.parse((await readBody(req)).toString('utf8'))));
            }
            const id = url.searchParams.get('id') || '';
            if (action === 'frame') {
              if (type !== 'application/octet-stream') return send(res, 415, { error: 'Raw frames only' });
              return send(res, 200, await stock.frame(id, await readBody(req, 16384 * 16384 * 6)));
            }
            if (action === 'finish') return send(res, 200, await stock.finish(id));
            if (action === 'cancel') return send(res, 200, await stock.cancel(id));
          }

          if (p === '/__ads/queue' && req.method === 'GET') return send(res, 200, queue.view());
          if (p.startsWith('/__ads/queue/') && req.method === 'POST') {
            const action = p.slice('/__ads/queue/'.length);
            if (!QUEUE_ACTIONS.includes(action)) return send(res, 404, { error: 'Not found' });
            if ((req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') {
              return send(res, 415, { error: 'JSON only' });
            }
            const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
            return send(res, 200, await queue[action](body));
          }

          if (p === '/__ads/ads' && req.method === 'GET') {
            const files = existsSync(savedDir) ? await fs.readdir(savedDir) : [];
            const ads = await Promise.all(
              files
                .filter(f => f.endsWith('.json'))
                .map(summary)
            );
            return send(res, 200, ads.sort((a, b) => b.savedAt - a.savedAt));
          }

          const c = /^\/__ads\/covers\/([^/]+)$/.exec(p);
          if (c) {
            if (!NAME.test(c[1])) return send(res, 400, { error: 'Bad name' });
            const file = path.join(coverDir, `${c[1]}.jpg`);
            if (req.method === 'GET') return serveFile(res, file);
            if (req.method === 'POST') {
              if (req.headers['content-type'] !== 'image/jpeg') return send(res, 415, { error: 'JPEG only' });
              await fs.mkdir(coverDir, { recursive: true });
              await fs.writeFile(file, await readBody(req));
              return send(res, 200, { ok: true });
            }
          }

          if ((p === '/__ads/delete' || p === '/__ads/restore') && req.method === 'POST') {
            if (req.headers['content-type'] !== 'application/json') return send(res, 415, { error: 'JSON only' });
            const body = JSON.parse((await readBody(req)).toString('utf8'));
            const deleting = p === '/__ads/delete';
            const at = deleting ? String(Date.now()) : /^(\d+)-/.exec(body.id)?.[1];
            const name = deleting ? body.name : String(body.id).slice((at ?? '').length + 1);
            if (!at || !NAME.test(name)) return send(res, 400, { error: 'Bad name' });
            const id = `${at}-${name}`;
            const kept = path.join(savedDir, `${name}.json`);
            const gone = path.join(deletedDir, `${id}.json`);
            if (!existsSync(deleting ? kept : gone)) return send(res, 404, { error: 'No such ad' });
            if (!deleting && existsSync(kept)) return send(res, 409, { error: `There is another ${name} now` });
            await fs.mkdir(deletedDir, { recursive: true });
            await fs.rename(...(deleting ? [kept, gone] : [gone, kept]));
            const pictures = [path.join(coverDir, `${name}.jpg`), path.join(deletedDir, `${id}.jpg`)];
            const [from, to] = deleting ? pictures : pictures.reverse();
            if (existsSync(from)) await fs.rename(from, to);
            return send(res, 200, { id });
          }

          const m = /^\/__ads\/ads\/([^/]+)$/.exec(p);
          if (m) {
            if (!NAME.test(m[1])) return send(res, 400, { error: 'Bad name' });
            const file = path.join(savedDir, `${m[1]}.json`);
            if (req.method === 'GET') return serveFile(res, file);
            if (req.method === 'POST') {
              if (req.headers['content-type'] !== 'application/json') return send(res, 415, { error: 'JSON only' });
              const body = await readBody(req);
              JSON.parse(body.toString('utf8'));
              await fs.mkdir(savedDir, { recursive: true });
              await fs.writeFile(file, body);
              return send(res, 200, { ok: true });
            }
          }
          return send(res, 404, { error: 'Not found' });
        } catch (e) {
          return send(res, 500, { error: e.message });
        }
      });
    }
  };
}
