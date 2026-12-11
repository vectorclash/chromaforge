// The nebula's drawn styles as part of the CLOUD (2026-12-11, Aaron: drawn on sheets across the
// flight they felt like "2d addons", and in video "a noisy mess"). The gas is marched as it always
// is, in whichever recipe; as the camera reaches it, it takes on a form of its own in 3D:
//   contours  nested see-through shells, bright where they turn edge-on to the eye
//   lines     the cloud's skin, engraved with lines that bend round it
//   halftone  a lattice of beads, each as big as the gas there is thick
//   hexagons  six-sided columns along the flight, with gaps to fly between
//   paper     the cloud built up in flat cut layers, each shading the one behind it
// All of them read a SMOOTH copy of the volume (SMOOTH_FRAG), never its fine detail: following every
// wisp is what made the sheets noisy. Sample planes are fixed in the world, so nothing swims.
//
// formMain(n) takes the place of the march's main(), as nebula3dStyles' styleMain does, under the same
// rules (no derivatives, textureLod, loops whose count the compiler cannot know).
// step: between sample planes, world units. previewStep: a coarser one for the live preview, where
// a phone could not keep up with Contours' fine one; an export always takes step.
// fine: an export's Style detail Fine (the ad builder's Flight quality; 2026-12-11, Aaron): sharp
// traces from a sharper copy of the volume, cellScale draws smaller, shells and stepScale give
// Contours more shells on closer planes. Contours keeps the smooth copy: traced from the sharper one
// its shells broke into streaks, and past ~4.5 shells they thin out to nothing (compared at 1080p).
export const FORMS = {
  contours: { id: 1, step: 1.6, previewStep: 2.2, cell: 1, gas: 0.4, fine: { shells: 4.5, stepScale: 0.65 } },
  lines: { id: 2, step: 2.4, cell: 5, gas: 0.4, fine: { sharp: true, cellScale: 0.6 } },
  halftone: { id: 3, step: 2.7, cell: 8, gas: 0.35, fine: { sharp: true, cellScale: 0.7 } },
  hexagons: { id: 4, step: 2.7, cell: 7, gas: 0.35, shade: 0.4, fine: { sharp: true, cellScale: 0.6 } },
  paper: { id: 5, step: 2, cell: 7, gas: 0.3, shade: 0.45, fine: { sharp: true, cellScale: 0.6 } }
};

// The volume, blurred (~6 world units): 27 taps, each between voxels so linear filtering averages
// eight at once. A plain 125-tap gaussian made a phone's build about twice as long.
export const SMOOTH_FRAG = /* glsl */ `
  precision highp float; precision highp sampler3D;
  uniform sampler3D uVol;
  uniform vec2 uRes;   // 1 / voxels across, this slice's depth 0..1
  uniform vec3 uTap;   // one tap, in texture units
  uniform int uNil;
  void main() {
    vec3 g = vec3(gl_FragCoord.xy * uRes.x, uRes.y);
    float sum = 0.0, w = 0.0;
    for (int i = 0; i < 27 + uNil; i++) {
      vec3 o = vec3(float(i % 3), float((i / 3) % 3), float(i / 9)) - 1.0;
      float k = exp(-dot(o, o) * 0.5);
      sum += k * textureLod(uVol, g + o * uTap, 0.0).r;
      w += k;
    }
    gl_FragColor = vec4(sum / w, 0.0, 0.0, 1.0);
  }
`;

export const formMain = n => /* glsl */ `
  #define FORM ${n}
  uniform sampler3D uSmooth;
  uniform vec2 uField;    // the smooth field's value where the cloud begins, and where it is full
  uniform float uThresh;  // what the recipe adds to its field
  uniform float uStep;    // between sample planes, world units
  uniform float uPlanes;  // how many of them
  uniform float uCell;
  uniform float uPx;      // world units per pixel, per unit of depth
  uniform float uEdge;    // the Edges setting, -1 soft .. 1 sharp
  uniform float uBands;   // lines: how many to a loop, along the flight
  uniform vec2 uBandDir;  // and their direction across it
  uniform float uShells;  // contours: how many shells from skin to heart
  uniform sampler2D uGas;
  uniform vec2 uGasTexel;
  uniform float uGasAmt;
  uniform int uNil;
  float ink(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }
  // How far into the cloud a point is: 0 at its skin, 1 at its heart, below 0 outside
  float cloud(vec2 lat, float zw) {
    float x = zw / uL * TAU;
    vec2 c = lat - uDriftA * vec2(sin(uDriftK.x * x + uDriftP.x), sin(uDriftK.y * x + uDriftP.y));
    float out_ = smoothstep(0.6, 1.0, length(c) / uR);
    if (out_ >= 1.0) return -1.0;
    c = twist(c, x);
    float s = textureLod(uSmooth, vec3(0.5 + 0.5 * c / uR, mod(zw, uL) / uL), 0.0).r;
    s += (envelope(zw) - 0.5) * uEnvSwing + uThresh;
    return (s - uField.x) / (uField.y - uField.x) - out_ * 1.5;
  }
#if FORM == 4
  vec2 hexAt(vec2 p) { // the centre of the column a point is in
    vec2 g = vec2(1.7320508, 3.0) * uCell;
    vec2 a = mod(p, g) - g * 0.5, b = mod(p - g * 0.5, g) - g * 0.5;
    return p - (dot(a, a) < dot(b, b) ? a : b);
  }
#endif
#if FORM == 5
  // The cloud, hollowed out along the flight and close to the eye, so the paper is cut away there
  // rather than turning see-through
  float cut(vec2 lat, float t) {
    return cloud(lat, uCamZ + t) - 0.15 - (1.0 - smoothstep(14.0, 55.0, length(lat))) - (1.0 - smoothstep(12.0, 55.0, t));
  }
#endif
  void main() {
    vec2 ray = foldRay((vUv * 2.0 - 1.0) * uTan);
    vec3 rd = vec3(ray, 1.0);
    vec3 eye = normalize(rd);
    float T = 1.0, A = 0.0, Sh = 0.0, was = -1.0, tWas = 0.0;
    vec3 cellWas = vec3(1e6);
    float first = ceil((uCamZ + 10.0) / uStep);
    // Planes are counted in k, which strides over the empty space well outside the cloud (skip):
    // most of a frame's rays cross mostly nothing, and every plane costs a read of the volume
    float k = -1.0, skip = 0.0;
    for (int i = 0; i < 400; i++) {
      k += 1.0 + skip;
      skip = 0.0;
      if (k >= uPlanes || T < 0.02) break;
      float t = (first + k + 0.5) * uStep - uCamZ;
      float a = 0.0, at = t, shade = 0.0;
      vec2 lat = ray * t;
#if FORM == 3
      float zw = uCamZ + t;
      float layer = floor(zw / uCell);
      // each layer is set down its own way: lined up, the beads left empty aisles
      vec2 shift = fract(sin(mod(layer, uBands) * vec2(12.9898, 78.233) + 1.7) * 43758.5);
      vec3 cell = vec3(floor(lat / uCell - shift), layer);
      if (cell == cellWas) continue;
      cellWas = cell;
      vec3 C = vec3((cell.xy + shift + 0.5) * uCell, (layer + 0.5) * uCell - uCamZ);
      float f = cloud(C.xy, C.z + uCamZ);
      if (f <= 0.0) continue;
      float tc = dot(C, rd) / dot(rd, rd);
      if (tc < 8.0) continue;
      float d = length(C - rd * tc);
      float near = smoothstep(14.0, 50.0, C.z), far = 1.0 - smoothstep(40.0, 120.0, C.z);
      float r = 0.34 * uCell * sqrt(clamp(f, 0.0, 1.0)) * near * mix(0.55, 1.0, far);
      float px = uPx * tc * (1.0 + 3.0 * max(0.0, -uEdge));
      a = ink(d - r, px);
      if (a <= 0.0) continue;
      vec3 N = (rd * tc - C) / max(r, 1e-3) - eye * sqrt(max(0.0, 1.0 - d * d / max(r * r, 1e-4)));
      a *= (0.2 + 0.6 * smoothstep(-0.6, 0.9, dot(N, vec3(uLight.xy, -abs(uLight.z) * 0.6)))) * far * smoothstep(0.0, 0.1, f);
#else
#if FORM != 4 && FORM != 5
      float f = cloud(lat, uCamZ + t);
      skip = f < -0.9 ? 2.0 : f < -0.4 ? 1.0 : 0.0;
      float prev = was, tPrev = tWas;
      was = f; tWas = t;
      if (i == 0 || max(f, prev) <= 0.0) continue;
#if FORM == 1
      // How much of the way between the two planes lies inside a shell, exactly (the field taken as
      // straight between them): a shell seen edge-on is crossed for longer, which is its bright rim
      float n = uShells * (1.0 + 0.4 * uEdge), w = 0.1;
      float x0 = max(0.0, min(f, prev)) * n, x1 = max(f, prev) * n;
      float full = max((max(f, prev) - min(f, prev)) * n, 1e-3);
      x0 += 1.0 - 0.5 * w; x1 += 1.0 - 0.5 * w; // the first shell is the skin
      float in0 = floor(x0) * w + max(0.0, fract(x0) - 1.0 + w), in1 = floor(x1) * w + max(0.0, fract(x1) - 1.0 + w);
      a = 1.0 - exp(-0.17 * clamp((in1 - in0) / full, 0.0, 1.0) * uStep * length(rd));
      vec3 p = vec3(lat, uCamZ + t) + uLight * 14.0;
      a *= mix(1.0, 0.45, smoothstep(0.0, 0.6, cloud(p.xy, p.z)));
#else
      float n = 2.0;
      float lo = floor(min(f, prev) * n + 0.75), hi = floor(max(f, prev) * n + 0.75);
      if (hi <= lo || hi < 1.0) continue;
      // Where between the two planes the skin is crossed, and which way it faces there
      at = mix(tPrev, t, clamp(((hi - 0.75) / n - prev) / (f - prev), 0.0, 1.0));
      vec3 p = vec3(ray * at, uCamZ + at);
      vec3 N = vec3(0.0);
      float f0 = (hi - 0.75) / n;
      for (int j = 0; j < 3 + uNil; j++) N[j] = f0 - cloud(p.xy + 4.0 * vec2(j == 0, j == 1), p.z + (j == 2 ? 4.0 : 0.0));
      N /= max(length(N), 1e-4);
      float face = abs(dot(N, eye));
      float lit = 0.45 + 0.55 * smoothstep(-0.5, 0.8, dot(N, uLight));
      float px = uPx * at;
      float u = dot(p.xy, uBandDir) / uCell + uBands * mod(p.z, uL) / uL;
      float per = px / uCell / max(face, 0.2);       // lines per pixel
      float duty = (0.12 + 0.46 * lit * lit) * smoothstep(0.05, 0.4, face); // each line tapers away at the outline
      float line = ink(abs(fract(u) - 0.5) - 0.5 * duty, per * (1.0 + 3.0 * max(0.0, -uEdge)));
      // lines too fine to draw become their own average
      line = mix(line, duty, smoothstep(0.2, 0.45, per));
      a = (0.03 + 0.7 * line) * mix(1.0, 0.3, step(1.5, hi)) * (0.4 + 0.6 * lit);
      a *= smoothstep(0.02, 0.12, face);
#endif
#endif
#if FORM < 4
      a *= smoothstep(14.0, 55.0, at) * (1.0 - smoothstep(110.0, 220.0, at));
#endif
#endif
#if FORM == 4
      vec2 mid = hexAt(lat);
      float seg = uBands; // a column's length
      // by the column's own whole numbers: hashed from its position, rounding gave one column several
      vec2 id = floor(mid / (uCell * vec2(0.8660254, 1.5)) + 0.5);
      vec2 rnd = fract(sin(vec2(dot(id, vec2(12.9898, 78.233)), dot(id, vec2(39.346, 11.135)))) * 43758.5);
      float slide = floor(rnd.x * 4.0) * 0.25 * seg;
      float layer = floor((uCamZ + t + slide) / seg);
      vec3 cell = vec3(id, layer);
      if (cell == cellWas) continue;
      cellWas = cell;
      float zc = (layer + 0.5) * seg - slide - uCamZ;
      float f = cloud(mid, zc + uCamZ);
      if (f <= 0.0 || zc < 10.0 || rnd.y > 0.65) continue;
      float k = sqrt(clamp(f * 1.4, 0.0, 1.0));
      float r = 0.78 * uCell * k * smoothstep(14.0, 50.0, zc);
      // The ray through the column: in at t0 by the face N, out at t1
      float t0 = zc - 0.42 * seg * k, t1 = zc + 0.42 * seg * k;
      vec3 N = vec3(0.0, 0.0, -1.0);
      for (int j = 0; j < 3 + uNil; j++) {
        float an = float(j) * 1.0471976;
        vec2 h = vec2(cos(an), sin(an));
        float m = dot(h, mid), dd = dot(h, ray);
        dd = abs(dd) < 1e-5 ? 1e-5 : dd;
        float e0 = (m - sign(dd) * r) / dd, e1 = (m + sign(dd) * r) / dd;
        if (e0 > t0) { t0 = e0; N = vec3(-sign(dd) * h, 0.0); }
        t1 = min(t1, e1);
      }
      if (t1 <= t0 || t0 < 6.0) continue;
      at = t0;
      lat = ray * at;
      float lit = smoothstep(-0.7, 0.9, dot(N, vec3(uLight.xy, -abs(uLight.z))));
      shade = 1.0 - lit;
      // a corner the ray only just clips is drawn faint: the column's smooth outline
      a = (0.25 + 0.4 * lit) * smoothstep(0.0, 4.0 * uPx * at * (1.0 + 3.0 * max(0.0, -uEdge)), t1 - t0);
      a *= smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(60.0, 170.0, at));
#endif
#if FORM == 5
      float f = cut(lat, t);
      skip = f < -0.9 ? 2.0 : f < -0.4 ? 1.0 : 0.0;
      float prev = was, tPrev = tWas;
      was = f; tWas = t;
      if (i == 0 || f <= 0.0 || prev > 0.0) continue;
      float ta = tPrev, tb = t; // outside, inside
      for (int j = 0; j < 7 + uNil; j++) {
        float tm = 0.5 * (ta + tb);
        if (cut(ray * tm, tm) > 0.0) tb = tm; else ta = tm;
      }
      at = tb;
      lat = ray * at;
      vec3 N = vec3(0.0);
      float f0 = cut(lat, at);
      for (int j = 0; j < 3 + uNil; j++) N[j] = f0 - cut(lat + 3.0 * vec2(j == 0, j == 1), at + (j == 2 ? 3.0 : 0.0));
      N /= max(length(N), 1e-4);
      // The layers are drawn on the cloud's smooth surface, not built: stepped for real, every step
      // stuck out past the outline as a tooth. Each lies in the shadow of the one in front of it.
      vec3 ahead = normalize(vec3(uBandDir, 1.0));
      float v = (uCamZ + at + dot(lat, uBandDir)) / uCell;
      float way = fract(v) * uCell / max(length(N - ahead * dot(N, ahead)), 0.15); // from its edge, along the surface
      float odd = mod(floor(v), 2.0);
      float px = uPx * at / max(abs(dot(N, eye)), 0.2);
      shade = 0.05 + 0.1 * odd + 0.25 * smoothstep(0.2, -0.8, dot(N, uLight));
      shade += (0.15 + 0.55 * exp(-way / 2.2)) * min(1.0, way / px);
      // all its layers too thin to draw: their average
      shade = mix(shade, 0.45, smoothstep(0.25, 0.6, px * max(length(N - ahead * dot(N, ahead)), 0.15) / uCell));
      a = smoothstep(0.0, 0.2, abs(dot(N, eye))); // a clean outline
      a *= 0.78 * (1.0 - smoothstep(90.0, 200.0, at));
#endif
#if FORM != 5
      // the path ahead stays open, so the artwork in the middle of the frame shows
      a *= mix(0.25, 1.0, smoothstep(8.0, 45.0, length(lat)));
#endif
      A += T * a;
      Sh += T * a * clamp(shade, 0.0, 1.0);
      T *= 1.0 - a;
    }
    vec4 g = texture2D(uGas, vUv) * 0.4 + 0.15 * (texture2D(uGas, vUv + vec2(uGasTexel.x, 0.0)) + texture2D(uGas, vUv - vec2(uGasTexel.x, 0.0)) + texture2D(uGas, vUv + vec2(0.0, uGasTexel.y)) + texture2D(uGas, vUv - vec2(0.0, uGasTexel.y)));
    float all = 1.0 - (1.0 - A * uStrength) * (1.0 - uGasAmt * g.a);
#if FORM >= 4
    gl_FragColor = vec4(all > 0.001 ? min(1.0, Sh * uStrength / all) : 0.0, g.gb, all);
#else
    gl_FragColor = vec4(g.rgb, all);
#endif
  }
`;
