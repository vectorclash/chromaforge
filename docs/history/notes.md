# Project notes, July to December 2026

CLAUDE.md as it stood when v2 launched, kept whole and no longer updated. Not loaded into a session: search it by
heading. It explains why things are the way they are, with the measurements and what was tried and rejected.
**Everything about v1's pages (DisplayCanvas, MiniGenerator, TshirtPreview, HexagonLoader, the hero, skeletons, the glass
panels) describes code that is gone**: it is at the git tag `v1`. CLAUDE.md wins where the two disagree.

---

# Chromaforge — project context for Claude

This file is the portable handoff doc for this project. It's checked into git specifically
so that any Claude Code session — on any machine — has the architecture decisions and
current state without needing the original chat history. Keep it updated as work lands;
treat the bullet points below as living facts, not a changelog (prune/update rather than
appending forever).

## What this is

A generative art web app (live at **chromaforge.app**). Vite + React, static build,
deployed via GitHub Actions → rsync over SSH on every push to `master` (switched from
FTP 2026-07-10 after repeated multi-minute Hostinger FTP outages; key auth via the
`DEPLOY_SSH_KEY` repo secret, host key pinned in the workflow, public key managed in
hPanel's SSH Access page) (see
`.github/workflows/deploy.yml`, whose `upload.yml` does the rsync on up to three machines in turn:
some GitHub machines can't reach Hostinger, and retrying on the same one has never worked). UI language is "the artwork is the interface": the
generated piece fills the screen; controls live in a small frosted-glass panel that
floats on top. Designs are JSON, re-renderable via Canvas2D from that JSON alone.

**The goal in progress:** turn a saved design into printed merch (shirts/hoodies) via
Printful, with user accounts and a gallery. Stack: Supabase (Postgres + Auth + Storage),
Stripe (payment), Printful (fulfillment), Vite/React frontend (unchanged).

## Architecture decisions (the load-bearing ones)

### Renderer: seed-based, not pixel-based
The renderer is a pure deterministic function of `(seed, colors, settings, width,
height)` — NOT stored pixel/normalized coordinates. A tiny JSON `{ generatorVersion,
seed, colors, settings }` reconstructs the full artwork at any size/ratio. This was a
deliberate choice over "store the resolved composition": it enables **method-4
recompose-per-ratio** — screen and print are sibling compositions generated fresh from
the same seed, not the same layout reflowed. The print mockup the customer approves is
the actual print, generated the same deterministic way.

- `src/render/prng.js` — seeded PRNG (xmur3 + mulberry32: `makeRng`, `randomSeed`,
  `randomColorHex`). Every `Generate*` class in `src/components/Canvas/` takes an `rng`
  param and uses it instead of `Math.random()`/`tinycolor.random()`.
- `src/render/generateArtwork.js` / `src/render/renderArtwork.js` — pure, React-free
  generation/compositing, so the same code can eventually run server-side (Node/headless)
  for print resolution. `GENERATOR_VERSION` bumps when the algorithm changes in a way that
  alters output for a given seed. **It is currently 16** (per-bump history lives in the
  comment block directly above the constant in `generateArtwork.js` — read that, not this
  file, for what each bump changed).
- **What `generatorVersion` does and does NOT do** (clarified 2026-07-24 after a live bug —
  this was previously stated wrong in both this file and the code): `generateArtwork` takes
  no version parameter and **never branches on one**. No code path anywhere renders a
  previous generator version. A stored design is only `{ seed, colors, settings }`, always
  regenerated with whatever code is in the bundle. So a bump changes how *every existing
  design* renders, immediately — a stored `generatorVersion` records what a design was
  SAVED under, it is not a rendering instruction, and phrases like "old designs keep
  rendering the old way until re-saved" (which appear in older notes below) are false.
  Its one real consumer is render-service's mismatch check, whose actual job is catching a
  **stale render-service deploy**. Consequently any stored row adopted back into the live
  pipeline must be re-stamped via `compactDesign.js`'s `withCurrentGeneratorVersion` — see
  the merch-pipeline section for the checkout bug that rule fixed.
- **Print rendering must be server-side**, not client-side: iOS Safari caps canvas area
  around 16.7 Mpx, and 150 DPI print (4200×5400 = 22.7 Mpx) exceeds that. Desktop Chrome
  handles it fine (proven up to 300 DPI), but mobile can't — this is why a render service
  is still needed before the print pipeline is real.
- **Studio generation settings (geometry sliders), 2026-07-02**: the design JSON's
  `settings` field is now real — `{ settings: { geometry: { chance, pointsMin, pointsMax,
  coherence, size } } }` (`size` added 2026-07-04, see below), edited via a new "Geometry"
  tab in the studio settings panel (chance slider, dual min/max points slider, coherence
  slider, size slider; moving one live-regenerates the *current seed* with the new
  settings after a 350ms debounce). `src/render/designSettings.js`
  owns the defaults/normalization (it's a separate module because the `Generate*` classes
  need it and generateArtwork imports those — circular otherwise). Key invariants:
  **defaults are byte-identical to the pre-settings generator** (chance 0.4 ≡ the old
  `rng() >= 0.6`; points 3–12 ≡ the old `3 + round(rng()*9)`; coherence 0 skips every new
  code path — verified against a bundle of the pre-change committed code, 900 config
  comparisons), which is why `GENERATOR_VERSION` did not bump for this change (it was 3 at
  the time — it is 7 now) and old designs were untouched;
  `settings` is only persisted when non-default (`compactSettings`); settings are part of a
  design's *identity* like seed/colors (`isSameDesign` compares them — a slider tweak on a
  saved design correctly reads as unsaved); and settings-dependent rng() consumption is
  size-independent, so the cross-size determinism guarantee below still holds (verified at
  5 sizes incl. print). Coherence semantics: 0 = today's chaos (unbounded size, arbitrary
  triangles), 1 = a "vector equilibrium" chord web (`latticeCells()`, reworked 2026-07-04
  — see below; deliberately NOT sliced by `getCountScale` — a thumbnail must show the same
  complete polygon as the print) sized to fit with 12.5% clearance off the short dimension;
  between, size lerps and chaotic triangles trade off against filled cells. The chance draw always
  consumes exactly one rng() regardless of the setting so downstream layers stay aligned.
- **A design STATES whether it has the geometry layer; `chance` is odds and is never stored
  (2026-08-26, Aaron: odds should never have been part of a design's DNA).** A finished design
  either has the layer or it does not — the coin was flipped once, at generate time — so
  `generateArtwork` persists **`settings.geometry.present: true|false`** and a stated presence
  overrides the draw entirely (the draw is still taken, so the shared sequence never moves).
  `chance` now means exactly one thing everywhere: a probability, live in the studio, never
  written to storage. Neither field has a second reading. The studio default is **0.9**
  (`STUDIO_DEFAULT_GEOMETRY_CHANCE`, 0.4 → 0.7 → 0.9 on 2026-09-17) and is free to move — it
  cannot reach anything already made. Deliberately not 1: an occasional design with no
  geometry is part of the range, and pinning it would make the slider's top end
  indistinguishable from "always". Eight things worth not re-deriving:
  (1) **A stored design contains no geometry DATA to point at** — a row is only
  `{ generatorVersion, seed, colors, settings }`, and `geometryConfig` (megabytes when
  resolved) is regenerated from the seed every render. So the fact has to be written down as a
  flag; there is nothing whose mere existence could carry it. An interim version encoded it as
  `chance: 1|0`, which renders identically on any bundle and made the first backfill deployable
  with no ordering — but a field named for odds holding a fact is the same improper structure
  wearing a hat, and it confused its own author on sight. Don't reintroduce it.
  (2) **`getGeometrySettings` whitelists keys instead of spreading, and that is load-bearing.**
  Its result becomes DisplayCanvas's slider state, which is the input to the NEXT generate — so
  a spread carried `present` out of a loaded design into the panel, and every Generate after it
  inherited that design's geometry instead of flipping its own coin. Caught in a real browser,
  invisible to the build, to `check-render-regression.mjs` and to any unit test of the render
  path. It also drops the stray legacy `frontOnly` key some old rows still carry.
  (3) **The probability is generation CONTEXT** — `config.geometryChance`, never persisted,
  ignored by `isSameDesign`. `getGenerationSettings(config)` carries it forward for
  "generate more like this" (the mini-generator's Generate, the localStorage prefs mirror):
  a design's DNA plus the user's odds, never the design's own presence.
  **`DisplayCanvas.buildConfig` stamps the live slider value over whatever generateArtwork
  returned**, because when REPRODUCING a stored design the chance that went in was that
  design's own resolved value, not the user's odds. Without the stamp it rode out through the
  prefs mirror and came back as a remembered preference of "always" — also caught in a browser.
  (4) **A legacy `chance` of exactly 1 or 0 IS read as a statement**, by `getGeometryPresence`.
  Those values could only ever have meant "has geometry" / "has none" (threshold 0, the draw
  always passes / threshold 1, never), so reading them as facts renders identically — but it
  makes every such row immune to an rng shift immediately, and it lets `isSameDesign` match a
  legacy row against its own regenerated form. Without that, the artwork picker's dedup
  (`ProductPage`'s `isSameDesign(currentDesign, design.data)`) would see them as two different
  designs and re-break the "one design showing as two" fix. Anything strictly between stays
  real odds and falls through to the coin, since nothing is recoverable from a probability.
  (5) **`LEGACY_GEOMETRY_CHANCE` (0.4) is a compatibility constant, not a tunable**: the
  meaning of an absent chance on a blob that states nothing. Changing it re-rolls the coin for
  every such blob. Share links carry only a row id (no embedded design), so the only blobs that
  could reach it are `order_items.design_data` audit copies, which are never rendered.
  (6) **The backfill has an ordering requirement the rest of this does not.**
  `scripts/backfill-geometry-presence.mjs` converts every row to `present` and REMOVES
  `chance` — so it must run only **after the new frontend is live**, or the deployed bundle
  falls back to the 0.4 coin and re-rolls those designs on the live gallery. Until it runs,
  rows keep `chance: 1|0`, which the new code reads correctly as a statement of fact. Dry run:
  86 rows to rewrite (83 with geometry, 3 without), each verified to generate an identical
  composition at three sizes. Idempotent and re-runnable; saves the previous `data` of every
  touched row to a gitignored rollback file.
  (7) **Deploy render-service BEFORE the frontend** — it ignores an unknown field, so a browser
  sending `present` (and no odds) against an old Fly bundle would re-flip the coin and print a
  garment the mockup never showed. Same hazard as `density`, `mirrorX`, `legSymmetry` and
  `hatWrap`. No `GENERATOR_VERSION` bump and no thumbnail backfill: composition is unchanged.
  (8) **The 3D flight reads `chance` as a probability** (the share of plates carrying geometry),
  which is unambiguous -- it is fed live slider state via `buildThreeDDesign`, and a stored
  design has no chance at all, so a future 3D replay falls back to the legacy value rather than
  reading a fact as odds.
  Verified: `check-render-regression.mjs` — 86 stored designs × 3 sizes, 0 changed, 0 geometry
  lost or gained. A stated presence survives 5 sizes including the shorts sheet and overrides
  any odds handed alongside it; legacy blobs (absent, and explicit `chance: 1`) still resolve
  exactly as before. **And the property this whole change exists for, measured:** simulating one
  extra `rng()` draw upstream of the geometry coin flips the layer on **22 of the 31** rows that
  originally stored odds, and on **0 of all 86** as they stand today — i.e. the 2026-08-02
  incident can no longer take a saved design's geometry away. Also verified at the seams the
  render check cannot see: a saved row compares equal to the design it came from (the Saved
  button / duplicate-row guard), a legacy row compares equal to its regenerated form (the
  picker's dedup), and `withCurrentGeneratorVersion` keeps the statement intact through
  checkout adoption.
  Settings ride through every regeneration path: compactDesign (both the JS and the Deno
  `_shared/compactDesign.ts` mirror), StudioContext's renderDesignBlob (mockups/thumbnails),
  share links, gallery loads, `render-print-file` → render-service. Deployed everywhere:
  both Edge Functions and the Fly.io render-service (`flyctl deploy` run from the repo
  root — **not** `render-service/`, since the Dockerfile's build context is the repo root;
  see its own header comment).
  **Real bug found and fixed same day, via user report**: full coherence rendered with an
  obvious, unwanted pinwheel/spiral rather than the clean faceted look the feature
  describes. Took real debugging to pin down, not a one-line fix — two genuinely separate,
  pre-existing bugs (both predating this feature, in the original chaotic-mode code) were
  found and fixed along the way but turned out NOT to be the primary cause: (1) `buildShape`'s
  3+-color branch did `shape.colors = this.colors` — a bare reference, not a copy — so
  every shape in a design silently shared, and retroactively mutated, the exact same color
  array (confirmed live: dumped colors from 66 lattice cells, all byte-identical, all the
  same object); (2) `shuffleColors` mutated that shared array in place on every call, so
  colors drifted cumulatively across a design's shapes rather than each being an
  independent perturbation of the true original palette — invisible noise for randomly
  positioned chaotic shapes, but for the first time visible once shapes had a spatial
  order (the lattice) to correlate with. Both real, both fixed (`.slice()` copy;
  `shuffleColors` now pure, spinning fresh from the untouched palette every call) — but the
  spiral persisted after fixing both, proving neither was the actual cause. The root cause
  was a diagonal-choice bias in the then-current disjoint ring-band tessellation (any
  single consistent 2-triangle quad split rotates in lockstep with the ring's own angular
  step — a real geometric windmill), fixed at the time by fanning each quad from its own
  centroid. **That whole disjoint tessellation has since been replaced (2026-07-04, user
  request)**: it fully tiled the polygon but read as a faceted gemstone; the user wanted
  the classic vector-equilibrium look (nested rings with every vertex chord-connected
  across the whole figure). `latticeCells()` now emits overlapping long-chord cells —
  per-ring star triangles (k, k+skip, k+2*skip) for every skip up to floor((V-1)/2) (the
  bound excludes even-V's degenerate zero-area V/2 cells), plus symmetric splay triangles
  (outer k, inner k±j) between every ring PAIR — blended by GeometricShape's `hard-light`
  compositing (overlap is the look, not a bug; the windmill can't recur since no cell is a
  split quad). Draw order is deterministic (user-approved final form): outer-ring-reaching
  cells first (behind), center-connecting cells last (on top) — the shuffle only picks
  WHICH cells survive a partial fill; sort keys are quantized to integer ring indices, not
  raw radii, because pointsArray's pixel rounding varies with canvas size and raw-radius
  ties could order same-ring cells differently across sizes, desyncing per-cell colors
  between mockup and print (verified: per-cell colors byte-identical across 5 sizes). Full coherence also raises min ring depth 2→3 (depth 2 has only one ring
  pair to splay and rendered washed-out; still one rng() draw). Structure was matched to
  the user's reference image via a wireframe scratch harness (several candidate cell
  families compared) and verified on real full-pipeline renders at 6/8/12 vertices, full
  and half coherence; coherence-0 output re-verified byte-identical (PNG hashes) against a
  build of the pre-change committed code, and full-coherence structure re-verified
  identical across 5 sizes incl. print. As with the earlier tessellation change, **any
  existing design with a non-zero coherence setting renders its geometry layer differently
  now** — same nothing-live-yet-so-accepted tradeoff as the ratio-aware (`v3`) change
  below; coherence-0 designs (all of them, until the sliders ship) are untouched.
  **`size` setting added (2026-07-04, user request)**: a new `geometry.size` slider (0–1,
  default 0.5) controls the coherent polygon's radius — 0.15×`getSizeScale` (fairly small)
  to 0.6×`getSizeScale` (bleeds ~20% of the short dimension's half past the canvas edge,
  deliberately allowed — the old behaviour was a hard "always fits with 12.5% margin"
  containment rule the user explicitly wanted relaxed at the high end). The clever bit
  requiring no extra interpolation logic: `shapeSize` was already
  `chaoticSize + (coherentSize - chaoticSize) * coherence`, so swapping the old fixed
  `0.375` factor inside `coherentSize` for `0.15 + size * 0.45` means the *existing*
  coherence lerp automatically gates `size`'s influence — at coherence 0 the size term's
  coefficient is exactly 0 regardless of `size`'s value (verified: identical shape points
  across size 0/0.5/1 at coherence 0), and influence grows smoothly as coherence rises,
  which is exactly the "the higher the coherence, the more accurate/controllable" behavior
  asked for, with zero new branching. Default 0.5 reproduces the prior fixed-0.375 factor
  exactly, so absent-`size` designs (everything saved before this) are byte-identical
  (re-verified: same 3-seed PNG hashes as the lattice-rework verification above).
  **`density` setting added (2026-07-24, Aaron's request)**: `geometry.density` (0–1, default
  1, slider min 0.1) is what fraction of the generated chaotic triangles actually get drawn.
  It exists because of a useful accident: pre-v7, `keepCount` was sliced by
  `getCountScale(width, height)`, so small placements (a 3000×1800 t-shirt sleeve,
  countScale 0.807) silently dropped ~19% of the shapes — and that sparser version reads
  dramatically brighter and more vivid, because the dropped shapes are large translucent
  ones that blend everything beneath them darker. The v7 fix correctly removed that
  (density must never vary by resolution or a mockup lies about the print) and in doing so
  removed the only way to get the look. This setting brings it back as a deliberate,
  **size-independent** choice, so it cannot reintroduce the v7 divergence — verified
  structurally (not just visually) by inspecting `geometryConfig.shapes.length` directly:
  identical counts at 320×320 / 3000×1800 / 4200×5400 / 6000×6000 for every density tried.
  Density 0.8 keeps 25 of seed `1vsx8atp`'s 31 shapes — exactly what the old sleeve slice
  kept (`round(31 × 0.807)`), i.e. it reproduces that look on every panel. Composes with
  coherence via `min()` (coherence still wins, reaching 0 survivors at 1; density can only
  ever remove more, never add back). **No `GENERATOR_VERSION` bump**: `buildShape()` already
  runs `shapeNum` times unconditionally, so rng() consumption is untouched and default 1 is
  byte-identical — verified 25/25 PNG-hash matches against the pre-change bundle across 5
  real saved designs (chaotic/auto-palette, mid-coherence hexagon lattices, custom palettes,
  a reduced-`chance` case) × 5 sizes. **Deploy order matters**: render-service must ship
  BEFORE the frontend. It ignores an unknown setting and renders at full density, so a
  frontend that can send `density` while Fly still runs the old bundle means the mockup
  shows sparse and the print comes back dense — the exact mockup/print divergence v7 fixed,
  and with no `generatorVersion` change there is no mismatch check to catch it.
- **`spread` — how big the CHAOTIC shapes are, and the studio default is 0.7 (2026-09-17,
  Aaron: "the average geometry size fills the artwork and smaller geometric shapes are much
  more rare", then "it can definitely go much larger").** `settings.geometry.spread` (0–1, DNA
  default 0.5 ≡ the original generator, studio default `STUDIO_DEFAULT_GEOMETRY_SPREAD` 0.7).
  The old formula was `150/2160 + rng()/3` — **uniform**, so the bottom of the range was
  exactly as likely as the top and a design that drew low rendered as a small cluster marooned
  mid-canvas. The slider's upper half both SKEWS that draw and raises its CEILING.
  Surfaced as a **Spread** row directly under Size in the Geometry tab.
  Seven things worth not re-deriving:
  (1) **Skew and ceiling are two separate terms on the upper half, and it needs both.**
  `chaoticSizeDraw = rng() ** k` with k piecewise-linear about 0.5 (exactly 1 there; 3 at 0,
  0.3 at 1) is the SKEW: a concave exponent pushes a uniform variate toward the top of its
  range, so the mean rises AND the low tail empties, where a plain multiplier would have made
  giants and dwarves equally more likely. The amplitude term (`SPREAD_MAX_GAIN`, 1x at 0.5 to
  **3x** at 1) is the CEILING. Skew alone was shipped first and was wrong: it can only
  redistribute designs inside the ORIGINAL range, so the biggest design stayed exactly as big
  as it had always been — and the top half of the slider is where Aaron actually lives ("I
  constantly change the settings to make the geometry go as large as it can").
  (1b) **The amplitude knee is at 0.5, the DNA default and byte-identity point, NOT at the
  studio default.** Tying a generator constant to a number this file documents as free to move
  would mean retuning the studio default silently reshaped the whole curve.
  (2) **It is a NEW key rather than an extension of `size`, and that is a correctness
  requirement.** `size` governs only the coherent lattice and is inert at coherence 0 (its row
  shows "—" there), so widening it to cover chaotic shapes was the tempting one-slider fix —
  but `size` is already stored on gallery designs, and any row carrying a non-default value at
  less than full coherence would have been re-rendered. A key that did not exist until now
  cannot appear in any stored row, so **every existing design is byte-identical BY
  CONSTRUCTION**, not by measurement. That mattered doubly here because this session had no
  Supabase credentials and no egress to the live site, so `check-render-regression.mjs` could
  not be run at all — see (7).
  (3) **No `GENERATOR_VERSION` bump.** Exactly the same single `rng()` draw in the same
  position (the skew is arithmetic on the value), so no downstream layer moves, and
  `Math.pow(u, 1)` returns `u` exactly — verified over 200,000 samples — so spread 0.5 is
  byte-identical rather than merely close. The amplitude term multiplies by exactly 1 there,
  which is also exact. Measured: **259 render-hash comparisons** (8 seeds ×
  3 palettes × every settings shape a stored design can have — absent, `present` true/false,
  legacy `chance`, and old-key combinations — at 320², 2000², 3840×2160 and the 3150×5550
  t-shirt printfile) **0 changed**. Also size-independent, like `density`, so it cannot
  reintroduce the v7 mockup/print divergence.
  (3b) **The byte-identity harness was verified to FAIL first**, by feeding a non-default
  `spread` the baseline bundle does not know about: **71 of 72** renders differ. That run is
  also a literal demonstration of the deploy hazard in (6).
  (4) **The numbers, measured over 600 seeds at 3840×2160** — per-design median shape extent as
  a fraction of the canvas short edge. Original generator (spread 0.5): p10 0.41, p50 **0.94**,
  p90 1.81, with **18.5%** of designs having a typical shape covering less than half the short
  edge. At the 0.7 default: p10 0.72, p50 **1.69**, p90 3.11, **3.8%** small. At the 1.0
  ceiling: p10 2.02, p50 **3.55**, p90 5.42, **0%** small.
  (4b) **The default was re-picked against the new curve rather than left to drift up with
  it.** 0.85 was chosen when the top end only skewed; once the ceiling rose, that same number
  meant something much bigger (p50 2.47) and the rendered sheets had gone flat — a handful of
  enormous translucent wedges reading as colour blocks rather than facets, which is the failure
  `scale.js` already warns about. 0.7 lands on exactly the figure the original request was
  measured by (3.8% small) while still reading as geometry; **~0.6 reproduces the 0.85-under-
  the-old-curve look** if it is ever wanted back.
  (4c) **The very top IS deliberately extreme** — at 1.0 a single wedge can cover the frame and
  the layer reads as a wash rather than a figure. That is the same bargain `size`'s own raised
  ceiling struck ("a dramatic overflow, most of the polygon well past the canvas edge"), and it
  is what was asked for; it is the top of a slider, not a default.
  (5) **`sanitizeGeometry` falls back to the STUDIO default for this key, not the resolution
  one** — the same exception `chance` already carries, plus one specific to a new key: a
  returning visitor's `cf-studio:design` entry was written before `spread` existed, so an absent
  value means "never chose one". Falling back to 0.5 there would pin every existing browser to
  the old small-shape look permanently, which is the one outcome this change exists to prevent.
  (6) **Deploy render-service BEFORE the frontend.** It ignores an unknown setting and would
  render at the old distribution while the mockup showed the new one — and with no version bump
  there is no mismatch check to catch it. Same hazard as `density`, `mirrorX`, `legSymmetry`,
  `hatWrap` and `starsOnTop`. No thumbnail backfill (no stored design changes) and no Printful
  payload change.
  (7) **`check-render-regression.mjs` has now been RUN and passes** — 101 stored designs x 3
  sizes, 0 changed, 0 geometry lost or gained (2026-09-16, from a checkout with real
  credentials; the session that originally wrote this change had no `.env.local` and could not
  reach Supabase, and this note used to say so). The committed `render-service/generated/
  render-lib.js` was also confirmed byte-identical to a real `npm run build`, i.e. a genuine
  build rather than a hand-edited bundle — worth checking on any branch written somewhere the
  build could not run.
  (8) **It makes the Geometry tab scroll at 320x568 for the first time.** Measured on the real
  built panel, the new row takes the scroller 357px to **418px** against 358px of height, hiding
  **60px**; at 360px and up it still fits exactly, and horizontal overflow is 0 at every width.
  Reachable by scrolling and consistent with the Color tab, which already crosses that line at
  320 — but this is the second tab to do so, and panel HEIGHT is the scarce axis on this panel
  (see the `starsOnTop` row's note on why the sliders shrink rather than stack).

- **The lattice model's styles build ONE figure on every product (2026-11-20, Aaron: "the new
  geometry modes absolutely have to structure themselves in the same way across all sizes as we
  have the lattice mode tuned to be").** Every decision -- which cells or centres exist, where
  cluster seeds land, how many shapes, where Golden's eye sits -- is made in units of the frame's
  short edge around the centre (`STYLE_DOMAIN` 2.5, `STYLE_CORE` 0.75 in GenerateGeometricShape),
  never from the canvas's width and height, so each product only CROPS the same figure. Mosaic,
  Flower and Golden shipped for an hour listing only the cells inside each canvas, so a design laid
  out a different figure on every product (his Mosaic: 3% of the studio's central shapes on the tee
  front, some products with none). `check-render-density.mjs` now asserts it on every real
  printfile (verified to fail on that code). Any new style must pass it.
  **At full Symmetry, Mosaic and Flower reach the edges (2026-11-21, Aaron: the figure "gets a lot
  smaller and never covers the full artwork").** Every symmetric cluster used to start within
  ~0.35 short edges of the centre, so at Symmetry 1 the figure reached 43% (Mosaic) and 60%
  (Flower) of the 16:9 half-diagonal, against ~95-100% at Symmetry 0. Now only the FIRST symmetric
  cluster is held to the centre; later ones start anywhere out to `STYLE_RING` (1 short edge) and
  their six turns land as a ring there: 0.94 / 1.01. No draw count moved, Symmetry-0 output is
  identical, and no stored design changed (the saved Mosaic/Flower rows are all at Symmetry 0).
  Lattice and Golden already covered the frame at full Symmetry and were left alone.
  **Mosaic and Flower grow an OUTER RING from Symmetry 0.5 up (2026-11-26, Aaron, after a bigger-figure
  change was reverted for wrecking his saved Mosaics: "I like the way the geometry looks... could
  we just add more shapes around the outside at full symmetry").** Extra six-fold clusters of
  3 cells in the annulus from the figure's body (the radius holding 75% of its cells, capped at
  0.45 short edges, so wide products still see it) out to 1.3 short edges, drawn BEHIND the
  figure, filling up to the figure's own fill rate at Symmetry 1. Its draws come after every
  existing lattice-stream draw, so the figure itself never moves. Gated on the NEW key
  `settings.geometry.outerRing`: DNA default false, so every stored design is byte-identical by
  construction (verified: 528 configs vs master, 0 differ); studio default true
  (`STUDIO_DEFAULT_GEOMETRY_OUTER_RING`, tested for `undefined` like starsOnTop), so new work has
  it. No UI. `check-render-density.mjs` checks it builds one figure on every product.
  Flower got it the same day (Aaron): the same annulus over its lattice CENTRES, each chosen
  centre drawing its six petals, skipping any petal the figure already drew. One `growRing`
  serves both styles (it takes the lattice's `neighbours` and `turn`); Mosaic's ring is
  byte-identical through that refactor.
  **Deploy render-service BEFORE the frontend** (it ignores an unknown key and would print
  without the ring). No version bump, no thumbnail backfill.
  **Flower is the original plus a mandala that grows in with Symmetry (2026-12-01, Aaron: Flower
  "rarely seems to create a composition that I actually want to save"; after a day of rounds:
  "I can't imagine we can get it any better than this now").** `buildBloom` in
  GenerateGeometricShape.js, gated on the new key `settings.geometry.bloom` (DNA default false,
  studio default true, tested for `undefined` like outerRing), so every stored Flower is
  byte-identical by construction. It runs the original `buildFlower` FIRST, thinned through Shapes
  by (1 - Symmetry), so **at Symmetry 0 Flower is the original seed for seed** (verified 120/120
  geometry configs). On top, from nothing at 0 to all of it at 1: a body of petals (a petal is a
  lattice EDGE) grown from the centre, copied through six-fold turns AND mirrors, a half-size bloom
  in its heart, and the outer ring from 0.5 (91% of the outer band at Symmetry 1, against 93% for
  the original's ring). Each copy's hue drifts up to `BLOOM_COLOUR_DRIFT` (90) from its petal's
  colours, keyed by lattice position rather than the rng, so no shape moves with it. Every
  distance test is in lattice units derived from Scale alone, never via pixels: a round trip
  through `short / R` rounded differently per canvas size and `check-render-density.mjs` (which
  now covers bloom at five Symmetry values) caught mockup/print count mismatches.
  **Rejected that day, don't re-propose:** vines (petals chained tip to tip) in every form ("the
  entire concept of vines just doesn't work"); a compact asymmetric clump at low Symmetry; the
  mandala alone at every Symmetry ("fully symmetrical at any symmetry setting just doesn't make
  sense"); copies sharing one colour set ("too uniform and boring"); fully independent colours
  (the mandala dissolves); the original's rosettes thinned around a shrunken core. Every round is
  on https://claude.ai/artifact/3b31fqzqbdq7tkNx16ShgV. At default settings Flower still covers
  ~56% of the frame (Mosaic ~29%); accepted, since he preferred the original's density.
  Render-service went first (release 45); no version bump, no thumbnail backfill.
  **The Style selector's "Random" is not a style** (`resolveGeometryStyle` in designSettings.js,
  2026-11-20): `generateArtwork` and `createTunnelScene` swap it for one of `GEOMETRY_STYLES`,
  drawn from the design's own `${seed}-style` stream, before anything reads the settings, so no
  shared rng() draw moves and every generated (and saved) design states a concrete style. Like
  `chance` it only lives in the panel and the remembered prefs. `designPanelState` compares a
  loaded design against what Random gives ITS seed, so a design Random made still reads as the
  visitor's own. Adding a style to `GEOMETRY_STYLES` re-deals Random's pick per seed, which
  reaches nothing stored.
- **The studio starts with **Stars in front** ON — `STUDIO_DEFAULT_GEOMETRY_STARS_ON_TOP`
  (2026-09-17, Aaron, immediately after the Spread default above: "any large geometry should
  have the stars in front setting on").** It is the direct consequence of that default rather
  than an independent taste call: at spread 0.7 a typical fresh design's shapes span well over a
  whole short edge, which is precisely the case the toggle was added for in 2026-08 ("a large or
  high-coherence figure covers most of the canvas, so the stars underneath are lost entirely").
  Raising Spread without this would have buried the star field on most new work — the opposite
  of what v10's whole contrast rework existed to achieve.
  Three things worth not re-deriving:
  (1) **It is a STUDIO default, NOT a change to `DEFAULT_GEOMETRY_SETTINGS.starsOnTop`, and that
  is a correctness requirement.** `starsOnTop` is part of a design's IDENTITY — persisted,
  compared by `isSameDesign` — so an absent key on a stored row resolves through the DNA default,
  and flipping THAT would re-composite every design already in the gallery. A studio default
  cannot reach anything already made, which is the same property that makes `chance` and `spread`
  free to move. Verified both directions: the stored-design resolver still returns `false` for an
  absent key, an explicit `true` still returns `true`, and `check-render-regression.mjs` passes
  on all 101 rows with 0 changed.
  (2) **Never test this key for falsiness — only for `undefined`.** Once the studio default is
  true, `geometry.starsOnTop === true` (which is what `sanitizeGeometry` used to do) collapses
  "written before this defaulted on" and "deliberately switched off" into the same value, so the
  toggle could never be turned off across a reload. Both `getStudioGeometrySettings` and
  `sanitizeGeometry` now distinguish the two. Verified in a real browser: a fresh session shows
  it on, clicking it off survives a reload, and a `cf-studio:design` entry written before the key
  existed comes back on.
  (3) **Deliberately not DERIVED from the live Spread value at generate time**, which is the
  tempting version. The panel's settings are the input to the NEXT generate, so a toggle that
  moved itself would both surprise the user and make the studio's state depend on its own output
  — the same hazard `getGeometrySettings`'s whitelist exists to prevent. It is an ordinary
  default that one click undoes.
  Note `getGenerationSettings` ("generate more like this") still takes `starsOnTop` from the
  design being looked at, not from the studio default — correct, since it also takes that
  design's `spread`, so a gallery row with small shapes keeps its stars behind them as a
  matching pair.

- **The Geometry tab's three size/amount sliders each relate to `coherence` DIFFERENTLY, and
  Density's readout was lying about it (2026-09-17, Aaron: "density seems to do nothing unless
  coherence is very very low").** He was right, and the number is exact:
  `GenerateGeometricShape` keeps `min(round(n * density), round(n * (1 - coherence)))` chaotic
  shapes, so **the density term stops being the binding one at `density >= 1 - coherence`** —
  density 0.9 is inert above coherence 0.10, 0.8 above 0.20. Verified against a real
  coherence x density grid: the formula reproduces all **70** cells exactly.
  The three relationships, measured end-to-end on the slider (median shape span, 40 seeds):
  **Size** fades IN with coherence (0% effect at coherence 0, +1101% at 1); **Spread** fades OUT
  (+603% at 0, 0% at 1) — exact mirrors, continuous, and each already dashes at the end where it
  truly dies; **Density** is neither, dying at a CLIFF whose position moves with its own value.
  That is why it felt arbitrary where the other two merely feel entangled.
  **The readout now shows `min(density, 1 - coherence)` — the fraction actually KEPT, not the
  slider's own value** — dashing only at coherence 1, where no chaotic shape survives at all.
  Two wrong versions were written first and both are worth not repeating:
  (1) `coherence >= 1`, copied from Size and Spread, is what caused the complaint — it showed a
  live percentage for an already-inert control across most of the range.
  (2) `density >= 1 - coherence` looks like the obvious fix and is wrong TWICE: it dashes at the
  **default state** (coherence 0, density 1), where the control is perfectly live and merely
  happens to be removing nothing; and it treats a dead ZONE as a dead CONTROL — at coherence 0.5
  the top half of the slider does nothing while the bottom half still works, so a dash claims it
  is finished when it is not. Caught by checking the predicate against the default before
  trusting it, not by looking at the panel.
  Showing `min()` fixes both: 100% at the default, it responds the moment density becomes the
  binding term, and through a dead zone it simply holds still — which IS the honest answer and
  shows where the live range starts instead of hiding it. Verified against real generator output
  across **210** coherence x density combinations: the readout tracks the shapes actually drawn
  everywhere, holds at 50% through density 1.0 -> 0.5 at coherence 0.5 (11 of 22 kept throughout),
  then falls with it.
  **READOUT ONLY.** The `min()` composition is deliberate ("coherence still wins; density can
  only ever remove more, never add back") and is what every stored design was rendered under, so
  changing it would rewrite saved artwork. No render path is touched: panel geometry is
  byte-identical at all five phone viewports, and `check-render-regression.mjs` passes on 101
  designs with 0 changed.
  Panel cost, measured on the real build at 320/360/375/390/430/1280: the Geometry tab's content
  grows **357px → 418px**, and it now scrolls at **320×568 only** (60px hidden, reachable). At
  360 and up nothing scrolls, the panel fits the viewport at every width, and horizontal
  overflow is 0 everywhere.
- **`starsOnTop` — the star/geometry layer-order setting (2026-08-18, Aaron: geometric
  artworks rarely show the stars).** `settings.geometry.starsOnTop` (boolean, default false)
  swaps the star and geometry layers' compositing order in `renderArtwork`. Default order is
  background → radial field → stars → geometry → overlay; on, the middle pair swaps and the
  overlay still sits on top. Surfaced as a **Stars in front** toggle at the end of the studio's
  Geometry tab, deliberately with **no `settings-label-note`** (it carried "over the geometry
  layer" until it was measured): in this tab the note slot is a value readout — 40%, 3–12, 0%,
  100% — not prose the way the Video tab uses it, and the toggle already is the value. It was
  also the longest label in the panel and the only row to wrap where a comparable one doesn't,
  going to two lines at a 360px viewport (234px against a 300px scroller) while Video's longest
  note, "Speed Ramp ease in and out each loop", fits at 222px. Bare it is 116px and fits at
  every width down to 320px, where four other Geometry rows already wrap. The aria-label spells
  out the referent for screen readers.
  (**Fixed 2026-08-21**, having been found while measuring the above: at 320px the
  `settings-range` sliders overflowed this tab's scroller horizontally by 23px — the sliders,
  measured, not any label. They were `flex-shrink: 0` at a fixed 190px, leaving 50px of a
  240px field for a label whose longest word, "Coherence", measures 82.6px; the worst row
  overhung its own field by 32.6px. They now shrink against a 130px floor that binds on
  nothing in the panel today, with an 8px `gap` keeping a shrunk slider off its label.
  **Shrinking rather than stacking the rows, because panel HEIGHT is the scarce axis here** —
  the 2D Video tab already needs 584px against an iPhone's ~636px, so five sliders on their
  own lines would spend the constrained axis to fix the roomy one. Verified by dumping every
  element's geometry across 6 widths × all 3 tabs: **nothing moves at all at 390px and up**,
  scroll heights are identical everywhere, and only the Geometry tab at 360/320 changes.
  Aaron separately reported the thumb's shadow cut off on the right — a **different bug with
  a different cause**, also fixed. The thumb's drop shadow and its 1.15x hover scale overhang
  the input by ~9px, and every control in the panel sits flush against the scroller's content
  edge, so that ink had to paint into the scroller's own `padding-inline` — where it is at
  the mercy of whatever the engine clips at. **It is now reserved inside the CONTENT box
  instead** (`padding-right: 10px` on `.settings-field`), which is immune to that question:
  the shadow finishes ~1px short of where content ends, so nothing overhangs for any ancestor
  to cut. Costs every control 10px of width, uniformly — on the row, not the sliders alone,
  which would misalign them against the toggles and selects.
  **The 10px does not cost mobile anything, measured on real phone viewports** (320x568 /
  360x640 / 375x635 / 390x664 / 430x741, all three tabs): the panel still fits the viewport
  at every size, horizontal overflow is 0 everywhere, and sliders keep their full 190px on
  iPhone 15 and Pro Max. The only cost lands where slack already existed — the Video tab
  already scrolled on the three smallest phones (the panel caps at `100dvh - 32px` by
  design), and the hidden amount grows 7px at 320 and 360 from one extra wrapped label line.
  **Diagnosis, which took several wrong turns worth not repeating:**
  (1) It is **asymmetric — right side only** (Aaron: not cut on the left), and **immune to the
  scroller's padding**: raising it 10 → 16 → 26px changed nothing for him. Together those say
  the clip on the scrollbar side sits at the CONTENT edge while the left still clips at the
  padding edge, so padding was simply the wrong lever.
  (2) **None of it reproduces in Playwright's WebKit**, which clips correctly at the padding
  box and reports scrollbar width 0 — so a headless WebKit is not a stand-in for Safari here,
  and the only decisive evidence came from Aaron's own browser.
  (3) **The input does not clip its own thumb**: a thumb at max renders byte-identically to
  the same thumb mid-track, both engines. The clip was always an ancestor.
  (4) **A transform does not let the thumb escape an ancestor clip** — rest and 1.15x clip at
  the identical pixel. Hover looks whole for an unrelated reason: a 1.15x shadow is still
  strong where a resting one has faded to nothing (darkness 29 vs 11), so the same cut reads
  as a hard edge on one and is invisible on the other.
  (5) **Diffing "clip edge near" against "clip edge far" cannot see a clip both captures
  share**, which is why the first few measurements came back clean. The control that works is
  the same thumb mid-track, where nothing can clip it.
  (6) A real WebKit finding, true but NOT his bug: a classic (non-overlay) scrollbar is laid
  over the RIGHTMOST ~15px of the scroller's padding, making the real slack
  `padding − scrollbarWidth`. That is why the scroller's padding is no longer load-bearing
  and is back at its original 10px.)
  Kept opt-in because the default reads well while the figure is small — the
  complaint is specifically about large/high-coherence geometry, where `latticeCells()` is a
  near-complete fill of overlapping cells and buries the layer beneath it.
  Five things worth not re-deriving:
  (1) **It consumes zero `rng()` and changes no layer generation** — verified the whole config
  object is identical apart from the flag, across 4 seeds × 3 sizes incl. the 11250×4350 shorts
  sheet. So no `GENERATOR_VERSION` bump, and `check-render-regression.mjs` passes clean on all
  **70** stored designs × 3 sizes (0 changed, 0 geometry lost/gained).
  (2) **It lives under `settings.geometry` rather than a new `settings.layers` block**, which is
  the pragmatic call, not the conceptually pure one: `compactSettings` and `isSameSettings` both
  iterate `DEFAULT_GEOMETRY_SETTINGS`'s keys, so a key there is free while a second top-level
  block means generalising both. It only has meaning when geometry exists anyway.
  (3) **It IS part of a design's identity** — persisted, compared by `isSameDesign` — unlike
  `mirrorX`/`legSymmetry`/`geometryLayout`, which are per-order render context. Verified: it
  compacts away at the default, persists when set, is idempotent, and flips `isSameDesign`.
  (4) **Deploy render-service BEFORE the frontend.** It ignores an unknown setting and would
  render stars-behind while the mockup showed stars-in-front, and with no version bump there is
  no mismatch check to catch it — the same hazard as `density`, `mirrorX` and `legSymmetry`.
  (5) **`starBlendMode`'s premise weakens slightly when this is on, and that is known and
  accepted.** It picks `config.secondBlend` from the BACKGROUND gradient's mean luminance, on
  the assumption the backdrop the stars land on is that gradient; with the stars on top they
  composite against the geometry layer instead. It survives because `source-over` takes three of
  the four biased slots and is backdrop-agnostic — only the 10% unbiased tail and the
  `lighten`/`darken` slot reason about a backdrop no longer directly underneath.
  **Still open, and it is the other half of the same complaint:** `config.thirdBlend` (the
  geometry layer's own blend) is still a uniform pick from all eight `BLEND_MODES`, so a
  `multiply`/`darken` roll dims everything below it — exactly the failure `starBlendMode` was
  introduced to fix for the star layer and never applied to the layer sitting on top of it.
  Reordering stops the stars being COVERED; it does not stop them being dimmed.
  **Measured and deliberately deferred 2026-09-17** — a dimming mode lands on 26.3% of default
  designs at a mean cost of -35.7% finished luminance, and `spread`'s 0.7 default makes the
  dimmed layer large. Not acted on because that figure is VARIANCE, not quality, and every fix
  rewrites the blend of every stored design. Full costing of the three options, the reason C
  beats B, and one unmeasured idea worth checking first: see TODO.md's deferred section.
  Verified behaviourally: output differs at every coherence (chaotic / mid lattice / full
  lattice) across 3 seeds × 3 sizes, and is **byte-identical** when the design has no geometry
  layer at all (9/9), which is the invariant that proves it moves nothing else.

- **Diffraction spikes: the large star is now DRAWN, not a scaled raster — `GENERATOR_VERSION
  = 11` (2026-08-20, Aaron: the large stars "lose their diffraction spikes quite a lot
  sometimes... it's odd because sometimes smaller ones will have them and larger ones will lose
  them").** `render/starSprite.js` draws the xl/large tiers' star as vector paths at each star's
  real pixel size — core, four tapering arms, a semi-transparent halo disc with a hairline rim
  stroke, and an outer glow to the arm tips, all measured off the original raster (core edge
  0.17 of the half-width, halo 0.34, glow 0.86, arms 0.89) so it reads as the same object.
  **FOUR causes were measured, and only the first is the sprite** — a fix aimed at any one alone
  leaves the complaint standing:
  (1) **The two tiers use structurally different sprites, and this is the whole asymmetry.**
  `star-sprite-small.png` (the 450-strong fine tier) is a SOLID four-point star — the points are
  the silhouette, so they survive any downscale. `star-sprite-large.png` was a glowing ball with
  a cross **4px wide in a 648px sheet (0.62%)** peaking at alpha **125/255 above its own halo**
  against a 255 core. So the cross could never carry more than ~half the star's tint-vs-backdrop
  contrast while the core carried all of it. That is exactly "small ones have them, large ones
  don't". The fine tier is untouched and still uses its PNG.
  (2) **A real mockup-vs-print divergence, previously unrecorded.** At the median drawn size of
  **58px** the arm covered a THIRD of a pixel, and the engines disagreed about how much survived:
  Chromium mipmaps and kept a weak line, `@napi-rs/canvas` (`imageSmoothingQuality` defaults to
  `'low'`) **erased it outright below ~140px**. Measured at 100px: **alpha 47 in the browser
  against 3 on Fly**. 70% of these stars are under 100px, so most of them carried a cross in the
  studio and none in the print file. `check-render-regression.mjs` runs napi-rs at BOTH ends and
  so could never have seen this — a cross-engine check is a different instrument.
  Now within **0.7–11.3%** across 40–500px, with a real arm in both.
  (3) **Backdrop luminance.** Spike contrast against the local backdrop ranged **0.1 → 88** over
  50 designs, tracking `|starTint − backdrop|`. Because the background is a gradient this varies
  WITHIN one design — seed `s8` shows the same cyan star blazing on dark magenta and invisible on
  yellow. Raising the arm's authored alpha helps here but does not remove it.
  (4) **The geometry layer draws on top.** Genuinely size-dependent: a 300px star is far more
  likely to be covered than a 50px one. This is the still-open `config.thirdBlend` half of the
  `starsOnTop` note above, and a second reason to do it.
  Things worth not re-deriving:
  - **The `-3d` sprite variants are a pure no-op here, don't try them.** Their alpha channels are
    **byte-identical** to the originals (0 differing pixels of 419,904, both pairs) and `StarField`
    composites through `destination-atop`, which reads only alpha. Verified end to end: 8/8
    identical PNG hashes across 4 seeds × 2 sizes. Only their RGB is inverted, which is what the
    three.js tunnel needs and this path discards.
  - **An SVG asset solves neither problem**, and this was checked rather than assumed: it
    rasterizes at its intrinsic size and scales like any other bitmap. A 4/648 hairline in an SVG
    measured alpha **31** at a 40px draw in Chromium — no better than the PNG. The fix is drawing
    at the star's own size with a floor on arm width (`spikeMinPx`, 1.25 device px, dimmed in
    proportion when it binds so an arm carries the same total light at every size), not a format
    change. `@napi-rs/canvas` does load SVG, so the option exists; it just buys nothing.
  - **Arms are `spikeW` 0.026 of the half-width, ~4x the raster's 0.0062** (Aaron: "we can make
    the spikes thicker to help matters at least"), chosen from a rendered size × width matrix.
  - Cost is **~5%** per render (131→138ms at 3840×2160, 592→603ms on the shorts sheet).
- **Star shape revisions + the small star is procedural too — `GENERATOR_VERSION = 12`
  (2026-08-20, after Aaron reviewed v11 live).** Four rounds of feedback, and three of them
  turned up something worth not re-deriving. Note the bump is for a DRAWING change only: it
  consumes no rng() and touches no config, so `check-render-regression.mjs` reports 74 designs
  unchanged with 0 star fields changed — which is correct but is **not** reassurance, since that
  check compares generated configs and is blind to this by construction. The bump exists to stop
  a browser on new code rendering mockups against a Fly machine on old code:
  (1) **"The new stars feel a bit more pixelated" was NOT resolution, and higher res is not a
  lever that exists.** The star is drawn as paths at the exact output size — there is no raster
  to enlarge. What changed is edge HARDNESS: the old sprite was a 648px sheet being *upscaled*,
  i.e. blurred, which hid its own antialiasing, while a filled arc lands full contrast inside
  one pixel. At 3x zoom both have identical 1px AA on the halo rim; only the new one had the
  contrast to make the steps read. It also matters that the studio renders at 3840x2160 and
  displays far smaller — a hard edge is high-frequency content that aliases on the downscale.
  Fixed with `featherR`/`featherMinPx` ramps on the core and halo rims. Measured, largest
  single-pixel alpha jump across the rim: **128→83 at 120px, 115→43 at 300px, 125→22 at
  600px**. The gain scales with size, matching the complaint being about the large stars; at
  60px the rim is inherently ~1px wide either way and is unchanged.
  (2) **The fat halo rim was a coupling bug, not a bad number.** The rim highlight was being
  widened by the same `feather` that softens the halo's OUTER edge, so asking for a soft edge
  necessarily produced a wide bright band — about 9px on a 300px star. `haloStrokeW` /
  `rimFeatherR` are now independent of `featherR`. Also added `haloOuterFalloff`: the halo
  drops to 55% of the disc alpha immediately past the rim, which is what the original raster
  does (disc 167, rim peak 203, then straight down to 74) and what makes a rim read as a lit
  edge rather than a gradient shoulder. Rebuild measures **rim peak 205 / disc 173**.
  (3) Arms: `spikeR` 0.89 → **1.335** (50% past the old sprite box — `spikeR > 1` is fine,
  nothing is frame-bounded any more, so `size` is the core-and-halo diameter and arms reach
  beyond it), `spikeW` **0.03**, and **constant width with only the opacity tapering**
  (`spikeHold`) — a diffraction spike is a streak that fades, not a wedge. Glow pulled back
  hard, `glowR` 0.88 → 0.62 and `glowAlpha` 0.42 → 0.20.
  (4) **The small four-point star is now generated too (`buildSmallStarSprite`), but BUILT ONCE
  AND BLITTED rather than drawn per-star.** That split is deliberate and measured, not an
  inconsistency: the large star needed per-star drawing because its hairline went sub-pixel and
  the engines disagreed about whether it survived at all; this shape is SOLID and has no such
  problem (cross-engine ink agrees to 0.4–1.6% from 12px up, and it never vanishes). Meanwhile
  the fine field runs to **103,375 specks**, where drawing each as a path with its own glow
  gradient measured **+290ms** against ~600ms for a whole shorts-sheet render. So the
  *authoring* is consistent and the blit is an implementation detail the count justifies.
  The soft edge is a real Gaussian via `ctx.filter`, which both engines support and agree on
  closely (54/28/11 vs 54/26/10 across a blurred edge).
  **Three traps in that one, all found by measuring:**
  - **`SMALL_SPRITE_PX` must be a FIXED CONSTANT, never derived from the canvas.** A 3px speck
    blitted from a 64px sprite carries 466 ink against 885 from a 512px one — a **47% swing**.
    Deriving it from render size would make a print's fine field brighter than its own mockup,
    the exact divergence class v11 existed to remove. The old PNG was safe from this only by
    accident, being a fixed 648. It is 256, which is also what the shape numbers were fitted
    against, so the two must move together.
  - **The generated sprite MUST be flattened before it is blitted from.** Left as built it
    still carries its recorded draw ops (gradient, blur, two paths) and *every* `drawImage`
    from it re-runs them: **297ms against 14ms** on a real 23,693-speck field, which showed up
    as a ~350ms whole-render regression. `ctx.putImageData(ctx.getImageData(...))` fixes it,
    is lossless (0 differing subpixels) and is portable, unlike `toBuffer()`. A bare
    `getImageData` does NOT work — reading without writing back left blits at 298ms, and
    reading the whole surface was worse at 639ms. After the fix the whole render is within
    1–2% of v11 at every size (137→140ms studio, 610→616ms shorts sheet).
  - **The shape was fitted to INK AT REAL SPECK SIZES, not to the raster's alpha profile.**
    Fitting the profile weights every radius equally and gave a sprite **43% dimmer at 3px**,
    which is the median speck size — total ink at small sizes is dominated by area, so outer
    radii matter far more. Refitting against ink over 3–24px landed at 3.4% mean error with 3px
    exact. Cross-engine ink at real sizes is **0.3–1.1%**, better than the PNG's own 27%/12.5%
    outliers at 5 and 8px. (The generated sprite differs 10.5% subpixel-wise between engines at
    256px, but that is edge antialiasing which averages out entirely on downscale — judge this
    at use size, never at sprite size.)
  **The whole star-sprite loading path is gone (same session).** `renderArtwork` and `StarField`
  no longer take an `images` argument, `StudioContext` and `DisplayCanvas` no longer build a
  createjs `LoadQueue`, and `queueReady` is removed from the context and its five consumers
  (`TshirtPreview`, `SiteFooter`, `MobileNav`, `GalleryModal`, `AboutBlob`). The render pipeline
  is now fully synchronous and asset-free, so a preview surface renders the instant a config
  exists instead of waiting on a PNG. `DisplayCanvas.init()` used to be the LoadQueue's
  `complete` callback and is now called directly from `componentDidMount` — safe because it only
  queries an already-mounted element, reads the URL and kicks off a build, and `buildImage` is
  token-guarded against overlap anyway. render-service's `loadStarImages`/`ASSETS_DIR` are gone
  and the Dockerfile no longer copies the PNGs.
  Three things this does NOT remove, deliberately:
  (1) **The two 2D PNGs stay in `src/assets/images/`** — `AboutBlob` (flares) and `AboutShirts`
  (via `aboutBackground.js` / `aboutShirtFill.js`) still import them directly for their own
  decorative layers. They are no longer used by the artwork pipeline at all. Migrating those two
  to `drawStarSprite`/`buildSmallStarSprite` is the remaining step if the assets are ever to go.
  (2) **The `-3d` variants stay** and are still the only sprites the three.js tunnel uses.
  (3) **createjs stays everywhere** — `index.html`'s script tag, `shim.js`, and the Dockerfile's
  `createjs.min.js` copy. `GeometricShape.js` uses EaselJS `Shape`/`Container`/`Stage`; only the
  `LoadQueue` usage was ever about star sprites.
  Verified: all four main routes render in headless Chromium with **zero console errors and zero
  failed requests**, and — the check that matters for the Dockerfile, since a local build runs
  inside the full checkout and cannot see a missing COPY (exactly how the `COPY
  src/components/Canvas` gap was found originally) — a **real `docker build`** of
  `render-service/Dockerfile` from the repo root, then the real server run inside that image:
  `/warmup` 204, a v11 render 200 with valid PNG bytes **byte-identical to the host run**
  (266806 / 76400 for the plain and pocket-crop `regions` paths), a v10 request correctly 422
  with the mismatch message, and no key correctly 401. Confirmed the image contains no
  `star-sprite*` files and no `/app/src` at all.
- **Large star tuning — `GENERATOR_VERSION = 13` (2026-08-22, Aaron's own values).** `glowR`
  0.62 -> 0.9, `glowAlpha` 0.2 -> 0.3, `spikeHold` 0.5 -> 0.2: the arms hold full opacity over
  only the first fifth of their length and fade across the rest, with a wider, slightly
  stronger glow taking back the presence that removes — a spike reads as a streak leaving the
  glow rather than as one of four bars. Drawing only, same class as v12, so
  `check-render-regression.mjs` reports all **81** stored designs unchanged and is blind to it
  by construction; the bump exists only to stop a browser on new code rendering mockups
  against a Fly machine on old code. Shipped through the full paused-store sequence, thumbnail
  backfill included (81 ok).
  **The values were set by Aaron directly, through a throwaway live tuner** (`star-tuner.html`
  + `star-tuner.js` at the repo root, deleted after use) — a Vite-served page importing the
  real `STAR_SHAPE`/`drawStarSprite` and mutating the exported object, showing the stars at
  their six real drawn sizes composited through `destination-atop` the way `StarField` does,
  over an adjustable backdrop, beside a wipe between two full `generateArtwork` renders of
  real stored designs with only the shape swapped. Worth rebuilding the same way if the star
  is ever revisited; two things it cost to get right the first time:
  (1) **The strip must lay the tint down FIRST and mask it with the stars** — stars first,
  tint over them fills the whole rect and hides the backdrop, which is the one thing the strip
  exists to show.
  (2) **Vite's inline-`<script type="module">` transform emitted a protocol-relative
  `//star-tuner.html?html-proxy&index=0.js`**, which Safari resolved as a HOSTNAME — the page
  silently did nothing, no sliders, blank canvases. An external `src` never goes through that
  path. Headless Chromium did not reproduce it; only Aaron's own browser showed it.

- **Fine star field: wider range and noise-clustered scale (same bump).** `smallStars`' ceiling
  goes `sizeScale/500` → `/300` (~4.3px → ~7.2px at the studio default) and scale now comes from a
  three-octave `render/valueNoise` field sampled at each speck's own position — the same
  clustering idea `animation3d/tunnelScene`'s `clusterDensity` uses for star PLACEMENT, applied
  here to size. The layer gains knots and voids instead of reading as uniform grain.
  Four things worth not re-deriving:
  (1) **It consumes EXACTLY the same three `rng()` draws per speck, in the same order, with the
  same value in the same role.** This loop runs up to **105,000** times off the SHARED sequence,
  so a single added or reordered draw would shift every downstream layer for every saved design.
  The size draw is taken first as before and simply HELD until x and y are known, so the field can
  be sampled at the speck's position — deferring arithmetic costs the sequence nothing.
  `valueNoise` consumes no randomness at all; only the per-design offset does, and it comes from
  `starRng`, drawn after every other `starRng` consumer so it shifts nothing above it.
  (2) **The field is sampled in NORMALISED (0..1) canvas coordinates, never pixels.** `x/width` is
  exactly the raw rng draw, so the field is identical at every render size — verified to
  **4e-16** across 5 sizes including print and square. Sampling in pixels would make the whole
  layer resolution-dependent, i.e. a print that disagrees with its mockup about which specks are
  large.
  (3) **Summed value noise is nothing like uniform, and ignoring that inverted the feature.**
  Measured over 40,000 samples this octave mix spans only **0.25–0.79**, middle 80% inside
  0.37–0.65. The first version fed it in raw and applied a skew on top, which collapsed the layer
  toward its floor and rendered it visibly SPARSER than the flat-random field it replaced.
  `FIELD_LO`/`FIELD_SPAN` are the measured 1st/99th percentiles and stretch it to 0..1, clipping
  ~1% at each end deliberately — those tails are the dense cores and the empty voids.
  (4) **`freqLarge` was solved, not eyeballed.** At 2.1 the largest octave fits barely twice
  across the canvas, so a whole DESIGN could sit in one lobe and the layer's brightness became a
  per-design lottery (median speck **1.89px to 4.42px** over 24 offsets). At **4.5** that holds to
  2.47–3.49 while the within-image spread is widest — field p10–p90 of **0.09–0.86**. `FINE_SKEW`
  1.4 then puts the median speck back where the flat-random field had it, so the layer gains a top
  end and structure without getting brighter or coarser.
  **Verified against all 74 stored designs × 3 sizes** (`check-render-regression.mjs --allow-stars`):
  74 composition unchanged, 0 changed, 0 geometry lost or gained, star field changed on 74.
  **Both follow-ups are required, same as v9 and v10**: redeploy render-service, and re-run
  `backfill-thumbnails.mjs` with NO `--generator-version` filter.
- **THE COUNT SLICE IS GONE — `GENERATOR_VERSION = 14` (2026-09-17, Aaron: "a saved design
  should never vary this much from a mockup. that just can't happen on a customer facing
  store").** `getCountScale` is **deleted**. `GenerateStarField` and `GenerateLargeRadialField`
  no longer keep a size-scaled subset of what they generate; every star and every radial blob
  survives at every canvas size. `REFERENCE_AREA` went with it — area only ever scaled COUNTS.
  **The bug, and how it surfaced.** A mockup renders through `capMockupRenderSize` (a t-shirt
  front caps to 1556×2000) while the print file renders at the true 4200×5400, so a density that
  varies with canvas area means **the preview a customer approves is not the garment they
  receive**. Found from a live report that one design looked wildly different between thumbnail,
  mockup and studio: `SubatomicDiffraction-db0d` (seed `bffvnasl`, no geometry layer at all) kept
  **2 of its 4 radial blobs** in the mockup, and the blob the slice dropped — alpha **0.97** —
  carried the design's entire colour identity. The approved preview was flat blue-purple; the
  real print file is a full rainbow. Measured across the whole table before the fix, t-shirt
  front, mockup vs print: **star counts differed on 101 of 101 stored designs, radial blobs on
  61 of 101, geometry on 0** — geometry being clean because v7 had already removed exactly this
  from that one layer, stating the rule while doing it: *density must never vary by resolution or
  a mockup lies about the print.* v14 finishes the job for the two layers it left behind.
  Six things worth not re-deriving:
  (1) **It consumes IDENTICAL `rng()` draws, which is what made it safe.** Both layers already
  generated their full fixed count and sliced afterwards, so deleting the slice moves nothing
  downstream — `geometryChance`, `overlayChance` and every blend roll are untouched. Verified on
  the real table: **0 designs gained or lost a geometry layer**, the failure mode of the
  2026-08-02 incident. Only how many already-generated blobs and stars survive changes.
  (2) **`check-render-regression.mjs` FAILS on this, and that is the point.** 101 designs × 3
  sizes: **61 composition changed, 40 unchanged, star field changed on 101.** That is a stated
  decision, not a side effect — Aaron's explicitly ("i'm not worried about saving existing
  designs"), taken from rendered comparisons of 12 real saved designs across both affected
  surfaces: https://claude.ai/artifact/UWf5zT7zy2YpLM8BrQm5yy
  (3) **The small decorative previews were the predicted risk and it did not materialise** —
  reasoned wrong first. MiniGenerator/footer/mobile-nav render directly at 480px with no density
  floor, at `countScale` 0.17, so removing the slice takes them from 91 stars to 547 and 1 blob
  to as many as 10. That sounded like mush; on real renders it is *richer*, and more to the
  point today's version was a misrepresentation — one blob out of ten. The fix improves them.
  (4) **`scripts/check-render-density.mjs` is the guard, and it compares two SIZES through the
  same real generator** — for every product placement in the catalogue, the mockup render size
  against the true printfile, asserting identical counts in every layer (390 combinations).
  Deliberately not derived from one call, which could only confirm self-consistency (the
  `checkCoverage` lesson). **Verified to FAIL before being trusted: 1092 mismatches and exit 1
  on the pre-fix commit**, clean on the fix.
  (5) **`RENDER_CAP`/`capMockupRenderSize` moved to `render/scale.js`** and are re-exported from
  `lib/printful.js`, so call sites are unchanged. They had to move because `lib/printful.js`
  imports the Supabase client and cannot run in plain Node — the same reason
  `printfulPlacements.js` exists — which otherwise blocked the checker from importing the REAL
  cap function. **And the cap's own justification has inverted**: it was raised 1200 → 2000 to
  narrow a DENSITY gap, which no longer exists at any cap. It is now purely about render cost and
  the iOS canvas ceiling; do not re-derive a density argument for it.
  (6) **The density floor (`DISPLAY_RENDER_CAP`, `renderDesignBlob`'s `highDensity`) stays, with a
  narrower justification.** It no longer buys density — counts are size-independent now — but
  drawing thousands of sub-pixel specks at 640px aliases where the same field rendered at 2000px
  and downscaled resolves cleanly. Its reason is antialiasing, not element count.
  **If a future surface genuinely wants a sparser render, that must be an explicit
  size-INDEPENDENT setting on the design (the way `geometry.density` is), never a function of the
  canvas — otherwise it is this bug again.**
  Operationally this bump needs **both** follow-ups and the paused-store window: redeploy
  render-service, re-run `backfill-thumbnails.mjs` with **no** `--generator-version` filter, and
  pause the store for the whole deploy (the mismatch check is a strict equality, so either
  ordering fails live checkout until both sides match).

- **The NEBULA replaces the radial field on every design -- `GENERATOR_VERSION = 15`
  (LIVE since 2026-10-19 -- see TODO.md's deploy record).** `render/nebula.js`
  owns it; `nebulaGpu.js` (WebGL2, studio) and `nebula2dCpu.js` (CPU: render-service and any
  browser without WebGL2) are the same field to within 1/255. The radial field is still
  GENERATED (its rng draws sit upstream of the geometry coin) and just never drawn.
  `config.nebulaConfig` comes from side streams only. Four things worth not re-deriving:
  (1) the field renders at a FIXED PIXEL AREA (`NEBULA_PIXELS`, 960x540 worth) and is upscaled,
  so mockup and print get the identical field -- verified: the t-shirt's capped mockup and true
  printfile, and the shorts sheet's, resolve to the same render size; (2) placement is a re-roll
  loop of hard comparisons, so it is ALWAYS picked on the CPU, or GPU/CPU rounding could choose
  a different nebula for the print than the mockup showed; (3) `check-render-regression.mjs`
  compares configs and is blind to the nebula's pixels -- it passed 142/142 with 0 geometry
  moved, which proves the rng discipline, not the look; (4) the nebula keeps ONE WebGL context
  for the visit (`data-nebula` on its canvas), which `check-leaks.mjs` counts separately.
  Cost: ~35-230ms per render on the GPU (placement included), ~2.5s on the CPU, so render-service
  checkouts get ~2.5s slower per placement -- unmeasured on Fly.
  **Measured on Fly 2026-10-19** (a temporary app, same performance-2x, destroyed after; the live
  app untouched): the CPU nebula added ~8s to EVERY print file -- sleeve 1.5s -> 9.7s, t-shirt
  front 4.9 -> 11.9, shorts sheet 9.0 -> 19.4, a t-shirt checkout's four placements 7.1 -> 19.1s.
  `render-service/nebulaThreads.js` now splits the field's rows across worker threads into one
  SharedArrayBuffer (bit-identical to one thread; a dead thread falls back to the main thread):
  sleeve 6.1s, front 9.0, shorts 15.6, checkout 13.2s on 2 cores. A 4-core machine bought only
  ~2s more (sleeve 4.1, front 7.2) -- part of the cost does not split, and Fly's shared hosts are
  noisy -- so machine size is not the lever. Still ~+5s per print file, which is why print files
  moved AFTER payment first (see "Print files render AFTER payment"): the customer never waits for
  it. Shipped through the full v14-style sequence (paused store, render-service first, thumbnail
  backfill with no filter). The 3D flight's colour volumes are the nebula VOLUME since the same
  day (nebula3dMode returns 'volume' in every build; ?nebula3d=off in dev shows the old blobs).
  **The nebula is built OFF THE MAIN THREAD** (`prepareNebula`, `render/nebulaWorker.js`), because
  renderArtwork is synchronous and computing a mask inline froze the page, loader included, on
  every Generate -- measured at phone-ish speed (4x CPU, mobile viewport): 450-1150ms single long
  task against master's ~140ms (Aaron, 2026-10-19: "a massive pause that reads as being broken").
  Every user-triggered render awaits `prepareNebula(config)` first (studio still, StudioContext's
  renderDesignBlob, 2D animation frames, the gallery player, downloads, Recent thumbs); anything
  that does not (render-service, label backdrops, logo ink) computes the identical mask inline.
  The worker uses the GPU through an OffscreenCanvas where WebGL2-in-workers exists (iOS 17+),
  else the CPU (~2s, still no freeze). The GPU field packs its 16-bit result into RGBA8, so it no
  longer needs EXT_color_buffer_float. Verified: worker and inline renders are pixel-identical;
  production build, phone-ish 2D Generate worst frame median 50ms vs master 83ms.
  **Off the main thread is not off the GPU: the worker draws the field in BANDS**
  (`nebulaFieldGpuBanded`, 2026-10-19, Aaron: homepage Generate "pretty bad on my phone", studio
  less so). The shader is ~100 Perlin evaluations per pixel as ONE draw, a phone GPU cannot
  preempt a draw, so the page could not composite frames while it ran however idle the main
  thread was -- and the homepage makes SIX masks per Generate (one per surface aspect: hero, mini
  preview, shirt body, shirt sleeve, About blob, footer), the studio one or two. Bands are sized
  in pixels and adapt (grow if back by the first poll, shrink if a band clearly held the GPU past
  10ms), with a fence polled between them; worker jobs run one at a time since they now await.
  Byte-identical to the one-draw field (4 sizes, 0 differing values). Measured on desktop with a
  16x field standing in for a slow GPU: one draw dropped a frame (50ms gap), banded none. Cost:
  ~60-200ms per job instead of ~17ms, i.e. ~0.6s more before all six homepage surfaces land; the
  floor is the worker's ~5ms timer per band. CPU throttling in Playwright cannot show any of
  this (it throttles the main thread, not the GPU) -- judge it on the phone.
  **The click itself also lost frames (same day, Aaron: "right as you press generate, we lose a
  few frames").** Every surface's `renderDesignBlob` started from the same effect flush, so their
  `generateArtwork` calls (mostly the fine star field's noise) ran as ONE 50-75ms task (4x CPU) in
  the click's frame. They now take turns, one `yieldToPaint` apiece (`renderTurnRef` in
  StudioContext). And `StarField` rebuilt the small star sprite on every render -- a
  `getImageData` flatten, i.e. a GPU read-back, ~20ms at 4x each time -- it is now built once per
  visit (pixel-identical). Result at 4x: click-frame task gone, at most one ~50-65ms task per
  Generate (the hero's own full-size render). `check-hero-build-race.mjs`'s widget step waits
  (bounded) for the preview instead of a fixed 800ms: on its software GL the nebula takes seconds.
  **Then the whole render moved off the page — `render/renderWorker.js` + `renderOffThread.js`
  (same day, Aaron: "everything just stops and loses a beat", during the old artwork's fade-out,
  worst on his iPhone 18 Pro).** The hero's `renderArtwork` started the moment its nebula mask
  landed, mid fade-out, and froze everything for its length; then each surface's did the same.
  Now the hero's `buildImage` and StudioContext's `renderDesignBlob` (every homepage surface,
  mockups, thumbnails, the gallery modal) send generateArtwork's ARGUMENTS to one worker, which
  regenerates, makes the nebula (banded, same thread), draws on OffscreenCanvas and returns a JPEG
  Blob. Measured at 4x CPU, production build: **0 long tasks, no frame over 17ms**, homepage and
  studio. Five things worth not re-deriving:
  (1) **Arguments, not the config:** a resolved star field is ~100k objects and cloning it would
  cost the page more than drawing it. `generateArtwork` keeps its exact call on the result as a
  NON-enumerable `generatedBy` (so spreading/compacting/saving never carries it); a config whose
  size no longer matches it renders on the page.
  (2) **The shim is render-service's, in a worker:** `document.createElement('canvas')` gives an
  OffscreenCanvas (with `dataset`/`style` stubs — nebulaGpu tags its canvas via `dataset`, and
  without it silently fell to the 2.5s CPU field), and `/createjs.min.js` is fetched and run by
  indirect eval so its `this.createjs` lands on the worker's global, as a script tag would.
  (3) **Byte-identical to the page render**, JPEG bytes and pixels, in Chromium AND WebKit, across
  three designs incl. a geometry lattice; `check-render-regression.mjs` 0 changed.
  (4) **The page render is the fallback, kept whole:** no OffscreenCanvas 2D (Safari < 16.4) or a
  failed worker job → page render with the nebula worker, for the rest of the visit.
  `check-hero-build-race.mjs` now runs every scenario in BOTH modes ('page' hides OffscreenCanvas;
  'worker' holds the worker's replies instead of toBlob callbacks).
  (5b) **The worker draws a big geometry layer in PIECES** (`drawGeometryInBatches` in
  GeometricShape.js, 2026-10-25, Aaron: homepage Generate stutters on his iPhone with every Geometry
  slider at max, never at the defaults). The layer's cost is the area it blends hard-light: ~1.5
  canvases' worth at the studio defaults, ~60 (up to ~200) at full coherence + Size max (200-600
  lattice cells mostly reaching past the canvas), measured over 30 seeds; Spread is inert there.
  Safari keeps the worker's canvases on the GPU it shares with the page, and a GPU canvas runs its
  recorded draws as one job at read-back. Now: a budget of shapes (adaptive, ~8ms a piece, never
  under one canvas of area), a 1px read-back to make the GPU finish it, a yield, repeat, onto the
  same uncleared canvas. Pixel-identical to one `stage.update()` (24 renders incl. leg-mirror, GPU
  and CPU canvases, 0 differing values); defaults fit in one or two pieces. Worker only -- the page
  fallback and render-service draw in one pass, unchanged. The render log shows it as `geo`.
  **Confirmed on the iPhone 2026-10-25** (Aaron, comparing on and off behind a temporary
  `?geobatch=1` flag: "the update is smooth and the old one still crunchy"); on for everyone since.
  (5) Still on the page: 2D animation frames, downloads, Recent thumbnails, label backdrops, the
  logo-ink probe. None run on a Generate; move them the same way if one ever stutters.
  (5c) **A render nobody wants leaves the queue** (`signal` on renderOffThread / renderDesignBlob /
  ambientRender / requestInstantMockup, 2026-11-19, Aaron: the shop's prints came in "very slowly
  one at a time" on his iPhone). The worker runs one job at a time, and nothing used to remove a
  job when its surface went away: a Featured card changes the design and leaves the homepage in
  the same moment, so the hero (3840x2160), the shirt's three textures, the About blob and the old
  footer all queued renders of that design ahead of every print on the shop it went to. Now each
  surface aborts its signal in the effect cleanup it already had (and the hero on a superseding
  build or unmount); a waiting job is dropped, a running one finishes and is ignored, and the
  promise REJECTS with `renderCancelled()` (never null, which means "render on the page").
  Instant mockups are shared, so they COUNT holders (`heldWork` in instantMockupStore): a photo and
  each batch of renders behind it are cancelled only once every surface asking has let go, and are
  forgotten at once so a later request starts fresh. Measured, production build, 390px at 4x CPU
  on a desktop GPU: Featured -> shop cancelled exactly those 6 jobs, last shop print 1.9s -> 1.1s
  (Print it: 1.0s); six quick round trips dropped 36 stale jobs. A cancelled member of an ambient
  group settles at once, so the visible surfaces are never held for one that has gone.
  (`check-route-intro-once.mjs`'s /gallery failures were FadeImage reading a queued card's
  `src={null}` as loaded -- fixed 2026-11-20; the check passes in full again.)
  (6) **In Chromium the worker's 2D canvases draw on the CPU** (`willReadFrequently`, patched onto
  `OffscreenCanvas.prototype.getContext` in renderWorker.js; 2026-10-20, Aaron: Chrome on Windows
  dropped frames of the loader on ~80% of Generates). Off the page is not off Chrome's GPU process:
  a GPU canvas only RECORDS its draw calls, and they run when the pixels are read for the JPEG --
  ~100k star stamps and every layer at 4K, on the GPU process's main thread, which also draws the
  page. The render log showed it plainly on his PC: `encode` 100-300ms per 4K render with the
  page's 125-208ms stall INSIDE it, and `draw` only 13-16ms (the recording). Measured here, CPU
  costs ~200ms more `draw` per 4K render (208-348ms) but click-to-reveal is unchanged (1.37-1.43s
  against 1.40-1.44s), since the reveal waits for the ripple beat; a slower CPU may occasionally
  add a ring. Pixels: mean 0.5-1.0/255 from the GPU canvas, only shape edges antialiasing
  differently. **Chromium only**, by `userAgentData` brand: Safari (the iPhone the worker exists
  for) and Firefox were not seen to stutter and keep their GPU canvases (verified: WebKit's draw
  stays 21-35ms). The screenshot came over from Windows through a drop page
  (https://claude.ai/artifact/FmGWEpETgdP13vSZNJ29dL: paste an image, it is stored as an asset
  Claude reads with Artifact `read` + the asset id).
  **The ambient surfaces then fell out of sync, and the fix is a rule worth keeping** (same day,
  Aaron: "these need to stay exactly in sync as they were before... the loading/generating state
  needs to start immediately on all surfaces"). The mini generator (StudioContext's preview), the
  footer band and the mobile nav each render their OWN copy; queued one worker job at a time they
  landed at different moments, 600-750ms after the click. Before the nebula they only LOOKED
  immediate because a render took a few ms (master, measured: fade-out at ~290ms, hero at ~160).
  Now: (1) **the loading state starts on the CHANGE, not the image** — StudioContext's
  `designChanging` (currentDesign vs the design the preview was made from) drives
  useCrossfadeImage's `pending`, which runs the fade-out and hold from the click and fades in once
  the hold is over AND the url has decoded; a change that ends with no url fades the old image
  back. The reveal still only shows a real render, so the previewUrl rule above stands.
  (2) **`ambientRender`** groups those three renders per design object and releases them in ONE
  task (one commit), at the worker's top priority, ahead of the hero (whose reveal is held for its
  loader beat anyway). (3) MobileNav's per-url `instant` is ignored while a change is under way:
  it described the LAST url and blocked the first Generate made inside the open nav. Measured,
  production build, desktop and a phone viewport at 1x and 4x CPU, hero/mini/in-nav Generate:
  hero, mini, footer and nav all start fading out on the SAME frame; footer, mini and nav fade in on
  the same frame, the hero within 1-2 frames (~1.33s after the click; master ~1.5s).
  **Queue order and cost, round 2 (same day, from his phone: shirt lagging the hero, a blank shirt
  on first load, the nav's Generate slow with its dots stopping a third of the way).** Worker
  priorities (`renderOffThread.js`): AMBIENT 3 > SHIRT 2 (the shirt commits its sheet on the
  hero's reveal, so its three textures must be done first) > DEFAULT 1 (the hero) > LOW 0 (background
  product photos). The hero POSTS a paint later (`buildImage`'s `yieldToPaint`): posted in the click handler
  it was already being drawn before the effects asked for anything else, and a priority cannot
  reorder a job under way. A covered surface does not join the ambient group (`join:
  !isScrollLocked()` — the footer under the open nav; waiting on it was the 2026-09-23 revert's
  worst cost all over again). Footer and nav dots use DotRipple's continuous mode, mounted only
  while loading plus one ring's run-out (`useRippleMounted`: a permanently mounted ripple puts
  composited blend-mode layers inside the nav's opacity fade, the WebKit pop again), with
  `onBeat` allowing rings past two only while the image is not in hand (`revealReady`).
  **Decorative renders use a quarter-area nebula** (`NEBULA_PIXELS_LITE`, renderContext
  `nebulaPixels`): ambient, shirt. The nebula is most of a render's cost (55-110ms of
  each on a desktop GPU, drawing 2-8ms). Measured at displayed size over 6 seeds: mean 0.0-0.7/255,
  worst pixels 32 on the 1440px footer (grain). Never on the hero, mockups, prints, saved
  thumbnails or the gallery modal. **`?renderlog=1`** (remembered; `=0` off) shows every render's
  queue wait, phase times, worker/page path and frames over 34ms, timed from the last tap — for a
  device that misbehaves where Playwright does not.
  **Every noise call in the nebula GLSL goes through a LOOP, never a repeated call (2026-10-20,
  Aaron, testing Firefox on Windows: the homepage unresponsive on first load, the 3D flight frozen
  for "a very long time").** Shader compilers paste a full copy of a function at each call site, and
  Windows' Direct3D compiler (which every Windows browser's WebGL goes through) slows down faster
  than the code grows. Written as plain calls the recipe held 37 copies of the noise; measured in
  Firefox on Aaron's RTX 4070, the 2D field took **7.7s** to compile and the 3D bake (two
  `nebulaLum` calls) **28.9s**, and Firefox has no `KHR_parallel_shader_compile`, so the page
  waited for both. Compiling is CPU work, so a fast GPU does not help. **Firefox reports a generic
  GPU to pages** (it said "GTX 980, or similar" -- the ", or similar" is the tell, an
  anti-fingerprinting stand-in, and the commit that shipped this repeats the wrong name); only
  `about:support` shows the real one.
  Now the three clouds, each cloud's five fbm steps, the warp's three noises, the fine grain's
  three channels and the bake's seam pair are loops: 4 copies. Same machine: **0.59s and 0.73s**,
  draw time unchanged. Five things worth not re-deriving:
  (1) **The loops count to `N + uZero`**, a uniform nothing ever sets (WebGL starts every uniform at
  0), so no compiler can know the count and paste the copies back out. A constant bound may get
  unrolled into the same code size this exists to avoid.
  (2) **Unrolling was NOT the problem and fixing it alone does nothing.** Bounding fbm's own loop by
  `oct` instead of `16` + `break` was tried first: 7.3s -> 6.9s and 27.7s -> 25.5s. Call-site count
  is the cost, not loop shape. Reading `PERM` from a texture instead of a const array DOUBLED
  SwiftShader's compile time.
  (3) **SwiftShader is a good local stand-in for this, the Mac is not.** macOS keeps a system-wide
  Metal shader cache, so a shader this Mac has compiled before comes back in ~3ms and hides the cost
  entirely. SwiftShader (headless Chromium WITHOUT GPU flags) has no persistent cache and scaled
  the same way Direct3D did: 5.1s / 17.7s before, 0.9s / 1.2s after.
  (4) **Output: the 3D bake is identical on SwiftShader and within 1/255 on 6 of 16,384 pixels on
  Metal; the 2D field moves at most 68/65535 (0.27/255), and its distance from the CPU field (what
  prints use) is unchanged at max 206/65535.** Placement is always picked on the CPU, so nothing
  about which nebula a design gets can move. No `GENERATOR_VERSION` bump, no backfill, and no Fly
  deploy: render-service has no WebGL and always runs the CPU field (its bundle changed only in the
  GLSL text).
  (5) **The instrument is a timer page** (https://claude.ai/artifact/UBXvdc9FNAP6Ha6HDr7tWo): it
  compiles the shaders in a worker in a fresh context per test and saves each run to its own
  database, which Claude reads directly, so a run on another machine needs no copying. Its shader
  sources are embedded at publish time, so regenerate it before reusing it. Rebuild the same way if
  a shader change is ever suspected of slow compiles on a machine Claude cannot run.
  **A compiled program must never be freed between two flights that both need it (same day:
  Firefox on Windows paused ~0.5s "every few" 3D Generates; Chrome there did not).** three frees
  a program the moment no material uses it, and Chrome hides a recompile behind its background
  compile and program cache while Firefox pays it on the page every time. Counted by wrapping
  `linkProgram`/`deleteProgram` across 3D Generates, three faults, all fixed:
  (1) a design with NO nebula freed the previous flight's nebula programs, so the next design with
  one compiled all of them again (the bake is ~0.7s on Windows). `nebula3d.js` now RETIRES a
  torn-down nebula's materials, undisposed, until its renderer has compiled the next nebula's
  (`RETIRED`, a WeakMap keyed by renderer, so they go with it); for that its materials no longer go
  through the scene's `screenQuad`, which would dispose them with the flight.
  (2) every nebula shader was compiled TWICE: `compileAsync` ran with no render target bound, and
  three keys a program on screen-vs-target (`outputColorSpace`), so it built a screen variant
  nothing draws. `compileInto` binds a target first; use it for anything drawn into a target.
  (3) the rush streaks were recompiled on EVERY Generate, at the reveal: Animation3DPreview's
  hidden first draw compiles what is on screen at the seam, the streaks only show mid-cycle, so
  the old flight's copy was gone by the time they were drawn. They are compiled in `ready` now.
  After: entering 3D compiles each shader once, and 20 Generates (two of them nebula-free)
  compiled and freed nothing. Rendering is untouched: 16 exact `render3DStillPixels` frames (4
  designs x 4 points in the loop) are pixel-identical to the previous commit. A new flight layer
  that is hidden at the seam needs the same treatment as the streaks.
  Firefox's other console lines from that report are not bugs: "WebGL context was lost" is our own
  `forceContextLoss()` on teardown, "scroll-linked positioning effect" is the parallax fallback for
  browsers without `animation-timeline`, and the "clientWaitSync ... 100 times" warning was the
  long compile showing through the fence polls (both sites already flush).
  **Nebula colour is a user setting, not a roll** (`settings.geometry.nebulaLinked`, default
  false = own gradient + colour pools; true = the star field's gradient). It is the last row of
  the studio's Color tab. A renamed "Layers" tab grouping it with Stars in front was built and
  compared first and dropped: it scrolled at 390x664 for everyone (37px hidden), where the
  Color tab only scrolls there with all six palette colours (13px).
  Amount tiers: faint strength 0.35-0.55, medium 0.60-0.85 (raised so they don't vanish under
  geometry).
  **3D flight (default in every build since 2026-10-19; dev `?nebula3d=off` shows the old blobs):** `animation3d/nebula3d.js`
  replaces the flight's radial blobs with the same nebula as a ray-marched volume. Things worth not
  re-deriving: the 2D nebula is already a slice of a 3D field, so 3D samples the same recipe with
  depth (`NEBULA_LIB_GLSL`, shared with the 2D shader); the recipe's two VIEW-anchored terms must be
  offset by depth (`uViewOff`, zero in 2D) or they stack into a fixed tube; the bake runs on the GPU
  into a 3D render target in fenced chunks during the scene's `ready`, with its shaders compiled via
  `compileAsync`, so a Generate no longer freezes (~500ms -> no worse than with it off); and the
  studio no longer builds a full-size still it would discard when a 3D Generate is adopted in
  Animation mode (`adoptInitialDesign`).
  **Depth warp on the volume: tried and REJECTED (2026-10-19, Aaron: "it's fine the way it was").**
  Bending each march ray by the scene's `warpW` works mechanically (mipmapped volume, haze fade,
  no added cost), but at full strength the gas reads as a zoom blur: the warp shrinks far points to
  ~1/6 by depth 150, so a cloud spanning depth is drawn as a stack of shrinking copies -- geometry,
  not sampling, so mipmaps cannot remove it. Partial strengths only soften it. Built in 15c75a2,
  reverted in the commit after it. Don't re-propose.
- **The overlay became the FINISH -- `GENERATOR_VERSION = 16` (2026-12-08, `render/finish.js`).**
  Found from a friend's saved design (Sofia's QuantumCaustic-3f54) that came out a flat pale
  rainbow: the overlay rolled a normal blend at 93%, painting a copy of the background over the
  lattice and stars. Its history explains it: a 2020 hue recolour that could never bury anything,
  made fully random (any of 8 blends, 0-100%) three days later, and fed the user's own palette from
  the June 2026 rewrite. A finish is one of four palette-only treatments, each held to a safe
  strength: **partial recolour** (hue 40-70%, palette shifted), **tint** (soft light/overlay/hue/
  color 25-50%), **saturation boost** (50-80%), **recolour** (hue 85-100%, palette reversed),
  weighted 50/30/10/10 -- Aaron's picks from two rendered rounds
  (https://claude.ai/artifact/3deQpoeDgB2H1wNjvVQbeN, https://claude.ai/artifact/K2C2i8qidG18ZddJU4XsaP).
  Capped wash, sweep and complement were tried and dropped as doing almost nothing (mean change
  8-9/255 against 32 for partial). Five things worth not re-deriving:
  (1) **Never a colour the palette lacks**: Aaron, recolouring a chosen palette with other colours
  is "a betrayal". On Auto the palette is the one the background rolled.
  (2) **Gradients step round the colour wheel** (`wheelStops`, 4 steps a colour): a hue/color blend
  takes only the gradient's hue, and an RGB blend between distant colours passes through grey,
  which has no hue -- a hard seam across the piece in the first trial. **For a HUE blend a grey
  stop glides from its neighbours' hues** (`hueOnly`, 2026-12-08, Aaron: a hard line in the
  Chromaforge palette's recolour): borrowing the neighbour's hue on each side still switched the
  hue in one pixel AT the grey (green to blue, ~110 degrees). Color and RGB blends keep the grey
  (no jump there); palettes with no grey are byte-identical (1600/1600). Moved 3 stored designs,
  all Chromaforge-palette legacy finishes; their thumbnails were re-rendered by `--id`.
  (3) **It is a design setting, `settings.geometry.finish`**: 'none' or a kind, stated by every new
  design; the studio's Random (the default, like Style's) is resolved per seed in
  `resolveGeometryStyle` (`${seed}-finish`, 30% finished). Absent = **'legacy'**: finished exactly
  where the old overlay rolled (its chance draw is still taken), kind from `${seed}-finish-kind`.
  So 20 of 244 saved designs changed and 224 are byte-identical (check-render-regression).
  (4) **The overlay's blend/alpha/gradient draws are gone**, safe only because they were the LAST
  draws on the shared stream. Everything a finish draws is on side streams.
  (5) **The 3D flight composites it too**: its compositor gained the non-separable hue/saturation/
  color modes (9/10/11) and MAX_STOPS went 6 -> 24 for the wheel stops.
  The Color tab's Finish row (last, after Nebula colors) reads what Random gave the piece; a legacy
  design shows "As saved". **Style also defaults to Random for new work now, weighted 40% Lattice / 20% each other**
  (`GEOMETRY_STYLE_WEIGHTS`; Lattice is the core look), and the Explainer's style rotation repeats
  Lattice to match (it took the four evenly, so three pieces in four were newer styles); old `cf-studio:design`
  entries say 'lattice' only because the mirror writes every key, so one without the
  `randomDefaults` stamp reads as Random. The row costs the Color tab 24px at 360x640 and 96px at
  320x568 with six colours (reachable by scrolling); 390 and up still fit.
- **Layered stars, nebula shapes and styles, and a Layers tab (branch `star-layers`, live
  2026-12-11; no `GENERATOR_VERSION` bump).** New `settings.geometry` keys, every one DNA-default to
  what a stored design already meant, so every saved design is unchanged by construction
  (`check-render-regression.mjs`: 249 designs, composition unchanged on all, 0 geometry moved):
  `starType` ('hubble'/'webb'/'roman'; **the classic star is retired, 2026-12-11** -- see below) and
  `starStyle` plus the STAR_TUNING keys (render/starLayers.js: detail grows with a star's size);
  `starColors` (more than one hue on Auto, own stream); `nebulaShape` (cloud/swirl/spiral/
  kaleidoscope/mirror/streaks, render/nebulaShapes.js), `nebulaStyle` (photo/contours/lines/
  halftone/hexagons(Columns)/paper, render/nebulaStyles.js), `nebulaSize`, `nebulaEdges`,
  `nebulaFront`, `nebulaAmount`. Studio "Random" for style/shape is resolved per seed in
  `resolveGeometryStyle`, like geometry Style. Drawing only: no shared rng() draw moves. Things
  worth not re-deriving:
  (1) **Mockup equals print, measured** for every new option: same design at the t-shirt mockup
  cap and true printfile matches as closely as master's art does, and Chromium (mockup) vs
  `@napi-rs/canvas` (Fly) agree within ~1/255 mean. Lines/Halftone show a bit more difference only
  when both sizes are shrunk for comparison (fine patterns resampling), not in the art.
  (2) **2D styles are generators** (`styleSteps`): `drawNebulaStyle` runs one pass (render-service);
  the render worker runs `drawNebulaStyleInPieces` (yields every ~8ms behind a 1px read-back) via
  `prepareNebulaStyle`, pixel-identical. Contours traces a half-size field. Phones took 250-430ms in
  one task at 4x CPU otherwise.
  (3) **3D draws the styles INTO THE CLOUD** (`animation3d/nebula3dForms.js`, Aaron: sheets felt
  like "2d addons", in video "a noisy mess"): traced from a SMOOTH 48-across copy of the baked
  volume (filtered in 48-slice chunks), on sample planes fixed in the world, the path ahead kept
  open, whole cells/lines per loop (and an EVEN layer count where tones alternate) so the seam
  closes. The preview draws a style at <= `PREVIEW_STYLE_PIXELS` (0.9 MP) and scales up; exports
  (`space.exact`) never. Phone frame cost 4.2-5.6ms -> 2.9-4.2ms (Photo ~2ms). Rejected hexagon
  variants (honeycomb, scales, tiles): Aaron, "columns still looks better". Dev switch
  `?nebulaforms=off` shows the old sheets.
  (4) **The ad builder's Flight quality "Style detail: Fine"** (exports only, `formDetail` ->
  FORMS' `fine`): Lines/Halftone/Columns/Paper trace from a 96-across copy and draw smaller;
  Contours keeps the smooth copy and gets 4.5 shells on closer planes (traced sharp, its shells
  broke into streaks). Standard is pixel-identical to before. "New" (the Blender recipe) only
  changes a styled nebula's large shape and the soft gas behind the drawing.
  (5) Studio UI on the branch: the Layers tab (sections start closed each open), panels capped at
  `100dvh - 64px` with a scroll-timeline fade at the list's edges, a hero **Shuffle**, a small
  **Generate pill** (`.mini-generate`) shown only while the UI is put away, and a reshaped still
  on return to Image arriving through the loader instead of popping. A phone bottom-sheet settings
  panel and a Generate inside the settings panel were built and REVERTED (Aaron: "doesn't feel
  cohesive" / never asked for); settings open/close is master's motion exactly.
  **Deploy render-service BEFORE the frontend** (it ignores unknown keys and would print without
  them). No thumbnail backfill.
  **Every saved design draws Hubble stars since 2026-12-11** (Aaron, after a side-by-side of 12
  saved designs, https://claude.ai/artifact/Np4jM5xfqoeyBefVjH6kEN: "no need to preserve old
  designs with classic"). `DEFAULT_GEOMETRY_SETTINGS.starType` is 'hubble' and
  `getGeometrySettings` reads a stored 'classic' as 'hubble'. Stars only:
  `check-render-regression.mjs --allow-stars` gave 250 designs, composition unchanged on all,
  star field changed on 247 (the other 3 were already Hubble). No `GENERATOR_VERSION` bump (the
  change is subtle, and a bump would hold every order placed in the deploy window). Needs
  render-service first, then the site, then BOTH thumbnail backfills (2D with no filter, and
  `backfill-3d-thumbnails.mjs`).
- **Generators are now ratio-aware** (this was the `GENERATOR_VERSION = 3` bump — the
  constant has since advanced to 7, `src/render/scale.js`):
  sizes scale off `min(width, height)` instead of `width` alone (a tall/narrow print was
  sizing stars off its narrow axis only), and element counts scale off canvas area relative
  to the studio's actual default resolution (3840×2160) instead of fixed constants (a
  320×320 thumbnail was getting literally the same star counts as a 4200×5400 print).
  Count scaling is `sqrt(area ratio)`, not the raw ratio — tested against real renders and
  plain linear area scaling collapsed thumbnail-size renders to nearly nothing, since
  320×320 is ~1.2% of the reference area but the old fixed counts already looked
  reasonable there.
  - **Real bug caught and fixed mid-implementation**: the first version scaled each
    generation loop's *trip count* directly by the size factor. That desyncs `rng()`
    consumption across sizes — every layer generated after a size-scaled loop (radial
    field → star field → geometry → overlay, in that order) draws from a different
    position in the sequence depending on how many stars/gradients happened to be
    generated at that specific width/height. Confirmed live: **the same seed would gain or
    lose an entire geometry-shape layer purely depending on what size it was rendered
    at** — directly breaking the "mockup and its print are the same underlying piece"
    guarantee `renderArtwork`'s method-4 recompose-per-ratio design depends on. Fixed by
    always generating the *original fixed* count (exactly matching pre-fix `rng()`
    consumption, so every downstream draw lands in the same position regardless of size)
    and only **slicing** the result down to a size-scaled subset afterward — sizes at or
    above the reference resolution keep everything generated (unchanged density from
    before `v3`); only smaller canvases keep a reduced slice. Verified live with a script
    that inspects `generateArtwork`'s output directly (not just pixels): confirmed
    `radialFieldConfig`/`geometryConfig`/`overlayConfig` presence is now identical for the
    same seed across thumbnail/moderate/studio-default/tall-print/print sizes, both for a
    seed with geometry on and one with it off.
  - Also verified visually across the same five sizes, isolating the star layer alone
    (radial field/geometry/overlay temporarily forced off in a local test, then reverted)
    to judge density without other randomized layers reshuffling alongside count changes.
  **Consequence, accepted deliberately:** this still changes output for every existing
  seed (the fixed-then-slice approach preserves rng() *position* consistency across sizes
  for `v3`, but `v3`'s formulas still differ from `v2`'s) — old `v2` saved designs render
  differently now and fail render-service's version check for printing until re-saved.
  Same treatment as pre-seed (`v1`) designs already got — best-effort only, not a
  blocker, and nothing is live to real customers yet so the timing cost is low.
- **The aspect term is CLAMPED at 1, and "Artwork scale" is a per-order choice
  (2026-07-29, `GENERATOR_VERSION = 8`, Aaron's ask after seeing a real shorts mockup).**
  `getElementSizeScale` multiplied the canvas's short edge by `(aspect/16:9)²`, which was
  tuned only on *portrait* shirt panels (0.72 → 0.52) and pulls just as hard the other way —
  the wide side was never validated against a product, only against an export you view as one
  whole frame. On the mesh shorts sheet (11250×4350, aspect 2.59, the widest canvas in the
  catalogue) it *enlarged* elements 2.12×, sizing them at **2.78× the width of one leg panel
  where a t-shirt front sits at 0.52×** — a 4× inconsistency, plus a knock-on colour bug:
  oversized translucent shapes stack and wash the garment toward white, which is why the
  mockups read pale pastel while the studio artwork was vivid. Fixed by clamping the term so
  it may shrink elements but never enlarge them. **It binds on exactly two canvases in the
  whole catalogue** — the shorts and the bomber's `details` strip (7950×2700) — since every
  other product, the 16:9 studio canvas, and all three export ratios already sat at or below
  1 (verified: 23 of 25 catalog canvases numerically unchanged; 9/9 real render hashes
  byte-identical vs. a build of the previous commit).
  **This bump does NOT invalidate stored thumbnails** (unlike v6→v7): they render square,
  square is below the clamp, and the hashes match — so no `backfill-thumbnails.mjs` run was
  needed. Don't assume the operational rule above applies to every bump; check first.
  Alongside it, `renderContext.sizeFrame` measures element sizes against ONE
  separately-visible panel instead of the whole sheet, for printfiles that get physically cut
  (`PRODUCT_MOCKUP_CONFIG`'s `legPanel`: mesh shorts `0.250 × 0.926`, joggers
  `0.276 × 0.989`, flood-measured off Printful's own CAD sewing templates — the shorts leg is
  2812×4031px/18.7″×26.9″, aspect 1.43, nearly a t-shirt front; the joggers leg is
  2730×8009px, aspect 2.93). Three things worth not re-deriving:
  (1) **The frame is FRACTIONS of the canvas, never pixels.** A mockup renders at
  `capMockupRenderSize`'s capped dims while the print file renders at the printfile's true
  dims; only a relative frame makes both compose identically.
  (2) **The clamp applies to the panel route too**, which is what keeps a tall narrow panel
  honest — unclamped, sizing to the joggers' 2.93-aspect leg would reintroduce the exact
  blow-up this exists to fix.
  (3) **It covers `coherentSize`, not just `getElementSizeScale`'s callers.** Scaling only
  stars and chaotic shapes left the option a no-op for high-coherence designs, whose lattice
  IS the design and kept spanning the sheet while everything around it shrank.
  Surfaced as **Artwork scale — Full sheet (default) / One leg** in ProductPage's Print
  options disclosure; labels name the MECHANISM because the two products get different
  amounts of change from the same choice (wide leg vs. tall leg), so any label promising a
  fixed visual outcome would be false on one of them — same lesson as the Back panel copy.
  Per-order render context, never persisted; in `useMockup`'s cacheKey and the render cache
  key (front and back share a printfile id, so without it the panel render would be served
  the sheet one and the choice would silently do nothing). Consumes **zero** `rng()` — counts
  and structure are identical, only sizes change.
- **No absolute pixel constants in a size formula — `GENERATOR_VERSION = 9` (2026-07-29,
  same day as v8).** `GenerateGeometricShape`'s chaotic-shape minimum was `150 + round(rng() *
  getElementSizeScale(...) / 3)`. That `150` was documented as "an intentional absolute minimum
  (avoids degenerate near-zero shapes at tiny sizes)"; the intent was fine, the mechanism was a
  real bug. **Everything else in that formula is resolution-relative, so an absolute term makes
  a design's composition depend on the pixel size it happens to be rendered at** — which
  directly breaks the guarantee that a mockup and its print are the same piece, since previews
  render through `capMockupRenderSize` while print files render at true printfile dimensions.
  Previews therefore showed systematically LARGER shapes than the print. Worst on the mesh
  shorts, whose 11250px sheet caps to 2000px — a **5.6× ratio, the largest in the catalogue**
  (a t-shirt front is 2.7×): the first shape spanned **37.6% of the sheet in the preview against
  22.9% in the print, +65%**. It also explains those mockups reading washed-out pastel —
  oversized translucent shapes stack toward white, the same symptom that drove v8, but from an
  unrelated cause.
  **How it was found, worth repeating:** Aaron put Printful's own order view (which renders from
  the real print file) next to the live product page (a Printful mockup of our *capped* render)
  and saw "the same elements, but zoomed in." Two Printful mockups of the same design at
  different source resolutions is the comparison that exposes this class of bug; neither view
  alone can.
  Fixed by expressing the floor as a fraction of the size scale —
  `150 / REFERENCE_ELEMENT_SIZE_SCALE` (new export in `scale.js`, = 2160). Things worth not
  re-deriving:
  (1) **The two terms are rounded separately**, matching the old `150 + Math.round(...)`, so the
  studio's own 3840×2160 is **byte-identical**. Rounding the sum instead would differ by up to
  1px there and give up that guarantee for nothing.
  (2) **Consumes the same single `rng()` draw**, so counts, structure and every downstream layer
  are untouched — only chaotic-shape sizes move.
  (3) **A full-coherence design is completely unaffected**, at every size: at coherence 1
  `shapeSize` collapses to exactly `coherentSize`, so `chaoticSize`'s weight is 0.
  (4) A swept check found this was the **only** absolute pixel constant in a size calculation —
  star sizes are all `sizeScale / k`, the radial field is `getSizeScale / 2`. (The
  `-100 + rng() * width + 100` patterns in `GenerateStarField`/`StarField` are positions and
  cancel algebraically; left alone deliberately.)
  Verified: composition is now invariant across pixel sizes *within* an aspect family — max
  shape-size error **2.17%** (rounding in `pointsArray`) across 4 designs × 2 frames × 4 sizes,
  down from +65%. Cross-*aspect* differences are intended (recompose-per-ratio) and a first
  version of that test wrongly compared across aspects and reported a meaningless 159%.
  **This bump DOES invalidate stored thumbnails, and the backfill must run with NO
  `--generator-version` filter** — see the operational-rule bullet in the Supabase section.
  **Verified in production, 2026-07-30** (real live order `c15d1c8d` / Printful `169226286`,
  mesh shorts L): the back print file is an exact horizontal mirror of the front — 0 differing
  subpixels of 195,750,000 at the true 11250×4350 — and carries geometry, with the front
  matching a local v9 "Detailed" render at RMSE 0.45 against 68 for geometry-off and 93 for
  Oversized. See `TODO.md`'s go-live step 6 for the full check list, including the two things
  worth repeating next time: **`flyctl status` to confirm ALL machines took the release** (a
  split release fails roughly half of checkouts intermittently, the nastiest symptom available)
  and the free draft-order check on any product whose submitted payload changed.
- **Star field contrast — `GENERATOR_VERSION = 10` (2026-08-02, Aaron: the stars "fade into
  the background too much and never really pop except every now and then").** THREE causes,
  and fixing any one alone leaves the complaint standing:
  (1) **Blend.** `config.secondBlend` was a uniform pick from all eight `BLEND_MODES`, so 6 of
  a 16-seed sample composited the layer under a mode that erases a star of the kind that design
  wanted. `starBlendMode` now picks from a set chosen by the backdrop, with a 10% tail on the
  fully unbiased pick so the old range of looks stays reachable.
  (2) **Colour, the one that isn't obvious.** The stars are TINTED by the star field's own
  internal gradient — `StarField` composites it through the sprite alpha with
  `destination-atop` — and with a user palette that gradient was `colors.reverse()`, i.e. **the
  background's own palette**: same hues, same lightness, directly on top of each other. So a
  seed could roll `screen` and still vanish.
  (3) **Count and size.** Fixed per-tier trip counts 5/50/200 → 7/90/450 (255 → 547 sprite
  stars at full size), with every tier's size ceiling cut and its size draw skewed toward small.
  Still fixed and size-independent — the `getCountScale` slice is what varies with canvas size.
  **Three things here were reasoned wrong first and corrected only by looking at real renders.
  Don't re-derive them the wrong way round:**
  - **Chroma is the lever, not lightness.** `contrastPalette` first drove lightness hard toward
    a target of 82. Aaron rejected it on sight ("silly and washed out... near white and
    boring"): raising lightness necessarily drains a colour toward white, and a lightening blend
    on top finishes the job. The reference this generator came from is a Hubble plate
    gradient-mapped against the background's gradient running the other way — fully saturated
    yellow-green/cyan/magenta at MID lightness. It now pushes saturation to 96 and confines
    lightness to a **30–56 band**, with the direction (34 or 52) picked by the backdrop.
  - **Perceived luminance, not HSL lightness, decides the direction** (`meanLuminance`, sRGB
    relative luminance; threshold `BRIGHT_BACKDROP = 0.42`, exported so `starBlendMode` and
    `contrastPalette` cannot drift apart). HSL rates pure green at exactly 0.50 — the same as
    mid grey — so a searing green backdrop was classed as "mid" and handed light stars. By
    luminance it is 0.72 and correctly gets deep ones. Caught on seed `aa11bb22`.
  - **`screen` and `hard-light` are excluded from the blend sets entirely**, which reads as
    backwards on a dark backdrop until you look: both blow a saturated mid-lightness star out to
    a white core, and they were the single biggest contributor to the washed-out result.
    `source-over` takes **three of four slots** in each set because it draws the star's own
    colour untouched. Note the sets are chosen from MEAN luminance while washing is driven by
    LOCAL luminance, so a gradient with one light corner can still wash there — that asymmetry
    is why source-over is weighted this heavily rather than trusting the mode.
  **Spectrum roll (added same session, Aaron: "the stars gradient never seem to get too
  colorful... I just want the possibility of extreme colorful starfields, rarely").**
  `SPECTRUM_CHANCE = 0.14` of auto-palette designs sweep **130–260°** of hue instead of the
  usual tight cluster around the background's complement. The old **10–35° cap was not
  arbitrary and was not wrong about its evidence** — a wide spread genuinely did wrap the last
  stop back onto the background's own hue — but it mistook a property of `randomPalette`
  walking stops FORWARD from the anchor for a property of wide spreads. `randomPalette`'s new
  `centered` option spaces them symmetrically around the anchor, so even a 260° sweep keeps
  every stop ≥50° off the background hue. **Capped at 260, not 360, deliberately**: a full
  sweep necessarily passes through the hue it exists to contrast with. One unconditional
  `rng()` draw. It reaches only auto-palette designs — with a real user palette
  `GenerateLinearGradient` takes its `colors.length > 0` branch and neither `hueBias` nor
  `hueSpread` has any effect, which is correct.
  Sizes: `ABUNDANT_CHANCE = 0.15` opens the ceiling for the rare lush design; otherwise
  `Math.pow(rng(), k)` skews each tier's already-taken draw toward the small end (no extra
  draw). Measured over 400 seeds at 3840×2160, the largest star in a design is a median **14%**
  of the short edge. v4's widening of the xl tier was fine for 5 stars and does not survive 7
  next to 90 large ones.
  **THE SIDE STREAM IS LOAD-BEARING, and this was shipped wrong first (2026-08-02).** Every
  draw v10 adds comes from `makeRng(`${seed}-stars`)`, never from the shared `rng` — same
  discipline as `expandMonochromePalette`'s `${seed}-palette` and `generateLabelMark`'s
  `${seed}-label`. The first version drew from the shared stream, and because a star costs
  THREE draws (size, x, y), raising the counts was **+876 draws** sitting upstream of
  `geometryChance`/`overlayChance` — so it silently rerolled the geometry coin for every stored
  design. Measured against all 45 real gallery rows: **13 lost their geometry layer outright**
  (Aaron, live: "the recent render change has completely destroyed the existing artwork...
  nothing we did should have touched the geometry layers at all"). Only 30 kept it, and only
  because 21 of those carry `settings.geometry.chance = 1`, which passes regardless of the draw.
  The tier loops therefore run the FIRST `XL_BASE`/`LARGE_BASE`/`MEDIUM_BASE` (5/50/200 — v9's
  exact counts) off the shared `rng` and every star beyond that off `starRng`. **Never move a
  whole loop to one stream**: all-`rng` reintroduces the bug, and all-`starRng` shifts the
  sequence just as badly by REMOVING draws. The `_BASE` constants are the shape of v9's
  main-stream consumption — add stars by raising `_TOTAL` only.
  Re-verified against all 45 stored designs x 3 sizes: composition (background, radial field,
  geometry, overlay, every blend but the star field's own) **identical to v9 on all 45**, geometry
  presence 43/45 exactly as before, star field changed on all 45.
  **General rule this establishes: a change that is meant to affect ONE layer must not draw from
  the shared stream at all.** The main sequence is a shared resource, and `GENERATOR_VERSION`
  does not protect stored designs from it — nothing renders a previous version.
  Verified: blend, layer presence, geometry-shape counts and star colours are identical across
  320²/2000²/3840×2160/3150×5550/6000² for four seeds, so the mockup-equals-print guarantee
  holds. Comparison artifact (16 seeds, drag-wipe, real pipeline under `@napi-rs/canvas`):
  https://claude.ai/code/artifact/4c487348-f890-4d7a-a5dd-161c3ced0ed6
  **This bump needs BOTH follow-ups** (unlike v8): redeploy render-service, and re-run
  `backfill-thumbnails.mjs` with **no** `--generator-version` filter — it changes output for
  every stored design regardless of what version it was saved under, same as v9.
  Also note `DisplayCanvas`'s two star-only animation-overlay call sites pass the real
  `meanLuminance` of their frames' background; left at the default they'd get a different star
  treatment than the frames they overlay.
- **`legSymmetry` — the centre-front seam mirror (2026-07-29, Aaron's idea, same session).**
  `renderArtwork` optionally reflects the finished raster's LEFT half onto its right, so the
  two leg panels become mirror images and the pattern meets itself at the centre-front seam
  instead of restarting. Applied last, after every layer is composited — same single-shared-
  compositor reasoning as `mirrorX`, so browser mockup and Fly print file mirror identically
  with one implementation. **The geometry layer already mirrored itself** (GeometricShape's
  `legLayout: 'mirror'`, the default here since 2026-07-25); the visible discontinuity was
  the star field, radial field, gradient and overlay, which run straight across the sheet.
  Three things worth not re-deriving:
  (1) **It only lands a matching seam because the leg panels are symmetric about the sheet
  centre** — measured at 0.158–0.408 / 0.592–0.842 on the shorts (exact reflections about
  0.5) and inner edges 0.468/0.532 on the joggers. A product without that symmetry needs a
  different transform, hence the `twoLegCanvas` gate. Verified: max subpixel delta across the
  join is **0**.
  (2) **`legLayout` is NOT made irrelevant by it** — this was reasoned wrong first and caught
  by measuring. "Only the left half survives, and both options put a copy at `width/4` inside
  it" ignores that these shapes are large enough to cross the centre: `'mirror'`'s
  `3*width/4` copy bleeds back LEFT past `width/2`, so it changes the surviving half too.
  Both controls stay visible.
  (3) **No `GENERATOR_VERSION` bump** — opt-in, default off, consumes no `rng()`, and
  off-output is byte-identical (verified). But render-service must still ship BEFORE the
  frontend: it ignores an unknown field, so a frontend sending `legSymmetry` against an old
  bundle shows a mirrored mockup and prints an unmirrored garment, with no version check to
  catch it — the same hazard as the `density` setting.
  Surfaced as **Leg symmetry — Each leg its own (default) / Mirrored legs**, its own row
  rather than folded into Artwork scale so the two compose. Labels avoid a bare "Mirrored"
  because `legLayout`'s row already uses that word for something narrower (the shape only).

### Server-side print rendering: `render-service/` — built, deployed, wired into checkout, live-verified
`render-service/` (new top-level dir, separate from the Vite app) runs the actual,
unmodified `generateArtwork.js`/`renderArtwork.js`/`Generate*.js` files in plain Node —
**no headless browser** (Puppeteer/Chromium were both considered and rejected: a managed
screenshot API is a recurring per-render vendor bill the project owner explicitly doesn't
want; a real browser needs a ~1GB+ RAM host for something this can now do in ~1GB, see
memory note below). Verified this session, with real test code against real output (not
assumed): every `globalCompositeOperation` this app uses, gradient rendering, and the one
non-Canvas2D dependency (`GeometricShape.js`'s use of createjs/EaselJS) all render
correctly under `@napi-rs/canvas` (Skia-backed, same engine real Chrome uses) plus
`render-service/shim.js`'s `document`/`window`/createjs polyfill.

- **A real bug was caught and fixed via this work**, independent of the render-service
  project itself: `GenerateLargeRadialField.js:18` sets `radGrad.alpha =
  rng().toFixed(2)` — a **string**. Browsers silently coerce that to a number when
  assigned to `ctx.globalAlpha`; `@napi-rs/canvas` doesn't (leaves `globalAlpha` at its
  default of `1`). Fixed in `LargeRadialField.js` with `Number(...)`, matching the
  coercion `renderArtwork.js` already does for `overlayAlpha` — verified via pixel diff
  against a real Puppeteer-captured browser screenshot (0-1000ppm scratch harness, not
  committed) that this closes the gap from a 250/765 average pixel difference down to
  ~1/765 (PNG rounding noise). This bug was latent in the browser-only renderer the whole
  time, just never surfaced because browsers tolerate it.
- `render-service/build.js` bundles `generateArtwork.js`+`renderArtwork.js` (via esbuild)
  into `render-service/generated/render-lib.js` before each run/deploy — **not a code
  port**, just resolving Vite-style extensionless imports that Node's native ESM loader
  can't handle; the executed logic is byte-for-byte the same as what ships to the
  browser. Re-run `npm run build` in `render-service/` after any change to `src/render`.
- **Deployed to Fly.io** (`chromaforge-render.fly.dev`, `iad` region, scale-to-zero) and
  **live-verified end to end** (2026-07-01): a real `onBuyNowClick` through the actual app
  produced a `print_file_urls` entry at **3150×5550px** (true print resolution — the old
  capped client-side path tops out at `RENDER_CAP = 1200`), confirmed by downloading the
  real uploaded file and checking its pixel dimensions, not just that the request
  succeeded. The Dockerfile's build stage needed `COPY src/components/Canvas` added (it
  only copied `src/render`, but `generateArtwork.js`/`renderArtwork.js` import from
  `../components/Canvas/*` — missed until a real Docker build surfaced it, since the local
  `npm run build` sanity check runs inside the full repo checkout and never hit the gap).
  `fly.toml`'s `[build] dockerfile` path resolves relative to `fly.toml`'s own directory
  (`render-service/`), not the repo root, despite `flyctl deploy`'s own `--dockerfile` flag
  docs implying otherwise — confirmed via flyctl v0.4.63; the file's header comment
  reflects the working invocation.
- **Real capacity bug, not just a deploy-config one**: the initial 512MB Fly machine size
  got OOM-killed mid-render on a real product's printfile spec (confirmed in Fly's logs —
  `anon-rss:412116kB` at kill time). Some printfiles run up to ~6000×6000px; the raw RGBA
  buffer alone is ~144MB before Skia/Node overhead and PNG encoding headroom. Bumped to
  1024MB in `fly.toml` and reverified live — no further OOM kills. If future products push
  printfile sizes higher, watch for this failure mode again (Fly logs show
  `Out of memory: Killed process ... (node)` distinctly from any application-level error).
  **This recurred and got fixed for real, 2026-07-05**: `render-print-file`'s dimension
  check (`MAX_DIMENSION = 6500`, per-axis only) turned out to be a real bug in itself —
  it rejected several real starter-product printfiles that are legitimately elongated but
  not actually huge in total pixels (mesh shorts 11250×4350, joggers 9750×8100, sweatshirt
  5037×6600, track jacket 6600×6900), and even for cases it did allow, it measured the
  wrong thing (the sweatshirt's 33.2Mpx got rejected on its height axis while the hoodie's
  36.0Mpx — more total pixels, just squarer — passed fine). Replaced with a total-pixel-area
  cap (`MAX_PIXELS`, what actually bounds memory) plus a much looser per-axis sanity ceiling
  (`MAX_AXIS`). Raising that limit then genuinely OOM-killed a live mesh-shorts checkout at
  1024mb (`anon-rss:1905132kB`, right at a since-abandoned 2048mb ceiling too —
  `shared-cpu-1x` caps out at 2048mb regardless of configured value, confirmed live via a
  rejected `flyctl deploy`; needed `performance-2x` for real headroom). Now at 4096mb, with
  an explicit `global.gc()` forced after every response (`--expose-gc` on the Dockerfile's
  CMD) — working theory is `@napi-rs/canvas`'s native (non-heap) buffers outrunning V8's own
  lazy GC between two large sequential renders on one warm machine, not any single render
  alone needing this much. Checkout renders were also switched from sequential to
  concurrent per placement (`renderAndUploadPrintFiles`, dedup-safe via caching the
  in-flight promise, not just the resolved URL) to fix a genuinely slow "preparing
  checkout" — only safe alongside `fly.toml`'s `[http_service.concurrency]` hard-capped at
  1 request/machine, so concurrent large renders spread across the 2 machines already
  provisioned instead of stacking on one (which would reintroduce the same OOM, worse).
  **None of this was actually the root cause of the checkout failures that prompted it,
  though** — see the next bullet, and `TODO.md`'s "Blocking launch" section for the live
  details/evidence.
- **Printful order failures: root cause was the `label_inside` placement on the v2-beta
  ORDERS API, RESOLVED 2026-07-15 by porting `stripe-webhook` to the stable v1 orders
  API** (the original "production can't handle these print-area sizes" theory, and the
  later "not fixable from this codebase" conclusion, were both disproven). History: real
  orders on v2 would go `failed` ~10-40s after creation via Printful's async
  file-processing (placements silently emptied, "Failed to process design") whenever the
  order included `label_inside`; the exact same product/placements/files process cleanly
  on v1 — proven via controlled v1 draft orders (166981022: all 8 zip-hoodie placements
  incl. the real label mark, all `ok`) and a full live e2e checkout through the ported
  webhook (166989163). Labels are submitted normally again; no placement filtering.
  **Mockups moved to v1 too, 2026-08-21 — nothing customer-facing depends on the beta any
  more.** They had stayed on v2 only because they worked there, and the code's stated reason
  for choosing it ("every v1 render came back Internal Server Error for our all-over-print
  products — v1's mockup generator predates AOP/cut-and-sew") was **re-tested and is no longer
  true**: all 15 products render on v1. Things worth not re-deriving:
  (1) **v1 is 1.4–3.9× faster, and far steadier.** Three repeats each, create→completed:
  t-shirt 6.6s vs 17.0s, zip hoodie 8.9s vs 32.9s, mesh shorts 4.6s vs 17.6s, pillow 6.7s vs
  9.0s. **v1 barely scales with placement count** (4→6 placements costs it 2.3s and cost v2
  16s) and varies ±0.09s where v2 swung 28.6–35.1s on the identical request.
  (2) **Mockup style ids are GONE, and with them a whole class of silent drift.** v2 needed a
  hand-maintained style pair per product and per VARIANT on the pillow and bandana, because
  Printful restricts styles to variants — exactly how every pillow size but 18″×18″ broke in
  2026-07. v1 picks its own camera angles. `check-printful-catalog.mjs`'s checks 5 and 6 were
  deleted for the good reason: the failure is now unrepresentable, not merely unchecked.
  (3) **Default output is four ON-MODEL views** (front, back, both three-quarters) at no extra
  time cost — 6.6s either way, measured. Aaron's call. `option_groups: ["Flat"]` reproduces v2's
  old flat lay near-exactly (**RMSE 2.72**, 0.29% of pixels differing by >25) if it's ever
  wanted back. The three-quarter views are the only ones that ever show a customer their
  **sleeve** artwork, which no flat style photographs.
  (4) **Shape differences that bite.** `position` is REQUIRED (400 "Position field is missing"
  without it) — built client-side by `buildMockupFiles` from printfile specs the browser already
  holds, so it costs no extra round trip. `product_options` must be a JSON **object**
  (`{stitch_color:"white"}`); v2's array of `{name,value}` 400s, and `options` is a different
  thing entirely (a variant filter — sending stitch_color there fails with "No variants to
  generate"). No `X-PF-Store-Id`. Polling is by `task_key`.
  (5) **The Edge Function normalizes the response** so the client never sees v1's
  `mockups[]`/`extra[]` split: one ordered list, **de-duplicated by URL** (on the zip hoodie all
  six placements collapse onto two photos), front first, with labels made unique because
  different photos can share a name (the shorts return two distinct "Front" images).
  (6) **Rate limits are identical AND SHARED** — 10/60s on create for both versions, verified by
  alternating v1 and v2 creates inside one window and watching a single counter go 7→6→5. So the
  migration buys no headroom, `GLOBAL_RATE_LIMIT = 10` stays correct, and a phased dual-run
  would compete with real customers.
  (7) **Not fixed by this:** the 2026-08-19 Storage-fetch hang (the file fetch is very likely
  shared infrastructure). **Newly possible because of it:** the mesh shorts' `back` panel and the
  track jacket's `details` strip, which v2 cannot express at all. **The shorts' back landed
  2026-08-29** (Aaron, on seeing the leg-wrap mockups: "it's odd that the shorts mockup on v1
  doesn't have a back shot now") — 693's `placements` is `['front', 'back']`, confirmed against a
  real v1 task first: two real photos come back, and the back is the mirrored render with the side
  seams meeting across it. Until then the shorts were the one product in the catalogue whose back
  panel a customer could buy without ever seeing. **The track jacket's `details` strip landed the same day**, once
  the catalogue-wide audit below turned it up as the only remaining gap: retested on v1, the task
  completes with all six placements, so the v2 restriction is simply gone. Note the previously
  recorded symptom was wrong in detail — it was inferred from the bomber (390) and described a
  blank *hem*; measured on 801 it is the **collar band**, 929 px of the front photo. Both follow-ups
  from the migration are now closed.
  **Deploying it was a BREAKING contract change in both directions**, and the way out is worth
  remembering: rather than land the function and the frontend in the same instant (impossible when
  the frontend ships via a GitHub Action), the function was taught to speak BOTH shapes for one
  deploy cycle — legacy `placements` converted server-side, and both responses carrying the
  normalized shape plus the old `data: [...]` envelope. **That shim was removed 2026-08-21 once
  the new bundle was live** and is gone from the function; the technique is the reusable part.
  **Five follow-ups landed the same day, all found by Aaron testing by hand or by the new checker:**
  (1) **The bucket hat submits all four faces now**, not just the two outside ones. v1 returns every
  camera angle a product has, so the four inside views came back as blank white hats — and the
  exclusion's original justification had expired, since v2's inside styles returned images
  byte-identical to the outside ones. `secondaryDesign` is threaded into the mockup, its cache key
  and the sync effect, so **picking a second artwork now changes the preview** (it previously
  changed no pixel). Nearly free: all four faces share printfile 410, so one design resolves to one
  cached render. With a single design the inside views are suppressed as duplicates — 4 thumbnails,
  not 8.
  (2) **`hideUnsubmittedViews`** drops views of placements we sent no artwork for, derived from the
  product's own placement list rather than hardcoded titles.
  (3) **The mockup cache key carries the variant COLOUR** (not its id — sizes are meant to share a
  photo). Both windbreaker colours share printfile ids, so they collided on one key and switching
  colour silently restored the previous photo. Worst there because that product's two "colours" ARE
  the stitching choice, so the control looked completely inert. Pre-existing, not migration-caused.
  (3b) **...and, on a product Printful photographs PER VARIANT, the variant id too (2026-09-09,
  Aaron: the bandana's third photo is "sometimes the man I chose, and sometimes a cute dog").**
  "Sizes share a photo" is true for a garment and false for the bandana (630), whose three sizes all
  print from printfile **380** — so every component of the key matched and ONE cached preview served
  all three. Whichever size happened to be selected when the preview was first generated decided the
  whole filmstrip, and every later size change silently reused it; `sync` finds the same key and
  leaves the strip standing. The photos genuinely differ, measured on real tasks: the flat lay is
  shot **TO SCALE** — the bandana fills **37.0% of the frame at S, 57.6% at M, 80.7% at L** (RMSE 89
  S vs L) — the detail macro maps the design at a different scale (RMSE 30), and **"Lifestyle 2" is
  three separate photo shoots, one per size** (each pair RMSE 95–119, so no two are near-repeats): a
  French bulldog at S, a man wearing it as a face covering at M, a man in a denim jacket at L. So a
  customer picking L was shown the S bandana at under half its size, with a dog on it.
  Four things worth not re-deriving:
  (a) **The discriminator is `restricted_to_variants`, and it is DERIVED, not listed** —
  `PER_VARIANT_MOCKUP_PRODUCTS` in the generated style table, swept by
  `build-mockup-style-groups.mjs` from a free catalog read per product (no mockup tasks, which is
  what lets `--regenerate` produce it). A product Printful later re-photographs per size is picked
  up on the next build instead of silently keeping a stale preview. Exactly two of eighteen: the
  pillow (83) and the bandana (630) — the same pair whose per-variant style ids broke under v2, and
  the same fact the builder already used to decide it must walk every variant.
  (b) **The pillow was never affected and is in the set for correctness, not as a fix.** Its five
  sizes each have their OWN printfile (1701/1702/32/72/214), so the key's placement signature
  already separated them — verified with real per-variant data: 3 distinct keys before AND after.
  The tote (274) is one size in three colours, so the colour discriminator already covered it. **The
  bandana is the only product in the catalogue where the mockup varies by size and nothing in the
  key said so.**
  (c) **It costs no automatic mockup tasks.** `sync` clears to idle on a key miss rather than
  generating, so a size change on those two products needs another Generate click — exactly what a
  colour change already does. Every other product keeps sharing one preview across sizes: measured
  against the previous commit with the real `cacheKey` extracted from both builds, **16 of 18
  products' keys are byte-identical** and a t-shirt's S and 2XL still resolve to one key.
  (d) **No `VIEW_POLICY_VERSION` bump.** The key changes for exactly the two products affected;
  bumping would throw away every other product's stored preview to fix a bandana.
  (4) **View labels are collected first and named second**, with every name Printful uses reserved
  before any suffix is handed out. Counting occurrences collided with Printful's own numbered
  titles ("Front", "Front 2") and produced "Front 2 2" on all 14 windbreaker variants.
  (5) **The filmstrip is `components/ui/ScrollStrip.jsx`** — one row, a fade on whichever edge is
  actually hiding something, and a **draggable** scrollbar (4px visual inside a 26px grab zone).
  A non-interactive progress bar was prototyped and rejected because Aaron went to grab it: if it
  looks like a scrollbar it has to be one. `flex-wrap` was tried first and rejected too — 8 wraps
  to a tidy 4+4 at 360px, but 5 orphans one and 8 at 390px breaks a ragged 5+3.
  - **Mockups submit exactly what an ORDER submits — every placement, no curation (2026-08-29,
    Aaron: "all mockups should be sending all the same pieces that a final order sends").**
    `useMockup` and checkout now resolve the identical placement set through
    `mockupPlacementEntries`; `PRODUCT_MOCKUP_CONFIG`'s `placements` no longer has anything to do
    with what a preview asks for, and survives only as the geometry-checkbox list
    (`getGeometryPlacementOptions`'s fallback behind `geometryPlacementKeys`).
    **What the old curation was costing, all found the same day:** the mesh shorts' entire back
    panel; the track jacket's collar band (`details`, rendering blank white in every preview); and
    **every product's label placements** — including the shorts' `label_outside`, which is not a
    sewn-in tag but a **visible 3in patch on the front of the leg**. Customers were buying it
    unseen. Measured on a controlled pair (identical artwork, identical variant, labels the only
    difference): the front photo changes by **9,333 px**, the back by **0**. That asymmetry is the
    whole point — `label_inside` really is invisible, `label_outside` really is not, and no
    reasoning from the placement's NAME would have separated them.
    **Two beliefs that justified the curation had silently expired at the v1 migration and were
    only found by retesting — do not reinstate a filter on their authority.** The bandana (630)
    was recorded as hard-rejecting `label_inside` with a 400; on v1 it is accepted and returns two
    views. The track jacket (801) was recorded as failing the whole task when `details` is combined
    with the sleeves; on v1 it completes. Both were true, of v2, and both outlived the API they
    described. **There are currently no placements any product rejects.**
    Three things worth not re-deriving:
    (1) **Cost is a duplicate photo, not a wasted task.** A placement no camera angle shows collapses
    onto an existing view and the Edge Function's URL de-duplication removes it, so the filmstrip is
    unchanged. What it does cost is render work: labels take the cheap client-side
    `generateLabelMark` path, but `label_panel`, `hood_inner`, `facing` and `inside_pocket` are
    full-size printfiles and add a cached render each on the products that have them.
    (2) **A filter is still expressible, but it belongs in `mockupPlacementEntries` alone**, per
    product, with a reason and a retest date — never at a call site. A filter means a customer can
    buy a piece they were never shown, so it needs to be visible to `checkCoverage`.
    (2b) **`label_panel` is slightly visible — but do not oversell it, and NO product's mockup
    shows an actual label.** Measured on the zip hoodie (controlled pair, identical artwork and
    variant): submitting it changes a **40x38 px wedge at the throat, 0.15% of the frame**, from
    blank white to printed, and changes the back photo by **0**. That is real and worth having, and
    it is also small enough that you have to be told where to look — a first write-up of this
    described it as a triangle of lining showing through the open collar, which reads as something
    a customer would notice, and it isn't.
    **The naming is the trap here.** `label_panel` is not a label: it is the hood/neckline lining,
    a full-size print panel that happens to carry a label-ish name. The actual brand-mark
    placements are `label_inside` and `label_outside`, and of those only `label_outside` is ever
    photographable (the shorts' 3in leg patch). **A sewn-in neck tag has no camera angle on any
    product and never will**, so "why doesn't the mockup show the label?" has the answer "because
    it is inside the garment", not "because we don't submit it". Printful's ORDER view shows every
    label because it lists the FILES, one per placement; the mockup generator returns PHOTOS.
    The generalisable half stands: the two label-named placements on one product are opposite
    cases, and no reasoning from a placement's NAME predicts whether a camera can see it — only a
    controlled pair does. The same panel is on the hoodie (388) and sweatshirt (320), which now
    submit it too, but **neither has been measured** — inferred, not verified. This changes only
    the PREVIEW: `includesGeometry` still forces geometry off on `label_panel`, and the real order
    always printed it.
    (3) **`hideUnsubmittedViews` is now inert** (nothing is unsubmitted, so its hidden-word set is
    empty and it returns its input). Keep it: it is the safety net for exactly the case where a
    future exclusion does get added, and it is what stopped the bucket hat returning four blank
    white photos when its inside placements were unsubmitted.
    **It broke view NAMING, which is customer-facing, and the fix is in `printful-mockup`'s
    normalisation (mirrored in the checker).** Two faults, found by reading the checker's own view
    titles rather than by any assertion: `PLACEMENT_LABELS` had no entry for the three label keys,
    so the fallback put the raw string `label_inside` on a filmstrip tab; and naming is FIRST-WINS
    by URL, so on the track jacket a photo **of the jacket** came back named `label_outside`
    purely because that placement happened to be ordered first. Label placements are now pushed
    last (`LABEL_PLACEMENTS`), so when several placements share one photo the name comes from the
    panel the photo actually shows, and the three keys have real labels (Inside label / Outside
    label / Lining). `check-printful-mockups.mjs` now fails on any view whose name is a raw key
    from `available_placements` — keyed off the real key list, not a regex on "label", so a
    placement Printful adds later is caught the same way.
  - **A mockup asks for three style TIERS in ONE task — the garment FLAT, its PRODUCT DETAILS, and
    one ON-MODEL group — and shows them in that order** (`src/lib/printfulViewPolicy.js`; two tiers
    from 2026-08-29, the model tier added 2026-09-07 on Aaron's ask for on-model shots "after" the
    existing ones, without spending a second mockup call). Every product asks for the same three, so
    a filmstrip reads identically across the shop and nothing is derived from how a given product
    happens to be photographed. Each tier contributes AT MOST ONE group; the patterns inside a tier
    are a preference order, not a list to collect. `Default` is the non-apparel synonym for `Flat`
    (pillow, tote), and the model tier needs several patterns because no single name covers the
    catalogue: 14 of 18 publish `Men's`, the women's tee `Women's`, the pillow `Person`, the tote
    `Standing`.
    **The structural problem that kept this to two groups for a year is REAL and still true** — do
    not conclude from the tier existing that it went away. **Ask v1 for several groups in one task
    and each placement's photo comes back as an untyped `mockup_url` primary, with `option_group`
    present only on the `extra` entries**, so the most important photos — the front, the back —
    arrive saying nothing about what they show. Re-measured 2026-09-07, and the tempting lever does
    not work either: `["Flat","Product details","Men's"]` and `["Men's","Flat","Product details"]`
    give **byte-identical** assignment on the sweatshirt, so **request order does not decide which
    group owns a placement's primary** — Printful has its own fixed notion. Four ordering heuristics
    were tried against real responses and every one left some product jumping between flat lays and
    model shots; the worst, inferring "the group missing this angle", handed every primary to Product
    details and turned the track jacket's whole strip into detail shots. **Filenames are not a
    substitute and were checked**: the flat back and the on-model back are both
    `...-white-back-<hash>.jpg`.
    **WHAT UNLOCKED IT: `generator_mockup_id`, which is on every photo — primary and extra alike —
    and is STABLE across tasks.** So asking for ONE group at a time LEARNS exactly the classification
    a combined task refuses to state, and the learned table then places every photo in a combined
    task exactly, with no inference. Measured on the track jacket: `["Flat"]` returns 57206/57214,
    `["Men's"]` returns 57252/57260, and a task asking for both returns **those same four ids** as
    untyped primaries. Same on the sweatshirt (2291/2292/2295/2296 across three separate tasks).
    That table is `src/lib/printfulMockupStyleGroups.js`, built by
    `scripts/build-mockup-style-groups.mjs` (one task per product per group, ~50 in total, ~6 min).
    **It is NOT the v2 `/mockup-styles` ids** — a different numbering entirely, checked: 0 of 7 ids
    matched.
    Seven things worth not re-deriving:
    (1) **The alternative was a SECOND TASK per preview**, and it was rejected on throughput, not
    effort: Printful's create limit is 10/60s shared store-wide, so peak preview capacity would have
    permanently halved. This costs nothing per preview.
    (2) **"No group" has two opposite causes and `rankView` is the one place that separates them.**
    An id the table does not know is real drift — the strip holds a photo nobody can place, and last
    is where it goes. But a response that could not be classified AT ALL (an Edge Function older than
    the table, which returns no `generator_mockup_id` for anything, or a product the table does not
    cover and so is never asked for model shots) means what untyped meant before any of this existed:
    a placement's own primary, i.e. a FLAT, ranked first.
    **This was shipped wrong first and Aaron caught it live**: ranking the second case last put the
    track jacket's four detail shots ahead of its two flats ("the two flats are no longer first as
    they need to be"), because he was running a new frontend against the not-yet-deployed function.
    A product with no `MODEL_GROUPS_BY_PRODUCT` entry is separately never asked for a model group, so
    it keeps the two-group strip it had.
    (3) **The gate is `MODEL_GROUPS_BY_PRODUCT`, not "is this product in the table"**, because those
    are different facts. 16 of 18 products get the model tier; the bandana has no suitable group, and
    the pillow's `Person` covers only 3 of its 5 sizes.
    (3b) **STYLE IDS ARE PER-VARIANT ON A PRODUCT WITH `restricted_to_variants` STYLES, and learning
    one variant is then not enough.** Exactly two products restrict styles — the pillow (83) and the
    bandana (630), the same pair whose per-variant style ids broke under v2 — and one free catalog
    read (`/v2/catalog-products/{id}/mockup-styles`) says which. The builder walks every variant for
    those and only the first for the other sixteen, so the cost stays ~50 tasks rather than 129.
    Shipped wrong first and caught live: the bandana's M and S returned ids learned from L, the flat
    was therefore unclassifiable, and it sorted BEHIND the Printful-tagged close-up (Aaron: "the flat
    is now second which feels wrong. it's closeup then flat"). Two corollaries. **A group that does
    not cover EVERY variant is never requested at all** — v1 answers a task for an uncovered variant
    with a 400 and the customer gets no preview — which is what keeps the pillow's `Person` out.
    And **`--variants=1` cannot see this class of bug**: only a run covering the restricted products'
    other variants can, and the checker's unclassified-view assertion is what catches it there.
    (3c) **View names are derived PER VARIANT, never pooled across them.** The common-prefix trim
    strips the product slug, and on a restricted product that slug carries the SIZE — so pooling two
    variants' filenames leaves it in, and the filmstrip reads "L Front" and "14x14 Back".
    (3d) **The builder MERGES into the table on disk, it does not replace it.** Writing the whole map
    from a `--products=` run deleted the other sixteen products, and a 429 mid-run deleted a group's
    ids while still writing a file that looked complete. (Recovered by downloading the deployed Edge
    Function — `npx supabase functions download printful-mockup` — since the generated file is the
    only copy and it is not committed until it is committed.)
    (4) **The de-dup key moved from group+title to `generator_mockup_id`, and it had to.** The old
    key could not tell a flat back from an on-model back — same title, both untyped — so one of the
    two was silently dropped, which is precisely the photo the model tier exists to add. The id is
    per style-view, so its repeats across placements are genuinely the same photo (it still solves
    the original track-jacket case: one flat back and three detail shots arriving six times over).
    (5) **The label is a SUFFIX — "Front on model" — and that is load-bearing, not wording.**
    `viewRank` orders a strip by matching the START of a title, so "On model — Front" would rank as
    unrecognised and the model shots would come back in whatever order Printful chose.
    (6) **Deploy the Edge Function BEFORE the frontend — this is not advisory, it was hit.** The
    frontend decides `option_groups`, so a new frontend against an old `printful-mockup` requests
    model shots that come back untyped with no `generator_mockup_id` to classify them by, and they
    interleave with the flats. `rankView` (above) is what keeps that merely untidy rather than
    scrambled; it does not make the ordering right, only the flats first.
    `VIEW_POLICY_VERSION` (now 14) invalidates persisted previews but does nothing about a stale
    function. Same hazard shape as render-service's.
    (7) **A longer strip blew the product grid open, and the cause was a latent layout bug this
    change merely triggered.** ProductPage's gallery column is a grid item, so it defaulted to
    `min-width: auto` and refused to shrink below its min-content width — and the thumbnail rail is
    a flex row of fixed 64px items, so its min-content is the entire strip laid out flat. Past a
    certain count the column takes space from its neighbour, and because the hero is `aspect-square`
    it grows in BOTH directions. Measured on the real built page at 1680px: 8 thumbnails give a
    638px hero, 16 give **1144px with the purchase column crushed from 426px to 132px**, 24 give
    1720px (Aaron, live, on the bucket hat with two artworks: "the entire image container seems to
    break open and take over the entire page"). Fixed with `min-w-0` on that column, which is what
    lets the `overflow-x: auto` rail scroll as it was always meant to; verified stable at 0/8/16/24
    thumbnails, and verified to FAIL at 16 with the class removed. **Any scroller inside a grid or
    flex item needs this** — the strip only fitted before because there were never enough views.
    (8) **`MAX_VIEWS` went 6 → 8**, because the track jacket alone needs exactly 8 (2 flat + 4 detail
    + 2 model) and would otherwise have had its model shots trimmed by the very cap meant to keep the
    strip short. Not raised further: ProductPage preloads every thumbnail at full mockup size
    (~154KB) before the strip appears, so each extra view is paid for in wait, on a phone.
    **Measure a real task before reasoning about what a filmstrip contains.**
    `/v2/catalog-products/{id}/mockup-styles` says which styles EXIST; only a task says what comes
    back, and the two disagree. Three rounds of fixes shipped against the catalog before one real
    task overturned the premise. A throwaway sweep — one task per product, first variant, raw
    responses saved to a file — then let four candidate rules be tested in minutes; build that first.
    **Still load-bearing, with one change:** a placement may not NAME a view unless it is a
    camera-visible panel (`NON_VIEW_PLACEMENTS` — labels plus `pocket`, `details`, `inside_pocket`,
    `hood_inner`, `facing`), or a photo of the jacket comes back labelled "Pocket". It used to be
    dropped outright; now, if the style table can name it, it is KEPT and named from the table
    instead. Dropping it cost the sweatshirt and the joggers their Product details shot the moment
    the model tier landed — those photos had been riding in on a sleeve placement, the model shots
    took those placements, and the only remaining copy sat under a label placement.
    **Measured before/after on all 18 products** (old two-group policy and old normalisation against
    the new, both strips built through the real helpers, compared by `generator_mockup_id` because
    URLs are per-task): **no product loses a single photo**, and the leading flats hold their
    position everywhere. Eight strips do change, and every change is a gain or a correction: 274
    gains Inside Pocket, 458 gains Inside, 320/693/784 gain the Product details shot described above,
    744 gains both a fourth detail shot and its real flat BACK (which had never been in the strip —
    what sat in that slot was a detail shot named "Back"), and 801's mislabelled "Left" turns out to
    be a detail shot and moves into the detail group where it belongs.
    **A view is named from the STYLE TABLE, not from the placement key it arrived under
    (`MOCKUP_STYLE_VIEWS`, same session, Aaron's go-ahead), and `VIEW_NAME_FIXUPS` is GONE with its
    cause rather than patched.** A placement key is not a statement about what a photo shows: 801's
    `front` placement returns the garment's back, which is why a hand-written per-product name swap
    lived in the policy for a year — and measuring found the same fault silently affecting the
    joggers (784) and crossbody (744), where two different flats both arrived on a placement labelled
    "Front" and one was shown as "Front 2". The table's name comes off Printful's own FILENAME, which
    is honest in every case measured, including the ones where the placement is wrong. That is what
    makes it a fix and not a second guess — and it is only trustworthy because the mapping is learned
    per id and pinned in the repo, where `check-printful-mockups.mjs` can see it drift. Deriving a
    name from a filename AT RUNTIME was tried years earlier and made things worse; this is not that.
    Measured over all 18: **801, 784 and 744 now read `Front | Back`** where two of them read
    `Front | Front 2`, and the reversible bucket hat's views finally distinguish
    `Front Outside`/`Front Inside` instead of calling both faces "Front" (which also keeps
    `hideUnsubmittedViews` working, since it hides on the word "inside"). **Extras keep Printful's
    own title**, which is authoritative for them — unlike a primary, an extra states its own view.
    **The pillow (83) still returns fewer views on some sizes**, because Printful marks styles
    `restricted_to_variants` — the same hazard that broke every pillow size but 18x18 under v2, and
    the same one that costs it a model tier. That is theirs, not the policy's.
  **`scripts/check-printful-mockups.mjs` exists because of all of this** — it generates a real
  mockup for **every variant of every product (129 as of 2026-08-28)** and asserts the pipeline
  end to end. Run it
  after any `PRODUCT_MOCKUP_CONFIG` change; ~18 min, needs only `PRINTFUL_API_KEY`.
  **It is also the drift alarm for the style table** (added 2026-09-07): it fails on any view no
  style group could name, listing the `generator_mockup_id`s, and the fix is to re-run
  `build-mockup-style-groups.mjs --products=<id>` — never to loosen the check. Unclassified photos
  still render, they just sort last, so nothing about this is visible from the site.
  **`--variants=N` samples the first N variants per product.** Every run leaves a file in
  Printful's library permanently (no delete or list API), so a full 129-variant sweep is not
  casual. Use the sample when what changed is a property of the PRODUCT (a placement list, an
  option, wrap geometry); use the full run when it could differ per variant (a size- or
  colour-restricted mockup style, per-variant printfile ids, anything touching the cache key's
  colour discriminator).
  **It gained `checkCoverage` on 2026-08-29, and the reason is worth internalising: two full green
  runs sat on top of real gaps.** Every other assertion in that file reasons about the views that
  came back for the placements we SUBMITTED — and the submission list was itself the thing under
  test, so a view nobody thought to request was invisible by construction. Worse, `checkVariant`
  calls `hideUnsubmittedViews`, which correctly hid the shorts' back view, and then asserted only
  `views.length > 0`: **the check ran the code that hides the evidence and reported green on what
  survived.** `checkCoverage` now compares the ORDER's placement set against the MOCKUP's, both
  from the real exported helpers, and allows no difference. It costs no mockup quota and was
  verified to FAIL on the day's real gaps before being trusted.
  **The general lesson, which is not specific to mockups: a checker that derives its inputs from
  the config it is checking can only ever confirm that config is self-consistent.** Something has
  to compare it against the world — and if the two things being compared can both come from the
  same call, the comparison is a tautology that passes forever. That is why "what a mockup
  submits" is one exported function (`mockupPlacementEntries`) rather than an inline call at each
  site: the checker imports the same one the app runs. It found (4),
  which hand-testing had passed over. Two things about it: it imports the REAL helpers (which is
  why `resolvePlacementEntries`/`buildMockupFiles`/`hideUnsubmittedViews` moved to
  `src/lib/printfulPlacements.js` — `lib/printful.js` imports the Supabase client and so cannot run
  in plain Node), and it must MIRROR the Edge Function's response normalisation, which runs in Deno
  and cannot be imported — same discipline as `_shared/compactDesign.ts`.
  **Full pass, 2026-08-21, all green:** catalog drift 15/15, mockups **114/114 variants**, draft
  orders 15/15 with every placement `ok`. What none of it covers: our artwork render, the Supabase
  upload, the Edge Function's auth/rate-limit gates, and all browser UI.
  v1 gotcha handled in the port: v1 hard-rejects some products without their required
  item option (zip hoodie needs explicit `stitch_color`) where v2 silently defaulted it —
  the webhook maps `order_items.product_options` `{name,value}` → v1 `options`
  `{id,value}`. Also: v1's `DELETE /orders/{id}` marks a draft `canceled` but leaves it
  visible in the dashboard, and failed orders have their files list emptied server-side.
  See `TODO.md`'s (now-resolved) "Blocking launch" item for the full evidence trail.
- `supabase/functions/render-print-file/index.ts` deliberately uses plain `fetch()` against
  Supabase's Auth (`/auth/v1/user`) and Storage (`/storage/v1/object/...`) REST endpoints
  instead of the `@supabase/supabase-js` SDK every other function uses — pulling in the
  full SDK (which drags in `realtime-js`'s Node polyfills) made this function's bundle step
  repeatedly time out on deploy (`Bundle generation timed out` / a `deno.land` fetch
  timeout inside `realtime-js`), confirmed reproducible across multiple attempts. No
  `deno.json`/import map needed as a result. If this function ever needs more than
  "verify a JWT" + "upload a file," reconsider whether the SDK's bundle-time cost is worth
  it, but don't reach for it by default here.
- **The mockup-time pre-warm is gone (2026-10-19).** `warmRenderService()` pinged
  `GET /warmup` on every mockup request so Fly's ~6s cold start was paid before Buy Now needed a
  render. Print files now render after payment, so nothing the customer waits on touches Fly and
  `process-order` simply absorbs the cold start. render-service still answers `/warmup` (harmless,
  and removing it would need a Fly deploy for nothing).
- `RENDER_SERVICE_KEY` (shared secret, `X-Render-Key` header) is set both as a Fly.io
  secret (`flyctl secrets set RENDER_SERVICE_KEY=... --app chromaforge-render`) and as the
  `render-print-file` Edge Function's `RENDER_SERVICE_KEY` secret — same value, two places,
  no code ties them together automatically if one is rotated. `RENDER_SERVICE_URL` is the
  Edge Function's only other secret (`https://chromaforge-render.fly.dev`).
- `src/lib/printful.js`'s `renderAndUploadPrintFiles` takes an injected `renderOne(...)`
  strategy: `capRenderStrategy(renderDesignBlob)` for mockups (cheap, capped, client-side) and
  `describePrintFileStrategy` for checkout, which renders NOTHING -- see the next bullet.
- **Print files render AFTER payment (2026-10-19, branch `render-after-payment`).** Buy Now
  used to render every placement at print resolution before Stripe opened (7s for a t-shirt,
  15s+ for the shorts, and the nebula's CPU field adds ~5s per file on Fly). Now Buy Now reaches
  Stripe in under a second: `describePrintFileStrategy` turns each placement into the exact
  request body the browser used to send `render-print-file` (a "print job"), only the label marks
  are still drawn and uploaded in the browser (milliseconds, and their ink comes from the same
  backdrop sample the approved mockup used), and `create-checkout-session` checks the jobs
  (`_shared/printJobs.ts`: placement exists for the variant, canvas is exactly Printful's
  printfile, pocket source is the front's printfile, design is the order's) and stores them in
  `order_items.print_jobs`. `stripe-webhook` marks the order paid and kicks **`process-order`**,
  which answers 202 and, in the background, fans out one `render-print-file` call per unique job
  (its internal mode: `X-Internal-Key` = `CLEANUP_STORAGE_KEY`, plus the owner's `userId`), writes
  each URL into `print_file_urls`, then submits to Printful (`_shared/printfulOrder.ts`, the
  webhook's old code). Things worth not re-deriving:
  (1) **The browser still decides WHAT each placement is**; the server only checks plausibility.
  Porting that logic to Deno would be a second implementation of the mockup's own pipeline.
  (2) **One run per order**: a lease (`print_lease_until`) claimed by a conditional update on
  `print_attempts`. Printful's draft id is written the moment it exists (`onCreated`), so a run
  that dies before confirm is resumed by confirming that draft, never by a second order.
  (3) **A generator-version mismatch HOLDS the order** (`print_hold`), gives its attempt back, and
  waits; it never prints a picture the customer did not see. Other failures retry in-run with
  backoff, then across runs, failing + alerting after `MAX_ATTEMPTS` (4).
  (4) **`order-watchdog` runs every 5 minutes** (0020) and resumes any paid order without a live
  lease after 2 minutes; it alerts ONCE on any order still unsubmitted 30 minutes after payment,
  which is the only way a hold that cannot clear (render-service deployed AHEAD of the design)
  reaches a human.
  (5) **`render-print-file` is `verify_jwt = false` now**: the internal caller has no user JWT,
  and the browser path never relied on the platform gate (it checks GoTrue itself). The browser
  path is kept only for tabs loaded before this; the current frontend never calls it.
  (6) A tab from before this sends finished URLs and no jobs; `process-order` then just submits.
  (7) CheckoutSuccessPage shows `paid` as "Order confirmed ... preparing your print files" and
  keeps polling (~90s) so a post-payment failure still reaches its failed screen.
  Verified: a Deno harness running the real `process-order`/`order-watchdog` against mocked
  PostgREST, render, Stripe and Printful (happy path, hold then release, partial render then
  resume, exhausted retries, refused job, Printful refusing create/confirm, crash between create
  and confirm, concurrent kicks, old-tab order, watchdog resume/skip/alert) -- each planted bug
  (unconditional claim, hold keeping its attempt, draft id not recorded, mismatch not a hold) made
  it fail; the validator against the real browser's jobs for all 20 products (67/67 stored
  identical to the request, tampering rejected); and real Buy Now clicks on 257/693/388 reaching
  the Stripe redirect in 0.6-0.8s with `render-print-file` never called. Harness lives outside
  the repo (session scratchpad); rebuild it the same way if this path changes.
### MP4 export: client-side (WebCodecs), not server-side
**THE 2D ANIMATION MODE IS GONE (2026-11-21, Aaron: "let's drop the 2d animation entirely. it's
just not interesting compared to the 3d mode now").** The studio's animation is the 3D flight
alone: no 3D toggle, no Frames / Star Frames, no frame build (`AnimationPreview.jsx` and
`render/animationFrames.js` deleted; `yieldToPaint` moved to `utils/yieldToPaint.js`). No 2D
animation was ever kept in `designs` (checked that day: 16 animations, all 3D), so the 2D row
shape (`frames: [...]`) is read nowhere any more either. Old `cf-studio:video` entries
carrying `threeDMode`/`frameCount`/`starFrameCount` are read past. Everything below and in the 3D
section about 2D frames, the 2D export crop, `RAMP_FLOOR_2D`'s cruise, star frames, mobile 2D
rasters or 2D memory is HISTORY. Verified: all repo checks, check-leaks 12/12, hero race in both
modes, and real-browser flows (old 2D prefs, Duration, Generate, Image/Animation switching, a real
3D share link).

**The H.264 bitrate is capped at 235 Mbps (2026-11-21, Aaron: 60fps exports "pretty much with any
other settings seemed to fail").** Level 5.2's ceiling is 240 Mbps and Safari enforces it: past it
every encode fails "Encoding task failed" though `isConfigSupported` says yes. The size-derived rule
below asks 300 at 4K60 (251 at 4:5) and 4K is the default size, so nearly every 60fps export died in
Safari; Chrome tolerated the overshoot. Measured in WebKit: 235 encodes, 245 fails. Re-verified with
real studio exports in WebKit (4K60 16:9, 4K60 4:5) and Chrome (4K60 9:16).

Animation export is fully client-side: WebCodecs (`VideoEncoder`/`VideoFrame`) muxed with
`mp4-muxer`. All in `src/components/DisplayCanvas.jsx` (`exportAnimationVideo`). **There
is no `server/` directory, no `/api/export`, no Vite proxy** — an earlier server-side
FFmpeg design was fully removed; don't reintroduce it from old assumptions. Prefers H.264
Constrained Baseline (`avc1.42E034`) specifically to avoid B-frame reordering, which
silently halved framerate on Windows hardware encoders. This is a *different* concern
from print rendering above (video vs. still images) — don't conflate the two.
**Export/animation loose ends closed 2026-07-18** (Aaron's purpose for exports: advertising
videos for the app — quality bar is commercial): a "Speed Ramp" Video-tab toggle warps
playback time per cycle (`src/utils/speedRamp.js` — the single
source of the warp; the 2D preview drives its GSAP timeline through it via a gsap.ticker,
the 3D preview/exporter pass warped time + a 0..1 `rush` factor into `setTime`, so preview
and export stay motion-identical and loops stay seamless — velocity is symmetrically zero
at the seam).
**Ramp shape reworked + defaulted ON, 2026-07-28; peak ROUNDED 2026-09-30.** Velocity is
`RAMP_FLOOR + A * g(u)` with `u = 1 - |2p - 1|` and `g(u) = u^q (1 + q(1 - u))`, q =
`RAMP_CURVE` = **2.4** -- rising from the floor at the seam to the peak at mid-cycle with ZERO
slope at both ends, A solved so the mean stays exactly 1. It was `u^1.2` until 2026-09-30, which
had a CORNER at the peak (acceleration flipping +5.1 -> -5.1 between two frames) that every
rush-driven 3D effect inherited as a lurch (Aaron: "even with the ramp the entire motion and
everything in the scene needs to be a smooth transition through"). Rounding costs: a round top
spends longer near the peak, so with the mean fixed the ends must sit slower. q = 2.4 keeps the
old top speeds exactly in both modes (2.16x 3D, 1.90x 2D; top = f + (1-f)(q+2)/2) -- Aaron's
pick over keeping the old near-stop -- so in 3D the loop spends 2.5s of 10s under 0.25x (was
1.5s; the rejected round-1 plateau was 4.5s) and 1.7s above 90% of top (was 0.85s). q = 1.6
would keep the old ends and peak at 1.78x. Both knobs are free -- the closed-form integral lands
on 0.5 at half a cycle and 1.0 at the seam for ANY (curve, floor), so retuning can't break the
loop. The notes below about "~23% steady" and the three July rounds describe the old u^1.2.
**The floor is the one value that differs per mode**, hence `rampTime`'s third parameter:
`RAMP_FLOOR_3D = 0.03` (a near stop at each loop end — 2.16x top speed; measured in the
real scene, the camera goes ~7 world units/sec at the seam against 519 at mid-cycle) and
`RAMP_FLOOR_2D = 0.25` (2D keeps a real cruise: its animation is a crossfade between still
frames, so near-zero playback speed reads as a frozen picture, not slow flight). A mode's
preview and its export must pass the SAME floor or they ramp differently — the two 3D call
sites are `Animation3DPreview` and `exportAnimationVideo`'s `is3D` branch. `rampRush` needs
no floor: it is `(v - floor) / (peak - floor)`, which cancels the floor out.
**Read this before "just make it faster", because it took three rounds with Aaron to pin
down and the constraint is not obvious**: the warp must cover exactly one period per period
or the loop seam breaks, so mean velocity is pinned at 1, and every bit of top speed is
funded by the rest of the cycle sitting slow. A profile that is ALWAYS ramping therefore
**cannot exceed 2.0x** (a triangle from a standstill is exactly 2.0). The three rounds
walked the whole trade: (1) longer in/out + ~2x top speed → `sin^6`, 3.2x peak, which put
~45% of the loop near-still and read as **a dead stop at the seam** ("a huge break at the
end... like 2 seconds of no movement" — real and measured: 4.5s of a 10s loop under 0.25x);
(2) a velocity FLOOR fixed that, since **seamlessness needs velocity CONTINUOUS at the seam,
not zero** — `v(0) = v(1) = 0.25` is exactly as seamless as `v(0) = v(1) = 0` — but holding
the 3.2x peak alongside a floor forced an even narrower burst, rejected as "way way too
short of a speed up period"; (3) so the peak was traded away for the ramp, landing at 1.9x,
95% of the hard 2.0x ceiling; (4) then 3D's floor went to near-zero on request ("it needs to
come to a near stop at the beginning and end"), which is NOT a return to round 1 — that one
dwelt under 0.25x for 4.5s of a 10s loop because its shape had a flat plateau there, while
this shape ramps continuously and so PASSES THROUGH the slow point (1.5s under 0.25x, 0.6s
under 0.1x). **Duration at low speed is what reads as a break, not touching zero** — that
distinction is the whole reason both complaints could be satisfied. Dropping the floor also
returned some peak (2.16x in 3D), since the area it frees funds the burst.
**More absolute speed beyond that can only come from outside the ramp** — tunnelScene's
`FLIGHT_SPEED` in 3D, or a shorter Duration in either mode.
Raising `RAMP_CURVE` buys peak back at a known price: 2.0 → 2.5x peak/37% steady, 4.0 →
3.75x peak/55% steady. Side benefit of the floor: velocity never approaches zero, so the
warp is strictly monotonic in floating point (the `sin^6` shape had ~1e-15 backward steps in
its frozen stretch — harmless, but gone). No stored-design impact — playback timing only.
**One real bug fixed alongside it, in the 2D ticker driver** (`AnimationPreview`): GSAP
clamps `tl.time()` to the timeline's CURRENT duration, and that timeline grows only when
the `tl.call()` scheduled one frame `spacing` ahead fires and appends the next frame. So any
single tick longer than `spacing` was silently capped — the preview fell behind to one frame
per tick and stopped matching the export. Latent before (needed <19fps) but the 3.2x peak
brings it to <38fps on the densest frames/duration the UI allows, i.e. any 30fps device.
The driver now walks to the target playhead in <=`spacing` hops (a no-op at normal frame
rates — the loop body never runs). Verified against the real gsap module with the exact
timeline structure: pre-fix, a step 1.28x `spacing` diverges immediately and caps; post-fix
it tracks the requested time exactly at up to 12x `spacing`. Watch item, not yet retuned:
the encoder settings under "Fast-motion blockiness" below were tuned for the old 1.57x peak.
**Exports are SILENT, and deliberately so (2026-09-10, Aaron's call).** A generative music
track shipped alongside this (a `src/audio/` synth — voices, harmony, scheduler — plus a
WebCodecs `AudioEncoder`/`AudioData` path and a Music toggle in the Video tab) and is now
removed entirely, along with the AAC `AudioSpecificConfig` workaround WebKit needed. The
reasoning: a fully random track is not what an ad wants, and the original `sound-generator`
project scores these by hand afterwards far better. So `exportAnimationVideo` muxes a video
track only, and nothing in the app touches Web Audio. Don't reintroduce it from the notes
below; anything about a `musicEnabled` pref or an audio phase of the progress bar is
history. Fast-motion blockiness fixed: `latencyMode: 'quality'` on Constrained Baseline
(structurally can't B-frame; only the High Profile fallback keeps 'realtime'), mobile
bitrate 15→25Mbps, keyframes every 2s. Previews (both modes) freeze during export so a
live scene never competes with the encoder.
**Export bitrate is DERIVED from the export's size and frame rate, not a flat constant
(2026-08-12, Aaron: 3D exports go blurry through the fast mid-cycle stretch).** It was
40Mbps for everything, which is the actual fault — a 3840x2160 60fps export got the same
budget as a 2160x2160 24fps one. Now `VIDEO_QUALITY_K * sqrt(width * height) * FPS`, capped
by `MAX_EXPORT_BYTES` (600MB).
- **The sqrt is measured, not assumed.** Encoding real 3D frames at the ramp's peak and
  decoding them back through WebCodecs, the same PSNR needed 40Mbps at 1080p24 and 80Mbps at
  4K24 — 4x the pixels for 2x the bitrate. So the target scales with the square root of area
  and linearly with frame rate. K is set so 4K24 lands near 120Mbps, at the knee of the
  curve (4K24 measured 29.5dB mean / 27.3dB worst at 40Mbps, 33.5/30.7 at 80, 35.7/34.0 at
  120, still climbing at 160). Real gain at 24fps, worst frame at the peak: **+6.2dB (16:9),
  +5.4 (9:16), +5.4 (1:1)**.
- **The cap exists because mp4-muxer holds the whole file in RAM** (`ArrayBufferTarget` +
  `fastStart: 'in-memory'`), so bitrate x duration IS the allocation — uncapped, 60s at 4K60
  would ask for ~2.2GB. It binds only on long and/or 60fps exports (60s 4K24 → 84Mbps; a
  default 10s 4K24 is 143MB and untouched). Raising quality further means solving the
  in-memory muxer first, not raising K.
- **Mobile deliberately keeps its flat 25Mbps** — phones already OOM-kill on this path (see
  `ANIM_LIMITS`) and the ask was desktop.
- **The profile was NOT changed, and the measurement is why.** `avc1.640C34` (Constrained
  High — High profile with `constraint_set5_flag`, i.e. CABAC and 8x8 transform but
  structurally no B-frames, so it would keep the Windows reordering fix) is reported
  supported, but encodes **byte-identically to Constrained Baseline** in headless Chromium:
  the software encoder (OpenH264) ignores the profile. So there is no evidence it would help,
  and the only place it could differ is the Windows hardware encoder this codebase already
  got burned by. `bitrateMode: 'quantizer'` — the textbook fix for constant quality — reports
  **unsupported** for H.264 there.
- **Caveat on the headless measurements: they are OpenH264, not what a real desktop uses.**
  It refuses to initialise at 3840x2160@60 at all, so nothing here measured 60fps.
  **Closed by a real export (Aaron, 2026-08-12): a 5s 3D 1:1 60fps clip on a real desktop
  encoder "looks perfect".** That is the highest per-frame budget the pickers can produce
  (2160x2160 at 60fps = 225Mbps) and it confirms the uncapped path at 60fps. The CAPPED path
  is still unexercised — the cap only binds at 60fps from 30s up, where the rate falls to
  168Mbps and then 84Mbps at 60s.
- **Slowing the render down would not help, asked and checked** (Aaron, same session). The
  export is already a fixed-timestep, non-realtime loop: every frame is fully rendered and
  its `VideoFrame` constructed in the same task before any `await`, and the loop already
  back-pressures on `encodeQueueSize`. The PSNR figures above compare the decoded output
  against the exact source frames, so the loss measured is entirely compression, not capture —
  a partial or torn frame would read as catastrophic PSNR, not 29dB. `latencyMode: 'quality'`
  is already the "take your time" knob and there is no other.

**Download opens a panel of choices (2026-10-01, Aaron), replacing the Video tab's export row.**
`#controls-download` is a sibling of the Save and Settings panels, built from their parts. A still
gets Ratio (16:9 / 9:16 / 4:5 / 1:1 / Custom), Size (1080p / 4K / 8K, phones stop at 4K) or a
custom width x height, and JPG/PNG; a video gets Ratio, Size (1080p / 4K, phones always 1080p) and
frame rate. Rules and limits live in `lib/downloadOptions.js` (pure, Node-testable); choices are
remembered in `cf-studio:image` and the video key (`exportSize` added), and RESET clears both.
Four things worth not re-deriving:
(1) **The preview is what makes offering ratios honest.** Every ratio is its own composition, not a
crop, so the panel renders the chosen shape: the real renderer for a still, a real frame of the
flight for 3D (`render3DStill`), the actual cover-crop of frame 1 for 2D (which can only crop).
Size never changes the preview: within one ratio the composition is identical at every resolution.
(2) **A still is re-rendered from the design, and that was proven identical to the screen**: a
fresh 4K PNG re-encoded as 98% JPEG matched the on-screen JPG with 0 pixels different. A JPG at
the studio's own size skips the render and reuses the on-screen blob, so the default download is
exactly the old one. Below 2000px it renders at the density floor and halves down (avatar-size
files would otherwise alias). 8K renders in ~0.3s on desktop.
(3) **Custom is capped by TOTAL pixels** (33.2 MP desktop, 8.3 MP phone; 16384 / 4096 a side),
scaled down uniformly so the shape survives -- the render-print-file lesson. Typed text is only
committed on blur/Enter; an emptied box reverts to the last valid value.
(4) `check-leaks.mjs` exports through the panel now; its preview's WebGL context is covered too.
(5) **Format SVG is the geometry layer alone, as vectors** (`render/geometrySvg.js`, 2026-10-16,
Aaron: "no reason a user can't use it too"). It mirrors `GeometricShape.js` element for element
(same container transform, gradient line p0 -> p2 with stops 0/0.5/1, `mix-blend-mode: hard-light`
in an isolated group, transparent background, NOT the layer's `thirdBlend` against the rest of
the piece) and must move with it. Rasterized in Chromium and WebKit it matches the canvas layer at
mean 0.1-0.7/255 (24 cases x 2 engines; controls with the blend stripped or another seed fail at
22-90). It is **framed by the geometry's own bounds** (Aaron: "nothing is cut off"), often 1-5x
the artwork's size, so Ratio and Size are hidden for it: measured across 16:9/9:16/4:5/1:1/3:1 the
figure is the same up to scale (points within 0.04% of its width), so it always generates at
`GEOMETRY_SVG_ARTWORK` (3840x2160) and one design is one file on every device. A design with no
geometry layer says so and disables Download. **Switching to and from SVG never pops** (Aaron,
same day): Ratio/Size fold away with GSAP rather than unmounting (`applyRasterRows`, `inert` while
folded, instant under reduced motion), the preview crossfades when its KIND changes (raster /
vector / the no-geometry note, `downloadPreview` + `downloadPreviewLeaving`) while a ratio flick
still swaps inside one layer as before, and the Format note fades with its final words. All on
0.35s; measured, the panel resizes over ~17 frames and the stage never goes blank.
**The Recent panel keeps the studio's last 9 stills -- a full 3x3 grid; 20 felt overwhelming (2026-10-10, Aaron: "I hit generate and a
moment later realized that the artwork was amazing").** A clock icon beside the settings icon opens
it, built from the Download panel's parts; layout C of three mocked up and compared
(https://claude.ai/artifact/92RBnzRVjVUUnp1MijquPm). Six things worth not re-deriving:
(1) **The list is design identity only** (`lib/recentDesigns.js`, `cf-studio:recent`): seed,
colours, settings, a few hundred bytes, never pixels. StudioContext owns it and is the only
writer. **Thumbnails are ready BEFORE the panel opens** (`RECENT_THUMBS`, shared by every canvas
for the visit): a still that just landed is scaled down from its own image, and a list restored
after a reload is rendered small in idle moments. Rendering them on open was built first and
looked wrong (Aaron: "they animate in and out"): the tiles flew in empty and the pictures faded
in after. The grid also enters as ONE block, like Download's preview, and is hidden before the
panel is shown -- hidden in the setState callback it painted for a frame at full strength on a
reopen, then dropped and flew in again. Verified frame by frame from screen recordings of a first
open, a reopen and an open after reload.
(2) **Every still that REACHES THE SCREEN is recorded, from every generator** (Aaron: "all
instances of the generator need to be in sync"): the studio and hero through `onStillShown`
(setImage's reveal and the Image-tab restore), the mini generators through StudioContext once
their preview renders (`recordOnPreviewRef`, set by `generateRandom` and for the session's opening
design). Recording a design twice changes nothing, so a design shown by several at once is one
entry. Mini-generator designs have no full-size image in the studio, so their thumbnails are drawn
in idle moments from 300ms after the studio opens. An existing design becomes current without
moving; the current entry reshaped by a slider or palette edit is updated in place, unless it is
saved; anything else is appended. Going back never reorders or deletes.
(3) **A pick rebuilds through the normal handoff** (loader, reveal), the same as a gallery load.
The mockup's "instant" recall was not built: it would be the one artwork change in the studio not
following the shared loader rule. A saved entry comes back saved (`markDesignSaved`), so Save
cannot make a second row.
(4) **Saved markers ride every save path**: `saveCurrentDesign`, `markDesignSaved` and
`markDesignDeleted` (for ANY deleted id, not only the active one) all update the list. Verified
end to end against a mocked Supabase (save from the panel, recall reads Saved with its share link
and makes no second row, a share-link load arrives saved, a My designs delete unmarks it).
(4b) **Every tab takes another tab's writes** (a `storage` listener in StudioContext). Each tab
writes the whole list, so without it a tab holding an older copy put that back over the other's
designs: two tabs generating in turn kept 4 of 7. The thumbnail cache (`RECENT_THUMBS`) is also
held to the list's size, since the homepage hero makes one per Generate and never otherwise
releases them.
(5) **The Image tab no longer loses its still to a 3D flight.** Entering Animation mirrors the
flight's design to StudioContext, the canvas adopted it as a still, and that still replaced the
stashed one. An ADOPTED still landing in Animation is now dropped; only a still someone asked for
replaces the stash. A tile picked from the Animation tab goes back to Image via
`onModeToggle`'s `pendingRecall`.
(6) **The icon's hover is the settings knobs' exactly**: 0.4s ease-out, sampled on the same frames
(arc 0/13/24/32/38/40 deg against knob 0/13/24/32/38/40 px). Stills only; 3D flights could join
later, 2D animations cost a frame rebuild to bring back.
**A 3D Generate shows no progress bar**: it builds in milliseconds and is then held for the
loader's beat, so there is nothing to measure. 2D builds and exports in both modes keep it.

**Export filenames follow the piece (2026-09-30, Aaron: "the animation export gives a different
file name every time").** A piece keeps ONE name: its gallery title if it is a saved or loaded
row, otherwise one minted the first time Download or Save asks, and Save passes that name as the
row's title so the file and the card match. It used to be a fresh `FileName()` per click, with the
save minting yet another. `DisplayCanvas.pieceNames` is a WeakMap keyed by the piece object
(`pieceOnScreen`: the still's config, the 3D design or the 2D frame set), so Generate, a slider or
a palette edit starts a new name with no reset code; a saved animation whose playback changes
drops its name, or saving it again would make a second row with the same title. Since 2026-10-01
every file carries what makes it different from other files of the same piece: pixel size for a
still (`Name-1f3a_3840x2160.png`), plus frame rate and loop length for a video
(`Name-1f3a_2160x3840_60fps_10s.mp4` -- without the length, a 5s and a 10s loop collided). StudioContext carries `savedDesignTitle` so a
mini-generator save keeps its name in the studio.
**Mobile OOM crashes from the animation settings, fixed 2026-07-28** (Aaron: phones would
"crash and refresh" when the Video settings were pushed up). It was an out-of-memory kill,
and the two modes fail for unrelated reasons — all numbers below MEASURED on an emulated
phone, not estimated:
- **2D is the dangerous one.** Every frame AND star frame is an `<img>` in the DOM, and
  `AnimationPreview` decodes them all up front deliberately (lazy decode painted black
  frames), so all are resident as RGBA bitmaps simultaneously. At the mobile studio size
  (2160×2160) that is **17.8MB each** — the DEFAULT 20+10 already held **534MB**, and the
  old 60+60 ceiling would have asked for **2.1GB**. Encoded blobs (17MB total) and the JS
  heap (40MB) are irrelevant; it is entirely decoded pixels.
- **3D is bounded by construction**: scene geometry measures **5.6MB at any duration ≥10s**,
  because content length is capped at `MAX_CONTENT_LENGTH` and the camera laps it. Nothing
  in the scene grows with the sliders.
- **Both modes** pay at export: mp4-muxer holds the ENTIRE file in memory
  (`ArrayBufferTarget` + `fastStart: 'in-memory'`), which at the mobile 25Mbps bitrate is
  89MB at 30s and 179MB at 60s.
Two fixes. `ANIM_LIMITS` caps mobile at frames 30 / duration 30s / fps ≤30 (desktop keeps
60 / 60s / 60fps), and star frames are capped at **half the frame count** on both
(`maxStarFrames`, Aaron's call) rather than by a flat per-device number. A star frame costs
exactly what a main frame costs, and half is already the relationship the rest of the code
assumes — `getAnimTiming` falls back to `ceil(fc / 2)` and the 20/10 default IS frames/2 —
so this removes a second source of truth, scales instead of staying wrong at the low end
(10 frames used to allow 10 star frames), and bounds total resident bitmaps at 1.5x frames,
which is what lets the frame cap alone be the number you reason about. Lowering Frames pulls
Star Frames down to the new cap. Desktop's worst case drops 3.8GB → 2.85GB as a side effect. And — the part that actually buys the headroom, since caps
alone would have put the mobile ceiling BELOW today's default — mobile 2D frames are
RASTERIZED at `MOBILE_ANIM_RASTER` (1440 long edge) while still being GENERATED at full
studio size, so composition and density are untouched (element counts scale with canvas
area) and each resident bitmap drops 17.8MB → 7.9MB. 1440 not 1080 because mobile exports
at up to 1080 on the short edge and a 1080 source would UPSCALE on the 9:16 crop.
Result: default 534MB → **237MB**, and the new mobile worst case (30 frames + 15 star) is
356MB — still below what the default used to cost. **Gotcha this introduced and closed**: the 2D export's source
rect came from `this.props`, which is no longer the frame size on phones — a rect larger
than the image draws a clipped, half-empty frame. It now measures a loaded frame
(`images[0].naturalWidth`). Verified with a real mobile 9:16 export: frames 1440×1440,
source rect 810×1440 @315,0 (inside the frame), file 1080×1920, 120 samples over 5.000s.
**Desktop is untouched and still uncapped-ish** — 3840×2160 frames at 31.6MB each, 949MB at
the default, which means its own 60+60 ceiling is ~3.8GB. Not observed failing, but the same
class of problem is one setting away if it ever needs attention.
**The Video tab is now grouped by what each control affects** (Aaron, same session): the
scene itself first (3D → Frames → Star Frames → Duration → Speed Ramp — timing last, "how
long" then "how it's paced"), then a `settings-group-start` rule/gap, then the export group
(Export ratio+fps; a Music toggle sat here too until it was removed — see the MP4 export
section). The group is marked with a
gap and a brighter rule rather than a heading, which would spend a whole row saying nothing. Framing now comes from the picker rather than
the studio canvas, so the same design exports identically from any screen, and mobile HALVES
the chosen size instead of forcing a flat 1080×1080 — the old rule silently changed a
desktop-shaped export into a square one.
**The two modes reframe differently, and this is the thing to know before touching it**:
3D re-renders the scene at the export size (camera aspect follows), so portrait/square is a
true recompose. 2D physically cannot — its frames are stills baked at the studio's own
resolution during a 30s+ Generate, and re-rendering 20–60 of them is not something a
Download click can pay for — so it gets a centered cover-crop (`coverSourceRect`, exported
for testing). That crop is real content loss: 9:16 off a 16:9 build keeps the middle 31.6%
of the width and upscales it. The row's note says "2D crops to fit" only when the picked
ratio actually differs from the frames' own, so it never warns when nothing is cropped.
`coverSourceRect` returns the whole source on matching aspects, which is what keeps the
default 16:9 path byte-identical to before. Verified with real exported files, parsed out of
the MP4 boxes rather than assumed: 1:1@24 → 2160×2160, 120 samples over exactly 5.000s
(24.00fps); all three ratios and frame rates confirmed reaching `VideoEncoder.configure`.

### 3D animation mode: a flight THROUGH the design's own artwork (rebuilt 2026-09-29)
A "3D" toggle in the studio's Video tab swaps the 2D frame-crossfade flow for a real-time
three.js flight. **Rebuilt 2026-09-29 over four rounds with Aaron** (brief: "we never did quite
get it to feel like flying through an artwork... when you turn the settings up it just fills
out the tunnel scaffold"). Approved and merged 2026-09-30; the
comparison page (current version beside each design's 2D render, with frame rates) is
https://claude.ai/artifact/BpKyK83mE34furhZ61JiYt

**The scene rebuilds the 2D piece's layers from the same generators and gives them depth.**
`src/animation3d/tunnelScene.js` calls `generateArtwork(seed, 3840, 2160, colors, settings)`.
The **sky** is `gradientBackgroundConfig` (camera-locked quad, stops placed exactly as
LinearGradient.js places them, cover-fit to any export ratio); the **radial field** becomes
big soft colour volumes (the design's own `radGradients`, topped up from
`GenerateLargeRadialField` on `-3d-radial-N` side streams); **stars** are tinted from
`starFieldConfig.gradientConfig`; the **overlay** is the design's overlay gradient. The
**geometry** is a run of flat, static PLATES along the flight path, each a real
`GenerateGeometricShape` result (six contents on `-3d-plate-N` streams, content 0 the design's
own geometry layer, reused by the placements at their own offsets). Every Geometry slider keeps
its 2D meaning (coherence shards -> lattice, spread, size, density, chance = share of plates
carrying geometry, starsOnTop = layer order), and 3D paints with the SAME palette 2D resolves.
Eight things worth not re-deriving:
(1) **Nothing moves but the camera.** Plates, sky and overlay are fixed in the world (Aaron,
round 3: "it still does the weird rotation one way, then the other... maybe drop the
rotation"). Rounds 1 and 2 turned plates or glass on sine curves AND swayed the full-screen sky
gradient on one; all of it read as rocking back and forth.
(2) **Plates are drawn as VECTORS, per pixel (`PLATE_FRAG`)**: the pixel's ray meets the
plate's plane, and the shader walks the plate's triangles covering that point in 2D draw order,
compositing each exactly as GeometricShape.js does (three-stop linear gradient from point 0 to
point 2, canvas hard-light onto the layer so far), edges antialiased to one pixel. Crisp at any
distance. Bitmap plates were tried in round 3 and rejected ("the soft edges on the shapes look
weird"): a nearby plate is magnified 2-5x on a retina screen, and hiding the texture border
needed a circular fade.
(3) **Each plate's triangles are binned into a 32x32 grid ONCE, EXACTLY** (separating-axis
triangle vs cell, not bounding boxes -- a long chord triangle's box spans far more cells), and
each list entry carries the inside-test data inline so a pixel reads its candidates in one
contiguous run. Typical designs average 2-7 candidates per cell; a full-coherence lattice has
~360 genuinely overlapping at its centre.
(4) **Each visible plate's render is CACHED and reused while it scales** (a flat, fixed,
centred plate's image only scales about the centre between frames): drawn through a field 1.15x
wider than the camera's, redrawn once showing it would magnify past 1.25x (one optional redraw
per frame, most-magnified first; forced past 1.6x). On a retina screen the cache is 1.5 device
px per CSS px. Measured in the studio at 2880x1800: defaults median 9.7ms / p95 10.1ms;
everything up median 9.8ms / p95 10-27ms. Round 1 (3D sheets, three draw calls per triangle)
was 27.6ms / 85ms. **The export passes `exact: true`**, which redraws every plate every frame at
full resolution, so files and the loop seam are exact.
(5) **It is a layer COMPOSITOR.** Each layer renders into its own transparent target (plates
into their caches), composited onto an accumulated frame (ping-pong) with the design's own blend
for that layer (`firstBlend`, `secondBlend`, `thirdBlend`, `overlayBlend`) via canvas's
separable-blend formula -- all eight 2D modes exact, including overlay/soft-light/lighten/darken,
which fixed-function blending cannot express. Built wrong first: `lighten` as screen
accumulated stacked plates to white, and additive stars vanished on pale skies.
(6) **Colours stay raw sRGB and blend in sRGB**, like Canvas2D: custom shaders omit
`colorspace_fragment`, star colours use `setHSL(..., LinearSRGBColorSpace)` for "no conversion".
(7) **Plates fade into the sky, never into dark fog**; how they arrive and leave is (10). Rush streaks are their
own layer composited `screen`.
(8) **Callers draw with `world.render(renderer)`**, not `renderer.render(scene, camera)`.
(9) **The old tunnel's CAGE is back as a frame around the plates** (round 5, Aaron: "with that
cage tunnel thing also in there, but never fully filled like it can get with the settings all
the way up... modify it a bit more to fit the scene"). `buildCage` is the old
`buildGeometricTunnel`, on its own `-3d-cage` rng stream, changed to fit: wire/panel density
CAPPED (`CAGE_MAX_WIRE` 0.5 against the old 1.15; `CAGE_MAX_PANEL` 0.2), so no setting fills it
into a bore; its angular shimmer (a sine wobble) removed; it fades into the shared haze like
everything else (11), with its WIRES also dimmed below a pixel (`CAGE_WIRE_WIDTH`) -- GL draws a
line 1px wide at any distance, so undimmed the receding cage piled into a bright white tangle at
the vanishing point; the design's resolved palette plus the star field's contrast palette, not the old
scene's own. Two layers: panels composite with the design's geometry blend, lines with
COMPOSITE_FRAG's blend 8 -- light over dark, darkened over bright, decided PER PIXEL. Screen alone
vanished on a pale sky, and a sky-wide luminance switch turned a vivid design's cage into dark
scratches. `cage: false` turns it off. Costs ~nothing (medians ~10ms either way).
**That cage is the LATTICE style's only; Mosaic, Flower and Golden get the ECHO cage**
(`buildEchoCage`, 2026-11-20, Aaron's pick). The lattice cage works because rings joined by chords
are also a tunnel's cross-section; the other figures have no such fit. Each plate's larger shapes
trail back from it as 3-5 copies (each 6% larger, fainter), some corners joined copy to copy, one
copy per convex shape filled -- wires at plate distance are under a pixel, so outlines alone were
invisible. Placed through the plate's own rotation/offset (screen right is world -x), verified to
land on the plate's shapes. Rejected, both prototyped in the studio: those styles' shapes wrapped
round the flight as tubes (hex antiprism, Seed of Life stations, phyllotaxis), and free-standing
3D solids (cube blocks down their diagonal, Seed of Life spheres, nested golden solids).
(10) **Artwork flows OUT OF THE CENTRE** (round 6, Aaron: plates "just appear half way through
rather than coming in from the center"). Far plates are small and central because of the lens
and the haze (11); and the plate being reached OPENS FROM THE MIDDLE, SHAPE BY SHAPE
(`PLATE_HOLE`, `uHoleQ`): each shape fades out whole as the opening passes its nearest point to
the flight axis. Without the opening the front plate covered the whole screen until it faded,
hiding the next one until it was mid-size. A screen-space circular
aperture was built first and cut a feathered ring through the shapes (the same "soft edges" he
had already rejected); per-shape opening keeps every edge crisp. The opening is baked into the
render, so the cache redraws a plate once its opening moves (`PLATE_HOLE_EPS`).
(11) **ONE SPACE: one lens, one depth warp, one haze -- every layer bent identically**
(2026-09-30, Aaron: "you're moving through space with each of these elements existing within that
space"; warp added back 2026-10-01). Every element sits at a real place, seen through one camera,
and everything that hides distance is a function of depth alone applied the same way to every
layer, so nothing grows on screen at a rate of its own. Four parts, all needed:
- **The warp** (`warpW`, `WARP_START` 60, `WARP_POWER` 4 -- both Aaron's picks from a live
  panel). Past 60, each element's distance from the flight axis is scaled by `warpW(d)`, i.e.
  drawn as from an effective depth `D = d / warpW(d)`, which blends smoothly (no jump in growth
  rate) from plain perspective into `D ~ d^4`. Growth on screen stays proportional to the camera's
  speed and slows with distance like perspective, just steeper. Applied to plates (drawn at
  effective depth -- a uniform shrink, since a plate sits at one depth), stars, streaks, cage,
  blobs, large star sprites and the logo (which is unwarped at its seam pose, depth 60).
  **Why it came back:** with plain perspective the haze could not hide LARGE geometry -- at Spread
  1.0 a shape was still half the screen tall while a 2% ghost, so big plates "just pop in from the
  haze" (Aaron). No haze length fixes that; the shortest loop is too short to put them far enough
  away. Under this warp the same shape is under 3% of its plain size by depth 300.
  **The earlier warps were wrong in their CURVE, and must not come back:** a smoothstep to zero at
  395 (burst, stall, rush), then `(d/s)*exp(-(d-s)/s)` past 78, whose effective depth grew
  EXPONENTIALLY -- everything past 78 grew at one fixed rate however far away it was, which is
  what read as "scaling up out of nothing" -- and which the rush pulled in to 35, zooming the scene.
  This one has no rush term. Also a "birth" term scaling plates up from zero (rejected).
  **Rejected the same day against the same pop, both prototyped live:** a screen-space lens
  (power/eased radial squeeze of the finished frame; "at no settings did this look even remotely
  good") and per-shape arrival (far plates assembling shape by shape, replacing the haze).
- **The lens** (`LENS_FOV`, 100 vertical). World sizes stay tuned through `REF_FOV` (70, the old
  camera), so changing the lens changes the picture, not the world. The rush's FOV boost (+14 at
  the peak) is unchanged.
- **The haze** (`haze()`, `SPACE_GLSL`): gaussian past `HAZE_CLEAR` (150), length `HAZE_DEPTH`
  (150). It lowers ALPHA, so each piece melts into whatever is behind it -- the design's own sky
  at that pixel, or a further layer -- never toward a fog colour (Aaron's condition). Measured on
  REAL distance. **Under the warp it barely matters, and that was measured, not assumed:** exact
  renders at 150/150 and 450/300 differ by 0.13/255 on average (8.5 max at the centre knot), and
  every setting past 220 rendered the same. So it stays at the cheapest -- a longer haze keeps more
  plates, each a full-screen pass, in the draw list. `VIEW_FAR` (540) is DERIVED from it and must
  stay under the shortest loop's content length (1200) less `BEHIND`, or a plate would be counted
  once where it should appear twice; the camera's far plane sits 100 past it.
- **Sub-pixel coverage.** GL never draws a point or line under 1px, so far stars and cage wires
  stayed full strength while everything else shrank. Points scale their alpha by covered area,
  wires by covered width (`CAGE_WIRE_WIDTH` 0.12, ~1px at 60 units on 1080p), both including the
  warp's shrink, which also makes a 4K export and a phone preview agree. `gl_PointSize` is scaled
  by `projectionMatrix[1][1] * tan(REF_FOV/2)` and by `warpW`.
- **The opening** is driven by how big a plate LOOKS -- its warped depth as REF_FOV would show it
  (`D * tan(fov/2) / tan(35deg)`) -- so neither the lens, the warp nor the rush's FOV boost moves
  where on screen a plate opens.
Verified (2026-10-01): loop seam byte-identical at 5/10/37s with the ramp on, against mid-cycle
frames that differ; preview frame time unchanged on desktop (16.7ms median either way);
check-leaks 11/11 incl. a real 3D export; routes 10/10. NOT measured on a phone.
(12) **The preview's plate cache was what "popped", never the geometry** (2026-09-30, Aaron:
"the geometry popping in rather than scaling up correctly"). Measured before touching anything:
in the EXACT path every plate is born a 1px speck and grows smoothly (per-plate contribution, 3
designs), and a plate's own render target scales between frames with only resampling residual
(1-5%, unchanged by 16x supersampling). The jumps were preview-only: the opening was baked into
the cache and redrawn only after moving 0.02 half-heights, so near the slow loop ends it held for
frames and then jumped; and a growing plate was shown magnified up to 1.6x (x1.33 more on retina,
where the cache is 0.75 res) and then snapped sharp. Now a plate is redrawn whenever its opening
moves at all, and every frame while it covers under `PLATE_CACHE_MIN_COVER` (12%) of the screen --
small plates are cheap and are exactly the ones growing out of the centre. Preview-vs-exact frame
jumps at DPR 2: 11-34 frames per 10s loop over the threshold -> 0, worst 30-44 -> 6-10 (the AA
floor). Cost, GPU-synced: defaults 5.3 -> 5.6ms at 2880x1800, 3.7 -> 3.7ms at a 402x874@3 phone;
everything-up +0.8ms at both. Seam byte-identical at 5/10/37s in both paths.
(13) **The opening is driven by how big a plate LOOKS, not its raw depth** (same day, Aaron on
iPhone: geometry "just appearing"). Driven by raw depth plus 50 at the ramp's peak, it ran ahead
of plates that still looked tiny, and some flashed up and dissolved without ever growing. Now
see (11)'s last point.
**Everything that follows the ramp is smooth through the seam AND the peak** (same day, two
rounds with Aaron). Round 1: at the loop's end the geometry "seems to scale in and overshoot and
go back" -- the FOV boost (and the warp pull, since removed) followed rush, which bottoms out AT
the seam where the camera is nearly stopped, so they zoomed everything in as a loop ended and
back out as the next began. Cubing rush fixed the seam but tripled the CORNER rush had at the peak (the ramp was a
triangle under a power), and the zoom rate flipped 63% between two frames there ("a very weird
glitch in the motion"; it was already 27% on plain rush). Round 2, the real fix, in two parts:
speedRamp's rise is now ROUNDED (zero slope at both ends, see the MP4 export section), so the
camera and rush are both smooth at the peak; and the resizing effects follow `surgeOf(rush)` =
rush squared, flat at the seam. Measured over the whole cycle from the real scene object, under
the warp (not re-measured in the physical space, where only the FOV boost remains): no plate ever shrinks, and the largest
frame-to-frame change in a plate's growth is 6.8% (deployed before this: 31% at the peak). Near
the seam growth tracks the camera's motion to within 2.7% (was 30%). Streaks keep plain rush.
(14) **A Duration change is the same flight, longer, and it crossfades.** Plate placements
(presence, turn, offset) are on per-index streams (`${seed}-3d-place-${k}`), so plate k is the
same at any Duration; on the shared stream every Duration change re-rolled every plate, since
the blobs and large stars before them take a length-dependent number of draws. This moved every
existing flight's plate turns and offsets once (saved 3D rows replay with the bundle's code).
The stars, blobs and cage are laid out along the loop's length and still change, so any
same-seed swap (Duration, palette, sliders, logo) now CROSSFADES over `SWAP_FADE` with both
scenes playing (the old one into an offscreen target). Worst frame spike at a Duration step:
0.9-6.8 against 16.8-42.5 for the straight cut. It resumes at the same cycle fraction:
matching the camera's place among the plates was built and dropped, because near the loop ends a
fraction of a plate is a big slice of the cycle and a +/-1s step jumped the pacing by up to half
a cycle. Long Durations do NOT need more plates: content length caps at `MAX_CONTENT_LENGTH`
(2400) and the camera laps it, so plates stay ~150 apart at any Duration; what grows is
repetition (a 60s loop passes the same ~16 placements six times).
Two traps hit while building the shaders, worth knowing: `PLATE_FRAG.replace('BLEND_FUNCS', ...)`
replaces the FIRST occurrence, so a GLSL comment mentioning the placeholder silently broke the
shader (frame rate looked perfect because nothing was drawn -- always check for compile errors
before trusting a timing); and a GLSL template with `${'${X}'}` emits the literal text.
Verified: loop seam byte-identical at 10s and at 37s (4 laps) through the exact path, each with
a mid-cycle control that differs; a real Export MP4 (3840x2160, 120 frames, 5.000s, no console
errors); `check-leaks.mjs` 10/10; route smoke 10/10. Re-run after the phone pass below
(2026-09-30, including (e)): seam identical at 5/10/37s with differing mid-cycle controls, Export
MP4 3840x2160 120 frames 5.000s, check-leaks 11/11, route smoke 10/10.
**Phone pass (iPhone 18 Pro, LAN build, 2026-09-29/30)** -- four things worth not re-deriving:
(a) **Star colours are computed on the GPU** (`STAR_COLOR_GLSL`/`withStarColour`, from palette +
cycle progress as uniforms). Rewriting every star's colour buffer from JS each frame was 8.5ms of
CPU per frame and held the phone at 22-26 fps; now ~60.
(b) **The small/far star LAYOUT is cached per content length** (`STAR_FIELD_CACHE`), shared by
every design -- the noise-field rejection sampling was ~220ms of each build and was the freeze
after Generate. Designs still differ: colour is per design, and each turns/slides the layout.
Build 233ms -> 21ms.
(c) **The preview keeps ONE renderer** and builds the next scene behind the current one;
non-Generate changes (Duration, sliders, logo) are debounced (`REBUILD_DEBOUNCE_MS`). Rebuilding the
renderer blacked the preview out on every Duration change. `check-leaks.mjs` asserts it.
(d) **Generate shows "Generating" until the new scene is on screen** (`threeDBuilding`, cleared by
`onSceneReady`, which also fires on a build error so the button can never stick).
**And it plays like a 2D Generate** (Aaron, 2026-09-30): the scene fades out, the studio's hexagon
loader shows, the new scene builds only once the old one is hidden, and it fades in over the loader.
**That handoff is now ONE rule for every studio artwork -- still, 2D frames, 3D flight (Aaron,
2026-09-30: "I just want things to be consistent").** `DisplayCanvas.loaderShown` owns it: the old
artwork fades out over the loader (~0.16s), the new one is revealed once ready but never before
the loader's strokes are fully drawn (`HEXAGON_DRAWN`, 1s, `loaderDrawnAt` set when the loader
mounts), and it fades in OVER the loader while the strokes retract underneath. The loader leaves
only when that layer reports its fade-in finished (`loaderHeld`, released by `fadeArtwork`'s
onComplete, AnimationPreview's `onRevealed`, Animation3DPreview's `onSceneRevealed`), so it is
covered, never cut. `loaderHeld` names the layer it waits for, so a mode switch mid-fade cannot
strand it. Requires every artwork layer to sit ABOVE the loader: the loader is z-0 and first in
the DOM, `.image-container` shares z-0 later, both previews are z-[1], and AnimationPreview mounts
transparent (it used to be an opaque black box for the whole decode).
Measured, 2-3 runs each, desktop: reveal starts 1.09-1.23s, fully in 1.42-1.56s, the artwork at
opacity 1 when the loader leaves, 0 empty frames, in all three modes. Before: a still held a flat
`DURATION_HOLD` after it was ready (render ~40ms, encoded ~120ms, then a full second) and the
loader vanished as it began to fade in; 3D waited a whole cycle, strokes drawn out to nothing
(~0.43s of empty screen, fully in at 2.43s); 2D frames cut the old animation and then the loader to
black. Things worth not re-deriving:
(1) **The homepage hero follows the same rule with its own indicator** (2026-10-01): it has the dot
ripple, not this loader, and its artwork arrives on the ripple's beat -- see "The hero's dot ripple
keeps one beat" below. It used to hold a flat `DURATION_HOLD` after the artwork was ready.
(2) **The gallery modal's player follows the same beat from the other side**: its loader is an
overlay ON TOP of the animation (it dims the thumbnail), so it reveals at full stroke and FADES
OUT over the arriving animation rather than being covered.
(3) **A still that lands after entering Animation replaces the stashed one** (`imageModeState`)
instead of being revealed: revealed, it faded in behind the animation and showed through every 3D
Generate's fade-out. Returning to Image shows it.
(4) **`fadeArtwork` overwrites.** GSAP runs overlapping tweens side by side by default, so entering
Animation within the still's 0.5s fade-in left the fade-in running past the fade-out -- the same
still-behind-3D symptom by a second route.
(5) `check-hero-build-race.mjs` fails its widget-click step intermittently on a cold server, on the
pre-change commit too (1 of 3 cold runs) -- a harness flake, not this.
(6) **Generate LOOKS ready as the artwork starts to appear, but a click during its fade-in is
HELD and runs when the fade ends** (`loaderRevealing`, `pendingGenerate`, run from
`releaseLoader`; 2026-10-10, Aaron: generating quickly "you can bypass the fixed beat with hex
loader and it just pops in"). Clickable as the fade-in began, with the loader still up
underneath, a quick click started the next build under a loader that never re-appeared -- and
`loaderDrawnAt`, set only when the loader appears, still held the last build's moment. Rapid
stills went 1958, 945, 840, 750, 344, 243ms from click to artwork. Now, mashing the button every
60ms gives one loader appearance per Generate in stills, 2D and 3D, and the button still changes
33ms before the artwork first moves -- identical to before (measured against `6fff883`).
Three versions were built and rejected first, worth not repeating: holding the button on
"Generating" until the fade FINISHED (shipped, then reverted: the button came back half a second
after its image, "out of sync"); letting the click through and waiting for the loader's next drawn
moment (a quick Generate took up to ~2s); and simply ignoring the click, which swallowed half of a
quick run -- caught by `check-leaks.mjs` counting 4 scene builds for 8 clicks. Tile picks and slider releases wait the same way;
`restartLoaderBeat` stays as the net for anything else that starts a build during the fade.
`check-leaks.mjs` waits for the button to return between Generates rather than a fixed 1.2s.
Every path that puts a 3D build in front of the visitor goes through `threeDBuildState()` --
Generate, entering the Animation tab with 3D on, and turning 3D on -- because the first press of
the Animation tab originally built its scene with no loader at all (Aaron caught it). The first
scene has nothing to fade out but holds the same way.
**The first press still froze the loader on the phone and showed half a cycle** -- two causes, both
fixed. (1) The star LAYOUT (cached per content length, (b) above) is ~500ms of one task the first
time a length is seen: 500 of a 556ms long task at 4x CPU throttle; `generateArtwork` was 2ms and
the plates 30ms. Placement is now a generator (`starFieldSteps`): `cachedStarField` runs it to
completion, and the preview awaits `warmTunnelStars(duration)`, which runs the same generator in
~8ms slices before building -- the sliced and one-pass layouts render byte-identical (pixel hash),
and a build arriving mid-warm finishes the pending generator instead of restarting. This also takes
the stall out of a Duration change to a new length. (2) The hold was wall-clock, while GSAP -- which
animates the loader -- pauses through a long stall rather than jumping, so a stall ate its cycle.
`threeDRevealAt` is now `gsap.ticker.time`-based. The preview also draws the new scene once while
hidden, so its shader compile lands over the loader rather than on the fade-in's first frame.
At 4x throttle: one 556ms task -> two of ~85ms; the loader reaches full stroke and draws fully out
before the fade-in, every run.
(e) **The ~60 -> ~50 fps drop after ~20s was GPU headroom, NOT the display** -- a ProMotion 48Hz
idle was the first theory and Aaron's test killed it: tapping the UI in and out did not restore 60,
only pause/play did (which stops drawing and lets the GPU queue drain). Not thermal either (a reload
restored it). Desktop never reproduces it, so the lever was cost, measured with a forced sync
(`readPixels` 1px; `gl.finish()` returns instantly in Chromium and measures nothing): the 4x MSAA
layer target was two-thirds of the frame, 4.9ms of GPU time at 804x1748 against 1.7ms without it,
because every layer paid a resolve. Now only the cage and streak layers use it (`layerTargetAA`);
sky blobs, stars and overlay go through a plain target. **~5.0ms -> ~2.2ms on all four designs
tested**; the only pixels that change are the faint outer borders of star sprite quads (1.5% of
subpixels, invisible side by side). Pixel ratio barely moved GPU time; the preview canvas also lost
its MSAA (it only ever receives a copy and the logo plane). The export renderer is unchanged.
The logo mark's accent comes from `resolveDesignPalette` like 2D's; `scenePalette.js` is gone.
**Carried over from the previous (wireframe tunnel) scene, still true:**
- **`setTime(seconds, rush, logo)` drives all motion** -- no internal clock -- so the GSAP-driven
  preview and the MP4 exporter step identical frames, and everything is periodic in the cycle so
  exports loop seamlessly.
- **Flight speed is duration-independent**: `FLIGHT_SPEED` (240 u/s) x Duration of unique content,
  capped at `MAX_CONTENT_LENGTH` (2400), past which the camera does an exact integer number of laps
  (seam-safe). The speed ramp's `rush` widens the FOV mid-cycle.
- **three.js is its own lazy chunk** (~185KB gzip): nothing loads it until 3D is used, a 3D thumbnail
  is saved, or a 3D animation is played in the gallery.
- **Video tab in 3D**: Frames/Star Frames are hidden (2D-only); Duration and the geometry sliders
  apply live; the 2D frames stay in state, so toggling 3D off restores them without a rebuild (or
  starts one if none were ever built).
- **Export** renders the scene per frame into its own WebGL canvas at export resolution, with
  `exact: true`, constructing each VideoFrame in the same task (no preserveDrawingBuffer), and shares
  the whole encoder/muxer path with 2D.
- **WebGL can genuinely fail to initialise** (GPU blocklists, headless): the preview reports it and
  the studio falls back to 2D with an alert rather than a black screen.
- **Rush streaks** are one line segment per star extruded toward +z, AWAY from the camera -- the
  physically correct direction (the stars are static and the camera flies +z) -- riding `rush` and
  hidden entirely below `RUSH_STREAK_EPS`; at rush 0 the scene is pixel-identical to one without them.
  Their opacity scales with the DRAWING BUFFER's height (`STREAK_REF_H` 1800 = unchanged): GL lines
  are one device pixel at any size, so before 2026-11-20 a smaller canvas showed proportionally more
  streak -- the ad builder's half-size Flight preview about twice a retina studio's. Anything else
  drawn as GL lines needs the same treatment (the cage's wires have it, via `uViewHalfH`).
- **Nothing pops in at the far end because of the depth warp, the haze and sub-pixel coverage**
  -- see (11) above.

**A tab older than the last deploy cannot load the 3D code, and that is NOT a WebGL failure
(`utils/staleChunk.js`, 2026-12-08, Aaron: on iOS Safari the Animation tab "always" said
"Animations need WebGL", and a refresh fixed it).** three.js and tunnelScene load on demand, every
deploy deletes the previous build's chunks, and StudioPage is eager, so homepage -> studio never
loads a fresh route chunk that would trigger lazyWithReload. iOS keeps tabs alive for days across
near-daily deploys. Animation3DPreview's init and first-build catches both called `onInitError`,
whose alert blamed WebGL for ANY failure. Now: a failed dynamic import reloads the page once (guard
cleared once a scene builds) and comes back on the same design (`cf-keep-design-once`, honoured by
activeDesignSession even on /studio); a refused WebGL context is retried once after 600ms; only a
second refusal says "needs WebGL", anything else says to reload. Reproduced with a production
build by deleting the tunnelScene chunk mid-visit: the old code showed the WebGL alert, the new
code reloads, keeps the design, and the Animation tab plays. Not tested on an iPhone; if the alert
still appears there, it is now a genuine context refusal, which is a different bug.
The other on-demand 3D loads follow one rule: **what the visitor is waiting on reloads, background
work is queued.** A failed MP4 export and the Download panel's 3D preview (`renderStill`, its own
chunk, so it can be missing even while the flight plays) reload the same way. A 3D thumbnail is made
AFTER its row is saved, so the page is never reloaded under a save: StudioContext writes the job to
`cf-thumb-pending` (localStorage, per owner) and the next page load with that owner signed in makes
it. Verified against a production build with a faked Supabase: with renderStill deleted the job
stays queued and nothing uploads; with it present the thumbnail uploads and the queue empties.
Logo ink (`logoBackdrop3D`) still swallows the failure and keeps the light mark, deliberately: the
Download preview always runs first and reloads, so an export never gets that far in a stale tab.

**3D is the DEFAULT animation mode as of 2026-09-30** (Aaron: "it really captures the artwork
perfectly now"). `DEFAULT_VIDEO_PREFS.threeDMode` is true. The trap: the Video-tab mirror writes EVERY
key, so every existing `cf-studio:video` entry says `threeDMode: false` whether or not anyone chose 2D.
`writeVideoPrefs` now stamps `threeDChoice: 1`, and `readVideoPrefs` honours a stored `threeDMode`
only on an entry carrying it; older entries take the new default. Verified all three cases in a
browser (nothing stored / old unmarked false / marked false -> 3D / 3D / 2D). RESET entering 3D from a
2D animation builds a scene the way the 3D toggle does, or it would show nothing.

**The 2D animation build (2026-09-30).** A default 20+10 build was 5.4s, of which **3.0s was fixed
100ms sleeps** between frames, 1.1s JPEG + 0.5-0.85s PNG encoding and only ~0.6s rendering (desktop
GPU raster); the share/gallery load path slept **700ms** per frame, ~21s. Both now go through
`renderAnimationFrames`: a one-frame yield (`yieldToPaint`, rAF with a 100ms timeout fallback so a
background tab keeps building) and the next frame rendering while the previous one encodes, at most
two in flight. **5.4s -> 2.35s Chromium, 5.8s -> 2.5s WebKit**; a real 2D Export MP4 unchanged
(3840x2160, 120 frames, 5.000s). A null `toBlob` now rejects and returns the controls instead of
throwing out of the callback and stranding "Generating". Older notes calling the 2D build "30s+" are
stale. **Playback was measured and left alone**: ~3 frames + ~2 star frames composite at once by
design; `autoAlpha` on the hidden frames changed nothing measurable and risks the decode race the
preview's `decode()` wait exists for, so it was reverted.

**What was tried and why it went**, so it isn't re-proposed: floating lattice monuments and
floating shards (July) popped in at a dark fog line; the wireframe lattice TUNNEL read as a
different object (LINES over dark fog) and its sliders only filled the scaffold. In the
2026-09-29 rebuild: round 1, the plates' triangles as 3D sheets, looked right paused but moved
like flat cards turning back and forth and ran at 28 fps at full coherence; round 2, a mirror-
tube kaleidoscope ("not quite like that", and still rotating); round 3 compared no mirrors / a
static tube / loose free-standing mirrors, and Aaron picked no mirrors; round 4 fixed their soft
edges with vector plates; round 5 brought the cage back, capped and adapted; round 6 made the
artwork flow out of the centre.

### Saved animations: 3D saves, and the gallery plays both kinds on request (2026-09-30)
Aaron: saving 3D, plus "loading the modal with the thumbnail and the user can press the play button
and that loads the 2d/3d animation so its consistent and playable but on user choice".
**Format (`src/lib/savedAnimation.js`) -- both kinds stay `kind: 'animation'`**, so no migration
(the column's check allows only image/animation) and no deploy ordering. `data` tells them apart:
2D `{ animation, frames: [compact...], video? }`, 3D `{ animation, mode: '3d', sceneVersion, design,
video }`. A flight is a pure function of one design + Duration (no `Math.random` in tunnelScene; the
seam is byte-identical), so a saved one is ~300 bytes. `video` = `{ duration, speedRamp, logoMark,
starFrames? }` is new for BOTH kinds; rows from before have none and replay with the defaults.
`SCENE_VERSION` is a record like `generatorVersion`, never a rendering instruction: a saved flight
always replays with the scene code in the bundle (Aaron accepted this, as for 2D).
Things worth not re-deriving:
(1) **The 3D thumbnail is a real WebGL frame of the flight** (`animation3d/renderStill.js`, exact
path, lazily imported), taken at the SEAM (`STILL_AT = 0`): compared across 0-0.5 on three designs,
the seam is when the first plate fills the view; by 0.3 the rush streaks cross it.
`backfill-thumbnails.mjs` SKIPS 3D rows explicitly -- it has no WebGL and recomposing the 2D design
would replace the still with a different picture. **`scripts/backfill-3d-thumbnails.mjs` re-renders those**, with
the app's own `render3DStill` in a GPU-backed Chromium page off a Vite dev server -- run it whenever
the 3D scene changes how a flight looks (first run 2026-10-19, after the nebula volume: 10 rows).
`--dry-run` writes previews; a real run keeps each replaced thumbnail under `.thumb3d-backfill/`. `check-render-regression.mjs` now includes 3D
rows' designs (they print), and still leaves 2D animations out.
(2) **Animations never print, 3D included** (`printableRow`). A 3D row briefly printed as its one
design; Aaron pulled it because the artwork picker (images only) couldn't offer it, and the deeper
reason: its thumbnail is a frame of the flight while the print is the flat 2D artwork, which can look
nothing alike. Don't add animations to the picker either -- the same mismatch lands in its tiles.
(3) **Loading a share link switches the studio to the row's mode.** A 2D row loaded with 3D on
showed NOTHING -- the 2D preview only renders outside 3D -- which predated this but became the
common case once 3D was the default. Loading also applies the row's Duration/ramp/logo.
(4) **Changing a recorded playback setting clears "Saved"** (`SAVED_PLAYBACK_KEYS`, both kinds),
guarded on `prevState.isSaved` so a load -- which sets those settings and `isSaved` together --
does not read as an edit.
(5) **The modal opens on the thumbnail; play is a choice** (`GalleryAnimationPlayer`). 3D builds in
ms and is held behind the hexagon loader for one `HEXAGON_CYCLE`, like the studio. 2D rebuilds every
frame square at `DISPLAY_RENDER_CAP` (phones keep 1440 copies) with a "Building frame n of N" count;
seconds and ~20-30 decoded images, which is why it waits to be asked. Tap pauses. Closing cancels a
build and revokes every frame. The 2D frame builder now lives in `render/animationFrames.js`,
shared by the studio and the modal.
(6) **Clear the playing state on CLOSE, not on the next open** -- clearing it on open rendered the
player for one commit when the same design was reopened, and that throwaway 3D mount logged "preview
init failed" (its container was already gone). Animation3DPreview also now bails if its container
has disappeared by the time three.js loads.
Verified against a mocked Supabase in Playwright (every request intercepted -- nothing touched the
live project; `.lab/mocksb.mjs`): 3D save stores a 297-byte row and uploads a 640x640 still; its
share link replays in 3D with its saved Duration and reads "Saved"; a Duration change clears it; a 2D
save records its playback and its share link plays in 2D under the 3D default; in the modal, image /
3D / new 2D / pre-`video` 2D rows each behave, closing mid-build leaves nothing -- desktop and a 402px phone viewport, no console errors.

### Pre-merge sweep of the 3D branch (2026-09-30) -- what it found
Aaron asked for "a thorough check across the board" before merging. Every repo check passes
(typecheck, lint 0 errors, reexport, render-density 390/390, render-regression, label-backdrop,
legwrap-taper, routes 10/10, leaks 11/11, hero build race, route-intro-once) plus the session's own
end-to-end tests. Four real bugs came out of flows no check exercised, all fixed:
(1) **A palette or slider edit in 3D was treated as a new piece** -- the preview compared design
OBJECTS, and every edit makes a new one, so each release faded the flight out and back and restarted
its loop. `Animation3DPreview` now compares SEEDS: a new seed gets the loader sequence; the same seed
reshaped swaps in place, debounced, keeping its position (measured: opacity never below 1.00).
(2) **Leaving Animation mid-2D-build crashed the build** (predates the branch): `onModeToggle`
nulled `animationConfigs` under the running loop, which threw on its next frame. Builds now take a
token (`startAnimationBuild`/`cancelAnimationBuild`); leaving the mode or starting another build
stops one between frames, quietly (`AnimationBuildCancelled` is not an error).
(3) **Save could store a PARTIAL 2D animation mid-build** -- it counts `animationConfigs`, which the
build appended to frame by frame. Configs are now collected locally and published only with the
finished set.
(4) **The Image tab was empty after opening a shared animation** (both kinds) -- the studio never had
a still to restore. It now renders the animation's own design (a flight's one design, a 2D
animation's first frame), or a fresh one if there is none.
Also verified in the flows test: 3D toggled on mid-2D-build and back, exports 3D 9:16 (2160x3840) and
2D 1:1 (2160x2160) with the logo on, and the phone-sized studio (3D default, Generate, no overflow).

### Local ad builder (`ad-builder.html`, `src/adBuilder/`, 2026-10-06)
**Work that overlaps (2026-12-26).** An Explainer came out with its wall overlapping at 16:9: `proof/kit.js`'s frame (`W`, `H`,
`spot`) is shared, and a 9:16 build still running set it back partway through. A build calls `resume()` (`resumer`)
after EVERY await: it restates the frame, or stops an abandoned build (eight quick size changes took 45s and reached 16 WebGL
contexts; now 5s and 4). In `AdBuilder.jsx`, what ends minutes later (a post, a take, a link) checks that its ad is still the
open one (`file.opening`, the tokens): a post used to be recorded on whichever ad was open. Save asks before replacing another ad's file.
**Captions and tags (2026-12-24, supersedes (9)'s wording):** the first line says what THIS post shows, in words people
search for ("Generative art on a tee and a hoodie."), then the piece by its plain name, then the bio's tagline LAST, as
Aaron did in nearly every caption he rewrote. `postText.js`'s `About` carries the format, products and slides. Each
format picks its own tag set until one is chosen (`tagSet: null`); Wearable art's fifth tag names the product. Flight
quality shows only the settings the format uses (Proof has no motion blur; Style detail needs a drawn nebula).
Since 2026-12-27 the tagline closes only product Reels and feed posts: the explainer said the same thing three times (Aaron), and
a flight shows nothing to wear. The explainer says what can be changed and what is free; the flight, that yours can be flown through.
**A video's cover has a default for each format (2026-12-27, Aaron: choosing it with the timeline "feels a bit odd"; picked from
renders of his own ads).** `coverTime.js`: Reel = the last product settled, labeled with the product and not its side (`cover` in
`reel.js`'s draw); Explainer = the end; Flight = 80% through (1.5s left some pieces nearly empty; none suits every piece). The Cover section
(`Cover.jsx`) shows it cut as the profile grid does; "Use this frame" keeps a time in `post.covers`, one per format. Not
`cover.js`: beside `Cover.jsx` a Mac's file system takes the two for one, and the page does not load.
**An ad names itself (`adName.js`, 2026-12-27, Aaron: "naming them is annoying"):** piece, then its products or its format, then a
number only when that is taken. It shows as the field's placeholder and follows the ad until one is typed or it is saved; it does
not change after that, since the link's tag (utm_content) carries it. Clearing the field asks for a fresh one.
**The bucket hat had no on-model photos in the ad builder (2026-12-27).** `label_inside` is submitted, so `hideUnsubmittedViews` took
"inside" for a side worth showing, and the hat's flat inside shots filled all 8 places. Labels no longer count there. The shop was never
affected: its strip is picked by hand, and `instantMockupStore` already left labels out.
The same day the builder stopped capping its photos (`maxViews` in `useMockup`; the 8 is for the shop's strip) and got a size picker
(`slot.size`), shown only where sizes are photographed or printed differently. The bandana starts on M: S is a dog. The pillow's and the
phone case's lifestyle photos are still not asked for: a group a size does not have fails the whole mockup.
**Starting the next ad (2026-12-27):** New empties the builder but for format, size and timing (music went too from the same day, at Aaron's ask), with an Undo until a piece is
picked. Picking another piece in an ad already saved or posted also starts a new one, keeping its products: Save used to write the new
piece over the ad just posted.
**The ad builder never loses work, and says why it can't post (2026-12-27, Aaron: "make the entire ad builder experience
the best it can be").** Unsaved work is a draft in localStorage (`drafts.js`), written as it changes and brought back on the next
load; a Web Lock keeps a second tab from taking it. New, Open and another piece put unsaved work away, and Open shows it as "Not
saved". What counts as unsaved is `keyOf` in AdBuilder: not a take that came with a new length, slides that follow the photos, or the
record of posts. An ad belongs to one format: changing the format of a saved one starts another ad with the same piece and
products, and changing back returns to it (`homes`). Posting saves the ad first, always, and afterwards writes only the
record into its file. Undo covers a product removed or changed, another piece, New and Remove music; "Last take" goes back
through re-rolls. Post stays at the foot of the panel with the reason beside it when it can't be pressed, and the
confirmation shows the cover, the caption and what is missing. Open is a grid of covers (`.ads/covers`, made after a save, or
when an ad without one is opened) with Duplicate and Delete; deleting moves the ad to `.ads/deleted`. Every angle follows the
products' photos until the slides are changed by hand (`feed.auto`).
**The builder's spacing (2026-12-27, Aaron: "some of the text feels a bit tight").** The site's unlayered `.v2 p { margin: 0 }`
beat every Tailwind margin on a paragraph, heading or list, so labels and notes had no gap at all; `adBuilder.css` gives those back
with `revert-layer`. Its small print is 13px, the site's smallest, and every row of choices is the one `Segmented`.
**On v2 the builder wears the site's look and Proof is the only motion style (2026-12-24, Aaron: "remove the old
motion styles too").** Its page is `V2Root` + the parts in `src/v2/parts` (`ui.jsx` wraps them, `adBuilder.css` styles
inputs and the frame). DELETED: `adComposer`, `blockType`, `captions`, `cutShader`, `explainComposer`, `lockup`,
`logoPanels`, `rippleLens`, `shutter`; with them the Look switch, caption and text styles, Framing, text position and
Explainer motion blur. So (6b), (6c), (6e)'s layered preview, (12)'s captions and (15) below are HISTORY (still on
master and at the `v1` tag). Every saved ad, however old, opens in Proof. Flight mode's Seed and name is
`proof/flightText.js`; the feed's seed card is `proof/seedCard.js` (Home's "8 characters" columns); `photos.js` measures a photo's alpha; `productNames.js` holds the short product names a new
product needs. `.v2 button { color: inherit }` is unlayered and beats Tailwind's text colors: use `text-(--bg)!` on
buttons. The v2 worktree's `.ads` is a symlink to the main folder's (`.gitignore` says `/.ads`, no slash).
Instagram Reels for the brand: the design's 3D flight as the hook, slowing toward its loop seam,
then each product photo assembling out of FacetSwap's facets on a bar line of the music, with
`chromaforge.app` over the products. `npm run ads` starts the dev server and opens it (with
`npm start` already running, it is `http://localhost:5173/ad-builder.html`). Shape decided with Aaron (2026-10-06): products come AFTER the flight, never inside it (a
cutout or model flying past is on screen too briefly and too small to sell anything, and a magnified
bitmap goes soft -- the round-3 plate problem); Instagram only, so 1080x1920 at 30fps with no ratio
picker (superseded 2026-11-03: see (13), Sizes); no end card (a Reel loops, and the URL rides the product shots instead). The July plan for
this (shirts flying through the tunnel) was deleted by Aaron; don't revive it.
Eight things worth not re-deriving:
(1) **Dev-server only.** A production build bundles `index.html` alone, and the routes the page needs
live in `scripts/ad-builder-dev.mjs`, a serve-only Vite plugin. Verified: nothing from it is in `dist`.
(2) **Music is Orrery's, with no copy here** (Aaron: "I'd hate to have two versions"). Orrery's own
export renderer (`~/Workspace/orrery/src/render.js`, or `ORRERY_DIR`) is served raw at `/orrery/` and
loaded by URL in a hidden iframe, exactly how Orrery's EXPORT runs it -- its audio modules keep
module-level state. Loaded by URL rather than imported so typecheck and CI never look for a folder
only this machine has. Orrery gained `src/share.js` (its share-link format, moved out of `main.js`)
and its render iframe exposes `planFromShare` and `exportBeatZero`. Paste an Orrery SHARE link; the
plan's tempo sets the bar length, and every cut lands on a bar line.
(3) **Every render is a new performance** -- Orrery picks notes with `Math.random` -- so a take is
kept as a WAV in `.ads/media` and saved with the ad; Re-roll renders another. A take renders BY
ITSELF when a link is loaded and again whenever the ad's length changes (it used to wait for a
Render click, so the preview played silent, or ran out of music partway through the loop); only the
latest request lands, and an open saved ad decodes its take before applying anything, so it is never
replaced by a fresh render. Export waits until the take fits the ad. Orrery starts beat 0
at `exportBeatZero` (0.12s); the builder renders that much extra and drops it.
(3a) **A song link** (Orrery's FORM set to SONG; 2026-11-02, Aaron: "I definitely don't want to only
get intros") plays the same every time, so it is not taken from its intro: Orrery's `songPlanFor`
starts it in the bars before its first drop (or chorus, or swell) so that lands on the ad's payoff
-- `hookAt`: the first product in the Reel, the bar line before Wear in the explainer, the loop's
start in the Flight mode -- and lengthens a song whose last chord would come before the take ends.
`songLevels` (2026-11-12; was `levelOfSong`) presets the level and turns a build down so the drop lands about 3 dB louder, as Orrery's own export does. From the drop on, a take is the song
note for note (checked against a full render's note log). Takes are keyed by length AND `hookAt`
(saved as `music.hookAt`; an ad saved without one keeps its take). Re-roll on a song is a new seed
-- Orrery's NEW SONG -- kept in `music.plan`, so the other lengths and the saved ad are that song.
(4) **Photos are copied into `.ads/media`** (gitignored) through the dev server: Printful's mockup
URLs expire in days, and an image from another origin taints the canvas the exporter reads.
(5) **Mockups go through `useMockup` with the product page's DEFAULT print options**
(`mockupDefaults.js`, mirrored from ProductPage's initial state -- change both together). Matching
exactly also means a mockup made on a product page in the last 12h comes out of `cf-mockup-cache`
here for free. A mockup is only ever made on a click: each one is a permanent Printful library file.
(6) **A new product slot defaults to Full frame, and a new ad to a 1-bar flight** (2026-10-10, Aaron:
Card and Cutout "don't work universally on all mockup shots"; a 2-bar flight left ~4.4s before
anything said what the ad was). Saved ads keep the fit and timing they were saved with, and a saved
slot with no `fit` still falls back to `cutout`, so nothing already made changes.
**The photos are still Printful CUTOUTS** (2026-10-06). A mockup task with
`format: 'png'` comes back with the background already removed -- flat lays AND on-model shots,
measured on one approved task (257: 50-74% of each 2000px view clear, a 0.3-0.5% antialiased edge, no
halo, no baked shadow). The builder asks for 2000px PNG (`createMockupTask`'s `format`/`width`,
keyed separately in `useMockup` so the shop's JPG keys are byte-identical). A cutout is placed by its
own alpha: anything running off the image's BOTTOM edge is an on-model shot (Printful frames people at
mid-thigh) and rises out of the frame's bottom edge; anything else floats in the safe zone with a
shadow. Card (the photo on a panel) and Full frame (a cover crop, which loses 44% of a square's width)
remain per product. **Full frame is not "opaque"**: a cutout PNG cover-cropped is still a person on a
clear background, so whether a photo hides what is behind it is measured (`covers`), never read off
the fit -- assuming it left the outgoing photo standing through every cut, then popping out, and froze
the flight behind it (Aaron, 2026-10-06). `printful-mockup` forwards `width` (deployed 2026-10-06; checked by diffing the
live function against the repo, not yet by a real 2000px task). The shop never sends it, so its
previews stay at Printful's default 1000px.
(6b) **What makes it feel alive:** the flight keeps drifting behind the products at `BG_DRIFT` of
real time (its ramp is nearly stopped at the seam, so it stays a drift); floating products push in,
bob and rock over two bars; a cut between products is ONE sheet of glass (`cutShader.js`, 2026-11-06), the first product's
arrival too: the facet lattice as panes in a WebGL2 canvas of their own, which never leave the frame
while a wave crosses them, each bending and splitting what it shows. Aaron, on seeing it: "the new
glass is perfect". Worth not re-deriving, because each was built and rejected on the way:
- **Facets running both ways** (`drawFacets` backwards under `drawFacets` forwards, the original)
  meet at the centre, where the new photo arrives first and the old leaves last: two people standing
  on top of each other. Swapping per triangle as one wave ("still disconnected") and cutting the old
  facet away by the new one's shape (rims of the old photo left standing) did not fix it either.
- **The first glass was gorgeous but "just one replacing the other with a wipe".** Three things make
  it one photo becoming another: both figures travel ONE path between their places and sizes
  (`figureOf`, the composer's `match`), each refracts through the other's soft shape (mip levels as a
  height field, read a full texel apart or the slope jumps into brushed-metal streaks), and the wave
  is wide with panes turning in a scattered order, so there is no front to follow.
- **Each pane's hand-over must stay narrow** (0.1 of the wave), or the two people ghost through each
  other. The frame stopped mid-cut is deliberately unsettling, and Aaron loves that.
Photos are uploaded in `setPhotos`, poses are uniforms, and motion blur is more moments averaged with
constant-alpha blending, so no cut stalls on an upload or copies out of WebGL more than once a frame.
The Glass on the site's product photos was considered and declined: a melted mid-frame is right for
an ad and wrong on a mockup someone is deciding to buy.
**A pulse on every beat was built and rejected on sight** (Aaron: "so very weird and creepy") -- a
garment, and an on-model shot most of all, throbbing to the music reads as breathing. Don't re-add it;
the music already sets every cut.
(6c) **The text is the site's wordmark lockup, not a caption** (`lockup.js`; Aaron: the plain URL
"feels odd"). Logo + CHROMA (Exo 400) + FORGE (Exo 900, accent-soft), a hairline in the DESIGN's
palette, the URL under it. Products are laid out clear of its band (bottom by default, Aaron's
call), inside Meta's Reels safe zone (top 14%, bottom 35%).
**It arrives one beat after the first product with ONE entrance, "Line"** (2026-10-07): a light draws
the hairline left to right across one beat and each piece rises up out of the line as the light
passes it, then the URL drops down out of it. Three were built and compared in the builder (Line,
the old resolve-in fade, and a hammer "Strike"); Aaron liked Line and Fade, found Strike's spinning
logo odd, and agreed to keep only one -- **the same entrance on every ad is what makes the brand
recognisable**, since design, products and music already change each time. Don't re-add a picker.
Three things worth not re-deriving:
- **Every piece is pre-rendered into sprites** (glyph, dark shadow, and a white mask and glow tinted
  per frame), so letters move independently and no canvas shadow is drawn per frame (slow in Safari).
  It also fixed the CHROMA hue-wave's shadow: drawn live, one canvas shadow per letter had to switch
  from the dark drop shadow to the colour glow, so it dropped out and snapped back letter by letter
  (Aaron: "the drop shadow animates a bit awkward"). Now the dark shadow is constant and the glow
  fades in over it -- measured with the lockup alone over grey, the largest frame-to-frame change in
  the shadow under each letter went from 1.1-2.0 grey levels to 0.1-0.2.
- **The hue-wave runs at most once every 2 bars** (`WAVE_MIN_BARS`, counted from the first product's
  downbeat): on every cut it ran back to back at a fast tempo (Aaron: "pulsing the logo color wave
  back to back felt odd"). 1 bar per product = every other cut, 2 bars = every cut, at any tempo.
  A glint runs along the hairline with each wave.
- **Everything over the flight has motion blur; the flight never does** (`shutter.js`, 2026-11-06,
  Aaron: "motion blur anywhere that we can add it. just not the flights"): the moments across a full
  frame's shutter (`SHUTTER` in adComposer; up to 16 in the file, 6 in the preview), averaged on a
  transparent layer over a flight rendered once, sharp. The explainer's own whole-frame blur, which
  does include its flight, is fine by Aaron and stays. For the lockup, a piece that has landed is drawn
  once and stays sharp, and the wave and settled lockup are byte-identical to no blur. For the
  products, a cut takes every moment and a landed product's slow drift only enough to move about a
  pixel between them (`momentsFor`). Averaging a TRANSPARENT layer takes two steps per moment
  (`destination-out`, then `lighter`, both at 1/(i+1)), which stayed within 5/255 of a floating-point
  mean. Source-over at that alpha, enough over an opaque frame, was off by up to 202/255 with ~1.4x
  the ink; `lighter` at a flat 1/n was off by 8 from rounding. The explainer passes no shutter:
  it already averages whole frames (flight included), and both would blur twice.
- **In the preview the lockup is its own layer at the EXPORT's size** (`lockupCanvas`, covering only
  its band). The preview draws at 540x960 and is shown ~1.5x larger on a retina screen, which made the
  text and hairline soft -- the "crunchy" Aaron saw. The export was always sharp. The flight and
  products stay at preview size.
(6c2) **The first product arrives `SEAM_LEAD` (1.5s of flight time) BEFORE the loop seam, not on
it.** The speed ramp nearly stops the camera at the seam (0.03x), and its last 1.5s run under a third
of full speed, so ending the flight on the seam left a dead stretch before the first product (Aaron:
"a pretty long gap of the scene slow"). The product now lands at ~0.35x, with the flight still slowing
behind it. The flight is still the same number of bars -- it shows an earlier, faster stretch.
**It never STARTS before `SEAM_LEAD` after the seam either**, so a flight is one arc (~0.35x, the
peak, ~0.35x) that never passes the near-stop; a flight longer than that 7s window plays it slower
instead (2026-10-06). Before, 3 bars at 70bpm stalled 1.8s in and 4 bars at 110bpm opened at 0.03x.
(6d) **A product slot holds several photos, each its own beat** -- one mockup returns a full set,
so one product can carry a whole ad. A photo takes its place in the order when CLICKED (a placeholder
filled when its file lands), because downloads finish in any order. The view strip is the product
page's `ScrollStrip` with `dragToScroll` (a mouse drag scrolls and selects nothing; the scrollbar is
draggable). Ads saved with a single `photo` load as a one-photo list (`slotPhotos`). **Choosing a
different design removes every mockup photo** (Aaron: they kept playing the old artwork); own photos
(`source` `own:`) stay, and opening a saved ad keeps its photos, since they were made of its design.
(6e) **Performance -- the Safari slowdown was the THUMBNAIL GRID, not the preview** (2026-10-06).
Aaron saw ~20fps in Safari, 9fps with more of the saved-designs grid loaded, and 60 the moment the
grid scrolled out of view (Firefox: 120 throughout). Safari was repainting the side panel every
frame the preview drew, rescaling every loaded 640px thumbnail into its 73px tile each time. Two
earlier "causes" were coincidences of that: adding music and adding a photo both meant scrolling the
panel down to those sections. Fixed by drawing each thumbnail ONCE at its display size
(`DesignThumb`, a canvas, loaded as it nears view), giving the panel, the grid and the preview their
own layers, and updating the readouts ~10 times a second. Confirmed by Aaron in Safari.
Things worth not re-deriving:
- **Neither Playwright engine reproduced it**, headless or headed: 59-60fps everywhere. Only his
  Safari could, and a Chrome Energy Saver theory and a "Safari throttles silent pages" experiment
  (an inaudible keep-awake tone) were both wrong first. The readout under the preview (fps / draw
  ms) is what separates "drawing is slow" from "the page is", and the decisive test was Aaron
  scrolling the panel while watching it.
- **The preview is layered**: the flight shows on its own WebGL canvas and the products and lockup
  draw on a transparent 2D canvas above (`createAdComposer`'s `layered`), so no frame copies out of
  WebGL -- a read-back, and in Safari a cross-process one. The export still composites into one
  canvas. Not the cause here, but it halved draw cost and stays.
- **The panel's `will-change: transform` makes it the containing block of anything `fixed`
  inside it**, so a modal rendered in the panel is not full-screen: it sits at the top of the
  panel's scrolled content. Post's confirm dialog did, and its autofocused button scrolled the
  panel to the top on every Post (2026-10-14). Render any overlay from the panel through a portal
  to `document.body`, as InstagramPost now does.
- **The settled lockup is cached** and blitted on whole pixels once its entrance and any hue-wave
  are done; every piece sits on whole pixels vertically, so it matches the live drawing (largest
  difference at the hand-off 3/255, the tail of the wave).
- **A music render still runs on the page's main thread** (same-origin iframe): progress updates
  are 5% steps, which removed every long task at 1x; a renderer on another origin, e.g. `[::1]`,
  would get its own process if that ever matters. safaridriver would not create a session from an
  agent shell (timed out three times with remote automation on), so plan on Aaron's eyes for Safari.
(7) **Shared with the app, not copied:** `lib/videoEncode.js` is the studio's encoder moved out of
`DisplayCanvas` unchanged (codec choice, bitrate rule, back-pressure), plus an AAC track restored from
3e14cc8 for the builder only -- studio downloads stay silent. `components/ui/facetMosaic.js` is
FacetSwap's drawing as pure functions of time. Verified: `check-leaks.mjs` 11/11 (real 3D export and
the failed-export recovery go through the moved encoder), and the facet drawing pixel-identical to
FacetSwap's original in 21 of 21 cases (3 origins x 7 moments).
(8) **One draw function for preview and export** (`adComposer.draw(ctx, t)`), the studio's rule; the
export composer runs the flight `exact`. Verified end to end: a real export is 1080x1920 H.264, 277
frames, 9.23s, with a 48kHz stereo AAC track at -17.9dB mean; the signed-in pass lists saved designs
and reopens a saved ad with its music. **Not exercised:** generating a mockup from the builder itself (the cutout
pass used the PNGs from the one approved task, uploaded as own photos). **Instagram upload, 2026-10-10:**
the raw export (30 Mbps, level 5.2, the builder's own AAC header, audio 0.05s past the video) posted
fine from the iPhone APP. The instagram.com web uploader failed every attempt with "Something went
wrong", in Safari and Chrome, on that file and on a clean re-encode alike -- an account-side web
limit (the account was a day old), not the file. So the export was NOT changed; post from the phone.
The web uploader also defaults to a 1:1 crop -- pick Original for 9:16.

(9) **Section 7 · Post is the caption helper** (`PostCopy.jsx`, `postText.js`, 2026-10-10): a caption
written from the ad (the bio's "Hit Generate. Get art. Wear
it." FIRST, since a Reel shows only the first line, then the design and products, then plain `chromaforge.app` -- no ✦, which reads as the AI sparkle; an explainer adds its garment's CC-BY credit; no seed talk, no emoji) until typed into, four curated hashtag sets, and Copy caption
(caption + one set). **Each set is exactly 5 tags** because Instagram caps
a post at 5 (Dec 2025), caption and first comment together; every set leads with #chromaforge. Saved
with the ad as `post`. **The store link is in section 1 · Design** (`ShopLink.jsx`; moved there 2026-11-21,
Aaron had missed it at the bottom of Post under a studio link he never asked for, now removed): a picker
(the homepage, the shop, or any product -- the ad's own first) builds `chromaforge.app[/shop[/<id>]]?id=<design>` for an
ad's Shop Now button, landing already wearing the design (`lib/linkedDesign.js`); saved on
`post.linkTarget`. Only a saved design (one with a row id) can be linked. The Explainer offers its garment
(tee 257, hoodie 388) first. The helper file is `postText.js`, not `postCopy.js`: macOS's case-insensitive
filesystem resolved `./PostCopy` to the lowercase file.
(10) **Post Reel posts straight to @chromaforge.app** (`InstagramPost.jsx`,
`scripts/ad-builder-instagram.mjs`, 2026-10-12; first real post published the same day). Instagram
Login flavour of the API (no Facebook Page), v25.0. The API only takes a public `video_url`, so the
dev server `scp`s the MP4 and cover JPEG to `public_html/_ig/` on Hostinger under random names,
HEAD-checks the URL, creates the container, polls `status_code` every 15s (10 min cap), publishes,
then `rm`s both files (and sweeps anything there over 2h old on the next post). No GitHub deploy is
involved. Five things worth not re-deriving:
- **`upload.yml`'s rsync (the deploy) has `--exclude=/_ig/`**, or a site deploy landing mid-post would delete
  the file Instagram is fetching (`--delete-after`). Excluded paths are never deleted remotely.
- **The SSH host key is pinned** (same line as the workflow, written to `.ads/known_hosts`). The key
  is `~/.ssh/chromaforge_hostinger` unless `CF_SSH_KEY` says otherwise.
- **The token never reaches the browser.** `INSTAGRAM_ACCESS_TOKEN` in `.env.local` (re-read every
  call via vite's `loadEnv`, so no restart); renewed copies (weekly, 60-day tokens) live in
  `.ads/instagram-token.json`, used only while `.env.local` still holds the token they came from.
- **Instagram gets its own encode**: 18 Mbps video (measures ~17.5), audio capped at 128 kbps
  (`encodeMp4`'s `audioMaxBitrate`) -- the API refuses over 25 Mbps / 128 kbps. Export MP4 is
  unchanged. Cover = the frame under the playhead.
- **The first real post (2026-10-12) looked pixelated in the app, and our file was NOT the cause.**
  The 10 Mbps upload measured 47 dB mean / 42 dB worst PSNR against a near-lossless export, i.e.
  visually clean. The API's `media_url` is a fixed 720p ~2 Mbps rendition for EVERY post, phone
  uploads included, so it cannot show what the app plays. Suspected cause: Instagram's HD rendition
  arrives later than the first playback.
- **Uploading at full Export quality changes nothing -- tried and removed (2026-10-12).** The
  Export MP4 file as-is (~68 Mbps / 194 kbps, over both stated limits) was ACCEPTED, and Instagram
  served it at exactly the tier of every other post: 720x1280 at 2.8 Mbps, against 2.2 Mbps for the
  phone upload. Most likely explanation, per Meta's engineering blog and Mosseri: new uploads get a
  cheap basic encode, and the full high-quality encodes are spent on videos with enough watch time,
  however they were uploaded. Don't re-propose a higher upload bitrate as a fix.
- **A phone upload is NOT better for viewers.** It looked perfect instantly only on the phone that
  posted it, which plays its own local copy; viewed on instagram.com, the phone post and the API
  posts look the same (Aaron, 2026-10-12). So Post Reel loses nothing against posting from the app.
  Frame-rate stutter seen in Safari on instagram.com is Instagram's web player, not the file.
- **A token or access error links to developers.facebook.com/apps/** (codes 10, 102, 190, 2xx or
  HTTP 401 -- not every OAuthException, which Instagram also uses for bad parameters and rate
  limits). The 2026-10-13 "API access blocked" (code 200) was cleared from that dashboard.
- **Posts are recorded on the ad** (`post.posted`, auto-saved when the ad has a name), and the
  confirm warns on a repeat. Under 3s (Instagram's minimum) Post is blocked. The API cannot delete a
  post in this flavour -- that is done in the app.
Verified in Chromium with the four routes stubbed (render -> upload -> post -> poll -> record, 0
console errors) and the real routes' refusals and failure cleanup on a dev server. A real post then ran end to end on
2026-10-12 (https://www.instagram.com/reel/DeZt9TfiVyW/).

(11) **Feed posts: a single image or a carousel** (`feedPost.js`, `FeedSlides.jsx`,
`FeedPreview.jsx`, 2026-10-12). Aaron picked two formats from a mockup round
(https://claude.ai/artifact/L8Dh8v3zL3DcS2woDHAuZn): "one design, every angle" (a carousel) and
"standing in its own artwork" (one product photo set into its design, a single image). They are ONE
mode: a Reel / Feed post switch in the header, then the design and product photos as before, and a
list of slides -- Artwork, a product Photo (set into its dimmed artwork by its alpha: on-model shots
rise from the bottom edge, flat cutouts float; a close-up whose subject runs off the photo's top or
sides fills the slide, gaps showing the artwork -- placed as a cutout it left a hard edge mid-slide), Close-up (the artwork at 3x,
cropped to its busiest window), Flight clip (one whole loop, silent MP4) and Seed card.
"Every angle" and "One photo" are presets. 1080x1350, at most 10 slides (the API's carousel limit;
the app allows 20). Things worth not re-deriving:
- **Posting reuses the Reel route.** `startPost` also takes `{ items: [{ type, id }], caption }`:
  one image posts as a photo; 2-10 items make a child container each (`is_carousel_item`), then one
  `CAROUSEL` container. A feed post of only the flight is blocked: Instagram posts any lone video
  as a Reel, and that is the Flight mode below.
- **Flight mode** (the header's third choice, 2026-10-14, Aaron: a flight-only post "is actually a
  reels", so it does not belong under Feed post): the flight on its own as a **9:16** Reel
  (`FLIGHT_W`x`FLIGHT_H`, 1080x1920), posted through the Reel route with the frame under the
  playhead as its cover (`renderFlightFrame`, exact, copied out of WebGL in the task it was drawn;
  also the Cover button). The scene recomposes for the shape, so it is not a padded
  4:5. No products or lockup; its options are saved with the ad as `flight` (the same shape as a
  flight slide's). A flight slide inside a carousel stays 4:5.
  **It shares the Reel's Music section.** With a take loaded, Length becomes whole BARS
  (`flight.bars`, 3-30s at the take's tempo), so the loop ends on a bar line the way the Reel's
  cuts do; without music it is plain seconds. The take renders at the loop's length (`adLength`),
  and every take of the loaded plan is kept for the session by length (`takes`), so switching
  between Reel and Flight, or changing a length and back, restores the take it had instead of
  rolling a new one (which on a saved ad replaced its saved take). Re-roll replaces only its own
  length's take. The preview always runs on the Reel's
  transport (Play/Pause, scrubber; FlightPlayer's `clock`): the take's clock with music, the wall
  clock without, looping at the flight's length. The take is muxed
  into both the download and the post (audio capped at 128 kbps for Instagram).
- **Each flight slide, and the Flight mode, carries its own `seconds` (3-15), `ramp` and
  `objects`** (2026-10-14, Aaron).
  Objects is the 3D scene's `chance`, the share of plates carrying geometry (it also thickens the
  cage). A stored design states no odds, so absent it resolves to the legacy **0.4** -- which is
  why flights here look sparser than the studio's (0.9). Overriding it pins the design's own
  geometry layer (`present`) first, so new odds never re-flip that coin. A slide without the
  fields is the old 6s ramped loop at the design's odds, byte-for-byte. The Reel's flight is
  unchanged and still uses the design's odds. **Verified with a real carousel
  post (Aaron, 2026-10-12: "it looks great")**; a single-image post has not been made yet.
- **Every still slide is rendered by one function for preview and file** (`renderStillSlide`); the
  preview's flight clip plays the cached scene live and is encoded `exact` only on export or post.
- **A finished slide render is always kept** (keyed by design): throwing away a render cancelled by a
  photo decoding mid-render left slide 1 on "Rendering..." forever, caught in testing.
- Saved ads gain `format` and `feed.slides`; an ad without them opens as a Reel. The Reel's 3D
  composer only runs in Reel mode.
- The seed card mentions seeds, which Reel captions avoid; it stays in the preset because it was in
  the approved mockup. Remove the slide per post if that rule should apply.

(12) **Explainer: a Reel that shows HOW the site works** (`explainComposer.js`, `explainShirt.js`,
`captions.js`, 2026-10-26; Aaron: friends seeing the Reels didn't realise they could make and save
their own art). The header's fourth format. Three sections on the music, no UI: **Tap** (a
fingertip taps and fresh pieces burst out of the tap point, quickening onto the chosen design),
**Keep** (the camera pulls back: the piece is one card in a wall whose columns slide), **Wear**
(the wall falls onto the design's flight at constant speed, the garment rises in, the card slams
into its chest with the hero's shockwave and sparks, the garment turns once). Captions: "Tap to
make art." / "Keep the ones you love." / "Then wear it.", key words make/keep/wear in FORGE lime.
**At 9:16 the captions and lockup sit mid-frame, over the garment (2026-12-11).** Instagram's home
feed shows a Reel cropped to about the middle 66% of its height with the account name over the top
(measured off Aaron's screenshot; a boost's Feed placement does the same), which cut off text at the
top. The builder's Instagram overlay outlines that crop in pink. Rejected that day: text just under
the name line with a smaller or lower garment, and a shadow that darkened over bright art ("a grimy
smudge").
Things worth not re-deriving:
- **It is motion, not slides** (Aaron: "more motion graphics and less powerpoint presentation"):
  one camera that never stops, every section change a physical move, real shutter MOTION BLUR
  (each frame the mean of `blurSamples` moments, 16 in the file, 4 in the preview; Off/Light/Heavy).
- **The tapped pieces and the wall are FRESH designs at the studio's defaults** -- what a tap
  really gives you. Shuffle re-rolls them.
- **Taps and hits are a wave of glass** (`rippleLens.js`, 2026-11-06, Aaron: bring the Glass cut's
  level to the explainer, "not the facets"): no panes, but the same bending, colour split and
  bending through the other picture's shape. It replaced the Tap iris and its flat ring, runs gently
  through the kept piece on the keep tap, and through the flight behind the garment on the impact.
  The wave draws one picture the size of the frame, which the existing 2D camera then moves. It needs
  about 0.55s to cross the frame: at the iris's old pace it took three frames and the glass could
  never be seen.
- **The sharp artwork is only ever in one place at a time.** A version that grew the card back to
  full frame while the garment faded in wearing it read as four copies at once.
- **The garments are NOT lit like the hero.** The hero is calibrated so texels match the wall
  behind them, which reads flat at video size. Here (and on the hero since 10/27): key, fill, two rims, low ambient,
  a jersey-knit normal map (random noise read as wall plaster), a 2048 sheet, and the tee at FULL
  detail (`src/assets/models/tshirt-hd/`, the archival source minus `simplify`, so the UVs are
  unchanged; imported `?url`, so it never ships with the site). The hoodie is the 9/28 trial model
  (`components/hoodieModel.js`, rebuild notes in `scripts/hoodie-model/`), still decimated.
- **Caption style is still a three-way choice (Line/Pop/Facet)** to settle in the builder; keep one,
  as the lockup's entrance was settled.
- The two 3D models are CC-BY: a posted Reel showing them should credit them in the caption.

Also: the preview's AudioContext is created and resumed in the Play CLICK, even before a take
exists. A take landing mid-play used to create it from an effect, outside any gesture, and Safari
kept it suspended -- a silent preview until the next pause and play. Export was never affected.

(13) **Sizes: 9:16, 4:5, 1:1 and 16:9** (2026-11-03, Aaron: other platforms, and real 16:9 ads
for the vectorclash demo reel). A Size picker under the format picker sets the Reel's, the Flight
mode's and the Explainer's export (`AD_SIZES`, saved on the ad as `size`; an ad without one is
9:16). Feed posts keep their own 4:5. Instagram's UI overlay and Post are 9:16 only (Post is blocked
with a note at the others). Things worth not re-deriving:
- **9:16 lays out exactly as before**, proven byte-identical against master: 12 Reel frames from two
  saved ads, and the explainer with `Math.random` seeded (unseeded, its impact frames differ run to
  run anyway: `tshirtSwirl.js`'s sparks are random, on master too).
- **One layout function, `adLayout(width, height, position, showText)`** in `adTimeline.js`, which
  is also now the one home of SAFE_TOP, SAFE_BOTTOM and LOCKUP_BAND (re-exported where they used to
  live). It gives the lockup's scale (`unit`) and centre, the products' rectangle and the facets'
  origin. Landscape: the lockup centred in a left column, the products in the right. 4:5 and 1:1:
  the 9:16 stack with 5% margins in place of the Reels safe zones and a smaller lockup. `createLockup`
  and `createCaptions` take optional `unit`/`cx` (and captions `maxWidth`); their defaults are 9:16's.
- **Full frame in landscape fits a free-standing cutout to the frame's height** in the products'
  column: cover-cropped, a square on-model photo lost two fifths of its height (cut at chest and
  knees). A photo whose product runs off both its sides (a close-up) still covers the frame:
  fitted, it was a square with a hard edge through the flight (`freeStanding`).
- **The explainer**: Tap and Keep fill the frame at every size; Wear's garment and the text move.
  Landscape stands the garment in the right column at 0.95 of the height and puts the captions,
  then the lockup, in the left (captions at 0.9 of the lockup's scale, so "Keep the ones you love."
  holds one line); 4:5 and 1:1 put the text at the top. Off 9:16 the garment's SILHOUETTE (measured per garment, `GARMENT_EXTENT`; the tee fills its render box almost to the bottom) is centred in clear space: under the text with a 6% gap and an 8% bottom margin, or in landscape 0.76 of the height (2026-12-05, Aaron: 4:5 sat on the bottom edge, 1:1 was cramped, 16:9 ran edge to edge). The card flies
  to the garment's chest wherever it stands.
- **The preview is half the export size** in a frame of its shape (as tall as the window for 9:16,
  4:5, 1:1; as wide as it for 16:9); the layered preview's lockup layer is at the export's size
  (`exportWidth`/`exportHeight` on `createAdComposer`).

(14) **Stock-quality flights, in every export (2026-11-21, Aaron: selling flights as stock video,
then "i'd want my instagram ads to get the same new quality").** A **Flight quality** section
(`flightQuality.js`, `FlightQualityPanel.jsx`; remembered in `cf-ads:flight-quality`; default
New nebula, More + deep stars, 180° blur) sets how the flight renders in every EXPORT: the Reel,
Flight mode and its Post, feed flight clips and covers, the Explainer, and the **Stock master**
(Flight mode only, `StockRender.jsx`: HD/4K, 24-60fps, ProRes 422 HQ or HEVC 10-bit, 16-bit frames
piped into ffmpeg by `scripts/ad-builder-stock.mjs`, files in `.ads/stock/`). Previews keep the
site's flight so they play in real time. Things worth not re-deriving:
- **tunnelScene's `quality`** (null on the site): half-float compositing, nebula overrides and extra
  stars; named profiles in `animation3d/stockProfiles.js` (three-free). The site's output is unchanged.
- **The shutter** (`stockRender.js`'s `createShutter`, shared by the stock renderer and the Reel's
  flight): moments averaged in LINEAR light, the exposure capped at 1/90 scene-s so the ramp's peak
  never smears, weighted toward the stamped moment (sharp head, trail). The October lab's blur was
  an uncapped box in sRGB, which is what read as a muddy zoom. Aaron lifted the Reel's "just not the
  flights" rule for this blur.
- **"New" nebula** (`nebula3d`'s `recipe: 'blender'`): the Blender Market Nebula Generator's 3D recipe,
  read out of its .blend (`n = fbm(distort(q*s, d/2))`, s and d slow/fine noises). It is coloured
  EXACTLY like the site's nebula: gas brightness rank-mapped onto ALPHAQ (knots sampled per flight),
  the design's one gradient plus pools, dust only blocking gas. Black, tinted or saturated dust and
  per-filament hues were all tried and rejected: the nebula is one gradient, one colour per spot.
- **Deep stars** are unwarped and unhazed (fade before the far plane): warped, stars far off the path
  collapsed into the vanishing point.
- **VJ loops** (Aaron's pick for selling these, with the ramp off: a steady flight through endless
  geometry): the Stock master writes **DXV**, Resolume's codec, via ffmpeg's encoder, which only
  does DXT1 ("Normal Quality", lossy, no alpha), so ProRes stays the master. Lengths go to 20s and
  30s; the flight builds new geometry for 20s at constant speed and laps it after. A 20s ramp-off DXV
  loop measured a seam step equal to its neighbouring frame steps.
- **A GPU reset can never reach the file (2026-11-22, Aaron's first HD master: 3 frames held, then
  no nebula for the rest, so the loop's end did not meet its start).** The browser dropped the WebGL
  context mid-render; reads then return the old pixels (the held frames), and three rebuilds what it
  can from CPU data, which leaves the GPU-baked nebula volume empty. Not reproduced in headless
  Chromium or WebKit, so the trigger is unknown (a long GPU job, memory, a background tab).
  `stockRender` now checks the context after every read and throws `StockContextLost`; StockRender
  rebuilds the renderer and redraws that frame (up to 5 resets). Verified through the real UI with a
  forced `loseContext()` at frame 35: every decoded frame identical to a clean render. Two things
  that took making it exact: the nebula's march offsets are keyed to the FRAME (`expose`'s `seq`),
  not a call counter; and the New nebula's tone curve (`sampleCurve`) is measured at the lens's
  resting field of view -- it used to take the first drawn frame's, which the ramp widens by up to
  14 degrees, so any render started mid-loop (Preview frame, a cover, a rebuild) got a different
  curve (1.2/255 mean, 15 max). Renders from frame 0 start at the seam, where the boost is 0, so
  they are byte-identical to before (checked by checksum).
- **Speed, measured at 4K/16 samples: ~3.2s a frame -> ~0.69s.** (1) The New nebula's march was
  83% of GPU time, run for every moment; `nebulaPasses` (NEBULA_PASSES = 4, panel: 4 / Every
  moment) marches it for 4 moments and composites that march for the rest (the sky under it is
  camera-locked, so only the volume's motion within part of a shutter is lost): 1.75s -> 0.6s, mean
  0.04/255 against every moment, no pixel past 8. Applies to every flight export. (2) Chromium
  uploads a large typed-array fetch body at ~40MB/s (1.85s per 4K frame); the same bytes as a Blob
  take ~35ms (`stockFrame`). WebKit is fast either way. (3) The upload overlaps the next frame's
  draw, and the live preview freezes (FlightPlayer `frozen`) instead of redrawing the flight every
  frame beside the render. ffmpeg is not a bottleneck: prores_ks does 4K at ~35ms a frame here.
- **Progress is `ExportProgress`**: pinned at the top of the preview column with Cancel / Dismiss,
  and the percentage in the tab title; the normal exports use it too.
- **The Queue renders packs with no tab open (2026-11-22, Aaron: VJ packs of 5-100 loops, for
  Envato VideoHive first, Adobe Stock too).** A Queue under Stock master; `scripts/ad-builder-queue.mjs`
  keeps it in `.ads/stock-queue.json` and works through it in its OWN headless Chromium (Playwright,
  ANGLE on Metal: the real GPU) loading `stock-runner.html` (dev-only, not built). A job is a snapshot
  of the panel when added (design, length, ramp, objects, Flight quality, stock settings), so later
  panel changes never touch it. "Add variations": N new seeds in this design's palette and settings,
  optionally one per geometry style. Each loop is a ProRes master in `.ads/stock/<pack>/<pack>-NN.mov`,
  and ffmpeg makes the ticked outputs FROM the master (H.264 MP4 -- what VideoHive's VJ packs ship --
  and DXV), beside the next loop's render; "Preview reel" joins a pack's loops into one 1080p video.
  The render loop is ONE module, `stockJob.js`, used by the panel's Render master and the runner,
  GPU-reset recovery included. Verified through the real UI and the real runner: a batch finishes
  with the ad builder closed; outputs within 0.7 (MP4) / 1.5 (DXV) levels of the master; removing a
  loop mid-render cancels it and leaves no file; Pause finishes the current loop and stops; a
  `kill -9` of the runner's browser requeues the loop (2 attempts, then failed) and relaunches.
- The image Read tool shows ffmpeg's 16-bit PNG grabs as banded; extract with `-pix_fmt rgb24`.

(15) **Blocks: the brand's kinetic type (`blockType.js`, 2026-12-19, Aaron picked it from four
directions: https://claude.ai/artifact/7qqaPNnDwHtHGtvUqyzTMe -- "the approach I would prefer for
motion graphics for chromaforge").** Words on solid blocks in the design's own palette, wiping on
left to right and handing off between cuts. Default for new Explainer captions (`captionStyle`),
new Reels (Brand > Text style; a saved ad opens as Line, the way it was made) and Flight mode
(Seed and name). Pieces: caption stairs, a block lockup (logo tile, CHROMA**FORGE**, URL, optional
MAKE · KEEP · WEAR), a DNA block (seed decoding, palette strip), product-name stacks
(`PRODUCT_SHORT_NAMES` -- a new product needs a short name there), and a giant outline name ticker
sliding down the right edge (`tickerName`: no ticker for an untitled/studio/shared design). Things
worth not re-deriving:
- **Colours come from the palette by contrast**: key blocks are vivid lights (chroma, not HSL
  saturation -- a pale #CEE9FF reads 100% saturated), small blocks darks, the URL the palest light;
  a palette missing one gets its nearest colour lightened or darkened.
- **9:16 Blocks are laid out for the 4:5 crop too (`FEED_CROP` in adTimeline.js, 2026-12-20, Aaron: the
  cursor "gets a bit lost under the text blocks", and make the best use of a 4:5 placement).**
  Everything to be read or seen whole sits between 0.235 and 0.8 of the height: a 4:5 placement
  shows 0.148-0.852, the home feed lays the account name down to 0.227, and a full-screen Reel's
  caption row starts about 0.84. Explainer: captions at the top, the tap and the pulled-back kept
  card both centred at `STAGE_Y` (0.645) under them, WEAR and the lockup along the bottom, the
  garment from the top line down to the lockup (~27% larger there than before). The finger draws
  OVER blocks and lifts before the WEAR caption arrives; the DNA sits left of the kept card and
  leaves with the wall, since over the garment it could only cover it. The Reel's blocks moved down
  off the chest, and card/cutout products fit between the crop's top and the blocks. The Explainer's
  other sizes follow the same rule: at 4:5/1:1 the tap and kept card share `STAGE_Y`, at 16:9 they
  share the garment's column, and the DNA leaves with the wall. Line-style layouts are unchanged
  (only the finger is bolder).
- **The block lockup's logo draws in panel by panel (`logoPanels.js`, 2026-12-20, Aaron's idea)**, then
  one soft pulse of light leaves it, gone by the tile's edge, its motion blur drawn in (the preview's
  few shutter samples showed a fast line as several). Rejected the same day: Unfold / Assemble / Spin,
  a bounce ("feels silly"), comets off its corners, and a shockwave that bent the wordmark ("even
  sillier than the bounce"). Judge entrances with motion blur ON.
- **The name ticker runs at 420 px/s (`TICKER_SPEED`, 2026-12-20, Aaron's pick of four)** and starts from
  its first letter: at the old 70 "you almost never see the entire name". It reads "THERMAL QUARK-0A66"
  (the tag is back at his ask) with one word space between repeats, no dash.
- **The Reel's product stacks and DNA sit directly over the lockup, on its left edge** (under it
  when Text position is Top; in 16:9 the left column). At the top of the products' area they
  covered faces on on-model photos at every size but 9:16.
- **Explainer off 9:16:** at 4:5/1:1, with Blocks, the
  garment shrinks (hem held) to clear the deeper block text (`blockFit`).
- **Flight mode's text wipes off before the loop ends**, so a looping Reel restarts clean.
- Product slot ids are `crypto.randomUUID()`: a module counter reset on every hot reload and
  linked new slots to existing ones.
Verified at all four sizes from real-composer frames; two Reels posted with it 2026-12-19.

(16) **The Proof look (`src/adBuilder/proof/`, 2026-12-22; Aaron: "stunning", "no notes").** A **Look**
switch (Proof / Glass) on the Reel and the Explainer. New ads start in Proof; a saved ad without `look`
opens in Glass, as it was made. Flight mode and feed posts are unchanged. It came out of the Proof site
mockup (branch `proof-redesign`, see TODO.md) and Marathon's released motion graphics, studied for how
they are EDITED, never for their marks. Things worth not re-deriving:
- **It is an edit, not a layout.** Two earlier versions kept one layout and changed what was inside it
  ("so much unused space", "still a little chunky", "they just need more"). What fixed it: a completely
  different full-frame idea every beat or two, with the camera always moving.
- **`press.js` is what makes it possible**: one WebGL2 pass prints any picture, live ones included (the
  flight, the turning garment, a photo), as flat inks, halftone or contour lines. `shots.js` has the
  title bars, block bursts, brackets and rows; `kit.js` the frame, type and inks.
- **Things that move glide; things that appear cut or fade within 0.1s.** No stepped motion: it reads as
  dropped frames. No motion blur, and the Flight quality blur does not apply.
- **`inksOf` only ever uses the design's own colors**, lifted until black reads on them, always at least
  two. `place()` frames each photo by what is in it, so the Framing option is hidden.
- **Laid out at 9:16 through `spot`** (`top`/`bot`/`mid`), which moves things for the other sizes.
- **Fast songs lose cuts, not legibility**: the Explainer counts in steps (two beats when a beat is under
  0.55s, so it runs longer on a fast song); the Reel drops cuts when a beat is under 0.42s.
- **Flashing is a real limit.** Run `scripts/check-ad-flash.mjs <saved ad>` after changing a shot. What
  pushed it over: flat inks on a full-speed flight, moving contour lines, bursts in a color neither side
  of the cut has, and bright tiles rushing past dark gaps.
- `FileName(roll)` takes a seeded source, so the pieces in a preview and its file have the same names.

### The animation logo mark picks light or dark ink (2026-09-30, `render/logoInk.js`)
Aaron: "it just adds the light logo". Same decision and threshold as the printed label_outside
(`labelBackdrop`'s `LABEL_BRIGHT_BACKDROP`), measured over the square the mark occupies at the loop
seam; the dark variant is label_outside's (inverted greys, `MARK_DARK_INK` ring) via
`generateLogoMark`'s `darkInk`, same rng draws so the same chords survive. 2D measures frame 1's
artwork exactly (it IS the seam). **3D cannot use the 2D artwork as a stand-in**: over 60 designs it
agreed with the real seam frame on 48 (correlation 0.57), so the real seam frame is rendered at a
fixed 256px square (`render3DStillPixels`) -- fixed so the preview, every export ratio and the gallery
modal reach one answer. Async in 3D: cached per design+Duration, the export awaits it
(`ensureLogoInk`). **Settled as-is (Aaron, 2026-09-30: "there's no perfect answer here... I think
it's fine")**, having seen both inks side by side on bright and dark seams in both modes. On a busy,
multicoloured 3D seam the dark mark reads about as well as the light one rather than better; that
was weighed and accepted, so don't retune the 3D threshold without a new complaint.

### Logo mark at the animation loop seam (2026-08-12)
A **Logo** toggle in the studio's Video settings tab: the design's own vectorclash mark flies
through the animation's loop seam. Playback/export state only — like Speed Ramp it sets no
`settingsDirty` and is never persisted, since the mark is derived from the seed.
- **Built admin-only, opened to everyone the same day.** It shipped behind a fourth **Admin**
  settings tab gated on `profiles.is_admin`; that tab is gone. Two reasons, and the first is
  the one that forced the question: **four tabs do not fit the strip.** Measured in real
  Quicksand 700 at the tab's own metrics (10px, 2px letter-spacing, `0 18px` padding), the four
  labels total **338.7px** against 310px of inner width at a 390px phone (280px at 360px) and
  336px on desktop — so it overflowed the rounded panel at every width, worst on mobile, and
  the active tab's underline painted outside the glass. Three tabs total 260.9px and fit
  everywhere. The strip has no `overflow`, so nothing clipped it. Second reason: the tab held
  exactly one control, and it is playback/export state exactly like Speed Ramp, which already
  lived in Video. It sits at the end of the SCENE group (not the export group) because both
  previews draw it — it is not something only the file gets.
  **If a control is ever added back to a fourth tab, the strip needs its metrics tightened
  first** (letter-spacing 2px → 1px and padding `0 18px` → `0 10px` under 480px brings four
  tabs to 251.7px, which fits at 360px with headroom).
- **The gate is gone entirely, including `logoMarkConfig()`'s re-check.** That check existed
  only because the toggle's state outlived a sign-out; with no gate there is nothing to leak.
  The mark is derived from the design's own seed and resolved palette — the same mark that
  design's printed tag carries — so it identifies the piece rather than watermarking it, which
  is the argument for giving it to everyone.
- **`profiles.is_admin` already existed in the live DB** with no local migration file and no
  reference anywhere in `src/`. Don't conclude from a repo grep that a column doesn't exist;
  this project applies schema via the Supabase MCP tooling, so `supabase/migrations/` is not a
  complete record. Users can no longer write it (column grants, 0018). It is a **UI flag only** (`profiles` is world-readable) and anything
  privileged must check it server-side. `profiles.js`'s select list and `AuthContext`'s
  `isAdmin` are still wired but are **currently unconsumed** — deliberately kept for the next
  admin-only control; StudioPage no longer passes it to DisplayCanvas.
- **The motion is ONE continuous flight through the seam, not two animations.**
  `src/utils/logoIntro.js` owns a signed parameter `s`: −1 at the start of the return leg, 0
  at the seam (simultaneously the final frame and frame 1), +1 at the end of the exit leg.
  Scale (`2 ** (s * LOGO_OCTAVES)` — exponential, so velocity is continuous through the sign
  change, which a linear ramp would not be), opacity and stroke fraction are all functions of
  `s`. The loop therefore closes by construction: verified `max delta 0.00e+0` between frame 1
  and the final frame across four period/fps combinations, and the 3D seam frames render
  pixel-identical at t=0 and t=duration.
- **It takes the LINEAR clock and applies its own warp, with its own floor.** Every call site
  passes the pre-warp clock (2D preview publishes it from the ramp driver into a ref; the
  exporter and 3D preview already have it). `RAMP_FLOOR_LOGO` exists because at
  `RAMP_FLOOR_3D = 0.03` a mark warped by the mode's own floor would hang at its frame-1 pose
  for seconds of wall time. Currently 0.25 — the one value to tune by eye.
- **`generateLabelMark.js` gained `generateMarkLines()`, extracted from it, and the print
  path is byte-identical** (60/60 configs across six real label sizes × 5 designs × both ink
  modes). The video mark and the printed label mark are literally the same code against the
  same `${seed}-label` stream, so a design's animation carries the mark its tag would. No
  `LABEL_MARK_GENERATOR_VERSION` bump, no render-service redeploy (label marks are
  client-side), no thumbnail backfill.
- **The mark's accent needs the design's RESOLVED palette, and the caller has to supply it for
  3D (2026-08-12).** See the `LABEL_MARK_GENERATOR_VERSION` bullets in the merch-pipeline
  section for the shared half of this — `design.colors` is a stored identity, empty for every
  auto-palette design, so both the tag and this overlay were locked to `#d1ff1a`.
  `generateMarkLines` now resolves it itself, which covers 2D (a frame's config carries its own
  gradient stops). 3D used to be the one case it could not derive, because the old tunnel
  invented its own palette; since the 2026-09-29 rebuild the 3D sky IS the 2D resolved
  palette, so `logoMarkConfig()` passes `resolveDesignPalette(threeDDesign)`. The memo key is
  seed **+ palette**, since 3D applies palette edits live against an unchanged seed.
- **The 2D overlay canvas must leave the layer tree while the mark is absent — the LAYER is
  the cost, not the drawing (2026-08-13, Aaron: the framerate suffers a lot now).** A
  full-viewport `<canvas>` over the frame stack is composited every frame whether or not
  anything was ever painted into it. At `devicePixelRatio` 2 that empty 2880×1800 layer
  **doubled the preview's median frame time — 8.4ms → 16.6ms, 71fps → 62fps** against the same
  build with the toggle off. It is now forced to `display: none` between windows: median 8.9ms
  / 68fps with the mark still on, and the residual is the genuine paint during the windows.
  Three things worth not re-deriving:
  (1) **It was diagnosed by elimination, and the obvious suspects were wrong.** Forcing the
  element `display:none` (8.5ms) and separately shrinking it to 1×1 CSS px (8.4ms) each
  recovered the whole loss while the ticker kept running — so it is neither the `clearRect`,
  nor the ~24 strokes, nor `logoState`. Jank was also spread evenly across the cycle rather
  than clustering in the two windows, which is the tell that it isn't the painting.
  (2) **Measure the size AFTER making it visible.** `clientWidth` reads 0 while `display:none`,
  and it is read on the visibility transition rather than per frame because that read forces a
  synchronous layout.
  (3) **The mark is on screen far longer than the raw window suggests** — 39% of wall time at
  the default duration, measured, because `LOGO_WINDOW` is 0.5s of WARPED time at each end and
  the ramp is at its floor there. So this is worth doing even though it sounds like a 10% case.
  **3D needs none of this** and was measured unaffected: its mark is a plane inside the scene
  that already toggles `mesh.visible`, not an extra compositing layer.
- **2D is a flat overlay, 3D is a real plane in the tunnel** — Aaron's explicit call that the
  two modes may differ. 2D: a `<canvas>` sibling of the frame stack in `AnimationPreview`,
  painted by **its own** `gsap.ticker` (the speedRamp driver only exists when the ramp is on,
  so it can't be reused) which never touches the timeline. 3D: `tunnelScene`'s optional logo
  plane, `depthTest: false` + `renderOrder 999` + `fog: false` and deliberately NOT
  warp-shaded — the camera flies through a continuous bore, so anything depth-tested spends
  the window behind a ring.
- **The 3D mark is an object IN the flight (2026-09-30), not camera-relative.** It sits
  `LOGO_SEAM_DISTANCE` (60) ahead of where the camera is at the seam, measured along the cycle's
  whole travel (`laps * L`), so it comes round once per cycle however many laps the camera makes.
  The camera's own travel carries it, in the same space as the plates; its scale, opacity and
  stroke are logoIntro's curves evaluated at its real distance (s = log2(60 / depth) / octaves),
  so the seam frame is byte-identical to the old pose and the loop still closes exactly. It used
  to sit at `camZ + 60 / scale` on logoIntro's own clock, whose 0.25x floor is not the flight's
  0.03x, so through the near-stop it zoomed ~4x faster than the world (Aaron: "make sure the logo
  animation is in sync too"). Measured on real renders: it now slows into the seam with the
  flight (radius 128 -> 133 -> 137 -> 142 px per quarter second) where it used to grow 121 -> 137
  -> 154 regardless. setTime's third argument is now just `showLogo`. 2D is unchanged -- there
  logoIntro's clock IS the animation's own ramp (both floor 0.25). With the ramp OFF the 3D camera
  runs at a constant 240 u/s, so the mark passes in well under a second.
- **A scene with the mark off is pixel-identical to one built without the plane at all**, and
  a `logoMark` prop change rebuilds the 3D scene (cheap — 3D builds are instant, unlike the
  30s+ 2D frame build). `LOGO_SCREEN_FRACTION` is shared by the 2D preview and the 2D export
  so the file matches the preview it was approved from; 3D sizes its plane from that same
  fraction against the vertical FOV at the seam distance.
- Which seed is "this generation": 3D uses `threeDDesign`, a 2D animation uses its **first
  frame's** config (the same rule `backfill-thumbnails.mjs` already uses for an animation's
  identity), otherwise `mainConfig`. Memoized on the seed — `logoMarkConfig()` is called from
  `render()` and a fresh object would rebuild `AnimationPreview`'s whole GSAP timeline.
- **`renderLogoMark` fits the mark's VISUAL extent, not its path bounds** (Aaron, 2026-08-12:
  the ring was cut off on the 3D plane). `bounds` is where the path runs, and a stroke is
  centered on its path, so fitting bounds flush to the box leaves half a stroke hanging
  outside. Harmless on the 2D overlay (a huge canvas with nothing at its edge) but the 3D
  texture's edge IS the plane's edge. Padded by a full `RING_WEIGHT` on every side: half is
  the actual stroke, half is slack for antialiasing feather, which is what makes it hold at
  any texture resolution (verified 0 edge pixels across 100 draw fractions at 512/256/128).
  Costs 2.6% of the mark's size.
- **A completed ring uses `arc(…, 0, 2*PI)`, not a sweep whose endpoints differ by exactly
  `2*PI`.** Both are a full circle per spec and both work in browsers, but `@napi-rs/canvas`
  draws **nothing** for the second form — found while measuring the clipping above. Nothing
  renders this headlessly today (label marks and this both run client-side), so it is
  currently latent; it is written this way so correctness isn't a coincidence, same lesson as
  `GenerateLargeRadialField`'s alpha-as-a-string and the tinycolor objects in single-colour
  palettes.
- Inspection artifact (real-pipeline filmstrips, both modes, plus the measurements):
  https://claude.ai/code/artifact/8be1d244-58a8-4dbd-bb3c-68f1a4c50453

### Homepage hero: 3D t-shirt preview (2026-07-16)
**Scope, per Aaron (2026-07-28) — read this before the calibration detail below, and note
the two halves are NOT the same claim.** This shirt is a fun extra rather than a
representation of any *specific* product, so it doesn't need to track a given SKU's
placements or printfile changes, and ProductPage's Printful mockups remain the
product-accurate surface. **But the texture must land as close as possible to how a print
sits on a real shirt** — that is the actual constraint, and the calibration below (measured
island rects, the vertical flip, the 8 trim-strip identities, the cuff handedness) is what
achieves it, not over-investment. An earlier version of this component got placement
"completely wrong" and had to be fixed; every rect below is the fix. Aaron's read as of
2026-07-28 is that the current state is **close enough** — so treat it as the acceptance
bar to preserve, not a starting point to approximate away from. Anything that moves UVs or
island rects (a different model, more aggressive decimation) must be checked against real
renders, since it can silently reintroduce that failure.
**The shirt looks like a DIFFERENT PIECE from the artwork behind it, and that is intended —
settled 2026-08-05 (Aaron: keep print fidelity). Don't re-diagnose it as a lighting or
colour bug; it isn't one.** Reported twice as the shirt "feeling different" / "darker". The
body texture renders at the t-shirt printfile's aspect (4200×5400, capped to 1556×2000)
while the wall behind it is the studio's 16:9, and `getElementSizeScale`'s aspect term puts
the panel's elements at **52% of the short edge against the background's 100%**, at
`getCountScale` **0.61**. On top of that, recompose-per-ratio means the portrait render is a
freshly generated layout from the seed, not a crop of the landscape one — so the shapes are
smaller AND somewhere else. Half-size translucent shapes stack denser, which is why the
shirt reads more saturated while the wall reads washed. The only real lever is rendering the
texture at 16:9 and cover-cropping it into the island rects (the shirt would then show
literally the same composition, cropped) — explicitly rejected, since it would stop
depicting how the design actually prints.
**The lighting and fabric are now the explainer Reel's (2026-10-27, `components/shirtStudio.js`,
shared by TshirtPreview and `adBuilder/explainShirt.js`; Aaron: "the shirt just looks so good in
the video it would be nice to match that lighting and texture").** A key, a fill, two rims, low
ambient, a gradient environment, a trace of sheen and a jersey-knit normal map; no tone mapping.
**The post pass must convert to sRGB, and until 2026-12-23 it didn't** (Aaron: "it looked blown out or
something"). AberrationShader wrote the scene's linear light straight to the screen, so a mid grey
print showed as 59 of 255 against its artwork's 128, coral as red and teal as dark green, and the
2026-10 lighting (ambient 0.6, key 2.4, sheen 0.8) was set by eye on top of that. Anything drawing the
garment through three's own output with those numbers came out foggy. Now the pass converts and the
numbers are measured for it (white 228, mid grey 117, nothing on a blank garment clips). To check a
change, print flat colours and read them back: a busy design hides it.
**The inside is unprinted (2026-10-27, Aaron: "in real shirts the artwork does not print on the
inside").** The tee's "two meshes" are NOT body + trim: they are an outer shell (`material`) and
a LINING (`material_1`) ~1/500 of the garment's size behind it, on one UV atlas. Only the outer
shell takes the design (`applyFabricToShells`); the lining keeps the model's blank sheet. Both are
drawn `FrontSide`, because the 30% simplification pushed the shells through each other and the
lining poked out as white patches all over the print. A `gl_FrontFacing` shader test was tried
first and is useless here: the lining faces inward, so it is a front face seen from inside. The
hoodie (explainer only) is one mesh holding both layers, so its fix is in the FILE:
`scripts/hoodie-model/unprint-inside.mjs` (build step 7) moves the inside shell of each of the
nine body pieces to UV + (1, 1), which the sheet's edge clamp turns into its white margin. The
hood keeps its print on both faces, since Printful prints the hood lining. A thin white line now
shows where the body meets the hem band and cuffs, a gap in the model; accepted.
It deliberately gives up the texel-matches-the-wall calibration described next, so folds model and
the garment no longer reads as a flat cut-out. The print's own
colours do match since the 2026-12-23 conversion fix. The hero keeps its 1024 sheet and simplified model.
The rest of this paragraph is the superseded calibration, kept as history.
**Lighting was separately recalibrated the same day**, a real 8% fix that is NOT the above:
the previous ambient 2.26 / key 1.04 solved for a camera-facing surface, which is the
brightest fabric on screen rather than the typical fabric — measured over every visible
triangle of the real `.glb` weighted by projected area, that 0.964 sat at the top of a
0.78→1.05 spread whose mean was **0.921**, with a third of the garment below 0.9. The target
is now the area-weighted mean, not the peak.
Same session, the garment also gained the two cues that make it read as CLOTH rather than a
printed surface — a procedural sky/floor gradient environment (built in-component, PMREM'd;
NOT `RoomEnvironment`, whose coloured panels would tint the fabric) and `sheen` on both
materials. Both were chosen because they leave camera-facing colour alone: sheen peaks at
grazing angles, and the environment's mean radiance is normalised so it trades against
`AmbientLight` one-for-one (a uniform env of radiance L gives irradiance πL, i.e. a displayed
factor of exactly L). Hence `AMBIENT` is DERIVED, not typed — `π * (1 - ENV_IRRADIANCE) -
key * 0.743`, with 0.743 the measured mean of N·L over the visible garment. `KEY_INTENSITY`,
`ENV_IRRADIANCE` and `SHEEN` are the only knobs; the brightness sum is conserved whatever
they're set to. **A spotlight is the wrong tool here despite being the usual reach** (and
despite Aaron's past three.js experience that only spotlights behaved — that was almost
certainly the pre-r155 `useLegacyLights` unit change, long gone at three 0.185): its distance
decay makes brightness positional, so no single factor could map a texel to the background's
colour.
The hero's compact studio panel (DisplayCanvas's `compact` branch) lost its glass backing
(`.controls-compact` overrides in `components.css` kill the backdrop-filter/gradient
border/padding; Save gets its own dark translucent fill since its base style is
transparent-with-border) and gained `src/components/TshirtPreview.jsx`: a three.js
t-shirt (lazy `import('three')`, same treatment as Animation3DPreview) textured live with
the current design. No idle spin (Aaron's call, replacing a first rotating version) — on a
desktop the shirt faces forward and eases toward the mouse's horizontal position (±25° yaw),
static under prefers-reduced-motion. **Phones get no ambient motion**: an Android-only follow of
the phone's tilt (deviceorientation) was removed 2026-11-24 (iOS needs a permission prompt for
it, which was tried and rejected because the natural first tap is the shirt itself, so it never
reached most visitors, and it was never tested on a device). Don't reintroduce either.
**The shirt is a toy, on mouse and touch alike (2026-11-24, Aaron: "make it more fun to play
with"; `PLAY` in TshirtPreview.jsx).** Drag spins it with no limit and tips it ±15° with vertical
movement; a flick coasts and a spring settles it onto the FRONT, always (same day, Aaron: landing on the nearer side "feels like it
stops and spins the other way"). Slowing is friction PLUS a drag that grows with speed (same day: friction
alone let a hard flick coast ~6 turns, "way too long"; now ~1.4 turns, at rest in ~2.3s).
`pickFront` chooses the front once, when the spin drops below 6 rad/s: the one nearest where the
spin would coast to, but at least 60% of that coast AHEAD -- a front closer than that needs
braking the spring can only do by overshooting, which swung back up to ~37deg. A release under
2 rad/s takes the shorter way. Simulated over every flick speed and angle: always the front, no
backward motion. The first version re-picked the nearest side every frame, which is what read as
changing its mind. Spin speed raises the glitch pass (capped at
0.55, under a generate's peak) and a fast spin launches a spark swarm orbiting the way the shirt
turns (`swirl.strike(dir, speed)`). Press and hold still for 220ms charges it (squash, tremble,
the artwork glowing via `emissiveMap` at intensity 0 at rest, so resting pixels are unchanged);
release fires a shockwave from the finger (`uStrikeOrigin`; negative = derive from
`uStrikeShape` as before, which keeps the explainer Reel identical) and flings the shirt away
from the pressed side.
**The sparks are ONE swarm that play stirs, and a full charge explodes (2026-11-27, Aaron:
re-spinning made the sparks "disappear and are replaced with a new set"; the charge should do
"something more fun than just spinning").** `swirl.stir()` replaces `strike()` for play and for a
generate: a live swarm keeps going, and one already dying is REWOUND so its sparks pull back into
orbit. Three JS-integrated terms ride on the analytic motion (extra orbit `phase`, radius `flare`,
and `exit` = time since release), each passed with its rate so tail samples extrapolate; all rest
at 0, so a strike with nothing alive and the explainer's `pose()` move exactly as before. The
shirt's spin drags the swarm (`setDrive`) AND sets its HEADING: `phase` cancels the vortex's rolled
direction and runs it the heading's way. Merely adding drag on top was shipped first and was
wrong (Aaron: on a reversal the sparks "slow down and then keep going the wrong way"): the drag
cancelled the built-in orbit, then faded and let it win again. A charge past `CHARGE_COMMIT`
gathers sparks in from outside (`gather`) into a tightening, quickening ring; reaching full flashes
and pulses; releasing at full runs `nova()`: the ring blasts out (`explode`) and the shirt takes the
hit IN PLACE. The look is **overload**, Aaron's pick of three tried in the app: the artwork blazes
(a big emissive spike) while the glitch tears hard, the shirt swells (`pop`), is knocked back from
the pressed side and jolts, then settles ELASTICALLY ("it just needs some elasticity in the
movement at the end"): a jelly squash-and-stretch on a loose spring (`WOBBLE_K`/`WOBBLE_C`, ~3.4Hz,
gone in ~1.2s, opening with a stretch as the charge's squash lets go) while the tilt spring is
loosened for `LOOSE_FOR` so the knock-back rocks past level. Then made chaotic and glitchy ("a bit more
chaotic and more glitchy"): two more loose springs (`SWAY_K` sideways, `ROLL_K` roll) at
incommensurate rates, random kicks to all three every 70-230ms fading with the settle, and two
faults -- the pose FREEZES for 1-3 frames then jumps to catch up, and SNAPS (a sideways jump and
size step held 2-4 frames, with a tear spike via `glitchFlick`, a glow flash or dropout, and
sometimes a small fresh ripple). The other two looks (a firework
`burst` of fresh sparks, a `quiet` ripple) were removed. Rejected on sight, don't re-propose: a
leap-and-backflip ("way too silly ... definitely not the vibe") and a ring of coloured light
rolling out past the shirt ("looks pretty bad"). Verified: swarm through a re-spin with no dip, the heading flipping within ~0.2s
of a reversal and holding after the shirt stops (real module in Node), idle back to 64 rAF/s,
`check-leaks.mjs` 12/12. Not yet felt on a phone. Four things worth not re-deriving: (1) the pass's `uAmount` is written
per frame as the MAX of the generate tween (`genFx`), spin, charge and burst, so play never
fights a generate for it; (2) a press with under `CHARGE_COMMIT` of charge is still a click, or a
slow mouse click would stop reaching the shop; (3) on touch a press becomes a drag only past 8px
of mostly horizontal movement, so vertical swipes still scroll (`touch-action: pan-y`), and once
a drag or charge owns the gesture its touchmoves are cancelled; (4) physics steps by real time,
clamped at 50ms, and the loop still sleeps when everything settles (idle rAF unchanged at
64/s). Under reduced motion drag and tilt work, but nothing coasts, charges or glitches.
Verified in Chromium (desktop mouse and a 390px touch viewport): flick, hold, slow click, tap ->
/shop, vertical swipe scrolls, no console errors, `check-leaks.mjs` 12/12. NOT yet felt on a
real phone. Below 480px the shirt+buttons row stacks
vertically (`.hero-compact-row` media query — side-by-side overflows a phone viewport). The model (Sketchfab "Tshirt" by khalilchahi99, CC-BY-4.0 —
attribution in its license.txt, which is a licence obligation and must ship) lives in
`public/models/tshirt/` (fetched by URL; Vite can't resolve it from src/assets — the
src/assets copy is the unmodified original and is kept as the archival source).
**What's served is an OPTIMIZED build, not the Sketchfab download** (2026-07-28): the
original is scan-density — 154,048 triangles for something drawn at 190 CSS px — and shipped
as 5 requests totalling 4717KB, *uncompressed*, on the landing page (Hostinger compresses by
extension and `.bin` isn't on its list). Now one 708KB `tshirt.glb`: welded, simplified to
10%, quantized, pruned, textures embedded (see TshirtPreview.jsx's header for the exact
`gltf-transform` pipeline). Deliberately NOT meshopt/Draco — either shaves ~270KB more but
drags a decoder in for one small model; `KHR_mesh_quantization` is the only required
extension and three.js supports it natively, so this needs no loader plugin.
Two invariants any future re-optimization must hold, because the texture compositing below
depends on them: the **UV layout** (island rects are measured in atlas space — decimation
must not move them) and the **material names / 2-mesh split** (the `traverse` keys off them).
Verified rather than assumed: UV bounds identical modulo ~0.0002 of int16 rounding
(sub-pixel on a 2048 sheet), front-view silhouette IoU **99.82%** vs the original (bbox
0.12% narrower, same height), and a real headless render of the component from both models
with zero console errors or failed requests.
**Swapping in a different model is far more expensive than it looks** — every island rect,
the vertical-flip discovery, all 8 trim-strip identities, and the cuff `flipX` handedness
below are calibrated to *this* atlas, so a new model invalidates all of it and needs the
orientation harness re-run. Optimizing keeps the calibration intact; replacing does not. Its baseColor atlas is a square sheet of flat cut-pattern UV islands
(front/back body panels, two sleeves, hem strips). **Per-island composition, not full-bleed**
(user caught the first full-bleed version putting an off-center crop on each panel): each
island family gets its own recompose-per-ratio render (body ≈0.69 portrait, sleeve ≈1.9
landscape, via StudioContext.renderDesignBlob, gated on queueReady) composited into
flood-fill-measured island rects (constants in TshirtPreview.jsx, measured off the model's
own material_baseColor.jpeg). **Every island in this atlas is UV-mapped vertically flipped
on the garment** (2026-07-17, user-caught as "the shirt's design is upside down vs the
background"; proven with a headless Playwright harness rendering orientation-marked test
textures on the real model — top-of-rect markers land at the hem, labels read as vertical
mirrors not 180° rotations), so every body/sleeve draw counter-flips via drawSlice's
flipY. The thin trim strips (6 of them — 2 hem, 2 cuff, 2 collar; see STRIP_ISLANDS) carry
the composition across their seam onto the garment's trim, rather than sampling arbitrary
rows of the unrelated full-bleed base layer as they originally did (user-caught as "the
little strips look off"). How they get their content is the whole subject of the
2026-09-04 bullet below — the panel reserves a slice for its trim rather than the trim
re-sampling the panel.
Cuff bands wind the same horizontal direction as their sleeve's UVs, so a cuff strip must
mirror exactly when its sleeve's own draw does — enforced by reading a strip's flip from
`BODY_FLIP`/`SLEEVE_FLIP` via its `island` index rather than a separately hardcoded bool,
after the two drifted apart once (see the sleeve-mirroring bullet below); note "left cuff"
in user reports means the WEARER's left, i.e. viewer-right.
**Sleeve mirroring reversed, and the hem/cuff/collar strips' sample WINDOW fixed to match
their panel's own crop — both 2026-09-04, Aaron: "the sleeves are both facing the same way,
but one should be flipped like the actual Printful shirt sleeves" / "the lower strip at the
bottom of the shirt is off a bit and you see the design repeat by a little bit".**
Sleeves: the 2026-07-17 fix (`flipX: i === 1` on the second `SLEEVE_ISLANDS` draw) assumed
both sleeves should read identically and "corrected" a mismatch it found on the bare model
into exactly that. It had the right diagnosis (the two sleeve UV islands wind oppositely)
and the wrong target — that mismatch is what a REAL Printful sleeve does. Checked against
reality rather than reasoned about: product 257's own checkout never mirrors either sleeve
file (`PRODUCT_MOCKUP_CONFIG[257].mirrorPlacements` lists only `'back'`), so
`sleeve_left`/`sleeve_right` get byte-identical uploads — yet a real v1 "Flat" mockup task
fed one directional test image (arrow + 4 distinct corner colors) to both placements comes
back with the two sleeves MIRRORED anyway (the source's top-right corner lands nearest the
collar on the viewer-right sleeve, top-left nearest the collar on the viewer-left sleeve —
a horizontal flip, not a rotation), because Printful's own construction mirrors the shared
file between the two sewn sleeve pieces, same as the back panel. The model's opposite UV
winding reproduces that mirror for free once both islands draw unflipped, so `SLEEVE_FLIP`
is now `[false, false]` — back to what identical draws did before the 2026-07-17 fix.
Strips: the cover-crop math was factored out (`coverSampleRect`) so a trim strip
samples from the SAME window its panel actually shows, instead of the full source image —
previously wrong on whichever axis a strip's family crops: a BODY panel's crop narrows the
WIDTH (destAspect ≈0.688 < srcAspect ≈0.778, so only the center ~88% of the source shows),
so a strip sampling the full width carried ~12% more content squeezed into the same
destination width than the panel directly above it, reading as the design jumping/
repeating at the seam; a SLEEVE panel's crop narrows the HEIGHT instead (destAspect ≈1.894
> srcAspect ≈1.667), so a strip's "bottom edge" sampled off the raw image's true bottom
row rather than the row the panel's own bottom actually shows — an unrelated chunk, not a
continuation. `island` (0/1) on each `STRIP_ISLANDS` entry says which panel a strip
continues from (identities per the same colored-strip harness, not derivable from atlas
x-position — the two cuffs and the two hems each sit at nearly the same x despite
continuing different panels), and both the crop window AND the flip are now derived from
that one index into `BODY_FLIP`/`SLEEVE_FLIP`/`BODY_ISLANDS`/`SLEEVE_ISLANDS` — no
strip-local flip bool left to drift out of sync with its panel's, which is exactly the
class of bug the cuff's hardcoded `flip: true` had already been silently carrying (it
matched the pre-fix `SLEEVE_FLIP`, unnoticed until this session touched it).
**That crop-window fix alone was NOT enough, and it took two more rounds to find the real
cause — both of the intermediate fixes looked convincing on their own evidence, so the
sequence is worth keeping.** Aaron, after round 1: "it doesn't appear that anything has
changed in the bottom strip... the artwork should be aligned as precisely as possible."
Round 2 diagnosed a vertical SCALE mismatch — the old flat `STRIP_BAND_FRAC` (6% of the
panel's crop height) squeezed into the strip's own tiny `dh` did compress ~1.9x harder than
the body panel renders at, and ~1.8x LESS on a cuff (opposite directions, so one flat
fraction could never suit both) — and derived the band from the panel's own rate instead. It
verified clean on a synthetic ruler pattern on the real mesh, which is the one test that
cannot see the actual bug: **a ruler is uniform along x, so it only ever exercises the
y-scale.** Round 3 tested a converging star with its apex at the seam and the trim showed the
star fanning back OUT and re-converging to a SECOND, smaller apex — the "repeat", intact.
**THE CAUSE, which no scale factor addresses: the panel was cover-fit to its own rect, so it
consumed the entire composition, and every fix then had to invent trim content by re-sampling
rows the panel had ALREADY drawn.** Shrinking that to a 3px sliver does kill the repeat, but
only by stretching one row flat — Aaron: "the design appearing to melt across it."
**THE ACTUAL FIX (Aaron's own framing: "just take the whole thing into account and slice and
place accordingly"): stop giving the panel the whole composition.** `compositionSplit`
cover-fits the composition to the COMBINED region — the panel's width by `panel.h + trim.h`
— and cuts it at the seam: the panel takes the first `panel.h / combined`, the trim takes the
remainder. The trim is then showing rows the panel never drew, at the panel's own scale and
horizontal registration, none of which needs forcing — all three fall out of both slices
coming from a single fit. Nothing is re-sampled so nothing can repeat; nothing is stretched
so nothing melts. Costs the panel ~2.5% of its height on the body and ~8% on a sleeve, which
is not a loss — it is the composition being mapped across the whole garment piece assembly
instead of the panel alone.
**What made this solvable was measuring the mesh instead of the atlas** (harness: load the
real `tshirt.glb`, and for every triangle take its 3D area, its UV area, and which island rect
its UV centroid lands in; then find vertex POSITIONS shared between two islands and read back
each island's UV there). That yielded, in one pass:
- **Texel density per island** — body 1774–1808, sleeves 1811–1813, hems 1765–1781, cuffs
  1754–1756 atlas px per world unit, i.e. uniform within ~3%. This is the fact that licenses
  using atlas heights as a stand-in for real-world heights in the split (using the densities
  explicitly moves the reserve by 2.4% OF ITSELF, i.e. 0.0006 of the composition — not worth
  a table in the code).
- **Which strip is sewn to which panel, and along which edge of each rect.** All four
  hem/cuff seams are straight, full-width lines sitting within ~2px of BOTH islands' rect
  edges — the precondition for a horizontal band of the composition to correspond to the
  trim at all. Notably the front panel's HEM seam is on its rect's TOP edge and its neckline
  on the BOTTOM, which is the same vertical inversion `flipY` already corrected, now
  measured rather than inferred.
- **The u-axis direction across each seam**, by fitting `u_strip = m·u_panel + c` over the
  shared vertices: m = +1.00, r² = 1.00 on both hems and both cuffs. So a mirrored panel
  needs an equally mirrored trim — confirming (not merely inheriting) the rule that a strip
  reads its flip from its panel's.
- Two corrections it forced: **the back collar was assigned to the FRONT panel**, and the two
  "interior facing" rects have **ZERO triangles mapped to them** — unused atlas space, now
  dropped (the base layer covers those pixels as it always did).
**The collars are deliberately left on the thin edge slice**, and this is a measured decision
rather than an omission: their seam is a CURVE (the neckline), it sits well inside the panel's
rect rather than on its edge, and it spans only a sub-range of the panel's width (front
collar: panel u 358.6–674.7 stretched across the collar's full 494). No horizontal band of the
composition corresponds to it, so the split cannot be applied; a 3px slice is small enough
that no 2D structure shows across it. They are also the one family whose seam sits on their
rect's TOP edge, so they draw without `flipY`.
**Verified on the real mesh at each round, never on the flat atlas** — a same-canvas "does the
pattern continue across this boundary" check answers a question the mesh never asks, because
a strip's atlas position (packed wherever it fit) has no relation to which panel edge it is
sewn against. Final state, on the converging star: wedge boundaries and the concentric rings
run continuously through the hem, no second apex, no kink. On the ruler: stripe period and
phase carry through the seam unbroken. Then re-confirmed against REAL generated designs by
forcing full geometry coherence via `localStorage['cf-studio:design']` and generating until
lattices landed on the hem — facets run straight through it. Harnesses not saved (one-off
diagnostics, same treatment as `star-tuner.html`); if the trim is touched again, rebuild
BOTH source patterns, because the ruler alone passed a version that was still visibly broken.
The base layer still underlies everything as a fallback for unmeasured atlas pixels.
**The hero makes TWO renders per design, not three, and small ones (2026-12-12, Aaron, from the
Shuffle slowdown).** The body and sleeve renders were mockup-sized (1556x2000, 2000x1200) to match
a real mockup's element density, which stopped mattering at v14 (counts are size-independent); they
are now the printfile's aspect at ~2x the texels their islands cover (`heroRender`: 1062x1366 and
728x437). The separate 1024-square base render is gone: the body render is stretched under the
sheet instead. **The base is NOT invisible** -- painted magenta, it showed along the hems, cuffs,
collar and side seams, ~1% of the shirt's pixels, through mipmapping and the generous island rects
(and in Chromium's GPU canvas a heavy downscale lets a little of whatever is underneath into the
panels themselves) -- so it must stay the design. Measured over five designs, every 10 degrees of
yaw at three tilts: base-from-body is within run-to-run noise, both changes together under 1/255
mean (p99 2-7), in Chromium and WebKit; the live hero looks identical. Worker time per homepage
press: WebKit 428 -> 368ms (Shuffle), 388 -> 308 (Generate); Chromium ~23% less. Dropped page
frames in WebKit did not measurably change. The ad builder's explainer keeps its own mockup-size
renders and square base (its 2048 sheet is shown at video size). Texture
updates key off `currentDesign`; a pending-bitmap handoff covers whichever of
scene-init/first-render finishes last. The scene fades in wearing the model's own white baseColor sheet the moment it loads
(seeded onto the texture canvas from a stable copy — blending a canvas onto itself would
compound per frame), so there's never a shirtless gap on first load; the first design
crossfades in from white. A generate-transition ShaderPass (EffectComposer) combines chromatic aberration — a
uniform LATERAL RGB split, NOT radial-from-center (radial was tried and user-rejected:
nothing visible at the centered shirt's chest, anaglyph mush at the edges) — with an
animated shockwave distortion (derivative-of-gaussian rings; it replaced a scrolling
sine heat haze 2026-08-24), both scaled by one normalized `uAmount` tweened up on
generate start and to 0 with the crossfade; alpha takes the max of the three taps so the
fringe isn't clipped at the silhouette. The pass stays in the chain at 0 (identity)
rather than branching render paths. **Every raise of the effect STRIKES one pulse of its
own (2026-09-25, Aaron: "occasionally it hardly moves at all").** The three ambient pulses
run on the page's wall clock with a ~1-in-5 dud rate, so a generate's ripple was a lottery:
simulated over 500 generates at a ~1.3s wait, 12% peaked under 5px on the 190px mount and
some at 0. The struck pulse is never a dud, takes the top of the ambient strength range,
and keeps random origin/reach/width/lobes. Floor 0 → 5.8px, median 8.4 → 12.5px — the
livelier average was Aaron's explicit OK. Its start is stamped by the first frame that
DRAWS, not by the call: the hero's full-size build blocks the main thread right after a
Generate click (measured up to 761ms), and a call-time stamp let the pulse spend that stall
invisibly. With no strike active the shader was byte-identical to before (834 GPU frames).
**Swirling spark particles ride the same event (same day, `components/tshirtSwirl.js`).** A
vortex of palette-coloured comet streaks erupts from the shirt on every raise, orbits it for
the whole wait (passing BEHIND the garment too), and dissipates as the pass eases down. Motion
is all vertex shader; each strike rolls a fresh vortex (tilt, direction, speed, reach). The
tilt is CAPPED (`MAX_TILT_X` ~29deg, `MAX_TILT_Z` ~14deg; was ~72/~29) so the swarm always flows
horizontally across the chest -- tipped further, each orbit opens into a near-circle on screen and
the sparks run up and down the sides, which Aaron judged worse (2026-09-26). Seven
things worth not re-deriving:
(1) **The canvas is `SWIRL_ROOM` (1.5x) the shirt's layout box, overflowing it** — the
shirt's half-height already filled 91% of the old frame, so an orbit had nowhere to go.
Absolutely positioned with `pointer-events: none` (layout and hit area unchanged, a click in
the margin lands where it always did), the FOV widened by the same factor so the shirt
projects to the SAME pixels, and the aberration shader works in the shirt's box via `uScale`
so the glitch lands on the garment unchanged and carries on into the margin. The margin is
rounded to an even number: an odd one put the canvas at a half-pixel offset. Verified against
the committed build with a pinned design: resting shirt max delta **3/255**, no pixel over 8,
at 1280@1x, 1280@2x and 390@3x.
(2) **The sparks are their OWN LAYER, never drawn into the scene the aberration pass
distorts.** Drawn into it, the pass's ~11px RGB split pulled every spark into separate red,
green and blue dots — first as dust, then, enlarged, as streaks whose palette never survived
(Aaron: "you can't see the colors you chose for them. they're all just rgb"). `SparkPass`
renders them into their own target between the RenderPass and the aberration pass, which
composites them through the same warp and tearing but not the split. Occlusion stays exact
with no shared depth buffer: the composer's scene target carries a `DepthTexture` (the clone
for its second buffer gets one too), and each spark fragment tests `gl_FragCoord.z` against it.
Masked before the warp and warped with the scene, so the two stay registered. Separately, the
sparks need 6px heads and 12 tail samples 9ms apart: spaced wider, a tail reads as dots. Head
size varies per spark, 0.35-1.4x of that 6px, skewed so the median stays 1.0 (Aaron, 2026-09-26:
"no larger, but maybe a tiny bit smaller possible"); it has its own draw, no longer tied to drift.
(3) **Colours are the palette of the design the shirt is WEARING**, staged with the sheet and
handed over at `commitStagedSheet` (crossfading over the texture crossfade), so the sparks
never reveal the incoming design before every other surface does. Passed as raw sRGB 0..1:
the composer writes a ShaderMaterial's output untouched (measured 0.5 → 128).
(4) **Off under `prefers-reduced-motion`** (0 spark frames drawn, measured). The glitch pass
itself was never gated and was left as it was.
(5) **The exit DISSIPATES rather than bursting** (Aaron: the first one "feels a bit odd"). It
scaled the whole swarm outward in 0.5s like a zoom, and because every tail sample read the same
current expansion, the streaks stretched instead of trailing. Now every term is a function of
the sample's own time, so tails follow the real path: the swirl keeps turning, drifts outward
from a standstill (quadratic, so no jerk at the release), rises slightly, and each spark fades
and shrinks on its own stagger — ~1s in all, outlasting the glitch's 0.5s, which is why
`swirl.busy()` is part of the render loop's idle check.
(6) **Strike and release are QUEUED and applied in order on the next drawn frame.** The
entrance asks for both in one call; applying the strike a frame later wiped the release, so the
sparks never left AND the loop never idled. Caught only by re-running the resting-shirt diff
(sparks still on screen 4s after load); a mid-effect frame check cannot see it. Measured after
the fix: 0 shirt frames in a 3s idle window after the entrance and after each generate.
`MAX_LIFE` (20s) caps a swarm that is somehow never released.
**The same queue made the swarm replay on return from off screen** (Aaron: generate from the
footer, scroll back to the hero, and the particles swirl and go). The render loop sleeps while
the shirt is off screen, so a strike and release queued there only reach it when you come back.
`update` now drops the whole event when a release is waiting and the glitch has already faded to
0 — measured on a real footer generate: 61 spark frames on return before, 0 after, while a
return mid-generate (no release yet) still shows the live swarm (106), and hero generates
(126/128) and the entrance (146) are unchanged.
(6b) **The shirt's WebGL context is force-lost on unmount, and the canvas has no MSAA.**
`renderer.dispose()` alone left every homepage visit's context alive until GC (measured: 4
made, 0 released; now 3 of 4 released), and `antialias: true` only multisampled the canvas's
own framebuffer, which receives nothing but a full-screen quad — pixel-identical without it,
~10MB of GPU memory per context saved at a phone's pixel ratio. Found while chasing the parallax
jank above; neither was its cause.
**The antialiasing lives on the composer's scene target instead (`samples: 4`, 2026-10-20,
Aaron: the shirt "feels a bit low res" on a desktop).** Nothing had ever antialiased the garment,
so its outline was stair-stepped at the collar, shoulders and sleeves, worst at 1x beside an
artwork downscaled from 4K; only the outline changed (1.6% of the canvas at 1x, 0.8% at 2x, with
the same design pinned). The last pass has `needsSwap = false`, so the composer's cloned second
buffer is never drawn into and never allocated: the scene target always holds the frame. Two
things checked rather than assumed: the sparks' depth texture still resolves from the
multisampled depth (three does it by default; a test read back identical depths with and
without MSAA), and anisotropic filtering on the shirt texture was tried and made no visible
difference at this size, so it is not set.
(7) **A Playwright `click()` starts ~1s after the call** while it waits for the hovered button
to settle — it looked exactly like the effect starting late. Time from an in-page
`pointerdown`: the effect starts 145–170ms after the real click, every generate.
Note the aberration is content-dependent — near-monochrome designs (e.g. all-blue)
show it faintly since the shifted channels carry little signal. The shirt NEVER leaves during a generate: it keeps
the old design while the background renders, then TEXTURE-level crossfades to the new
sheet (the material's single persistent canvas is re-blended old/new per tween frame —
deliberately not a second shirt mesh, which would z-fight its coplanar twin) the moment
DisplayCanvas's `isLoading` flips false via the `waiting` prop — the same signal that
fades `.image-container` in. Two earlier versions were user-rejected: watching
`currentDesign` (misaligned — the shirt's small renders finish in ~200ms while the 4K
background is still going) and a dip-out/return (hid the shirt mid-generate, visibly
unbalancing the centered shirt/buttons/loader arrangement). Also `setImage`'s inline
backdrop-filter tween on `#controls-main` is skipped when compact (it painted a ghost
rectangle of the removed glass over every image fade-in). WebGL init failure hides the preview (returns null) instead of a dead canvas.
The shirt is a shop link (button wrapping the WebGL mount, `onShopClick` → `/shop`; the
design carries via StudioContext — no params needed) with a frosted "Shop →" pill hover/focus
hint at the shirt's top-right (an under-the-shirt "Shop this design" caption was
user-rejected on wording + placement); the hover scale lives on the button, not the mount,
since GSAP owns the mount's inline transform. The hero artwork parallaxes on scroll (compact only, DisplayCanvas.componentDidMount):
`.image-container` renders at `HERO_PARALLAX_SCALE` and drifts down across the hero's own
exit progress, capped at the `(scale - 1) / 2` of height the overscale hides. The listener
is on **window** — the document is the scroller site-wide as of 2026-08-11; it used to
attach to a `.overflow-y-auto` ancestor, which today would find nothing and silently attach
nothing. Transform only, so the alpha-only GSAP tweens on `.image-container` don't conflict;
skipped under prefers-reduced-motion.
**Where the browser supports scroll timelines, CSS moves the artwork, not JS (2026-09-25,
Aaron: "constant jankiness when scrolling" on his phone).** `.hero-parallax-timeline`
(components.css) runs a `scroll(root)` animation over `[--hero-top, --hero-end]`, the same
mapping the handler computes; JS only measures and publishes the custom properties. **The cause
was structural and cannot be tuned away:** iOS Safari scrolls the page on its own thread, so any
transform written from a scroll handler lands at least a frame behind, at uneven intervals. It
was diagnosed by ELIMINATION on the phone, and every desktop measurement was blind to it —
frame times, idle loops and long tasks were identical before/after in Chromium AND WebKit, and
the jank survived the t-shirt's shadow off, its canvas at the old size, and the shirt removed
entirely (debug switches in a LAN-served local build; worth rebuilding that way next time).
Aaron confirmed the timeline version smooth on the device. Three things worth not re-deriving:
(1) **A scroll lock would move it too** — the timeline reads the same fake scroll 0 the handler
used to. On lock the current offset is written inline and the animation dropped; unlocking
re-attaches it. (2) **A re-attached scroll animation takes a frame to resolve and shows the
BASE style meanwhile** — measured in Chromium, one frame unscaled and undrifted as a menu
closed (WebKit didn't). The frozen inline value therefore stays underneath and is cleared two
frames later. (3) Browsers without `animation-timeline` (Firefox by default) keep the handler;
verified by stubbing `CSS.supports`. Offsets verified identical to the handler at six scroll
positions in both engines.
**The footer's art band had the same fault and got the same fix** (Aaron confirmed it janked
too). It needs even less JS: the handler's progress ("footer top enters the viewport" to "entered
by min(its height, the viewport's)") is exactly a view timeline's `entry` range, so
`.footer-parallax-timeline` runs on `view-timeline-name: --site-footer` with a percentage drift
and no measuring at all — which also retires the ResizeObserver on every body child the handler
needed to stay correct as the page above laid out. Same lock freeze, reading the live computed
transform. Verified within 0.1px of the handler on /terms at 390 and 1280, both engines, and
stock-still through a menu lock.
**The cached geometry must be correctable, and one snapshot at mount is not enough**
(2026-08-11, real bug: the parallax sat at a wrong offset and only popped right on a later
scroll). `measure()` guarded on `rect.height` alone, and WebKit runs the mount mid-layout,
where the host already reports a partial height (534 of its eventual 900) while the artwork
layer inside it is still **0 tall** — so the guard passed, `maxTravel: 0` and a `heroTop`
measured against a mid-layout position were cached, the single rAF retry never fired, and
nothing but a window resize could ever correct it. Measured in Playwright's WebKit: inert
for the whole session, 40 of 48 readings stale; Chromium settles before the mount and shows
none of it, which is exactly why this reads as intermittent rather than broken. Fixed by
requiring BOTH boxes to have a real height and by re-measuring from a `ResizeObserver` on
each of them (its initial observation covers the normal case, later ones cover settling,
however many frames it takes) — every re-measure re-applies, so a correction lands
immediately instead of waiting for the user's next scroll. Verified 0/48 stale in both
engines, dev and production build, desktop and 390px. An ambient `.hero-dot-grid` layer (masked dot pattern, `components.css`) sits behind the
compact UI, extending ~110px past it and dissipating with distance via intersecting X/Y
gradient masks (`mask-composite: intersect` — rectangular falloff, not radial).
**The hero's loading indicator is a color ripple through that dot grid** (2026-07-18,
Aaron's idea after the mobile stacked shirt+buttons panel covered the centered
HexagonLoader): `HeroDotRipple.jsx` mounts two `.hero-dot-ripple` layers while
`isLoading` — each is an expanding ring gradient (GSAP drives `--ripple-r`; random
tinycolor hue spins each cycle, same trick as HexagonLoader) masked by the same dot
pattern + edge fades as the grid, half a cycle apart so waves read continuous. The dot
look vars were hoisted from `.hero-dot-grid` to `.controls-compact` so grid and ripple
share one source of truth. The hexagon loader is now non-compact-only (full studio);
verified via headless mobile-viewport screenshots mid-generate.
Compact buttons are smaller than the studio's (56/50px vs 80/60) and sit in a tight stack
with the "Go to studio" link directly beneath them (`.controls-compact .go-to-studio-btn`
un-absolutes the full studio's below-panel positioning); the shirt (190px) is deliberately
larger than the button column — it's the panel's visual anchor.

### Instant mockups: every product photo wears the current design, made in the browser (2026-11-15)
Aaron: shop cards, the homepage carousel and a product page should show the active artwork without
waiting on Printful. `src/lib/instantMockup.js` (pure compositor), `instantMockupWorker.js` (decode,
composite and encode off the page), `instantMockupStore.js` (configurations, shared renders, cache),
`hooks/useInstantMockup.js`, `components/ui/ProductPhoto.jsx`; calibration in
`scripts/calibrate-instant-mockup.mjs`, assets in `public/instant-mockups/<id>/`, the generated index
`src/lib/instantMockupIndex.js`. Products and selections not in the index keep the Printful flow.
Things worth not re-deriving:
(1) **It MEASURES Printful's mapping; it derives nothing.** The July 2026 compositor (branch deleted)
fitted scale tables and guessed panel regions and never looked real. This one sends Printful 9 mockup
tasks per photo set: white, black and grey artwork (per-pixel shading, and a per-pixel gamma, since
folds bend mid-tones -- up to ~4 on model shots), an ID pattern (a colour per placement; mid grey is the
8th for the eight-placement products), and phase-shifted sines, 1 and 8 periods per axis, three phases
in R/G/B (structured light: the exact print-file coordinate of every pixel). Runtime is
`out = base + gain * art(place, u, v)^gamma`. `verify` renders a saved design's print files, gets a REAL
mockup of them and composes the instant photo from the same files: the tee comes out at mean error
2.2-6.7 / 255 per view, the size of the real JPEGs' own noise. Comparison:
https://claude.ai/artifact/8BzorhJxpSNeFZHHcgTsYf
(2) **Configurations.** Photos differ by variant (the tote's bag colour, the pillow's size -- Printful
photographs the pillow, bandana and phone case per variant) and by stitch colour, so each photo set is a
configuration `v<variant>[-<stitch>]` listing the variants it covers. One that differs only in SHADING
(a stitch colour, a bag colour) is `--shading-from` another: 4 tasks, reusing its mapping. The product
page picks the configuration from the selected variant and stitch colour (`instantConfigFor`); none
means that selection shows the Printful flow. The shop uses each product's default (the variant its
page opens on). The phone case has only its default model calibrated.
(3) **The renders go through the real mockup path**: `renderAndUploadPrintFiles` + `capRenderStrategy`
with a `sink` that keeps the image instead of uploading it (and `labelSink`), so placements, mirroring,
geometry choices, pocket crops, wraps and labels can never drift from a Printful mockup or the order.
Shop cards use `lib/mockupDefaults.js` (moved from adBuilder), the product page its live options.
Renders are shared per placement across views (`placementSources`), at 1000px long edge with the
quarter-area nebula (measured: 685/1000/2000 give identical error), so a card and its product page
share them. **Every photo ARRIVES the way a design change does** (Aaron, 2026-11-15): the blank
garment first (made from the calibration alone, no render), the shimmer while the print is made, then
the print brought on. The shop waits only for the first screenful's blanks and starts their prints at
once, in grid order, so they land as a cascade: grid back to ~1-1.5s (it was ~2s waiting for the
prints, ~1s with stock photos), prints landing ~0.4-1.4s later. The stock photo is never shown for a
calibrated selection.
(4) **Decoding has two guards needed on real data**: a fine reading with low modulation, or disagreeing
with the coarse one by over 0.3 periods, falls back to the coarse (a strip where the shirt turns away
decoded a whole period out), and a 3x3 per-placement median. Undecodable pixels the artwork still
reaches take their nearest decoded neighbour.
(5) **Size and speed.** Base and gain are lossy WebP; gamma and the coordinates are HALF resolution,
the coordinates interpolated only between cells of the same print file and not across a jump inside
one (the collar is cut from the front's file elsewhere), so seams stay seams. ~100-130 KB a view (was
230-400 KB); error moved ~0.1/255. All pixel work runs in the worker (Safari < 16.4 and failures fall
back to the page): at 4x CPU a Generate adds no long task. Shop/carousel photos are `lazy` until near
the screen; the shop still prepares its first screenful before showing the grid. Files are
content-hashed (`public/` has a fixed-name one-hour cache, so a browser holding an old manifest must
find its own files or none).
(5b) **Every calibration fetch retries, on a FRESH URL (`utils/fetchRetry.js`, 2026-11-21, Aaron: two
shop cards stayed empty after landing on `/shop?id=`).** Hostinger answers a burst from one visitor with
429, and its CDN (hCDN) then CACHES the 429 -- per edge server and per Accept-Encoding, under the file's
own one-hour Cache-Control -- and serves it to every visitor routed through that edge. Measured live:
refused manifests carried `age` ~19 minutes, the bare URL stayed 429 for 100+ seconds of polling with
`cache: 'no-store'`, and the same file with any query string was 200 every time; curl from the same
machine got 200 or 429 depending on which edge and encoding it hit. The first fix retried the same URL
and could never succeed. Now 429, 5xx and network errors retry up to 4 times (~0.8/1.6/3.2/6.4s,
jittered), each retry with a unique `cb` query parameter so the CDN fetches from the origin, on the page
and in the worker. Verified: a simulated permanently-cached 429 fills every card in Chromium and
WebKit, and a local page fetching its maps from the live CDN hit 2 real cached 429s and recovered.
**Any other file on the site can be poisoned the same way** (a JS chunk would break the site for an
hour on that edge); purging hCDN in hPanel clears it, and the Cloudflare move (TODO.md) is the fix.
**hCDN is now OFF, for chromaforge.app and vectorclash.com (2026-11-27, Aaron).** Measured first:
it bought nothing -- same timings cached and forced-from-origin (83-219ms either way, five real files
x 5 runs), most repeat requests MISSed, and the origin sits ~3ms from its edge. Responses now come
from LiteSpeed directly; cache rules, security headers and Brotli verified intact. **Never
burst-test the live server**: 200 parallel connections from one machine got BOTH sites (one shared
server, 45.137.159.160) reset at the TLS handshake, for everyone, for ~10 minutes. 60 was fine.
(6) **A calibrated product's page has NO Printful step (Aaron's pick, 2026-11-15).** Every view is
instant, in printfulViewPolicy's strip order, opening on the strip's first view, the first flat (it opened on the shop card's view, third or so in the strip, and Aaron: that "feels weird"). No
scrim, no sign-in wall for previews, no `useMockup` sync; Buy Now skips the "not previewed" step and
Stripe's line image is the instant photo uploaded at Buy Now (`instantCheckoutImage`, stock photo on
failure). **The photo has no buttons**: a Generate/Save pair was built (on it, then under it) and
dropped ("We have the mini generator") -- don't re-add one.
(7) **A design change changes only the PRINT** (Aaron: the photo "just goes dark" and the thumbnails
"change instantly"). Under each photo sits the blank shirt (the view composed with white artwork, no
render) so the print lifts off to it; a spectrum band (`.fabric-shimmer`, masked to the fabric by a mask
from the place map) passes over the fabric while the new design is made; then the new print ARRIVES,
confined to the fabric so the model, background and garment edges never move: on the product page's
main photo it assembles out of FACETS over the blank (FacetSwap's `assemble`, WebGL), everywhere else
it RESOLVES out of a blur, rising a little -- the site's own entrance (`utils/printArrival.js`,
useCrossfadeImage's `reveal: 'print'`, `.print-wrap[data-arriving]` applying the calibration's fabric
mask). Aaron's pick (2026-11-15) from a round tried on the real pages behind a temporary switch: the
top-to-bottom "print pass" sweep that shipped first ("I'm not sure that I like it"), press, develop,
expose, iris, and facets -- which he had passed over before only because of the Safari frame drops (see
(8)). Facets can't run on the shop cards: twenty cards cannot each hold a WebGL context. Two faults the
facets had at first, worth not re-deriving: drawn before the fabric mask had loaded they covered the
whole photo, model included (a run now waits for the mask); and a landing triangle is scaled about its
centre, so one beside an arm carried a sliver of the arm onto the shirt -- the shader now tests the
mask both where it draws and where it samples. The hero and every thumbnail wait on ONE signal (`instantPending`,
until every view is ready) so they change together; a shop card stays in its loading state until its
own photo lands (ending it when the studio preview lands faded the old photo back in, which also exposed
a now-fixed `useCrossfadeImage` gap: a url arriving during that fade-back was queued and never shown).
(6b) **The bucket hat's strip is picked by hand: 4 photos, 6 with a second artwork** (`instantViewPick`
on 654, 2026-11-16; Aaron: with two artworks it showed 16, "way too many"). The hat is round, so its
flat Front/Back/Right Front/Right photos are near-twins; it shows Front, the tilted close-up, Front on
model, Back on model, then -- with a second design -- Front Inside and Front Inside on model.
`instantViews` honours a product's pick ahead of `orderViews`. The same was done for the beanie (458: Left/Right
Front dropped, near-copies of Front on a round beanie, 8 -> 6) and the hoodie (388: Right on model dropped,
a near-mirror of Left on model, 8 -> 7). Any other product keeps the automatic order. The picker note under the Inside slot
used to tell customers the inside could not be previewed; it now says the inside photos follow.
(7a) **A picked view is an ANGLE SWITCH (facets) only once the current content is on screen**
(ProductPhoto's `lastChangeRef.shown`; Aaron, on the bandana: after a size change, "the model shot
from the different size will be there first then switch"). Before that it is the arrival of the new
content (old photo out, the view's blank, the print arriving). "On screen" means settled AND
displayed, not merely made: a size whose photos were cached from an earlier visit is ready the
instant it is picked while the old photo is still fading, and counted as shown then, the next pick
snapped that fading photo back to full and assembled the new view out of it. Reproduced with a
per-frame trace of every visible photo layer: 27 frames of the old size's photo after the click,
now none beyond its own fade-out.
(7b) **Cheap enough for a grid of twenty** (Aaron: the shop "kind of slows down a little bit" with that
many cards updating, on a MacBook Pro; headless Chromium and WebKit both held 60fps, so this was fixed
structurally rather than from a trace): every animation is compositor work -- the print's arrival is
opacity, a blur filter and a transform under a STATIC mask (utils/printArrival.js, Web Animations), and
the shimmer is a band moved by transform inside a masked box, mounted only while it shows (it used to
animate a background position, with a blend mode, forever, on every card, even hidden; the first
arrival animated a mask's stops). And a lazy card (shop, carousel) follows the design only while within 400px
of the screen: off it, it keeps its photo, makes nothing, and catches up with the usual transition on
return. Measured: a Generate at the top of a fully scrolled shop makes 20 renders (visible cards plus
the studio's own) where every visited card used to re-render at once; scrolling down then catches the
rest up (14 more).
(8) **FacetSwap no longer redraws the outgoing photo on its canvas** (Aaron: on a thumbnail click the
photo moved "up and to the left, like one or two pixels, and then moves back into place"). Two shifts,
measured: Safari rasterises an `<img>` and a canvas copy of the same picture up to a device pixel apart
(even in a bare page with an integer box; Chromium matches exactly), and every landed triangle is drawn
1.2% oversized about its centre, so the last canvas frame sits up to a pixel off the photo in ANY
browser. The outgoing photo is now its own decoded image element over the slot for the run
(pixel-identical, measured in WebKit) and a finished run fades the canvas out (180ms). Applies to the
Printful mockup filmstrip too.
**Nothing is decoded inside a run** (same day, Aaron: frames dropped "now and again" during it): the
photo a run will show, and its blank garment, are decoded ahead with `img.decode()` -- every view's,
up front, until 2026-12-03; now only the one being switched to, from the moment its thumbnail is
PRESSED (`prepare`, see (8g)). Measured in WebKit, the run's first frame went
from 4-5ms of JS (the incoming photo decoded by its first draw) to 1ms; no frame of a run costs more.
No drop reproduced in headless Chromium or WebKit, even at 4x CPU -- so `?renderlog=1` now logs each
run (size, first-frame cost, worst frame gap) beside its stall list, for a device that does drop.
A harness that measures this must SCROLL the thumbnail into view before clicking: below the fold the
click lands outside the viewport, nothing plays, and every frame reads a perfect 16.7ms.
**Nor does anything build up across runs** (Aaron: the drops came "after i've changed the image a bunch
of times"). Every run drew its incoming photo into a NEW full-size canvas (6.5MB at 2x), never reused:
131 after 120 swaps, measured, in memory the JS heap does not count and the collector frees late. Now
three are kept and the least recent is REDRAWN for a new photo -- going round eight views in order
misses any small cache every time, so recycling, not caching, is what stopped it (14 canvases made in
120 swaps, flat). Only the photo on screen and the one or two prepared stay referenced (`prune`).
`scratchpad`-style harnesses for this: 120 swaps in a row, and 12 Generates with swaps after each,
tracking canvases made, live object URLs and heap per block -- all flat now.
**THE ACTUAL CAUSE WAS SAFARI REDRAWING A 2D CANVAS, and the transition is now drawn with WebGL**
(`components/ui/facetGl.js`; the 2D drawing stays as the fallback). Aaron's `?renderlog=1` on his Mac:
every run 2-6 frames over 20ms, worst ~40ms, mid-run. Smooth in Firefox and in headless Chromium and
WebKit, so it was settled on his machine with temporary `?facet=` modes: a quarter of the pixels, no
glints and half the triangles per frame ALL still dropped; the canvas drawn once and left up did not.
So it was redrawing a 2D canvas at all (~70 clipped image draws a frame), which Safari can do on the
CPU, not any amount the drawing could trim -- and it had been smooth before only by circumstance.
WebGL draws the same frame in one call (textured triangles, the glints as quads): against the 2D
drawing on a real photo, mean difference 0.5-2/255. One context per product page, made on the first
swap and force-lost on leaving (verified); it is created imperatively, not rendered, because a context
lost on teardown cannot be had again from the same element and StrictMode tears down and remounts.
Confirmed smooth on his Mac in Safari, so the `?facet=` test switch is gone.
(8b) **Transparent labels are laid over the print beneath them** (Aaron worried about the close-ups
with labels; rightly -- the shorts' outside label rendered as a black square on every view). A
label_outside mark (and the bucket hat's inside label) is a transparent PNG Printful prints OVER the
artwork, but the calibration only measured the LABEL at those pixels. `--underlay` re-runs the ID and
coordinate patterns with the labels left off (5 tasks) to measure what lies underneath (`underuv` /
`underplace` maps); the compositor blends the mark over that by its own alpha. Opaque inside tags
needed nothing. Labels also never name a filmstrip view: their "inside" kept the hat's inside faces.
**A label's ink is chosen from the FRONT, so every batch must know where the front is**
(`renderAndUploadPrintFiles`' `allEntries`; Aaron: "our label light/dark swap doesn't seem to be
working now"). The instant path renders in batches -- per view, and since (8d) per render size -- and
a batch holding the label but not the front could not sample the print under it, so the mark always
took the dark ink. Measured on the shorts over 12 designs: alone, dark every time; with the product's
full placement list, light on the 10 whose print under the label is dark, matching checkout (which
renders every placement at once, and was never affected).
(8c) **State at the end of 2026-11-15**: all 20 products calibrated, 48 photo sets -- each product's
default (verified against a real mockup: mean error 2-11 / 255, the high end small or textured areas
that still match by eye), black or clear stitching for every product with a stitch option, the tote's
three colours, the windbreaker's two, the pillow's five sizes and the bandana's three; underlays for
693/784/801/744/654. ~38 MB under public/instant-mockups. Capture took ~360 tasks.
(8d) **Quality pass, same day** (Aaron: labels "very pixelated at some places", "a phantom square
outline on some or just the full black square still", "some pixelated areas and seams"). All of it
is decode and compositor work -- no new Printful tasks. Measured against the 133 real Printful photos
`verify` had already downloaded (the verify design re-rendered offline): pixels off by more than 40
levels went **2.20 -> 0.73 per thousand**, the worst 1% **17.2 -> 14.7**, every product better or
flat. Eight things worth not re-deriving:
- **Printful gives a photo a DIFFERENT id when no label is submitted** on 4 of the 5 label products
  (track jacket 57252 -> 57253, and the crossbody's and joggers' on-model and close-up shots), so the
  underlay was never paired with those views and the label drew as a black square. The decode now
  pairs a missing id by silhouette (`underPhotoFor`, IoU > 0.97). The shorts' label close-up (30428)
  has no label-free photo at all; it uses the product config's label region instead
  (`synthUnder`), which agrees with the measured underlay to **6-9 print-file pixels** wherever both
  exist, so it is trustworthy.
- **The phantom square was the label's edge read as a blend of two patterns.** Within `LABEL_RING`
  (3px) of a label the label-free capture is used for the print itself, and the underlay covers the
  ring so an edge cell always has a measured neighbour.
- **Seams: clear and refill, then blend by coverage.** A pixel on a seam (or across a cut inside one
  print file -- the shorts' two legs) decodes to a coordinate on neither side: a column of wrong
  colours. Those are cleared and refilled from their own side; noise that disagrees with its
  neighbours and islands under 24px go the same way. Then every seam pixel's COVERAGE is fitted from
  all the patterns (the reading as a mix of what each side would show), written to a full-resolution
  `edge` map with which half-resolution cells are on each side, and the compositor blends the two
  prints by it. Before, the side of a cut was decided on the half-resolution grid -- a 2px staircase.
- **Every threshold in coordinate units is PER PRINT FILE**, scaled by that file's typical step per
  pixel (decode: `stepOf`/`cutOf`; compositor: `jumpsOf`). A label drawn 95px wide moves 5% of itself
  per pixel; a fixed 0.03 cut wiped a whole label as noise in the first version, and in the
  compositor made a tiny label sample nearest cells at full detail (speckle).
- **Print files are mip-mapped and labels premultiplied** (`levelsOf`, `sampleLod`). A 450px mark
  drawn 60px wide was point-sampled into broken dotted lines; clear pixels are transparent BLACK, so
  straight-alpha blending dragged every edge of the mark dark.
- **The gamma lookup must be clamped.** A mark's edge over the print can sum past 255, and index 256
  is the next row's first entry (0): a pink line grew blue pixels.
- **The product page renders each print file at the size its views need** (the calibration's per-view
  `need`, at most 2500px, shared per print file): close-ups enlarge a 1000px render 2-5x and came out
  soft and blocky. Shop cards and the carousel stay at 1000px (Aaron: the product pages are what has
  to be right). Photos made this way are keyed apart (`detail`). In the worker 2500px renders in
  ~170ms against ~70ms at 1000; its decoded renders are bounded by bytes (160MB).
- **The compositor is ~1.8x the work it was** (mip sampling, the level-of-detail grid); the grid and
  cut thresholds depend only on the view and render sizes, so they are cached on the view.
Measure any future change the same way: `node scripts/check-instant-accuracy.mjs` (the real photos
are in `.calib/<id>/<cfg>/verify/`, on the machine that captured them). `node
scripts/check-instant-coverage.mjs` checks every product x variant x stitch colour against Printful's
live catalog and lists any option with no photo set.
(8e) **The hoodie page crashed iOS Safari on every load, any design (2026-11-23, Aaron: "A problem
repeatedly occurred on .../shop/388").** It made 7 full 2500x2500 renders where 3 do. Two causes,
both fixed: ProductPage filled its geometry-placement Set in an EFFECT, so the first commit's
instant renders ran with an empty Set (every panel without geometry) and were thrown away a moment
later (now set during render, `geometryPlacementsFor`); and the pocket re-rendered the whole front
just to crop it (`capRenderStrategy` now shares one render per identical request within a batch).
Measured in production builds: hoodie 7 -> 3, zip hoodie 12 -> 5, sweatshirt 6 -> 3. The trigger was
never the design: the hoodie's print file is one 6000x6000 sheet, so every panel renders at the
full 2500px `need`. Not reproduced on a phone here (this environment has no WebKit); confirm on
the device. If it recurs, the next lever is fewer decoded renders held at once on phones.
(8f) **It did recur, as a silent reload, and the cause was the WORKER's view cache (2026-11-27,
Aaron: a gallery design taken to the shop became a different artwork on the windbreaker, phone
only, never on refresh).** The visit events showed it: a second page load on /shop/615 1.3s after
it opened, in a tab that had just shown the zip hoodie and track jacket (a `leave` is sent once per
page load, so a repeated `leave` or page_view marks a reload). `instantMockupWorker`'s decoded
calibration views (~11-16MB each) were capped at 30 by COUNT only; along that route the worker's
buffers measured 101 -> 262 -> 419 -> 521MB (CDP `Runtime.getHeapUsage` on the worker, phone
viewport). Now bounded by bytes (`VIEW_BUDGET` 150MB, LRU on hit): 101 -> 262 -> 293 -> 301MB, same
photos finished. **And the active design now survives any reload of the tab**
(`lib/activeDesignSession.js`, sessionStorage): an iOS memory reload, lazyWithReload's chunk reload,
a refresh on a product page, and Stripe's cancel link (a full page load, which used to lose the
design on EVERY backed-out checkout). Not on `/` or `/studio` (a refresh there asks for new art),
not across tabs, and a `?id=` link still wins. A saved design comes back with its row id, so it
reads "Saved".
(8g) **Third round, 2026-12-03 (Aaron: still killed now and then, usually on the hoodie after
working in the studio; the reload came back on NEW artwork and only a second refresh restored it).**
The visit log showed the kill ~1s after the hoodie page opened, and that sessionStorage survived it
(no `landing` on the reload). Four things worth not re-deriving:
- **Measure WebKit memory as FOOTPRINT, never RSS.** `footprint <pid>` on the Playwright WebKit
  `com.apple.WebKit.WebContent.Development` process (~35ms). RSS keeps freed allocator pages and
  read 521MB where footprint read 268MB, and it never comes back down, so every early conclusion
  drawn from it was wrong. `footprint`'s categories say WHAT grew ("Untagged (graphics)" = GPU-side
  surfaces). `page.requestGC()` collects the page (not workers). Pin `Math.random` in an init
  script or runs Generate different designs and vary 2-3x.
- **Product-page renders are sized per SHARED RENDER, not per print file**
  (`renderAndUploadPrintFiles`' `renderEdges`, the store's `renderEdges`). The hoodie prints every
  panel from one 6000px sheet, so all three of its different renders (front, mirrored back, lining)
  were drawn at the close-up's 2500px. Now 2500/1300/1000. Front photos byte-identical, the rest
  under 1/255 mean (visually checked at 3x); the zip hoodie goes 4 renders -> 3 (its pocket now
  shares the front's). Bucket hat and shorts unchanged. The worker keeps 80MB of decoded renders on
  phones (160 elsewhere).
- **Measured on Aaron's route** (homepage Generates, studio, shop, hoodie; WebKit with an iPhone UA,
  402x874@3, peak footprint): hoodie 670-697MB on master -> 584-599MB. A cold hoodie alone is
  ~250MB with instant mockups off, so they are most of that page. The homepage does grow ~6MB of
  GPU memory per Generate, but it is ALL released on leaving it (570 -> 186MB measured), so it is
  not what the shop inherits.
- **A debug line can cause the leak it is looking for.** Referencing DisplayCanvas's throwaway
  `imageLoader` from inside its own load listener kept every decoded 3840x2160 hero alive (+33MB per
  Generate, 5x master). Keep that closure free of the element.
- **The filmstrip shows 256px copies and the hero decodes only the view it is switching to** (same
  day, Aaron: "change how the images load again as long as we can try to prevent frame drops").
  Thumbnails were showing the full 1000px photo, blank garment and fabric mask in a 64px tile
  (`thumb` on ProductPhoto; the store makes each detail photo's copy before handing the photo out, so
  the strip still changes on the hero's beat). And the hero's `warm` -- every view's photo and blank
  decoded up front -- is gone: a thumbnail's `pointerdown`/`focus` calls the hero's
  `prepare(view, url)`, which decodes that one photo and its blank; measured, the press lands ~90ms
  before the click and both decodes start on it. Hoodie, cold, iPhone profile in WebKit: settled
  ~325 -> ~280MB, load peak ~407 -> ~373MB (mean of 3); each switch still waits ~10ms and its worst
  frame is 19ms, same as before, 14 of 14 runs played. Either half alone saved nothing (thumbnails
  first: the hero was decoding the same images anyway). **Decoded images are not the cost they
  look like on Apple platforms**: `footprint` files them as "Image IO", RECLAIMABLE, i.e. excluded
  from the footprint jetsam kills on; the saving lands in graphics surfaces and malloc. What the
  hoodie page's footprint actually is: ~170MB "WebAssembly Memory" (JavaScriptCore's ArrayBuffer
  storage -- the worker's decoded calibration maps and renders), ~60-70MB GPU surfaces. The maps,
  stored RGBA even where a map is one channel, are the next lever.
The restore bug is NOT explained: the code path restores on a manual reload, and the crash reload
had its storage. The first `page_view` of every page load now carries `load` (navigate / reload /
back_forward) and `restore` (restored / empty / unreadable / fresh-path / no-storage), so the next
one says which. Privacy now mentions session storage holding the active design (it had not since
11/27).
(9) **Known gaps**: none -- since 2026-11-16 every product, variant and stitch colour Printful offers
has a photo set, all 38 MagSafe options included (the iPhone Duo's two, added 2026-12-25, have their own wider print file, 3581; a new option now fails the daily Printful workflow, which runs `check-instant-coverage.mjs`, and scheduled workflows only run from `master`) (each Matte is shading-only off its Glossy; the
mappings measured identical) (checked against the live catalog
2026-11-15, after capturing the last ten: the pillow's other sizes in black, the bandana's M and L in
black and clear, the red and yellow totes in clear). A selection with no photo set falls back to the
Printful flow; a recalibration is needed if Printful changes a photo (re-run `verify`).
Capture costs 9 tasks (4 shading-only, 1 verify) against the store-wide 10/60s create limit, and leaves
files in Printful's library; `.calib/` (gitignored) keeps the downloads so `decode` reruns for free.

**An ad can link straight to a design: `/shop?id=<design>`, `/shop/<product>?id=<design>`**
(`lib/linkedDesign.js`, 2026-11-16). Any page except `/` and `/studio` (DisplayCanvas reads `?id=`
there itself). StudioContext adopts the row, rebuilt by `generateArtwork` (current generator version,
full config) and marked saved, unless the visitor already generated something else. The shop and
product page await it before their first screenful, and `ambientRender` waits while it is in flight,
so the visit's random opening design is never rendered at all; a request slower than 2.5s lets them
go ahead, and the design is still adopted when it lands. A bad id or an animation keeps the visit's
own design. Fetched with `maybeSingle`, so a missing row is not a logged 406.

### The About blob no longer shows the current design (2026-12-12)
Aaron: the blob "really doesn't need that artwork". `AboutBlob` keeps its silhouette, motion,
flares and logo, but its fill is now the shirt row's own recipe (`paintShirtFill`), painted once
per visit from a seed of its own (~1.5ms, repainted only on resize, from the same seed). Picked
from a live comparison (https://claude.ai/artifact/HNATg52d2CFJz2r9x1xPgt) because it ties the
blob to the shirts beside it. It was the first step of a homepage optimisation that came out of
Shuffle feeling slow: every Generate and Shuffle on the homepage queued SEVEN worker renders, the
blob's below the fold among them, and Shuffle's styled full nebulas make each one heavier, which
WebKit (whose worker shares the GPU with the page) pays in dropped frames. Older notes in this
file describing the blob rendering the design (queue priorities, decorative nebula, the reveal
rule) are history.

**The footer art band renders only near the screen (same day, `hooks/useNearScreen.js`).** It was
the 3200x1000 render at the worker's TOP priority on every design change, ahead of the hero and
the shirt, while the event log showed 12% of homepage visits (37 of 310) ever reaching it, and
generating sessions pressing a median ~30 times. `SiteFooter` now follows the design only while
within 1.5 screen heights of the viewport (`NEAR_SCREEN_MARGIN`, a percentage so it scales with the
screen); away from it, it keeps its last artwork and shows NO loading state (no fade-out, no dots).
Coming near on a stale design it renders the current one, and its `pending` stays true until that
lands (`bgDesign !== design`) so a fast jump plays the normal change rather than the old picture
popping. On screen nothing changed: it still joins the ambient group with the mini generator
docked inside it. Homepage press: 4 renders (was 7 before the blob change; the shirt's
own drop from 3 to 2 is in the hero-shirt section). Verified on a
production build, Chromium and WebKit, 1440 and 390: no footer render at load or on a press at the
top; scrolling starts exactly one ~660-800ms before the footer appears, of the current design,
artwork showing the frame it does; a Generate at the footer stays in step; a jump to the bottom is
never blank (0 of ~205 frames); short pages render it at once. The mini generator's 480px preview
is deliberately kept: it is the beat every surface reveals on and feeds Recent.

### The homepage shows hand-picked designs, not the most-liked ones (2026-11-18)
Aaron: until people use the social features, "most liked" wastes the slot. `home/FeaturedSection.jsx`
("Featured artwork / Ready to wear") replaced `GallerySection`, which is PARKED unmounted for when the
gallery has the engagement (swap it back in HomePage; both keep section id `gallery`, so the
home_section event is continuous). Four things worth not re-deriving:
(1) **Picks live in `featured_designs` (0027)**, set from an admin-only Feature button in the gallery
modal (GalleryPage passes `onToggleFeatured` only for `isAdmin`; picked cards show a Featured badge
to the admin). RLS lets only `profiles.is_admin` insert/delete, and a trigger refuses a 9th pick or
anything but a public image -- the UI's limits are not the gate. Shown in `position` order (0028,
2026-12-09): the gallery's admin-only **Featured** tab lists every pick (Public hides your own, so
picks were split across two tabs) with arrows that swap a pick with its neighbour (GSAP Flip) and
rewrite every pick's position; a new pick goes last (set in the insert trigger). **0028 must be
live before the frontend**: the homepage orders by `position`, and without the column it gets a 400
and shows no picks.
(2) **Fewer than 8 picks are topped up with the most-liked public images**, so the grid is never
short or empty.
(3) **A card does not open the modal: `activateSavedDesign` makes the row the ACTIVE design and goes
to /shop**, so every product card wears it. It shares `designFromRow` with the `?id=` ad link
(lib/linkedDesign.js), so a click and a link adopt a row identically (rebuilt by the bundle, marked
saved). Navigating to `/shop?id=` instead would NOT work from the homepage: the link loader runs
once per visit and `/` is excluded. Tracked as `shop_click` `{ from: 'featured' }`.
(4) Verified in a browser at 1280 and 390: click lands on /shop with that design's seed recorded in
Recent (i.e. its preview rendered), no console errors; RLS checked by impersonating a non-admin
(refused), the admin (allowed), an animation and a 9th pick (refused) in rolled-back transactions.
The admin button itself was not exercised signed in.

### The shop has a product-type filter (`components/ui/ShopFilter.jsx`, 2026-10-11)
All · Tees & tanks · Hoodies & jackets · Bottoms · Accessories -- grouping "B" of three Aaron
compared in an interactive mockup (https://claude.ai/artifact/5Kzj4jztfJW2WmYiX3i1ZZ), chosen so
no chip is a long scroll on a phone, where the shop is ONE column (20 cards ~ 7800px). Four things
worth not re-deriving:
(1) **The filter is in the URL (`/shop?type=bottoms`)** so an ad or story can land on one group;
chip clicks use `replace`, so Back leaves the shop instead of replaying chips. An unknown `type`
reads as All.
(2) **RouteSkeleton renders the SAME chip row, in the URL's state, with exactly that filter's tile
count** -- the "render the real header" approach extended to the shop's one control. Measured: the
footer holds one position for the whole load on `/shop`, a filtered link and a bad `type`, at 1280
and 390, with the route chunk delayed so the skeleton really paints. `check-route-intro-once.mjs`
passes, so the chips enter once.
(3) **`SHOP_CATEGORIES` lists ids by hand and must move with `STARTER_PRODUCT_IDS`** -- it lives in
the eagerly-loaded skeleton's import graph, so it cannot import lib/printful. ShopPage warns in dev
if a product is uncategorised, unsold, or in two categories. A new product needs a category.
(4) **The grid is keyed on the filter**, so a change remounts the cards and replays the shop's own
card cascade (GRID_SECTION is now 2: header, chips, grid). Chips wrap rather than scroll at phone
width (two rows), so Accessories -- the only route to the phone case -- is never hidden.

### Tailwind v4 scans the docs too (2026-09-09)
`@source not "../**/*.md";` sits under the `@import 'tailwindcss'` in `src/tailwind.css`.
Tailwind v4 scans every non-gitignored file in the project, markdown included, so a utility
quoted in prose becomes a real candidate class: TODO.md's backticked
`duration-[var(--duration-*)]` -- a wildcard standing in for a family of names, not a class
anyone writes -- generated an invalid rule and **two "warnings while optimizing generated CSS"
on every single build**, which had been scrolling past unread for long enough that they read
as normal.
Two things worth not re-deriving: the path is relative to the CSS FILE, so it needs the `../`
to reach the repo root where the docs live (`"**/*.md"` alone silently matches nothing and the
warnings stay); and excluding docs was verified to cost nothing rather than assumed -- diffing
the generated stylesheet before and after, exactly five selectors disappear
(`.bg-neutral-900`, `.bg-red-900`, `.drop-shadow`, `.flex-shrink`, `.w-14`), every one of them
used in no source file, only in CLAUDE.md and TODO.md. 666 bytes of dead CSS went with them.

### A raw error message is never rendered (`src/lib/errorMessage.js`, 2026-09-09)
`humanError(err, fallback)` sits between every caught error and the page. Aaron: "make sure
all user facing error messages sound like they are meant for a human to read. some of the ones
I've seen are very machine only feeling."

**Seventeen call sites rendered `err.message` straight into the DOM, and the errors reaching
them are not ours.** `signInWithEmail` does `if (error) throw error`, so a failed sign-in put
GoTrue's own wording on screen. The one that prompted this, hit during the sweep:
`captcha protection: request disallowed (no captcha_token found)` -- it names an internal
parameter, blames the request rather than explaining anything, and offers nothing to act on.

**The rule: map it or fall back, never pass it through.** Every call site supplies a fallback
that says what specifically failed ("We couldn't load your orders", "We couldn't update your
avatar"), so the generic path still tells the reader something true. The raw text goes to
`console.warn` -- warn, not error, because `check-routes-smoke.mjs` treats a console error as
a broken page.
Four things worth not re-deriving:
(1) **Matching is on substring patterns, not equality.** These providers reword their messages
without warning; a pattern survives a rewording an equality check would not.
(2) **`PASSTHROUGH` is an explicit list, not a "does this look human?" heuristic.** Whether a
string is fit to show someone is a decision, and that list is where it is recorded. Our own
authored messages ("You must be signed in to save a design.") are on it.
(3) **Rule ORDER is load-bearing in one specific place.** GoTrue uses "token has expired or is
invalid" for a spent EMAIL LINK, and that has to be matched before the session rule, which
would otherwise answer "Sign in again" -- wrong advice for someone who just clicked a
confirmation link and has no session to return to.
(4) **`AuthContext`'s OAuth/email-link path goes through it too.** That one renders Supabase's
`error_description` straight off the URL hash, where "Database error saving new user" is a real
possible value.
Verified against 26 real provider strings (every GoTrue auth error, all three browsers'
wording for a network failure, RLS, payload, rate-limit and gateway cases) plus the three
machine strings that must NOT leak, and end to end in a browser with the real requests aborted:
shop, product and gallery each show their own human sentence.

### Copy: what the site may not claim, and the conventions it holds (2026-09-09)
A site-wide copy audit, prompted by Aaron spotting one line on the shop page: "the never
reprinted line is a lie and we removed that from the home page a long time ago."

**"Never reprinted" was in SIX places, not one**, which is the reason to grep rather than fix
what was pointed at: the shop subtitle and its meta description, `index.html`'s description AND
both social cards (the copy that actually gets shared), and `usePageMeta`'s `BASE_DESCRIPTION`
-- the fallback every route without its own description inherits. Removing it from the visible
homepage in an earlier session left all five of the others standing.

**THE CLAIM IS FALSE IN A WAY THE ARCHITECTURE MAKES OBVIOUS, so do not let it back in under
another wording.** A design is `{ seed, colors, settings }` and is regenerated on every render
-- the whole system exists to reproduce a piece identically -- an order can be placed again,
and the gallery's own "Print this design" button hands any public design to another customer.
About says as much on the homepage: "a handful of numbers that rebuilds the identical
composition at any size." Two more of the same family went with it: **"one of a kind"** in
ProductPage's JSON-LD (structured data, so Google reads it), and a whole beat of the
mockup-wait narration asserting "Yours remains unique" / "No duplicates found, as expected",
now reframed onto work the pipeline actually does.

**A contradiction with our own Terms, which mattered more than the marketing lines.**
ProductPage said "No returns on custom prints." flat, while the Terms page promises a
replacement or refund for a genuine production defect within 14 days. The product page was
overstating the policy AGAINST US. It now says custom prints aren't returnable for change of
mind and that we replace or refund defects, which is what Terms says.

**Terms' governing law was a literal placeholder on the live site** -- `[state/country -- to be
confirmed]` -- found by grepping the legal pages for bracketed text. Now the State of
California, USA (Aaron, 2026-09-09, his location). If the business is ever operated from
somewhere else this needs revisiting, and it is worth a lawyer's eye rather than an edit here.

**The legal pages describe the app's real data flows and must move with them (re-audited
2026-10-10).** The June versions had gone stale in ways that mattered: they promised private
saves (every save is public -- `saveDesign` is always called with `isPublic: true`), said a
Google sign-up's avatar is used (0015 stopped that; their Google NAME is still the default public
byline), and omitted Fly.io, Hostinger, Cloudflare Turnstile and Google Fonts. Anything that
changes what is public, adds a third party or an outbound request, stores something new, or
changes ordering/refund behaviour needs a matching edit to `TermsPage`/`PrivacyPage` and a new
"Last updated" date. Sign-in and the product page's fine print now carry an agreement line
linking them; the /account skeleton height (`'/account'` in RouteSkeleton) was re-measured for it.

Conventions the audit settled, worth holding:
- **American spelling in user-facing copy** -- `colors`, `catalog`, `favorites`. The codebase's
  own comments use British freely; the copy does not.
- **Em dashes, never `--`, in anything a visitor reads.** Five strings had the double hyphen.
- **The site speaks in Aaron's voice: light, plain, first person where it is his (2026-12-12).**
  The About section was rewritten with him ("I wanted to make art with code. Then I kept
  going."), then every marketing line was brought into line with it: shop and gallery
  subtitles, Featured ("A few of my favorites" -- he picks them), the shop carousel ("Wear what
  you make"), the footer, every search/share description, and the shop cards' "Make it yours".
  Avoid tech-brand slogans ("Wear the algorithm") and jargon a visitor has not met yet
  ("seed-based"). Error messages, legal pages and print options stay plain and say "we"; the
  product page's robot-voiced mockup narration is a deliberate joke and almost never shown now.
  (The shop subtitle used to be kept short because the skeleton reserved one line for it; the
  skeleton now renders the real header, so length no longer shifts the page.)
- **Closed the same day, and the fix was to stop approximating.** That skeleton reserved ONE
  line for the subtitle (`h-6`), so both routes jumped **24px** when the real page landed --
  shop at <=480px, gallery at <=375px, measured. Per-route reserved heights were the obvious
  fix and are the wrong one: a sentence wraps at a width no breakpoint knows about, and
  over-reserving makes the footer RISE into view, which is the same jolt in reverse (see
  RouteSkeleton's note on the two directions not being symmetric).
  **`GridRouteSkeleton` now renders the REAL header through the REAL PageContainer**, because
  these two routes' headings are compile-time constants. `SHOP_HEADER`/`GALLERY_HEADER` are
  exported from RouteSkeleton and imported BACK by the pages, so there is one copy of the words
  and the geometry is identical by construction at every width, with nothing to re-measure when
  the copy changes. The product page cannot do this -- its title is the product's, which nothing
  knows before the fetch. Side benefit: a loading page now announces its real heading instead of
  a grey bar. Verified 0px at 11 widths from 320 to 1440 on both routes, and the same harness
  reports +24px on the previous commit, so it can see the defect it claims to have fixed.
- **AND IT MADE THE ENTRANCE PLAY TWICE, which is the cost of a faithful fallback.** Once the
  skeleton renders the real header, the handover is invisible -- so the page re-entering the
  identical thing reads as the page animating in twice (Aaron, 2026-09-09, on refreshing
  /shop and /gallery). Measured: **two header entrances on one load** of those two routes,
  against one everywhere else.
  `claimRouteIntro`/`releaseRouteIntro` (routeIntro.js) fix it -- `GridRouteSkeleton` claims
  the route's entrance on mount, and PageContainer drops `.intro-stagger` when it finds a
  claim. **The product skeleton deliberately does NOT claim, and that asymmetry is the point:**
  it is placeholder bars with no title, so the real page arriving IS new content and must
  enter. The rule is "do not re-animate what the visitor has already seen", NOT "animate once".
  Two things worth not re-deriving:
  (1) **Reading the claim during RENDER is what makes the ordering safe.** PageContainer reads
  it in a `useState` initialiser, and React renders the incoming page before it commits the
  swap that unmounts the fallback -- so the claim is still standing. Releasing on unmount is
  what lets a later visit enter again; a claim that persisted would kill the entrance for the
  rest of the session.
  (2) **A card grid is unaffected either way**, because `.intro-item` is its own selector
  rather than a child of `.intro-stagger` -- so the cards still cascade when they arrive, which
  is the one genuinely new thing on that handover. Verified: shop 65/110/155ms, gallery
  130/175/220ms, with the header entering exactly once.
- **A CLAIM CARRIES A KIND, because the product route mounts its skeleton up to THREE times on
  one cold load** (2026-09-09, Aaron: "on the first load I see the skeleton content animate
  twice as it loads in... it doesn't seem to happen again when returning to the same page").
  The three are the Suspense fallback, the page's own `loading` render once the chunk lands,
  and the copy inside `SkeletonFadeOut` during the crossfade -- three separate MOUNTS of the
  same component, and a fresh mount replays `.intro-stagger`. Measured on a cold
  `/shop/257`: **4 cascades on one load**, against the 2 it should play.
  **A plain claim cannot express this**, which is why the mechanism grew a kind rather than the
  product skeleton simply calling `claimRouteIntro`: silencing the second placeholder that way
  would also silence the REAL page that replaces it, killing the one entrance this route
  actually wants. `ProductPageSkeleton` claims `'placeholder'` and PageContainer skips only on
  a MATCHING kind, so placeholders two and three enter nothing while the real page (kind
  `'content'`) still enters in full. The shop/gallery claim is unchanged -- both sides of that
  handover are `'content'`.
  Three things worth not re-deriving:
  (1) **It only reproduces on a load that HAS a fallback phase.** A return visit has the chunk
  cached, so the fallback never mounts and the count drops by one -- which is exactly the
  "doesn't happen again" half of the report, and why the check has to DELAY the route's chunk
  to see it at all.
  (2) **The fade-out copy was the third one, and it is the least obvious** -- it mounts at the
  instant `loading` flips, so it replayed the whole cascade underneath its own 500ms fade.
  (3) **`scripts/check-route-intro-once.mjs` uses TWO detectors, because neither sees both
  halves.** Cascade ROOTS: `.intro-stagger` is applied per container, so one container is one
  entrance however many sections it staggers -- counting `animationstart` events instead would
  just measure section count and report a number that moves whenever a page gains a section,
  and per-NODE counting is blind to a remount, since the replacement is a different node.
  Per-node repeats: the same element running the same entrance twice, which a root count
  cannot see because both runs share one root (this is also how the two-owners-of-opacity
  class of bug shows up -- see ProductPage's hero note). Verified to FAIL on the previous
  commit before being trusted, on **7 of its 33 checks**; after, the product route plays one
  placeholder cascade at 321ms and the real page's full five-section cascade at 1225ms.
  (4) **IT WAS HAPPENING ON RETURN VISITS TOO, just one replay fewer** -- the check reports
  2 cascades against a max of 1 on the warm `shop -> product` navigation pre-fix. "It doesn't
  happen again when returning" was the symptom being less visible, not absent, which is worth
  remembering as a shape: a fallback phase changes the COUNT of a repeat, not its existence.
- **The whole site was swept for the same fault and is clean (2026-09-09, Aaron: "check the
  full site... make sure none of them are running multiple times like this one was").** The
  check covers, in one run: all **11 routes** cold with the route chunk delayed so the Suspense
  fallback really paints; **7 client-side navigations** including back/forward and a warm
  re-entry (a different mount path from a cold load, and the one the original bug survived in);
  the overlays and appended content (size guide, print options, artwork picker, gallery modal,
  infinite-scroll append); **mobile at 390x844** including the mobile nav; and
  prefers-reduced-motion. **No node anywhere runs the same entrance animation twice.**
  Four findings from the sweep worth not re-deriving, three of which look like defects and are
  not:
  (1) **Two cascades on `/terms` and `/privacy` is CORRECT and for an unrelated reason to the
  product page's two** -- those pages NEST the mechanism (their section list is
  `intro-skip intro-stagger`), so both roots start in the same frame. One motion, two
  containers.
  (2) **The size guide firing `pop-in` and `fade-in` in the same frame is two NODES**, the
  panel inside its backdrop -- the standard modal pattern here, not two owners of one opacity.
  (3) **Reduced motion does not suppress anything**: tailwind.css collapses
  `animation-duration` to 0.01ms, so every entrance still fires and the counts match the normal
  ones exactly. A first version of the check asserted zero there and failed on its own
  expectation.
  (4) **A gallery tab switch cannot be exercised signed out** -- the My Designs button only
  renders for a signed-in user, so a click finds nothing and records zero. That is the harness
  being blind, not the tab being silent.
- **The signed-in surfaces are covered too, behind `--signed-in`, and they are the ones with
  the precedent** (2026-09-09, Aaron: "would it be worth running the tests signed in, at least
  for everything gated for that?"). Yes, because the one bug of this class already found by
  hand lives there -- AccountPage's banners appear BETWEEN cascade items, and a changed
  `animation-delay` from `:nth-child` RESTARTS an animation. That page is also the densest
  late-arriving content in the app: three `introStyle` cards, two OrderLists, and an avatar
  that uploads after mount. All clean: account cold **1 cascade**, plus a deliberate second
  3s idle window measuring **0** (a late arrival that shifted `:nth-child` would replay there,
  not on the first window), gallery and its tab switches 1 each, the product page 2, the
  artwork picker's saved-designs tab 1.
  Coverage: My designs' real CARD GRID (186 starts, 93 designs, 0 repeats), OrderList's ROW
  STAGGER via the Order history tab (16 rows, then a 2.5s idle window measuring 0 -- that tab
  is where the rows are, because an account with nothing in production renders "No orders in
  progress" on Active), and the artwork picker's saved-designs tiles.
  Six things worth not re-deriving:
  (1) **THE ACCOUNT IS `aaron@vectorclash.com`, and `--email` is REQUIRED with no default.**
  The first run was pointed at the address in the agent's own session context
  (`aaron.sterczewski@gmail.com`), which is Aaron's identity for attribution and **was not an
  app account at all**. `generate_link` with type `magiclink` SILENTLY CREATES the user when the
  address is unknown, the signup trigger then made it a profile, and AccountPage generated and
  uploaded an avatar for it -- so the "read-only" claim was false, and the run reported
  "0 saved designs, no orders" as a fixture gap rather than as the contradiction it was
  (Aaron: "No saved designs? I have like 80"). The phantom user, its profile and its avatar
  object were deleted. `mintSession` now lists the existing accounts and REFUSES an address
  that is not among them.
  **The tell to trust next time: an account that renders EMPTY EVERYWHERE is far more likely to
  be the wrong account than a real fixture gap.**
  (2) **It cannot use a password.** Turnstile is enforced on every password-based auth call,
  sign-in included, so a scripted sign-in cannot pass. It mints a magic-link OTP with the
  service-role key and redeems it through the app's OWN redirect path -- tokens in the URL
  hash, consumed by supabase-js exactly as a real emailed link would be. No credential in the
  repo.
  (3) **`email_otp`, NOT `hashed_token`.** GoTrue's `/verify` rejects the hashed token from
  `generate_link` with `otp_expired` immediately, while the OTP from that same response works.
  (4) **One Playwright CONTEXT, not `browser.newPage()`** -- that makes a fresh context each
  time, so the session in localStorage would be gone on the next page and every "signed-in"
  assertion would silently be measuring a signed-out page.
  (5) **Signing in at all is only read-only for a profile that already HAS an avatar** -- the
  app generates and uploads one for any profile with none, on the first page it loads signed in
  (AuthContext; this used to be /account only). Check before running, not after.
  (6) **THE CHECK COULD PASS VACUOUSLY, and did.** Pointed at a dead server it reported 11/11
  ok on zero animations. Cold route loads now assert a MINIMUM start count as well as a
  maximum; an overlay close or an idle window is legitimately zero, so only the loads set it.
  A checker that passes when nothing renders is worse than no checker -- the same lesson as
  `checkCoverage` in the Printful section.
  **Since resolved (2026-09-23):** the profile card used to play `resolve-in` on "Loading
  profile..." and again on the form that replaced it. AccountPage now draws its whole signed-in
  card layout from the first frame and fills it in place (see the next note), so there is one
  entrance and nothing to replace.
- **A cold load of /account holds ONE shape (2026-09-23, Aaron: the page "changes sizes up to 3
  times", only on a fresh load or refresh).** Measured with a simulated signed-in session and
  staggered API responses: 4 height changes on desktop, 5 on a phone -- route skeleton sized for
  the signed-OUT form, then the sign-in form itself (AccountPage rendered before AuthContext had
  resolved, so `user` was null), then a one-line "Loading profile...", then cards mounting one
  at a time as their requests landed. Now 0 at 390/768/1024/1280/1440. Three things:
  (1) While auth is unresolved, a stored Supabase session (`lib/sessionHint.js`, a synchronous
  localStorage check for `sb-*-auth-token`) means "draw the account layout". It is a HINT only;
  a stale session settles on the sign-in form, as it would have anyway.
  (2) Every card is always mounted and fills in place. **Since 2026-10-24 it fills by CROSSFADE,
  not by swap** (Aaron: "content for a flash before the data is received and then it just pops
  into place"): each pending value is a pulsing bar (`Arriving`, `ArrivingInput`, `ListLoading` in
  AccountPage) that fades into the real value, where it used to be placeholder CONTENT replaced in
  one frame (input placeholder copy, "–", "Loading…", and "Generate avatar" -- AuthContext's
  `avatarResolved` now separates "no avatar" from "not loaded yet"). The profile card fills as one,
  waiting on both its fields and the avatar. Order rows that land after the page's cascade start at
  once instead of sitting out a cascade delay, which had left the card grown and empty for 200ms+.
  The order-confirmation page got the product page's arrangement the same day
  (`CheckoutSuccessSkeleton`): a skeleton of the confirmed layout, crossfading into the result; the
  "Confirming" loader only when an answer says the order is not ready after 1.2s.
  (3) RouteSkeleton reserves the signed-in height for that visitor (main 941px below lg, 816px
  from lg), measured through the real page. Orders still grow the page once when they arrive,
  since their count cannot be known in advance.

### Every content route assembles on ONE entrance, and it is the same one (2026-09-09)
`--animate-resolve-in` (tailwind.css) is the site-wide entrance; `.intro-stagger` on
PageContainer's root staggers it across that page's sections. Aaron: "the entire site needs an
animation audit... I need the entire site to feel cohesive with fast and fun animations across
the board being the default."

**The fault, measured, because it is not what it looks like.** The site DID have a route
transition — `--animate-page-enter` on SiteLayout's `<main>`, keyed on the pathname. On a real
shop → product navigation in the production build it ran **59ms → 306ms**, and the real page
committed at **810ms**. `<main>` remounts when the SUSPENSE FALLBACK mounts, so the entire
route transition was spent on `RouteSkeleton` and was over half a second before there was any
content to animate. Every content route arrived in a single unanimated frame; the product
page's two artwork tiles were the **only** animated elements on it, which is exactly why they
read as odd (Aaron: the thumbnail "slides up but the title below it stays in place"). That
tile's `fade-slide-up` was also on the `<button>` rather than the tile+label wrapper, so it
literally slid over its own caption. Coverage elsewhere was patchy: shop/gallery cards and
three account cards cascaded, while terms, privacy, 404, checkout-success and the whole
product body had no motion of their own at all.

**Why the fix needs no trigger, which is the part worth not re-deriving.** A CSS animation
starts when its element mounts, and a section that waits on a fetch does not mount until the
fetch lands — so "keyed to the content" falls out for free from putting the cascade on
PageContainer. None of the subscribe/notify machinery `heroIntro.js` needs applies here; that
exists because the hero's artwork lands in a different component from the things waiting on
it. Verified: on the same navigation, content and cascade now both land at **808ms**.

**The character was chosen by Aaron from a four-way comparison**, not picked here — real
captures of the live shop/product/gallery pages, sliced at their real section boundaries and
replayed in each candidate:
https://claude.ai/code/artifact/91147058-d8ed-42db-b4b7-7b08996c2838
He picked **Resolve**: 420ms `cubic-bezier(.16,1,.3,1)`, 8px of travel, out of a blur. It is
the generative language the app already speaks — `--animate-bloom-in` does the same thing to
the artwork in the gallery modal. Travel is only 8px *because* the blur carries the motion;
fade-slide-up's 16px on top of a blur reads as two effects.

Eight things worth not re-deriving:
(1) **The blur is free, measured, so do not "optimise" it away.** It was flagged as the one
candidate with a real paint cost; that turned out not to bite. Median frame interval across
/shop, /gallery and /shop/257, blur off vs on: **16.6 → 16.7ms on desktop and on a 390px
viewport at 4x CPU throttle**, worst frame 23.1 → 24.0ms. It composites.
(2) **`.intro-skip` means "I am not one of the container's items", and it covers three
different cases that all need the same thing** — a section running its own cascade over a list
(a card grid, the artwork tiles), a child bringing its own `animate-*` class (the container
rule out-ranks a bare utility on specificity and would silently REPLACE it), and a child that
mounts and unmounts. A nested cascade without it composites two blurs and reads as mush.
(3) **Changing `animation-delay` RESTARTS an animation, and these delays come from
`:nth-child`** — so a child appearing shifts every later sibling's index and replays them.
Found on AccountPage: submitting the sign-in form replayed the entrance of everything below
its banner. The banners now live in an always-present `intro-skip` wrapper, which is
load-bearing rather than tidiness. Every other page's swapping children are already
`.intro-skip` for reason (2), so the two requirements coincide.
(4) **`:not(.fixed)` in the container rule keeps overlays out.** A modal is a direct child of
the page that opened it, so without it one would arrive blurred, translated and up to half a
second late with its own `animate-fade-in` overridden. Written as a rule rather than a class
on each of the five modal roots deliberately: a modal added later is covered by having been
written the way every other one already is, rather than by someone remembering.
(5) **`introStyle`/`introDelay` (utils/routeIntro.js) exist only for items inside an
`.intro-skip` section**, so a card grid continues the page's rhythm instead of restarting at
zero — otherwise the grid arrives at the same instant as the header above it and the page reads
as two entrances. Section step 65ms, item step 45ms (peers arriving together, not a sequence
being read — at the section rate a full shop grid would take 650ms after its section started).
(6) **The nth-child cap at nine is deliberate**: past that a section is below the fold on any
viewport, and an item nobody can see must not sit out a delay it will never be watched through.
Terms and Privacy are why it exists -- 13 and 11 sections, cascading 0 -> 520ms and then flat.
**Those two NEST the mechanism rather than using it once**: their section list carries
`intro-skip intro-stagger` together, so it opts out of being a single item in the page's
cascade (arriving as one slab was the complaint) and becomes a container in its own right,
with no per-section index to hand-maintain as sections are added or reordered.
(6b) **THE PER-POSITION DELAY RULES MUST REPEAT THE FULL `:not()` PAIR.** `animation` is a
shorthand, so the rule applying it resets `animation-delay` to 0, and at (0,3,0) it out-ranks
a bare `.intro-stagger > *:nth-child(n)` at (0,2,0) -- written the short way, **every cascade
on the site silently ran with no stagger at all**, which is how it first shipped here and what
the legal pages exposed. And the tempting fix does not work: nesting `var(--intro-at, 0ms)` in
the theme token resolves the inner var where the token is DECLARED (`:root`, where it is
unset), so 0ms bakes in and inherits down -- measured, an element reporting `--intro-at: 65ms`
still computed `animation-delay: 0s`.
(7) **The homepage hero was converted too, and only its CHARACTER changed** — every beat and
delay in `heroIntro.js` is untouched; `heroBeat`'s default and SiteHeader's class point at the
shared entrance. Leaving it would have made the homepage the one page in the site speaking a
different motion language, which is the thing being complained about.
(7b) **IT TAKES `.intro-item-flat`, AND THAT IS A CORRECTNESS REQUIREMENT, NOT A PREFERENCE.
An element that already has a `filter` cannot take an entrance that animates `filter`** — the
animation replaces that declaration for its whole run, so the element loses whatever the static
filter was drawing and snaps back the instant it ends. Every control in the compact panel is
one: the buttons draw their drop shadow with a `filter`, the t-shirt preview draws its own, and
"Go to studio" draws its violet glow with three stacked `drop-shadow()`s. Shipped wrong first
and Aaron caught it live — "the drop shadow seems to just pop in at the end", the same words as
the 2026-08 report, from an unrelated cause.
**IT IS NOT THE BACKDROP-FILTER TRAP, and diagnosing it as one wastes the session.** Measured
against a striped backdrop: an element's own non-zero `filter` does NOT break its own
`backdrop-filter` (contrast inside the glass 4 with a 6px self-blur, 7 without, against a 255
control). The frosting keeps working; only the static filter's own drawing goes.
**Two traps in verifying this, both hit here.** Testing `filter: blur(0px)` proves nothing —
that is the animation's END state and reads as no filter at all; test a non-zero value, which
is what actually runs. And a still screenshot cannot see it either: the fault exists only while
the animation runs. The check that works samples `getComputedStyle().filter` every frame
through the whole reveal and counts frames where `drop-shadow` is missing — **53/412, 60/412
and 68/412 on the broken build against 0/412 on the fix**, confirmed by running it against
both.
(8) **`--animate-page-enter` is gone entirely**, not merely moved. `<main>` still keys on the
pathname — that remount is what restarts each route's cascade — but it carries no animation,
because animating it AND the sections inside it composites two blurs over one another.

Verified: `check-routes-smoke.mjs` 10/10 clean and `check-hero-build-race.mjs` all green;
every cascade item settles at opacity 1 with no residual blur in both normal and
`prefers-reduced-motion` across all eight routes; and the delays were read off the real
built pages rather than assumed -- sections 0/65/130..., shop cards 65 -> 515 capped, and the
product page's artwork section correctly `null` (skipped) with its own heading and tiles
picking up at 130/175/220. No `check-render-regression.mjs`
run — nothing here touches `src/render`, `generateArtwork` or any print path.

### The hero has ONE entrance, and it is keyed to the artwork, not to page mount (2026-09-08)
`src/utils/heroIntro.js` owns the beats; the nav, the panel, the shirt and the three controls
all read them. Aaron: "the entire hero just needs a unified intro animation, right now it's
just a bit chaotic with things just popping in... this is a site wide issue that I have asked
to avoid as much as possible."

**Measured before touching anything, on the production build:** the nav, the panel, the dot
grid and all three buttons appeared in the SAME frame with no animation on any of them (592ms
local, 9.0s throttled to 400kbps), the shirt separately at 912ms, and the artwork alone at
2169ms. Three arrivals, two of them hard snaps, and 1.6 seconds of chrome sitting on a black
page beside a blank white shirt.

**A first version keyed the cascade to MOUNT and was rejected on sight** ("I don't see any
change"), correctly: it ran 0→870ms, entirely inside the black gap, and finished 1.3s before
the artwork — the hero's actual main event — arrived. **An entrance whose beats start at mount
cannot be unified with content that is not ready at mount.** So there are two phases:
- **wait**, from mount: the dot grid and its `DotRipple`, and nothing else. This is the
  loading state the project already had; it is the only thing on screen while the render runs.
- **reveal**, from the first artwork paint (`startHeroReveal`, called where `setImage` starts
  `.image-container`'s fade): artwork → nav +150 → shirt +300 → Generate +430 → Save +560 →
  Go to studio +690.

Seven things worth not re-deriving:
(1) **The signal crosses components via a subscribe module**, the same shape as
`subscribeScrollLock`: the artwork lands inside DisplayCanvas and the nav is rendered by
HomePage, three components away. `heroRevealStarted()` exists for anything mounting late.
(2) **Holding costs nothing usable** — Generate is disabled during the first build anyway —
and it buys the shirt: its texture commits on the same signal, so it is revealed ALREADY
wearing the design. The blank white tee running the generate-transition glitch for 1.6s, which
looked broken rather than loading, is gone by construction.
(3) **`HERO_REVEAL_CAP` (3.2s) is a bound, not a target.** A pathological render, or a build
that fails outright, must never leave the hero without a nav; `recoverFromFailedBuild` also
opens the phase.
(4) **A browser back-restore cannot be seen at mount.** The document needs its full height
before the engine can scroll to the saved offset, so React renders first and the scroll lands a
frame or two later — measured, a load that ends at y=1500 still reads `scrollY 0`. Both
HomePage and DisplayCanvas therefore re-check on the next frame AND at 250ms. It matters more
here than for a normal entrance: this mount HOLDS its controls, so getting it wrong means a
hero with no Generate button.
(5) **The three buttons are 130ms apart, not 60** (Aaron: "animate in the ui buttons one at a
time and not in one block"). At 60 each one is barely past its neighbour's first frame inside
the same 500ms fade, so the column reads as one object with a soft edge.
(6) **The entrance rides each BUTTON, never its `.row` wrapper** — the compact Save button
carries `backdrop-filter`, and this is the wrapper-is-a-backdrop-root trap already recorded in
the entrance-animation bullet under Working conventions. Under a faded ancestor its blur had no
backdrop to sample, so it rendered as a flat dark slab and snapped to frosted when the
animation ended (Aaron: "the drop shadows just appear rather than animate in with the
buttons"). An element's OWN opacity does not do this.
(7) **Reduced motion needs `animation-delay: 0` explicitly** (`.hero-intro`, components.css).
tailwind.css's global block collapses duration and says nothing about delay — right for the
card grids, but here it would turn one motion into six snaps over 690ms.

**The shirt resolves out of the shockwave pass rather than fading** (Aaron: "couldn't you do
something fun with the existing shader animation too?"). No new effect: `uAmount` already
drives TshirtPreview's aberration and lens sweep together. It has to be RE-STRUCK on the
shirt's own beat, which is the whole subtlety — the pass is at peak from mount (the first build
counts as a generate) and `waiting` flips false on the ARTWORK beat, so `uAmount` was already
decaying from +0ms while the shirt stayed held until +300 and arrived with the ripple spent.
`setAberration` gained an optional `from` that assigns the uniform before the tween; **two
calls (snap to peak, then tween down) do NOT work** — both land in the same frame and the
second kills the first before a zero-duration tween has ticked, so the peak may never be
reached.

Not covered: `/studio` is deliberately untouched (a tool you navigated into, not a landing
composition being introduced), and the artwork itself is not in the beats table — it cannot be
scheduled, so it IS beat zero and everything lands into its existing fade.

### `preview.open` defaults to `server.open` — a build preview should never open a window
`vite.config.mjs` sets `preview.open: false` explicitly. Leaving it unset does not mean "no
window": Vite falls it back to `server.open`, which is `true` here for `npm start` — so every
`vite preview` opened a tab, **including the repo's own checks**, since both
`check-routes-smoke.mjs` and `check-hero-build-race.mjs` spawn a preview server and drive it
with Playwright. A verification pass therefore threw a browser tab per run at a page nobody
was going to look at. `CF_NO_OPEN=1` additionally suppresses the dev server's own window
without changing what `npm start` does for a human.

### A locked page lies about its scroll position — scroll-driven effects must sit it out
`useScrollLock` pins the body with `position: fixed` (the only thing that actually stops
iOS touch-scrolling), which makes the document report **scroll 0** and shifts every element's
rect by the saved offset. Anything scroll-driven believes it. Found 2026-08-11 from a real
report: opening and closing any homepage modal replayed the entire entrance cascade, because
`useScrollTriggerReveal`'s scrub triggers read the lock as "scrolled back to the top" and
rewound every item — measured, visible cards went opacity 1 → **0.004** the moment the modal
opened and eased back over ~600ms on close.
Both consumers now subscribe to the lock (`subscribeScrollLock`, exported from the hook that
owns the lie) rather than trying to detect it: the reveal triggers `disable(false, true)` /
`enable(false, …)`, and the hero parallax suppresses both its apply and its re-measure.
Three things worth not re-deriving:
- **Don't let `disable` revert.** Reverting snaps items back to their pre-tween values, which
  is the same pop by another route. Not resetting on `enable` either is what makes the resume
  silent: the trigger holds the value it held before, against a scroll position restored to
  exactly what it was, so there is nothing to animate.
- **A section that MOUNTED during a lock is the one case needing a refresh** (navigating from
  an open MobileNav) — its start/end were cached against a collapsed document.
- **Notify order is load-bearing**: on lock, before the body moves; on unlock, after the
  scroll is restored. Either way round, a listener resumes against the wrong number.
- **The lock must not change the page's WIDTH (2026-10-19, Aaron: in desktop Safari the menu
  stalled opening and popped closing; Firefox fine; "maybe the scrollbar going away").** With a
  classic scrollbar, fixing the body removed it, so the page got 15px wider (measured 505 -> 520px
  in WebKit) and re-laid out on open and again on close -- and anything sized to its box did real
  work during the menu's fade (the About blob requests a fresh render at its new size). `lockBody`
  now holds `<html>`'s scrollbar track (`overflow-y: scroll`) when one takes width; overlay
  scrollbars take none and are left alone. **Headless browsers use overlay scrollbars, so this is
  invisible to every Playwright check**; force a classic one with a `::-webkit-scrollbar { width }`
  style (WebKit honours it; headless Chromium did not) to see it.
- **`lockBody` sets the scroll to 0 explicitly after pinning the body (2026-11-18, Aaron: the
  gallery modal's backdrop "appeared and disappeared and then animated in", sometimes).** Pinning
  collapses the document to one screen, and left implicit, WebKit lays out every `position: fixed`
  element against the OLD scroll offset for one frame: the modal's backdrop drawn 822-1422px down
  (off screen) and the floating mini generator with it, 3 opens in 10 on a scrolled gallery;
  0 in 20 after. Chromium never did it. A per-element freeze (hold the panel `fixed` through the
  lock) was built first and dropped once this fixed the cause for every fixed element at once.
  Measure positions per frame (getBoundingClientRect), not opacity: the backdrop's opacity ramp was
  perfect throughout and hid it.

### ProductPage's hero image slot — one animated layer, and why
Recorded because getting this wrong cost a long, ugly debugging session (2026-07-29) and every
mistake in it looked like a fresh bug rather than the same structural fault.
**The rule: exactly ONE thing in that slot animates — the mockup layer's opacity.** The base
(the product's stock photo, the dim scrim, and the loader/button content) is static: it never
unmounts, never transitions, never moves. It is only `inert` while covered.
- **Never give the hero `<img>` a CSS animation class.** It used to carry `--animate-reveal-quick`
  or `--animate-pop-in`, chosen by a small state machine. Both animate OPACITY, which is also
  what `FadeImage` transitions, and **a CSS animation overrides an element's own transition
  outright** — two owners of one property, unfixable by tuning either. That combination produced
  a fade on cache restores, a scale-up with no user action behind it, and two visibly conflicting
  fades on generation.
- **Preload before showing.** `readyHeroUrl` is only set once the image has *decoded*, so the
  layer is fully drawn before it fades and a camera-angle switch swaps `src` underneath an
  already-visible layer. Clear it *after* the fade-out (`HERO_FADE_OUT_MS`), never on the state
  flip — unmounting mid-transition means it vanishes instead of fading.
- **A layer that mounts at `opacity-100` cannot fade** — there is no previous painted value to
  transition from. It mounts transparent and flips after two rAFs (same reason `FadeImage`'s own
  `reveal()` defers twice). Reset that flag only when the layer truly goes away, never on a `src`
  swap, or an angle switch flashes.
- **Freeze the base's content while a mockup exists.** `busy` goes false the instant status hits
  `completed`, which is *before* the image preloads, so the loader snapped to the Generate button
  first and only then faded. Frozen, it fades out intact under the incoming mockup.
- Stacking alone never fixes this: mockup on top shows the loader through it, mockup underneath
  shows the button over it. What makes either safe is the content fading rather than snapping.
- **The mockup photo arriving plays `FacetSwap` (`components/ui/FacetSwap.jsx`, 2026-09-26) --
  the one sanctioned change to the rule above.** Aaron picked it from a five-way comparison on a
  real mockup (https://claude.ai/artifact/L6dNn2L76gfeLvNGz6Mnmg; the other four candidates are
  there if this is ever revisited): the photo assembles from triangles popping in. Two runs:
  (1) **Camera-angle switch**, growing from the tapped thumbnail. The canvas is OPAQUE for the
  whole 440ms -- its first frame is the outgoing photo, drawn in a layout effect in the same commit
  that swaps the `<img>` src -- so the swap underneath is never painted and the `<img>` never
  animates. FacetSwap keeps its own decoded Image per URL because the outgoing photo must be
  drawable synchronously there.
  (2) **Intro, after a generation the customer WATCHED** (560ms, from the centre, the loading
  screen visible in the gaps). This one REPLACES the layer's fade rather than covering a swap:
  ProductPage's `facetIntro` holds the `<img>` at opacity 0 while it plays ('playing'), then shows
  it with `duration-0` ('done') in the same commit FacetSwap takes down a final frame that already
  covers it. "Watched" is `scrimModeRef.current === 'busy'` at arrival; a cache restore keeps the
  plain fade, since an effect with no action behind it is a complaint this slot already had.
  Both skip under reduced motion, and a run cut short (a tap mid-intro) reports the intro done so
  the layer is never left held invisible.
  Measured on the real page at 402px/3x, Chromium and WebKit, with a real Generate click against
  stubbed upload/Printful responses: the canvas covers every src change before paint; the intro
  shows 0 fade frames and 0 frames where neither canvas nor photo is up; the photo is at opacity 1
  the frame the canvas leaves; 60fps throughout (worst 18-19ms); a cache restore still fades.

### Audit hardening (2026-09-22) -- rules that now hold, and must keep holding
A full audit found two exploitable holes and several money-path gaps; all fixed, deployed and
probed live. The rules worth not re-breaking:
- **Nothing client-supplied reaches a URL or Storage path signed with a server key unvalidated.**
  `printful-catalog` (public, no JWT) interpolated `?id=` into a Printful URL sent with the
  store key -- `id=../orders?store_id=...` resolved to `/orders` because `fetch()` normalises
  `..`. It now requires digits. `render-print-file` put the client's `label` into a
  service-role upload path the same way, which reached ANY object in ANY bucket (a trailing
  `?` even stripped the forced `.png`). `label` is now `[A-Za-z0-9_-]`, and arrives as a NUMBER
  for a bare printfile id, hence the `String()`.
- **Checkout prints only what we rendered, for products we sell.** `create-checkout-session`
  rejects any product not in `_shared/shipping.ts`'s weight table (`isSellableProduct` -- a
  new product is unbuyable until its shipping is priced, deliberately), and every
  `printFileUrls` value must be a file in the caller's own `design-mockups/<uid>/` folder. All
  25 historical orders passed that rule before it shipped. The Stripe line title comes from
  Printful, not the request.
- **Fulfil only on settled money.** `stripe-webhook` submits to Printful only when
  `payment_status` is `paid`, and also handles `async_payment_succeeded`/`_failed` (the Stripe
  endpoint must be subscribed to both). An order whose payment is still settling carries its
  payment intent, which the stale-pending cron (0018) skips -- a bank debit takes days and the
  24h cancel would otherwise strand it. A failed confirm keeps `printful_order_id`, or
  printful-webhook can never match later events.
- **`order-watchdog`** (cron every 30 min, same `X-Cleanup-Key` secret as cleanup-storage)
  emails once about any order `paid` for 15+ minutes (`paid_at`, `watchdog_alerted_at`) --
  the state a crashed webhook leaves behind, which nothing else ever looked at.
- **Column grants, not just RLS.** RLS picks rows; `authenticated` had table-wide
  INSERT/UPDATE, so owners could set their own `likes_count`, `created_at`, and
  `profiles.is_admin`. Migration 0018 revokes those and grants back exactly: designs INSERT
  (user_id, title, kind, data, is_public), UPDATE (title, is_public); profiles UPDATE
  (username, display_name, avatar_url). **A new client-written column needs a GRANT**, or the
  write fails with a permission error. Also size limits: `designs.data` <= 64KB, bucket
  file-size/type limits.
- **Public roles hold only what the client uses (0022, 2026-11-04).** anon reads designs, likes
  and profiles. authenticated also reads its own orders and order_items, writes designs and
  likes, and updates the three profile columns. orders, order_items and rate_limits have no
  client write rights at all, and TRUNCATE (which RLS does not govern) is gone from every table.
  Supabase's default privileges still give a NEW table select/insert/update/delete for both
  roles, so it needs RLS and policies as before (`rls_auto_enable` turns RLS on). anon reading
  orders now gets 401, not an empty list. `net.http_post` stays executable by both roles: the
  revoke changes nothing because supabase_admin owns the grant, so `net` must never be added to
  the Data API's exposed schemas.
- **`STRIPE_SECRET_KEY` holds a limited key (2026-11-04):** the restricted key
  `chromaforge-backend`, Checkout Sessions Write and nothing else, which covers every Stripe call
  the backend makes (create a session, read one in process-order; webhook verification makes no
  call). **A new Stripe call in a function needs its permission added to that key first**, or it
  fails live with a permission error. No copy of it, or of the rolled full-access key, is in
  `.env.local`. Proven with a real paid order through `PRINTFUL_SKIP_CONFIRM=true`, which leaves
  the order an unconfirmed Printful draft: Stripe webhook, full-size render and Printful draft all
  passed. That switch is site-wide, so a real customer paying while it is on gets only a draft.
- **Uploads that save but never answer are not our code (2026-11-04, ~18:12-18:30 UTC).** Every
  Storage POST and DELETE wrote the object in under a second, then hung to a 504 at 60s
  (`ABORTED RES`), across buckets, protocols and the service key, while reads stayed fast and
  Supabase's status page stayed green. The storage logs showed `[Queue Sender]` statement
  timeouts. If it recurs, check `storage_logs` for that line first. It cleared without any change
  on our side, and the cause is unconfirmed.
- **The studio canvas releases replaced artwork** (`showImageUrl`), never the still stashed
  for animation mode; and a 2D animation build mirrors the design into StudioContext once,
  not per frame (measured 20 preview renders -> 1).

### The store can close itself, and Buy Now tests Storage first (2026-11-11)
Aaron, with ads running: "if things start to degrade... is there a way to shut off the store".
Checkout now has TWO switches, either of which closes it (`_shared/storeStatus.ts`):
`STORE_ENABLED` (the secret, manual, unchanged) and the one-row table `public.store_state`
(migration 0024, service role only), which `order-watchdog` can close on its own. Both
`create-checkout-session` and `printful-catalog`'s `storeEnabled` read both (`isStoreOpen`).
- **Closed for ORDERS (`closed_by 'orders'`, watchdog step 4):** two or more orders paid in the last
  two hours that are `failed` or still not at Printful 15 minutes after payment. One order in
  trouble is that order's problem and only gets its own email. Emails once. **Never reopens by
  itself**: `update public.store_state set enabled = true, reason = null, closed_by = null,
  changed_at = now();` -- `changed_at` matters, since only trouble SINCE the last change counts, or
  the orders that closed it would close it again on reopening.
- **Closed for STORAGE (`closed_by 'storage'`, step 5):** `_shared/storageProbe.ts` uploads a 1x1
  PNG to `design-mockups/_health/` and reads it back by its public URL. Written for the 2026-11-04
  hang (uploads saved, then never answered for 60s). Two failures running close checkout; two
  passes running reopen it and email again -- only a close this step made, never an 'orders' one.
- **Every Buy Now runs the same test** (6s limit), started early and awaited just before the Stripe
  link is returned, so it adds no wait; a failure cancels the pending row and answers 503 with
  "We can't take orders right now. Nothing was charged." (in `errorMessage.js`'s PASSTHROUGH).
  This is what covers the minutes before the watchdog closes the store, and buying without a mockup.
- `STORE_BREAKER=false` (a function secret) turns off steps 4 and 5 and the Buy Now test.
- **Test the alert email** with a watchdog call carrying `{"testAlert": true}`: it sends one email
  and does nothing else. Send it from the SQL editor so the key comes from Vault (the exact
  statement is in order-watchdog's handler). First sent 2026-11-11: SMTP accepted it.
- Everything FAILS OPEN on an unreadable `store_state` (it must never be what closes a healthy
  store; if the database is really down, checkout cannot write its pending order anyway).
- **Not detected:** Printful alone being unable to fetch from Supabase (shows up as failing orders,
  i.e. step 4), and render-service (testing it would wake Fly every five minutes; also step 4).
  A customer already on Stripe's page when the store closes can still pay.
- Same change: every Printful call is time-limited (checkout 12s, catalog 15s, order submit 30s);
  `process-order` saves each print file's URL as it lands, so a run cut off mid-render keeps its
  progress; a confirm whose answer was lost is checked against Printful's own order status before
  the order is called failed (`CONFIRMED_STATUSES`, not yet seen against a real lost reply).
- Verified with a Deno harness (session scratchpad, like render-after-payment's: the real watchdog
  and process-order against in-memory PostgREST/Storage/Stripe/Printful, 25 cases; the two
  process-order fixes fail on the previous commit), the real probe against live Storage, a live
  flip of `store_state` read back through `printful-catalog`, and a real Buy Now on the live site
  to the Stripe redirect. Deno is not installed here: `npx -y deno` works.
- Render capacity: FOUR Fly machines since 2026-11-11 (`flyctl scale count 4`, was two), one file
  at a time each, all stopped when idle. "Confirm ALL machines took the release" after a
  `flyctl deploy` now means four.

### The hero's scroll cue (`components/home/ScrollCue.jsx`, 2026-11-14, restyled 2026-11-16)
A chevron at the foot of the homepage hero that hops, squashes on landing and drops a fading
spectrum-coloured echo of itself (the `.cf-spectrum-line` stops), on a 2.6s loop that rests more
than half the time. It replaced Aaron's 11-14 pick ("Scroll" over a hairline with a light running
down it, from https://claude.ai/artifact/393hLKbHmoT72BvXXzPNVu), which he later found "a bit
aggressive". Arrives last in the hero's entrance (`HERO_REVEAL.cue`), fades WITH the scroll (a scroll timeline,
`animation-range: 0 25vh`, on the mark; a scroll handler where there is none) rather than on a
trigger -- a timed fade, a timed drop and a screen-fixed drop were all rejected (Aaron, 2026-11-16)
-- staying in the hero, and a tap glides to #about (`scroll_cue_click`). It sits
`100lvh - 100svh` above the section's bottom so Safari's toolbar never hides it, and MEASURES
before showing: full, then smaller, then hidden, so it never overlaps the controls. Being only
~40px tall it now fits in full down to 320x568. **A hero headline was built and removed the same day** (Aaron:
"I really don't like the text there at all"): the plain words, then three livelier letter
entrances (pop, paint, glitch), all rejected as not fitting the site. Don't re-propose words on
the hero.
**Save is a bookmark icon beside Generate, and "Print it" holds its row (2026-11-15, option A of
four Aaron compared on the real hero: https://claude.ai/artifact/8e3P7TyHS4Vh6aDbbVyYGp).** Print
it goes to /shop, NOT a product: a first version linked the tee with a "Wear it" label, and Aaron
rejected it because it says the tee is all there is to buy. The tee icon stayed (his call). Every product page opens
on the current design via StudioContext. Tracked as `shop_click` `{ from: 'hero_print' }`. It is
`.button-small` for the glass and the iOS backdrop
refresh, but excluded from changeGradient's palette border (`.button-wear`), so it never reads as a
second Save. The hero keeps its height at every width, so the Scroll cue's measuring is unchanged.
New beat `HERO_REVEAL.wear`; the studio link and cue moved later by 130ms.

### Anonymous visit events (`lib/track.js`, `public.events`, 0025; 2026-11-14)
Aaron's first Instagram ads: 40 Shop Now clicks, no sale. The logs could only show that every
visitor reached the homepage and none opened a product page, so the site now records what a
visit does. Rules worth not re-deriving:
- **Anonymous by construction**: a random id in sessionStorage (one tab), no cookie, no user
  id, no IP; `signed_in` is a yes/no. The Privacy page describes exactly this, so a new field or
  a longer-lived id needs a matching Privacy edit and a new date.
- **Clients may only INSERT** (column grants, `return=minimal`); reads are service role only.
  Names are a fixed list in the table's check constraint, so a new event needs a migration first,
  or every insert of it fails with 400 (silently, by design).
- **Plain `fetch` with `keepalive`**, not supabase-js, so `checkout_redirect` survives the
  hand-off to Stripe.
- **Off on localhost and under `navigator.webdriver`**, so dev and the Playwright checks never
  land in the table; `?track=1` forces it on for the tab. Test rows carry
  `utm_source=selftest`: exclude `source = 'selftest'` when reporting.
- Events: page_view (first carries `landing`, `campaign`, `ad` from utm tags), home_section
  (about/gallery/shop/footer, by a scroll check because the gallery swaps its `<section>`),
  generate / save_click (`surface`), shop_click (hero shirt), product_view, mockup_click,
  mockup_ready / mockup_failed (`seconds`), buy_click (`needs_signin` from "Sign in to buy"),
  checkout_redirect, signup_submit / signin_submit (`result`), google_click (`webview`),
  hero_shown (`ms` from page load to the first artwork, `visible_ms` of it on screen; 0026), leave
  (each time the page goes off screen AFTER having been seen: `seconds` since load,
  `visible_seconds`, `n`; read a visit's largest `visible_seconds`; 0026), scroll_cue_click.
  The load's first page_view also carries `visible_at_load` (and `prerendered` when true).
  **Why (2026-12-05):** `leave` used to fire once, on the first hide, and the first ad run read as
  "everyone left in ~2s". It was mostly Instagram's in-app browser hiding pages that were still
  open: 7 of 47 visits showed the artwork 9-35s AFTER their "leave", and two pairs of loads began
  within half a second of each other. Events before this date cannot tell a hide from a leave.
  Purchases are in `orders` already.
- Deleted after 180 days (cron `delete-old-events`).

### The deploy is gated, and the gates are cheap on purpose (2026-09-17)

```
npm run typecheck   # tsc --checkJs over the existing .js/.jsx -- NO TypeScript migration
npm run lint        # eslint, two rules that each map to a real outage
npm run check       # both of the above plus the two secret-free static checks
```

`.github/workflows/deploy.yml` runs typecheck, lint, `check-reexport-bindings` and
`check-render-density` **before** the build, so a push that would ship a broken site fails there
rather than at the rsync. Prompted by Aaron after the mockup-preview outage: "should we switch
to typescript at some point? ... or maybe have a full testing suite".

**The answer to both was "something cheaper", and the evidence is worth keeping.**
- **`tsc --checkJs` needs no migration** — it type-checks the existing JavaScript. Pointed at the
  broken commit it reports the outage exactly: `error TS2304: Cannot find name
  'capMockupRenderSize'` on both call sites. Getting the whole of `src/**/*.js` to **zero errors
  took one afternoon**: an ambient `types/globals.d.ts` for `window.createjs`, `vite/client` for
  `import.meta.env`, and six JSDoc annotations. Deliberately NOT strict — `noImplicitAny` and
  `strictNullChecks` are off, because the goal is undefined references, not a gradual-typing
  programme, and a gate reporting thousands of findings is one that gets ignored.
- **A full TS migration was considered and rejected.** Against the ~40 incidents in this file the
  ones a type system catches are the CHEAP ones (`alpha = rng().toFixed(2)` as a string,
  tinycolor objects reaching `addColorStop`, this re-export). The expensive ones are all
  semantic — a mockup lying about a print, a star layer drawing from the shared rng and stripping
  13 designs of their geometry, a seam not closing, a blend dimming a layer — and types are blind
  to every one. A migration also means editing byte-sensitive render code, where an accidental
  change rewrites saved artwork. Bad trade; `checkJs` gets the catchable part for a fraction of it.
- **A test suite gating deploys would NOT have caught the outage**, which is the more useful
  finding. There were already 11 check scripts and none of them exercised `capRenderStrategy`,
  because it only runs when a signed-in user clicks Generate. The gap was never "more tests of the
  expensive kind" — it was that a whole class of code only runs on click.

Four things worth not re-deriving:
(1) **`check-render-regression.mjs` is deliberately NOT gated.** It is SUPPOSED to fail when the
generator changes on purpose (it did for v14), so gating on it means either never touching the
renderer or routinely overriding the gate — which teaches people to ignore it. Manual step.
(2) **The Playwright checks are not gated either**: they need a ~300MB browser download and hit
live Supabase and Printful. They are a pre-release pass. CI sets
`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` on `npm ci` so it never pays for them.
(3) **`playwright` is now a real devDependency, and was not before** — four `scripts/check-*.mjs`
files imported it while nothing declared it, so they broke on any fresh `npm ci`. Found by
running one after an unrelated `npm i` pruned it. **Local runs need
`npx playwright install chromium webkit` once.**
(4) **Both rules in `eslint.config.js` map to a real outage**, and each was verified by injecting
the bug: `no-undef` for the re-export, and `react-hooks/rules-of-hooks` for a hook added below
ProductPage's early return — injecting one there reports *"React Hook \"useRef\" is called
conditionally"* and exits 1. `exhaustive-deps` is a WARNING on purpose: several effects here omit
dependencies deliberately, so failing on it would mean bad changes or a wall of suppressions.
Everything else in `js.configs.recommended` that fires widely on working code is off — this is a
gate, not a style programme, and prettier already owns formatting.
**The annotations changed no output**: `check-render-regression.mjs` passes on all 101 stored
designs with 0 changed, which is the check that matters since two of the annotated files are
generators.

### A re-export does not bind the name locally (`scripts/check-reexport-bindings.mjs`, 2026-09-17)

```
node scripts/check-reexport-bindings.mjs        # no secrets, no network, instant
```

`export { x } from './m'` forwards the binding to this module's CONSUMERS and introduces
nothing into the module's own scope. A module that re-exports a name that way and then USES it
in its own body throws `x is not defined` the moment that code path runs.

**It shipped live.** v14 moved `capMockupRenderSize` to `render/scale.js` and re-exported it
from `lib/printful.js`, which still called it twice inside `capRenderStrategy` — so every mockup
preview on the store failed with "We couldn't generate a preview right now" until it was fixed.
Checkout was untouched (it renders at true dimensions through `renderPrintFileStrategy` and
never calls that function), so nothing was mis-printed and no customer was charged wrongly.
The fix is always `import { x } from './m';` plus a separate `export { x };`.

**Why nothing caught it, which is the generalisable part:** the syntax is valid so
`npm run build` passed; `check-routes-smoke.mjs` loads pages but never clicks Generate, so the
strategy never ran; and `check-render-density.mjs` imports the function straight from `scale.js`
rather than through the module that was broken. A re-export is also invisible to the consumer
side — every OTHER file importing it from `printful.js` worked perfectly, which is why the
homepage shirt (a `capMockupRenderSize` consumer) rendered fine throughout.

**The checker passed VACUOUSLY on its first version and that is the lesson worth keeping.** It
stripped string literals before matching `from '...'`, which collapsed the module path to `''`
so the pattern matched nothing — it reported "0 re-export statements checked" and exited 0 **on
the very commit that shipped the bug**. Only running it against that commit exposed it. Now it
reports the file, line and name; verified to FAIL there and pass on the fix. Same lesson as
`checkCoverage` and `check-route-intro-once.mjs`: a check is not trustworthy until it has been
seen to fail on the defect it claims to catch, and "found nothing" is a result that has to be
distrusted before it is believed.

### A clean build is not evidence a page renders — `scripts/check-routes-smoke.mjs` (2026-09-05)

```
node scripts/check-routes-smoke.mjs        # builds, serves dist/, loads every route
```

Loads all ten routes of the **production** build in a real browser and fails on an uncaught
error, a console error, or the ErrorBoundary's own "Something went wrong" text. ~40s, needs only
`.env.local`. **Run it before pushing any component change**, alongside `npm run build`.

**It exists because a green build shipped a page that could not render at all** (Aaron: "I'm
getting the something went wrong error when viewing products... maybe we need to make sure
nothing is broken rather than just seeing a build go through without error"). A `useRef` was
added below ProductPage's `if (loading)` early return, so the loading render ran fewer hooks than
the loaded one — React error #310 on the second render of **every** product page, with zero build
output. That is the recurring shape here: route-level faults that only exist while a component
RUNS (a hook after an early return, a null deref during a loading phase, a renamed prop), all
visible within a second of loading the page and none of them visible to a bundler.
Four things worth not re-deriving:
(1) **The rule the bug broke, stated plainly: ProductPage has early returns at `if (loading)` /
`if (error)`, so EVERY hook must be declared above them.** The file is ~2300 lines and the busy-
scrim state sits a thousand lines below its own hooks, which is exactly how the two got separated.
(2) **It runs the production build, not the dev server**, because dev's StrictMode double-mounts
components — a second mount can paper over an ordering fault, and it invents warnings no visitor
sees.
(3) **Network failures are reported but never fail the run.** These routes call live Supabase and
Printful, so a flaky remote would otherwise make the check untrustworthy noise. Rendering
essentially nothing DOES fail, whatever the console says.
(4) **Third-party console noise is ignored by the FRAME it was logged in (`IGNORED_FRAME`),
never by its text** (2026-10-21; it was a text pattern before). The only entry is Cloudflare
Turnstile's challenge frame on /account, which logs by design: an invisible
`font-size:0;color:transparent` line, and since October 2026 a `fetch('data:,')` probe that the
frame's OWN Content Security Policy blocks. That made /account fail on master and every commit
until the filter moved to the frame. It is Cloudflare's policy on their iframe — chromaforge.app
sends only `upgrade-insecure-requests` — and the widget works: a headless browser is shown the
"Verify you are human" checkbox, as `interaction-only` intends for an automated visitor. Keyed
on the frame, an error from our own code cannot be waved through; verified by planting a
`console.error` in AccountPage, which still fails the route.
**Verified to FAIL before being trusted**: with the hook put back below the early return it
reports all three product routes red with React #310 and the boundary text, and 10/10 clean with
it fixed.
It does NOT cover anything behind sign-in, and never generates a mockup or touches checkout.

### Leaks have no symptom until a phone runs out of memory — `scripts/check-leaks.mjs` (2026-09-26)

```
node scripts/check-leaks.mjs        # builds, serves dist/, ~2 min, needs a GPU, no secrets
```

Repeats what a visitor repeats (homepage Generate x6, home -> shop -> product -> home x3, 3D
Generate x8 and an export in the studio) and fails if anything GROWS: window/document listeners
added by the app's own scripts, live WebGL contexts (made minus `webglcontextlost`), or idle
`requestAnimationFrame` callbacks. Also fails if an export cannot recover from an encoder
failure. **Fails 7/10 on `60e6949` and passes 10/10 on the fix.** Run it after touching anything
that creates a renderer, a canvas pipeline, a frame loop or a window listener. Not gated in CI —
it needs WebGL and WebCodecs, same as the other Playwright checks.

It came out of a sweep for bugs that only show on a device, after a sequence of actions, or not
at all. Four were confirmed and fixed, none visible to the build, the route smoke check or a
desktop by eye:
- **EaselJS leaked every geometry render.** `new createjs.Stage(canvas)` registers window
  mouseup/mousemove listeners that hold the stage, so each render with a geometry layer (canvas,
  full display list) lived for the whole visit, and every mousemove ran through all of them:
  +7 listeners per homepage Generate, one mousemove 0.06 -> 0.28ms over ten Generates, unbounded.
  `GeometricShape` now calls `stage.enableDOMEvents(false)`. A no-op on render-service (its shim
  already made those adds no-ops); Node output byte-identical, so no redeploy was needed. **The
  check pins the geometry layer on through the stored studio prefs** — this leak only exists for
  a design that has one, so an unpinned run passes by luck one time in ten.
- **The studio's 3D preview and the 3D export never force-lost their WebGL contexts.**
  `dispose()` alone leaves a context alive until GC, and forced GC freed none of them: 20 3D
  Generates left 16 live (Chrome's cap, with it evicting the oldest). The preview rebuilds on
  every design change, including live slider and palette edits in 3D. **Rule: every
  `WebGLRenderer` teardown is `dispose()` + `forceContextLoss()`**, as TshirtPreview already did.
- **An encoder failure left the studio stuck on "Exporting..." until a reload.** The encoder's
  `error` callback only logs, so the next `encode()` threw out of `exportAnimationVideo` as an
  unhandled rejection. Everything the export acquires now registers a release that a `finally`
  runs however it ends, and frames close even when `encode()` throws.
- **The two About canvases kept a frame loop running off screen**, skipping only the draw. They
  now stop until visible: idle callbacks on the homepage went 185 -> 64/s.
**The remaining 64/s on every route is GSAP ScrollTrigger's own** (`_rafBugFix`, an empty
callback it runs for the whole session once registered, plus a 250ms poll). Library code, left
alone; it is why the check's ceiling is 70.
Checked and NOT a bug, so not worth re-deriving: nothing replays late after a Generate from the
footer, the mobile menu or the hero (each compared against the same moves with no Generate);
navigation leaks nothing else (GSAP tweens flat at 41); the header/mini-generator scroll
listeners only flip state at a threshold; `antialias: true` stays on both 3D renderers because
they draw straight to the canvas. **The homepage reveal scrub stays on GSAP**: Aaron compared it
on his iPhone against the reveal off, fade-only, and a CSS view-timeline port, and saw no
difference, unlike the parallax (fixed 2026-09-25). A CSS port would also lose `scrub: 2`'s
catch-up, which is what makes the reveal perceptible — don't propose it without a new symptom.

### The Generate button's label scrambles (`components/ui/ScrambleText.jsx`, 2026-11-18)
Generate <-> Generating, both studio and hero buttons: only the characters that differ at the same
position (or are new) scramble, landing left to right within ~200ms (`RESOLVE_MS`, `LEAD_MS`).
A change touching only digits (the 2D "Generating 3 / 20" counter) is applied instantly, the
TerminalText rule. No animation on mount or under reduced motion; screen readers get the real text.

### The mockup-wait narration retypes itself (`TerminalText`, 2026-08-16)
`components/ui/TerminalText.jsx` replaced a GSAP `TextPlugin` tween on ProductPage's two
narration lines (the mockup scrim and BuyNowModal's checkout wait). Aaron's report: going from
one line to two "pops into place". Two real causes, and the second is a bug the old comment
block in ProductPage described while getting its own conclusion wrong:
- **The wrap moved mid-tween.** TextPlugin typed the whole string in one flow, so the
  line-count change landed wherever the typing happened to cross the wrap boundary and snapped
  the loader above and the `Ns elapsed` counter below with it.
- **The orphan guard never survived the tween.** TextPlugin normalizes U+00A0 away while
  typing; the old code knew this and re-slammed the glued string in `onComplete`, which
  re-wrapped the line *after* the motion had settled — the visible pop, reintroduced by the fix
  for it.
Now: each cell runs old char -> `_` -> blank -> block -> new char, staggered so a ragged head
sweeps the line, as **two passes** (erase in the OLD string's grid, then print in the new one).
Five things worth not re-deriving:
1. **Monospace is load-bearing, not a style choice.** Every phase must occupy exactly the width
   of the character it replaces. In proportional type that needs a measured, locked cell per
   character — the frozen-line-box fragility that got the SplitText reveal removed. Callers must
   keep `font-mono` on the element.
2. **Two passes exist so the wrap can only change while the line is blank.** Verified: the wrap
   changes on a frame with **0 visible glyphs**, and the counter below holds Y=331 across all
   338 frames of a transition. A single-pass morph was built first and rejected from its own
   captured frames — it must index the old string into the NEW string's grid, which punctures
   the old text wherever the new string has a space and re-wraps it on frame 1, reading as
   garbled fragments rather than a line being cleared.
3. **The block is a CSS background, not a U+2588 glyph** — a real block char can fall out of the
   monospace stack into a fallback face with a different advance width, reflowing the line on
   every frame the head touches a cell. Same browsers-are-lenient class as
   `GenerateLargeRadialField`'s alpha-as-a-string.
4. **The head reads as a RUN of blocks (per-word), not a single block (per-character), and that
   is accepted** (Aaron, 2026-08-16, having compared it against the CLI animation it came from).
   It is not a separate design choice — run length is block-phase duration / head speed, and the
   sweep's total travel is fixed, so it falls out of string length: a 67-cell sentence advances
   one cell per 7.9ms with each block lit 65ms (~8 lit at once), while the same constants on a
   9-letter word give exactly one. Forcing per-character on sentence-length copy is bounded by
   the display, not taste — a block needs ~3 frames to register, so the sweep would run **~3.3s**
   per line change (4x today, worse at 30fps), and the fast alternative shows each block for one
   frame, i.e. a flicker. Don't "fix" this without redoing that arithmetic.
5. **The reserved height is responsive because the worst case is** (`min-h-12 sm:min-h-8`).
   Measured through the real component: the narration box is **292px** at a 390px viewport,
   where one `STATUS_TIMELINE` line needs three rows; from `sm` up it is capped at `max-w-xs`
   (320px) and two always suffice. Don't "simplify" it to one value.
6. **A counter is never animated; a SENTENCE always is** (settled 2026-09-05, Aaron: "can any
   text that changes be animated like the message field"). The `queued` line and both `Ns
   elapsed` readouts and BuyNowModal's `print file N of M` stay static, because `useMockup`
   ticks them roughly once a second and a ~1.1s sweep would never settle — the number the
   customer wants would spend its life as an underscore. The scrim's **phase label**
   (`STATUS_LABEL`, rendering → creating → polling) now retypes, since it is the other
   changing sentence in that column and having one line sweep while its neighbour hard-cut was
   the remaining inconsistency. It cost the label its proportional face — cells only hold their
   width in a monospace one — measured at **177.2px** for the longest label, fitting the scrim's
   available width at every viewport down to 320px.
7. **A change arriving mid-sweep is QUEUED, coalescing to the latest string** (same date).
   Interrupting has to rebuild the grid from the outgoing string, which snaps a half-erased line
   back to its full text for a frame — and the phase label, which can go creating → polling
   inside a second, is exactly what would do it. Verified in a real browser on a 300ms-apart
   burst: it settles on the last string, and both strings are shown whole. Cost is at most one
   extra sweep of lag; nothing in the app changes a narration string fast enough to queue more
   than one.
Frames + measurements: https://claude.ai/code/artifact/73cfce43-9e68-4131-86cf-84d29551ec6a

**The scrim freezes what it SAYS at completion, not just which mode it is in** (2026-09-05,
Aaron: the transition to the images "feels a bit odd"). `scrimModeRef` already froze the mode so
the loader would fade out intact under the arriving mockup — but every string inside it kept
reading live state that had already moved on, for the 300ms fade plus however long the hero
image preloads. At the instant `status` hits `completed`: `STATUS_LABEL` has no `completed` key
so the bold phase line went **blank**; `useMockup` resets `elapsedSeconds` to 0 the moment the
run stops being busy so the counter snapped **"17s elapsed" → "0s elapsed"**; and
`statusNarration(0)` resolves to the FIRST threshold, whose line is already in the picks map —
so the narration **rewound to "Initiating mockup sequence." and TerminalText started a full
~1.1s retype underneath the fade**. One `busyViewRef` snapshot (label, narration, elapsed,
queued) now freezes alongside the mode, so the scrim leaves exactly as it stood.

**`STATUS_TIMELINE`'s thresholds are tuned to the v1 mockup API and were retuned for it**
(2026-09-05): a typical run is **14–18s**, not the 30–90s the v2 beta took, so the original
0/6/14/22/32/45… spacing meant most customers saw three lines and the run ended mid-sentence
about transmitting files — the report never reached the part where it assembles a preview. Now
0/5/10/15/21/28 puts all six "the machine is working" beats inside ~30s, and the
composure-thinning lines start at **38s**, which is over twice the average where the old 60s was
merely average. Line CONTENT is unchanged; if the API's speed moves again, move the numbers.

### `user === null` is two different facts, and the UI used to assert the wrong one (2026-08-27)
Aaron caught the account icon showing the signed-out state and no avatar while he was signed in.
Not localhost weirdness — a real bug, and the mechanism generalises: **`user` starts null in
`AuthContext` and stays null until Supabase's first auth event, so it means "signed out" and
"not answered yet" at once.** Any surface rendering a signed-out state off `user` alone is
asserting a fact it does not have.
It is not merely a first-paint race. A returning visitor's access token has expired, so
supabase-js must make a **network round trip** to `/auth/v1/token` before it knows anything —
**measured at 779ms against live Supabase.** With the refresh stubbed at 700ms on a warm dev
server the header rendered `Sign in` for **204ms** before correcting to `Account`; the flash is
refresh latency minus paint latency, so it grows with a slower connection.
Fixed with `authResolved` on the context (set by the first `onAuthChange` callback), consumed by
the three surfaces that were guessing: `SiteHeader` and `MobileNav` withhold the word (opacity,
not unmount — and both labels are seven characters, so nothing moves), and `ProductPage` gets a
`pending` scrim mode that renders nothing plus a neutral disabled **Buy now** rather than
`Sign in to buy` — the worst of the three, since it told a signed-in customer to sign in on the
one control the page exists for.
Four things worth not re-deriving:
(1) **`onAuthChange` never calls back at all when Supabase is unconfigured** (it returns a no-op),
so `authResolved` is set directly in that branch — otherwise every consumer waits forever for an
answer that is not coming.
(2) **`authResolved` says nothing about the PROFILE.** `avatarUrl` needs a second round trip that
cannot even start until `user` exists, so the avatar circle stays a placeholder after the label
has already resolved. That is a neutral placeholder rather than a false claim, so it was left
alone — but it is why the original report was "no avatar AND logged out".
(3) **The genuinely signed-out path is untouched and was re-verified**: header `Sign in` at
opacity 1, `Sign in to buy`, and the mockup scrim's sign-in copy all still render.
(4) **A failed refresh is a DIFFERENT thing and was deliberately not touched.** Measured: a 400
from `/auth/v1/token` makes supabase-js clear the whole session from localStorage at 914ms — you
really are signed out then, and saying so is correct. Refresh tokens rotate, so the same session
restored in two places (two ports on localhost are two origins, with two separate stores) is the
ordinary way to reach it.
Verified with a harness that stubs the refresh at a fixed delay and samples the control every
frame: header goes `(withheld)` → `Account`, buy goes `Buy now [disabled]` → `Buy now`, and
neither ever asserts a signed-out state.

### `user` is a NEW OBJECT on every tab switch -- key per-account work on `user?.id` (2026-09-27)
supabase-js re-announces the session every time the tab becomes visible (`_onVisibilityChanged`
→ `_recoverAndRefresh` → `SIGNED_IN`, with a freshly parsed copy of the same user), so `user`
changes identity on every tab switch without anything about the account changing. Three effects
were keyed on the object, and each re-ran on every switch -- measured over three switches:
AuthContext's profile fetch (3 refetches); AccountPage's data load (3 refetches each of profile,
stats and active orders, **plus 3 Printful preview calls**, and the refetched profile overwrote
any unsaved display name or username); and ArtworkPickerModal's open-reset (a customer on
Public page 2 with a design selected came back to My designs page 1 with nothing selected). All
three key on the id now; the note on `user` in AuthContext says so for the next one.
Accepted consequence: the Account page no longer refreshes order statuses when you return to
the tab. That was never designed (nothing documented it) and it cost Printful calls per switch;
any visit or reload still loads them fresh.
**The Account page also outlived the account it was loaded for**, a separate fault found the
same day. Signing out swaps the sign-in form in on the SAME instance, so the next person to sign
in on that tab inherited the last one's state. Measured with two mock accounts: the sign-in form
still held the previous email **and password** (pressing Sign in went straight back into that
account), the previous name and username sat in the profile form until the new profile landed,
and the order history -- fetched once and cached -- showed the previous account's orders even
after the new person opened that tab themselves. Now every piece of per-account state (both
forms included) returns to a fresh visit's values whenever the signed-in account changes.
Two things worth not re-deriving:
(1) **The reset runs DURING RENDER (`stateOwner`), not in an effect.** An effect runs after the
commit it follows, so the new account's first frame would still paint the old account's data.
Checked with a MutationObserver plus a per-frame check while the second account was signed in:
nothing from the first account ever appeared.
(2) **It moves no entrance animation.** Recording every `animationstart` on a cold load, a
sign-out and a form sign-in gives identical counts before and after, with no element animating
twice -- which matters on this page, whose cascade has replayed before when late state shifted
`:nth-child` (see the signed-in `check-route-intro-once.mjs` notes).

### Curated palettes replace the ADD 🌈 button (`render/palettePresets.js`, 2026-08-27)
The Color tab's second button is now a scrolling strip of named palette chips.
**`src/render/palettePresets.js` is the whole editable surface** — an array of
`{ name, colors }`; the old rainbow (`Spectrum`) and Nebula were dropped 2026-12-24, and Plasma became Nebula's four colors plus purple and orange (Aaron). A dev-only
`validatePalettePresets` warns (never throws) on the four rules a preset has to hold: at most
six colours (the swatch panel's cap, mirrored in `studioPrefs`'s `MAX_COLORS` and the
`colors.length < 6` gate on ADD COLOR — all three move together), `#rrggbb` only (studioPrefs
accepts 3/4/8-digit forms and normalises none, so writing them one way is what makes storage
round-trip exact), unique names, and at least one colour. Nothing records which preset a design
came from, so the list can change freely without touching a stored design.
Seven things worth not re-deriving:
(1) **The strip was picked over a drill-in list, a popover and a stepper**, all mocked at the
panel's real metrics first (https://claude.ai/code/artifact/457f9060-5f54-4a8e-99ce-6ed559f06f5a).
The list and popover are free at rest and the stepper is smaller still, but picking a preset and
then nudging one stop is the actual use, and only the strip keeps that on one screen.
(2) **It costs +123px of Color tab height, measured**, at every viewport (292 → 415px of content
with six swatches). It fits with room to spare down to 360px; at **320×568 the tab scrolls for
the first time**, hiding 57px — reachable, and the Video tab already scrolls on the three
smallest phones by design. If that ever needs clawing back, the label row is 32px of it.
(3) **`ScrollStrip` gained an opt-in `dragToScroll`**, default off, so the ProductPage filmstrip
is untouched. Mouse only — touch already swipes the rail natively, and claiming that gesture
would take the vertical pan that scrolls the settings panel with it (verified: a vertical drag
over the strip scrolls the panel 0 → 57px and moves the rail 0px). A press becomes a drag past
8px, and a real drag swallows the release click in the **capture** phase, which is upstream of
both the chip's own handler and React's root-level bubble dispatch — otherwise every throw of
the strip would also apply whatever palette it started on (verified: drag scrolls 126px, palette
unchanged; a plain click still applies).
(4) **Overscroll was already handled** — the rail's `overscroll-behavior-x: none` is what stops a
swipe past either end chaining out and rubber-banding the page sideways. Verified on a real touch
overswipe: `window.scrollX` stays 0.
(5) **Chips are deliberately NOT `.button-small`.** `changeGradient` recolours every
`.button-small` border from a RANDOM stop of the live palette on each build, so a chip's border
would advertise a different palette than the swatches inside it. They carry their own neutral
border, lit by the accent only on the palette you are currently on. They also reset
`mix-blend-mode` (the panel's shared `lighten` washes the label out over the near-black chip
fill) and recolour rather than lift on hover, since a chip inside a horizontally clipped rail
cannot afford ink outside its own box.
(6) **Fresh colour ids on every apply**, continuing from `nextColorId` — the same lesson the
rainbow button already carried. Reused keys mean React keeps those `ColorField` instances and
their UNCONTROLLED jscolor inputs hold their old values, so only the non-colliding slots
actually change.
(7) **The active-chip highlight lags a jscolor edit by the 350ms debounce**, because
`onColorSwatchEdit` reads the inputs back into state there rather than on every input event.
Known and left alone: it settles on its own and only drives a highlight.
**CLEAR is gone; the strip's first chip is "Auto"** (2026-10-19, Aaron: the big button felt odd
sitting between things). An empty palette is the mode where the generator picks its own colours,
i.e. one more palette, so it is a chip (`onAuto`, lit when the palette is empty, the label note
reads "Auto") rather than a destructive-looking button. Gave the Color tab back 70px: it now fits
a 390x664 phone with six colours. The Video tab's three toggles lost their prose notes to hover
hints the same day -- in this panel a note is a value readout, and a toggle is its own value.
The Video tab is now labelled **Animation** (state key still `'video'`), matching the main panel's
Image / Animation tabs. The longer label overflowed the strip at 360 (13px) and 320 (53px, past
the panel), so below 480px the tabs use `padding: 0 10px` and 1px letter-spacing: 223px wide,
fitting 320 with 17px spare in Chromium and WebKit. Desktop metrics are unchanged.
Verified live on the production build in Chromium and WebKit at 1280/390/360/320: palettes apply
and regenerate the artwork, `aria-pressed` tracks the live palette, zero console errors, zero
horizontal page overflow.

**Auto colour lands on a curated palette 15% of the time (`render/autoPalette.js`, 2026-11-16,
Aaron).** Rolled only when NEW work is made on Auto (studio Generate, the mini generators, a new
3D flight), on its own `${seed}-autopalette` stream, so nothing stored can change. The design
carries the palette's colours like any other (every surface, a save and a print agree) plus a
generation-context `autoPalette` flag, never saved with a row. The flag is what keeps it from
sticking: the swatches stay on Auto, `cf-studio:design` stays empty, the next Generate rolls
again (read colours through `chosenColors`, not `design.colors`). A slider release on the same
seed keeps what it rolled (`buildConfig`); a Recent tile keeps the flag. A "focal points" structure
for coherence-0 geometry (every chaotic triangle sharing one of 2-3 inner lattice points) was
built the same day and reverted: Aaron, "not quite doing what I'd hoped".

### A continuous control commits on release, never mid-drag (`components/ui/SettingsRange.jsx`, 2026-08-26)
Every studio setting answers a change by regenerating the current seed at full studio
resolution, so an in-progress adjustment must not reach that path. **A debounce alone does
not achieve this and never did** — the six geometry sliders were 350ms-debounced and still
fired mid-drag, because any pause longer than the window *while still dragging* schedules a
regenerate; aiming slowly at a value was therefore the case that thrashed hardest. Measured
against the previous commit: one slow drag across the coherence track (8 stops of 600ms) ran
**4 full regenerates before the pointer was ever released**; it is now **0 during, 1 after**.
- **The commit signal is the native `change` event, from a real DOM listener.** React's
  `onChange` on a range (and on a text input) is the `input` event, so there is no React prop
  for this. `SettingsRange` renders the input, reports every tick through `onDrag` and the
  release through `onCommit`. Same split, same reason, as `ColorField`'s jscolor swatch —
  which is where the pattern came from when the colour picker was fixed.
- **What waits is the expensive work, not the control's own feedback.** `onDrag` still runs,
  so the value readout and the `--range-fill` track follow the thumb (verified live: the
  readout reads 100% and the fill 44% mid-drag while zero regenerates have happened).
  `onGeometrySettingChange(patch, committed)` also CLEARS the pending timer on every
  uncommitted tick, so a regenerate queued by the previous release cannot land inside the
  next drag.
- **3D is deliberately still live**, matching `onColorSwatchEdit`'s existing split: its scenes
  rebuild instantly, and `regenerateCurrentSeed` doesn't run in animation mode at all.
- **Discrete controls commit by default** (`committed = true`), because a click has no
  mid-state — the Stars-in-front toggle, the Video tab's steppers, selects and toggles. Those
  were audited and none of them needed changing; the six range inputs are the only continuous
  controls in the app (`grep 'type="range"'` finds nothing outside DisplayCanvas).
Verified live on the production build: track click, keyboard arrow, the dual Points thumbs and
the toggle each still produce exactly one regenerate, 0 console errors at 390px.

### Studio settings are remembered in localStorage (`src/lib/studioPrefs.js`, 2026-08-22)
Two versioned keys: `cf-studio:design` (palette + geometry sliders) and `cf-studio:video`
(the Video tab -- 3D, frames, star frames, duration, speed ramp, logo, export ratio, fps).
**The SEED is deliberately not stored** -- a visit still opens on artwork nobody has
seen, it just arrives in the style the user last chose.
- **The design half is the visitor's CHOSEN settings, `StudioContext.chosenSettings`, and it
  is kept apart from the design on screen (2026-11-18, Aaron: "your chosen settings should not
  be overridden by activating an artwork. returning to generate should always go back to your
  chosen settings").** Read once, synchronously, so the session's first design is already in
  the user's settings, and only DisplayCanvas's panel writes it (`onChosenSettingsChange`; one
  effect persists it). **No load path changes it** -- a featured card, a `?id=` link, a share or
  gallery load, a Recent pick, an adopted mini-generator design -- and every Generate (studio,
  hero, `generateRandom`, a new 3D flight, new 2D frames) makes new work from it.
  It replaced `adoptDesignSettings`/`adoptDesignColors`, which copied a loaded design's settings
  into the panel and from there into storage. Found from a featured design whose rebuilt form
  carried the legacy 40% chance (`designFromRow` never stamped the user's odds), which then became
  the visitor's remembered chance.
  **The panel follows the design on screen so it can be EDITED** (same day, Aaron's go-ahead).
  When a loaded design's settings differ from the visitor's (`designPanelState`; odds never
  count, since a design has none), the palette and sliders show THAT design's, with
  `showingDesign` set: edits then reshape that design only and are never reported up, the
  Chance readout shows "—", and `designFact` (its `present`, or a legacy row's own odds) rides
  every regenerate so its coin is never re-flipped with the visitor's odds (`panelGeometry`).
  Generate puts the panel back on the visitor's settings first (`chosenPanelState`), then
  generates -- **unless the visitor has EDITED the panel since that design arrived**
  (`panelEdited`, 2026-12-12, Aaron: picked the Chromaforge palette on a loaded design, added a
  colour, hit Generate, and it went back to Auto). An edit is a choice, so the panel as edited
  becomes their settings; merely activating a design still changes nothing. "Edited" is object
  identity of `state.colors`/`state.geometrySettings` against what `designPanelState` put there,
  so `updateColors` (run on closing the panel) must not replace the array when nothing changed.
  It looked intermittent because it needs the panel to be showing a loaded design (a Recent pick,
  share link, featured card, Shuffle) with settings different from the visitor's. The Animation tab follows the same rule: a new flight or new frames are the
  visitor's work; a stashed still that was showing its own settings gets them back on return
  instead of being restyled. Verified in a browser: a share link and a featured card both show
  the design's own settings, edits leave storage untouched, Generate returns to the visitor's,
  and a slider edit after that persists. The hero has no panel and always holds the visitor's.
- **The Video tab has no such carrier** (it is playback/export state, never part of a
  design), so DisplayCanvas restores it in its constructor and mirrors it from
  `componentDidUpdate`, diffed against `DEFAULT_VIDEO_PREFS`'s own key list -- adding a field
  there is all it takes for it to be remembered.
- **Video prefs are re-clamped against the READING device's `ANIM_LIMIT`**, so a desktop's
  60 frames / 60s / 60fps lands inside a phone's caps rather than asking it to build
  something it cannot hold in memory. Star frames are re-capped at half the frame count.
- **Validation coerces nothing.** `JSON.parse` maps `null`, `''` and `[]` to a finite 0, so
  `Number(x)` would read a corrupt entry as "the minimum" instead of falling back to the
  default; the clamps require an actual number. Colours must match a strict hex form and are
  never normalised. Clamp ranges mirror the sliders exactly, so a restored value is always
  representable by the control that produced it.
- **Reset is `RESET` beside `BACK`** in the settings panel's bottom rail (a fixed row OUTSIDE
  `.settings-scroll`, so it costs no scroller height -- the scarce axis), behind
  `ConfirmDialog`. Both are `.button-small` at 48.5%, the split the Color tab's CLEAR/ADD row
  already uses, so BACK stopped being full-width with no new width rule. Two things worth not
  re-deriving: `changeGradient`'s `gsap.set` recolours every `.button-small` border from a
  RANDOM palette stop, so `.button-danger` is excluded from that selector -- tinted like the
  rest it could land on the very stop its BACK sibling got; and its hover LABEL stays white
  rather than taking the border's pink, because `.controls-inner .row button` carries
  `mix-blend-mode: lighten` and pink-on-pink made the word vanish at exactly the moment the
  pointer was on it (caught in a real render). `resetStudioSettings` clears storage AND puts
  the live state back -- clearing alone only shows up on the next load -- then lets one
  `onColorsChanged` regenerate cover both halves; it handles leaving 3D with no 2D frames
  built the way `onThreeDToggle`'s off-branch does, and RESET is disabled mid-export.

### MANDATORY before any renderer change goes live: `scripts/check-render-regression.mjs`

```
node scripts/check-render-regression.mjs --base <last-deployed-ref> [--allow-stars]
```

Exit 0 = every stored design still composes exactly as it did. **Exit 1 = the change rewrites
artwork customers have already saved, and it must not ship in that form.** Run it before a
render-service deploy, before pushing the frontend, and before a thumbnail backfill. It needs
no secrets — designs are public-readable, so the anon key in `.env.local` is enough.

**This exists because of a live incident (2026-08-02), not as a precaution.** The star field
rework raised the per-tier star counts; a star costs THREE `rng()` draws (size, x, y), so that
was **+876 draws** taken from the SHARED sequence, sitting upstream of `geometryChance` and
`overlayChance`. Of 45 real gallery designs, **13 lost their geometry layer outright** —
reported by Aaron on the live site as "the recent render change has completely destroyed the
existing artwork". It only looked survivable because 21 of the rest carry
`settings.geometry.chance = 1`, which passes regardless of the draw. Nothing in the process
caught it before it was deployed.

**Why the checks that were run did not catch it** — this is the part worth internalising,
because each of them felt like diligence at the time:
- **"Composition is identical ACROSS SIZES for a seed"** was verified and passed. It is the
  invariant this project usually worries about (mockup-equals-print) and it is *orthogonal*: a
  change can be perfectly size-invariant and still rewrite every stored design.
- **"GENERATOR_VERSION was bumped"** protects nothing at all. `generateArtwork` never branches
  on the version and nothing renders a previous one — a stored design is always regenerated by
  whatever is in the bundle.
- **Rendering fresh seeds and liking the result** proves nothing either: a fresh seed has no
  prior appearance to preserve. Every render reviewed and approved during that work was a new
  seed.
- **Comparing PNG hashes on a handful of designs** is what earlier bumps did, and it would have
  caught this — but only if the sample included designs relying on the default geometry chance.

**The rule this enforces: a change meant to affect ONE layer must not draw from the shared rng
stream at all.** Give it its own stream, `makeRng(`${seed}-<thing>`)`, exactly as
`expandMonochromePalette` (`-palette`), `generateLabelMark` (`-label`) and `GenerateStarField`
(`-stars`) already do. The shared sequence is a global resource: any draw added or removed
anywhere shifts every layer generated after it. If a change genuinely must touch the shared
stream, this check will fail, and that has to be an explicit, stated decision to rewrite
everyone's saved artwork — not a side effect noticed in production.

### The hero's dot ripple keeps one beat, and the artwork arrives on it (2026-10-01)
Aaron: "sometimes I see one ring, usually two. I just want all loading states to feel consistent."
The homepage hero's loading indicator is `DotRipple` in its continuous (`active`) mode, and its
reveal is now tied to the ripple the way the studio's is tied to its hexagon (`loaderShown`): a
Generate is always **two evenly spaced rings, then the artwork, arriving exactly where a third ring
would have started** -- the same phrase the footer and MobileNav already play over their fixed
two-beat hold. A longer wait (a slow first load) simply adds rings at the same rhythm.
Measured before, on the production build: the hero held a flat `DURATION_HOLD` AFTER its artwork
was ready, so the count drifted with render time (2 rings on desktop, 3 on most Generates on a
4x-throttled phone, 4 on its cold load); and the first two rings could bunch to **164ms** apart and
read as ONE, because the first launched on the tick after the render's long task while the second
was scheduled from the start. After: every Generate on both is exactly 2 rings, 600ms apart; the
desktop cold load is unchanged at ~1.7s, phone Generates are about the same (~1.55-1.73s -> ~1.63-1.66s,
now steady), and desktop Generates got ~0.15s slower (~1.3s -> ~1.45s click to reveal), since the
reveal now waits two full beats from the first ring rather than 1s from the artwork being ready.
Three things worth not re-deriving:
(1) **The beat is CHAINED** -- each ring is scheduled from the previous launch, never from the
start -- so a stall delays every later ring equally and cannot bunch them.
(2) **The first ring launches on the next GSAP TICK, not in the effect.** The effect runs right
after the hero's render, before GSAP's clock has caught up with that long task, and a beat
scheduled from the stale time fired ~150ms early (rings 450ms apart instead of 600).
(3) **The ripple asks, the hero answers**: `onBeat(n)` is called before each launch with the rings
launched so far; `DisplayCanvas.onHeroRippleBeat` runs the queued reveal and returns false once the
artwork is ready and `HERO_MIN_RINGS` (2) have played, ending the loading on that beat. A fallback
timer (3 beats) covers only a ripple that is not running at all.

### Mini generator (2026-09-23)
- **ONE ambient mini generator** (`components/ui/MiniGenerator.jsx`, `useDockMorph`). The floating
  widget IS the footer's docked one -- SiteFooter only renders an empty `[data-mini-dock]` slot
  (below `sm` it keeps a static inline copy). Two states, floating and docked, with a timed
  one-move morph between them; docks once the slot reaches the floating line, undocks only past
  `UNDOCK_PX` (hysteresis for short pages). **Vertical position is CSS, never script**: the panel is
  `position: sticky` at the end of a track that ends at the slot (docked: `relative`, with
  `bottom: auto`). Script positioning lagged real trackpad scroll by a frame and every hand-off
  showed it as a jump; scripted `window.scrollTo` never reproduces that, so a passing frame check
  proves nothing about it. While a page is settling (layout still moving, <= 2.5s) it never docks,
  and on first load it stays hidden until settled. Scroll-LINKED morphing was built and removed:
  unstable on short pages.
  **The track is `pointer-events: none` and the panel must say `auto` itself** -- the property
  INHERITS, so the `''` useDockMorph writes when shown fell back to the track's `none`. It shipped
  that way (2026-09-23 to 09-25): on desktop the widget was fully drawn and unclickable, and clicks
  went through to what sat behind it (on /shop, Generate opened a product page). Phones never saw it,
  since below `sm` they get the inline copy. A clean build and a green route smoke check both passed
  over it; only a real click on the widget catches this.
- **A shared Generate cycle and stepwise/queued rendering were built the same day and REVERTED the
  same day** (Aaron: "everything worked better before we messed with things today"). They were
  `utils/generationCycle.js` (every surface enters its loading state on the click and reveals
  together once every render lands), `utils/afterFeedback.js` (paint the active state before the
  work), and `render/renderQueue.js` (renders queued one at a time, a frame between layers).
  What they cost, seen on a phone: every surface held for the SLOWEST render, including ones
  hidden behind the open mobile menu, so a Generate from the menu took 3.0-3.7s on the homepage
  against 1.76s elsewhere; one-shot loading ripples ran out mid-wait; and an `instant` flag on the
  menu background silently opted it out of the cycle, leaving it unlinked. Each surface now
  reveals on its own `previewUrl`/render again, as before. Kept from that work: the docking
  widget above, `fadeArtwork` below, and the hero's continuous `DotRipple active` loop. If
  shared-reveal is ever revisited, those three costs are the brief.
- **Measure render timing on GPU raster** (`--enable-gpu --use-angle=metal`), not default headless
  SwiftShader, which hides frame waits.

### The studio panel's glass is never animated -- only refreshed (`DisplayCanvas.fadeArtwork`, 2026-09-23)
Every fade of the artwork goes through `fadeArtwork`, which rewrites the studio panel's OWN blur and
brightness every frame for the length of the fade (alternating by 0.001px so each write is a real
change), then hands back to the stylesheet. The writes exist because iOS Safari caches the backdrop
behind a `backdrop-filter` and otherwise keeps showing artwork that has already faded.
**Do not bring back the old version**, which animated the blur from 0 and brightness from 1 on every
reveal. It forced the same refresh but visibly changed the glass, and it was the cause of two
separate reports: a box flashing behind the panel during loading (blamed on the HexagonLoader for a
whole session -- its glow was reworked and the loader briefly replaced before the real cause was
confirmed by restoring it), and the artwork showing through the panel for a moment after it had
gone. The same tween had already been removed from the compact hero in July 2026 for painting "a
ghost of the removed glass". Measured after the change: the panel holds blur 4px / brightness 0.95
on every frame of a Generate, in Chromium and WebKit. iOS itself is unverified.

### The studio canvas is the one active-artwork surface with no staleness guard of its own
Every OTHER surface showing the active design is protected against a late async result —
StudioContext's render effect has a `cancelled` flag, `useCrossfadeImage` an epoch counter,
`TshirtPreview` its own `cancelled`. So those can only ever agree with each other, and when
one surface disagrees with the rest **it is almost always the canvas**, whose display is
simply whatever `DisplayCanvas.setImage` last wrote to `.image-container`.

That path had no guard at all until 2026-08-16, when Aaron caught it live with a screenshot
(hero green, shirt/About/mini/footer/nav all blue) after suspecting it once before and
assuming he'd imagined it — which is what a coin-flip race looks like from the outside.
Three things worth not re-deriving:
- **Two full-size builds could genuinely coexist.** The three `MiniGenerator` instances on the
  homepage (floating, footer, mobile nav) each change the design while the hero is mid-build,
  and their own Generate lock ends when the **480px** preview lands — long before the hero's
  2160px+ render and quality-0.98 JPEG encode finish. Nothing promises two `canvas.toBlob()`
  calls resolve in the order they were made, so the older encode landing last left the canvas
  on a different design from everything else, permanently.
- **`canvas.toBlob` returning null is real**, not defensive programming — WebKit gives up at
  these canvas sizes under memory pressure. It used to throw at `URL.createObjectURL(null)`
  straight out of a detached callback: on its own that strands the loader, but *overlapping an
  earlier build that had already cleared `isLoading`* it looks like nothing is wrong at all —
  no loader, Generate live, canvas quietly holding a design everything else has left behind.
  Same browsers-are-lenient family as `GenerateLargeRadialField`'s alpha-as-a-string.
- **`onModeToggle`'s animation→image restore is the one place `mainConfig` is set without
  going through `buildConfig`**, so it is the one place that has to call `onDesignChange` by
  hand. It didn't, and `buildAnimationFrames` calls `buildConfig` once per frame — so leaving
  animation mode left `currentDesign` on the LAST ANIMATION FRAME while the canvas showed the
  restored still. A guaranteed desync, no race required.
Now: `buildImage` stamps each build with `++this.buildToken` and `setImage` re-checks it at
entry, after the decode, and inside the delayed reveal (all three, because a
newer build can start anywhere in that span); `adoptInitialDesign` defers behind an in-flight
build instead of starting a parallel one, re-reading the newest design on each retry, the same
shape `regenerateCurrentSeed` already used for the sliders; and a null/undecodable blob fades
the previous artwork back in and re-enables the controls. **Keep both the token and the
deferral** — the token makes a race correct, the deferral makes it rare, and two simultaneous
full-size renders on a phone are exactly the memory pressure that produces the null blob.

`scripts/check-hero-build-race.mjs` forces the race deterministically (it holds `toBlob`
callbacks and picks the landing order) and is the thing to run after touching the build/paint
path. Verified to fail 4/11 checks on the pre-fix commit and pass on the fix. **Run it against
the production build** — dev StrictMode double-mounts DisplayCanvas, so two builds exist at
load for an unrelated reason and every count is meaningless.

**The waiting 3D flight never publishes itself from the Image tab** (2026-10-19, Aaron: change a
palette in Animation, go back to Image, change it again -- the artwork popped to the new palette,
then faded out under the loader and came back as a different picture, with the swatches gone).
A palette edit on the Image tab also updates the waiting flight (`syncThreeDColors`), and
componentDidUpdate published every flight change to StudioContext; the canvas then saw a design
it had not made and ADOPTED it -- a second full-size build of the flight's seed, after the
palette's own. The flight now reaches StudioContext only while it is showing, and on entering
Animation. (`adoptDesignColors`, which re-ran the swatch entrance after an adopt, is gone since
2026-11-18: no load changes the swatches any more, so nothing remounts them.)

**Adopting a design never hands a copy back** (2026-09-25, `buildAdoptedDesign`). When the canvas
builds the design StudioContext already holds -- a mini-generator Generate, any mount -- it builds
at its own size with the mirror off. It used to mirror its full-size copy back, and that copy was a
new object, so every surface rendered the identical image a second time and threw the first away:
**13 renders where 7 do** on each homepage load and each homepage mini-generator Generate, 12
where 6 do navigating to the homepage. Median click to first paint for a homepage mini Generate
went **248ms -> 160ms** (desktop, GPU raster, n=12 each, interleaved). One object is one design
everywhere, so nothing compares designs to decide whether one is new; `adoptedDesign` records which
shared object `mainConfig` was built from (every other build clears it, so it can never outlive the
design on screen), and both adoption checks test it. The two are interchangeable everywhere the app
reads them -- 5,760 checks of `isSameDesign`,
the compacted saved row and `getGenerationSettings` across palette and settings shapes, verified
to fail on planted differences -- and the one field that can differ, `geometryChance`, is carried
by the shared design as the odds the panel last published.

### Backend: Supabase, seed-first schema
- `supabase/migrations/0001_initial_schema.sql` — `profiles` (1:1 auth.users, trigger
  auto-created on signup), `designs` (`data` jsonb = `{ generatorVersion, seed, colors,
  ... }`, public-readable by default, write-owner-only via RLS), `likes` (junction,
  triggers keep `likes_count` in sync).
- `src/lib/supabase.js` / `designs.js` / `auth.js` — client + data access + email/password
  auth. The client is guarded: exports `null` and warns if env vars are missing, so the
  app doesn't crash without Supabase configured.
- **Gotcha:** the public-gallery query disambiguates the `profiles` embed with
  `profiles!designs_user_id_fkey(...)` — the `likes` junction creates a second
  designs↔profiles join path that confuses PostgREST otherwise.
- **Email/password plus Google OAuth.** Google sign-in needed a Google Cloud Console
  OAuth client (Web application type, authorized redirect URI =
  `https://fgrhbzqzadpjpbzuszpm.supabase.co/auth/v1/callback`) and the resulting Client
  ID/Secret entered in the Supabase dashboard's Authentication → Providers → Google
  config — that's all dashboard-side, no migration. `signInWithGoogle()` in `auth.js`
  reuses the same redirect-handling code already built for email confirmation links.
- Backend is live and verified against the real Supabase project (connection, RLS, the
  embed query, auth endpoint all checked). **Now wired into the UI**, all in
  `DisplayCanvas.jsx`: a Sign In/Account panel (email/password + "Continue with Google",
  with a banner handling Supabase's auth redirect — it lands back on the app with a
  token in the URL hash, which needs explicit UI feedback since `supabase-js` consumes
  it silently),
  Save now also persists to the `designs` table for signed-in users (alongside the
  existing share-link, which still works for everyone), and a Gallery panel
  (Public / My Designs tabs) that lists saved designs and reloads one onto the canvas on
  click.
- **Gallery now has thumbnails, delete, and pagination.** Saving a design regenerates it
  from its own seed/colors at 320x320 (recompose-per-ratio, same approach as the main
  renderer — not a downscaled screenshot of the full canvas) and uploads it to the
  `design-thumbnails` Supabase Storage bucket (`supabase/migrations/
  0002_design_thumbnails_storage.sql`), keyed by `${user_id}/${design_id}.jpg` so RLS can
  check ownership from the path alone — no DB column tracks "has a thumbnail"; a missing
  object just 404s client-side (`<img onError>` hides it), which is what happens for
  designs saved before this existed. My Designs has a per-row Delete (wired to the
  existing `deleteDesign`); the Public tab pages 20 at a time via `listPublicDesigns`'s
  `before` cursor with a "Load More" button.
  **Storage SELECT policies are owner-scoped as of 2026-07-17** (migration `0013`,
  advisor-driven): anonymous/other-user clients can no longer LIST files in
  `avatars`/`design-mockups`/`design-thumbnails` — public-URL serving (`getPublicUrl`
  `<img>` loads) is unaffected (public buckets bypass RLS for `/object/public/`), and
  owners still SELECT their own `${user_id}/...` paths (which the `upsert: true` upload
  paths require). Gotcha for future features: a client-side `.list()` on these buckets
  now silently returns `[]` for anything outside the signed-in user's own folder. Same
  session: migration `0012` revoked anon/authenticated EXECUTE on all RPC-exposed
  SECURITY DEFINER functions (the rate-limit pair was a real anon-key DoS vector on the
  store-wide mockup budget; only Edge Functions call them, via service role).
- **Real bug found and fixed, 2026-07-16: thumbnails/modal previews rendered sparse.**
  Direct small renders (320×320 thumbnails, the 1400×1400 gallery modal preview) hit
  `getCountScale`'s own area-based falloff — a 320×320 canvas is ~1.2% of the studio's
  reference area, so it genuinely generates a sparser composition, not just a smaller
  picture of the same one (same root cause TshirtPreview's island renders hit earlier).
  Fixed the same shape as that fix: `render/scale.js`'s new `densityFloorSize` scales a
  requested size UP to a 2000px-long-edge floor (`DISPLAY_RENDER_CAP`) before generating,
  and `StudioContext.renderDesignBlob` takes an opt-in `highDensity` flag that generates at
  the floor size and downscales into the requested canvas — a true downsample of a dense
  composition. Opt-in (not default) so the hot paths that re-render on every design change
  (mini-generator/footer/mobile-nav previews) don't pay the extra render cost; only
  thumbnail save (`StudioContext`) and `GalleryModal` opted in. `lib/printful.js`'s
  `capMockupRenderSize` (factored out of `capRenderStrategy`) does the same cap-and-scale
  math for TshirtPreview's mockup-matched island renders, which need to match a real
  Printful mockup's density exactly (not just the 2000px floor) — see that component's
  header comment. Existing Storage thumbnails (saved before this fix, sparse) were
  backfilled in place via `render-service/backfill-thumbnails.mjs` (one-off, re-runnable,
  read-only on the `designs` table — only overwrites the derived thumbnail JPEG at its
  existing Storage path); kept in the repo as a reference/re-run tool, not deleted after use.
- **Operational rule: a `GENERATOR_VERSION` bump invalidates every older design's stored
  thumbnail** (2026-07-24). Because nothing ever renders a previous generator version (see
  the renderer section), a bump silently leaves older cards showing a JPEG baked under the
  *previous* algorithm while clicking through renders the new one. Not hypothetical for
  v6→v7: that bump changed `GenerateGeometricShape`'s `keepCount` slicing for any canvas
  with `countScale < 1`, and thumbnails generate at a 2000px density floor
  (√(4Mpx/8.29Mpx) ≈ 0.69 < 1), so all 13 v6 cards genuinely mismatched their artwork.
  `backfill-thumbnails.mjs` now takes `--generator-version=N` to re-render exactly the set a
  bump invalidated instead of the whole table:
  `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node backfill-thumbnails.mjs --generator-version=6 --dry-run`
  (drop `--dry-run` to apply). The filter reads the version off the same `source` the render
  uses (an animation's FIRST FRAME — an animation row's top-level data has no
  `generatorVersion` of its own). A filter matching zero rows exits 1 rather than looking
  like a clean run. **Add this to the checklist whenever `GENERATOR_VERSION` bumps**,
  alongside the existing "redeploy render-service" step.
  **PAUSE THE STORE FOR THE WHOLE DEPLOY WINDOW — a version bump has no safe deploy order**
  (established over two live bumps on 2026-08-20, v11 and v12). The "redeploy render-service"
  note above reads as though shipping Fly first is the safe direction. It is not: the check in
  `server.js` is a strict equality, so a new Fly against an old frontend fails every Buy Now
  with a 422, and an old Fly against a new frontend fails identically. Either ordering breaks
  live checkout for however long the gap lasts — and since the frontend ships via a GitHub
  Action, that gap is minutes, not seconds. The sequence that works:
  `npx supabase secrets set STORE_ENABLED=false` (instant, no redeploy) → verify it took by
  reading `storeEnabled` off `printful-catalog` on the live site, not by trusting the CLI →
  `flyctl deploy --config render-service/fly.toml` from the repo root → **`flyctl status` to
  confirm ALL machines took the release** (a split release fails roughly half of checkouts
  intermittently) → confirm the deployed version by reading it off the machine, e.g.
  `flyctl ssh console -C "node -e \"import('/app/render-service/generated/render-lib.js')...\""`
  (hit `/warmup` first — with scale-to-zero, `ssh console` fails with "no started VMs") →
  commit and push → **poll the live site until the new bundle actually serves**, not just until
  the Action goes green → `STORE_ENABLED=true` and verify again → then the thumbnail backfill.
  Gotcha when polling: the star/render code compiles into a SHARED chunk, not `index-*.js`, so
  a poll that greps only the entry bundle waits forever while looking like the deploy is slow.
  Crawl the entry chunk's imports and grep them all for a token from the new code.
  **When to use the filter, and when NOT to (clarified at v8 → v9, 2026-07-29).** The filter is
  right when a bump only changes output for designs *saved* under particular versions. It is
  **wrong** when a bump changes output for every stored design — v9 did, since it altered the
  size formula itself and nothing ever renders a previous version. Two traps in that case:
  the filter would skip most of the table, and because the script is **read-only on the
  `designs` table** a row's stored `generatorVersion` never advances, so a filtered run
  re-selects the same subset forever and the rest stay stale indefinitely. Run it bare
  (`node backfill-thumbnails.mjs`, 37 rows at v9) whenever the change isn't version-scoped.
  Corollary: **the version column is not a record of thumbnail freshness** — after any backfill
  the JPEG is current while the stored version still reads whatever it was saved under. The
  live distribution at v9 (10 rows at v6, 26 at v7, 1 at v8) reflects save history only.
- **Gallery thumbnails legitimately look "zoomed out" next to the studio, and this is NOT a
  regression — decided 2026-07-31 (Aaron: leave as-is). Don't re-diagnose it.** Reported after
  the v9 backfill as thumbnails no longer matching a downloaded image. Two effects stack, both
  measured through the real pipeline:
  (1) **Thumbnails are SQUARE (320², generated at 2000² via the density floor) and the studio
  is 16:9.** `getElementSizeScale`'s aspect term squares how far a canvas sits from 16:9, so a
  square gets `(1/1.778)² = 0.316` — every element is sized to ~32% of its 16:9 size. Measured
  mean geometry-shape extent as a fraction of the short edge, three seeds: 72.5 / 48.6 / 30.6%
  at 16:9 against 22.9 / 15.4 / 9.7% square, a 3.16x gap; star sizes 3.15% vs 1.09%. Element
  **counts are identical** (31 shapes either way), so it is scale, not density — and it has
  been true since v3, for every thumbnail ever generated.
  (2) **v9 widened it, at square sizes only.** Replacing the chaotic floor's absolute 150px
  with a fraction of the size scale reproduces 150 exactly at the studio's 2160, but a square
  thumbnail's size scale is just 632 (2000 × 0.316), so the floor fell to 44px. Versus a v8
  bundle built from `ffe9b79^`: **−36.3 / −29.4 / −44.4% at 2000², and exactly 0.0% at
  3840×2160.** Pre-backfill cards were v6/v7 JPEGs still carrying the 150px floor, which is
  why only the thumbnail side of the comparison moved.
  **Do not "fix" this by reverting v9** — the absolute constant it removed was a real bug worth
  up to 65% on mockup-vs-print. The real fix, if it is ever wanted, is to stop previewing a
  16:9 canvas with a square image: render thumbnails at 16:9 and cover-crop into the square
  card (loses ~44% of the width), or make the cards 16:9 (touches GalleryPage, GallerySection
  and GalleryModal). Both need a backfill re-run. Note the mismatch is **desktop-only** —
  StudioPage renders 2160×2160 on mobile, where the studio and the thumbnail agree.
- **`THUMBNAIL_SIZE` is 640, raised from 320 on 2026-07-31** (`StudioContext.jsx`, mirrored in
  `backfill-thumbnails.mjs` — the two must stay in sync). 320 was an upscale on every 2x
  desktop card: measured live, cards occupy 259 CSS px on the gallery page and 227 on the
  homepage, so a retina screen asks for 518 and 454 device pixels. Mobile needed 318 against
  320 stored, which is why phones always looked right and only desktop was soft. Reported as
  "why are the thumbnails so pixelated now" right after the v9 backfill, and the "now" is the
  interesting half: the undersizing was always there, but v9's ~3x smaller elements gave the
  same raster far finer detail, and fine detail survives an upscale much worse than the large
  flat gradient shapes it used to carry. Verified against the 2000px render resampled to a real
  518px card: RMSE 8.22/7.27/5.48 → 5.42/4.73/3.67 across three seeds. Thumbnails for the whole
  table go from roughly 0.7MB to 1.7MB.
- **Black gallery thumbnails were Storage 429s plus a WebKit event gap (2026-10-19, Aaron: some
  saved designs showed black, fine after a refresh).** Storage's edge logs show 13 thumbnail
  requests answered `429 Too Many Requests` inside a ~125-request burst from his Safari: My designs
  rendered every card (~140) at once, so every thumbnail started downloading at once. Two fixes:
  (1) My designs is still ONE query but shows its cards a page (`PAGE_SIZE`) at a time, revealed
  by the public feed's scroll sentinel -- 20 requests up front instead of ~140; (2) `FadeImage`
  takes `retries` (gallery cards and the homepage gallery pass `THUMBNAIL_RETRIES`, 3, at 1.5/4/9s,
  with a `?retry=n` cache-buster). The part worth not re-deriving: **WebKit fires no `error` event
  for an image whose request had already failed before the element existed** (the cached failure of
  FadeImage's own probe and the gallery preload), so the `<img>` mounts `complete` with no pixels and
  neither a retry nor the card's fallback ever ran -- the card sat at opacity 0 over its dark
  background. Chromium fires the event. FadeImage now checks the element's own state after every
  source change. Verified with injected 429s: WebKit 2/2 runs recover every refused card (it failed
  5/5 before), Chromium recovers too.
  **The retry schedule was too short (2026-11-18).** Scrolling ~90 of his own designs fired 134
  thumbnail requests in 5s; Storage refused 26 and kept refusing for ~30s, while the 1.5/4/9s
  retries ended at ~15s and fired in lockstep, so each retry wave was refused as a burst. Now 5
  retries over ~55s, each jittered +/-40%: with every thumbnail refused for 25s, 30 of 30 cards
  recovered. And **an owner's card asks Storage (HEAD; a missing public object is 400) before
  repairing**: the 429s had it re-render and re-upload a thumbnail that was there all along.
  Present, refused or unreachable, it just re-shows the file later (up to 3 times, ~20s apart).
  **Gallery thumbnails are PACED (`utils/thumbnailQueue.js`, same day, Aaron's ask)**: a card asks
  only within 400px of the screen, then needs one of 6 concurrent slots AND a token (bucket of 16,
  refilling 10/s), and the free slot goes to the waiting card closest to the screen. Three things
  worth not re-deriving: (1) **a concurrency cap alone does nothing for a 429**, which is a RATE:
  thumbnails come off the CDN in ms, so 6 slots still turned over ~180 requests in 5s; the token
  bucket is what bounds it (now 65). (2) **Never probe the cache with `new Image()`** -- assigning
  `src` STARTS the download, so a per-card cache probe was itself the burst (all 197 requests at
  mount, the queue bypassed). A card skips the queue only if `performance.getEntriesByName` shows
  the page already fetched it (the gallery's own preload, or a card seen earlier). (3) A slot is
  held for one attempt (FadeImage's `onAttempt`), so a refused card's retries never block the queue,
  and a stall timer frees it after 15s regardless. Measured against the previous commit, both
  engines: first screen unchanged (~0.7-1.1s), peak in flight 20-37 -> 8, a fast scroll to the
  bottom and back 197 requests -> ~91, no visible card ever blank at reading-speed scroll, cards
  instant (no pulse) on returning to the page, and with every thumbnail refused for 25s all visible
  cards recover and the queue keeps moving after.
- **A missing thumbnail is retried, then repaired by its owner's browser (2026-10-28, Aaron: a
  saved 3D video showed no thumbnail "no matter how many times I refresh").** A thumbnail is made in
  the browser AFTER its row is saved, and the failure was only ever a console line, so the card
  stayed empty for good. The same render succeeded later from a script, so it was a moment in that
  browser (WebGL, a closed tab or a refused upload), not the code. Now: (1) Save retries a failed
  render+upload once after 2s (`makeThumbnail` in StudioContext); (2) a gallery card whose image
  still fails after FadeImage's retries, viewed by its OWNER, makes it again and shows it
  (`repairThumbnail`, `components/ui/GalleryThumbnail.jsx`, used by GalleryPage and the homepage
  GallerySection). Save and repair share one render (`thumbnailRender`) and one job per design per
  visit, so a card that 404s mid-upload waits for that upload; repairs run one at a time. Only the
  owner can repair, since Storage takes uploads only into the uploader's folder. Hiding
  thumbnail-less designs from other visitors was considered and declined: the browser cannot tell
  missing from a 429, and doing it properly needs a "has thumbnail" column -- revisit only if this
  recurs. `scripts/backfill-3d-thumbnails.mjs --id=<design id>` redoes one 3D row by hand.
  Verified against a mocked Supabase (dev server in Chromium, production build in WebKit): both
  an owner's missing still and 3D thumbnail are rebuilt and shown, one upload each, another
  user's is left alone.
- **Real bug found and fixed (2026-07-02), traced from a Supabase egress spike**: PostgREST
  egress was 93.6% of daily egress, and `designs` rows were up to 2.3MB each — a
  `starFieldConfig` alone can be 5MB+ (the fully resolved per-star list), and every
  `listPublicDesigns`/`listMyDesigns`/`listTopLikedDesigns` call does `select('*')`. Root
  cause: `MiniGenerator.jsx`'s Save button called `saveCurrentDesign('image', currentDesign)`
  with the **raw, uncompacted** `generateArtwork()` output — unlike DisplayCanvas's own Save
  button, which already compacted via a (now-removed) private `toCompactConfig` method
  first. Fixed by centralizing compaction inside `StudioContext.saveCurrentDesign` itself
  (new shared `src/render/compactDesign.js`, used by both `StudioContext` and
  `DisplayCanvas`) so it's applied regardless of what shape any caller passes —
  `toCompactDesign` is idempotent, so already-compact callers are unaffected. **Existing
  bloated rows were backfilled directly in the database** (all `kind = 'image'` rows
  recompacted to `{ generatorVersion, seed, colors }` — same seed/colors regenerates the
  identical artwork, so nothing changed visually): total `designs` table size went from
  ~7MB+ to ~5.2KB across 46 image rows + 1 animation row (animations were never affected --
  they only ever save through DisplayCanvas's already-correct path). Verified live: the
  gallery renders identically post-backfill, and opening a backfilled design into the
  studio regenerates the same artwork from just its seed/colors.
  **A follow-up full audit (same session) found the identical bug pattern a second time:**
  `order_items.design_data` (checkout's audit-trail copy of what was ordered) had one row at
  191KB, because checking out with "Current studio design" selected sends
  `StudioContext.currentDesign` — always the raw, uncompacted `generateArtwork()` output —
  straight through to `create-checkout-session`, which inserted it as-is.  `design_data` is
  write-only (grepped the whole frontend and every other Edge Function -- nothing ever reads
  it back), so compacting it loses nothing. Fixed with a small mirrored
  `supabase/functions/_shared/compactDesign.ts` (Edge Functions are a separate Deno runtime
  from the Vite frontend, so this couldn't literally share `src/render/compactDesign.js` --
  same fix, applied on both sides) applied right before the `order_items` insert. Backfilled
  the one bloated row the same way (191KB → 77 bytes). The audit also checked Storage
  (`design-mockups`/`design-thumbnails`/`avatars` sizes all look like legitimate real images,
  not bloat) and Supabase's own performance advisor, which flagged RLS policies
  re-evaluating `auth.<function>()` per-row on `profiles`/`designs`/`likes`/`orders`/
  `order_items`, and an unindexed FK on `likes.design_id` — real, but standard scale-related
  suggestions, nowhere near the severity of the two design-data findings above. Both fixed
  same session: `supabase/migrations/0007_rls_performance_fixes.sql` wraps every
  `auth.uid()` call in `(select auth.uid())` (lets Postgres's planner evaluate it once via
  an InitPlan instead of once per row — Supabase's own documented fix, no behavior change)
  and adds `likes_design_id_idx`. Re-ran the advisor after applying: zero performance
  warnings left. Verified live: the public gallery (which exercises the rewritten
  `designs`/`profiles` policies) still renders all 22 cards correctly with zero console
  errors.
- **Real duplicate-save bug found by manual testing (2026-07-02, unrelated to the egress
  bugs above but touching the same save path)**: save a design from the homepage hero's
  studio panel, then visit a route with the `MiniGenerator` widget (e.g. the gallery) --
  it still showed "Save" as available instead of "Saved," and clicking it inserted a
  duplicate row. Root cause: `StudioContext`'s `isCurrentDesignSaved` was **reference**
  equality (`savedDesign === currentDesign`). That only ever held for `MiniGenerator`'s own
  save (it passes `currentDesign` straight through, same object) -- `DisplayCanvas`'s Save
  button always builds a fresh object via `toCompactDesign(this.mainConfig)`, never `===`
  to `currentDesign` even though it's the exact same design. Fixed by comparing the actual
  identity of a design (seed + colors) instead of object identity, via a new `isSameDesign`
  helper. Verified against real generated data (not a synthetic mock, via a temporary debug
  hook since driving a full authenticated save wasn't possible in-session): a compacted
  snapshot of the current design correctly matches itself (`true`), and a stale snapshot
  from *before* clicking Generate correctly stops matching once a genuinely new design is
  generated (`false`).
- **Printful's own order preview on the account page's Active orders** (2026-08-11, built,
  NOT yet deployed — `printful-order-preview` must be deployed before the frontend ships or
  the thumbnails simply never appear). v1 `GET /orders/{id}` returns each item's placement
  files **plus a fifth entry of `type: 'preview'`** — an 800×800 composite of the finished
  garment that Printful renders from the REAL print files. Three things worth not
  re-deriving:
  (1) **It is generated at order-CREATION time, not at fulfillment** — verified against
  canceled/never-confirmed order 169189293, which carries it. So a free draft order yields
  one, which makes it a zero-cost verification surface for any placement change (the same
  "compare against Printful's own render" technique that caught v9).
  (2) **It is not the mockup the customer approved.** `mockup_image_url` is our own capped
  render through a mockup task, restricted to the placements a Flat photo can show. On the
  mesh shorts (693) there is no Flat Back style and no style carrying a label at all, so
  this preview is the ONLY view of the ordered garment showing the back or either label.
  (3) The client sends **no order ids** — the function derives the caller's own active
  orders via the service role, so there is nothing to enumerate. `verify_jwt = true` is only
  the outer gate (the anon key passes it); the GoTrue `/auth/v1/user` check is what
  identifies the user, and it is load-bearing here since this reads order data.
  Active orders only, chained after the rows land (most account views have no active order,
  and this one leaves our infrastructure). Printful's preview is a full-body model shot, so
  the thumbnail is 64px — the garment is only ~a quarter of the frame and smaller reads as a
  blob. The thumbnail slot is **reserved before the URL exists**, predicted from
  `order.printful_order_id` (the same condition the function selects on), so the image fades
  into a held box instead of appearing and shoving the text — verified at 0.0px title shift
  across the arrival.
- **The order lists don't scroll until their rows have finished animating in** (2026-08-11,
  Aaron's call, `OrderList` in AccountPage). `fade-slide-up`'s `backwards` fill holds each row
  16px BELOW its final position for the whole length of its stagger delay, and inside an
  `overflow-y-auto` box that counts as scrollable overflow — so a list that will never need a
  scrollbar grew one anyway and then lost it (measured: exactly 16px, t=1360→2000ms on a
  3-row list; it happens at ANY row count, not just near the 32rem cap, because the container
  is content-height until then). **Absorbing it with bottom padding was tried first and is
  worse** — it fixes the short case but pushes a 5-row list past `max-h` into scrolling it
  didn't previously need. Two load-bearing details: the wait keys off the real
  `getAnimations()` rather than re-deriving the timing from delay props + `--duration-slow`,
  and it must filter out the skeleton's INFINITE `animate-pulse` or scrolling would never
  return; and it settles once and never un-settles, since clamping overflow on an
  already-scrolled list would jump the user to the top when "Load more" appends rows.
  Verified: a 3-row list is never scrollable, while 5- and 8-row lists become scrollable only
  after settling and stay that way.
- **Order history lists PAID orders only** (2026-07-25). `listMyOrderHistory` filters on
  `stripe_payment_intent_id is not null`, because `canceled` covers two unrelated things: a
  real order Printful later canceled (`printful-webhook`'s `order_canceled`), which the
  customer paid for and belongs in history — and a checkout that was started then abandoned,
  which `create-checkout-session` and the stale-pending cron (`0010`) also mark `canceled`
  and which never charged anyone. The second kind dominates the list (every closed Stripe tab
  leaves one) and listing it as "order history" is simply wrong: nothing was ordered. Live
  numbers when this was found: 22 rows in history, only 13 of them paid. The payment intent
  is the clean discriminator — `stripe-webhook` sets it only once payment completes, and an
  order whose webhook never ran stays `pending`, which the status filter already excludes.
  The list also scrolls inside its card above `lg` (`lg:max-h-[32rem]`), since at desktop
  width it sits beside a short side column and an unbounded list strands the profile/stats
  cards against a wall of orders; below `lg` it's one column and the page's own scroll is
  the natural one.
- **`fulfilled` is a real order status, added 2026-08-17 — before it, the enum only described
  how an order could end BADLY.** `orders.status` was `pending | paid | submitted | failed |
  canceled`, and `listMyActiveOrders` selects `paid`/`submitted`, so **`submitted` was terminal
  in practice**: an order Printful produced and shipped sat in the account page's Active list
  forever reading "In production". Found from two real completed orders (`c15d1c8d` /
  `169226286`, `89c38987` / `168535177`). `printful-webhook` was NOT the gap it looked like —
  it exists to reconcile Printful's state back to ours, but only ever mapped
  `order_canceled`/`order_failed`, and its own header called shipment events a not-yet-built
  feature. Four things worth not re-deriving:
  (1) **No Printful webhook re-registration was needed, and this is the useful part.** The
  existing `order_updated` subscription already delivers status `fulfilled`; the webhook had
  already verified and recorded both events into `printful_status` (2026-07-30 and 2026-08-05)
  — it just had no enum value to act on, so they fell through its "genuinely ambiguous" branch.
  **The data was already sitting in the table**, which is what the backfill in
  `0016_orders_fulfilled_status.sql` reads (driven off `printful_status`, scoped to
  `status = 'submitted'` so it can't resurrect a later-canceled row). Printful publishes no
  `order_fulfilled` event type, so this arrives by STATUS VALUE only — same as `archived`,
  which is why `TERMINAL_EVENT_STATUS` stays failure-only.
  (2) **Terminal and terminal-BAD are now separate sets** (`FAILURE_STATUSES`). The update
  block wrote `failure_reason` unconditionally and fired `sendOrderFailureAlert` for any
  terminal transition — unguarded, a successful order would be stamped "Failed via Printful"
  and page a human about a delivery that went fine.
  (3) **Migration BEFORE the function deploy.** The reverse order makes the webhook write a
  value the check constraint rejects, so every `order_updated` on a shipping order 500s and
  Printful retries it indefinitely.
  (4) `printful-order-preview`'s status filter mirrors the active list exactly — **keep those
  two filters in sync.** Labelled **"Shipped"**, not "Delivered": Printful's `fulfilled` means the
  items left the facility, which is not arrival.
  **`delivered` is the real end of the happy path (`0021`, 2026-10-24, Aaron: a shipped order had
  already moved to history while still on its way).** `fulfilled` used to go straight to
  history, i.e. the order left Active the day it shipped, exactly when its Track package link
  matters most. It now stays in Active until `order-watchdog` (step 3, every 5 minutes) sees every
  package delivered and moves it to `delivered`, with `orders.delivered_at`. Three things worth not
  re-deriving: (a) **delivery comes from Printful's v1 order** — each shipment carries
  `delivered_at` (unix seconds, null until the carrier reports it), checked against all four
  shipped orders on 2026-10-24 and identical to what v2 reports. Nothing here uses v2: it is still
  a beta (Aaron), and its shipment webhook events would also mean re-registering the webhook. (b)
  The rule lives in `_shared/printfulShipments.ts`: delivered only when every shipment not
  `canceled`/`returned` has a `delivered_at`; any unfamiliar status counts as in transit, so it
  waits rather than claims. (c) A package Printful never marks delivered stays in Active, which is
  true from the customer's side; nothing alerts on it yet.
  **The rest of the gap closed the same day (`0017`), so the enum now answers everything
  Printful can report:** `on_hold` and `refunded`. The status set is
  `pending | paid | submitted | on_hold | fulfilled | delivered | refunded | failed | canceled`,
  with **Active = `paid`/`submitted`/`on_hold`/`fulfilled`** and **History = `delivered`/
  `refunded`/`failed`/`canceled`**. Six things worth not re-deriving:
  (1) **`on_hold` is ACTIVE, not history, and it is the only reversible thing Printful
  reports.** A held order really is still in flight — it just isn't progressing —
  and `order_remove_hold` returns it to `submitted`. It is the one active status carrying the
  accent treatment, so it doesn't read like normal production. Labelled "On hold" rather than
  `failed`'s "Needs attention", because a hold is usually Printful's to clear (address or
  payment check) and not something the customer can act on.
  (2) **Hold and refund are driven off the EVENT TYPE, not the status string** — Printful
  publishes no complete status enum anywhere findable (checked; their docs don't list it), so
  `order_put_hold`/`order_put_hold_approval`/`order_remove_hold`/`order_refunded` are
  unambiguous by type and need no guessing. Every key in `PRINTFUL_STATUS_STATUS` was instead
  taken from statuses **observed in this store's own `printful_status` column** — `archived`
  (11), `fulfilled` (2), `canceled` (1), `onhold` (1). `draft`/`pending`/`inprocess`/`partial`
  are deliberately unmapped: `submitted` already means "in production", and an unmapped status
  is safe by construction (it falls through to the mirror-only branch).
  (3) **A finished order stays finished.** `printful-webhook`'s `TERMINAL_STATUSES` blocks any
  transition out of `fulfilled`/`delivered`/`refunded`/`failed`/`canceled`, so a late, retried or
  out-of-order delivery can never resurrect a dead order into someone's Active list, or cancel a
  shipped one (`fulfilled` -> `delivered` is the watchdog's move, never the webhook's). **`refunded` is exempt as a
  target** — a fulfilled order can be returned and a canceled one can still be refunded, and
  money moving is the more authoritative fact.
  (4) **`sendOrderFailureAlert` now takes an `action`**, defaulting to the submission-failure
  advice it started as (so `stripe-webhook` is unchanged and did **not** need redeploying — the
  default string is byte-identical to the text it used to hardcode). `printful-webhook` passes
  a per-status line, because the right action genuinely differs: a hold is cleared in
  Printful's dashboard, a Printful-side refund may need a *separate* Stripe refund (their
  refund does not touch the customer's payment to us), a failure may just be resubmittable.
  Alerts fire for `failed`/`canceled`/`on_hold`/`refunded` — not `fulfilled` or a lifted hold.
  (5) **`failure_reason` is still written only for `failed`/`canceled`.** It is ops-only
  (nothing in the frontend renders it) and `printful_status` already records Printful's
  vocabulary precisely, so inventing text for a hold would just go stale when the hold lifts.
  (6) **`CheckoutSuccessPage`'s `RESOLVED_STATUSES` is deliberately NOT the terminal set** —
  the trap that nearly shipped. Only `failed` gets its own screen there; anything else that
  resolves falls through to "Order confirmed — your order is on its way to production", so
  adding `canceled`/`refunded` would render a dead order as a confirmed one. It holds
  `submitted`/`fulfilled`/`failed` only; the others keep the poll-then-timeout path, which is
  vague but never false.
- **Size guide on the product page** (2026-07-25): Printful publishes a per-product size
  guide (`GET /products/{id}/sizes`), surfaced via a "Size guide" link beside the size picker
  → `components/ui/SizeGuideModal.jsx`. Reached the codebase as the honest answer to "which
  size am I" after saved default sizes were built and reverted the same day — sizing differs
  per garment, which is exactly what a per-product table addresses and a remembered
  preference cannot (see IDEAS.md).
  Things worth knowing:
  - **The two table types are not interchangeable.** `measure_yourself` is BODY measurements
    (Chest/Waist/Hips) per size — self-explanatory, and the one that actually answers the
    question; present on 11 of 18 products. `product_measure` is the garment laid flat with
    measurements labelled **A, B, C…**, which are keyed to letters on Printful's diagram —
    **the numbers are meaningless without the image**, so the diagram renders inside the
    table's section rather than as decoration, with `image_description` (which explains each
    letter) beneath it. Body measurements are sorted first.
  - **Descriptions are third-party HTML and are rendered as TEXT**, never via
    `dangerouslySetInnerHTML` — this is markup from another company on a page that also takes
    payment. `htmlToText` strips tags and decodes entities; verified across all 18 products'
    real payloads (169 text fields, re-scanned 2026-08-28) that no tag or entity survives the
    strip — the only entities present are `&nbsp;`, `&quot;`, `&rsquo;` and `&Prime;`, all four
    already in the allowlist, and the only tags are `p`/`strong`/`span`/`br`.
    That claim used to be made about tags only, and the entity half of it was false —
    `&rsquo;` and `&Prime;` weren't in the decode allowlist and rendered literally
    ("they&rsquo;re") on most products' size guides, found and fixed 2026-07-27 while adding
    the bandana. Decoding is deliberately a string allowlist + numeric escapes, NOT the usual
    innerHTML/textContent trick, which decodes everything but reintroduces exactly the
    injection surface this avoids; `&amp;` is decoded last so a literal `&amp;rsquo;` doesn't
    double-decode.
  - Sizes are ROWS, measurements COLUMNS: a product carries up to 11 sizes (hoodie 2XS–6XL)
    but at most 5 measurements, and 11 columns is unreadable on a phone.
  - Fetched **lazily on open** through `printful-catalog?id=N&sizes=1` (new param, same
    pattern as `printfiles=1`/`templates=1`), then cached — most product views never open it.
    Unit is fixed to inches upstream; cm is converted client-side rather than spending a
    second request and cache entry on the same numbers.
  - The diagram is a Printful CDN image. That's **not** new third-party exposure — the page
    already loads product photos and mockups from that same host, unlike the gallery avatar
    case where rendering a provider URL would have introduced a brand-new one.
  - **`printful-catalog` must be redeployed** for this to work.
- **Avatars are always Chromaforge-generated, never a provider's** (2026-07-25, Aaron's
  call). `handle_new_user()` used to copy `raw_user_meta_data->>'avatar_url'` into
  `profiles.avatar_url`, so every Google sign-up arrived carrying an
  `lh3.googleusercontent.com` URL. Migration `0015_never_adopt_provider_avatars.sql` stops
  that and nulls the ones already stored; `display_name` is still taken from OAuth metadata
  (a string we store, not a third-party asset every visitor's browser must fetch).
  **A profile with no avatar gets a generated one on WHICHEVER page its owner is signed in on
  (`AuthContext`), not on the Account page** (fixed 2026-09-27, Aaron: users were saving to the
  public gallery with a blank avatar). 0015 reasoned that "AccountPage generates one for any
  profile with none, so null is the route into the generated-avatar path", and that did not
  hold for new users: a Google sign-in and an email-confirmation link both redirect to the
  ORIGIN (`lib/auth.js`), so the first signed-in page is `/`, and /account is somewhere they may
  never go. Reproduced on a production build against a mock Supabase (every request intercepted
  in Playwright): a Google-style landing on `/` made **0** uploads on the old code, **1** now.
  Anyone it already happened to gets one the next time they load any page signed in; someone who
  never returns is reached by **`render-service/backfill-avatars.mjs`** (service role, from
  `render-service/`: `--dry-run` first, which writes the exact images to a gitignored preview
  folder, then `--limit=1` as a canary, then the rest; `--undo=<record>` reverses a run). It has
  no ordering requirement against the frontend deploy. It runs the app's REAL generator, bundled
  in memory by esbuild the way `build.js` does (render-lib.js is untouched), and matches Chromium
  to within 3-4/255 per channel for the same seed; the seed comes from the user id, so the dry
  run's previews are byte-for-byte what gets uploaded. It only ever writes a profile whose
  avatar_url is STILL null at the moment of writing, and verifies each result through its public
  URL. Tested end to end against a local mock of PostgREST/Storage/Auth-admin (49 checks,
  including the app racing it and failed uploads), and each safety check was seen to fail when
  broken on purpose. **Run on the real project 2026-09-27**: 2 of 4 profiles had no avatar, both
  Google sign-ups with public designs (the exact case above); a `--limit=1` canary then the rest,
  both verified on the live gallery in a browser (image loaded, not the placeholder), and a
  re-run now reports nothing to do. The two run records sit gitignored in `render-service/`.
  Three things worth not re-deriving:
  (1) **The profile effect is keyed on the user's ID, not the user object**, which is replaced
  on every tab switch (see "`user` is a NEW OBJECT on every tab switch"). On the old /account
  path, a slow first upload plus two tab switches started **3** separate avatars.
  (2) **One job per user, joined rather than repeated** (`makeAvatar`), and it is registered
  BEFORE it starts: an async function runs synchronously to its first await, so a render that
  threw there would otherwise reach `finally` before the job existed and leave the button
  disabled for the rest of the visit.
  (3) **AccountPage must never write the avatar from its own profile fetch.** That request can
  be answered from before an upload AuthContext has since finished, which would put the
  placeholder back over a real avatar. It reads `avatarBusy`/`avatarError`/`regenerateAvatar`
  from the context, so its button shows "Generating…" for the automatic job too.
  **`AuthorBadge.jsx` keeps its own
  self-hosted-origin check on top of this by design** — `avatar_url` is a free-text column
  and RLS lets a user update their own profile row, so the client must never assume the
  value came from the trigger. That check matches the project's own Storage origin with
  `startsWith`, NOT a `/avatars/` substring: a substring test would let any user point
  `avatar_url` at their own server with that path and get a tracking pixel loaded from every
  gallery visitor's browser (found by testing the predicate against a deliberate lookalike).
  Author bylines across the gallery, homepage gallery section and design modal share
  `AuthorBadge`; the artwork picker uses its `authorName` helper but deliberately shows no
  avatar (its tiles are ~70px and the byline is already hidden on phones). No new queries —
  `listPublicDesigns` already embedded `avatar_url`.
- **The avatar look, and regenerating builds it on screen (2026-10-21, Aaron's picks).**
  `AVATAR_GENERATOR_VERSION = 4`: today's gradient + pinwheel, with slice colours from a palette
  opposite the background's hue and five to eight four-point stars tinted by the background
  gradient's complement (side streams `${seed}-avatar` / `-avatar-stars`). Rejected first, from
  rendered options: a full-coherence lattice, a real studio piece, a lone star, a hexagon facet
  mark (https://claude.ai/artifact/2hEYS4gXMhupePjZ97Yjg5). Stored avatars are JPEGs, so
  existing users keep theirs unless backfilled. Three things worth not re-deriving:
  (1) **AuthContext publishes `freshAvatar` (the design) BEFORE the upload**, and
  `components/ui/AvatarBuild.jsx` plays it over the Account page's avatar from the click:
  collapse the old one (FacetSwap's facets run backwards), spark, stars, slices, glint, then the
  real render. It holds that last frame until the uploaded `<img>` is fully showing (same
  pixels, so the handover is invisible); a failed upload fades it off the untouched old avatar.
  (2) **`FadeImage` records loaded/revealed PER SOURCE.** As booleans, the first render after a
  `src` change still said `loaded` for the old image, and a new image that loaded before the
  clearing effect ran was ignored and stayed at opacity 0. The build animation made WebKit hit
  it 2 times in 3 (master 0 of 3, after the fix 5 of 5); it can hit any in-place `src` swap.
  (3) **Testing it needs a mocked Supabase** (a fake session in localStorage, every request
  answered in Playwright). In WebKit, Playwright exposes only the form fields of the multipart
  upload, not the file, so a mock cannot serve the uploaded bytes back there.
- **Gotcha:** Supabase's confirmation email links hit Supabase's own verify endpoint
  first (not the app directly), which consumes the one-time token and *then* redirects to
  the app's redirect URL with the session in the hash. If that redirect URL is unreachable
  (e.g. dev server not running yet), the token is still consumed — a retry click will
  show "invalid or expired" even though the account was already confirmed. Fixed by
  passing `emailRedirectTo: window.location.origin` in `signUpWithEmail` (`auth.js`) so
  the link targets whichever environment the user actually signed up from; both
  `localhost:5173` and `chromaforge.app` need to be in Supabase Auth → URL Configuration's
  redirect allow-list for this to work (already added).
- **CAPTCHA on the auth forms (Cloudflare Turnstile), 2026-07-10** — protects the
  Hostinger mailbox's sending reputation/quota from bot signups. Two halves that must stay
  in sync: the frontend widget (`src/components/ui/Turnstile.jsx`, mounted on
  AccountPage's sign-in/sign-up/forgot-password forms, token threaded through `auth.js` as
  `captchaToken`; renders nothing when `VITE_TURNSTILE_SITE_KEY` is unset — the key lives
  in `.env.local` and a GitHub Actions secret, baked in at build time via `deploy.yml`)
  and the enforcement toggle (Supabase Dashboard → Auth → Attack Protection, Turnstile
  provider + the Turnstile *secret* key — dashboard-only, nothing in this repo turns it
  on). Enforcement applies to ALL password-based auth calls (sign-in and recovery too, not
  just signup); Google OAuth is unaffected. Never enable the dashboard toggle unless the
  deployed build has the sitekey, or every email/password auth attempt fails; the toggle
  is also the instant rollback. Turnstile widget config (Cloudflare dashboard): hostnames
  `chromaforge.app` + `localhost` (bare hostname — the field rejects ports), Managed mode,
  pre-clearance off (site isn't proxied through Cloudflare).
  live project — `config.toml` previously had this wrong as `false`, don't trust it without
  checking the Dashboard). Confirmation/recovery/etc. emails go out via **custom SMTP
  through a dedicated Hostinger mailbox** (`no-reply@chromaforge.app`, `smtp.hostinger.com`
  port 465, auth via a Hostinger **App Password** not the mailbox login password) — needed
  because Supabase's built-in mailer caps at 2 emails/hour and only delivers to project-team
  addresses; custom SMTP raises that to a configurable 30+/hour and lifts the
  team-address-only restriction. Configured in the Dashboard's Auth → Emails → SMTP
  Settings (hosted projects only — the CLI/`config.toml`'s `[auth.email.smtp]` block is
  local-dev-only parity, same caveat as the template below). Deliberately a *separate*
  mailbox from `support@chromaforge.app` (which stays human-monitored, linked on the legal
  pages) — keeps automated/bot-prone signup traffic from risking the reputation of the
  address people expect real replies from.
- **Branded "Confirm signup" email template**, `supabase/templates/confirmation.html` —
  table-based/inline-styled HTML (with an Outlook VML button fallback) matching the site's
  actual design tokens (Exo/Quicksand, the studio-green wordmark treatment, the spectrum
  gradient bar, the exact `.cf-btn-primary` purple→magenta CTA gradient) rather than a
  generic template. `config.toml`'s `[auth.email.template.confirmation]` points at it for
  local dev; the **hosted project needs this HTML pasted directly into the Dashboard's Auth
  → Email Templates → "Confirm signup"** — the CLI does not push email templates to hosted
  projects. Live-verified 2026-07-01: real signup → real Hostinger-delivered email,
  correctly branded, working confirmation link.
- **Gotcha, fixed:** GoTrue's anti-enumeration behavior means `signUp()` returns the same
  shape (`session: null`) whether it's a genuine new signup or the email already has a
  confirmed account — without handling this, a returning user hitting "Create account" was
  told to check an inbox that would never receive anything. `signUpWithEmail` (`auth.js`)
  now detects this via `user.identities.length === 0` (confirmed live: this is `[]` for an
  existing account, populated for a real new signup) and returns `alreadyRegistered: true`;
  `AccountPage.jsx` switches to sign-in mode and shows "An account with this email already
  exists. Sign in instead." instead of the misleading confirmation message.

### Merch pipeline: Printful catalog → mockup preview → Stripe checkout → real order
- `src/lib/printful.js` — catalog browsing (`listCatalogProducts`/`getCatalogProduct`/
  `getPrintfileSpecs`) via the `printful-catalog` edge function (read-only, Printful's v1
  API), plus `PRODUCT_MOCKUP_CONFIG` — a hand-verified, per-product map of
  placements/technique/required options for all 18 configured products (every entry confirmed
  against a real mockup task; see the file's header comments for product-specific quirks
  like the track jacket's `details`+sleeves combo failing outright). `resolvePlacementEntries`
  + `renderAndUploadPrintFiles` are shared between mockup previews and real checkout: mockup
  previews filter to only the placements visible in the requested camera-angle photo
  (`cfg.placements`); a real **order** needs every placement regardless of visibility
  (left-out placements render as blank fabric on the actual garment) — checkout calls
  `resolvePlacementEntries` with no filter.
  - **Pocket continuity, 2026-07-04**: on cut-sew products with a visible front pocket
    (hoodie 388, zip hoodie 717), the `pocket` placement no longer gets its own
    independently-generated composition — by default that produced a small, oddly-scaled
    "echo" of the whole front design crammed onto the pocket (confirmed bad via real
    mockups), since the generator is ratio-aware and a pocket's own printfile is a
    different aspect ratio than the front's. Fixed via a `pocketCrop` config per product
    (in `PRODUCT_MOCKUP_CONFIG`): `renderAndUploadPrintFiles` generates the FRONT
    composition once, then composites one or more `{ src, dest }` fraction-rects
    (`drawRegionsComposite`/`drawRegion`, mirrored byte-for-byte between
    `lib/printful.js` for mockups and `render-service/render.js` for real print files) so
    the pocket becomes a literal crop of the front instead of an unrelated render.
    **Hard-won lesson, confirmed across ~8 real-mockup iterations**: a `dest` smaller than
    the full output canvas is fragile — any area outside it falls back to a differently-
    scaled cover-fit of the whole front, and the boundary between the two reads as a
    visible seam/doubled content the moment the real garment's visible-crop assumption is
    even slightly off (it was, twice — a hand-measured "safe area" from Printful's CAD
    sewing templates, and separately a scale inferred from a labeled calibration-grid
    upload, both produced this exact defect). The only structure that's been defect-free
    is `dest` filling **100%** of the canvas (`{x:0,y:0,w:1,h:1}`) — whatever the garment's
    own real crop discards is simply invisible, same as for any upload; only the `src`
    window (with zero overhang, so no edge-clamp-stretch artifacts either — see below)
    needs tuning, and only visually, from real mockups.
    **Solved 2026-08-22, then DELIBERATELY NOT ADOPTED — read this before "fixing" it.** Aaron
    asked for a recalibration because the pouch didn't line up; true registration is
    `{ x: -0.0668, y: 0.118, w: 1.1381, h: 1.1381 }`, it was measured and confirmed on real
    mockups, it shipped, and he rejected it on sight: **"the before looked better"**. The
    configured window stays the ~10% tighter one.
    **Why the correct answer looks worse, which is the part worth keeping:** perfect continuity
    makes the pouch VANISH. With the body's artwork running straight through it the panel stops
    reading as a design element at all, and the lower third of the garment reads busier because
    whatever wedges sit behind the pouch now intrude into it. The tighter window magnifies the
    pouch's content about a point near its top edge, so the pouch keeps its own focal colour and
    its own shape — accidental in origin, better looking in practice. That makes the shipped
    value a TASTE choice sitting on a solved measurement, not an unsolved approximation.
    **CLOSED — the obvious refinement was built, compared and rejected too.** Expressed as a
    transform of the registered window, the shipped value is a **~1.10x magnification** of the
    pouch's content anchored 0.59in above the pouch's centre; the centred versions (1.10x
    `{-0.0150, 0.1697, 1.0346}` and 1.20x `{0.0281, 0.2128, 0.9484}`) were generated as real
    Printful mockups across three designs and Aaron still preferred what was already there.
    So the pouch's magnification is a KNOB, registration is its zero point, and any future change
    here is a request for a different look rather than a correction.
    **Method note worth keeping, because it wasted a round trip:** a flat-lay preview was built to
    compare options without spending mockup tasks, and it was **circular** — it positioned the
    pouch on the body using the very 297px offset under test, so it showed the registered option
    as perfectly aligned by construction. Aaron caught it. The instrument that actually works is a
    real mockup carrying a coordinate-encoding grid, because Printful places the pouch from its
    own manufacturing geometry; a free draft order's preview (rendered from the real print files
    by a different renderer) is the independent second opinion if one is ever wanted.
    Four things worth not re-deriving from the solve:
    (1) **The front torso template dashes the pocket NOTCH on it** — the safe-print region's
    bottom boundary dips from the side strips up into a trapezoid, and that trapezoid is the
    pouch's footprint. Least-squares fitting its diagonals against the pocket piece's own cut
    edges gives slopes agreeing to 0.6%/1.4% and top-corner widths of 830.8 vs 839.5 template
    px, i.e. **the two templates are drawn at the same scale** and the mapping is a pure 297px
    translation.
    (2) **The file-to-file scale is then just the ratio of the two print areas** (3000/2636 =
    1.1381), because both placements cover-fit the SAME printfile (200) onto differently-sized
    pieces. **That shortcut is only valid for a shared printfile** — on the zip hoodie it
    predicts 1.263 where the truth is ~1.01, since 506 and 507 are different files already at a
    common 150 DPI, so 1:1 pixels really are 1:1 inches there.
    (3) **A window far outside the front file is not the overhang hazard** described above: over
    the pocket PIECE it samples front-file x 0.17–0.83, y 0.52–0.85, entirely in bounds. Only
    the non-fabric parts of the pocket canvas fall outside, and those are cut away.
    (4) **Printful caches fetched files BY URL**, so re-serving different bytes at a
    previously-used Storage path silently reuses their copy — it cost one wasted calibration
    task here (the front came back as the *previous* run's pattern). Content-hash calibration
    uploads, the way `uploadMockupSourceImage` already does.
    Verified on real mockups both ways: with a labelled grid (the registered pouch's bottom row
    reads 17 against the body's 18 immediately below it, consecutive, where the shipped window
    skips a whole row) and with real artwork (shape edges cross the pouch's diagonals unbroken).
    **The zip hoodie (717) was re-measured the same day and is CORRECT as configured** — a
    mockup carrying two different labelled grids (uppercase front, lowercase pocket) makes the
    mapping readable straight off the photo and gave w 1.008 / h 0.643 against its configured
    1 / 0.625, inside the reading error of a photo of curved fabric. Its front template dashes
    no notch, so that photo is the only instrument available for it.
    **Neither needs a render-service deploy**: `pocketCrop` lives in `src/lib`, and the regions
    ride to Fly in the request body.
    **SUPERSEDED 2026-11-16 for BOTH products (Aaron: "it would be nice to get these much more
    perfectly aligned").** Both windows are now solved from the instant-mockup calibration: it
    measured, per pixel of Printful's own photos, which file and coordinate shows there, so the
    front's coordinate just outside each pouch seam and the pocket's just inside are known and
    the window is a least-squares fit of one against the other. Seam rms on the flat lays: hoodie
    82 -> 51px of 6000, zip hoodie 278 -> 115. These photos do NOT support the August template
    "registration" (rms 144, horizontally ~12% too big), nor the zip hoodie's "correct as
    configured" grid reading (its top seam was off by ~490px). The fitted scale is not uniform
    (~1.01 across, ~1.13 down on 388), and a uniform fit is measurably worse. Details in each
    product's config comment. This brings back the "pouch vanishes" look rejected in August,
    this time on purpose.
    **The instant mockups never applied `pocketCrop` (or the hat's `hatWrap`) until the same
    day**: `instantMockupStore`'s placementSources now reads both off the product config, as
    useMockup does. Until then the instant pouch showed the whole front shrunk onto it. The
    calibrate script's `verify` could not catch it, because it sends Printful and the compositor
    the same plain file, so it tests the mapping, not which file the pipeline makes.
    The hoodie (388) needed one
    `src` rect (solved from CAD template geometry, since its pocket panel and front share
    one printfile at the same aspect). The zip hoodie (717) is structurally different —
    two zip panels forming the front, a compound two-piece welt pocket on its own
    differently-aspect-ratio printfile — and needed its `src` window's vertical offset
    bisected empirically against real mockup feedback (`y=0.36`, see the 717 config
    comment for the full trail); exact per-pocket registration was attempted and abandoned
    for the same seam-defect reason above. The track jacket (801) has NO pocket-crop
    config: its `pocket` placement is the inside pocket lining, never visible in any
    mockup or on the worn garment, so there's nothing to fix. `drawRegion`'s 9-patch
    edge-clamp (stretches the source's edge pixel outward) only matters for a `src` window
    that overhangs the canvas by a few percent (388's does, by design, to reach a real
    part of the design at its exact print scale) — overhang beyond roughly 20% produces
    its own defect (visibly flat stretched color bars), so it's used sparingly.
  - **Per-placement geometry picker, 2026-07-04**: `settings.geometry.frontOnly` (a
    saved-design toggle for suppressing the geometry layer on non-front placements) was
    removed — baking that choice into the design meant it was permanent for every product
    the design was ever printed on, which didn't make sense once printing on multiple
    products became real. Replaced with a per-order choice: `ProductPage.jsx` shows a
    "Geometry placement" section (checkboxes for Front/Back/Left sleeve/Right
    sleeve/Hood, filtered per-product via `getGeometryPlacementOptions`, defaulting to
    all checked) whose selection — a plain `Set` of placement keys, never persisted —
    flows through `renderAndUploadPrintFiles`'s `geometryPlacements` param into
    `generateArtwork`'s `renderContext.includeGeometry` (renamed from the old
    `isFrontPlacement`, which is now genuinely about "does this specific render include
    geometry," not "is this the front"). `pocket` has no checkbox of its own — it always
    mirrors whatever `front` resolves to, since its content is literally cropped from the
    front's render (see pocket continuity above); this also fixed a latent bug where the
    pocket crop's source generation had `includeGeometry` hardcoded true, which would
    have silently mismatched a front rendered with geometry off. The selection is part of
    the mockup cache key (`useMockup.js`) so toggling a checkbox correctly misses a stale
    cached preview instead of silently reusing one rendered under a different selection.
    **Real bug from this, found in a live order 2026-07-29**: the checkbox list is derived
    from `cfg.placements` — the MOCKUP-visible set — and mesh shorts (693) carried
    `placements: ['front']` only because Printful published no "Flat Back" style for them under
    v2, not because there's no back panel. (That constraint is gone: 693 submits both placements
    since 2026-08-29, see the v1-migration note above. The lesson below is not — `placements` is
    still a preview-visibility list, and narrowing it again for any product would re-open exactly
    this hole.) So `back` had no checkbox, was therefore never in
    ProductPage's selection Set, and `includesGeometry` reads an absent placement as
    **geometry OFF** — every pair of shorts printed a geometry-less back (stars + gradient
    only), with no UI able to change it, and the front-only mockup could never reveal it.
    The section is also gated on `geometryOptions.length > 1`, so it was hidden entirely.
    Fixed with `geometryPlacementKeys: ['front', 'back']` on 693 — the same override the
    bucket hat (654) already needed for its unphotographable inside faces, which is the tell
    that this is a general hazard and not a one-off: **any product whose printed panels
    outnumber its previewable ones needs the override.** Audited all 15 against the live
    catalog's real `available_placements` (not assumed): **693 was the only one.** The other
    mismatches are deliberate — `744`'s `inside_pocket`, `615`'s `hood_inner`/`facing`, and
    `801`/`390`'s `details` are interior/trim surfaces where geometry-off is the intended
    rule, same as `label_panel`. (That reasoning still holds for GEOMETRY. It did not hold for
    MOCKUPS, and the two were conflated until 2026-08-29 — `details` and `label_panel` are both
    partly visible and were rendering blank; every placement is submitted for a preview now, while
    geometry stays off on all of them.) Note the joggers (784) were **never** affected despite
    being the shorts' twin in every other respect: they do list `['front', 'back']`. With
    both panels on, the shorts' front and back resolved to the same render cache key (one
    printfile, and `twoLegCanvas` products were excluded from `mirrorPlacements` at the time),
    so the back was byte-identical to the front and cost no extra render. **No longer true as
    of later the same day**: 693/784 now carry `mirrorPlacements: ['back']` and the Back panel
    toggle defaults on, so the back is a genuinely different render. Front and back only share
    one render when the customer turns that toggle off.
  - **Label placements, 2026-07-04**: Printful's catalog was audited product-by-product
    (`getPrintfileSpecs`/`getPrintfileSpecs?templates=1`, live) and turned out to expose
    *three* distinct label-type placements, not one, previously never even considered:
    `label_inside`, `label_outside`, and
    `label_panel` (hoodie/zip hoodie/sweatshirt only — confirmed via Printful's own
    mockup-generator template reference images to be the hood/neckline **interior lining**
    panel, sharing a full-size printfile with front/pocket, not a small tag despite the
    name; **and "interior" does not quite mean invisible — a 40x38 px wedge of it, 0.15% of the
    frame, shows at the zip hoodie's throat and was rendering blank white; see the measurement in
    the mockups-submit-everything bullet, and note it is far smaller than that sentence sounds**). **Coverage and sizes re-audited live 2026-07-30 against
    `mockup-generator/printfiles/{id}` for all 15 products — the earlier summary of these two
    was wrong in three ways, so trust this list, not a remembered rule:**
    `label_inside` is on **13 of 18** — absent on both t-shirts (257/261), the tote (274), the
    neck gaiter (420, which has no label placement of any kind) and
    the pillow (83), so it is NOT universal and NOT "every crewneck product". `label_outside`
    is on **5**: track jacket (801), mesh shorts (693), joggers (784), crossbody bag (744) and
    bucket hat (654) — not the "joggers/track jacket only" previously recorded here (which
    this file already contradicted itself, since the 654 draft-order note names
    `label_outside` on the hat). **Neither placement is a fixed size.** `label_inside` is
    375×150px/2.5"×1" on 8 products but 1050×600/7"×4" on the windbreaker (615) and
    450×300/3"×2" on the bucket hat; `label_outside` is 450×450/3"×3" on the jacket, shorts
    and joggers, 300×300/2"×2" on the crossbody, 450×300/3"×2" on the hat. All are 150 DPI.
    This costs nothing in code — the split-panel layout keys off the aspect ratio (≥ 1.6), not
    a hardcoded size, so the 2.5:1 and 1.75:1 tags split and the 1.5:1 and square ones don't —
    but any future change that assumes one label size would be wrong on four products.
    Real checkout already submits every placement Printful returns
    (`resolvePlacementEntries` with no filter — see above), so all three were already being
    *sent*; `label_inside`/`label_outside` just got the same shrunk full composition every
    other placement does, which for a 2.5"×1" tag reads as noise, not a mark. Fixed with a
    dedicated generator, `src/render/generateLabelMark.js` +
    `renderLabelMark.js`: reuses `Logo.jsx`'s 37-chord vectorclash line geometry and its
    exact per-line color logic from `animateLogo()` (each chord independently has a 60%
    chance to show at all; of those, ~80% render a random light greyscale value and ~20% a
    small hue-spin variant of one accent picked from the design's own palette — never one
    flat color for the whole mark) and its fixed white outer ring (never randomized, per
    `Logo.scss`), against a fixed dark background (`#181520`, the app's own
    `--color-ink-900` token — chosen because the ring is white and would vanish on
    anything light). Seeded off `${design.seed}-label`, a separate rng stream from the main
    artwork's so geometry-slider tweaks can't shift which chords survive on the label.
    **Real bug caught before shipping**: the first version centered against Logo.jsx's own
    declared SVG viewBox (`0 0 313.4 303.4`), which doesn't actually bound the geometry —
    the ring alone spans out to x=325, past the viewBox's own width — producing a visibly
    off-center mark; fixed by computing the true bounding box (ring ∪ lines) directly from
    the coordinates instead of trusting the source SVG's viewBox. Both placements are tiny
    enough (well under iOS Safari's canvas cap) to render synchronously client-side and
    upload straight to the `design-mockups` bucket, for *both* the mockup preview and real
    checkout — deliberately bypassing `render-service`/`render-print-file` entirely for
    these two placements, since the only reason that pipeline exists (mobile's canvas-area
    ceiling) doesn't apply at this size. `label_panel` is untouched by this — it keeps
    getting the real front composition (confirmed via Printful's own template reference
    images that a fully-patterned lining is legitimate, not a bug) — except its geometry
    layer is now *always* forced off (`includesGeometry` in `printful.js`), matching every
    other placement's intent-to-hold-a-simple-mark-or-plain-pattern rather than a copy of
    the front's full geometry-laden composition; previously this was already true in
    practice as an accident of `label_panel` never being one of
    `getGeometryPlacementOptions`' checkbox keys, now it's an explicit, guaranteed rule.
    **Split-panel layout for wide labels (2026-07-10, user's idea, user-approved from a
    rendered QA page)**: `label_inside`'s 2.5:1 canvas no longer holds the mark alone
    centered in a long dark field — wide placements (originally aspect ≥ 1.6,
    `LABEL_MARK_GENERATOR_VERSION = 3`; the threshold is GONE as of v5, see below) split into a square dark panel with the mark plus
    a flat fill of the design's chosen accent (the same `mainColorHex` the colored chords
    spin from, so the panels share a root color; zero new rng draws). Panel rects live in
    the generator's config (`panels.mark`/`panels.accent`) so `renderLabelMark` stays
    layout-agnostic; square `label_outside` keeps the single centered panel
    (`panels.accent = null`).
    **Split threshold removed — `LABEL_MARK_GENERATOR_VERSION = 5` (2026-07-30, Aaron's call:
    "the logo should get a proper square area and the rest is color so however that ends up
    being is fine").** The accent's share was already a smooth continuous function of the
    label's shape — `1 - 1/aspect`, i.e. 60% at 2.5:1, 43% at 1.75:1, 33% at 1.5:1 — reaching
    exactly 0 at a square on its own. `SPLIT_MIN_ASPECT = 1.6` was therefore a cliff on a
    function that needed no floor, and it zeroed the **bucket hat**'s natural 33% (its
    `label_inside` is 450×300, aspect 1.50) for no reason. Now `mark` is a square of side
    `min(width, height)` and `accent` is whatever is left; a portrait label leaves nothing
    over and correctly falls back to the single centered panel. **Exactly one label in the
    catalogue changed** — verified by PNG hash across all six real sizes, rendered through the
    real generator under `@napi-rs/canvas`.
    **Real bug caught by that hash check, worth not repeating:** the transparent branch was
    `{ ...panels, accent: null }`, which nulls the accent but keeps the *square* mark panel —
    so removing the threshold silently shrank the hat's `label_outside` mark and shoved it to
    the left edge. A transparent label now builds its own full-canvas mark panel explicitly.
    Nulling one field of a computed layout is not the same as choosing a different layout.
    **No render-service redeploy needed for label changes** — unlike every other placement,
    label marks are rendered client-side and uploaded directly (see the bypass note above), so
    `generateLabelMark` is not in the Fly bundle at all. Uploads are content-hashed, so changed
    bytes get a new URL and Printful's fetch-by-URL cache is not a hazard here.
    **The accent comes from the design's RESOLVED palette, not `design.colors` —
    `LABEL_MARK_GENERATOR_VERSION = 6` (2026-08-12, Aaron: the shorts he ordered came back with
    the same yellow tag as the video mark).** `design.colors` is a design's stored IDENTITY: it
    is EMPTY for every auto-palette design and a single entry for a monochrome one. Reading it
    directly sent the most common case straight to `DEFAULT_BASE_COLOR` (`#ccff00`, Logo.jsx's
    own fallback), so every auto-palette design printed the identical `#d1ff1a` mark — measured
    against the live table, **45 of 55 stored designs**. The same bug reached the animation's
    logo overlay, which is how it was found. Four things worth not re-deriving:
    (1) **A compact design has no `gradientBackgroundConfig`, so `resolvedPalette` alone is not
    enough** — and compact is the shape the whole merch pipeline works in.
    `resolveDesignPalette` (resolvedPalette.js) regenerates the palette from the seed. Safe
    because the resolved palette is **independent of canvas size AND renderContext**: verified
    216/216 identical across 9 sizes (320² through the 11250×4350 shorts sheet) × 8 seeds ×
    auto/user/mono, and 45/45 across includeGeometry/mirrorX/legSymmetry/geometryLayout/
    sizeFrame. It probes at 320².
    (2) **It must NOT take `resolvedPalette`'s stored-`colors` fallback** — reasoned wrong first
    and caught by measuring. That shortcut fires on a MONOCHROME design's single colour, which
    would print the tag in the base colour while the video mark (which reads a full config, and
    so gets `expandMonochromePalette`'s expansion) used a companion — breaking the invariant that
    a design's tag and its animation mark are literally the same mark. Only a real resolved
    gradient is trusted; anything else regenerates. Verified after: tag == 2D video mark, 24/24.
    (3) **Consumes the same single `rng()` draw** — `randInt` takes one regardless of the array's
    length — so which chords survive and the greyscale ink on the ~80% that aren't accented are
    byte-identical to v5 (80/80 configs across 5 real label sizes × opaque/transparent × 8
    seeds). Real user-palette designs are **fully** byte-identical; only auto-palette and
    monochrome ones move.
    (4) **Reprints of existing designs get the new colour automatically, and that is correct.**
    The mark is derived, never stored — a design row is only `{ generatorVersion, seed, colors,
    settings }`. Content-hashed uploads mean a recoloured mark lands at a new URL, so Printful's
    cache can't serve the old one, and there is no reorder path reusing
    `orders.print_file_urls` (written once per checkout, read only by `stripe-webhook` for that
    same order and by `cleanup-storage`'s keep-list).
    **The accent is the MOST SATURATED palette stop, not a random one —
    `LABEL_MARK_GENERATOR_VERSION = 7` (2026-08-13, Aaron: animations kept showing marks whose
    lines were all grey).** The cause is specific and was NOT the obvious one: `legibleAccent`
    floors lightness with a **`max`**, so it can raise a dark colour but can never bring a light
    one down — `#eeeeee` → `#f6e5e5`, `#ffffff` → `#ffffff`. So a user palette holding a
    white/near-white/grey stop had a real chance of the uniform random pick landing there, and
    the resulting accent was indistinguishable from the light greys the unaccented chords
    already carry, making the whole mark read grey. Measured on a `['#ffffff','#cccccc','#1e88e5']`
    palette: **57 of 200 seeds** produced a grey-reading accent before, **0 of 200** after.
    Three things worth not re-deriving:
    (1) **The ~80/20 grey/accent split is NOT the cause and was deliberately left alone**
    (Aaron, explicitly: the grey-by-design lines were never the complaint). Measured over 300
    auto-palette seeds, a mark carries a mean of **4.6 accented chords out of 23.5**, and 10.7%
    land at ≤2 — that is Logo.jsx's own behaviour, faithfully mirrored, and it stays.
    (2) **Auto-palette designs could never hit this.** `randomPalette` emits saturation 55–90%
    and lightness 40–65%, so every stop is vivid — measured over 300 seeds, `legibleAccent`
    never once had to rescue a pick (mean picked saturation 0.72). It reaches only USER
    palettes, and **zero of the 56 stored designs contain a grey/near-white stop**, so nothing
    saved changes appearance for this reason; it was being hit on live studio palettes.
    (3) **The deterministic pick still burns its `rng()` draw, on purpose.** That stream also
    decides which chords survive and what grey each unaccented one carries, so dropping the now-
    unused draw would restructure every existing design's mark instead of only recolouring its
    accent. Verified: mark structure identical **3200/3200** and full label configs identical
    **9600/9600** (400 seeds × auto/mono/beige/vivid palettes × opaque+transparent × 6 real label
    sizes); the accent itself changes on 60.5%.
    HSL saturation is the measure, matching `legibleAccent`'s own floors so the two cannot
    disagree about what "dull" means. **Known and accepted:** an all-grey palette ties at
    saturation 0, takes the first stop, and `legibleAccent`'s saturation floor then turns a mid
    grey into a muted red (`#888888` → `#c65353`) rather than leaving it grey — Aaron's "if the
    user chose only grey then so be it" would argue for keeping it achromatic, but it is not
    worth changing print output for a palette nothing in the table has.
    **`label_outside` picks its ink from the artwork underneath — `LABEL_MARK_GENERATOR_VERSION = 8`
    (2026-08-29, Aaron: "it would have been good to use the light variant of the logo since the label
    area is so dark"). This SUPERSEDES the 2026-08-11 "keep it as-is" closure.** That closure was
    correct on its evidence: a contrast halo and a GLOBAL luminance flip were both built and rejected
    on looks ("that looks absolutely horrible"), and Aaron himself established the blocker — nothing
    in Printful's catalog data maps `label_outside` to a location on the front sheet, so there was no
    region to sample, and inferring one from CAD templates is the guessing that produced the
    pocket-crop seam defects. **Neither of those rejected mechanisms is what shipped**, and the
    blocker moved: the calibration-mockup technique built for the leg wrap reads the mapping straight
    off a real garment.
    **The argument that settled it is Aaron's, and it is the important one: `label_inside` ALREADY
    prints the light variant.** The inside tag is white ring + light greys on its own dark panel. So
    the light ink is not a new treatment being introduced — it is the mark already approved and
    already printing, applied where it is legible. The inconsistency was in what shipped: the same
    garment carried a white-ring mark inside and a black-ring one outside, the outside one inverted
    on an assumption (light artwork underneath) that measurement says is wrong most of the time —
    **four of six real saved designs measure 0.15-0.25 luminance where the shorts' label lands**, and
    across 5 products x 12 designs the light ink is the right call on **36 of 60**.
    Six things worth not re-deriving:
    (1) **`transparent` was welded to "dark ink", and that coupling WAS the bug.** One flag meant both
    "paint no background panel" and "invert the greys, darken the ring". `lightInk` separates them.
    (2) **The patch location is MEASURED per product, never derived** (`labelOutsideRegion`). A
    lettered grid on the front plus a marker on `label_outside` gives the cell; a second mockup
    drawing hollow 1x and 2x boxes at the prediction refines position AND size.
    (3) **The SIZE has to be measured too, which was not obvious.** The naive `labelPx / frontPx`
    ratio is right on the shorts and crossbody and **1.21x out on the track jacket**, because the
    front file is cover-fitted to its print area and so is not at 1:1 scale with it. On the bucket hat
    the height is ~1.8x out, since the crown's curvature maps the sheet non-linearly.
    (4) **What is sampled is the RENDERED SHEET, not the composition** — on the two-leg products and
    the hat the sheet is a wrap, so the artwork under a point of the sheet is not the composition at
    that point. `labelBackdrop.js` applies whatever wrap the product uses, at low resolution.
    (5) **Sampling is client-side in BOTH paths, and must stay that way.** The mockup and the print
    file have to reach the identical decision or the preview lies; at checkout the real render happens
    on Fly and the browser never sees its pixels, so a small local re-render is the only thing both
    paths can share. Verified: **60/60 agreement** between true-printfile and capped-mockup dims.
    (6) **A failed or absent sample keeps today's dark ink**, so every product without a visible
    outside label is untouched and a thrown error can never fail an upload.
    No render-service redeploy and no thumbnail backfill: label marks are client-side, and
    `generateArtwork` is not touched. Products affected: 693, 784, 801, 744, 654.
    **Automating the grid read was tried and thrown away** — with 216 cells the hue formula repeats,
    so pixels classify into the wrong cells (residuals of 4-6 CELLS). Read the labels by eye; the
    confirm mockup is what makes that rigorous.
    **The bucket hat's `label_inside` is transparent too — `labelInsideRegion` (2026-08-29, Aaron's
    call).** It is the ONLY product whose `label_inside` is a visible printed patch rather than a
    sewn tag: the hat is reversible, so the inside face is worn outward half the time, and the mark
    landed there as an opaque **300x300 dark panel plus a 150x300 accent block** — a third of the
    patch a solid colour block, in the middle of a panel someone chose to show. Both label files are
    **identical** (printfile 411, 450x300px, 3x2in, aspect 1.50), so the asymmetry was purely our own
    rendering choice, not Printful's. Setting `labelInsideRegion` makes it render like
    `label_outside`: transparent, over the artwork, ink chosen from what it is printed over.
    Three things worth not re-deriving:
    (1) **The two labels sample DIFFERENT artwork, and that is the whole reason the choice is its own
    function.** `label_outside` sits on the front face, `label_inside` on the inside face — and on
    this product those carry different designs whenever the customer picks a second one. Sampling the
    front for both would choose the inside mark's ink from artwork that is not underneath it, with no
    symptom but an occasionally illegible printed mark. `labelBackdropChoice` lives in
    `printfulPlacements.js` (Node-safe, unlike `lib/printful.js` with its Supabase import) and
    `scripts/check-label-backdrop.mjs` pins all eight cases — no key, no network, no canvas.
    (2) **The region is NOT independently calibrated.** It inherits the outside rect, on the grounds
    that both labels are 3x2in on the same printfile and both sit centrally on their face. Good
    enough to choose an ink; run `scripts/calibrate-label-outside.mjs`'s two-round grid process
    before trusting it for anything finer.
    (3) **Every other product is untouched** — a null `labelInsideRegion` keeps the opaque dark tag,
    which is correct for a label nobody sees, and the check asserts it.
    **Transparent label_outside + heavier mark (2026-07-15, `LABEL_MARK_GENERATOR_VERSION
    = 4`, Aaron-approved from real track-jacket draft mockups — orders 166996698/166999659):**
    Printful composites label placements OVER the garment's own print (confirmed on a real
    mockup — not bare fabric), so `label_outside` now renders with NO panel fills at all
    (`transparent: true` through `generateLabelMark`/`renderLabelMark`/`renderLabelMarkBlob`,
    PNG not JPEG since alpha is the point; `uploadMockupSourceImage` extension/contentType
    follow the blob type) with inverted inks (ring = the dark `#181520` itself, light greys
    flipped to dark complements, accent spins unchanged; same rng draws, so transparency
    never shifts which chords survive). Both placements' mark also shrank 15%
    (`margin` 0.82→0.697) with heavier strokes (3→5.5 lines, 4.5→8 ring) — the thin
    full-size mark read spindly printed over a busy composition. `label_inside` keeps the
    dark split-panel look (it's a sewn tag; the panel is the look). Test-order gotcha worth
    remembering: **Printful dedupes fetched files by URL** — re-serving different bytes at
    a previously-used URL silently reuses their cached copy (bit us live: order 166998144
    got the old mark; the real checkout is immune since uploads are content-hashed).
  - **Geometry layout toggle for two-leg-canvas products, 2026-07-05**: mesh shorts
    (693) and joggers (784) print from one flat front/back canvas that gets physically cut
    into two garment legs when sewn (see their `PRODUCT_MOCKUP_CONFIG` entries'
    `twoLegCanvas: true`). The geometry shape's default centering (dead on `width/2`) landed
    it exactly on that cut line every time — found via a real generated mockup, confirmed
    the worst possible spot (hidden in the inseam). Fixed with a per-order "Geometry layout"
    toggle on `ProductPage.jsx` (Single leg / Mirrored, default Single leg), threaded as
    render context (`geometryLayout`, same non-persisted treatment as `includeGeometry`)
    through `generateArtwork.js` → `GenerateGeometricShape.js` → `GeometricShape.js`, which
    anchors the shape at `width/4` (single) or draws it twice, mirrored, at `width/4` and
    `3*width/4` (mirrored) instead of `width/2`. Verified byte-identical to pre-change output
    when unset (SHA-256 match) — every other product is unaffected.
    **Real regression caught the same day**: the `geometryLayout` React state defaulted to
    `'single'` for *every* product, not just the two flagged ones, and was sent
    unconditionally — since any truthy value is "not centered" to the renderer, every other
    product's geometry silently started rendering off-center-left. Fixed by gating on
    `hasTwoLegCanvas` once (`effectiveGeometryLayout`) and using that everywhere instead of
    the raw state.
  - **Single-colour palettes, fixed 2026-07-25** (Aaron's call on the behaviour: derive
    similar colours so it still reads monochromatic). Removing colours down to one is
    something the studio genuinely allows — nothing in the colour list stops you — and three
    generators each special-cased `colors.length === 1` by improvising their own companion,
    usually a **random greyscale value**. Three distinct problems came out of that:
    (1) **It crashed the print pipeline.** Those branches pushed raw *tinycolor objects* into
    a colour list that ends up at `addColorStop`. Browsers accept that (they stringify via
    `toString()`, and tinycolor's returns the colour); `@napi-rs/canvas` rejects it outright
    with `Failed to convert JavaScript value ... into rust type String`. So a single-colour
    design looked fine on screen and failed at checkout — **the same browsers-are-lenient
    trap as `GenerateLargeRadialField`'s alpha-as-a-string bug**, found the same way.
    (2) `GenerateLargeRadialField`'s branch pushed nothing at all on the `else` path, leaving
    `radGrad.colors` empty — roughly **half of a single-colour design's blobs rendered
    invisible**.
    (3) A random grey is neither similar to the chosen colour nor monochromatic, and each
    layer picked its own, so the piece didn't hold together.
    Replaced by `expandMonochromePalette` (`render/prng.js`), applied **once centrally** in
    `generateArtwork` so every layer shares one derived set: the base kept exactly, plus
    companions bracketing it lighter and darker inside a narrow analogous hue window. A
    greyscale base deliberately stays greyscale. The three special-case branches are gone.
    Seeded off its **own rng stream** (`${seed}-palette`), so it consumes zero draws from the
    sequence every other layer shares — which is why this needed **no `GENERATOR_VERSION`
    bump**: multi-colour and auto-palette output is byte-identical (verified, 12 PNG hashes
    across 4 designs × 3 sizes incl. print), and a single-colour design keeps the same
    composition structure it would have had, only recoloured. The stored design also keeps
    the customer's single colour — the expansion is derived at render time, so a saved
    one-colour design stays a one-colour design.
    Checked against the live DB before deciding: **zero saved designs have exactly one
    colour** (30 use the auto-palette/empty array, the rest 3/5/6), so nothing existing
    changed appearance and no thumbnail backfill was needed.
  - **The visible logo is a per-order option, OFF by default (2026-11-16, Aaron: the mark over the
    artwork "feels like too much", especially on the bucket hat).** A **Logo** row in Print options
    (`showLogo` in ProductPage) on the five products with a visible label: 693, 784, 801, 744, 654.
    "Visible" is `isVisibleLogo` (printfulPlacements.js): every `label_outside`, plus `label_inside`
    where it is a printed patch (the hat's, which has a `labelInsideRegion`). One switch covers both
    of the hat's marks. Sewn-in neck tags are never affected. Off, `renderAndUploadPrintFiles`
    (`logo: false`) leaves the placement out of the mockup AND the order; ProductPage passes the
    choice everywhere it passes `labelInsideRegion`, and `mockupDefaults` starts it off so shop cards
    and the ad builder match. Three things worth not re-deriving:
    (1) **Printful accepts all five without it and charges nothing for it** -- free draft orders with
    `check-printful-draft-orders.mjs --skip label_outside` (2026-11-16), every other file `ok`; the
    catalog lists no extra price for either label. A placement left out of an order is simply not
    produced (Aaron, 2026-11-16) -- the labels are optional placements that Printful's API just
    doesn't mark as optional -- so the spot shows the artwork, as the mockups do.
    (2) **The instant mockup gets a fully CLEAR mark, not none** (`hiddenLogo: clearMark` in
    instantMockupStore). With no file the compositor skips those pixels and leaves the blank garment
    -- a white patch. A clear mark goes through the see-through-label path and shows the print
    measured underneath (the `--underlay` calibration). Verified on every view of 693/654/801.
    (3) It is in both cache keys (`useMockup`'s `:nologo`, the instant store's options key).
    Verified end to end: Buy Now on the shorts sends `label_inside` only with it off, and
    `label_inside,label_outside` with it on.
  - **A new product with a `label_outside` placement needs a CALIBRATION too**
    (`scripts/calibrate-label-outside.mjs`, 2026-08-29). The mark chooses light or dark ink by
    sampling the artwork it will be printed over, and it can only do that if the config says where
    that patch is — `labelOutsideRegion` in PRODUCT_MOCKUP_CONFIG. Without one it silently keeps the
    dark ink unconditionally, which is the wrong choice on most artwork (all five calibrated products
    wanted light ink on a typical vivid design, luminance 0.08–0.27). Products with only
    `label_inside` need nothing: a sewn tag has no camera angle and paints its own dark panel.
    Two rounds, both needing a human to look at a photo:
    `--product N` prints a lettered grid on the front and a marker on the label, and you read which
    cell it lands in; `--product N --predict x,y` then draws hollow 1x and 2x boxes at that guess so
    the label can be measured against them. Repeat until only hairlines of the magenta box show.
    **The SIZE must be measured, not derived** — the obvious `labelPx / frontPx` ratio is right on the
    shorts and crossbody, **1.21x out on the track jacket** (its front file is cover-fitted to its
    print area, so it is not at 1:1 scale with it) and ~1.8x out in height on the bucket hat (the
    crown's curvature maps the sheet non-linearly). That is what the 2x box is for: the label can
    never fully occlude it, so offset and scale both come off one photo.
    **Reading the grid by eye is deliberate.** Classifying mockup pixels back to their source cell by
    colour was tried and thrown away: with a couple of hundred cells the hue formula repeats, so a
    least-squares fit returned residuals of 4–6 CELLS. Automating it needs machine-identifiable cells
    (a per-cell dot code), not a better classifier. And a preview built from our own numbers cannot
    test them — Printful places the label from its own manufacturing geometry, so the mockup is the
    only non-circular instrument, same lesson as the hoodie pocket.
  - **A new product needs a DRAFT-ORDER check before it can be bought, not just a working
    mockup** (`scripts/check-printful-draft-orders.mjs`, added 2026-07-25). A mockup
    exercises Printful's mockup generator; the failures that have actually bitten this
    project happen at ORDER time and are invisible to it — the zip hoodie 400ing without an
    explicit `stitch_color`, the track jacket rejecting `details` alongside the sleeves, and
    every `label_inside` order silently failing on v2. The script creates an UNCONFIRMED
    draft per product (never charged, never produced — it never calls `/confirm`), waits out
    Printful's async file processing, asserts every placement came back `ok`, then deletes
    the drafts; exit 1 on any failure. It needs only `PRINTFUL_API_KEY` — **no Stripe, no
    `STORE_ENABLED` flip, and no `PRINTFUL_SKIP_CONFIRM` toggle**, which is the point: the
    obvious alternative (a real checkout with `PRINTFUL_SKIP_CONFIRM` set) costs a live
    Stripe charge and puts a launch-critical secret in a state someone has to remember to
    undo. It imports `PRODUCT_MOCKUP_CONFIG` directly so its options can't drift from the
    app's. Run: `PRINTFUL_API_KEY=... node scripts/check-printful-draft-orders.mjs
    --products 390,615,654`.
  - **Three products added 2026-07-25** (windbreaker 615, bomber jacket 390, reversible
    bucket hat 654 — starter set is now 14), each spec-verified the usual way with a real
    completed v2 mockup task before its config was written, and **all three draft-order
    validated the same day** (every placement `ok`, incl. `label_inside` on all three and
    `label_outside` on the hat; the windbreaker confirmed to order cleanly with no options
    at all, settling the v1/v2 `stitch_color` discrepancy in (1) below). Each turned up
    something the existing 11 hadn't:
    (1) **v1's `product.options` is not a reliable "is this option required" list.** The
    windbreaker omits `stitch_color` entirely from v1 `GET /products/615`, while v2
    `mockup-tasks` hard-rejects any task without it and v2 `GET /catalog-products/615`
    does list it. Consequence: `getStitchColorOption` (which reads the v1 list, via
    `printful-catalog`) returns null for this product, so it shows no stitch-color picker
    and silently uses `PRODUCT_MOCKUP_CONFIG`'s configured default — a clean degradation to
    exactly the pre-picker behavior, not a break. `check-printful-catalog.mjs`'s option
    check now falls back to v2's `product_options` before failing, so this doesn't read as
    drift on every scheduled run. **The reason for the omission**, confirmed against
    Printful's own per-variant photos: the windbreaker's two variant COLOURS (Black/White)
    are not two jackets. Both are the *identical white jacket*; the only difference is the
    zipper tape and the seam stitching. So this product already expresses the stitch-colour
    choice through its variant dimension, which is why it carries no `stitch_color` option —
    and it's the only garment in the catalogue with more than one variant colour. Every other
    garment has a single "White" variant colour and carries the option instead. Net effect:
    the customer gets exactly one stitching control either way, by two different routes.
    Because the fabric is white regardless (and fully covered by the artwork), "Color" is an
    actively misleading label here — someone picking "Black" would reasonably expect a black
    jacket. `PRODUCT_MOCKUP_CONFIG` gains `colorLabel`/`colorHint` for exactly this case
    (windbreaker only: "Stitching", plus a line saying both options are the same white
    jacket). The tote keeps the default "Color", because its Black/Red/Yellow really are
    three differently coloured bags. **That override also decides WHERE the picker lives**: a
    product declaring its variant colour is a finish detail gets it inside the collapsed Print
    options panel, next to where every other product's `stitch_color` sits, because it's the
    same decision; without the override the colour is part of what you're buying and stays
    beside size. Safe to collapse for the windbreaker specifically, and checked rather than
    assumed — its two colours are the same price at every size (price varies by size only)
    and both are in stock, so nothing behind the disclosure can change price or availability.
    The collapsed summary shows "Black stitching", never a bare "Black". The label also qualifies the order line, so it reads
    "L / Black stitching" rather than "L / Black".
    That also drove a UI fix: the size picker listed every size-colour COMBINATION, so the
    windbreaker showed 7 sizes x 2 colours = 14 buttons with each size appearing twice
    ("S / Black", "S / White"), reading as though colour were baked into the size. Colour and
    size are now separate rows (14 buttons -> 9), with sizes filtered to the chosen colour and
    the colour derived from the selected variant rather than held as its own state, so the two
    rows can't disagree. Single-colour products render exactly as before.
    (2) **The bomber needs `details` in its mockup placements, and the track jacket's
    inability to include it is a real preview gap.** 801 fails the whole task when `details`
    is combined with the sleeves; 390 completes fine with the identical combination
    (verified live). It also *matters*: a front/back/sleeves-only bomber mockup renders the
    ribbed waistband and both pocket welts as blank white, a wide unprinted band across the
    bottom of the jacket (compared byte-for-byte against the with-details render of the same
    variant). The real garment is unaffected either way — checkout submits every placement
    unfiltered — but 801's *preview* has been showing that same blank hem all along and
    can't stop until Printful accepts the combination there.
    (3) **A reversible product breaks the "mockup placements == placements the customer
    sees" assumption.** The hat's inside panels are really printed and really worn, but no
    mockup style photographs them: its catalog's "Front Inside"/"Back Inside" styles
    (4900/4865) return **byte-identical** images to their Outside counterparts (verified by
    md5), and submitting only the outside placements yields byte-identical photos to
    submitting all four. So `placements` is the two outside ones, and a new optional
    `geometryPlacementKeys` config field supplies the geometry checkboxes instead —
    `getGeometryPlacementOptions` derived them from `placements`, which would have left the
    inside panels with no checkbox, and a placement absent from ProductPage's selection Set
    is read by `includesGeometry` as *geometry off*, silently and with no UI to fix it.
  - **Bandana (630) added 2026-07-27** — starter set is now 15. Simplest product in the
    catalogue (one hemmed square: a single `front` placement, printfile 380 at 4125×4125,
    three sizes S/M/L, one colour), so it needs no `mirrorPlacements` (no back panel to
    mirror, same as the tote), no pocket crop, no two-leg canvas, and its geometry section is
    a single Front checkbox. Two things it turned up that are worth not re-deriving:
    (1) **The first product where a mockup placement is rejected outright rather than merely
    invisible.** `label_inside` is the only other placement it has, and submitting it in a
    mockup task returns http 400 `Invalid variant_id: 16031 and placement: label_inside
    combination` — even though `GET /v2/catalog-products/630/mockup-styles` *advertises*
    `label_inside` under both configured styles. Every other product's label placements are
    left out of `placements` because they aren't visible in a Flat photo; here including it
    would fail every preview on the product. The real order is unaffected —
    `resolvePlacementEntries` runs unfiltered at checkout, and the draft-order check confirmed
    both `default` and `label_inside` come back `ok` (order 168890021, deleted). A cleaner
    demonstration of the draft-check's whole premise than the products it was written for: the
    mockup and the order genuinely disagree about the same placement, in the direction that
    only the order test can see.
    (2) **No "Flat Back" style exists, so this is the only product whose second preview isn't
    the Flat Front/Back pair.** The second view is the catalog's "Product details" macro shot
    — a real close-up of the customer's own artwork on the fabric with the hemmed edge, which
    still shows the design. The three Lifestyle styles were rejected for the opposite reason:
    they photograph the bandana knotted in hair or on a bag handle, i.e. a twisted sliver of
    the artwork. Every style on this product is `restricted_to_variants` a **single size**, so
    a shared pair would fail for two of the three sizes — the pillow's (83) failure mode,
    handled the same way with `mockupStyleIdsByVariant`.
  - **Beanie (458), neck gaiter (420) and wide-leg pants (604) added 2026-08-28 — starter set
    is now 18, which is what makes the shop grid six FULL rows of three on desktop.** Aaron
    asked for the beanie and for two more to keep the rows even; the other two were picked from
    the live AOP catalogue (133 products) against their real specs. Each was spec-verified the
    usual way — a real completed mockup for every variant, then a real draft order — and the
    ordering in `STARTER_PRODUCT_IDS` puts the pants beside the joggers and leaves row five as a
    natural beanie/bandana/gaiter trio. Five things worth not re-deriving:
    (1) **The obvious third pick was rejected on FULFILMENT REGION, and that is a check nothing
    in this repo performs.** All-Over Print Unisex Track Pants (618) is the natural partner to
    the track jacket (801), and its config would have been near-identical to 604's — but all 14
    of its variants are stocked `CN` only, where every one of the other 17 products is
    `EU/EU_LV/US`. Priced against real `POST /shipping/rates` calls it costs **$9.29 to GB and
    to EU against the $8.49 the `heavy` class charges** — a loss on every UK and EU order — with
    8–11 day transit where the joggers take 3–4. It also inverts the assumption the rate table
    is built on, that GB/EU are the CHEAP regions. There is no per-product rate override, and
    raising `heavy`'s GB/EU rate would have raised it for the hoodies and joggers too. 604 has
    rates **identical to the joggers' in all five regions**, so it drops into `heavy` with no
    table change at all. **Check `availability_status` before configuring any new product** —
    a CN-sourced item is not visible in placements, printfiles, or any mockup.
    (2) **604 is a third `twoLegCanvas` product and needed its own template measurement**, done
    the same way 693/784 were (flood-fill the transparent = fabric regions inside the declared
    print area). The method was validated against the shorts first and reproduces this file's own
    recorded numbers exactly — leg panels at x 0.156–0.457, and an
    `elementSizeScale(leg)/elementSizeScale(sheet)` of 0.4196. For 604 the FRONT sheet's leg
    pieces sit at 0.1767–0.4730 / 0.5270–0.8237 and the BACK's at 0.1377–0.4973 / 0.5030–0.8623,
    exact reflections about the sheet centre (own-flip IoU 0.987 front, 0.996 back), so the
    per-leg seam argument that brought the shorts and joggers into `mirrorPlacements` applies
    unchanged. `legPanel` is `{ 0.296, 0.924 }`, giving a ratio of 0.688 — beside the joggers'
    0.725 and well clear of the shorts' 0.4196, which is the expected ordering.
    (3) **Neither the beanie nor the gaiter can have its seam closed, and not for the tote's
    reason.** Both genuinely have a seam — each is a single panel sewn into a tube — but
    mirroring is a relationship between a front and a back render and these sheets are on their
    own. Closing them would need a horizontally tileable composition this generator cannot
    produce, the same dead end as the bucket hat's rejected "endless wrap".
    (4) **The beanie is NOT a second bucket hat.** Its template's print area is the full
    3000×3000 sheet with no cut-piece outlines dashed on it at all, so there is no piece geometry
    for `hatWrap` to be pointed at. It returns **nine** views — the same shape the bucket
    hat's blank-inside-faces bug had — and all nine were downloaded and looked at: four
    on-model, five
    product shots including a top-down, none blank, none redundant.
    (5) **None of the three needs `geometryPlacementKeys`.** Checked against each one's real
    `available_placements` rather than assumed: the beanie and gaiter print exactly one visible
    panel, and 604's geometry row is hidden anyway (every `twoLegCanvas` product's is) with its
    selection Set fully populated. The hazard the shorts hit — printed panels outnumbering
    previewable ones — is absent here.
    **Deploy note: `create-checkout-session` must be redeployed**, because `_shared/shipping.ts`
    gained the three weight classes and an unknown product id falls through to `"heavy"`. That is
    safe for 604 (it IS heavy) but would overcharge a beanie or gaiter buyer by $3.50 in the US.
    Nothing else needs deploying — no `GENERATOR_VERSION` bump, no new render field, so
    render-service is untouched, and `printful-catalog`/`printful-mockup` read the config from
    the browser bundle rather than holding a copy.
  - **Men's tank top (276) and MagSafe Tough Case (798) added 2026-10-11 — 20 products, which
    leaves the desktop shop grid six full rows plus two.** Both verified the usual way: catalog
    drift clean (baseline only gained the two entries), real mockups, and draft orders with every
    placement `ok`. Six things worth not re-deriving:
    (1) **The tank's print areas are NOT centred in their templates** (front 400..2782, back
    375..2757 of 3000), unlike every other product's, so the `mirrorPlacements` premise had to be
    re-measured rather than inherited. What mirroring needs is the PANEL centred in the printfile,
    and it is: flood-measured fabric midlines 1591.5 / 1565.5 against print-area centres 1591 /
    1566, own-flip IoU 0.997 / 0.996.
    (2) **The case is the first product with no `stitch_color` option at all** and the first
    sublimation product. Neither needed plumbing: `technique` is not sent anywhere (v1 uses the
    product's default), and a null stitch option already meant "send no product options".
    (3) **Its variants are phone models x Glossy/Matte.** `colorLabel: 'Finish'` puts the finish
    in Print options (same price, same stock — the windbreaker precedent), and new config keys
    `sizeLabel`/`sizePrefix`/`sizeGuide` make the step read "iPhone model", drop the repeated
    "iPhone " from the chips, and hide the Size guide link (Printful returns `result: null` for
    798's sizes). `sizeRank` orders phone models newest first, then base/Air/Plus/Pro/Pro Max.
    (4) **The case photographs PER VARIANT** (every style is `restricted_to_variants` to one
    model's glossy+matte pair), so `--regenerate` put it in `PER_VARIANT_MOCKUP_PRODUCTS` and each
    model gets its own preview. It is deliberately NOT in the style table: it only ever asks for
    Flat (the iPhone 18 Pro models have no other style, so nothing else is requestable), so there
    is nothing to mis-sort, and learning its ids would cost 36 permanent library files.
    (5) **Neither clothing shipping class fits the case**, hence a third, `phone_case`. Measured:
    US $5.19, CA $9.29, GB $2.59, EU $7.29, AU/NZ $8.39 — "light" loses $0.80 on every Canadian
    and EU order. The tank's rates equal the beanie's, so it is plain "light".
    (6) **The tank's on-model group is Aaron's pick, `Men's 2`** (`MODEL_GROUP_OVERRIDES`), chosen
    from a roster of every group as real photos: https://claude.ai/artifact/57spB3LmF41RArFjhfsKKz
    Its groups are all numbered, so without the override it would show flats only. Strip: Front,
    Back, then Front / Back / Left Front / Right Front on model.
    (7) **The case has a per-order "Geometry size" (Large x1 / Medium x0.65, the default / Small
    x0.4), new render context `geometryScale`** (Aaron, after the first case mockup came back "very
    zoomed in and a lot cut off"). Cause: the case file is 1392x2220, 1.6:1, close to 16:9 on its
    side, so `getElementSizeScale` gives it 80% of studio scale (t-shirt front 52%, square tile
    32%), and its file also wraps the side walls, so only ~70% of the width shows on the back. A
    product-wide `sizeFrame` was compared first and rejected: it also resizes the stars, and it
    cannot shrink a full-coherence lattice (that is sized by the canvas width). `geometryScale`
    multiplies `GenerateGeometricShape`'s finished `shapeSize` only -- no rng(), exactly 1 by
    default -- verified: `check-render-regression.mjs` 0 changed on every stored design, density
    check 420/420, and at 0.4 every non-geometry layer and the shape count are identical. Rides
    the same path as `sizeFrame` (ProductPage -> useMockup cacheKey -> renderAndUploadPrintFiles
    cache key -> both strategies -> render-print-file -> render-service, which validates 0.1..1),
    and is only appended to keys and requests when not 1, so every other product is byte-identical.
    Previews: https://claude.ai/artifact/J4QQGV3ji9vgvys5VJwQAW
    **Deploy render-service (Fly) and `render-print-file` BEFORE the frontend**: both ignore an
    unknown field, so an old one prints the case at Large while the mockup showed Medium -- the
    `density`/`legWrap` hazard. No `GENERATOR_VERSION` bump, no thumbnail backfill.
    **Deploy: `create-checkout-session` and `printful-mockup` BEFORE the frontend.** The first
    holds `isSellableProduct`, so until it ships both products appear in the shop and fail at
    Buy Now; the second carries the style table (the tank's model ids, the case's per-variant
    flag). Same hazard as the 2026-09-07 note: a new frontend against an old `printful-mockup`
    asks for model shots it cannot classify.
  - **Seam mirroring, 2026-07-25** (`mirrorPlacements` in `PRODUCT_MOCKUP_CONFIG`, bucket
    hat only so far). Each of that product's faces carries TWO cut pieces — half the crown
    side-wall and half the brim — so front and back meet at the two seams Printful's own
    template labels "Visible seams", and since both halves share printfile 410 they rendered
    the identical image and the composition visibly restarted at each seam (confirmed on a
    real side-view mockup, style 4899). **Mirroring the back half closes BOTH seams from one
    render**, which is the non-obvious part worth not re-deriving: going round the crown the
    front's right edge meets the back's left edge, and a mirrored back's left edge *is* the
    front's right edge; continuing round, the mirrored back's right edge is the front's left
    edge, exactly what the other seam leads into.
    Three things to know:
    (1) **The flip lives in `renderArtwork.js` — one implementation, not two.** An earlier
    estimate in this project said it would need mirroring into `render-service/render.js`
    like `drawRegion` does; that was wrong. `drawRegion` is duplicated only because it sits
    *outside* the shared renderer. `renderArtwork` IS the shared compositor (render-service
    bundles and runs it verbatim), every layer there is a `drawImage(el, 0, 0)`, and nothing
    resets the transform — so one `translate`/`scale(-1, 1)` at the top covers all of them,
    in the browser and on Fly, identically. It rides the same end-to-end channel
    `geometryLayout` already uses (ProductPage → `renderAndUploadPrintFiles` →
    `render-print-file` → render-service → `generateArtwork`), and consumes no `rng()`.
    (2) **`mirrorX` is in the render cache key**, for the same reason the secondary-design
    discriminator is: a mirrored back shares its front's printfile id, so without it the back
    would be served the front's unmirrored render and the fix would silently do nothing. It's
    also in `useMockup`'s `cacheKey` — unlike the inside-face design choice, this one *does*
    change the returned photo.
    (3) **Deploy render-service BEFORE the frontend.** It ignores an unknown field and would
    render unmirrored while the mockup shows mirrored — the exact density-slider hazard, and
    with no `GENERATOR_VERSION` change there's no mismatch check to catch it.
    Verified: a mirrored render is a pixel-exact horizontal flip of its unmirrored twin (max
    delta 0 across 25.5M subpixels, at real print resolution and an off-square size, on both
    a chaotic seed and a full-coherence lattice), and the default path is untouched (12 PNG
    hashes across 4 designs × 3 sizes identical before vs. after). Exposed as a per-order
    customer toggle (Back panel: Flipped / Same as front, **default Flipped**) rather
    than decided globally, because the result is bilaterally symmetric — a taste call.
    That copy was rewritten 2026-07-25 from an earlier "Side seams: Continuous / Independent":
    the labels now name the MECHANISM, because the old off-state hint ("each half its own
    composition") was simply false — front and back resolve to printfiles of identical
    dimensions on every mirrored product, and the renderer is deterministic on
    (seed, colors, settings, w, h), so unmirrored the back is byte-identical to the front and
    both come from ONE cached render. The only thing this toggle changes is the flip.
    Endless wrap is not reachable; it needs a horizontally tileable composition this
    generator can't produce.
    **Extended to every product with a distinct back panel, same session** (Aaron's ask), so
    this is not a bucket-hat feature. (**At the time this was written 11 of 15 carried
    `mirrorPlacements: ['back']`; it is now 14 of 18** — the mesh shorts and joggers were added
    later the same day, see the two-leg-products section below, which supersedes the exclusion
    reasoning in this paragraph. Only the tote (274) and bandana (630) are still out, and
    neither has a `back` placement at all.) Two facts were checked rather than assumed before extending: every one of
    those products' back print area is centered in its template to within 2px of 3000
    (0.07%), and garment front/back panels are themselves symmetric about their own vertical
    centerline, so a full-canvas mirror maps the panel onto itself instead of shifting
    artwork relative to fabric. **Three products were excluded at this point**: the tote (274,
    no distinct back — one canvas wraps the bag), and the mesh shorts (693) and joggers
    (784), which DO have a back placement but are `twoLegCanvas` — their canvas is cut in
    half into two legs, so front and back never meet as one cylinder at two side seams and
    the argument that justifies mirroring everywhere else doesn't hold. **That reasoning about
    the two leg products was later proven wrong and both are now mirrored** — the argument does
    hold, it just applies per leg; see the two-leg-products section below for the measurement
    that reversed it. The tote's exclusion stands.
    Costs one extra print render per checkout on a mirrored product (the back is genuinely a
    different image now). Verified per product that turning the toggle on changes exactly the
    intended placement and nothing else, and that the toggle-OFF path is identical to
    pre-change code across all 11 pre-existing products × 3 geometry layouts.
    **Same session, `geometryLayout`'s default flipped `'single'` → `'mirror'`** (Aaron's
    call) for the two-leg-canvas products (mesh shorts, joggers). It was `'single'` only as
    the closer-to-everything-else option; a shape spanning both legs is the better default
    and matches the seam default above.
  - **The two leg products: seam mirroring enabled, and five option rows collapsed to two
    (2026-07-29, Aaron's call after the geometry bug above).** Two separate changes, same
    session, driven by "it's too complicated as it is and none of the settings other than
    stitch color really make any sense the way they are worded now."
    **(1) `mirrorPlacements: ['back']` now covers mesh shorts (693) and joggers (784)** — 13 of
    the catalogue, with the wide-leg pants (604) joining on 2026-08-28 — 14 of 18, the four left
    out being the tote (274), bandana (630), beanie (458) and neck gaiter (420), none of which
    has a `back` placement at all. Their
    earlier exclusion, on the grounds that a cut-in-half canvas means front and back never meet
    as one cylinder so the front's-right-meets-back's-left argument can't apply, **was wrong**:
    the argument holds, it just applies per leg. Flood-measuring Printful's own front AND back
    templates (transparent region = fabric piece) shows every sheet is a mirror-symmetric
    *layout* — shorts leg panels at x 0.156–0.455 / 0.546–0.844, joggers 0.147–0.492 /
    0.507–0.852, own-flip IoU 0.978 and 0.996 — with inner crotch/inseam edges facing the sheet
    centre. Worn, the back sheet is rotated 180° about the vertical (not flipped), so its x axis
    runs opposite the front's in world space and the front's LOW-x panel is sewn to the back's
    HIGH-x one; because the panels are exact reflections, the existing full-sheet `mirrorX` maps
    panel onto partner edge-for-edge and the seam condition reduces to `F(x) == F(x)`. Confirmed
    on real renders at the true 11250×4350 printfile across three designs (chaotic, custom
    palette, full-coherence lattice): **mirrored takes both the outseam and the inseam to max
    subpixel delta 0, from 161–251 unmirrored.** No renderer change was needed. Caveat: the
    pairing is derived from construction plus that measurement, never photographed — no mockup
    style on either product shows a back or side view.
    **The one real trap here, and it was reasoned WRONG first:** under leg symmetry the back must
    NOT be mirrored. The initial claim was "the flip is a no-op there, since mirroring a
    symmetric image returns itself." Measuring killed it — `mirrorX` sets its transform at the
    TOP of `renderArtwork` so every layer draws flipped, while `legSymmetry` reflects the
    FINISHED raster at the bottom; together they build a symmetric sheet out of the *flipped*
    composition's left half, which is not the front's sheet, so seams go from **0 to 238**.
    ProductPage hides the row and skips `mirrorX` in that mode (`seamsAlreadyMatch`) — a
    correctness requirement, with front/back continuing to share one cached render as a bonus.
    **(2) Five rows → two.** `artworkScale` + `legSymmetry` + `geometryLayout` collapsed into one
    `legArtwork` state with two options, **Detailed** / **Oversized**. (**A third option,
    `'front'` — "Across the front" — was added 2026-08-29 and is now the DEFAULT**; it is not
    another scale but the leg-wrap that closes the centre-front seam, and it sends neither
    `sizeFrame` nor `geometryLayout`. See the leg-wrap bullet below. Everything in this paragraph
    still describes the two flat modes, which stay selectable.)
    Geometry placement is hidden on these products only, so geometry renders on every panel
    there (which is what makes the `geometryPlacementKeys` fix above belt-and-braces rather than
    the only thing standing between a customer and a blank back). In the two flat modes
    `geometryLayout` is fixed at `'mirror'` and `legSymmetry` at `false`; only the size frame
    differs between them.
    **`legSymmetry` is deliberately NOT in either mode, and getting that wrong is the trap.**
    First pass folded it into the default, reading Aaron's "the one leg option == mirrored,
    that's the default" as the SHEET mirror. It meant the **geometry layout** mirror — the shape
    repeated flipped on each leg — which was already on by default. He caught it immediately
    ("both layout options fail to reproduce the front of the shorts I did order"). Settled by
    matching real renders against the actual print file of the order (design `e2bcfaa7`, seed
    `qos0t1c0`, still in Storage inside the 24h `cleanup-storage` window — the per-order render
    context is never persisted, so the print file IS the only record of what was used):
    one-leg + layout-mirror + symmetry-OFF reproduces the front at **RMSE 0.46 / max 5**
    (rounding noise; the reference came off Fly, a different `@napi-rs/canvas` build), while the
    symmetric variant sits at 57.5 and every other combination at 50–99. The back matched at
    **RMSE 0.17 with geometry OFF**, independently confirming both the ordered scale and the
    geometry bug. **Technique worth reusing: when a per-order setting isn't persisted, recover it
    by matching candidate renders against the stored print file.**
    **The labels name SCALE, and neither uses the word "mirrored" — it took three tries to get
    there, so don't undo it.** "Mirrored legs" was wrong first (without leg symmetry the legs
    aren't mirror images; the stars, gradient and overlay run straight across the sheet), and
    "Mirrored **shapes**" was still wrong (Aaron, live: "I don't know if the way we have things
    worded makes sense to what's actually happening") because `effectiveGeometryLayout` is fixed
    at `'mirror'` for BOTH modes — so naming one option after mirroring implied the other wasn't,
    while the row directly below is **Front & back → Mirrored**, where the word is literally
    true. Two adjacent rows using "mirrored" for different things, and non-distinguishingly in
    one of them, is the same false-label class the Back panel copy was rewritten to remove. The
    word now belongs to that row alone.
    Measured so the labels can be trusted: element **counts are identical** between the modes
    (31/14/28 geometry shapes, 255 stars, three designs) and every shape scales by one constant
    **0.4196** = `elementSizeScale(leg) / elementSizeScale(sheet)` = 1825.4/4350. Oversized is
    the same composition zoomed until few shapes fit a leg — not a busier or different one. Which
    is also the answer to "why does Detailed have more stuff": it has *smaller* stuff.
    Verified with real renders (routing: 1 shared render with the seam flip off, 2 with it on,
    geometry on in every one) and headless at 1280px and 390px on both products, no console
    errors, with every other product's routing byte-identical. **Untouched by all of this:
    `render/scale.js`'s aspect clamp and its `frame` parameter** — Aaron asked directly whether
    the same-day scaling fix had been reverted; it hadn't, and the RMSE 0.46 match against a
    v8-clamped, one-leg-scaled print file is itself the proof.
    **Still open: the other 13 products keep Geometry placement and were not otherwise
    reworded** — Aaron's complaint was general, so this is a candidate for the same treatment.
  - **The legs read as one piece across the front now — `src/render/legWrap.js`, the default on
    all three two-leg products (2026-08-29, Aaron: "have the full design across the front of the
    product as the default"). This SUPERSEDES the 2026-08-28 "parked as a signature look" note;
    what is kept below is the part that is still true, namely why the three earlier attempts
    failed and where the real wall is.** The two leg panels are cut with a wedge of fabric BETWEEN
    them that is thrown away — **19.1% of the sheet's width on the shorts, 14.3% on the pants,
    14.1% on the joggers**, measured on the front sheets — and the two edges either side of it are
    then sewn to each other at the centre-front rise, so a composition running straight across the
    sheet JUMPS exactly where the customer looks first. On the two columns actually stitched
    together, over 3 products x 5 real saved designs, mean per-channel difference **57–85 of 255**,
    about **4–6.5x** what the same artwork changes naturally over that span.
    **The fix is a pure translation, and the reason it is available is one measurement nobody had
    taken: the rise edge is essentially STRAIGHT over the part anyone sees.** It looks like a curve
    on the template, but only its last fifth hooks toward the crotch point, and that hook tucks
    under the body — over the visible run it holds to within 10px of 2967 on all three products. So
    one composition is rendered at the assembled front's own size and drawn onto the sheet twice,
    the left half slid right and the right half slid left, each by half the discarded wedge; the
    seam lands on the composition's own centre column and closes by construction. Nothing is
    stretched, sheared or resampled. Below the crotch the legs genuinely separate, there is no seam
    to close, and the composition simply carries on into air that never gets printed.
    **The cone constraint from the 2026-08-28 attempt is real and is NOT contradicted by this.**
    A trouser leg's circumference changes 2.20x down the shorts, 1.80x down the pants, 1.64x down
    the joggers, and no repeating flat pattern wraps a cone seamlessly. That wall applies to
    wrapping a WHOLE LEG all the way round. It says nothing about closing one seam at the front,
    which is all this does — and all Aaron ever asked for. Do not let the earlier note talk a
    future session out of this one.
    Why the three earlier attempts failed, kept because each is a live trap:
    (1) **`renderArtwork`'s `legSymmetry`** (reflect the sheet's left half onto its right) closes
    the seam but discards half the composition and makes a leg's back panel byte-identical to its
    front. Aaron: "it feels like half the design gets cut off." Both halves of that are literally
    true. It remains supported and remains off.
    (2) **Slices of a tileable composition mapped onto each panel's rectangular bounding box.** The
    real fabric edges are curves wandering 3–9% of the sheet, so the two edges meeting at a SIDE
    carried different parts of the design at most heights. Aaron: "now we have a different seem at
    the sides."
    (3) **A row-by-row warp onto the real panel outlines.** Seams closed everywhere and it looked
    *worse*: stretching each row independently shears the artwork, and drawing thousands of 1px
    rows at fractional x let the backdrop bleed through the panel edge. Aaron: "it's much worse now
    and there's some weird lines appearing." The lesson is that a per-row STRETCH is fatal; the
    per-half TRANSLATION that shipped is a different animal entirely.
    **The shipped `shift` deliberately OVERSHOOTS true registration, and that is Aaron's call from
    real mockups (2026-08-29) — do not "correct" it back.** Its geometric zero point is half the
    discarded wedge (0.09623 / 0.07133 / 0.07033 for 693 / 604 / 784); the shipped values are
    0.14161 / 0.10158 / 0.08804. The reason is measured, not aesthetic hand-waving: a numbered
    colour ruler put through this same map and printed on the real garment reads **...9 | 14 across
    the waist** at the zero point — 2–3 bands of 24 simply not visible, real fabric turning away
    from the camera at the centre front (seam allowance, the rise curving under the body, and the
    gathered elastic waist on the shorts). Overshooting hides that in a narrow strip that repeats
    down in the crotch, where nothing is visible, and buys a front that reads continuous from waist
    to crotch. **The two metrics genuinely disagree and each favours the value it is aligned with,
    so quote them in pairs.** On the flat FILE at the stitch columns: today 4.0/5.4/6.5x the noise
    floor, geometric 1.7/1.8/1.5x, shipped 4.6/4.7/3.8x. On the columns that actually end up
    adjacent IN VIEW: today 13.6/7.3/6.0x, geometric 4.1/5.6/4.8x, shipped **3.2/1.8/1.5x**. The
    shorts are the least converged of the three (3.2x as seen) because their overshoot is tuned to
    the waist and over-corrects lower down.
    **Rebuild the ruler mockup if this is ever retuned** — it is the only non-circular instrument,
    since Printful places the pieces from its own manufacturing geometry. `scripts/` has no copy;
    it was a throwaway (a 24-band hue ruler at the composition width, put through `drawLegWrap`,
    uploaded to the `design-mockups` bucket and submitted as a real v1 mockup task). A local
    preview positioned from these same numbers cannot test them — same circularity that wasted a
    round on the hoodie pouch.
    Eight things worth not re-deriving:
    (1) **One implementation, not two.** `legWrap.js` is exported through `render-service/entry.js`
    so esbuild bundles it alongside `generateArtwork` — browser and Fly run the same code, unlike
    `drawRegion` which is mirrored by hand and is an explicit drift hazard. Verified: a sheet
    composited in Chromium, in WebKit and under `@napi-rs/canvas` from the same composition is
    **byte-identical, 0 differing subpixels of 2.28M**. That cross-engine check is a different
    instrument from `check-render-regression.mjs`, which runs napi-rs at both ends — the v11 star
    spike divergence is what proved the two are not interchangeable.
    (2) **`mirrorX` must NOT reach the source render.** For every other placement it reflects the
    composition inside `renderArtwork`; here what has to be reflected is the finished SHEET, so a
    mirrored back meets the front across the side seams. `drawLegWrap` does it. Doing both mirrors
    twice and lands back where it started. Same rule as `hatWrap`. Verified: a mirrored render is a
    **pixel-exact** flip of its unmirrored twin, max subpixel delta 0, all three products.
    (3) **Smoothing is off for the two edge-clamp draws.** A single source column stretched
    sideways has nothing to interpolate, and with smoothing on it resampled slightly differently at
    the two ends, which broke (2) — 7 subpixels of 2.52M on the joggers, all in the sliver outside
    every cut piece. Small, but the flip being exact by construction is what the side seams rest on.
    (4) **`sizeFrame` plays no part in this mode** and is never sent with it. The composition IS one
    leg-pair front, so element sizes are already measured against exactly what the customer sees;
    `legPanel` was only ever approximating that.
    (5) **`geometryLayout` is `null` here, not `'mirror'`.** `'mirror'` exists because on a flat
    sheet the shape's default centring put it on the cut line, lost in the inseam. In this mode the
    composition's centre IS the centre-front seam, so a centred shape straddles it in full view —
    the same thing every other product's front panel does. It is also what the mockups this mode
    was signed off from were rendered without.
    (6) **The centre BACK improves but does not close, deliberately.** The back panels are wider at
    the rise (their inner edge sits at ~1211 / 1142 / 1226 template px against the front's 1214 /
    1286 / 1289), so sharing the front's shift leaves a residual gap there — near zero on the
    shorts, small on the joggers, largest on the pants. Closing it exactly needs the back to shift
    by a different amount, which breaks the mirror relationship and reopens BOTH side seams. Keeping
    the mirror is what keeps the side seams closed and is what makes the back "the reverse of the
    front" the way Aaron described it.
    (7) **It is a customer CHOICE, so it rides as a parameter and belongs in both cache keys** —
    unlike `hatWrap`, which every call site reads straight off the product config. Front and back
    share one printfile id on these products, so without `:legwrap` in the render cache key and
    `legWrapSignature` in `useMockup`'s, a flat render would be served for a wrapped one and the
    Artwork row would silently do nothing. The two flat scales stay selectable (Aaron's call), so
    the look these products shipped with until now is still reachable.
    (8) **No `GENERATOR_VERSION` bump** — it consumes no `rng()` and does not touch
    `generateArtwork`; it is per-order render context like `sizeFrame`.
    `check-render-regression.mjs` passes on all **99** stored designs (0 changed), and every
    non-wrapped render path is **byte-identical** to the previous commit (32/32 hashes across 4
    designs x 8 shapes, incl. `regions`, `mirrorX`, `legSymmetry`, `sizeFrame`, `geometryLayout`
    and `hatWrap`).
    **DEPLOY ORDER: render-service and `render-print-file` BEFORE the frontend.** render-service
    ignores an unknown field, so a browser sending `legWrap` against an old Fly bundle would show a
    wrapped mockup and print a FLAT garment — and with no version bump there is no mismatch check
    to catch it. Exactly the `density` / `mirrorX` / `legSymmetry` / `hatWrap` hazard. No thumbnail
    backfill (composition is unchanged for every stored design) and no Printful payload change, so
    `check-printful-catalog`/`-mockups`/`-draft-orders` are unaffected.
  - **The overshoot is ramped out down the leg — `legWrap.shiftBottom`, shorts and pants (2026-09-01,
    Aaron: "in the middle we see some repeat across both legs and it can look weird on some
    designs").** Held constant, `shift`'s overshoot of its zero point puts a band of design on BOTH
    legs at every height, `2 x (shift - zero)` wide — **3.40in per leg on the shorts, 2.06 on the
    pants, 1.15 on the joggers** (measured by decoding a column-index ramp back out of a real sheet;
    it is arithmetic, not calibration drift). On a busy artwork that reads as a mirror symmetry the
    design does not contain. The fabric the overshoot cancels is a WAIST effect — gathered elastic,
    the rise curving under — and the original ruler mockup was read at the waist only, so a constant
    value outlives what it was cancelling. `shiftBottom` ramps it to the templates' own zero point.
    Approved from real Printful mockups, three stored designs x two rules on the shorts and one pair
    on the pants; the flat butted-panel previews built first were rejected as unjudgeable, which is
    the reusable half — **for this decision only a real mockup is an instrument.**
    Six things worth not re-deriving:
    (1) **It is an affine shear, and the tidier alternative was built, measured and thrown away.**
    Without a taper the map is an integer 1:1 blit, and two properties fall out free: byte-identical
    under `@napi-rs/canvas`/Chromium/WebKit, and a mirrored sheet is a pixel-exact flip (what the
    SIDE seams rest on). A shear gives both up. Quantising the shift into whole-pixel horizontal
    bands restores them exactly — and needs one draw per pixel of drift, 510 per half on a true
    shorts printfile, with `@napi-rs/canvas` materialising a source copy per call that V8 frees only
    lazily: **15GB peak RSS and 3.2s against 360MB and 15ms**. On a 4096MB Fly machine that is an
    OOM kill on every checkout of these products, not a purity trade. Coarser bands buy the memory
    back and put a visible jog on straight edges (a fixed 32 bands steps 0.14% of the sheet width at
    once, in the mockup and the print alike).
    (2) **What the shear actually costs, measured, so nobody re-litigates it from first principles:**
    the mirror differs on **0.0076% of subpixels, max delta 1** (a rounding LSB), and the engines on
    0.381% (max delta 12, Chromium) and 1.662% (max delta 2, WebKit). A print pixel is 1/150in.
    (3) **The clamps must OVERLAP the composition by a pixel, not abut it.** Under a taper `left` is
    fractional, so clamp and composition share a subpixel column, and two antialiased edges
    composited in sequence do not add up to full coverage — a hairline of alpha 144–240 down both
    outer edges, 836 subpixels at mockup size. The composition draws last and covers the overlap, so
    the un-tapered path is unchanged.
    (4) **A product that omits `shiftBottom` is byte-identical, and that is enforced.** The constant
    path still rounds to a whole pixel and never sets a transform. `scripts/check-legwrap-taper.mjs`
    stage 1 compares it against the previous commit at mockup cap and true printfile size, mirrored
    and not, on all three products — run it after anything touching `legWrap.js`. Its stages run as
    separate processes because one process doing all four is OOM-killed part way, which would read
    as a pass.
    (5) **The joggers are deliberately left flat.** 1.15in per leg is little to win, and a taper
    costs the same widening of the centre-BACK gap that one shared shift forces on every product.
    (6) **THE BACK IS A KNOWN LIMIT, NOT A CALIBRATION MISS, and tapering slightly widens it**
    (Aaron: "the back still seems a bit off"). Flood-measuring the shorts' own templates, the front
    rise is straight — half-wedge **0.0930** of sheet width the whole way down, which is where the
    0.09623 zero point came from — while the **back is a different pattern piece**: its rise is
    longer and its wedge wider near the waist (**0.1052**, converging by mid-rise). The back sheet
    has to be an exact mirror of the front or the SIDE seams reopen, so one shift serves both faces,
    and the back sits about **1.8in under-shifted across the seat**. Closing it needs the back to
    shift differently from the front, which trades one seam for two. Accepted.
    **No `GENERATOR_VERSION` bump** (no `rng()`, `generateArtwork` untouched — `check-render-regression.mjs`
    passes on all 87 stored designs, 0 changed) and no thumbnail backfill. **DEPLOY ORDER:
    render-service before the frontend** — it ignores an unknown field, so a browser sending
    `shiftBottom` against an old Fly bundle shows a tapered mockup and prints a flat garment, with no
    version check to catch it. Same hazard as `density` / `mirrorX` / `hatWrap` / `legWrap` itself,
    plus the stale-tab case (a mockup approved under the old rule, bought under the new one), so
    `STORE_ENABLED=false` for the window. `render-service/server.js` validates `shiftBottom` on the
    same bounds as `shift` and treats it as optional.
  - **ProductPage's options collapsed into one "Print options" disclosure, 2026-07-25**
    (Aaron: the page felt cluttered — fairly, since two of the sections had landed that same
    day). Five refinement sections (inside artwork, geometry placement, geometry layout, side
    seams, stitch color) sat stacked open between the two things a customer must actually do,
    pick artwork and pick a size. They share a defining property — each has a sensible
    default, each is per-order rather than saved, and each invalidates the current mockup —
    which is what makes them one group rather than five. Deliberately ONE disclosure, not one
    accordion per section: five collapsed sections would be no less cluttered than five open
    ones, just with more clicks.
    **The collapsed summary line is load-bearing, not decoration** ("Geometry on all panels ·
    Continuous seams · White stitching"): because these settings invalidate the preview,
    hiding them bare would let someone change one, forget, and buy under settings they can no
    longer see. It also keeps geometry placement — the one option no other print-on-demand
    store offers — advertised while shut, which is the main cost of collapsing it.
    This also resolved a real numbering inconsistency: "1. Choose artwork" and "2. Size" had
    four unnumbered sections wedged between them. The numbers stay on the required steps
    only, since numbering a clearly-optional disclosure as "step 2" would imply a sequence
    that isn't one.
  - **The bucket hat's artwork is WRAPPED onto its real cut pieces, not laid flat across the
    sheet (2026-08-21, Aaron: the panels were "starting to look odd"). `src/render/hatWrap.js`,
    `PRODUCT_MOCKUP_CONFIG`'s `hatWrap`.** Printfile 410 carries **THREE** cut pieces, not the two
    the `mirrorPlacements` note above describes: a **crown top disc** (front faces only), a
    **crown wall half**, and a **brim half**. The lower two are annular sectors at wildly
    different curvature — crown 28.7° of a huge radius, brim 112° of a small one — both
    representing the same 180° of the head. A flat composition knows about none of that, so the
    artwork restarted at the crown/brim seam AND each piece picked up a different amount of polar
    distortion (the brim fanned into radial arcs the crown did not have). Measured over five real
    stored designs, mean per-channel mismatch across that seam was **61–107 of 255**; through the
    map it is **5.8–13.3**, and the residual is the seam allowance, not error.
    The map: generate the composition in the hat's own coordinates (u = angle around the head
    across one half, v = height from the crown's top edge to the brim's outer edge) and
    inverse-map it into each sector. Both panels take u from the same normalised angle, so the
    joins close by construction — which is also why the 8.4% difference between the crown's and
    brim's seam arcs (0.7499 vs 0.6927 of the width) is harmless: it is a small horizontal scale
    step at the seam, not a discontinuity.
    Things worth not re-deriving:
    (1) **The crown top is deliberately NOT in that map, and this was settled from real mockups,
    not reasoning.** Wrapping the composition's horizontal axis around the disc takes it through
    a full 360°, so it converges at the centre — unavoidable for any continuous map, since a disc
    cannot carry a strip without a singularity. On a test grid that read as a tidy sunburst; on
    real artwork it read as a pinwheel smear at exactly the spot the eye lands first. **A hybrid
    (polar at the rim crossfading to planar in the middle) looked like the obvious compromise and
    measured worse**: blending two unrelated compositions dissolves the hard-edged translucent
    facets that are this generator's whole character, and buys no continuity anyone can see. The
    disc takes a plain circular window of a SQUARE render of the same design instead, at the cost
    of a rim boundary that reads as an ordinary panel seam.
    (2) **One implementation, not two.** Unlike `drawRegion` (mirrored by hand between
    `lib/printful.js` and `render-service/render.js`, and explicitly a drift hazard),
    `hatWrap.js` is exported through `render-service/entry.js` so esbuild bundles it alongside
    `generateArtwork` — browser and Fly run the same code.
    (3) **Geometry is fractions of the printfile's WIDTH, never pixels and never mixed against
    height.** A mockup renders through `capMockupRenderSize` while the print file renders at true
    dims; normalising by width alone keeps radii circular under that uniform scale. `cy` past 1
    and radii past 1 are normal (the crown's arc centre sits far above the sheet). Verified the
    two agree: mockup vs. downscaled print RMSE **11.59**, against **12.88** for today's flat
    render — i.e. the wrap adds no divergence, it slightly reduces it.
    (4) **The centres are snapped to exactly 0.5, and that is a correctness requirement.** They
    measured 0.49955 and 0.50019. A mirrored face is the sheet reflected about `width/2`, so an
    off-axis centre would put the two faces out of register at the side seams — the join
    mirroring exists to close. Snapped, a mirrored render is a **pixel-exact** flip of its front
    (max subpixel delta **0**, three designs).
    (5) **`mirrorX` is NOT passed to the source renders on this path.** Everywhere else it
    reflects the composition inside `renderArtwork`; here what must be reflected is the finished
    SHEET, so `drawHatWrap` does it. Doing both would mirror twice and land back where it started.
    (6) **Sources are generated at 2x their mapped size** (`HAT_WRAP_SUPERSAMPLE`) so every sample
    is a downsample — the map stretches up to 1.50x at the brim's outer edge and compresses to
    0.83x at the crown top. Their ASPECT is derived from the geometry, so it is identical at
    capped and true resolution, which is what stops the mockup and the print being two different
    ratio-aware recomposes of one seed.
    Geometry was flood-measured off Printful's own templates (162068/162069/162070) and
    circle-fitted to inside 0.8px; the disc's circumference matches two crown-wall top arcs to
    2.7%, which is what proves each wall piece spans exactly 180°. **The disc's orientation could
    not be got from the template and needed a photograph** — a clock-face test pattern came back
    with 12 at the front, so the sheet's +y on the disc is the hat's front centre.
    **No `GENERATOR_VERSION` bump**: it consumes no `rng()` and does not touch `generateArtwork`
    — it is per-order render context like `sizeFrame`. `check-render-regression.mjs` passes on all
    **77** stored designs (0 changed), and every non-hat render path is **byte-identical** to the
    previous commit (24/24 hashes across 3 designs x 8 shapes, incl. `regions`, `mirrorX`,
    `legSymmetry`, `sizeFrame` and geometry-off).
    **Deploy render-service BEFORE the frontend** — it ignores an unknown field, so a frontend
    sending `hatWrap` against an old bundle would show a wrapped mockup and print a flat garment,
    with no version check to catch it. Same hazard as `density`, `mirrorX` and `legSymmetry`.
    Verified end to end on real Printful mockups at the real capped mockup size, all four faces.
  - **Two designs on one reversible garment, 2026-07-25** (Aaron's idea, raised while the
    hat above was being added — both faces printing the same artwork wastes the format).
    `PRODUCT_MOCKUP_CONFIG`'s new `secondaryDesign` block (bucket hat only) declares which
    placements a second design covers; `ProductPage.jsx` renders an optional second artwork
    slot for it (same `ArtworkPickerModal`, now targeted via `pickerTarget`), and
    `renderAndUploadPrintFiles` takes `secondaryDesign`/`secondaryPlacements`.
    Three things worth knowing before touching it:
    (1) **The render cache key had to gain a design discriminator.** All four hat face
    placements share one printfile (410), and the key was
    `printfileId:includeGeometry:layout` — so the inside would have collided with the
    outside's entry and been served the outside's render. The `:b` suffix only ever appears
    when a genuinely different second design is in play, so every other product's keys are
    untouched (verified: render routing byte-identical across all 11 pre-existing products ×
    3 geometry layouts, before vs. after).
    (2) **A secondary equal to the primary is treated as no secondary** (`isSameDesign`, not
    `===` — ProductPage builds the two objects separately). Both faces then share one render
    rather than paying twice for identical output. Verified all three cases directly against
    the real hat printfile spec: none → 1 render, same-design → 1 render, two designs → 2
    renders with the inside placements correctly on the second.
    (3) **It is deliberately absent from the mockup path and its cache key.** The mockup
    only requests `cfg.placements`, which excludes both inside placements, so a second
    design cannot change any preview pixel — listing it as a dependency would throw away an
    accurate mockup and cost the customer another 30–90s Printful round trip for an
    identical photo. The audit copy rides in `order_items.design_data` as a nested
    `secondaryDesign` key (that column is write-only, so this needed no migration and leaves
    every other product's row shape byte-identical).
- **JPEG print files: evaluated 2026-07-28, DEFERRED — print files stay PNG.** Don't
  re-derive this; the measurement is done. Real render of design `b6942c8f` (seed
  `1vsx8atp`) at the t-shirt front printfile (3150×5550, 17.5Mpx) through render-service's
  own bundled pipeline: PNG 4.39MB, JPEG 100 3.43MB, **98 2.20MB**, 95 1.45MB, 90 0.88MB.
  **The decisive finding: `@napi-rs/canvas` subsamples chroma at EVERY jpeg quality,
  including 100** — proven with a colour-only pattern where luma RMSE stayed 0.48 while Cr
  RMSE sat at 21.77, *identical* at q100/q98/q90. The library exposes `chromaSubsampling`
  only on its AVIF config; the JPEG path takes quality alone, so 4:4:4 is not reachable
  without swapping encoders. Consequence: **quality 98 is the wrong dial** — full-image
  RMSE moves only 1.86 → 2.38 across q100 → q85, so 98 costs 50% more bytes than 95 for
  0.1 RMSE. If this is ever revisited, 95 is the pick, not 98. Two reasons it wasn't worth
  doing now: PNG is already small on this artwork (smooth gradients compress well), so the
  saving is ~2.2MB per file rather than the order of magnitude JPEG gives on photos; and
  the error lands entirely on hard colour edges at single-pixel scale, which 150 DPI DTG
  almost certainly won't resolve. **Blockers if resumed:** `label_outside` is deliberately
  transparent so it must stay PNG (any switch is per-placement, never global), and nobody
  has checked whether Printful re-encodes what we send — one draft order with a JPEG file
  would settle that. Comparison artifact (crops chosen by measurement, wipe view at 1:1):
  https://claude.ai/code/artifact/8408d969-c3f6-477b-aa02-efd8ce712e53
- **Storage growth in `design-mockups`: found and fixed 2026-07-19** (the bucket had
  reached ~357MB — a third of the free-tier quota — 254MB of it print-resolution renders
  from Aaron's own test checkouts, uploaded under timestamped names by `render-print-file`
  on every Buy Now and never deleted; the other ~103MB is content-hashed mockup sources,
  deduped but never expired). Two-part fix: (1) `render-print-file` now names print files
  by a SHA-256 content hash (`print-<hash>-<printfileId>.png`) and skips the upload when
  the object already exists — repeat checkouts of the same design stop duplicating, and
  same-content-same-URL is the *correct* interaction with Printful's fetch-by-URL caching
  (the 2026-07-15 dedup gotcha only bites when different bytes reuse a URL). (2) A new
  `cleanup-storage` Edge Function (verify_jwt = false + `X-Cleanup-Key` shared secret,
  `CLEANUP_STORAGE_KEY` — same pattern/caveats as `RENDER_SERVICE_KEY`) sweeps the bucket:
  deletes print files older than 24h and mockup sources older than `MOCKUP_MAX_AGE_DAYS`
  (14 days originally; shortened to **3** on 2026-07-21), ALWAYS keeping
  anything referenced by a non-canceled order's `print_file_urls` (which includes label
  marks — those go through the content-hashed mockup path but end up in real orders).
  This deliberately supersedes migration 0010's "Storage is left untouched" stance — that
  reasoning holds for shared content-hashed files, but per-checkout print renders were
  never shared. Scheduled daily 4:41am via pg_cron + pg_net (migration
  `0014_cleanup_storage_cron.sql`; the jobs read the shared secret from Supabase Vault as
  `cron_internal_key` since 0023, so rotating means updating that and the
  `CLEANUP_STORAGE_KEY` function secret together). **0014 originally held the real key in this
  public repo, live from 2026-07-19 until it was replaced on 2026-11-04. Never write a secret
  value into a migration, comment or script: GitHub's scanning did not catch this one, because a
  plain hex string has no recognizable prefix. `scripts/check-no-secrets.mjs` now gates every
  deploy on exactly that, and `--ref=dabf0de` shows it failing on the real leak.** Storage deletion must go through the Storage API (deleting
  `storage.objects` rows directly orphans the underlying S3 objects), hence the
  HTTP-call-an-Edge-Function shape instead of pure SQL like 0010.
- `src/hooks/useMockup.js` — drives the *preview* pipeline (render → upload → Printful v2
  `mockup-tasks` via the `printful-mockup` edge function → poll → dedupe by camera angle →
  cache). Free, no money involved. One automatic retry on Printful's occasional transient
  "Internal Server Error" for AOP products. Exposes `elapsedSeconds` + `BUSY_STATUSES` for
  UI feedback during the 30–90s+ round trip.
  - **Global mockup-task rate limiting + graceful 429 handling, 2026-07-17.** Printful's
    real constraint on `POST /v2/mockup-tasks` is store-wide (2 requests/60s across every
    user, measured live off their `x-ratelimit-*` headers, undocumented) — the existing
    per-user Edge Function limiter (20/min) was never the binding one. `printful-mockup`
    now enforces a second gate matching that limit, keyed on a fixed sentinel user id so it
    reuses the existing `rate_limits` table as a store-wide counter with no schema change
    beyond one new RPC, `check_rate_limit_verbose` (`0011_global_rate_limit_retry.sql`),
    which also reports retry-after seconds — the plain `check_rate_limit` boolean isn't
    enough to tell a client how long to wait. A real passthrough 429 from Printful itself
    (if the proactive gate and Printful's own window ever drift) is normalized the same
    way, best-effort parsing `Retry-After` since Printful doesn't document this endpoint's
    429 shape. `useMockup.js` auto-retries on either case via a new `queued` status (added
    to `BUSY_STATUSES`) that counts down the reported wait and resumes automatically,
    bounded to 3 minutes total so a genuinely down Printful can't hang a customer forever.
    `ProductPage.jsx` narrates the wait instead of showing a bare error, and adds a "Buy
    without a preview" escape hatch (behind `ConfirmDialog`) reachable while queued, on a
    hard mockup failure, or from the disabled-Buy-Now hint — it calls the exact same
    `onBuyNowClick` the real button uses, unmodified: the print-file render already runs
    independently of mockup success, so only the Stripe line-item image differs (falls back
    to the product's stock photo, same as `heroImage` already did whenever `!hasMockup`).
    Verified: `check_rate_limit_verbose` exercised directly against the live DB
    (allow→allow→deny with correctly shrinking retry-after), edge function deployed clean,
    full app build passes. **Not yet live-verified against a real Printful 429** — that
    needs two rapid real mockup-task submissions through a signed-in session (~30-90s each,
    spends real quota) and no browser/session was available to drive one this session.
- **Real checkout** (`supabase/functions/create-checkout-session`,
  `supabase/functions/stripe-webhook`, `src/lib/checkout.js`, wired into
  `ProductPage.jsx`'s "Buy now" and a new `CheckoutSuccessPage` + `AccountPage` order
  history section): Stripe Checkout (hosted page, collects shipping address natively) →
  webhook confirms payment → submits the real Printful order. Schema:
  `supabase/migrations/0005_orders_schema.sql` + `0006_order_items_product_options.sql`
  (`orders`/`order_items`, owner-read-only RLS, **no client insert/update policy at all** —
  only the service role, used exclusively by these two functions, writes orders).
  - **Stale pending-order cleanup, 2026-07-17** (`supabase/migrations/
    0010_cancel_stale_pending_orders_cron.sql`): `create-checkout-session` always writes a
    `pending` orders row (and a real Stripe Checkout Session) before the browser ever
    reaches Stripe; if the customer never completes payment there was no expiry at all —
    these accumulated forever. A `pg_cron` job (`cancel-stale-pending-orders`, hourly)
    now cancels anything still `pending` 24h after creation, matching Stripe's own default
    Checkout Session expiry (no `expires_at` override is set, so past 24h the session
    can't be completed regardless — guaranteed abandoned, not just probably). Deliberately
    DB-only: the print/mockup files an abandoned order references are content-hashed in
    the `design-mockups` bucket and can be shared with other orders/live mockup previews
    (see `lib/printful.js`'s `uploadMockupSourceImage`), so there's no safe way to know a
    file is only referenced by one abandoned order — Storage is left untouched.
    **Applied directly via the Supabase MCP tooling, not `npx supabase db push`** — this
    project's remote migration history (`supabase_migrations.schema_migrations`, visible
    via `list_migrations`) is tracked under generated timestamp versions from that same
    path, not the sequential `0001`–`0010` local filenames (`npx supabase migration list`
    shows all local versions as unmatched against remote); local files exist for
    readability/history but `db push` would try to (re-)apply all of them and conflict
    with schema that's already live. Keep using `apply_migration`/`execute_sql` for schema
    changes on this project rather than `db push`, unless that drift is deliberately
    reconciled first.
  - **Store-wide purchasing kill switch**: `supabase/functions/_shared/storeStatus.ts`'s
    `isStoreEnabled()`, gated on the `STORE_ENABLED` secret (same instant-toggle pattern as
    `PRICE_MARKUP_PERCENT` in `pricing.ts` — `npx supabase secrets set STORE_ENABLED=false`,
    takes effect on the next request, no redeploy). Only pauses checkout: `printful-catalog`
    attaches `storeEnabled` to its single-product response (the one `ProductPage.jsx`
    already fetches, so no extra request), which disables Buy Now and shows "Store
    purchasing is temporarily offline" — browsing, mockups, the gallery, and the studio all
    stay fully operational. `create-checkout-session` independently rejects with a 503 if
    the flag is off too (defense in depth against a tab left open from before the flag
    flipped, not just trusting the client-side check). Unset/anything other than the
    literal string `"false"` means enabled, so a fresh project isn't accidentally locked
    out. No effect on the signed-out flow, which already shows "Sign in to buy" regardless.
  - `create-checkout-session` (`verify_jwt = true`): re-prices server-side against
    Printful's catalog (never trusts the client's price), validates quantity server-side
    (integer 1–10 — the UI's stepper cap, enforced again here since the value multiplies
    into the charge and the production run), inserts a `pending` order + item *before*
    creating the Stripe session, and stashes just the order id in the session's `metadata`
    (Stripe metadata caps at 500 chars — nowhere near enough for a design jsonb, so the
    design/print-file URLs live in our own DB row instead).
  - **Shipping + tax are charged at checkout** (2026-07-01, shipping calc reworked
    2026-07-02): `supabase/functions/_shared/shipping.ts` replaces the original single
    `SHIPPING_FLAT_CENTS` flat rate with a **weight-class × region rate table**, verified
    against Printful's real AOP shipping-rate tables — the flat $5.99 was checked against
    those tables and found to be losing money on almost every order (up to $6 on an AOP
    hoodie to Australia/NZ, every Canada order, every hoodie/sweatshirt/jacket order).
    Product weight class (`"light"` t-shirts/shorts vs. `"heavy"` hoodies/sweatshirts/
    jackets/joggers) is known automatically server-side since the product being bought is
    already known at session-creation time — no guessing there. Destination region isn't
    known that early though: true per-address dynamic shipping requires switching hosted
    Checkout to Stripe's embedded (Elements) Checkout, which also disables Apple Pay/Google
    Pay entirely (confirmed via Stripe's docs) — decided against that trade. Instead, Stripe's
    `shipping_options` offers one correctly-priced choice per region (US/Canada/UK/Europe/
    Australia-NZ) in the same session, and the customer picks whichever matches their own
    address — Stripe doesn't cross-check the selected option against the address they
    actually type, so an honest customer picking the wrong region is a known, accepted gap,
    not a bug.
    **Client-side region pre-selection, 2026-07-17** (`src/lib/regionGuess.js`): found live
    during pre-launch testing — the region list rendered with no relationship to the zip
    code the customer had just typed, which reads as broken even though it's the documented
    accepted gap above. Doesn't close that gap (still no cross-check), just makes the
    common case less confusing: guesses one of the 5 regions from
    `Intl.DateTimeFormat().resolvedOptions().timeZone` (no network call, no third-party IP
    geolocation — keeps the Privacy page's "no trackers" promise intact) and sends it to
    `create-checkout-session` as `guessedRegion`, which reorders `buildShippingOptions`'
    array so that region is listed/pre-selected first (Stripe pre-selects whichever
    shipping option appears first in the array). Falls back to the untouched US-first
    order for an unmapped timezone or no guess at all. Live-verified end to end 2026-07-17
    via a real UK test purchase (`STORE_ENABLED` temporarily flipped on for testing, still
    Stripe test keys + `PRINTFUL_SKIP_CONFIRM` set): shipping charged $5.99, exactly
    `RATE_CENTS.light.GB`; tax $0 (Stripe Tax isn't registered outside California, so
    international destinations correctly aren't taxed today — worth revisiting if
    UK/EU VAT compliance ever becomes a real requirement). The 4 non-garment starter products (tote bag, crossbody bag, pillow, bucket hat) aren't
    covered by Printful's clothing rate tables and are approximated as `"light"` pending a
    real look-up. `SHIPPING_FLAT_CENTS` still works as an emergency override to a single
    flat rate (or 0 to disable shipping entirely), same instant-toggle pattern as the
    markup, no redeploy needed — leave it unset to use the new table. Stripe Tax via
    `automatic_tax` (kill switch:
    `STRIPE_AUTOMATIC_TAX=false`), `tax_behavior: "exclusive"` on both the item and the
    shipping rate. **Requires one-time Stripe dashboard activation (Settings → Tax) or
    session creation errors** — see TODO.md. The pending order row's totals are estimates;
    `stripe-webhook` overwrites `subtotal_cents`/`total_cents` with Stripe's authoritative
    `amount_subtotal`/`amount_total` (which include shipping + tax) once payment completes.
  - `stripe-webhook` (`verify_jwt = false` — Stripe's caller carries no Supabase JWT, only
    a `Stripe-Signature` header, so auth here is the signature check alone, via
    `Stripe.createSubtleCryptoProvider()` + `constructEventAsync`, Deno's documented
    pattern since it has no Node crypto module). Idempotent on `status='pending'` guard,
    and the guarded update `.select()`s and checks the affected-row count — zero rows is
    not a PostgREST error, so without that check two *concurrent* deliveries of the same
    event could both pass the earlier status read and both submit to Printful; whichever
    claims the pending→paid transition proceeds, the other no-ops. The Printful recipient
    includes `session.customer_details.email` so Printful can send shipping/tracking
    notifications (Stripe receipt emails are a separate dashboard toggle — see TODO.md).
    Orders go through Printful's **stable v1 API** (ported from v2 2026-07-15 — v2's
    order pipeline fails any order with `label_inside`; see "Server-side print
    rendering"): `POST /orders` creates an unconfirmed draft by default, and a separate
    `POST /orders/{id}/confirm` actually charges/fulfills it; the webhook does both
    back-to-back since the customer already paid via Stripe.
  - **Edge-function auth gotcha, fixed 2026-07-01**: `verify_jwt = true` is NOT "signed-in
    users only" — the public anon key shipped in the JS bundle is itself a valid JWT and
    passes that gate (confirmed live: it reached `printful-mockup`'s logic before the fix).
    Any function whose work costs money/quota must ALSO verify a real user: `printful-mockup`
    now does the same plain-fetch GoTrue `/auth/v1/user` check `render-print-file` uses
    (not the SDK — see that function's bundle-timeout note). `render-print-file` also
    clamps width/height to ≤6500px so oversized requests can't OOM the 1GB Fly machine.
  - **`PRINTFUL_SKIP_CONFIRM` secret**: Printful has no sandbox/test mode at all — orders
    are real and billed regardless of which store id is used, completely independent of
    Stripe being in test mode. Rather than standing up a second "test store" (which
    wouldn't actually be safer — still real, still billed), this secret makes the webhook
    create the Printful order but skip the `/confirm` call, so end-to-end testing produces
    a real, inspectable draft that's never charged or produced. **Set while testing; unset
    before real customers can check out** — that single secret is the only thing standing
    between this and live order fulfillment.
  - **Live-verified** (2026-06-30): a full real run — Stripe test-mode payment (card
    `4242...`) → webhook signature verified → order persisted → Printful order created and
    visible as a Draft in the dashboard (`PRINTFUL_SKIP_CONFIRM` was set) — confirmed
    working end to end, not just builds-clean. API version pinned to `2026-06-24.dahlia`
    in both edge functions, matching the actual Stripe account/webhook destination (not
    guessed). Stripe's "Managed Payments" (merchant-of-record tax/fraud handling) was
    explored but is **ineligible for physical goods** — it's a digital-goods-only program;
    this account uses standard Stripe Checkout instead.
  - **Checkout branding pass (2026-07-16)**: the Stripe Checkout line item now carries the
    customer's actual approved Printful mockup image (`ProductPage.jsx`'s `heroImage` →
    `checkout.js` → `create-checkout-session`'s `mockupImages`, validated to an `https://`
    string before being forwarded to Stripe rather than trusted blindly) instead of a bare
    text line; the session sets `payment_intent_data.statement_descriptor_suffix:
    "CHROMAFORGE"` (so the card-statement charge is recognizable) and `custom_text.submit`/
    `after_submit` (small branded copy on Stripe's hosted page — deliberately no
    shipping/production-time claim, since none is verified/committed to elsewhere in the
    app). The Printful order itself now sends a `packing_slip` object (store name, the
    `apple-touch-icon.png` mark as `logo_url` — Printful's slip renderer wants a raster
    image, not the SVG wordmark — a thank-you message, and our own order id as
    `custom_order_id` for support correlation) — previously omitted, so Printful's own
    default (unbranded) slip shipped in every box. Deliberately deferred for later
    (Aaron's call, revisit if the store takes off): white-labeling Printful's own
    direct-to-customer shipping/tracking emails (still Printful-branded — would need
    `printful-webhook`, which already tracks status changes, to drive a Chromaforge-branded
    equivalent instead) and Printful's paid custom-packaging-insert add-on.
    **Real bug caught via a live end-to-end test the same day**: `packing_slip`'s
    `custom_order_id` was set to the full order uuid (36 chars incl. dashes) — Printful
    caps that field at 20 chars and rejected `POST /orders` outright with "Custom Order Id
    should contain at most 20 characters," so the order was never created even though
    Stripe had already charged the card (not an edge case — every order id is a uuid, so
    this failed every single checkout). Landed the customer on `CheckoutSuccessPage`'s
    generic "we hit a snag" failure state (see that page's handling of `status: 'failed'`).
    Fixed by stripping dashes and truncating to 20 hex chars; re-verified live
    (order id `707f0344…` → Printful draft `167236336`, `status: 'submitted'`, no failure).
  - **Page-leave guard during checkout, settled 2026-07-17 after two live-caught bugs.**
    `beforeunload` (warns on tab close/refresh/typed URL while Buy Now's async
    render→upload→session-creation is running) only fires on an actual browser-level
    unload — it does nothing for React Router's client-side routing (a `<Link>` click, or
    back/forward) since none of those unload the document, so the async work just kept
    running in the background regardless of what page the customer had navigated to.
    Confirmed live twice: a nav link click, then separately the back button, each showed no
    warning and each forced the browser to Stripe from the Shop page moments later. A
    capture-phase `click` listener (added, then deliberately removed same day) briefly
    plugged the link-click case with a `confirm()` prompt, but back/forward can't be caught
    the same way — `popstate` isn't cancelable and React Router's own history listener has
    already switched routes by the time any handler could run, so closing that gap for real
    would need React Router's data-router APIs (`createBrowserRouter` + `useBlocker`,
    this app uses plain `<BrowserRouter>`) — judged too large a routing migration for the
    payoff. Landed on a smaller, more honest fix instead: `ProductPage.jsx` tracks
    `isMountedRef` and skips the forced `window.location.href` redirect to Stripe if the
    component that kicked off checkout is gone by the time the async work finishes, rather
    than firing from wherever the customer has since navigated to. Once that consequence
    was eliminated, the link-click confirm() no longer had a real justification either
    (Aaron's call): an intentional click is a clear signal to leave, and warning on it while
    back/forward remains a silent zero-friction exit was inconsistent, so it was removed —
    `beforeunload` is the only remaining interruptive guard, kept specifically because a
    real unload kills the JS execution context outright (no graceful background-finish
    fallback exists for that one, unlike in-app navigation). Net state: no exit path can
    force an unannounced redirect to Stripe from an unrelated page anymore; a silently
    abandoned `pending` order is harmless and auto-cancels after 24h (see
    `0010_cancel_stale_pending_orders_cron.sql`), and Buy Now is always re-clickable.
  - **What a customer receives, and what Printful is told (audited 2026-10-14, after the first
    order from someone other than Aaron — Printful 180407498, a beanie).** Stripe emails the
    receipt (dashboard toggle, on since July). Printful emails shipping/tracking to
    `recipient.email` only if the store's customer-notification setting is on — the API cannot
    read that setting, so confirm it in the dashboard rather than assuming. The order emails
    Aaron gets, showing Printful's own costs, are owner notifications and never reach customers.
    Three things landed from the audit:
    (1) **Tracking on the Account page.** `orders.shipments` (0019) holds
    `[{ carrier, service, tracking_number, tracking_url, shipped_at }]`; the row shows
    "Shipped · Track package". `printful-webhook` fills it when an event arrives with Printful
    status `fulfilled`/`partial`, by reading the v1 order back — the v2 payload carries no
    shipments, and subscribing to Printful's shipment events would mean re-registering the
    webhook, which rotates `PRINTFUL_WEBHOOK_SECRET_KEY`. It is its OWN write, not part of the
    status update, because that update is skipped once an order is already fulfilled; a failed
    read returns 500 so Printful redelivers, and the status path is idempotent so a redelivery
    sends no second alert. Only https URLs are stored, and the page checks again before
    rendering an href. `scripts/backfill-order-shipments.mjs` (`--dry-run` first) fills rows
    the webhook missed; run once on 2026-10-14 for the three orders that had shipped.
    (2) **Retail prices go to Printful** (`retail_price` per item, `retail_costs` from the
    Stripe session's own totals). Without them Printful's international slips and customs
    paperwork use its wholesale costs. `retail_costs` is ignored unless EVERY item has a
    `retail_price`. Verified on an unconfirmed UK draft (180944787, deleted): accepted and
    stored. Not seen: an actual international slip, which only exists once an order ships.
    (3) **The slip logo is `public/packing-slip-mark.png`**, the mark as black lines on white —
    Aaron's pick of three (https://claude.ai/artifact/9tLd5U8BUed2n5VLxEVQGj). Slips print in
    black and white; the phone icon it replaced printed as a grey mark on a solid dark block.
    Printful fits every slip logo into a **175x117** box (read off its stored copy on a draft
    order), so the file is cropped tight: white margin in the file comes straight out of the
    mark's printed size. Printful copies the logo at order creation and may reuse what it
    fetched from a URL before, so a changed logo needs a NEW filename, live on the site BEFORE
    `stripe-webhook` points at it.
  - **UK/EU shipping carries a share of the item price; the pillow has its own rate
    (2026-10-14).** A sweep of all 20 products x 11 countries through Printful's free
    `POST /orders/estimate-costs` (no order created) found UK/EU orders losing money on most
    products: Printful charges us the destination's VAT (19-25%) and ~11% more for items made in
    its European facilities, while the customer paid the plain US price. Hosted Checkout fixes
    the item price before a country is chosen, so the extra rides on the region's shipping
    option: `REGION_ITEM_SHARE` (UK 23%, EU 25% of price x quantity), sized so UK/EU margins match
    US margins (Aaron's choice over break-even, ~6%/11%). The pillow was on the guessed "light"
    rate and lost money everywhere, including the US; it is now measured (`pillow` class, AU/NZ
    $38.99 at Printful's real $37.59 -- Aaron kept selling it there rather than restrict it).
    Terms says UK/EU shipping covers VAT. **Re-run the sweep if Printful's prices or
    `PRICE_MARKUP_PERCENT` change** (these shares and the sweep were sized at 42%; it has been 60%
    since 2026-11-06, ahead of a first paid ad test), rather than nudging the shares. Not addressed: NZ
    (15% GST, ~$1 average margin, shares a region with AU) and Printful's ~7% US sales tax on our
    orders, which a resale certificate in Printful's billing settings would most likely remove.
  - **Printful-failure-after-Stripe-success handling**: still not auto-refunded — a
    failure could be a fixable data issue (bad address, stale variant) that's
    resubmittable, not necessarily a "give the money back" situation, so this is a
    deliberate human-judgment-call gap, not an oversight. What *is* now built:
    `stripe-webhook` retries the Printful create/confirm calls once before giving up (same
    pattern as `useMockup.js`'s retry for Printful's occasional transient "Internal Server
    Error" — the created draft order id is tracked across attempts so a confirm-only
    failure retries just the confirm, not a second `POST /orders`, which would otherwise
    leave an orphaned duplicate draft), and sends an email alert
    (`sendOrderFailureAlert`, `npm:nodemailer` over raw SMTP against the same Hostinger
    mailbox used for Auth emails — needs its own `ORDER_ALERT_SMTP_*`/`ORDER_ALERT_EMAIL_TO`
    secrets since Edge Functions can't reach Supabase Auth's own SMTP config) so a human
    finds out promptly instead of stumbling onto a `'failed'` order days later.
    **Raw SMTP confirmed working from Supabase Edge Functions** (2026-07-02, live-tested
    via a throwaway `test-order-alert` function, since deleted) — Supabase's own docs
    recommend an HTTP email API (Resend) over raw SMTP specifically because serverless
    runtimes commonly block outbound SMTP ports, so this was a real open question, not a
    formality; settled by an actual received test email, not just a clean API response.
    Note for future debugging: `sendOrderFailureAlert` still fails silently by design (a
    broken alert channel must never block order processing) and only logs the error, so a
    regression here wouldn't be obvious without checking `stripe-webhook`'s logs directly.
  - Print files now ship at true print resolution via the Fly.io render-service (see
    "Server-side print rendering" below) — the earlier capped-browser-render gap here is
    closed, live-verified end to end (2026-07-01).
  - **Stored designs must be re-stamped with the current generator version before checkout
    (`withCurrentGeneratorVersion`, 2026-07-24).** Real live bug, found by audit: the
    artwork picker's Gallery tile and the Gallery's "Print this" hand-off passed a `designs`
    row's `data` through **verbatim** — stale `generatorVersion` included — while the mockup
    preview path (client-side `generateArtwork`) ignores that field entirely and renders with
    current code. So an older design previewed as a perfectly good mockup, then failed at Buy
    Now with render-service's 422 `generatorVersion mismatch`, *after* the customer sat
    through the 30–90s mockup round trip. At the time this was found, 13 of the 38 public
    gallery designs (every one saved before the v6→v7 bump) were mockup-able but unbuyable.
    Fixed by stamping the bundle's own `GENERATOR_VERSION` onto a stored row at the point of
    adoption (`ProductPage.jsx`'s `choices`), so the mockup, the print file, and
    `order_items.design_data` all agree. **This does not weaken the version check**: that
    check's real purpose is catching a render-service running older code than the browser
    bundle, so comparing client-code-version to service-code-version is exactly right —
    comparing a stored row's *age* never tested that at all. A genuinely stale service still
    fails loudly. Verified against the two real v6 rows: stamps to 7, preserves
    seed/colors/settings byte-for-byte, does not mutate the source row (it's React state).
    General rule: **any path that adopts a stored design back into the live render pipeline
    needs this** — see the `generatorVersion` clarification in the renderer section.

### Styling: Tailwind v4, fully migrated (not partial)
The whole app was migrated from SCSS to Tailwind v4 + a small custom-CSS layer — this was
the user's explicit call, made *against* an earlier instinct to leave the working UI
alone, because "do it now while the app is small." It's done and merged to `master`.

- `src/tailwind.css` — `@import 'tailwindcss'` (Preflight is **enabled**), the
  `--font-quicksand` token, the relocated Quicksand/Exo Google Fonts `@import url()`
  (must stay the first statement in the file), and the few app-globals Preflight doesn't
  cover (bg color, full-viewport sizing, the font stack/smoothing).
- `src/styles/components.css` — scoped custom CSS for everything utilities can't express:
  glassmorphism `backdrop-filter`, gradient borders/fills, `@keyframes`, GSAP-morphed SVG
  internals, complex hover states, and the themed `jscolor` color-picker popup (see
  below). Everything here is scoped under `.display-canvas` or the relevant hook class.
- **Every GSAP/JS selector hook (class or id) was preserved** through the conversion —
  utilities were added alongside hook classes, never replacing them. If you touch
  `DisplayCanvas.jsx` or `ColorField.jsx`, grep for `gsap.` selectors and
  `querySelector`/`getAttribute('data-color-id')` before renaming any class.
- `src/components/Logo.jsx` + `Logo.scss` are the **one intentionally unconverted**
  leftover — it's the vectorclash logo mark, currently unused, earmarked for a future
  About page. Don't migrate it speculatively before it's actually mounted somewhere (you
  can't verify a conversion against a render that doesn't exist).
- The `jscolor` third-party color-picker popup (opened by tapping a color swatch) is
  themed via `jscolor.presets.default` in `index.html` (background/border/radius/shadow —
  most of it) plus targeted `!important` overrides in `components.css` for the bits the
  library sets via inline style (close-button font/hover) or doesn't expose as a preset
  option at all (inner palette/slider corner rounding, via structural `:has(> canvas)`
  selectors since those elements are unclassed). If you resize the picker
  (`width`/`height`/`sliderSize`/`padding` in the preset), the slider-rounding selector
  (`[style*='width: 20px']`) and the close-button's `right` value are both keyed to the
  current preset numbers — keep them in sync.

### Serving & HTTP caching (`public/.htaccess`), 2026-07-28
Cache policy is declared in the repo, not inherited from the host. Found from a real
symptom (Aaron's phone intermittently loading an older build): Hostinger served
`index.html` with **no `Cache-Control` at all**, and no explicit freshness means browsers
fall back to *heuristic* caching (RFC 9111 §4.2.2, commonly 10% of the age since
`Last-Modified`) — so the longer a deploy had been live, the longer a returning phone
served cached HTML without even revalidating. Since `index.html` is what names the hashed
bundles, stale HTML pins the entire app to an old version. iOS Safari is the worst offender;
desktop hid it because tabs get closed and refreshed.
Three mutually-exclusive rules: `.html` → `no-cache, must-revalidate` (the ETag makes the
check a ~4KB 304); `/assets/*` → one year `immutable` (content-hashed, can't go stale);
everything else from `public/` → `max-age=3600, must-revalidate`, since those filenames are
FIXED across deploys (`createjs.min.js`, `jscolor.js`, `manifest.json`, `og-image.jpg`,
`models/tshirt/*`) and the host's 7-day default meant a change took a week to reach a repeat
visitor. The rules live in TWO files — `public/.htaccess` for html and the fixed-name
files, `public/assets/.htaccess` for the hashed bundles. Notes for anyone touching this:
- **`env=` conditions do not work on Hostinger.** The first version singled out `/assets/`
  in the root file via a `RewriteRule ^assets/ - [E=HASHED_ASSET:1]` var read back as
  `Header ... env=HASHED_ASSET`. That is correct Apache, passes locally, and **LiteSpeed
  silently ignores it** — measured live: hashed bundles came back on the generic one-hour
  rule. Hence the directory-scoped second file. Don't reintroduce `env=` here.
- **`<FilesMatch>` beats a bare `Header` even from a shallower `.htaccess`.** Apache
  applies every `<Files>`/`<FilesMatch>` section, from *all* levels, after *all* main-scope
  directives — so the child file's rule is wrapped in `<FilesMatch ".">` purely to get into
  the same phase, where being deeper makes it win. Unwrapped it loses to the root's section
  (verified: bundles served at one hour). `<FilesMatch>` also matches BASENAME only, which
  is why path scoping has to come from the file's location.
- **`Header set`, not `Header always`, on both positive-lifetime rules.** `always` also
  writes onto error responses — verified it put a year of `immutable` on the 404 below,
  which for a content-hashed (therefore stable) URL breaks that chunk permanently for that
  browser.
- A **missing** file under `/assets/` returns a real 404 (it used to fall through to the SPA
  fallback and return `index.html` as `200 text/html` where the browser expected JS — a
  blank page or an opaque "failed to fetch dynamically imported module"). `ErrorDocument
  404 /404.html` then routes that through a `.html` file **specifically so it inherits the
  no-cache rule**: LiteSpeed's built-in 404 page carries a ~15-month-old `Last-Modified`
  and no `Cache-Control`, and 404 is heuristically cacheable (RFC 9110 §15.1), so a browser
  could cache it for weeks — on a URL that by design never changes name. `public/404.html`
  is deliberately self-contained (no bundle, no webfont): it renders precisely when the
  app's own JS failed to load. Humans essentially never see it; client routes 404 through
  React Router's `NotFoundPage` instead.
- Verified against real Apache 2.4 serving the actual `dist/` — all four categories, the
  304, the uncacheable 404, and no duplicate `Cache-Control` — then **re-verified live with
  `curl -I` against chromaforge.app**, which is what caught the `env=` failure. Local green
  is not sufficient evidence here; LiteSpeed is a different server.
- Related, in `deploy.yml`: rsync uses `--delete-after`, not plain `--delete` (which means
  `--delete-during` and prunes the previous build's chunks while the new ones are still
  transferring, breaking lazy route loads for anyone mid-session during a sync).
- Already-stale caches heal on their own the first time a browser revalidates; no way to
  reach back and invalidate them.
- **Security headers live here too (2026-11-04):** HSTS (no includeSubDomains or preload, one
  year), `X-Frame-Options: DENY`, nosniff and Referrer-Policy, set bare at the end of
  `public/.htaccess`. Check them with `curl -I` on the live site, including a file under
  `/assets/`, for the same reason as the `env=` note above. A full Content-Security-Policy is not
  done: `renderWorker.js` runs createjs through indirect eval, so it needs `'unsafe-eval'` or a
  change there first.

## Current state / what's deployed

`master` is deployed (push triggers GitHub Actions → rsync/SSH → chromaforge.app). As of the
last push, live includes: the seed-based renderer (Phases 1–2 of the print pipeline), the
full Tailwind migration, a batch of ColorField drag-and-drop fixes (dead-zone hit-testing,
swap-instead-of-insert reorder logic, a perf throttle, a listener-leak fix) plus the
jscolor picker theming, the Supabase auth/save/gallery UI, and the Printful catalog/mockup
preview pipeline (Shop/ProductPage, `useMockup`) — confirm what's actually been committed
and pushed before assuming any specific recent change is live, this file tracks what's
*built*, not what's deployed.

**Chromaforge is live, 2026-07-17.** `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` are the
account's real live-mode values, `STORE_ENABLED=true`, and `PRINTFUL_SKIP_CONFIRM` is
unset — real customers can complete a real purchase and it will actually be produced and
billed. Verified with a real order the same day: a live Apple Pay checkout (session
`cs_live_...`) → `stripe-webhook` verified the live signature and flipped the order to
`submitted` → `printful-webhook` delivered a follow-up status event for the same order.
See `TODO.md`'s go-live sequence (steps 4–5) for the full sequencing/incident notes —
worth reading before ever rotating these secrets again, since a real exposure window
happened once already when the live secret key was set before its matching webhook
secret (caught immediately, zero orders affected, but avoid repeating the order of
operations).

Server-side print-resolution rendering is **built, deployed (Fly.io + a new
render-print-file Edge Function), wired into checkout, and live-verified** (see
"Server-side print rendering" above) — the print-resolution gap called out in the Merch
pipeline section above is closed. Ratio-aware generation tuning is also done (see
"Renderer: seed-based, not pixel-based" above).

**`feature/account-gallery-ui` merged to `master` and pushed 2026-07-05** — everything
that was gated on that merge (gallery/accounts, the print pipeline, ratio-aware
generation, site-wide entrance animations, the wordmark hover effect, the two-leg-canvas
geometry layout toggle, the mobile shop-carousel fix) is live on chromaforge.app now,
not just deployed-but-unmerged. Several more commits landed directly on `master` the same
day fixing real bugs found during live testing that followed the merge (a leaked
credential, checkout dimension validation, render-service memory/concurrency, an
off-center-geometry regression) — see this file's other sections and `git log` for
specifics rather than assuming this paragraph stays current for long.

**Real, live-tested checkout works end to end, including the previously-failing
label_inside products** (2026-07-15: live-site Stripe test checkout → ported v1
`stripe-webhook` → Printful order 166989163, zip hoodie with all 8 placements `ok` and
stable — the product/placement combination that used to fail every time on v2; see the
label_inside bullet under "Server-side print rendering"). The other six `label_inside`
products (hoodie, sweatshirt, mesh shorts, joggers, track jacket, crossbody bag) still
want a zero-cost draft-order test each before launch, but the failure mechanism is fixed.
`PRINTFUL_SKIP_CONFIRM` is unset and `STORE_ENABLED` is `true` as of 2026-07-17 — see the
"Chromaforge is live" note above. Operational gotcha proven live 2026-07-15: the
Fly render-service ships a frozen bundle of `src/render` — **it must be redeployed
(`flyctl deploy --config render-service/fly.toml` from the repo root) whenever
`GENERATOR_VERSION` bumps**, or every Buy Now fails with "generatorVersion mismatch."

A full pre-launch review + hardening pass landed 2026-07-01 (checkout shipping/tax, the
webhook race fix, the mockup-function auth gate, OG/meta tags with a pipeline-rendered
`public/og-image.jpg`, per-route titles, scroll-to-top, an error boundary,
`prefers-reduced-motion`, skeleton loaders, a route-enter transition). **The remaining
path to launch — ops steps, go-live sequence, and deferred code items — lives in
`TODO.md` at the repo root**; treat it the same way as this file (living facts, prune as
things land).

## Local setup (new machine / clone)

1. `npm install`
2. Create `.env.local` (gitignored, not in git) with:
   ```
   VITE_SUPABASE_URL=<see Supabase dashboard>
   VITE_SUPABASE_ANON_KEY=<the "publishable" key, sb_publishable_... works fine with supabase-js v2>
   ```
   Ask the developer for these — they're real project credentials, not regenerable from
   the repo.
3. `npm start` → Vite dev server on **port 5173** (not 3000 — `.claude/launch.json` is
   already corrected for this, but if it drifts again, 5173 is Vite's actual default).
4. Build/verify with `npm run build` before considering any change done.

## Working conventions established this project

- **Every surface showing the current active artwork reveals on the SAME shared timing —
  site-wide, always.** Not an instant swap, not a privately-tuned duration. Several surfaces
  display the same design at once (hero, MiniGenerator, SiteFooter, MobileNav, ProductPage's
  design tile, GalleryPage's empty state), so one revealing on its own schedule
  visibly desynchronises the page, and a surface that pops while its neighbours crossfade
  reads as a bug. Rules: trigger on `StudioContext.previewUrl`, **never** `currentDesign`
  (which changes the instant Generate is clicked — a small preview finishes in ~200ms while
  the studio's full render is still going, so keying off it reveals early and alone; this
  exact mistake was caught and rejected in both TshirtPreview and AboutBlob). DOM surfaces
  use `useCrossfadeImage`; don't hand-roll it. Timings come from `utils/motionTokens.js`
  (`DURATION_FAST` out, `DURATION_HOLD` blank beat, `DURATION_SLOW` in, `power2.inOut`).
  Canvas/WebGL surfaces can't use the hook, so they reproduce the beat from those same
  tokens and **crossfade instead of dipping out** — a persistent object vanishing for the
  hold beat reads as breakage (rejected in TshirtPreview, then again in AboutBlob) — offset
  by `DURATION_FAST + DURATION_HOLD` so they start and end exactly with the DOM surfaces.
  The hook's `instant: true` is a documented exception for surfaces hidden while the design
  changed (MobileNav), not a shortcut. TshirtPreview is the one legitimate variant: it sits
  beside the hero and syncs to DisplayCanvas's own `isLoading` via `waiting`.
  When these surfaces genuinely disagree in the wild, suspect the CANVAS first — it is the only
  one of them not guarded against a stale async result; see "The studio canvas is the one
  active-artwork surface with no staleness guard of its own" above.
  **This extends to a surface's COLOUR, not just its images (2026-08-11, Aaron's ask).** The
  mini-generator's panel carries a 2px hairline along its top edge — the `.cf-spectrum-line`
  treatment from under the wordmark, but built from the active design's own palette
  (`.mini-palette-edge`, `PaletteEdge` in MiniGenerator). Four things worth not re-deriving:
  (1) **The palette comes from `gradientBackgroundConfig.colors`, never `design.colors`**
  (`render/resolvedPalette.js`). The stored field is a design's *identity* and is EMPTY for
  every auto-palette design and a single entry for a monochrome one — reading it directly
  leaves the most common case with no colours at all.
  (2) **It rides `previewPalette` (new StudioContext state, set in the same `.then` as
  `previewUrl`), not `currentDesign`** — the same rule as above, for the same reason: the design
  changes on click, a full render before the image it belongs to.
  (3) **The recolour is a real crossfade of two stacked layers**, because a CSS gradient can't
  be transitioned between arbitrary stop lists. The incoming layer's tween is started from a
  **layout** effect on the hook's `incoming`, which is what puts it in the same frame as the
  image's own tween — a passive effect commits a render later and the two curves visibly
  separate (measured mid-fade: 0.747 against 0.837; after the fix they are identical at every
  sample, 0.026/0.511/0.974).
  (4) A `useCrossfadeImage` consumer gets this beat for free by watching `incoming`; anything
  else has to reproduce it from `motionTokens`.
- **An entrance animation must never be applied to a WRAPPER around a `backdrop-filter`
  surface** (2026-08-11, real bug, Aaron: the mini-generator's glass "doesn't show the artwork
  correctly behind it at first but then it settles"). Any ancestor with `opacity < 1` (or a
  transform/filter) becomes a **backdrop root**, and a backdrop-filter can only sample what is
  painted inside its own root — so a wrapper holding nothing behind the panel leaves the filter
  with an empty backdrop: the artwork shows through sharp and unblurred for the whole animation,
  then snaps to frosted when it ends. MobileNav put `fade-slide-up` on the padding div around
  MiniGenerator; it now passes the animation down via the widget's `style` prop. Verified in
  Chromium: an ancestor's opacity kills the blur, **the element's OWN opacity does not** — which
  is why moving the animation down one level is the entire fix, and why the floating variant can
  animate its own opacity freely. The footer was never affected (its wrapper doesn't animate).
- **Verify every styling/behavior change against a live baseline** — computed-style
  diffs, screenshots, and actual interaction tests (drag, click, toggle), not just "it
  builds." This caught several real bugs (clipped pointer indicators, dead-zone hit
  testing, a reorder-logic bug) that a build-only check would have missed.
- Prefer fixing root causes over hardcoded magic numbers — e.g. the close-button width
  fix uses `left`/`right` anchoring so it self-adjusts if the picker is resized, instead
  of a fixed pixel width that would drift out of sync.
- Don't migrate/touch code that isn't actually exercised yet (see Logo.jsx above) — you
  can't verify a change against a render that doesn't exist.
- **A route's loading state must reserve the height its content will occupy — and the
  SUSPENSE FALLBACK is the half that actually shows the footer** (2026-08-22, Aaron: on the
  product page "right before the products load in you see the footer", then it "pops out of
  view"). Every route under SiteLayout is `React.lazy`, and the boundary's fallback was
  `<PageContainer title="Loading…" />` — an empty main. `min-h-dvh` + `flex-1` then parks the
  footer at the bottom of the VIEWPORT for the length of the chunk download. Measured on the
  production build at 1280x800 over throttled 3G: **footer top 471px on /shop, /gallery AND
  /shop/:id alike**, then 2228 / 1892 / 1308 in one frame. Fixing only the page's own fetch
  (the first attempt) left this untouched, which is why it still looked identical to him.
  `components/ui/RouteSkeleton.jsx` now supplies a per-path placeholder to that fallback, and
  ProductPage renders the **same component** for its own catalog-fetch phase — so blank →
  chunk → fetch → page is one continuous height. After: the three store routes go straight
  from blank to their final height, footer never on screen.
  Six things worth not re-deriving:
  (1) **It must stay cheap to import.** SiteLayout imports it eagerly, so anything it pulls in
  lands in the main bundle — exactly what the lazy routes exist to avoid. Hence
  `SHOP_TILE_COUNT` is a literal instead of `STARTER_PRODUCT_IDS.length` (that import would
  drag `lib/printful` and the whole render pipeline in), with a dev-only `console.warn` in
  ShopPage guarding the drift. Verified: the entry bundle is byte-for-byte the same size and
  RouteSkeleton splits into its own 1.61 kB gzip shared chunk.
  (2) **The fallback is matched on `pathname`, not chosen per `<Route>`** — the boundary sits
  above route matching, and by the time a route element could pick its own fallback its chunk
  has already loaded and there is nothing left to show.
  (3) **Over-reserving and under-reserving are not symmetric, and the generic routes need
  both.** Under-reserving leaves the footer on screen and throws it off; over-reserving makes
  it RISE into view when the content lands — the same jolt in reverse. So the bare generic
  skeleton is small (main 392 against checkout-success's and 404's real **403** — those two
  now never move at all) and `GENERIC_BODY_MIN` only lifts it for routes reliably taller than
  a viewport: terms/privacy start the footer at 1372 and only grow, /account is tuned to its
  signed-out floor (772) so signing in can only push it down.
  (4) **ProductPage's skeleton geometry is exact by construction on desktop**, because the
  `aspect-square` hero in the 3fr column dominates the height: **0px shift at 1280** across
  five products, −11 at 768, +4 to +90 at 390 where the stacked purchase column contributes
  and the size-chip row's real wrap depends on a per-product size count (3 to 11) nothing can
  know before the fetch. That residual is ~1000px below a phone's fold.
  (5) **Chip WIDTH is as load-bearing as chip height** in that skeleton: placeholder chips at
  `w-14` wrapped the row at 390 and over-reserved 46px; the real chips are `px-3` around one
  or two characters.
  (6) **Gallery's own remaining 80px was the infinite-scroll sentinel**, not the grid. It is
  reserved during the skeleton phase, gated on `!hasMore`: `hasMore` is set when the ROWS
  land, which is before the thumbnails preload and the grid reveals, so an ungated spacer
  double-counts with the real sentinel for that window and overshoots by the same 80px it
  exists to save.
  `SkeletonFadeOut` crossfades the product skeleton out over the arriving page (measured:
  opacity 1 → 0 over 500ms with the document height pinned at 1637 throughout), matching what
  Shop and Gallery already do. It needs two rAFs before flipping to `opacity-0` because it
  MOUNTS at the moment of the swap — an element that mounts already transparent has no
  previous painted value to transition from, the same reason FadeImage defers its own reveal
  twice. Shop and Gallery can express the same crossfade as a plain class swap because their
  placeholder is already mounted and visible.

### v2, the Proof redesign (branch `v2`, folder `chromaforge-v2`, started 2026-12-23)
Aaron committed to it on 2026-12-23. The site before it is tagged `v1`. New pages are built in `src/v2/` on the
existing contexts, lib and render code, one page at a time, and replace the old ones when better; dead code is
cleared at the end. The design reference is the mockup on branch `proof-redesign` (`src/film/`): copy the look,
not the code. Rules worth keeping:
- **`src/v2/tokens.js` is the only place a color, size, timing or curve is stated.** CSS gets them as variables
  through `V2Root`; script imports them. `scripts/check-v2-style.mjs` (in `npm run check`) fails on anything else.
- **`/style` is the style guide, made of the real parts** (`parts.jsx`, `motion.jsx`). A page that needs something
  a part can't do changes the part.
- `Fold` scrolls its own scroller up as it opens, or a section at the foot of a panel opens out of sight. `Menu`:
  the bar you pick grows into the page. `Undo` replaces "Are you sure?".
- `inkOn` picks black or white by contrast. The videos' `inksOf` is copied in `ink.js`; they join later.

**The studio (`/studio`, `src/v2/StudioPage.jsx` + `src/v2/studio/`); v1's is at `/v1/studio` until v2 goes live.**
`usePiece.js` makes the artwork (one picture per press), `plate.jsx` prints it, `panels.jsx` holds the controls,
`files.js` makes every download. Rules: the panel shows the piece on screen and only an edit makes its settings
yours; a loaded or saved piece never goes through `pinned` (it would redraw differently), new work always does;
with no colors chosen `pinned` writes down 4-6 (one in six: 3) dealt by `render/dealColors.js` from the seed, NEVER the background's own three
(2026-12-25: every layer then had only those, and 43% of new pieces came out in one color against v1's 12%; now 14%);
a design from before the lattice model gets `model: 'lattice'` with its first lattice edit; "Reset shapes" (etc.)
and "Reset everything" act at once with an Undo, and keep the seed. Phones: the artwork is the whole screen, one
panel lies on it, and dragging a slider clears everything else away.

**Product pages (`/shop/<id>`, `src/v2/ProductPage.jsx` + `src/v2/product/`); v1's are at `/v1/shop/<id>`.**
One page for every product, from its own data. `order.js` holds every choice and turns it into print options; the
photos, the panels and the order all read that, so what is bought is what was shown. Its request to
create-checkout-session was compared field by field with v1's on nine products (12/23): the same, except that v2
sends compact designs (3 KB against 430 KB). Rules: no size starts picked (v1 started on the first, so 2XS could be bought
unnoticed); any choice turns the photo to the side it shows on; with the photo scrolled away, a small one glances
in; there is no Printful preview step, only the calibrated photos (a version without them shows the stock photo and
says so). A new product needs nothing here beyond its config; `dims.jsx` can draw its measurements on the front photo.
A piece's name comes from its seed (`nameOf`), or from its gallery title.

**The shop (`/shop`, `src/v2/ShopPage.jsx`; v1's is at `/v1/shop`).** Every product in the one piece, with a bar at the
foot that makes a new one from anywhere on the page. `product/Card.jsx` follows the piece only while near the screen, and
turns round when pointed at. The filter is `?type=`, as in v1. `piece.js` (`useWorn`) is the current piece with Generate
and Shuffle for any page that is not the studio; `Footer.jsx` is every page's but the studio's.

**Waiting looks one way in v2: `Making` (parts.jsx).** Squares in the new piece's colors come and go on the picture (on a
product, only on its fabric) until it lands in squares of its own. The bar that swept across was rejected (Aaron,
2026-12-23: too slow, inconsistent, "doesn't look like it fits with everything else"): nothing in v2 sweeps.

**Home (`/`, `src/v2/HomePage.jsx`; v1's is at `/v1`).** The hero is the studio's own plate with everything a piece is made
of under it: each layer is a picture of itself and a button that rerolls it, each color changes to one that suits the
rest (`recolor` in studio/reroll.js). `Shirt.jsx` is the 3D tee without v1's glitch, sparks or charge. The visit's opening
piece now has its dealt colors written down (StudioContext), so changing one of them moves no shape. `/?id=` goes to the
studio. `scripts/check-leaks.mjs` and `check-hero-build-race.mjs` still drive v1's hero: point them at `/v1`, or retire them,
at the cleanup.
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
v1 is only at `/v1`, `/v1/studio`, `/v1/shop(/:id)`, `/v1/gallery`, `/v1/account`. Worth not re-deriving:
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
(5) Auth messages: AuthContext's `notice`, shown by Header as a Note; the old Toast is hidden wherever `.v2` is.
(6) Terms/Privacy render the v1 pages' text restyled by legal.css: one copy of the legal words. Privacy gained a line
about the page kept for signing in; its date must be checked when v2 goes live.
(7) Not found: the address, hashed to eight characters, is a seed; the raw text is never shown.
(8) The visit events' names are a fixed list in the database: a new one needs a migration first.
**People are round (`src/v2/Person.jsx`, Aaron's pick, 2026-12-23).** An avatar is an emblem on a solid color, in a
circle; a piece's emblem is always bare and nothing else is round. Never loaded: drawn from the user id plus the `v`
number in their stored `avatar_url`, which changes on every "New avatar". So everyone already has one, the live
site's stored pictures are untouched, and nothing needs backfilling. "New avatar" still uploads an old-style picture
because v1 shows it; once v1 is gone it only has to write a new `v`. Its colors are a frozen copy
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
**The v2 test suite is `npm run test:v2` (`tests/`, 2026-12-23): about six minutes, Chromium, WebKit and Firefox.**
It builds to `dist-test`, serves it on 5197 and runs `travel` (every page to every other), `leave` (going mid-action),
`broken` (each request failing or slow), `odd` (old, empty and hostile rows), `setups` (sizes, reduced motion, no
WebGL, no OffscreenCanvas, storage off/full/nonsense, offline, a deploy, two tabs), `keys` (Tab, names, focus),
`orders` (all 20 products, plain and with every option changed, against what `/v1/shop` sends, and through the
server's own `validatePrintJobs`) and `roam` (random presses; the seed it prints replays the visit). `-- quick`
and `-- <part of a name>` narrow it. Everything behind the site is a stand-in in `tests/site.mjs`, so a test may save,
delete and buy; only Printful's catalog is real, kept a day. `orders` goes when `/v1` does. Not in CI (needs browsers
and `.env.local`). What it found and why it matters later:
- `Making` reached for a canvas it does not draw under reduced motion: Home crashed for those visitors on a slow piece.
- A chunk aborted by LEAVING a page looks like a missing one, and `lazyWithReload`'s reload cancelled the visitor's own
  navigation (WebKit). It waits out a page that is being left now.
- `useSheet` (parts.jsx) owns a sheet's focus and Escape: a new one needs `data-sheet-title` on its heading and
  `data-opens` on its button.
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

**The studio's artwork is never small (Aaron, 2026-12-24: "there should never be a state where the artwork is
tiny").** Under 1280px wide, or in a window squarer than 6:5, it uses the phone's layout: the artwork fills the
window and the controls are a card on it, at the side from 760px up (`useOver` in `phone.js`, `.over` in
`studio.css`). `tests/window.mjs` drags every page from 1500 to 330 and fails if anything lies over anything else.

**v2 is on https://v2.chromaforge.app for phone testing (2026-12-24): `scripts/deploy-v2-test.sh`.** Its folder,
`public_html/v2-test`, lies inside the live site's, so `upload.yml` on master must carry `--exclude=/v2-test/` or the
next live deploy deletes it. Real accounts and gallery; `track.js` counts no visits there; not indexed. Google
sign-in needs `https://v2.chromaforge.app/**` in Supabase's redirect URLs. Remove all of it at launch.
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

**Lattice's symmetry modes (2026-12-27).** Aaron: Lattice "at full symmetry just doesn't look great", then, some rounds in, "just
go with what makes the best shirt". Two causes. The rings are drawn outermost first, so each covers the lines that join it to the
next and they lie on each other like plates; and over 200 panels stack 50 to 60 deep, so the colors average out. New pieces also
always came at Symmetry 0 (300 of 300 dealt), so Generate never showed any figure at all.
- **What ships:** `geometry.symmetryMode`, Lattice only. Crystal (long crystals from one middle, tilted), Sails (straight strips
  from spoke to spoke, each lying over the next) and Kaleidoscope (a few big triangles turned and mirrored, cutting through each
  other). The seed deals the mode and the level, each on its own stream, and both are written down, so nothing saved says
  'random'. Over 4000 seeds: loose 26%, Crystal 29, Sails 32, Kaleidoscope 13. A mode picked by hand is never dealt loose. A
  visitor whose saved studio settings held the old default of 0 is moved to the dealt level once (`symmetryDealt`).
- **Why those three:** 24 artworks on the tee, names hidden. He would wear Crystal 19, Sails 17, the loose shapes 13, Kaleidoscope
  6, the original at full Symmetry 2. Kaleidoscope stays for pictures and flights. The flattest and least colorful quarter of
  the shirts was picked least whatever the figure.
- **Crystal is tilted on purpose.** Straight on it is more even, but puts a hard line down the middle of a shirt.
- **Tried and dropped, do not re-propose:** nested stars (woven, gem, mixed, open); the same web with panels that fade, swap,
  cut, or show through; rings at different heights (fold, linked, crease) and Rays, which was built and tried in the studio,
  then with the original below 7 sides; Ribbon and Iris; and the modes on Mosaic, Flower and Golden, which "destroy everything
  unique about the other modes".
- **Checked:** 294 of 294 saved pieces unchanged; flights of the original and the other styles identical to the live ones; the
  SVG the same as the picture. The flight's slowest frames are 8-15 ms against the original's 24-32. No version bump: no
  existing piece changes.
- **Loose went from 1 in 4 to 1 in 2 (2026-12-28).** Aaron: the modes "pop up on default nearly all the time now". Half and half
  "for now"; the number is `LOOSE_CHANCE`. Studio Shuffle still always shows a mode when it picks Lattice.
- **Symmetry 0 is the default again (2026-12-28, later that day).** Aaron: "the original lattice at zero symmetry should be the
  default again as i was expecting", the modes being there by hand and in Shuffle. `LOOSE_CHANCE` is gone. A browser that held the
  dealt default ('random' with no mode picked) goes back to 0; a mode or a number someone chose stays (`symmetryLoose`, which
  replaces `symmetryDealt`).

**New pieces' colors are less alike (2026-12-29).** Aaron: "a bit too uniform with our curated palettes so often coming up".
- Curated palettes: 40% -> 20% of Generate. Shuffle rolled for one twice (its own 45%, then Generate's 40% on a miss), so 67% of its
  pieces had one; now one roll, 20%. Over colors someone chose, Shuffle swaps them for a palette 20% of the time, not 45%.
- Dealt colors: one recipe made them all (90% of colors over 0.8 saturation, 80% within 0.42-0.68 lightness). Now six `LOOKS`:
  wheel, spark, split, deep, pale, dusty. Hues are dealt on a painter's wheel: evenly round the screen's, a fifth were neon green.
  Dark yellows become brown or deep green.
- Measured on 200 dealt pieces, the same seeds before and after: mostly green 21% -> 10%, one color (80% of the chroma within 60
  degrees of the painter's wheel) 16.5% -> 14%. A first version with narrower hue gaps raised one-color pieces; keep the gaps wide.
- **One color's reroll, and the studio's suggestions** (`suggest` in studio/reroll.js, same day): it was the same five every time, 31%
  of them green. Now new ones on every call: in the gaps between the set's hues on the painter's wheel, vivid, deep, light or dusty,
  leaning to what the set already is, and never close to a color that is there. 15% green; 100 presses gave 100 colors. The studio's
  five hold still while the tray is open.

**A flight left while it was being made ran on for good (2026-12-29).** `tests/contexts.mjs` failed now and then ("7 still counted").
Not slow freeing: bare WebGL canvases left 0 of 30, flights left early up to 13 of 30, for as long as the tab was open. The preview
lets go of its renderer, then waits for the scene's `ready` before disposing it; the nebula's bake (`prepare` in nebula3d.js) was
waiting on a fence that a lost context never signals, asking hundreds of times a second (Chromium too). It stops on a lost context
now. The check leaves at a different moment each visit and counts timers afterwards: it fails on the old build every time.
Not the cause: three's `compileAsync`, whose 10ms checks end by themselves.

**Flower, Mosaic and Golden (2026-12-29).** Aaron on Flower: "isn't producing compositions that i'd want to wear... the overlapping
looks weird and ruins the colors". Its circles stacked about 3.5 see-through panels deep, landed anywhere, and the whole layer was
then laid on the background in one of eight blends, several of which nearly hid it.
- **Flower is clear** (`geometry.petals: 'clear'`, `buildClear`, geometry in `flowerFigure.js`): the original's circles by the
  original's rules, every circle whole, one panel in every spot. Small circles cover big ones instead of blending.
- **Balance:** 16 layouts a seed, the least `lopsided` kept (weight near the middle, no empty side, something in the middle).
  Mosaic has the same (`geometry.mosaic: 'balanced'`); only the winning layout is colored, or it takes 55 ms instead of 11.
- **Traced circles** (Flower only): the pattern carried on as thin circles behind the filled ones, on 60% of pieces, half of those a
  full web. 1 to 1.5 mm wide on a tee. They are the figure's own construction; Mosaic has no such thing, so it gets none.
- **How the layer is laid** (`geometry.lay: 'dealt'`, all three): half solid, half a subtle blend (screen, lighten, overlay on dark;
  multiply, overlay on light). Always solid was "too far"; hard-light is as bold as solid, soft-light vanishes. Lattice untouched.
  **Rolled back the same day** (Aaron: the shapes were too opaque against the background): new work is `lay: 'any'`, one of all eight
  as before. He looked at soft-light on and off, side by side, and kept it: "actually fine". `'dealt'` stays in the code for
  pieces saved in those hours.
- The three keys are absent on saved pieces, which means the old look. Picking a style or rerolling shapes writes today's.
- **Tried and dropped, do not re-propose.** Flower: slim petals only (Inlay, Bloom, Filled), petals cut to fit or tucked (broke the
  figure), wide or sheer petals, petal fragments round one whole flower, solid discs, nested circles, broken rings. "Things looked
  better made from circles." Golden: groups of spirals and other cuts; its shapes are "fine".
- No version bump: no saved piece changes. The Fly service has to have it before the site.

**The studio's Play/Pause has a corner of its own on phones (2026-12-29).** With the controls away, name, Pause and Generate shared a
line: "just too packed". It is upper left on the artwork whether the panel is out or away, so it never moves. The Save, Download,
Wear it row was looked at the same day and stays.

**Chaotic colors are back (2026-12-29).** Aaron, looking at a v7 piece with no colors saved (`qos0t1c0`): "i kinda miss the full
chaos like this". With an empty `colors` every shape takes three random colors of its own. v2 writes every new piece's colors down
(2026-12-23), so nothing new could look like that any more; nobody had decided it. "i did not realize how important this was to my
original intent."
- `geometry.coloring`: absent or `palette`; `wild` ("Shapes": each shape three random colors); `chaos` ("Everything": background,
  stars and nebula find their own too). Colors come from streams of their own (`wild...` keyed by the shape's first draw,
  `<seed>-chaos-<colorSeed>`), so switching moves nothing, and 303 stored designs were unchanged. The colors on file stay as they
  were, so None brings them back. `colorSeed` is Reroll's.
- **A chaos piece's bar shows colors found in its picture.** It first showed the background's three, which the shapes can cover:
  "it feels odd showing the color palette bar... if none of those colors are even present". `render/foundColors.js` finds them
  (OKLab cells, by how far each stands out, largest first), as many as the piece has on file, NOT a fixed number: in Lattice and
  Golden the number of colors moves shapes, so taking the found ones with another number would jump. Changing one moves the row to
  Shapes. They are kept as `found` beside the design (saved rows, recent pictures, the session), never in what draws it and never in
  an order. Stored ones are checked: a string where a color should be took the whole gallery down in the test.
- **Generate does what the row says, only Shuffle deals chaos** (1 in 5 Shapes, 1 in 8 Everything). Tried and rejected the same day:
  Palette / Wild / Chaos / Random ("random wild and chaos seem pretty much the same"), and None / Shapes / Everything with
  Generate dealing it now and then ("if you have none selected it feels odd to change it sometimes"). "Shuffle is meant to bring the
  chaos."
- `tests/chaos.mjs` covers it. Known and left: an order's emblem in Account uses the background's colors for a chaos piece, unless
  that piece was already seen on the visit, since orders do not carry `found`.

**The star styles were tuned to sit with Photo (2026-12-31).** Aaron: Photo on all three telescopes is "perfect as is", he loves all
the styles, "but some of them are a bit too silly to fit the style of the site".
- **What was wrong, on real art:** they read as icons. Lens was a radar target, Echo a wifi signal, Orbit an atom, Mirror a camera
  badge, Pixel a game sprite. Three faults in common: flat hairline spikes where Photo's taper and ripple, no glow (so the core was a
  bullseye), and extras as strong far out as close in.
- **Now every style is Photo's `aura`, `beams` and core,** and only the halo differs. Chord: chords strung from spike to spike, so the
  edge curves in. Mirror: soft glass with a fine rim. Orbit: points of light with trails. Echo: waves brightest where they cross a
  spike. Pixel: a halo coming apart into blocks. Spiro: four curves, not seven. Lens: one thin ring with light smeared along it, each
  star's own. Photo is unchanged to the pixel. Ripple now works on every style, so its slider is always there.
- He chose from two takes of each, drawn live on gallery pieces: https://claude.ai/artifact/EdEkrHufSCXftYYbE5arpp (its `stars.js`
  has all fourteen). Chord was the close one: he also likes the old nested squares and hexagons, and took the new one "so the entire
  set has the same level across the board". The old chords are in git before this date.
- **Saved pieces change with it** (his call). Stars only: `check-render-regression.mjs` shows nothing else moved, and it cannot see
  this change, since it compares settings and not drawing. 10 public pieces had a style other than Photo; only those need thumbnails.
- Tried and dropped before he saw them: ticks along each spike (thorns), bars across the spikes (a TV antenna), a twelve-lobed Spiro
  (a cobweb), open petals (a doily).
- Mockup and print are closer than they were: the light in a star at mockup size against print size went from 12% apart to 3% for Chord,
  17% to 2% for Orbit, 13% to 4% for Spiro (Photo is 3%). Each style now costs about what Photo does to draw.

**A chaos piece's tile in the studio's recents could stay blank (Aaron, 2026-12-31).** Its thumbnail was kept under a key without the
found colors, which arrive a moment after the piece, and looked for under the key with them. `recentDesignKey` leaves them out now: they
do not change the picture. There since chaotic colors went live (12/29). `tests/chaos.mjs` looks at every tile after picking Everything.

**A shop card that had turned to its back could not turn round again (2026-12-31).** Found by `tests/roam.mjs`, live since v2. The
store keeps 48 finished photos and freed the oldest whoever had it up. A card takes a cached photo without asking for it again, so
what it shows can be the oldest there is: the whole shop in one piece, three products, then the shop again was enough for seven cards.
- **A photo is in use while it is being asked for or is up** (`keepInstantMockup` in the store, `useKeptPhotos` in the hook: a slot
  for each thing a surface shows, taken as the photo lands, let go of when the next replaces it or the surface leaves). Only the rest
  are freed, a second later, so nothing still drawing loses its picture. The limit is still 48: a page shows at most about 40.
- `tests/photos.mjs`, Chromium, WebKit and Firefox. It was seen to fail on the old code (7 cards stuck) and on a version that never
  lets go (316 photos after six pieces; 48 now). **A first version of it passed on the old code**: the order photos are made in decides
  whether the fault shows, so the test holds back the other sides until the cards' own photos are the oldest.
- `useInstantMockupSet` (v1's filmstrip) had the same fault and no users, and is gone.
