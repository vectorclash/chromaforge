// The film on the home page: nothing asked for until Play, one request where it can be streamed, and it plays, seeks,
// stops, ends and fails as it should. The film itself is not in the repo: tests/film/ is eight seconds of it.
//   node tests/film.mjs [engine] [width]
import fs from 'node:fs';
import path from 'node:path';
import { BASE, open, report } from './site.mjs';

const [engine = 'webkit', w = '390'] = process.argv.slice(2);
const ok = report(`film ${engine} ${w}`);
const clip = name => fs.readFileSync(path.join(import.meta.dirname, 'film', name));
const files = { stream: clip('clip-stream.mp4'), plain: clip('clip.mp4') };

const visit = async (init, answer) => {
  const site = await open({ engine, w: Number(w), h: 800 });
  const { p } = site;
  const asked = [];
  if (init) await p.addInitScript(init);
  await p.route('**/film/*/*.mp4', route => {
    const url = route.request().url();
    const streamed = url.endsWith('-stream.mp4');
    asked.push(streamed ? 'stream' : 'plain');
    if (answer) return answer(route, streamed);
    const body = streamed ? files.stream : files.plain;
    const range = route
      .request()
      .headers()
      .range?.match(/bytes=(\d+)-(\d*)/);
    if (!range) return route.fulfill({ body, contentType: 'video/mp4' });
    const from = Number(range[1]);
    const to = Math.min(range[2] ? Number(range[2]) : Infinity, body.length - 1);
    return route.fulfill({
      status: 206,
      body: body.subarray(from, to + 1),
      headers: {
        'content-type': 'video/mp4',
        'accept-ranges': 'bytes',
        'content-range': `bytes ${from}-${to}/${body.length}`
      }
    });
  });
  await p.goto(`${BASE}/`);
  await p.locator('#film .start .btn').waitFor();
  await p.waitForTimeout(1500);
  await p.locator('#film').evaluate(e => e.scrollIntoView());
  await p.waitForTimeout(500);
  const film = () =>
    p.evaluate(() => {
      const v = /** @type {HTMLVideoElement} */ (document.querySelector('#film video'));
      const { phase } = /** @type {HTMLElement} */ (document.querySelector('.screen')).dataset;
      return { at: v.currentTime, paused: v.paused, phase };
    });
  const until = async (is, ms = 9000) => {
    for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(100))
      if (is(await film())) return true;
    return false;
  };
  const height = () => p.evaluate(() => document.querySelector('#film').clientHeight);
  return { ...site, asked, film, until, height, press: () => p.locator('.start .btn').click() };
};

{
  const { p, db, asked, film, until, height, press, close } = await visit();
  ok('nothing is asked for before Play', !asked.length, asked);
  const tall = await height();
  await press();
  ok('it plays, and the still goes', await until(f => f.phase === 'on' && f.at > 0.5));
  ok('from one request', asked.join() === 'stream', asked);
  ok('nothing under it moves', (await height()) === tall);
  // Dragged, a mouse move at a time
  const r = await p.locator('.player .rule').boundingBox();
  const y = r.y + r.height / 2;
  // The clip is 8 seconds of the 116 the timeline is for, so its start is where there is something to seek to
  const x = s => r.x + (r.width * s) / 116.6;
  await p.mouse.move(x((await film()).at), y);
  await p.mouse.down();
  ok('held still while it is dragged', await until(f => f.paused, 1000));
  for (let i = 1; i <= 12; i++) {
    await p.mouse.move(x(5) + (i % 3), y);
    await p.waitForTimeout(16);
  }
  await p.mouse.up();
  ok(
    'it goes on from there',
    await until(f => !f.paused && f.at > 3 && f.at < 7.9, 2500),
    await film()
  );
  ok('still from one request', asked.join() === 'stream', asked);
  await p.getByRole('button', { name: 'Pause', exact: true }).click();
  ok('Pause', (await film()).paused);
  await p.getByRole('button', { name: 'Mute', exact: true }).click();
  ok('Mute', await p.evaluate(() => document.querySelector('video').muted));
  await p.locator('.player').getByRole('button', { name: 'Play', exact: true }).click();
  ok('at the end the still is back', await until(f => f.phase === 'rest'));
  await p.getByRole('button', { name: 'Play again' }).click();
  ok('and it starts over', await until(f => f.phase === 'on' && f.at < 3));
  await p.locator('.foot').scrollIntoViewIfNeeded();
  ok('scrolled away from, it stops', await until(f => f.paused, 3000));
  ok('no errors', !db.errors.length, db.errors.slice(0, 2));
  await close();
}
{
  // An iPhone
  const { asked, until, press, close } = await visit(() => delete window.MediaSource);
  await press();
  ok('without streaming: the plain file', await until(f => f.phase === 'on' && f.at > 0.5));
  ok('and only that', !asked.includes('stream'), asked);
  await close();
}
{
  // Not there: the site's page comes instead, then it is
  let there = false;
  const { p, film, until, press, close } = await visit(null, (route, streamed) =>
    there
      ? route.fulfill({ body: streamed ? files.stream : files.plain, contentType: 'video/mp4' })
      : route.fulfill({ body: '<!doctype html><p>no', contentType: 'text/html' })
  );
  await press();
  const said = p.getByText('The film didn’t load.');
  await said.waitFor({ timeout: 9000 }).catch(() => {});
  ok(
    'a film that isn’t there says so',
    (await said.isVisible()) && (await film()).phase === 'rest'
  );
  there = true;
  await p.getByRole('button', { name: 'Try again' }).click();
  ok('Try again', await until(f => f.phase === 'on' && f.at > 0.3));
  await close();
}
ok.end();
