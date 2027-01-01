// The same site on other people's machines: sizes, engines without something, storage turned off, two tabs.
//   node tests/setups.mjs [engine] [part of a name: only those]
import { BASE, cutOff, flight, health, open, report, row, travel, uid } from './site.mjs';

const [engine = 'chromium', only = ''] = process.argv.slice(2);
const ok = report(`setups ${engine} ${only}`);
const PAGES = ['/', '/studio', '/shop', '/shop/654', '/gallery', '/account', '/terms', '/nowhere'];
const jobs = [];
const onScreen = (p, what) =>
  p.evaluate(
    q =>
      [...document.querySelectorAll(q)].filter(el => {
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight;
      }).length,
    what
  );
const add = (name, o, run) => new RegExp(only).test(name) && jobs.push([name, o, run]);

for (const [w, h] of [
  [320, 568],
  [360, 740],
  [740, 360],
  [768, 1024],
  [1024, 700],
  [1366, 640],
  [1920, 1080],
  [2560, 1300]
])
  add(
    `${w} by ${h}`,
    { w, h, user: true, context: w < 760 ? { hasTouch: true } : {} },
    async (p, say) => {
      for (const at of PAGES) {
        await p.goto(BASE + at);
        await p.waitForSelector('.v2 main');
        await p.waitForTimeout(550);
        const wrong = await health(p);
        say(at, !wrong.length, wrong.join(', '));
        const cut = await cutOff(p, '.v2 :is(h1, h2, h3, .btn, .link, .tabs button)');
        say(`${at}: nothing is cut off`, !cut.length, cut.slice(0, 4).join(' / '));
      }
    }
  );
const use = async (p, say) => {
  await p.goto(BASE);
  await p.waitForSelector('[data-phase=done]', { timeout: 25000 });
  for (const b of ['Generate', 'Shuffle', 'Generate']) {
    await p.locator('main').getByRole('button', { name: b, exact: true }).first().click();
    await p.waitForTimeout(300);
    await p.waitForSelector('[data-phase=done]', { timeout: 25000 });
  }
  say('Generate and Shuffle finish', true);
  say('Home is well', !(await health(p)).length, (await health(p)).join(', '));
  await p.goto(`${BASE}/shop/257`);
  await p.waitForSelector('.shot canvas, .shot img', { timeout: 20000 });
  await p.waitForTimeout(1500);
  say('a product is well', !(await health(p)).length, (await health(p)).join(', '));
  await p.goto(`${BASE}/studio`);
  await p.waitForSelector('[data-phase=done]', { timeout: 25000 });
  await p
    .getByRole('button', { name: 'Animation', exact: true })
    .first()
    .click()
    .catch(() => {});
  await p.waitForTimeout(2500);
  say('the studio is well', !(await health(p)).length, (await health(p)).join(', '));
};
add('reduced motion', { context: { reducedMotion: 'reduce' } }, use);
add(
  'no 3D',
  {
    quiet: /WebGL|webgl|preview init failed/,
    init: () => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...a) {
        return /webgl/.test(type) ? null : get.call(this, type, ...a);
      };
    }
  },
  use
);
add(
  'no worker drawing (older Safari)',
  {
    init: () => {
      delete window.OffscreenCanvas;
    }
  },
  use
);
add(
  'storage turned off',
  {
    init: () => {
      for (const k of ['localStorage', 'sessionStorage'])
        Object.defineProperty(window, k, {
          get() {
            throw new DOMException('denied', 'SecurityError');
          }
        });
    }
  },
  use
);
add(
  'storage full',
  {
    init: () => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    }
  },
  use
);
add(
  'storage full of nonsense',
  {
    init: () => {
      for (const k of [
        'cf-studio:design',
        'cf-studio:video',
        'cf-studio:image',
        'cf-studio:recent',
        'cf-active-design',
        'cf-order-held',
        'cf-thumb-pending'
      ])
        for (const s of [localStorage, sessionStorage])
          s.setItem(
            k,
            k.includes('recent')
              ? '{"v":1,"list":[null,{"seed":5}]}'
              : '{"v":1,"colors":"x","settings":7'
          );
    }
  },
  use
);
add('offline once it is open', {}, async (p, say, site) => {
  await p.goto(BASE);
  await p.waitForSelector('[data-phase=done]');
  await p.waitForTimeout(6000); // the other pages have been fetched
  await site.context.setOffline(true);
  await site.context.route('**/*', r => r.abort()); // the stand-ins answer without a network
  site.db.errors.length = 0;
  await p.locator('main').getByRole('button', { name: 'Generate', exact: true }).first().click();
  await p.waitForTimeout(400);
  await p.waitForSelector('[data-phase=done]');
  say('Generate still works', true);
  await p.locator('.top').getByRole('link', { name: 'Gallery' }).click();
  await p
    .getByText('couldn’t load the gallery')
    .waitFor({ timeout: 20000 }) // it tries a few times first
    .catch(() => {});
  const said = await p.locator('.v2').innerText();
  say('the gallery says it can’t load', /couldn’t load the gallery/.test(said), said.slice(0, 200));
  site.db.errors.length = 0;
});
add(
  'a page that was replaced by a deploy',
  { quiet: /404|dynamically imported|Failed to load|Importing a module/ },
  async (p, say, site) => {
    await p.goto(`${BASE}/terms`);
    await p.waitForSelector('.v2 main');
    // Gone for this copy of the page, there for the one it reloads into
    let gone = true;
    p.on('request', q => {
      if (q.isNavigationRequest()) gone = false;
    });
    await site.context.route(/assets\/.*\.js/, r =>
      gone && /GalleryPage/.test(r.request().url())
        ? r.fulfill({ status: 404, body: '' })
        : r.fallback()
    );
    await p.locator('.top').getByRole('link', { name: 'Gallery' }).click();
    await p.waitForSelector('.pieces .card', { timeout: 12000 });
    say('reloads itself and carries on', p.url().endsWith('/gallery'), p.url());
  }
);
add('two tabs', { user: true }, async (p, say, site) => {
  await p.goto(BASE);
  await p.waitForSelector('[data-phase=done]');
  const q = await site.context.newPage();
  await q.goto(`${BASE}/studio`);
  await q.waitForSelector('[data-phase=done]');
  for (const t of [q, p, q]) {
    await t.getByRole('button', { name: 'Generate', exact: true }).first().click();
    await t.waitForTimeout(300);
    await t.waitForSelector('[data-phase=done]');
  }
  await p.waitForTimeout(1200);
  const list = await p.evaluate(() => JSON.parse(localStorage.getItem('cf-studio:recent') ?? '{}'));
  const n = (
    list.designs ??
    list.list ??
    list.items ??
    Object.values(list).find(Array.isArray) ??
    []
  ).length;
  say('both tabs’ pieces are in Recent', n >= 5, n);
  await q.goto(`${BASE}/account`);
  await q.getByRole('button', { name: 'Sign out' }).click();
  await p.waitForTimeout(1500);
  say(
    'signing out in one shows in the other',
    /Sign in/.test(await p.locator('.top').innerText()),
    await p.locator('.top').innerText()
  );
});
add('a link to a piece, in every place it can be', {}, async (p, say) => {
  for (const [at, want] of [
    ['/', '/studio'],
    ['/studio', '/studio'],
    ['/shop', '/shop'],
    ['/shop/257', '/shop/257']
  ]) {
    await p.goto(`${BASE}${at}?id=${uid(3)}`);
    await p
      .waitForFunction(() => /Test Piece 3/.test(document.body.innerText), null, { timeout: 15000 })
      .catch(() => {});
    const said = await p.locator('body').innerText();
    say(
      `${at}?id=`,
      new URL(p.url()).pathname === want && /Test Piece 3/.test(said),
      `${p.url()} ${said.slice(0, 120)}`
    );
  }
});

// A flight builds black. The artwork stays over it until it has something to show, whichever button started it.
for (const w of [1440, 390])
  add(`a flight is never seen as black, ${w}`, { w }, async (p, say) => {
    await p.goto(`${BASE}/studio?id=${uid(3)}`);
    await p.waitForSelector('[data-phase=done]');
    await p.waitForTimeout(500);
    const box = await p.locator('.artwin').boundingBox();
    // The middle, clear of a phone's panel
    const clip = {
      x: box.x + box.width / 2 - 60,
      y: box.y + box.height / 4,
      width: 120,
      height: 80
    };
    for (const press of ['Animation', 'Generate']) {
      const going = p
        .locator('main :not([inert] *)')
        .and(p.getByRole('button', { name: press, exact: true }))
        .first()
        .click();
      const shots = [];
      for (const end = Date.now() + 1500; Date.now() < end;)
        shots.push((await p.screenshot({ clip })).toString('base64'));
      await going;
      const black = await p.evaluate(async all => {
        let n = 0;
        for (const b of all) {
          const img = await createImageBitmap(
            await (await fetch(`data:image/png;base64,${b}`)).blob()
          );
          const g = new OffscreenCanvas(img.width, img.height).getContext('2d');
          g.drawImage(img, 0, 0);
          if (
            g.getImageData(0, 0, img.width, img.height).data.every((v, i) => i % 4 === 3 || v < 6)
          )
            n++;
        }
        return n;
      }, shots);
      say(`${press}: ${shots.length} looks`, !black && shots.length > 5, `${black} black`);
      await p.waitForTimeout(600);
    }
  });

// A change never turns the photo you are looking at. One it cannot show is said on it instead.
for (const w of [1440, 390])
  add(`the photo stays where you left it, ${w}`, { w }, async (p, say) => {
    await p.goto(`${BASE}/shop/257?id=${uid(1)}`);
    await p.waitForSelector('.shot-strip img');
    await p.waitForTimeout(1200);
    const at = () => p.locator('.shot-note .sr-only').first().textContent();
    const tag = p.locator('.unseen');
    const press = async name => {
      await p.getByRole('switch', { name }).click();
      await p.waitForTimeout(300);
    };
    await press(/^Left sleeve/);
    say('a sleeve changes in place', /^Front/.test(await at()) && !(await tag.count()), await at());
    await press(/^Back/);
    say(
      'the back is only said',
      /^Front/.test(await at()) && /The back isn’t in this photo/.test(await tag.innerText()),
      await at()
    );
    await p.getByRole('button', { name: 'Show it', exact: true }).click();
    await p.waitForTimeout(300);
    say('until it is asked for', /^Back/.test(await at()) && !(await tag.count()), await at());
    await press(/^Back/);
    say(
      'then it changes in place too',
      /^Back/.test(await at()) && !(await tag.count()),
      await at()
    );
    const cut = await cutOff(p, '.checkout .btn, .unseen');
    say('and nothing is cut off', !cut.length, cut.join(' / '));
  });

// The Download panel shows what the file will be, and changes shape in one frame, with nothing to wait for
const shape = () => {
  const plate = document.querySelector('.plate').getBoundingClientRect();
  const c = document.querySelector('.artwin canvas');
  const making = document.querySelectorAll('.making').length;
  window.seen.push([performance.now(), plate.width, plate.height, c.width / c.height, making]);
};
for (const w of [1440, 390])
  add(`the photo of a download is the file, ${w}`, { w }, async (p, say) => {
    await p.goto(`${BASE}/studio?id=${uid(4)}`);
    await p.waitForSelector('[data-phase=done]');
    await p.waitForTimeout(500);
    const press = name =>
      p
        .locator('main :not([inert] *)')
        .and(p.getByRole('button', { name, exact: true }))
        .first()
        .click();
    const change = async name => {
      await p.evaluate(`window.seen = []; window.go = true; {
        const read = ${shape};
        const look = () => { read(); if (window.go) requestAnimationFrame(look); };
        look();
      }`);
      await press(name);
      await p.waitForTimeout(700);
      const seen = await p.evaluate(() => ((window.go = false), window.seen));
      const moves = (v, i) =>
        i && (Math.abs(v[1] - seen[i - 1][1]) > 0.3 || Math.abs(v[2] - seen[i - 1][2]) > 0.3);
      const moved = seen.filter(moves);
      const apart = seen.filter(v => Math.abs(v[1] / v[2] / v[3] - 1) > 0.03).length;
      const squares = seen.some(v => v[4]);
      const [, x, y] = seen.at(-1);
      say(
        `${name}: one change, the picture with it`,
        moved.length <= 1 && !apart && !squares,
        `${moved.length} moves, ${apart} frames with the wrong picture, squares ${squares}`
      );
      return x / y;
    };
    await change('Download');
    await p.waitForTimeout(1800); // the others are made ahead
    for (const [name, r] of [
      ['1:1', 1],
      ['9:16', 9 / 16],
      ['16:9', 16 / 9],
      ['4:5', 0.8]
    ])
      say(`${name} is ${name}`, Math.abs((await change(name)) / r - 1) < 0.02);
    await press('SVG, shapes only');
    await p.waitForFunction(() => document.querySelector('.shapes-file img')?.naturalWidth > 0);
    const shown = await p
      .locator('.shapes-file img')
      .evaluate(async e => (await fetch(e.src)).text());
    const [got] = await Promise.all([p.waitForEvent('download'), press('Download SVG')]);
    const { readFileSync } = await import('node:fs');
    say('the SVG shown is the SVG saved', shown === readFileSync(await got.path(), 'utf8'));
    await press('JPG');
    await p.waitForSelector('.shapes-file', { state: 'detached', timeout: 4000 }).catch(() => {});
    say('and it goes again', !(await p.locator('.shapes-file').count()));
    await change('Back');
    say('the panel is gone', !(await p.locator('[data-sheet-title]').count()));
    say('one picture is left', (await p.locator('.artwin canvas').count()) === 1);
  });

// The small pictures of the stars and the nebula: one look, one picture, whatever was there before. A star is
// see-through, and the last one used to stay behind it. Always the same piece: in about one in a hundred the lines
// between the stars are too faint in a picture this small to be told from rounding.
add('a layer picture is its settings', {}, async (p, say) => {
  await p.goto(`${BASE}/studio?id=${uid(1)}`);
  // Drawn twice, a few pixels round differently
  const alike = (a, b) =>
    p.evaluate(
      async list => {
        const [x, y] = await Promise.all(
          list.map(async u => {
            const img = new Image();
            img.src = `data:image/png;base64,${u}`;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const g = c.getContext('2d');
            g.drawImage(img, 0, 0);
            return g.getImageData(0, 0, c.width, c.height).data;
          })
        );
        return x.every((v, k) => Math.abs(v - y[k]) < 20);
      },
      [a, b]
    );
  const pick = x =>
    p
      .getByRole('radio', { name: x, exact: true })
      .or(p.getByRole('button', { name: x, exact: true }))
      .or(p.getByRole('switch', { name: x, exact: true }))
      .first()
      .click();
  for (const [part, looks, more] of [
    ['Stars', ['Spiro', 'Chord', 'Photo'], 'Constellations'],
    ['Nebula', ['Lines', 'Halftone', 'Photo'], 'Swirl']
  ]) {
    const tab = p.locator('button', { hasText: new RegExp(`^${part}`) }).first();
    const top = tab.locator('canvas.plot').last();
    const art = top.locator('xpath=..');
    // Every new picture rises with an animation of its own, which stays on it until the next. So it is there when that
    // is another one than before, and over; how long it takes is the piece's and the machine's business
    const drawn = async (what, was) =>
      p
        .waitForFunction(
          ([c, old]) => {
            const a = c.getAnimations()[0];
            return a && a !== old && a.playState === 'finished';
          },
          [await top.elementHandle(), was],
          { timeout: 20000 }
        )
        .catch(() => {
          throw new Error(`${part}: ${what} was never drawn`);
        });
    // Only for what changes the picture: a look already on draws nothing
    const press = async x => {
      const was = await top.evaluateHandle(c => c.getAnimations()[0]);
      await pick(x);
      await drawn(x, was);
      return (await art.screenshot()).toString('base64');
    };
    await drawn('the piece');
    await tab.click();
    if (part === 'Nebula') await press('Full');
    const first = {};
    let same = true;
    let before;
    // Each one twice, after a different one each time
    for (const x of [...looks, looks[1], looks[0], looks[2]]) {
      const now = (before = await press(x));
      if (first[x]) same &&= await alike(first[x], now);
      else first[x] = now;
    }
    say(`${part}: the same look is the same picture`, same);
    const [a, b, c] = looks.map(x => first[x]);
    say(
      `${part}: each look has its own`,
      !(await alike(a, b)) && !(await alike(b, c)) && !(await alike(a, c))
    );
    say(`${part}: ${more} shows`, !(await alike(before, await press(more))));
  }
});

// On a phone a piece is one screen: the whole picture, its name, and every button, before any scrolling
for (const [w, h] of [
  [320, 568],
  [375, 553],
  [390, 664],
  [402, 700],
  [820, 1106],
  [740, 360]
])
  add(
    `a piece fits one screen, ${w}`,
    {
      w,
      h,
      user: true,
      rows: [row(1), row(2, { title: 'Electromagnetic Reionization-0a66' }), flight(3)]
    },
    async (p, say) => {
      for (const n of [1, 2, 3]) {
        await p.goto(`${BASE}/gallery?piece=${uid(n)}`);
        await p.waitForSelector('.opened .actions');
        await p.waitForTimeout(900);
        const r = await p.evaluate(() => {
          const all = [
            ...document.querySelectorAll('.opened :is(.actions, .opened-step, .opened-close) .btn')
          ];
          const pic = document.querySelector('.opened-pic').getBoundingClientRect();
          return {
            low: Math.max(...all.map(b => b.getBoundingClientRect().bottom)) - innerHeight,
            cut: all.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent),
            pic: [
              pic.width,
              pic.top,
              document.querySelector('.opened-step').getBoundingClientRect().bottom
            ]
          };
        });
        say(`${n}: its buttons are on the screen`, r.low <= 0, `${r.low}px under it`);
        say(`${n}: its tab is on the picture`, await p.locator('.apart-tab').isVisible());
        say(`${n}: their words are whole`, !r.cut.length, r.cut.join(', '));
        say(
          `${n}: the picture is large and under the top row`,
          r.pic[0] >= Math.min(w, h) * 0.7 && (w > h || r.pic[1] >= r.pic[2] - 1),
          r.pic
        );
      }
    }
  );

// A piece taken apart: by touch on a phone, by its layers' own blocks beside the picture
for (const w of [390, 1440])
  add(
    `a piece comes apart, ${w}`,
    { w, h: 740, rows: [row(1), row(2), flight(3)] },
    async (p, say) => {
      const phone = w < 900;
      const up = () =>
        p.evaluate(() =>
          [...document.querySelectorAll('.leaf[data-is="on"]')]
            .map(s => s.className.replace(/.*leaf-/, ''))
            .join()
        );
      const drawn = id =>
        p.evaluate(i => {
          const el = document.querySelector(`.leaf-${i} .plot`);
          if (el.tagName !== 'CANVAS')
            return el.querySelector('path').getAttribute('d').length > 20;
          const g = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
          return el.width > 200 && g.some((v, k) => k % 4 === 3 && v > 0);
        }, id);
      const bar = () =>
        p.evaluate(() => document.querySelector('.apart')?.hasAttribute('data-up') ?? false);
      const block = n => p.locator(phone ? '.apart-row button' : '.opened .layers .layer').nth(n);
      const touch = () => p.locator('.opened-pic').click({ position: { x: 80, y: 90 } });
      await p.goto(`${BASE}/gallery?piece=${uid(1)}`);
      await p.waitForSelector('.opened .actions');
      if (phone) {
        say(
          'a new visitor is shown them',
          await p
            .waitForFunction(() => document.querySelector('.apart[data-up]'), null, {
              timeout: 2500
            })
            .then(
              () => true,
              () => false
            )
        );
        await p.waitForTimeout(2300);
        say('and they go again', !(await bar()));
        await touch();
        say('a touch brings them back', await bar());
      }
      for (const [n, id] of ['shapes', 'stars', 'nebula'].entries()) {
        await block(n).click();
        await p.waitForFunction(i => document.querySelector(`.leaf-${i}[data-is="on"]`), id);
        await p.waitForTimeout(400);
        say(`${id} alone`, (await up()) === id && (await drawn(id)), await up());
      }
      await block(2).click();
      await p.waitForTimeout(400);
      say('pressed again, the whole piece', (await up()) === '');
      for (const n of [0, 1, 2, 0, 1]) await block(n).click();
      await p.waitForTimeout(700);
      say('in a hurry, the last one pressed is there', (await up()) === 'stars', await up());
      await p.getByRole('button', { name: 'Next', exact: true }).click();
      await p.waitForTimeout(700);
      say('the next piece is whole', (await up()) === '' && !(await bar()));
      if (phone) await touch();
      await block(0).click(); // before anything of it is drawn
      await p.waitForFunction(() => document.querySelector('.leaf-shapes[data-is="on"]'));
      say('its own shapes', await drawn('shapes'));
      await touch();
      await p.waitForTimeout(400);
      say('a touch puts it back together', (await up()) === '' && !(await bar()));
      if (phone) await touch();
      await block(1).click();
      await p.keyboard.press('Escape');
      await p.waitForTimeout(900);
      say('and it closes from any of them', (await p.locator('dialog.opened').count()) === 0);
    }
  );

// The gallery's pieces arrive as bars and open from where they hang: neither may be left half way, however it is
// hurried
for (const w of [1440, 390])
  add(`a piece opens and closes, ${w}`, { w }, async (p, say) => {
    await p.goto(`${BASE}/gallery`);
    await p.waitForSelector('[data-piece]');
    await p.waitForTimeout(2500);
    say('no bars are left on what is on screen', (await onScreen(p, '.bars')) === 0);
    const tile = p.locator('[data-piece]').nth(1);
    const up = () => p.locator('dialog.opened').count();
    for (const wait of [0, 60, 150, 700]) {
      await tile.click();
      await p.waitForSelector('dialog.opened');
      await p.waitForTimeout(wait);
      await p.keyboard.press('Escape');
      await p.waitForTimeout(600);
      say(`closed ${wait}ms after it opened, it is gone`, (await up()) === 0);
    }
    // It has to be seen on the way, not only at both ends
    await p.evaluate(() => {
      window.widths = [];
      const look = () => {
        const w = document.querySelector('.opened-pic')?.getBoundingClientRect().width;
        if (w) window.widths.push(Math.round(w));
        requestAnimationFrame(look);
      };
      look();
    });
    await tile.click();
    await p.waitForTimeout(1200);
    const steps = await p.evaluate(() => new Set(window.widths).size);
    say('its picture travels', steps > 6, `${steps} sizes`);
    const whole = () =>
      p.evaluate(() => {
        const pic = document.querySelector('.opened-pic');
        const still = pic.querySelector('.opened-still');
        const side = document.querySelector('.opened-side > :last-child');
        return (
          getComputedStyle(pic).transform === 'none' &&
          Math.abs(still.getBoundingClientRect().left - pic.getBoundingClientRect().left) < 1 &&
          getComputedStyle(side).opacity === '1'
        );
      });
    say('open, all of it is there', await whole());
    for (const x of ['Next', 'Next', 'Previous', 'Next'])
      await p.getByRole('button', { name: x, exact: true }).click();
    await p.waitForTimeout(900);
    say('stepped through quickly, all of it is there', await whole());
    await p.goBack();
    await p.waitForTimeout(500);
    say('Back closes it', (await up()) === 0);
    say('its place on the wall is filled again', (await onScreen(p, '.pic[data-away]')) === 0);
    say('and the gallery is still there', (await onScreen(p, '[data-piece]')) > 1);
  });

// The gallery's color bar rises once in a visit, however often what it shows is read again
// (someone signed in: their likes, their pieces and the homepage's come one after another)
let answers = 0;
const trickle = (url, method) =>
  method === 'GET' && /rest\/v1/.test(url) ? { wait: (answers++ % 6) * 160 } : undefined;
add('the color bar rises once', { user: true, admin: true, answer: trickle }, async (p, say) => {
  // How often its last stripe went from up to not there
  await p.addInitScript(() => {
    window.falls = 0;
    window.first = null;
    let was = false;
    const look = () => {
      const c = document.querySelector('.spectrum canvas');
      if (c?.width) {
        const up = c.getContext('2d').getImageData(c.width - 2, 2, 1, 1).data[3] > 0;
        window.first ??= up;
        if (was && !up) window.falls++;
        window.rises = (window.rises ?? 0) + (up && !was ? 1 : 0);
        was = up;
        const begun = c.getContext('2d').getImageData(1, 2, 1, 1).data[3] > 0;
        if (window.begun && !begun) window.falls++;
        window.begun = begun;
      } else {
        was = false;
        window.begun = false;
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await p.goto(`${BASE}/gallery`);
  await p.waitForSelector('.spectrum canvas');
  await p.waitForTimeout(2500);
  const seen = () => p.evaluate(() => [window.rises, window.falls, window.first]);
  let [rises, falls, first] = await seen();
  say('it rises, once', rises === 1 && !falls && first === false, `${rises} up, ${falls} down`);
  await travel(p, '/shop');
  await p.waitForSelector('.shop');
  await p.waitForTimeout(800);
  await p.evaluate(() => {
    window.first = null;
    window.falls = 0;
  });
  await travel(p, '/gallery');
  await p.waitForSelector('.spectrum canvas');
  await p.waitForTimeout(2500);
  [rises, falls, first] = await seen();
  say('back from the shop, it is just there', first === true && !falls, `${falls} down`);
});

// A product comes in bare and is then printed. Squares over a card with nothing on it, before that, were too much
add('products come in one way', {}, async (p, say) => {
  await p.addInitScript(() => {
    window.loose = 0;
    const look = () => {
      window.loose += document.querySelectorAll('.card-photo .making:not([data-masked])').length;
      requestAnimationFrame(look);
    };
    look();
  });
  await p.goto(`${BASE}/shop`);
  await p.waitForSelector('.card canvas');
  // How much of each one's chest has color in it: nothing of a bare one, and most of a printed one whatever the
  // piece (0.7 was the least in 56 loads). One spot of it can be gray, black or white with nothing wrong
  const printed = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('.card')].slice(0, 4).map(el => {
        const c = el.querySelector('canvas');
        const [x, y, w, h] = [0.38, 0.4, 0.2, 0.2].map(v => Math.round(v * c.width));
        const d = c.getContext('2d').getImageData(x, y, w, h).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4)
          if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 12) n++;
        return n / (w * h);
      })
    );
  await p.waitForTimeout(6000);
  const worn = await printed();
  say(
    'each one has its print',
    worn.length === 4 && worn.every(v => v > 0.3),
    worn.map(v => v.toFixed(2)).join(' ')
  );
  say('no squares on an empty card', !(await p.evaluate(() => window.loose)));
  await p.getByRole('button', { name: 'Generate' }).click();
  await p.waitForSelector('.card-photo .making[data-masked]', { timeout: 3000 });
  say('Generate still shows it at work', true);
  await p.waitForTimeout(6000);
  say('and is done with it after', !(await p.locator('.card-photo .making').count()));
});

// A favorite pointed at turns to a tee in that piece and back, however quickly it is left, and pressing it wears it
add('favorites are worn', {}, async (p, say) => {
  const shown = () =>
    p.locator('.picks canvas').evaluateAll(all =>
      all.map(c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let [seen, n] = [0, 0];
        for (let i = 3; i < d.length; i += 388) {
          n++;
          if (d[i]) seen++;
        }
        return seen / n;
      })
    );
  await p.goto(BASE);
  await p.waitForSelector('.hero[data-phase=done]');
  await p.locator('.picks').evaluate(el => el.scrollIntoView());
  const cards = p.locator('.picks .card:has(canvas)');
  await cards.first().hover();
  await p.waitForSelector('.picks .wear-it', { timeout: 15000 });
  await p.waitForTimeout(700);
  const on = await shown();
  say('the tee is up, and only there', on[0] === 1 && on.slice(1).every(v => !v), on.join(' '));
  for (let i = 0; i < 10; i++) await cards.nth(i % 3).hover({ force: true });
  await p.mouse.move(3, 300);
  await p.waitForTimeout(900);
  const off = await shown();
  say(
    'left in a hurry, every piece is back',
    off.every(v => !v),
    off.join(' ')
  );
  await cards.nth(1).click();
  await p.waitForURL('**/shop');
  say('pressed, it goes to the shop', true);
});

let next = 0;
void row;
await Promise.all(
  [0, 1, 2].map(async () => {
    while (next < jobs.length) {
      const [name, o, run] = jobs[next++];
      const site = await open({ engine, ...o });
      const say = (what, fine, more) => ok(`${name}: ${what}`, fine, more);
      try {
        await run(site.p, say, site);
        say(
          'no errors',
          !site.db.errors.length,
          [...new Set(site.db.errors)].slice(0, 3).join(' | ')
        );
      } catch (e) {
        say(
          'ran',
          false,
          `${e.message.split('\n')[0]} at ${site.p.url()} ${site.db.errors.slice(0, 2).join(' | ')}`
        );
      } finally {
        await site.close();
      }
    }
  })
);
ok.end();
