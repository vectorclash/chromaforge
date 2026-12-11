// The layered stars (render/starLayers.js) in the 3D flight (PROTOTYPE, 2026-12-10). In 2D a star's
// detail depends on its size; here it depends on how big the star LOOKS from the camera, so each
// one unfolds as the flight reaches it: a dot, then spikes, then halo, ripple and rings.
//
// A star is drawn once per stage into a texture array -- FRAMES stages, evenly spaced in
// log(apparent size) -- by the 2D code itself, so a flight's stars are exactly the still's. On the
// GPU a star is one quad that crossfades between the two stages either side of its size. Every
// detailed star in the frame is ONE instanced draw call, refilled each frame with only the stars
// near enough to show more than a dot (a few hundred of ~36,000); the rest stay as points.
import * as THREE from 'three';
import { drawLayeredStar, STAR_LOD, STAR_TUNING } from '../render/starLayers';

const FRAMES = 16;
// The stages run from the size where spikes start to where nothing more changes, in u * detail.
export const V0 = STAR_LOD.spikes[0];
const V1 = 0.135;
const STRIDE = 12; // floats per instance: x y z size | 4 colour traits | white, minimum v, opacity, spare
const CAPACITY = 4096;

// ─── The stages ───────────────────────────────────────────────────────────────────────
const ATLASES = new Map();
const ATLASES_MAX = 2;

const makeCanvas = px => {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(px, px) : document.createElement('canvas');
  c.width = c.height = px;
  return c;
};
const frameV = i => V0 * Math.pow(V1 / V0, i / (FRAMES - 1));

// How far the drawing in `ctx` (px square, centred) reaches from its centre, as a share of px / 2.
function extent(ctx, px) {
  const d = ctx.getImageData(0, 0, px, px).data;
  let far = 0;
  for (let y = 0; y < px; y++)
    for (let x = 0; x < px; x++)
      if (d[(y * px + x) * 4 + 3] > 2) far = Math.max(far, Math.abs(x + 0.5 - px / 2), Math.abs(y + 0.5 - px / 2));
  return (far + 1) / (px / 2);
}

// Yields between stages so a build never holds the page for the whole set.
function* atlasSteps(look, px) {
  const tuning = { ...STAR_TUNING, ...look.tuning };
  const data = new Uint8Array(px * px * FRAMES);
  const reach = new Float32Array(FRAMES);
  const probePx = 160;
  const probe = makeCanvas(probePx).getContext('2d', { willReadFrequently: true });
  const ctx = makeCanvas(px).getContext('2d', { willReadFrequently: true });
  const widest = Math.max(tuning.length, 2.4) * 1.08;
  for (let i = 0; i < FRAMES; i++) {
    const u = frameV(i) / (tuning.detail || 1);
    const opts = { ...look, seed: 7 };
    // Small first, to find how far this stage reaches, so its texture is spent on the star.
    probe.clearRect(0, 0, probePx, probePx);
    drawLayeredStar(probe, probePx / 2, probePx / 2, probePx / widest, u, opts);
    reach[i] = Math.min(widest, extent(probe, probePx) * widest * 1.04);
    ctx.clearRect(0, 0, px, px);
    drawLayeredStar(ctx, px / 2, px / 2, px / reach[i], u, opts);
    const rgba = ctx.getImageData(0, 0, px, px).data;
    const at = i * px * px;
    for (let k = 0; k < px * px; k++) data[at + k] = rgba[k * 4 + 3];
    yield;
  }
  const tex = new THREE.DataArrayTexture(data, px, px, FRAMES);
  tex.format = THREE.RedFormat;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return { tex, reach };
}

async function starAtlas(look, px) {
  const key = JSON.stringify([look.telescope, look.style, look.roundHalos, look.tuning, px]);
  if (!ATLASES.has(key)) {
    const work = (async () => {
      const gen = atlasSteps(look, px);
      let step = gen.next();
      while (!step.done) {
        await new Promise(r => setTimeout(r, 0));
        step = gen.next();
      }
      return step.value;
    })();
    work.catch(() => ATLASES.delete(key));
    ATLASES.set(key, work);
    if (ATLASES.size > ATLASES_MAX) {
      const oldest = ATLASES.keys().next().value;
      ATLASES.get(oldest).then(a => a.tex.dispose(), () => {});
      ATLASES.delete(oldest);
    }
  }
  return ATLASES.get(key);
}

// ─── Shaders ──────────────────────────────────────────────────────────────────────────
// u: a star's size on screen as a share of the frame's height, which is what the 2D rule measures.
const starVert = (SPACE, COLOR) => /* glsl */ `
  ${SPACE}
  ${COLOR}
  attribute vec4 aPos;   // world position, size
  attribute vec4 aMisc;  // near-white flag (aWhite), smallest v drawn, opacity
  uniform float uDetail;
  uniform float uReach[${FRAMES}];
  varying vec2 vP;
  varying vec3 vCol;
  varying vec4 vStage; // stage, blend to the next, and each one's 1 / reach
  varying vec3 vOut;   // alpha, and the next stage's 1 / reach
  void main() {
    vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
    float d = -mv.z;
    float w = warpW(d);
    mv.xy *= w;
    float size = aPos.w * w;
    float u = size * projectionMatrix[1][1] / (2.0 * max(d, 0.01));
    float v = u * uDetail;
    float alpha = aMisc.z * haze(d) * smoothstep(0.4, 2.5, d);
    // A point star hands over to its quad as it reaches the first stage (see the points' uDetailFade).
    if (aMisc.y > 0.0) alpha *= smoothstep(aMisc.y * 0.85, aMisc.y, v);
    if (d < 0.2 || alpha < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float f = clamp(log2(v / ${V0.toFixed(5)}) / ${Math.log2(V1 / V0).toFixed(5)}, 0.0, 1.0) * ${(FRAMES - 1).toFixed(1)};
    int i = int(min(floor(f), ${(FRAMES - 2).toFixed(1)}));
    float r0 = uReach[i];
    float r1 = uReach[i + 1];
    float r = max(r0, r1);
    vP = position.xy * r;
    vStage = vec4(float(i), f - float(i), 1.0 / r0, 1.0 / r1);
    vOut = vec3(alpha, 0.0, 0.0);
    vCol = starColour();
    mv.xy += vP * size * 0.5;
    gl_Position = projectionMatrix * mv;
  }
`;
const STAR_FRAG = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray uAtlas;
  varying vec2 vP;
  varying vec3 vCol;
  varying vec4 vStage;
  varying vec3 vOut;
  float stage(float i, float k) {
    vec2 q = vP * k;
    return texture(uAtlas, vec3(vec2(q.x, -q.y) * 0.5 + 0.5, i)).r * step(max(abs(q.x), abs(q.y)), 1.0);
  }
  void main() {
    float i = floor(vStage.x + 0.5);
    float a = mix(stage(i, vStage.z), stage(i + 1.0, vStage.w), vStage.y) * vOut.x;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vCol, a);
  }
`;
// A constellation line: a thin quad between two stars, feathered instead of multisampled. It shows
// once BOTH its stars are near enough to have spikes, the 2D rule, and dims where it meets them.
const linkVert = (SPACE, COLOR) => /* glsl */ `
  ${SPACE}
  ${COLOR}
  attribute vec4 aFrom; // position, size
  attribute vec4 aTo;
  uniform float uDetail;
  uniform vec2 uView;
  uniform float uWidth;
  varying vec3 vCol;
  varying float vT;
  varying float vSide;
  varying float vAlpha;
  float spikesOf(vec4 mv, float size) {
    float d = max(0.01, -mv.z);
    return smoothstep(${STAR_LOD.spikes[0].toFixed(4)}, ${STAR_LOD.spikes[1].toFixed(4)}, size * warpW(d) * projectionMatrix[1][1] / (2.0 * d) * uDetail);
  }
  void main() {
    vec4 a = modelViewMatrix * vec4(aFrom.xyz, 1.0);
    vec4 b = modelViewMatrix * vec4(aTo.xyz, 1.0);
    const float NEAR = -0.6;
    if (a.z > NEAR && b.z > NEAR) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // A star that has gone past keeps its line: whoever is still ahead decides.
    float on = min(a.z > NEAR ? 1.0 : spikesOf(a, aFrom.w), b.z > NEAR ? 1.0 : spikesOf(b, aTo.w));
    vAlpha = on * haze(-min(a.z, b.z));
    if (vAlpha < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float t0 = 0.0;
    float t1 = 1.0;
    vec4 a0 = a;
    if (a.z > NEAR) { t0 = (NEAR - a.z) / (b.z - a.z); a = mix(a0, b, t0); }
    if (b.z > NEAR) { t1 = (NEAR - a0.z) / (b.z - a0.z); b = mix(a0, b, t1); }
    a.xy *= warpW(-a.z);
    b.xy *= warpW(-b.z);
    vec4 pa = projectionMatrix * a;
    vec4 pb = projectionMatrix * b;
    vec2 sa = pa.xy / pa.w * uView * 0.5;
    vec2 sb = pb.xy / pb.w * uView * 0.5;
    vec2 dir = sb - sa;
    float len = max(length(dir), 1e-4);
    dir /= len;
    float end = position.x * 0.5 + 0.5;
    vT = mix(t0, t1, end);
    vSide = position.y;
    vCol = starColour();
    vec2 p = mix(sa, sb, end) + vec2(-dir.y, dir.x) * position.y * (uWidth * 0.5 + 1.0);
    gl_Position = vec4(p / (uView * 0.5), 0.0, 1.0);
  }
`;
const LINK_FRAG = /* glsl */ `
  uniform float uWidth;
  uniform float uStrength;
  varying vec3 vCol;
  varying float vT;
  varying float vSide;
  varying float vAlpha;
  void main() {
    float px = (1.0 - abs(vSide)) * (uWidth * 0.5 + 1.0);
    float edge = clamp(px, 0.0, 1.0);
    float ends = mix(0.3, 1.0, smoothstep(0.0, 0.16, vT) * smoothstep(0.0, 0.16, 1.0 - vT));
    gl_FragColor = vec4(vCol, vAlpha * uStrength * edge * ends);
  }
`;

// ─── Scene piece ──────────────────────────────────────────────────────────────────────
// A field's stars in order of z, so the ones within reach of the camera are one run. Kept on the
// field, which is shared by every design (tunnelScene's STAR_FIELD_CACHE).
function byZ(field) {
  if (field.byZ) return field.byZ;
  const order = Uint32Array.from({ length: field.count }, (_, i) => i).sort((p, q) => field.pos[p * 3 + 2] - field.pos[q * 3 + 2]);
  field.byZ = { order, z: Float32Array.from(order, i => field.pos[i * 3 + 2]) };
  return field.byZ;
}
const lowerBound = (z, v) => {
  let lo = 0;
  let hi = z.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (z[m] < v) lo = m + 1;
    else hi = m;
  }
  return lo;
};

// `fields`: [{ field, size, opacity, turn, slide }] of point stars; `large`: { field, sizes }.
// space: { SPACE_GLSL, STAR_COLOR_GLSL, colourUniforms, starBlend, VIEW_FAR, TAN_REF, warpW }.
export function createStarQuads({ look, L, fields, large, px, space }) {
  const tuning = { ...STAR_TUNING, ...look.tuning };
  const detail = tuning.detail || 1;
  const group = new THREE.Group();
  const disposables = [];

  const geo = new THREE.InstancedBufferGeometry();
  const corners = new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3);
  geo.setAttribute('position', corners);
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(CAPACITY * STRIDE), STRIDE);
  buf.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aPos', new THREE.InterleavedBufferAttribute(buf, 4, 0));
  geo.setAttribute('aStar', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  geo.setAttribute('aWhite', new THREE.InterleavedBufferAttribute(buf, 1, 8));
  geo.setAttribute('aMisc', new THREE.InterleavedBufferAttribute(buf, 4, 8));
  geo.instanceCount = 0;
  const uniforms = {
    ...space.colourUniforms,
    uDetail: { value: detail },
    uReach: { value: new Float32Array(FRAMES).fill(1) },
    uAtlas: { value: null }
  };
  const mat = space.starBlend(
    new THREE.ShaderMaterial({ vertexShader: starVert(space.SPACE_GLSL, space.STAR_COLOR_GLSL), fragmentShader: STAR_FRAG, uniforms })
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false; // until its stages are drawn
  mesh.renderOrder = 2;
  group.add(mesh);
  disposables.push(geo, mat);

  let disposed = false;
  const ready = starAtlas(look, px).then(a => {
    if (disposed) return;
    uniforms.uAtlas.value = a.tex;
    uniforms.uReach.value = a.reach;
    mesh.visible = true;
  });

  const spin = fields.map(f => ({ ...f, c: Math.cos(f.turn), s: Math.sin(f.turn), world: f.size * space.TAN_REF, sorted: byZ(f.field) }));
  const out = buf.array;
  let n = 0;
  const put = (x, y, z, size, f, i, minV, opacity) => {
    if (n >= CAPACITY) return;
    const o = n++ * STRIDE;
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = z;
    out[o + 3] = size;
    out[o + 4] = f.cyclePhase[i];
    out[o + 5] = f.hue[i];
    out[o + 6] = f.sat[i];
    out[o + 7] = f.lit[i];
    out[o + 8] = f.white[i];
    out[o + 9] = minV;
    out[o + 10] = opacity;
  };

  function update(camera, camZ) {
    n = 0;
    const p11 = 1 / Math.tan((camera.fov * Math.PI) / 360);
    const tanX = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
    // The large ones, at any distance
    const lf = large.field;
    for (let i = 0; i < lf.count; i++) {
      let dz = (((lf.pos[i * 3 + 2] - camZ) % L) + L) % L;
      if (dz > L - 2) dz -= L;
      if (dz > space.VIEW_FAR) continue;
      put(lf.pos[i * 3], lf.pos[i * 3 + 1], camZ + dz, large.sizes[i], lf, i, 0, 1);
    }
    // The small ones, only as far off as they can show more than a dot
    for (const { field, opacity, c, s, slide, world, sorted } of spin) {
      const dMax = Math.min(space.VIEW_FAR, (world * p11 * detail) / (2 * V0 * 0.85));
      const start = (((camZ - slide) % L) + L) % L;
      let k = lowerBound(sorted.z, start);
      for (let seen = 0; seen < field.count; seen++, k++) {
        if (k >= field.count) k = 0;
        const i = sorted.order[k];
        const z = field.pos[i * 3 + 2];
        const dz = z >= start ? z - start : z - start + L;
        if (dz > dMax) break;
        const px0 = field.pos[i * 3];
        const py0 = field.pos[i * 3 + 1];
        // Well off the side of the frame, spikes and all
        if (Math.hypot(px0, py0) > dz * Math.hypot(tanX, 1 / p11) + world * 2) continue;
        put(px0 * c - py0 * s, px0 * s + py0 * c, camZ + dz, world, field, i, V0, opacity);
      }
    }
    geo.instanceCount = n;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, n * STRIDE);
    buf.needsUpdate = true;
  }

  // Constellation lines join the large stars, each to its nearest in space.
  let linkUniforms = null;
  if (look.links && tuning.links > 0) {
    const lf = large.field;
    const pairs = new Map();
    for (let i = 0; i < lf.count; i++) {
      const near = [];
      for (let j = 0; j < lf.count; j++) {
        if (j === i) continue;
        let dz = lf.pos[j * 3 + 2] - lf.pos[i * 3 + 2];
        dz -= Math.round(dz / L) * L;
        const d = Math.hypot(lf.pos[j * 3] - lf.pos[i * 3], lf.pos[j * 3 + 1] - lf.pos[i * 3 + 1], dz);
        if (d < 60) near.push({ j, d, dz });
      }
      near.sort((p, q) => p.d - q.d);
      for (const { j, dz } of near.slice(0, 2)) {
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (!pairs.has(key)) pairs.set(key, { i, j, dz });
      }
    }
    const from = [];
    const to = [];
    const star = [];
    const whites = [];
    for (const { i, j, dz } of pairs.values()) {
      from.push(...lf.pos.subarray(i * 3, i * 3 + 3), large.sizes[i]);
      to.push(lf.pos[j * 3], lf.pos[j * 3 + 1], lf.pos[i * 3 + 2] + dz, large.sizes[j]);
      star.push(lf.cyclePhase[i], lf.hue[i], lf.sat[i], lf.lit[i]);
      whites.push(0);
    }
    const lg = new THREE.InstancedBufferGeometry();
    lg.setAttribute('position', corners);
    lg.setIndex([0, 1, 2, 0, 2, 3]);
    lg.setAttribute('aFrom', new THREE.InstancedBufferAttribute(new Float32Array(from), 4));
    lg.setAttribute('aTo', new THREE.InstancedBufferAttribute(new Float32Array(to), 4));
    lg.setAttribute('aStar', new THREE.InstancedBufferAttribute(new Float32Array(star), 4));
    lg.setAttribute('aWhite', new THREE.InstancedBufferAttribute(new Float32Array(whites), 1));
    lg.instanceCount = pairs.size;
    linkUniforms = {
      ...space.colourUniforms,
      uDetail: { value: detail },
      uView: { value: new THREE.Vector2(1, 1) },
      uWidth: { value: 1 },
      uStrength: { value: tuning.links }
    };
    const lm = space.starBlend(
      new THREE.ShaderMaterial({ vertexShader: linkVert(space.SPACE_GLSL, space.STAR_COLOR_GLSL), fragmentShader: LINK_FRAG, uniforms: linkUniforms })
    );
    lm.side = THREE.DoubleSide;
    disposables.push(lg, lm);
    for (const zOff of [-L, 0, L]) {
      const m = new THREE.Mesh(lg, lm);
      m.position.z = zOff;
      m.frustumCulled = false;
      m.renderOrder = 1;
      group.add(m);
    }
  }

  return {
    group,
    ready,
    update,
    detail,
    count: () => n,
    setView(w, h) {
      if (!linkUniforms) return;
      linkUniforms.uView.value.set(w, h);
      const line = h * 0.00085;
      linkUniforms.uWidth.value = Math.max(1, line);
      linkUniforms.uStrength.value = tuning.links * Math.min(1, line);
    },
    dispose() {
      disposed = true;
      for (const d of disposables) d.dispose();
    }
  };
}
