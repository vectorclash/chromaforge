// The explainer film's assembly shot: a design's own pieces, adrift in space, coming together into the
// finished artwork (2026-12-22, Aaron's idea: "the pieces of an artwork are moving and solidify into
// the artwork one layer part at a time").
//
// It is an alignment illusion. Every shape is placed in 3D by working BACKWARDS from the finished
// piece: pushed away from the final viewpoint along its own line of sight and enlarged to match, so
// from that one viewpoint it covers exactly the pixels it covers in the artwork, and from anywhere
// else the figure is broken apart in depth. The camera reaches the viewpoint on the drop, and what is
// on screen there IS the artwork, layer by layer, so nothing has to be cross-faded into place.
//
//   Shapes  trace themselves in while tumbling, then lock one group per note. A crowded symmetrical
//           piece builds from its centre instead, a ring of matching shapes at a time (see `rings`).
//   Stars   fly out of the distance and stop dead, a wave per note.
//   Nebula  grows out of its own thickest gas.
//   Drop    the camera squares up and the design's colours burst out from the centre.
//
// Every frame is a pure function of time, like the ad builder's composers. The note times are plain
// lists (`hits`), so they can come from Orrery's note log once the film has its song.
import renderArtwork from '../render/renderArtwork';
import { prepareNebula, drawNebula } from '../render/nebula';
import { makeRng } from '../render/prng';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { drawLayeredStar, STAR_LOD, DOT_R } from '../render/starLayers';
import { drawStarSprite } from '../render/starSprite';
import LinearGradient from '../components/Canvas/LinearGradient';
import StarField from '../components/Canvas/StarField';
import { shapeOutline } from '../render/shapePath';
import { createDnaBlock } from '../adBuilder/blockType';
import { createFilmGl } from './filmGl';

export const DROP_BEAT = 16;
export const TOTAL_BEATS = 22;
const LOCK_BEATS = [4, 12];
const STAR_BEATS = [9, 15];
const NEBULA_BEATS = [11, 16];
const SPACE = '#07060b';

const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = x => {
  const t = clamp01(x);
  return t * t * t * (t * (6 * t - 15) + 10);
};
const lerp = (a, b, t) => a + (b - a) * t;

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// A piece whose shapes overlap many times over, and which is made of rings (sets of the same shape
// turned about the centre), gets those rings, innermost first; any other piece gets null. Tumbling
// loose, a lattice at full Symmetry is hundreds of outlines each larger than the frame, and nothing can
// be read in it (Aaron, 2026-12-22: "extremely messy at first").
const CROWDED = 6;
function rings(source, W, H) {
  let area = 0;
  const found = new Map();
  source.forEach((shape, i) => {
    const pts = shapeOutline(shape);
    let twice = 0;
    pts.forEach(([x, y], j) => {
      const [nx, ny] = pts[(j + 1) % pts.length];
      twice += x * ny - nx * y;
    });
    area += Math.abs(twice) / 2;
    // The same shape turned about the centre has the same three distances from it
    const reach = shape.points.map(([x, y]) => Math.hypot(x, y)).sort((a, b) => b - a);
    const key = reach.map(d => Math.round(d / (0.02 * H))).join();
    if (!found.has(key)) found.set(key, { reach, members: [] });
    found.get(key).members.push(i);
  });
  if (area < CROWDED * W * H || source.length < 2 * found.size) return null;
  const size = ring => ring.reach[0] + 0.1 * ring.reach[1] + 0.01 * ring.reach[2];
  return [...found.values()].sort((a, b) => size(a) - size(b)).map(ring => ring.members);
}

/** The placeholder rhythm, in beats, until a real song supplies the notes. */
export function placeholderHits() {
  const shapes = [];
  for (let b = LOCK_BEATS[0]; b <= LOCK_BEATS[1]; b += b < 8 ? 1 : 0.5) shapes.push(b);
  const stars = [];
  for (let b = STAR_BEATS[0]; b <= STAR_BEATS[1]; b += b < 12 ? 0.5 : 0.25) stars.push(b);
  return { shapes, stars };
}

/**
 * @param {any} config generateArtwork's result at width x height
 * @param {{ bpm?: number, hits?: { shapes: number[], stars: number[] }, showSeed?: boolean }} [opts]
 */
export async function createAssembly(config, { bpm = 80, hits = placeholderHits(), showSeed = true } = {}) {
  const { width: W, height: H, seed } = config;
  const DNA_UNIT = H / 1500;
  const beat = 60 / bpm;
  const drop = DROP_BEAT * beat;
  const F = W * 0.9; // the viewpoint's distance from the picture
  const rng = makeRng(`${seed}-assembly`);
  const between = (a, b) => a + rng() * (b - a);

  await prepareNebula(config);
  let nebulaLayer = null;
  if (config.nebulaConfig?.strength) {
    nebulaLayer = makeCanvas(W, H);
    drawNebula(nebulaLayer.getContext('2d'), config);
  }
  const finished = renderArtwork(config);
  const starLayer = StarField(config.starFieldConfig);
  const starTint = LinearGradient(config.starFieldConfig.gradientConfig);
  const dna = showSeed
    ? await createDnaBlock({ width: W, seed, palette: resolveDesignPalette(config), unit: DNA_UNIT, left: 0.05 * W, top: 0.76 * H })
    : null;

  // ── Shapes ──
  // The geometry layer sits in a container turned 90 degrees about the centre, so a shape's own
  // (x, y) is (-y, x) from the middle of the frame.
  const source = config.geometryConfig?.shapes ?? [];
  const perHit = source.length / hits.shapes.length;
  const plan = rings(source, W, H);
  const shapes = source.map((shape, i) => {
    const outline = shapeOutline(shape).map(([x, y]) => [-y, x]);
    let cx = 0;
    let cy = 0;
    for (const [x, y] of outline) {
      cx += x / outline.length;
      cy += y / outline.length;
    }
    let extent = 0;
    for (const [x, y] of outline) extent = Math.max(extent, Math.hypot(x - cx, y - cy));
    const hit = Math.min(hits.shapes.length - 1, Math.floor(i / perHit));
    // Shapes sharing a note land within a sliver of it, so a big group reads as one hit with body
    const lock = hits.shapes[hit] * beat + (i / perHit - hit) * Math.min(0.12, 0.2 * beat);
    const angle = between(0, Math.PI * 2);
    const away = between(0.25, 0.95);
    const axis = between(0, Math.PI * 2);
    return {
      outline,
      cx,
      cy,
      extent,
      colors: shape.colors,
      from: [-shape.points[0][1], shape.points[0][0]],
      to: [-shape.points[2][1], shape.points[2][0]],
      lock,
      born: (i / Math.max(1, source.length)) * 3.2 * beat + between(0, 0.6) * beat,
      depth: between(0.72, 1.55),
      off: [Math.cos(angle) * away * W * 0.75, Math.sin(angle) * away * H * 0.75, between(-0.35, 1.5) * F],
      axis: [Math.cos(axis), Math.sin(axis)],
      tilt: between(0.7, 1.5) * (rng() < 0.5 ? -1 : 1),
      spin: between(0.25, 0.6) * (rng() < 0.5 ? -1 : 1),
      twist: between(-1.2, 1.2),
      turn: 0,
      idle: 0,
      ink: 1
    };
  });
  // Rings land from the centre outwards, a note's worth at a time. Every shape in one makes the same
  // move about the middle of the picture, so the ring stays a ring: it comes from around the viewer,
  // turning, its shapes folded edge-on and opening like petals. A ring only appears shortly before it
  // lands, so there are never more than a few in the air.
  plan?.forEach((ring, k) => {
    const at = (k / plan.length) * hits.shapes.length;
    const hit = Math.floor(at);
    const lock = (hits.shapes[hit] + (at - hit) * 0.25) * beat;
    const out = k / Math.max(1, plan.length - 1);
    const way = hit % 2 ? 1 : -1;
    for (const i of ring) {
      const s = shapes[i];
      const r = Math.hypot(s.cx, s.cy);
      // The fold is about the line across the shape, square to the way it points from the centre
      const [ux, uy] = r > 1 ? [s.cx / r, s.cy / r] : [1, 0];
      s.lock = lock;
      s.born = hit === 0 ? 0.3 * beat + out * beat : lock - 1.5 * beat;
      s.depth = lerp(1.4, 0.8, out);
      s.off = [0, 0, (hit === 0 ? -0.3 : -0.62) * s.depth * F];
      s.axis = [-uy, ux];
      s.tilt = 1.05;
      s.spin = 0;
      s.twist = 0;
      s.turn = way * 0.9;
      // The first figure waits a bar for its note, so it keeps turning
      s.idle = hit === 0 ? way * 0.45 : 0;
      s.ink = 0.6 / Math.sqrt(Math.max(1, (plan.length / hits.shapes.length) * (ring.length / 6)));
    }
  });

  // ── Stars ──
  const field = config.starFieldConfig;
  const look = field.look;
  const starStop = (x, y) => {
    // Outer stars first, so each wave closes in on the middle; loosely, or it reads as a ring
    const r = Math.hypot(x / W, y / H) / 0.71;
    const k = clamp01(1 - r + between(-0.35, 0.35));
    return hits.stars[Math.min(hits.stars.length - 1, Math.floor(k * hits.stars.length))] * beat;
  };
  const small = field.smallStars ?? [];
  const specks = [];
  const big = [];
  const addSpeck = s => {
    const x = s.x + s.size / 2 - W / 2;
    const y = s.y + s.size / 2 - H / 2;
    specks.push(x, y, (s.size / 2) * DOT_R * 1.1, starStop(x, y));
  };
  field.stars.forEach((s, i) => {
    const u = look ? s.size / look.scale : 0;
    if (look ? u < STAR_LOD.spikes[0] : s.image !== 'star-large') return addSpeck(s);
    const x = s.x + s.size / 2 - W / 2;
    const y = s.y + s.size / 2 - H / 2;
    const stop = starStop(x, y);
    // Drawn once at its finished size, with room for the longest spikes, and scaled from there
    const box = Math.ceil(s.size * 5);
    const sprite = makeCanvas(box, box);
    const g = sprite.getContext('2d');
    if (look) drawLayeredStar(g, box / 2, box / 2, s.size, u, { ...look, seed: i });
    else drawStarSprite(g, box / 2, box / 2, s.size);
    big.push({ x, y, size: s.size, stop, sprite, box });
    specks.push(x, y, s.size * 0.09, stop);
  });
  for (const s of small) addSpeck(s);
  const gl = createFilmGl(W, H, { nebula: nebulaLayer, stars: new Float32Array(specks) });
  const starsDone = Math.max(...hits.stars) * beat;

  const geo = makeCanvas(W, H);
  const glow = makeCanvas(W, H);
  const stars = makeCanvas(W, H);
  const burst = makeCanvas(W, H);
  const moment = makeCanvas(W, H);

  // Where the camera is at t: how far it still has to fly, how far off to the side it stands
  // (it always looks at the picture) and how far it is rolled. All zero from the drop on.
  function cameraAt(t) {
    // Still well off to one side a beat before the drop, and still moving as it gets there: the
    // figure has to come true ON the drop. Eased to a stop, it had visibly lined up three beats early.
    const x = clamp01(t / drop);
    const rest = 1 - (0.38 * smooth(x / 0.8) + 0.62 * Math.pow(x, 5));
    const orbit = 0.62 * rest;
    return {
      back: 1.05 * F * rest,
      yaw: orbit * Math.cos(rest * 1.5) * -1,
      pitch: orbit * 0.55 * Math.sin(rest * 2.4),
      roll: 0.3 * rest
    };
  }

  function view(cam) {
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const cr = Math.cos(cam.roll);
    const sr = Math.sin(cam.roll);
    // World turned about the picture's centre, then seen from F + back away
    return (x, y, z, out) => {
      const dz = z - F;
      const x1 = x * cy + dz * sy;
      const z1 = -x * sy + dz * cy;
      const y1 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp + F + cam.back;
      const s = F / z2;
      out[0] = (x1 * cr - y1 * sr) * s;
      out[1] = (x1 * sr + y1 * cr) * s;
      out[2] = z2;
    };
  }

  const p3 = [0, 0, 0];
  // Projects a point of a shape. `gone` is how much of its drift is left (0 = locked).
  function placer(s, t, project) {
    const travel = 1.75 * beat;
    const u = clamp01((t - (s.lock - travel)) / travel);
    const gone = 1 - Math.pow(u, 2.6); // speeds up into the lock, so it lands ON the note
    const since = t - s.lock;
    const ring = since > 0 ? 0.09 * Math.exp(-since * 9) * Math.sin(since * 34) * smooth((drop - t) / beat) : 0;
    const a = (s.tilt + s.spin * (t - s.lock)) * gone + ring;
    const b = s.twist * gone;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cb = Math.cos(b);
    const sb = Math.sin(b);
    const [ax, ay] = s.axis;
    const D = s.depth;
    const turn = (s.turn + s.idle * (s.lock - t)) * gone;
    const ct = Math.cos(turn);
    const st = Math.sin(turn);
    const ox = s.off[0] * gone;
    const oy = s.off[1] * gone;
    const oz = s.off[2] * gone;
    return ([x, y]) => {
      const dx = x - s.cx;
      const dy = y - s.cy;
      const rx = dx * cb - dy * sb;
      const ry = dx * sb + dy * cb;
      // Turned about an axis lying in the picture (Rodrigues, for a vector with no depth)
      const along = (rx * ax + ry * ay) * (1 - ca);
      const vx = rx * ca + ax * along;
      const vy = ry * ca + ay * along;
      const vz = (ax * ry - ay * rx) * sa;
      const px = D * (s.cx + vx) + ox;
      const py = D * (s.cy + vy) + oy;
      project(px * ct - py * st, px * st + py * ct, D * F + D * vz + oz, p3);
      return p3;
    };
  }

  function drawShapes(t, project) {
    const g = geo.getContext('2d');
    const e = glow.getContext('2d');
    for (const c of [g, e]) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      c.clearRect(0, 0, W, H);
      c.translate(W / 2, H / 2);
      c.lineJoin = 'round';
    }
    g.globalCompositeOperation = 'hard-light';
    e.globalCompositeOperation = 'lighter';
    const unit = H / 1080;
    for (const s of shapes) {
      const age = t - s.born;
      if (age <= 0) continue;
      const at = placer(s, t, project);
      let near = Infinity;
      const pts = s.outline.map(v => {
        const p = at(v);
        near = Math.min(near, p[2]);
        return [p[0], p[1]];
      });
      if (near < 0.06 * F) continue; // passing the camera
      const [fx, fy] = at(s.from);
      const [tx, ty] = at(s.to);
      const close = smooth((near / F - 0.06) / 0.3);
      const since = t - s.lock;
      const solid = smooth((t - (s.lock - 1.2 * beat)) / (1.2 * beat));
      const drawn = clamp01(age / ((plan ? 0.9 : 1.3) * beat));
      const path = c => {
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.closePath();
      };
      const ink = c => {
        const grad = c.createLinearGradient(fx, fy, tx, ty);
        grad.addColorStop(0, s.colors[0]);
        grad.addColorStop(0.5, s.colors[1]);
        grad.addColorStop(1, s.colors[2]);
        return grad;
      };
      const fill = close * lerp(0.3 * smooth((drawn - 0.5) * 2), 1, solid);
      if (fill > 0.003) {
        g.globalAlpha = fill;
        g.fillStyle = ink(g);
        path(g);
        g.fill();
      }
      // The outline: traced by a point of light while the shape drifts, flaring as it lands
      const flash = since > 0 ? Math.exp(-since * 5) : 0;
      const line = close * s.ink * (0.85 * (1 - solid) + flash);
      if (line > 0.01) {
        let length = 0;
        for (let i = 0; i < pts.length; i++) {
          const q = pts[(i + 1) % pts.length];
          length += Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]);
        }
        const done = smooth(drawn);
        path(e);
        e.setLineDash(done < 1 ? [length * done, length] : []);
        e.strokeStyle = ink(e);
        e.globalAlpha = Math.min(1, line) * 0.35;
        e.lineWidth = 7 * unit;
        e.stroke();
        e.globalAlpha = Math.min(1, line);
        e.lineWidth = 1.6 * unit;
        e.stroke();
        if (flash > 0.02) {
          e.strokeStyle = '#fff';
          e.globalAlpha = 0.55 * flash * close * s.ink;
          e.stroke();
        }
      }
      if (flash > 0.02) {
        e.fillStyle = ink(e);
        e.globalAlpha = 0.3 * flash * close * s.ink;
        path(e);
        e.fill();
      }
    }
  }

  function drawStars(t, cam) {
    const g = stars.getContext('2d');
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, W, H);
    const settle = smooth((t - starsDone - 0.1 * beat) / (0.8 * beat));
    const shift = [-Math.sin(cam.yaw) * W * 0.12, Math.sin(cam.pitch) * W * 0.12];
    const speed = 7;
    if (settle < 1) {
      g.globalAlpha = 1 - settle;
      g.drawImage(gl.stars(t, { speed, tail: 0.09, lead: 0.9 * beat, shift }), 0, 0);
      for (const s of big) {
        const since = t - s.stop;
        if (since <= 0) continue;
        // Stopping throws its light outwards: past full size, then back to it
        const k = (1 - Math.exp(-since * 16)) * (1 + 0.55 * Math.exp(-since * 5));
        const w = s.box * k;
        g.drawImage(s.sprite, W / 2 + s.x + shift[0] - w / 2, H / 2 + s.y + shift[1] - w / 2, w, w);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-in';
      g.drawImage(starTint, 0, 0);
    }
    if (settle > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = settle;
      g.drawImage(starLayer, 0, 0);
    }
  }

  // Everything before the colours arrive: the layers in the design's own order, over empty space
  function drawSpace(g, t) {
    const cam = cameraAt(t);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = SPACE;
    g.fillRect(0, 0, W, H);
    const nebulaAt = clamp01((t / beat - NEBULA_BEATS[0]) / (NEBULA_BEATS[1] - NEBULA_BEATS[0]));
    const drawGas = () => {
      if (!nebulaLayer || nebulaAt <= 0) return;
      g.drawImage(gl.nebula(nebulaAt), 0, 0);
    };
    const starsOn = t / beat > STAR_BEATS[0] - 1;
    if (starsOn) drawStars(t, cam);
    drawShapes(t, view(cam));
    const layers = [() => starsOn && g.drawImage(stars, 0, 0), () => g.drawImage(geo, 0, 0)];
    if (config.starsOnTop) layers.reverse();
    if (!config.nebulaFront) drawGas();
    layers.forEach(draw => draw());
    if (config.nebulaFront) drawGas();
    g.globalCompositeOperation = 'lighter';
    g.drawImage(glow, 0, 0);
    g.globalCompositeOperation = 'source-over';
  }

  // The drop: the finished artwork, let in behind a ring running out from the centre
  function drawDrop(g, t) {
    const since = t - drop;
    const reach = Math.hypot(W, H) / 2;
    const u = clamp01(since / (1.1 * beat));
    const punch = 1 + 0.035 * Math.exp(-since * 5) + 0.006 * since;
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(punch, punch);
    g.translate(-W / 2, -H / 2);
    if (u >= 1) {
      g.drawImage(finished, 0, 0);
      g.restore();
      return;
    }
    const r = reach * 1.35 * (1 - Math.pow(1 - u, 2.2));
    const soft = 0.12 * reach;
    drawSpace(g, t);
    const b = burst.getContext('2d');
    b.globalCompositeOperation = 'source-over';
    b.clearRect(0, 0, W, H);
    const mask = b.createRadialGradient(W / 2, H / 2, Math.max(0, r - soft), W / 2, H / 2, Math.max(1, r));
    mask.addColorStop(0, '#fff');
    mask.addColorStop(1, 'rgba(255,255,255,0)');
    b.fillStyle = mask;
    b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'source-in';
    b.drawImage(finished, 0, 0);
    g.drawImage(burst, 0, 0);
    const ring = g.createRadialGradient(W / 2, H / 2, Math.max(0, r - soft), W / 2, H / 2, r + soft * 0.3);
    ring.addColorStop(0, 'rgba(255,255,255,0)');
    ring.addColorStop(0.7, `rgba(255,255,255,${0.4 * (1 - u)})`);
    ring.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = ring;
    g.fillRect(0, 0, W, H);
    g.restore();
  }

  const drawMoment = (g, t) => (t < drop ? drawSpace(g, t) : drawDrop(g, t));

  // First use of a shader or a big sprite costs a dropped frame, so have it now
  for (const b of [6, 12, 14, 16.2, 21]) drawMoment(moment.getContext('2d'), b * beat);

  return {
    width: W,
    height: H,
    seconds: TOTAL_BEATS * beat,
    drop,
    shapeCount: shapes.length,
    ringCount: plan?.length ?? 0,
    finished,
    /** The geometry layer alone: at the drop it must match the artwork's own (GeometricShape). */
    geometryAt(t) {
      drawShapes(t, view(cameraAt(t)));
      return geo;
    },
    /** `samples` moments averaged across the shutter; 1 draws the instant itself. */
    draw(g, t, { samples = 1, shutter = 1 / 48 } = {}) {
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      // Settled: there is nothing left to blur
      const n = t > drop + 1.2 * beat ? 1 : samples;
      if (n === 1) drawMoment(g, t);
      else {
        const m = moment.getContext('2d');
        for (let i = 0; i < n; i++) {
          drawMoment(m, Math.max(0, t + ((i + 0.5) / n - 0.5) * shutter));
          g.globalAlpha = 1 / (i + 1);
          g.drawImage(moment, 0, 0);
        }
        g.globalAlpha = 1;
      }
      dna?.draw(g, t, { appearAt: 0.5 * beat, exitAt: (TOTAL_BEATS - 1.5) * beat, beat });
    },
    dispose() {
      gl.dispose();
    }
  };
}
