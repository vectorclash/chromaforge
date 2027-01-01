# Chromaforge: what to know before changing it

True now; prune rather than append. The long record (why, measurements, what was rejected) is
`docs/history/notes.md`: **search it by topic before redoing or re-proposing anything**. v1 is the git tag `v1`; comments
that name DisplayCanvas, MiniGenerator or TshirtPreview mean its code.

## What it is
A generative art web app at **chromaforge.app**: press Generate, get a piece, save it, animate it, buy it printed.
Vite + React, static, on Hostinger (LiteSpeed). Supabase (Postgres, Auth, Storage, Edge Functions), Stripe Checkout, Printful
(prints), Fly.io (`render-service`, print-size pictures). **It is live and takes real money.** The repo is public.

| Where | What |
|---|---|
| `src/v2/` | Every page. `tokens.js` and `parts.jsx` are the style guide (`/style`) |
| `src/render/`, `src/components/Canvas/` | The renderer: seed in, picture out. Shared with Fly and the ad builder |
| `src/animation3d/` | The 3D flight |
| `src/lib/`, `src/context/`, `src/hooks/` | Data, orders, instant mockups, StudioContext (the current piece), AuthContext |
| `src/adBuilder/` | Local only (`npm run ads`): Reels, posts, stock video. Never in the build. Uses Tailwind |
| `supabase/` | Migrations and Edge Functions |
| `render-service/` | Node on Fly, running the same renderer from `generated/render-lib.js` |

## Running and checking
- `.env.local` needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (ask Aaron). `npm start` is port 5173.
- `npm run check` before any commit: types, lint, secrets, re-exports, style, mockup-equals-print. CI runs most of it.
- `npm run test:v2` before a release: ten minutes, three browsers, everything behind the site faked. `-- quick`,
  `-- <part of a name>`. A clean build proves nothing renders.
- `scripts/check-render-regression.mjs --base origin/master` before ANY renderer change ships (below).
- `scripts/check-routes-smoke.mjs`, `check-leaks.mjs` (GPU needed), `check-v2-spill.mjs` (after CSS changes).
- Printful: `check-printful-catalog.mjs` (daily in CI), `check-printful-mockups.mjs`, `check-printful-draft-orders.mjs`,
  `check-instant-coverage.mjs`. Mockup tasks leave files at Printful for good: don't run them casually.
- A check must be seen to fail on the fault before it is trusted.
- Never load-test the live server: 200 requests took it down, and vectorclash.com with it.

## Deploying
- **Pushing `master` puts the site live** (GitHub Action, rsync). Vite chunks from the last build are deleted, so tabs
  from before a deploy reload themselves (`lazyWithReload`, `staleChunk`).
- **Order matters.** A new render setting: Fly first, then the site, or prints won't match previews. A new column: migration
  first, then the function, then the site. A new event name (`lib/track.js`) needs a migration first.
- Fly: `flyctl deploy --config render-service/fly.toml` from the repo root after `npm run build` in `render-service/`; confirm all four
  machines took it. Edge Functions: `npx supabase functions deploy <name>`. `order-watchdog`, `process-order`, webhooks: no JWT.
- `GENERATOR_VERSION` (16) must be equal on the site and Fly. Bumping it: close the store, Fly, site, reopen, then
  `render-service/backfill-thumbnails.mjs` with no filter, and `scripts/backfill-3d-thumbnails.mjs` if the flight changed.
- Migrations go through the Supabase tools (`apply_migration`), never `db push`: the remote history doesn't match the file names.
- `public_html/film/` (the home page's film) and `_ig/` are on the server only; `upload.yml` leaves them alone.
- Cache and security headers are in `public/.htaccess` and `public/assets/.htaccess`. LiteSpeed ignores `env=`; check with
  `curl -I` on the live site.

## The renderer
- A piece is `{ generatorVersion, seed, colors, settings }`. **Everything is redrawn from that by today's code**;
  the version is a record, never an instruction. So any change can rewrite saved artwork.
- **Never add, remove or reorder a draw on the shared `rng`.** A change to one layer takes its own stream
  (`makeRng(`${seed}-thing`)`). Breaking this once stripped 13 saved pieces of their shapes.
- New settings: the default for an absent key is what old pieces already look like; what new work gets is a separate
  `STUDIO_DEFAULT_*`. Test a stored key for `undefined`, not for falsy.
- **Counts and sizes must not depend on pixel size**, or a preview lies about its print. No absolute pixels in a size formula.
  Each shape builds one figure that every product crops (`check-render-density.mjs`).
- `settings.geometry.present` states whether a piece has shapes; `chance` is only odds for new work and is never saved.
- `design.colors` is empty for automatic colors: use `resolveDesignPalette`. Browsers forgive bad canvas input (a string alpha,
  a tinycolor object); Fly does not.
- Rendering happens in a worker (`renderOffThread`), the page being the fallback. Chromium's worker canvases draw on the CPU on
  purpose. Shader noise goes through loops, or Windows takes half a minute to compile it.
- Lattice is the original style: Mosaic is never dealt more often than it. New pieces: 20% curated palettes (Generate and Shuffle alike, one roll each), always shapes and
  a nebula, never two colors.
- **Only Lattice has symmetry modes** (`geometry.symmetryMode`; `latticeModes.js`): new pieces start
  loose at Symmetry 0, where every mode is the same picture. Raise it and the seed's mode shows (Crystal 40, Sails 40,
  Kaleidoscope 20); pick a mode at 0 and it comes with 70-100. Shuffle deals them too. An absent key is Original, which saved pieces
  have and new ones never get unasked. Crystal and Kaleidoscope panels have heights and pass through each other: `foldShapes.js`
  cuts them for the picture and the SVG, the flight sorts them per pixel (`FOLDED`).
- **Flower, Mosaic and Golden** (12/29): new Flower is `petals: 'clear'` (whole circles, one panel per spot, thin traced circles
  behind on 60%), new Mosaic `mosaic: 'balanced'`; both keep the most balanced of 16 layouts. The layer takes any of the
  eight blends (`lay: 'any'`); `'dealt'` (half solid) was live for hours and rolled back as too opaque. Absent keys are the old look, which saved pieces keep. What was rejected is a long list: see the notes.
- **Chaotic colors** (`geometry.coloring`; None · Shapes · Everything in the Color panel): `wild` gives each shape random colors,
  `chaos` every layer; absent is the palette. Nothing moves between them, and `colors` stays on file. **Generate does what the row
  says; only Shuffle deals it.** A chaos piece's bar, emblem and swatches are colors found in its picture (`render/foundColors.js`,
  `usePalette` in `v2/found.js`: never read `design.colors` for showing), as many as it has on file, or shapes would jump. They are
  stored beside the design as `found`, checked on the way in, and never sent with an order.
- **Stars** (`starLayers.js`, 12/31): Photo is "perfect as is". The other seven styles are Photo's own glow, spikes and core with
  something else for a halo; with flat spikes and no glow they read as icons. A new one starts from that and changes only the halo.
- Every shapes/stars/nebula reroll is its own seed, saved with the piece.
- 3D: only the camera moves, one lens, one depth warp, one haze; the loop closes exactly. `exact: true` for files. Free every
  WebGL context with `dispose()` and `forceContextLoss()`.
- Video: WebCodecs in the browser, silent, H.264 capped at 235 Mbps (Safari fails above it).

## Products and orders
- `lib/printfulMockupConfig.js` holds everything particular to a product. The mockup, the instant photo and the order all come
  from the same placement code (`printfulPlacements.js`): submit every placement, every time.
- A new product needs: config, shipping weight class (`_shared/shipping.ts`; without it checkout refuses), a category
  (`lib/shopCategories.js`), calibration (`calibrate-instant-mockup.mjs`), a draft order check, availability outside China, and
  `tests/orders.mjs all --write`.
- Product photos are made in the browser from measured maps of Printful's own (`public/instant-mockups/`). They are measured,
  never derived. No product page asks Printful for a preview.
- A finished photo is in use while something shows it or may go back to it: take it with `useKeptPhotos` as it lands. The store
  keeps 48 and frees the oldest that nothing has (`tests/photos.mjs`).
- Buy: `create-checkout-session` checks price, placements and storage, writes a `pending` order, opens Stripe. `stripe-webhook`
  marks it paid, `process-order` renders on Fly and sends it to Printful's **v1** API. `order-watchdog` (every 5 minutes) resumes
  stuck orders, alerts, closes the store if it must, marks deliveries and writes the shipping email.
- Printful has no test mode. `PRINTFUL_SKIP_CONFIRM=true` leaves every order a draft, store-wide; unset it straight after.
  `STORE_ENABLED=false` closes checkout at once. Changing live keys: close the store first, webhook secret before charging key.
- Printful never emails our customers; we do. Its files are cached by URL: new bytes need a new name.
- `STRIPE_SECRET_KEY` can only make and read Checkout Sessions. A new Stripe call needs a new permission.

## Safety
- No secret in any file, migration included. RLS plus column grants: a new client-written column needs a grant. `is_admin` is
  only for showing things; the server checks for itself.
- Nothing from a client reaches a privileged URL or path unchecked. A valid JWT is not a signed-in user (the public key is one).
- Never show a raw error: `lib/errorMessage.js`. `user === null` also means "not known yet" (`authResolved`); `user` is a new object on
  every tab switch, so key work on `user.id`.
- Visit events are anonymous, and the Privacy page says exactly what is kept. Anything new that is stored, sent or made public
  needs an edit to `src/v2/legal/` and its date.

## Words
"Chromaforge", capital C only. American spelling. Piece, shapes, pick, make, wear. Plain and light, in Aaron's voice; no
em dashes. Never claim a piece is unique, one of a kind or never reprinted: it isn't. Errors: "We couldn't ... Try again.",
"Nothing was charged." Printed marks inside garments stay the vectorclash one on purpose.

## How Aaron works
"Commit and push" means all the way to `master`. For anything to be judged by eye, show options; 3D is judged in the running app.
A bare `git stash pop` is never safe here. Work he rejected is in the history: don't bring it back.

## The site (v2)
- **`src/v2/tokens.js` is the only place a color, size, timing or curve is stated.** CSS gets them as variables
  through `V2Root`; script imports them. `scripts/check-v2-style.mjs` (in `npm run check`) fails on anything else.
- **`/style` is the style guide, made of the real parts** (`parts.jsx`, `motion.jsx`). A page that needs something
  a part can't do changes the part.
- `Fold` scrolls its own scroller up as it opens, or a section at the foot of a panel opens out of sight. `Menu`:
  the bar you pick grows into the page. `Undo` replaces "Are you sure?".
- `inkOn` picks black or white by contrast. The videos' `inksOf` is copied in `ink.js`; they join later.

**The studio (`/studio`, `src/v2/StudioPage.jsx` + `src/v2/studio/`).**
`usePiece.js` makes the artwork (one picture per press), `plate.jsx` prints it, `panels.jsx` holds the controls,
`files.js` makes every download. Rules: the panel shows the piece on screen and only an edit makes its settings
yours; a loaded or saved piece never goes through `pinned` (it would redraw differently), new work always does;
with no colors chosen `pinned` writes down 4-6 (one in six: 3) dealt by `render/dealColors.js` from the seed (six `LOOKS`, hues on a painter's wheel), NEVER the background's own three
(2026-12-25: every layer then had only those, and 43% of new pieces came out in one color against v1's 12%; now 14%);
a design from before the lattice model gets `model: 'lattice'` with its first lattice edit; "Reset shapes" (etc.)
and "Reset everything" act at once with an Undo, and keep the seed. Phones: the artwork is the whole screen, one
panel lies on it, and dragging a slider clears everything else away. Play/Pause is upper left on the artwork, controls out or away.

**Product pages (`/shop/<id>`, `src/v2/ProductPage.jsx` + `src/v2/product/`).**
One page for every product, from its own data. `order.js` holds every choice and turns it into print options; the
photos, the panels and the order all read that, so what is bought is what was shown. Its request to
create-checkout-session was compared field by field with v1's on nine products (12/23): the same, except that v2
sends compact designs (3 KB against 430 KB). Rules: no size starts picked (v1 started on the first, so 2XS could be bought
unnoticed); any choice turns the photo to the side it shows on; with the photo scrolled away, a small one glances
in; there is no Printful preview step, only the calibrated photos (a version without them shows the stock photo and
says so). A new product needs nothing here beyond its config; `dims.jsx` can draw its measurements on the front photo.
A piece's name comes from its seed (`nameOf`), or from its gallery title.

**The shop (`/shop`, `src/v2/ShopPage.jsx`).** Every product in the one piece, with a bar at the
foot that makes a new one from anywhere on the page. `product/Card.jsx` follows the piece only while near the screen, and
turns round when pointed at. The filter is `?type=`. `piece.js` (`useWorn`) is the current piece with Generate
and Shuffle for any page that is not the studio; `Footer.jsx` is every page's but the studio's.

**Waiting looks one way in v2: `Making` (parts.jsx).** Squares in the new piece's colors come and go on the picture (on a
product, only on its fabric) until it lands in squares of its own. The bar that swept across was rejected (Aaron,
2026-12-23: too slow, inconsistent, "doesn't look like it fits with everything else"): nothing in v2 sweeps.

**Home (`/`, `src/v2/HomePage.jsx`).** The hero is the studio's own plate with everything a piece is made
of under it: each layer is a picture of itself and a button that rerolls it, each color changes to one that suits the
rest (`recolor` in studio/reroll.js). `Shirt.jsx` is the 3D tee without v1's glitch, sparks or charge. The visit's opening
piece now has its dealt colors written down (StudioContext), so changing one of them moves no shape. `/?id=` goes to the
studio.
**Only making something is a show** (Aaron, 2026-12-23, on whether the shop's filter should animate). Making gets the full
show, changing gets a quick answer, finding (filters, tabs, pages) is instant: the thing pressed answers and the result is
there. The shop's cards used to glide to new places on a filter; they no longer do.
**The row under Home's artwork stands on three lines:** every column starts on the first, the pictures end level with Generate,
and every caption shares the row of the buttons below (`--art`, `--cap` in home.css). **A color never just switches** (Aaron,
2026-12-23): `Ink` (parts.jsx) makes the new one rise over the old, one after another when several change; `Shares`, and the star
and nebula pictures (`useRising`, studio/pictures.jsx), change the same way, and all of them drain while a new piece is plotted.
**Home's shirt** (Aaron, 2026-12-23): Shuffle breaks its picture up while the new print climbs, and a hard spin does it
lightly (`GLITCH` in Shirt.jsx, one pass, drawn only while it is on). Several faults at once on uneven clocks, most slight and a
few hard: bands of uneven height, patches (grids whose cells split into smaller grids, each patch mostly one fault: moved, coarse, static or a
barcode in the new piece's inks, with flat bars running out past it -- Aaron: "in clusters... grid-like, interconnected", then a
reference picture of exactly those parts),
trembling lines, a color split that keeps changing. A first version of same-sized bands knocked far aside was "a little uniform"; a
shockwave and about twice this much of everything was too much. It turns to the pointer only
within about one and a half shirt-widths ("it's always just facing one direction" when followed from anywhere). One layer of
cloth, white inside: the model's lining is hidden, since it stuck out past the cuffs in splinters. The words over a shuffled
picture stay 0.8s ("lingers a little too long" at 1.5) and shut like a title bar.
**Home's About is built round the seed** (Aaron, 2026-12-23: v1's "I wanted to make art with code. Then I kept going." headline
was in the old voice and broke badly). "8 characters / made your artwork." (the count is the real seed's), its columns, then three
short parts. The headline is two set lines at every width; don't let a loud line wrap on its own and strand a word or two.
**A saved piece shown larger than its 640px thumbnail is drawn again from its seed** (`SavedPic.jsx`): the thumbnail first, the
sharp one over it as it nears the screen, at the lowest render priority. Phones need no more than the thumbnail. Use it in the
gallery.
**Every page is v2 now (2026-12-23): Gallery, Account, order page, Terms/Privacy, not found, the error screen.**
Worth not re-deriving:
(1) One `<Suspense>` surrounds all routes (App.jsx), so the page on screen stays until the next has loaded; one per
route flashed the dark body. The other pages are fetched 4s after the first settles.
(2) **Gallery** (`gallery/`): all public pieces are read at once (rows are small); filters, whose, and the opened
piece are in the address (`kind`, `show`, `piece`), so Back closes a piece. Delete is immediate with Undo: the row is
only deleted when the note ends or the page is left. One 3D view serves every flight stepped through (keyed per
piece, it made a WebGL context each).
(3) **Account**: everything about a person is in parts keyed by `user.id`. Sent there to sign in, they go back
(`state.from`); through Google via `utils/comeBack.js`, with the piece kept (`keepDesignOnce`): Google always
returns to `/`, so index.jsx puts the page they left in the address before anything renders. Google only works from
`localhost:5173`: Supabase sends any address that is not on its list (5192, for one) to the live site. A product's size and
options are held in sessionStorage meanwhile (`holdOrder`), and Buy continues where it was.
(4) **The address's hash is read in lib/supabase.js before the client exists** (`takeLandedHash`): Safari's engine let
supabase-js clear it before React's first effect, which lost "Signed in", the way back, and would lose password
recovery. Fixed on master the same day.
(5) Auth messages: AuthContext's `notice`, shown by Header as a Note.
(6) Terms and Privacy are in `src/v2/legal/`.
(7) Not found: the address, hashed to eight characters, is a seed; the raw text is never shown.
(8) The visit events' names are a fixed list in the database: a new one needs a migration first.
**People are round (`src/v2/Person.jsx`, Aaron's pick, 2026-12-23).** An avatar is an emblem on a solid color, in a
circle; a piece's emblem is always bare and nothing else is round. Never loaded: drawn from the user id plus the `v`
number in their stored `avatar_url`, which changes on every "New avatar". So everyone already has one, the live
site's stored pictures are untouched, and nothing needs backfilling. "New avatar" still uploads an old-style picture
though nothing shows it now: it only has to write a new `v`. Its colors are a frozen copy
(`render/personInks.js`), so a palette change never changes anyone. Rejected the same day: today's in a circle,
mirrored blocks, tiles, letters, the emblem close up, and a square four-fold one.
**The account opens with your own work (`account/Work.jsx`):** the gallery's color bar and tiles over your pieces only,
four facts they add up to, the latest five. A piece opens in the gallery (`state.over`), closing comes back; deleting
one there stays in the gallery, or its Undo would go with the page. Nothing saved: the current piece, to save.
Nothing on order: the latest still on a tee. No badges, streaks or levels.
**The words (one pass over all of v2, 2026-12-23).** Piece (not design or artwork, except "your artwork" in the About
headline), shapes (not geometry), pick, make, wear. "We couldn’t ... Try again." for what failed on our side;
"Nothing was charged." for money. Curly apostrophes, no em dashes. A failed order reads "We’re looking into it": it is
ours to fix. Terms and Privacy still say "designs", and so do Stripe's page and the packing slip, which the live site
shares: change those when v2 launches.
**One page's CSS must not touch another (2026-12-24).** Every page's file stays loaded once fetched, and App.jsx
fetches them all 4s in, so an unscoped rule changes the page being looked at after a wait: account.css squashed the
not-found picture (Aaron's screenshot), and guide.css's `main > section` moved Home, Account and the artwork picker.
What two pages share belongs in v2.css; the rest is scoped to its page. `scripts/check-v2-spill.mjs` compares every
element's computed style on 13 pages, two widths, before and after the others arrive (seen to fail on the real bug).
Run it after any CSS change; about a minute, not in CI (needs a browser).
**The v2 test suite is `npm run test:v2` (`tests/`, 2026-12-23): about ten minutes, Chromium, WebKit and Firefox.**
It builds to `dist-test`, serves it on 5197 and runs `travel` (every page to every other), `leave` (going mid-action),
`broken` (each request failing or slow), `odd` (old, empty and hostile rows), `setups` (sizes, reduced motion, no
WebGL, no OffscreenCanvas, storage off/full/nonsense, offline, a deploy, two tabs), `keys` (Tab, names, focus),
`orders` (all 20 products, plain and with every option changed, against the recorded orders in `orders.json`, and through the
server's own `validatePrintJobs`) and `roam` (random presses; the seed it prints replays the visit). `-- quick`
and `-- <part of a name>` narrow it. Everything behind the site is a stand-in in `tests/site.mjs`, so a test may save,
delete and buy; only Printful's catalog is real, kept a day. After a deliberate change to what is ordered, read the difference, then `node tests/orders.mjs all --write`. Not in CI (needs browsers
and `.env.local`). What it found and why it matters later:
- `Making` reached for a canvas it does not draw under reduced motion: Home crashed for those visitors on a slow piece.
- A chunk aborted by LEAVING a page looks like a missing one, and `lazyWithReload`'s reload cancelled the visitor's own
  navigation (WebKit). It waits out a page that is being left now.
- `useSheet` (parts.jsx) owns a sheet's focus and Escape: a new one needs `data-opens` on its button, and
  `data-sheet-title` on its heading if it takes the place of what was there.
- `SavedPic` draws a piece whose thumbnail fails, on the first failure, so no card or picker tile is ever blank.
**Animate through `animate` in `motion.jsx`, never `el.animate` (2026-12-25).** WebKit never frees an element that left
the page with a Web Animation still on it (finished or not, any `fill`), nor a canvas inside it; `animate` cancels each
as its element goes. CSS animations and transitions are let go by themselves. A 2D canvas's pixels are in WebKit's GPU
process (`com.apple.WebKit.GPU.Development`): `footprint` on WebContent, and a WeakRef, both show nothing. GPU process
after 80-100 visits, before and after: one product 283 -> 82MB, all products 327 -> 175, gallery pieces 749 -> 175,
studio 287 -> 102. `tests/contexts.mjs` checks it.
**The product page never turns the photo for you (Aaron, 2026-12-23).** A change the current photo shows happens in
place; one it does not is said on the photo ("The back isn't in this photo. Show it") and the thumbnails that show it
are marked. What a photo shows is measured, not read from its name: `shows` in `instantMockupIndex.js` (a panel from
5% of the garment, a label from 0.8%), written by `scripts/calibrate-instant-mockup.mjs index` with no Printful tasks.
The one turn left is picking a second artwork for the hat's inside, whose photos do not exist until then.
**Artwork to pick and the size guide slide open under the row that asked (Aaron, 2026-12-28), as Print options does:**
`Grow follow` (parts.jsx) takes the page along. They used to replace the column, and on a phone the page jumped and the
picker was off screen. Its pictures arrive as the gallery's do (`Bars`, SavedPic.jsx): blank tiles that all filled at once felt odd.
**Twelve to a page, in place, under the gallery's color bar** (Aaron, same day: "Show more" was unusable with hundreds). All the
pieces are read at once from `gallery/pieces.js` as the photo lands (`readyWall`; 299 were 22 KB), so any page or color is instant.
A page's `scroll-padding` is stated in numbers: `html` is outside `V2Root` and has no variables.

**The studio's artwork is never small (Aaron, 2026-12-24: "there should never be a state where the artwork is
tiny").** Under 1280px wide, or in a window squarer than 6:5, it uses the phone's layout: the artwork fills the
window and the controls are a card on it, at the side from 760px up (`useOver` in `phone.js`, `.over` in
`studio.css`). `tests/window.mjs` drags every page from 1500 to 330 and fails if anything lies over anything else.

**On a phone, Home's artwork has the screen** (2026-12-24, Aaron: "pretty small compared to what we had before"):
edge to edge, its colors in a strip under it, then name and Generate; the layers come after. `.piece` always has
room for a two-line name, so Generate never moves between pieces.
**The crossbody bag's weave (744) banded** at every size but its own. Its flat views are softened in
`calibrate-instant-mockup.mjs` (`FINE_WEAVE`): the photo by under a pixel, and the half-size mid-tone map from much
flatter fabric, since THAT is where the wide ripples came from. Smoothing the photo as much made it plastic.
**A gallery piece comes apart (`src/v2/gallery/Apart.jsx`, 2026-12-24, Aaron's idea).** The layer blocks were
something to scroll past that did nothing. On a phone they rise over the picture when it is touched, and each one,
pressed, shows that layer alone in place of the piece, drawn at the picture's own square shape so it lies exactly
where it does in the piece. A tab in the corner is the lasting sign that they are there; the first two pieces opened
on a visit also show them for a moment. Beside the picture on a computer, the same blocks do the same. An opened
piece names its maker in words only: their round emblem next to the piece's own read as two of the same thing.
**Home's favorites are worn when pointed at (`src/v2/Favorite.jsx`, 2026-12-24).** The picture turns in blocks to a tee
in that piece, which is what pressing it does to the whole shop. Tees are made one at a time behind everything else
once the section is near, only where there is a pointer; phones make none.
