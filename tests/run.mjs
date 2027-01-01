// All of it: builds the site, serves it, and runs every suite, a few at a time.
//   npm run test:v2            everything, about ten minutes
//   npm run test:v2 -- quick   one engine and a short wander
//   npm run test:v2 -- odd     only what has that in its name
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const only = process.argv[2] ?? '';
const quick = only === 'quick';
const both = [
  ['chromium', '1440'],
  ['webkit', '390'],
  ['firefox', '1200']
];
const jobs = [];
for (const s of ['travel', 'leave', 'grow', 'broken', 'odd', 'keys'])
  for (const at of quick ? both.slice(0, 1) : both) jobs.push([s, ...at]);
for (const e of quick ? ['chromium'] : ['chromium', 'webkit', 'firefox'])
  for (const part of [
    ' by [1-9]',
    '^(reduced|no )',
    '^storage',
    '^(offline|a |two)',
    '^(?!.* by [1-9])(?!reduced|no |storage|offline|a |two)'
  ])
    jobs.push(['setups', e, part]);
for (const e of quick ? ['chromium'] : ['chromium', 'webkit', 'firefox']) jobs.push(['window', e]);
for (const at of quick ? both.slice(0, 1) : both) jobs.push(['chaos', ...at]);
jobs.push(['menu', 'webkit', 390]);
jobs.push(['contexts', 'webkit', 390]);
for (const at of quick
  ? [['chromium', 1440]]
  : [
      ['chromium', 1440],
      ['webkit', 1440],
      ['firefox', 1200]
    ])
  jobs.push(['photos', ...at]);
for (const at of quick ? both.slice(0, 1) : both) jobs.push(['film', ...at]);
jobs.push(['touch', 'webkit'], ['touch', 'chromium']);
jobs.push(['swipe', 'webkit'], ['swipe', 'chromium']);
for (const width of quick ? [390] : [1440, 390])
  for (const part of [
    '^home|^terms|^header|^footer',
    '^studio$|^studio d|^studio a',
    '^studio c|^studio m',
    '^studio sh',
    '^studio st',
    '^studio n',
    '^shop|^tee|^picker|^size',
    '^shorts|^hat',
    '^gallery|^piece|^account'
  ])
    jobs.push(['controls', 'webkit', width, part]);
for (const part of quick ? ['1/10'] : ['1/4', '2/4', '3/4', '4/4']) jobs.push(['orders', part]);
const seed = Math.floor(Math.random() * 1e6);
(quick ? both.slice(0, 1) : both).forEach((at, i) =>
  jobs.push(['roam', ...at, quick ? '20' : '60', String(seed + i)])
);
const todo = only && !quick ? jobs.filter(j => j.join(' ').includes(only)) : jobs;

const run = (cmd, args, env = {}) =>
  new Promise(done => {
    const c = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env } });
    let said = '';
    c.stdout.on('data', d => (said += d));
    c.stderr.on('data', d => (said += d));
    const stop = setTimeout(() => c.kill(), 240000);
    c.on('close', code => {
      clearTimeout(stop);
      done({ code, said });
    });
  });

const PORT = 5197;
const URL_ = `http://localhost:${PORT}`;
const vite = path.join(root, 'node_modules/vite/bin/vite.js');
const built = await run(process.execPath, [vite, 'build', '--outDir', 'dist-test']);
if (built.code) {
  console.log(built.said);
  process.exit(1);
}
const server = spawn(
  process.execPath,
  [vite, 'preview', '--outDir', 'dist-test', '--port', `${PORT}`, '--strictPort'],
  { cwd: root, stdio: 'ignore' }
);
for (let i = 0; i < 50; i++) {
  if (
    await fetch(URL_).then(
      r => r.ok,
      () => false
    )
  )
    break;
  await new Promise(r => setTimeout(r, 200));
}

const failed = [];
const began = Date.now();
let next = 0;
await Promise.all(
  [0, 1, 2].map(async () => {
    while (next < todo.length) {
      const job = todo[next++];
      const [suite, ...args] = job;
      const { code, said } = await run(
        process.execPath,
        ['--no-warnings', `tests/${suite}.mjs`, ...args],
        { CF_TEST_URL: URL_ }
      );
      console.log(said.trim() || `FAIL  ${job.join(' ')}: said nothing`);
      if (code !== 0) failed.push(job.join(' '));
    }
  })
);
server.kill();
console.log(
  `\n${todo.length - failed.length} of ${todo.length} suites passed in ${Math.round((Date.now() - began) / 1000)}s`
);
failed.forEach(f => console.log(`  failed: ${f}`));
process.exit(failed.length ? 1 : 0);
