// The nebula's drawn STYLES in the 3D flight (render/nebulaStyles.js is the 2D set). There the gas is
// one picture; here it is drawn on SHEETS standing across the flight path, a fixed distance apart
// and fixed in the world, so the camera flies through them: rings of map lines, a lattice of dots,
// a tunnel of hexagons, layers of cut paper. Each sheet is drawn from the same volume the gas is
// marched from, so the nebula is in the same place whichever way it is drawn.
//
// styleMain(n) takes the place of the march's main(), after the same uniforms and field functions.
// One style per shader, no screen-space derivatives and no texture reads that need them: either one
// inside a loop makes Windows' Direct3D compiler unroll it (nebulaGpu.js's note on slow compiles).

// The sheets stand over the nebula itself (`gas`, its strength underneath), close together and lit
// the way it is. Far apart and flat they showed a few slices of a shape where the gas shows the
// whole of it (Aaron, 2026-12-10).
//
// gap: distance between sheets, world units. cell: the size of a dot, hexagon or line spacing.
export const SHEETS = {
  contours: { gap: 20, cell: 1, gas: 0.35 },
  lines: { gap: 16, cell: 2.2, gas: 0.35 },
  halftone: { gap: 15, cell: 3.4, gas: 0.3 },
  hexagons: { gap: 18, cell: 5, gas: 0.35 },
  paper: { gap: 20, cell: 1, gas: 0.35 }
};
export const STYLE_IDS = ['photo', 'contours', 'lines', 'halftone', 'hexagons', 'paper'];

export const styleMain = n => /* glsl */ `
  #define STYLE ${n}
  uniform float uGap;
  uniform float uCell;
  uniform float uSheets; // how many to a loop
  uniform float uPx;   // world units per pixel, per unit of depth
  uniform float uEdge; // the Edges setting, -1 soft .. 1 sharp
  uniform float uBias; // how much more of the field counts (Kaleidoscope, Mirror)
  uniform sampler2D uGas; // the nebula itself, marched
  uniform vec2 uGasTexel;
  uniform float uGasAmt;
  uniform int uNil;    // never set (0): keeps a loop's count from the compiler
  // coverage 0..1 of a distance (inside < 0), antialiased over one pixel
  float ink(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }
  vec2 hexCell(vec2 p, float s, out vec2 local) {
    vec2 g = vec2(1.7320508, 3.0) * s;
    vec2 a = mod(p, g) - g * 0.5, b = mod(p - g * 0.5, g) - g * 0.5;
    local = dot(a, a) < dot(b, b) ? a : b;
    return p - local;
  }
  // The field at a point of a sheet (x) and how fast it changes there, per world unit (y)
  vec2 slope(vec2 lat, float zw, float h) {
    vec3 v = vec3(0.0);
    for (int j = 0; j < 3 + uNil; j++) {
      if (j == 1 && v.x < 0.4) return vec2(v.x, 1e-3); // nothing is drawn this low
      v[j] = raw(lat + h * vec2(j == 1, j == 2), zw) + uBias;
    }
    return vec2(v.x, length(v.yz - v.x) / h);
  }
  void main() {
    vec2 ray = foldRay((vUv * 2.0 - 1.0) * uTan);
    float T = 1.0, A = 0.0, Sh = 0.0;
    float first = ceil((uCamZ + 2.0) / uGap);
    for (int i = 0; i < 40; i++) {
      float zw = (first + float(i)) * uGap;
      float t = zw - uCamZ;
      if (t > uFar) break;
      vec2 lat = ray * t;
      float px = uPx * t;
      float c = 0.0, shade = 0.0;
#if STYLE == 1
      vec2 f = slope(lat, zw, max(px, 1.0));
      float levels = 15.0 * (1.0 + 0.5 * uEdge);
      float lv = f.x * levels, w = max(f.y * levels, 0.004); // levels per world unit
      float want = 0.28 * (0.6 + 0.8 * smoothstep(0.55, 0.85, f.x)), wide = max(want, 1.3 * px);
      c = ink(abs(fract(lv) - 0.5) / w - 0.5 * wide, px) * min(1.0, want / wide);
      c *= smoothstep(0.5, 0.6, f.x) * (0.75 + 0.25 * smoothstep(0.55, 0.85, f.x)) * (1.0 - smoothstep(0.25, 0.5, w * px));
#elif STYLE == 2
      float v = dens(lat, zw);
      float y = lat.y + v * uCell * 2.0;
      float d = abs(y - uCell * floor(y / uCell + 0.5));
      c = ink(d - v * 0.36 * uCell, px) * smoothstep(0.0, 0.25, v);
#elif STYLE == 3
      // Each sheet is turned and shifted its own way: lined up, the dots left empty aisles
      float id = mod(first + float(i), uSheets);
      vec3 rnd = fract(sin(vec3(id * 12.9898, id * 78.233, id * 39.425) + 1.7) * 43758.5);
      float turn = 0.35 + 0.5 * (rnd.z - 0.5);
      mat2 TURN = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      vec2 off = rnd.xy * uCell;
      vec2 q = TURN * lat + off;
      vec2 cc = (floor(q / uCell) + 0.5) * uCell;
      float r = sqrt(dens((cc - off) * TURN, zw)) * 0.44 * uCell;
      float spot = r < uCell * 0.06 ? 0.0 : ink(length(q - cc) - r, px);
      // dots too small to draw become their own average
      c = mix(spot, 3.1416 * r * r / (uCell * uCell), smoothstep(0.25, 0.5, px / uCell));
#elif STYLE == 4
      vec2 local;
      vec2 cc = hexCell(lat, uCell, local);
      vec2 q = abs(local);
      float d = max(q.x, dot(q, vec2(0.5, 0.8660254))) - uCell * 0.8660254 * 0.92;
      c = ink(d, px) * dens(cc, zw) * 0.6;
#else
      vec2 f = slope(lat, zw, max(px, 1.0));
      c = clamp((f.x - 0.62) / max(f.y * px, 0.3 * max(0.0, -uEdge) + 0.001) + 0.5, 0.0, 1.0) * 0.97;
#endif
      if (c <= 0.003) continue;
      // Lit as the gas is: what stands between here and the light leaves it faint (paper: in shade,
      // and shaded too by the sheet in front)
      vec3 l1 = vec3(lat, zw) + uLight * uLightStep * 2.0;
      float lit = mix(uAmbient, 1.0, exp(-uShadow * 2.0 * dens(l1.xy, l1.z)));
#if STYLE == 5
      shade = 0.6 * smoothstep(0.5, 0.68, raw(lat + uLight.xy * 5.0, zw - uGap)) + 0.4 * (1.0 - lit);
#else
      c *= lit;
#endif
      c *= smoothstep(uNear.x, uNear.y, t) * (1.0 - smoothstep(uFarFade.x, uFarFade.y, t));
      A += T * c;
      Sh += T * c * shade;
      T *= 1.0 - c;
      if (T < 0.01) break;
    }
    float g = texture2D(uGas, vUv).a * 0.4 + 0.15 * (texture2D(uGas, vUv + vec2(uGasTexel.x, 0.0)).a + texture2D(uGas, vUv - vec2(uGasTexel.x, 0.0)).a + texture2D(uGas, vUv + vec2(0.0, uGasTexel.y)).a + texture2D(uGas, vUv - vec2(0.0, uGasTexel.y)).a);
    A *= uStrength;
    A = 1.0 - (1.0 - A) * (1.0 - uGasAmt * g);
    gl_FragColor = vec4(A > 0.001 ? min(1.0, Sh / A) : 0.0, 0.0, 0.0, A);
  }
`;
