// A design's shapes adrift in space, coming together into its geometry layer. The alignment trick from
// assembly.js, free to be filmed by any camera: every shape is pushed away from one viewpoint along its
// own line of sight and enlarged to match, so from there -- `HOME` -- a locked figure is the artwork's
// own, exactly, and from anywhere else it is broken apart in depth. Pure functions of time.
import { makeRng } from '../render/prng';
import { shapeOutline } from '../render/shapePath';

export const HOME = { yaw: 0, pitch: 0, roll: 0, back: 0 };
const clamp01 = x => Math.min(1, Math.max(0, x));
const mid = pts => pts.reduce(([a, b], [x, y]) => [a + x / pts.length, b + y / pts.length], [0, 0]);

/**
 * @param {any} config generateArtwork's result
 * @param {{ locks: number[], beat: number, still: number }} o `locks`: the seconds groups land at;
 *   `still`: when nothing may be moving any more
 */
export function createDrift(config, { locks, beat, still }) {
  const { width: W, height: H, seed } = config;
  const F = W * 0.9;
  const roll = makeRng(`${seed}-drift`);
  const between = (a, b) => a + roll() * (b - a);
  const source = config.geometryConfig?.shapes ?? [];
  const share = source.length / locks.length;
  const shapes = source.map((shape, i) => {
    // The geometry layer is turned 90 degrees about the centre
    const outline = shapeOutline(shape).map(([x, y]) => [-y, x]);
    const [cx, cy] = mid(outline);
    const n = Math.min(locks.length - 1, Math.floor(i / share));
    const angle = between(0, Math.PI * 2);
    const away = between(0.25, 0.95);
    const axis = between(0, Math.PI * 2);
    return {
      i,
      outline,
      cx,
      cy,
      size: Math.max(...outline.map(([x, y]) => Math.hypot(x - cx, y - cy))),
      colors: shape.colors.slice(0, 3),
      ends: [shape.points[0], shape.points[2]].map(([x, y]) => [-y, x]),
      lock: locks[n] + (i / share - n) * Math.min(0.12, 0.2 * beat),
      depth: between(0.72, 1.55),
      off: [
        Math.cos(angle) * away * W * 0.75,
        Math.sin(angle) * away * H * 0.75,
        between(-0.35, 1.5) * F
      ],
      axis: [Math.cos(axis), Math.sin(axis)],
      tilt: between(0.7, 1.5) * (roll() < 0.5 ? -1 : 1),
      spin: between(0.25, 0.6) * (roll() < 0.5 ? -1 : 1),
      twist: between(-1.2, 1.2)
    };
  });

  // The world turned about the picture's centre and seen from F + back away. [x, y, distance].
  function camera({ yaw, pitch, roll: tilt, back }) {
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const [cr, sr] = [Math.cos(tilt), Math.sin(tilt)];
    return (x, y, z) => {
      const dz = z - F;
      const x1 = x * cy + dz * sy;
      const z1 = -x * sy + dz * cy;
      const y1 = y * cp - z1 * sp;
      const far = y * sp + z1 * cp + F + back;
      const s = F / Math.max(1, far);
      return [(x1 * cr - y1 * sr) * s, (x1 * sr + y1 * cr) * s, far];
    };
  }

  // A shape's own points where they are at t
  function placed(s, t) {
    const travel = 1.75 * beat;
    const gone = 1 - clamp01((t - (s.lock - travel)) / travel) ** 2.6; // lands ON the note
    const since = t - s.lock;
    const ringing =
      since > 0
        ? 0.09 * Math.exp(-since * 9) * Math.sin(since * 34) * clamp01((still - t) / beat)
        : 0;
    const a = (s.tilt + s.spin * since) * gone + ringing;
    const b = s.twist * gone;
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    const [ax, ay] = s.axis;
    const D = s.depth;
    return ([x, y]) => {
      const [dx, dy] = [x - s.cx, y - s.cy];
      const [rx, ry] = [dx * cb - dy * sb, dx * sb + dy * cb];
      const along = (rx * ax + ry * ay) * (1 - ca);
      return [
        D * (s.cx + rx * ca + ax * along) + s.off[0] * gone,
        D * (s.cy + ry * ca + ay * along) + s.off[1] * gone,
        D * F + D * (ax * ry - ay * rx) * sa + s.off[2] * gone
      ];
    };
  }

  return {
    shapes,
    eye: [0, 0, 0],
    camera,
    /** Every shape as seen at t, the furthest first; ones behind or brushing the camera are left out. */
    seen(t, cam) {
      const look = camera(cam);
      return shapes
        .map(s => {
          const at = placed(s, t);
          const pts = s.outline.map(p => look(...at(p)));
          const [cx, cy, z] = look(...at([s.cx, s.cy]));
          return {
            s,
            pts,
            cx,
            cy,
            z,
            near: Math.min(...pts.map(p => p[2])) / F,
            ends: s.ends.map(p => look(...at(p))),
            since: t - s.lock
          };
        })
        .filter(v => v.near > 0.08);
    }
  };
}
