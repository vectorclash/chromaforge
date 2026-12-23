// The Reel in the Proof look: the flight, then people wearing it, over one thin ticket.
import logoUrl from '../assets/images/logo.svg';
import { loadAd } from '../adBuilder/devApi';
import { adTimeline } from '../adBuilder/adTimeline';
import { PRODUCT_SHORT_NAMES } from '../adBuilder/blockType';
import { createFlight } from './adFlight';
import {
  H,
  ROW,
  W,
  blocks,
  colorBar,
  dice,
  figure,
  fitWide,
  hit,
  lastOf,
  lerp,
  loadImage,
  lockup,
  makePiece,
  mono,
  setType,
  strip,
  through,
  ticket,
  wide
} from './adProofKit';

const REEL = 'radiative-inclination-tee-hoodie';

export async function createReelBefore() {
  const ad = await loadAd(REEL);
  const design = ad.design.data;
  const photos = ad.slots.flatMap(s => s.photos.map(p => ({ ...p, productId: s.productId })));
  const [piece, flight, logo, ...images] = await Promise.all([
    makePiece(design, 1080, 1350),
    createFlight(design),
    loadImage(logoUrl),
    ...photos.map(p => loadImage(p.url))
  ]);
  const tl = adTimeline({
    tempo: ad.music.plan.state.tempo,
    ...ad.timing,
    productCount: photos.length
  });
  const people = images.map(img => figure(img, { top: 440, cx: 540, zoom: 1.12 }));
  const sides = photos.map(p =>
    (/-(front|back|left|right)-/.exec(p.source)?.[1] ?? 'front').replace(/^./, c => c.toUpperCase())
  );
  const cells = photos.map((p, i) => blocks(W, H - 420, `cut${i}`, 14));
  const small = document.createElement('canvas');
  [small.width, small.height] = [54, 96];
  const sg = small.getContext('2d', { willReadFrequently: true });
  let read = { k: -1, c: '#000000' };

  // The inspector goes to a new spot every beat and reads the color under it
  const inspect = (g, t) => {
    const k = Math.floor(t / tl.beat);
    const spot = n => {
      const roll = dice(`spot${n}`);
      return [lerp(200, 700, roll()), lerp(620, 1180, roll())];
    };
    const p = hit((t - k * tl.beat) / 0.12);
    const [a, b] = [spot(k - 1), spot(k)];
    const [x, y] = [lerp(a[0], b[0], p), lerp(a[1], b[1], p)];
    const now = Math.floor(t * 12);
    if (read.k !== now) {
      sg.drawImage(flight.canvas, 0, 0, 54, 96);
      const d = sg.getImageData(Math.floor(x / 20), Math.floor(y / 20), 1, 1).data;
      read = {
        k: now,
        c: `#${[...d]
          .slice(0, 3)
          .map(v => v.toString(16).padStart(2, '0'))
          .join('')}`.toUpperCase()
      };
    }
    g.fillStyle = 'rgba(255,255,255,.75)';
    g.fillRect(x - 1, 0, 2, H);
    g.fillRect(0, y - 1, W, 2);
    g.fillStyle = '#0c0c0e';
    g.fillRect(x + 18, y + 18, 372, 62);
    g.fillStyle = read.c;
    g.fillRect(x + 28, y + 28, 42, 42);
    g.fillStyle = '#fff';
    g.font = mono(30);
    g.fillText(
      `${read.c} ${String(Math.round(x)).padStart(3, '0')},${String(Math.round(y)).padStart(4, '0')}`.slice(
        0,
        16
      ),
      x + 84,
      y + 60
    );
  };

  function draw(g, t) {
    flight.draw(t, tl.flight);
    g.drawImage(flight.canvas, 0, 0, W, H);
    const i = lastOf(tl.products, p => t >= p.start);
    const first = tl.products[0].start;
    if (i < 0) inspect(g, t);
    else {
      const u = t - tl.products[i].start;
      const sheet = (img, p, rest) =>
        through(g, cells[i], p, 0, 420, () => g.drawImage(img, 0, 0), rest);
      // out in blocks, the next one drawn in blocks, then inked
      if (i > 0) sheet(people[i - 1].photo, u / 0.16, true);
      if (u < 0.56) sheet(people[i].outline, (u - 0.04) / 0.2);
      sheet(people[i].photo, (u - 0.26) / 0.3);
    }

    // The ticket, kept low and thin so the garment shows: whose picture it is, then where to get it,
    // with what it is printed on along its top edge
    const brand = first + tl.beat;
    const top = ROW.y - 52;
    ticket(g, top);
    colorBar(g, piece, ROW.x, top + 18, ROW.w, 16, t / 0.35);
    if (t < brand + 0.3) {
      const off = brand - 0.13;
      const size = fitWide(g, piece.name, ROW.w - 240, 62, 800);
      setType(g, piece.name, ROW.x, ROW.y + 78, { font: wide(size), t, at: -1, off });
      setType(g, piece.seed, ROW.x + ROW.w, ROW.y + 74, {
        font: mono(34),
        t,
        at: -1,
        off,
        align: 'right'
      });
    }
    lockup(g, logo, { t, at: brand, accent: piece.keys[0] });
    if (i >= 0)
      strip(g, `${PRODUCT_SHORT_NAMES[photos[i].productId]}, ${sides[i].toLowerCase()}`, {
        t,
        at: tl.products[i].start,
        size: 40,
        y: top
      });
  }
  return { draw, total: tl.total, audioUrl: ad.music.audioUrl, name: REEL };
}
