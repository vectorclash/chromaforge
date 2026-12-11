// The nebula's SHAPE and SIZE settings (2026-12-10): the recipe is sampled through a bent copy of
// its own coordinates, so the gas itself is unchanged and only where it goes differs. Defined twice,
// in JS and GLSL, statement for statement: a mockup may come from the GPU and its print always comes
// from the CPU (see nebula.js's header). The 3D flight does its own version of each
// (animation3d/nebula3d.js), around the flight path.
import { makeRng } from './prng';

export const NEBULA_SHAPES = ['cloud', 'swirl', 'spiral', 'kaleidoscope', 'mirror', 'streaks'];

const TAU = Math.PI * 2;

/** The bend for a design, or null for a plain cloud. `kind` indexes NEBULA_SHAPES, `p` is this
 * seed's own turn, angle or direction, `zoom` how many times smaller the clouds are. */
export function nebulaWarp(seed, shape = 'cloud', size = 1) {
  const kind = Math.max(0, NEBULA_SHAPES.indexOf(shape));
  if (!kind && size === 1) return null;
  const u = makeRng(`${seed}-nebula-shape`)();
  const hand = u < 0.5 ? -1 : 1;
  const p = [0, hand, hand, u * TAU, 0.15, hand * (0.2 + 0.8 * Math.abs(u * 2 - 1))][kind];
  return { kind, p, zoom: 1 / size };
}

/** Bends (x, z), the recipe's coordinates from the frame's centre, writing into `out`. */
export function bend(warp, x, z, out) {
  const { kind, p } = warp;
  if (kind === 1 || kind === 2) {
    const r = Math.sqrt(x * x + z * z);
    const t = p * (kind === 1 ? 3.2 * Math.exp(-1.7 * r) : 2.2 * Math.log(r + 0.08));
    const c = Math.cos(t), s = Math.sin(t), bx = x * c - z * s;
    z = x * s + z * c;
    x = bx;
  } else if (kind === 3) {
    const r = Math.sqrt(x * x + z * z), seg = TAU / 6;
    let a = r < 1e-6 ? 0 : Math.atan2(z, x) - TAU / 4;
    a -= seg * Math.floor(a / seg);
    a = Math.min(a, seg - a);
    x = r * Math.cos(a + p);
    z = r * Math.sin(a + p);
  } else if (kind === 4) {
    x = Math.abs(x) + p;
  } else if (kind === 5) {
    const c = Math.cos(p), s = Math.sin(p);
    const along = (x * c + z * s) * 0.3, across = (z * c - x * s) * 1.5;
    x = along * c - across * s;
    z = along * s + across * c;
  }
  out[0] = x * warp.zoom;
  out[1] = z * warp.zoom;
}

export const BEND_GLSL = `uniform int uBend; uniform float uBendP, uZoom;
vec2 bend(vec2 q) {
  if (uBend == 1 || uBend == 2) {
    float r = length(q);
    float t = uBendP * (uBend == 1 ? 3.2 * exp(-1.7 * r) : 2.2 * log(r + 0.08));
    float c = cos(t), s = sin(t);
    q = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  } else if (uBend == 3) {
    const float SEG = ${(TAU / 6).toFixed(10)};
    float r = length(q);
    float a = r < 1e-6 ? 0.0 : atan(q.y, q.x) - ${(TAU / 4).toFixed(10)};
    a -= SEG * floor(a / SEG);
    a = min(a, SEG - a);
    q = r * vec2(cos(a + uBendP), sin(a + uBendP));
  } else if (uBend == 4) {
    q.x = abs(q.x) + uBendP;
  } else if (uBend == 5) {
    float c = cos(uBendP), s = sin(uBendP);
    float along = (q.x * c + q.y * s) * 0.3, across = (q.y * c - q.x * s) * 1.5;
    q = vec2(along * c - across * s, along * s + across * c);
  }
  return q * uZoom;
}
`;
