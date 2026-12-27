# Chromaforge

**Live at [chromaforge.app](https://chromaforge.app).**

A generative art studio that turns procedural, space-themed compositions into
shareable designs, looping animations, and real printed merch. Generate a piece,
save it to your gallery, preview it on a product, and buy it — the print file that
goes to production is the same deterministic artwork you approved on screen.

## Features

### Studio
- **One-click generation**: layered gradients, nebulas, star fields and geometric structures
- **Controls for every layer**: colors, shapes, stars, nebula and finish, each with its own reroll
- **Share links**: a piece is a tiny JSON config; anyone with the link re-renders the same artwork
- **Downloads** up to 8K, and the shapes as SVG

### Animation
- A real-time three.js flight through the piece's own layers, in a seamless loop
- **MP4 export**, fully client-side via WebCodecs + mp4-muxer

### Accounts & gallery
- Email/password and Google sign-in (Supabase Auth)
- Save designs, browse the public gallery, like designs, reload any saved design
  into the studio

### Merch
- Product photos wearing your piece, made in the browser from measured maps of real product photos
- Per-order options (geometry placement per print area, layout for two-leg garments)
- Stripe Checkout (cards, Apple Pay / Google Pay), automatic tax, region-based shipping
- Fulfillment through Printful, with order history and status tracking in your account

## How it works

The renderer is a pure deterministic function of `(seed, colors, settings, width,
height)`. A design is just `{ generatorVersion, seed, colors, settings }` — a few
hundred bytes — and every surface re-renders it fresh at its own resolution and
aspect ratio: studio canvas, gallery thumbnail, product mockup, and the actual
print file are sibling compositions from the same seed, not scaled copies of one
bitmap.

| Piece | What it does |
|---|---|
| `src/render/` | Seeded PRNG + pure generation/compositing (React-free) |
| `src/components/Canvas/` | Per-layer generators and renderers |
| `src/v2/` | Vite + React 19 app; its style guide is at `/style` |
| `src/animation3d/` | three.js flight (lazy-loaded chunk) |
| `supabase/` | Postgres schema/migrations, Auth config, Edge Functions (checkout, webhooks, mockups, rate limiting) |
| `render-service/` | Node + `@napi-rs/canvas` service on Fly.io that runs the *same* renderer bundle at print resolution (mobile browsers can't allocate print-size canvases) |
| `scripts/` | Printful catalog-drift check (daily GitHub Actions cron) |

Payments are Stripe Checkout; orders are submitted to Printful by a
signature-verified Stripe webhook. Deploys are GitHub Actions → rsync over SSH on
every push to `master`.

For the full architecture decisions and their reasoning, see [CLAUDE.md](CLAUDE.md)
(kept current as the project's living handoff doc). Operational/launch notes live
in [TODO.md](TODO.md).

## Getting started

```bash
git clone https://github.com/vectorclash/chromaforge.git
cd chromaforge
npm install
```

Create `.env.local` with the Supabase project credentials (ask the maintainer —
these aren't derivable from the repo):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

Then `npm start` — opens at [http://localhost:5173](http://localhost:5173).
The studio and generation work without Supabase configured; accounts, gallery,
and shop need the env vars.

## Scripts

| Command | Description |
|---|---|
| `npm start` | Vite dev server (port 5173) |
| `npm run build` | Production build |
| `npm run preview` | Preview the production build locally |
| `npm run format` | Prettier format |

## Browser support

MP4 export requires the **WebCodecs API** (Chrome/Edge 94+, Safari 16.4+; not
Firefox). Animation requires WebGL.
Everything else works in all modern browsers.

## Attribution

The homepage's 3D t-shirt preview uses the
["Tshirt" model](https://sketchfab.com/3d-models/tshirt-a88d6e25d67c4b0c91b9ea013e679870)
by [khalilchahi99](https://sketchfab.com/khalilchahi99), licensed
[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)
(`public/models/tshirt/license.txt`).
