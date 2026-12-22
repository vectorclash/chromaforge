// The two parts of the assembly shot that need a GPU: ~100,000 star specks flying at once, and the
// nebula growing out of its own densest gas. One WebGL2 canvas serves both; the caller copies each
// result into its 2D frame straight after drawing it, in the same task.

const QUAD_VERT = `#version 300 es
in vec2 aCorner;
out vec2 vUv;
void main() {
  vUv = aCorner * 0.5 + 0.5;
  gl_Position = vec4(aCorner, 0.0, 1.0);
}`;

// The finished nebula layer, let in where its own gas is thickest first, pulled in from a slight
// swirl that has unwound by the time it is all there. At uP = 1 it is the layer exactly.
const NEBULA_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uP;
uniform float uAspect;
in vec2 vUv;
out vec4 frag;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; }
  return s;
}
void main() {
  float rest = 1.0 - uP;
  vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(c);
  float turn = rest * rest * 1.1 * exp(-1.2 * r);
  float cs = cos(turn), sn = sin(turn);
  vec2 q = mat2(cs, -sn, sn, cs) * c * (1.0 + 0.25 * rest * rest);
  vec2 flow = vec2(fbm(c * 3.0 + uP * 0.8), fbm(c * 3.0 + 19.0 - uP * 0.8)) - 0.47;
  q += flow * 0.35 * rest * rest;
  vec2 uv = q / vec2(uAspect, 1.0) + 0.5;
  vec4 tex = textureLod(uTex, uv, 0.0);
  float gas = textureLod(uTex, uv, 5.0).a;
  float order = 0.5 * (1.0 - gas) + 0.3 * fbm(c * 5.0) + 0.35 * min(r, 1.0);
  float front = uP * 1.35;
  float shown = smoothstep(0.0, 0.28, front - order);
  shown = mix(shown, 1.0, smoothstep(0.85, 1.0, uP));
  float edge = shown * (1.0 - shown) * 4.0 * rest;
  frag = tex * shown * (1.0 + edge * 0.9);
}`;

// A star as a capsule from where it is to where it was a moment ago. White: the caller tints the
// whole layer with the design's own star gradient.
const STAR_VERT = `#version 300 es
in vec2 aCorner;
in vec4 aStar;  // x, y from the centre; radius; the second it stops
uniform vec2 uRes;
uniform float uT;
uniform float uSpeed;
uniform float uTail;
uniform float uLead;
uniform vec2 uShift;
out vec2 vP;
flat out vec2 vHalf;
flat out float vA;
void main() {
  float left = max(0.0, aStar.w - uT);
  float was = max(0.0, aStar.w - (uT - uTail));
  vec2 head = aStar.xy / (1.0 + uSpeed * left);
  vec2 tail = aStar.xy / (1.0 + uSpeed * was);
  float grow = 1.0 / (1.0 + 0.35 * uSpeed * left);
  float want = aStar.z * grow;
  float r = max(want, 0.55);
  vec2 d = head - tail;
  float len = length(d);
  vec2 dir = len > 1e-3 ? d / len : vec2(1.0, 0.0);
  vec2 mid = (head + tail) * 0.5;
  vHalf = vec2(len * 0.5, r);
  vP = aCorner * vec2(len * 0.5 + r + 1.0, r + 1.0);
  vec2 p = mid + dir * vP.x + vec2(-dir.y, dir.x) * vP.y + uShift;
  // Dimmer the longer it is smeared, but never by the full amount: a streak has to read
  vA = min(1.0, want / r) * smoothstep(uLead, uLead * 0.55, left) / (1.0 + 0.025 * len / r);
  gl_Position = vec4(p.x / uRes.x * 2.0, -p.y / uRes.y * 2.0, 0.0, 1.0);
}`;
const STAR_FRAG = `#version 300 es
precision highp float;
in vec2 vP;
flat in vec2 vHalf;
flat in float vA;
out vec4 frag;
void main() {
  float x = max(abs(vP.x) - vHalf.x, 0.0);
  float d = length(vec2(x, vP.y)) - vHalf.y;
  float along = vHalf.x > 0.5 ? smoothstep(-1.1, 1.0, vP.x / (vHalf.x + vHalf.y)) : 1.0;
  float a = clamp(0.5 - d, 0.0, 1.0) * vA * along;
  frag = vec4(a);
}`;

function program(gl, vert, frag) {
  const p = gl.createProgram();
  for (const [type, src] of /** @type {[number, string][]} */ ([
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag]
  ])) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aCorner');
  gl.bindAttribLocation(p, 1, 'aStar');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

/**
 * @param {number} width
 * @param {number} height
 * @param {{ nebula: HTMLCanvasElement | null, stars: Float32Array }} parts `nebula` the finished layer,
 *   `stars` four numbers each: x and y from the centre, radius, and the second it stops
 */
export function createFilmGl(width, height, { nebula, stars }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) throw new Error('This page needs WebGL2');
  const nebulaP = program(gl, QUAD_VERT, NEBULA_FRAG);
  const starP = program(gl, STAR_VERT, STAR_FRAG);

  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const starBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
  gl.bufferData(gl.ARRAY_BUFFER, stars, gl.STATIC_DRAW);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);

  if (nebula) {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, nebula);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
  }
  const set = (p, name, ...v) => gl[`uniform${v.length}f`](gl.getUniformLocation(p, name), ...v);
  const begin = p => {
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(p);
  };

  return {
    canvas,
    nebula(p) {
      begin(nebulaP);
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(1);
      set(nebulaP, 'uP', p);
      set(nebulaP, 'uAspect', width / height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return canvas;
    },
    /** `lead`: seconds before its stop that a star first shows. `tail`: seconds of its path it smears over. */
    stars(t, { speed, tail, lead, shift }) {
      begin(starP);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enableVertexAttribArray(1);
      set(starP, 'uRes', width, height);
      set(starP, 'uT', t);
      set(starP, 'uSpeed', speed);
      set(starP, 'uTail', tail);
      set(starP, 'uLead', lead);
      set(starP, 'uShift', shift[0], shift[1]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, stars.length / 4);
      return canvas;
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}
