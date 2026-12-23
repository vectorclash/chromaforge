// The press: any picture (a piece, the live flight, a turning shirt, a photo) printed another way, every
// frame -- in flat inks, as halftone plates slightly out of register, or as contour lines. One WebGL2
// pass, so a moving picture can be printed as easily as a still one.
import tinycolor from 'tinycolor2';
import { H, W } from './kit';

const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
// The frame's height is written in, so this is built once the frame is set
const frag = () => `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 size, at, pin, cut;
uniform float scale, rot, cell, tear, slip, amp, seed, lines;
uniform int mode;
uniform bool clear;
uniform vec3 ink[3];
out vec4 o;
float hash(float n){return fract(sin(n*91.17+seed*7.3)*43758.5453);}
vec4 pick(vec2 p,float lod){
  vec2 d=p-at; float c=cos(rot), s=sin(rot);
  vec2 q=mat2(c,-s,s,c)*d/scale+pin*size;
  vec2 uv=q/size;
  if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1)))) return vec4(0);
  return textureLod(src,uv,max(0.,lod-log2(max(scale,.001))));
}
float lum(vec4 c){return dot(c.rgb,vec3(.299,.587,.114));}
float dots(vec2 p,float a,vec2 off,float pitch,int plate){
  float c=cos(a), s=sin(a); mat2 m=mat2(c,-s,s,c);
  vec2 g=m*(p+off)/pitch, id=floor(g)+.5;
  vec4 t=pick(transpose(m)*id*pitch-off,log2(pitch));
  float hi=max(t.r,max(t.g,t.b)), lo=min(t.r,min(t.g,t.b));
  float v=plate==0?1.-lum(t):(hi-lo);
  v*=t.a>.4?1.:0.;
  float r=sqrt(clamp(v,0.,1.))*.72;
  return 1.-smoothstep(r-.7/pitch,r+.7/pitch,length(g-id));
}
void main(){
  vec2 p=vec2(gl_FragCoord.x,${H}.-gl_FragCoord.y);
  if(tear>0.){float b=floor(p.y/20.+3.*hash(floor(p.y/160.)));p.x+=(hash(b)-.5)*tear*step(.35,hash(b+9.));}
  if(mode==0){vec4 c=pick(p,0.);if(!clear&&c.a<1.)c=vec4(mix(ink[0],c.rgb,c.a),1);o=vec4(c.rgb*c.a,c.a);return;}
  vec3 c=ink[0]; float a=1.;
  if(mode==1){
    vec2 id=floor(p/cell); vec4 t=pick((id+.5)*cell,log2(cell));
    a=step(.45,t.a);
    float even=mod(id.x+id.y,2.)-.5; float v=lum(t)+even*.07;
    c=v>cut.y?ink[2]:v>cut.x?ink[1]:ink[0];
  } else if(mode==2){
    a=pick(p,0.).a;
    float x=dots(p,.42,vec2(slip,slip*.6),cell,1), y=dots(p,1.2,vec2(-slip,slip*.3),cell,0);
    c=mix(c,ink[1],x); c=mix(c,ink[2],y);
    a=max(a,max(x,y));
  } else {
    vec4 t=pick(p,3.5);
    float v=(p.y-amp*lum(t)*t.a)/cell;
    float d=abs(fract(v)-.5)/max(fwidth(v),.0001);
    float line=(1.-smoothstep(lines*.5-.5,lines*.5+.5,d))*smoothstep(.35,.6,t.a);
    c=mix(c,lum(t)>cut.y?ink[2]:ink[1],line); a=line;
  }
  if(!clear) o=vec4(c,1); else o=vec4(c*a,a);
}`;
const MODES = { plain: 0, flats: 1, dots: 2, lines: 3 };

export function createPress() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W, H];
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!gl) throw new Error('This look needs WebGL2.');
  const prog = gl.createProgram();
  for (const kind of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER]) {
    const code = kind === gl.VERTEX_SHADER ? VERT : frag();
    const s = gl.createShader(kind);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.viewport(0, 0, W, H);
  const at = Object.fromEntries(
    'size at pin cut scale rot cell tear slip amp seed lines mode clear ink'
      .split(' ')
      .map(n => [n, gl.getUniformLocation(prog, n)])
  );
  const kept = new Map();
  const inks = new Map();
  const rgb = c => {
    if (!inks.has(c)) {
      const { r, g, b } = tinycolor(c).toRgb();
      inks.set(c, [r / 255, g / 255, b / 255]);
    }
    return inks.get(c);
  };
  /**
   * Print `src` over the whole frame. `x`,`y`: where on the frame the source's point `pin` (0..1) sits;
   * `zoom` 1 covers the frame. `live`: the source changes, so it is read again.
   */
  function press(
    src,
    {
      how = 'plain',
      ink = ['#0c0c0e', '#ffffff', '#ffffff'],
      x = W / 2,
      y = H / 2,
      pin = [0.5, 0.5],
      zoom = 1,
      rot = 0,
      cell = 10,
      cut = [0.33, 0.66],
      tear = 0,
      slip = 0,
      amp = 90,
      lines = 3,
      seed = 0,
      clear = false,
      live = false
    } = {}
  ) {
    const [sw, sh] = [src.naturalWidth || src.width, src.naturalHeight || src.height];
    const fresh = !kept.has(src);
    if (fresh) kept.set(src, gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, kept.get(src));
    if (fresh || live) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.uniform2f(at.size, sw, sh);
    gl.uniform2f(at.at, x, y);
    gl.uniform2f(at.pin, pin[0], pin[1]);
    gl.uniform2f(at.cut, cut[0], cut[1]);
    gl.uniform1f(at.scale, Math.max(W / sw, H / sh) * zoom);
    gl.uniform1f(at.rot, rot);
    gl.uniform1f(at.cell, cell);
    gl.uniform1f(at.tear, tear);
    gl.uniform1f(at.slip, slip);
    gl.uniform1f(at.amp, amp);
    gl.uniform1f(at.lines, lines);
    gl.uniform1f(at.seed, seed);
    gl.uniform1i(at.mode, MODES[how]);
    gl.uniform1i(at.clear, clear ? 1 : 0);
    gl.uniform3fv(at.ink, ink.flatMap(rgb));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }
  press.dispose = () => {
    kept.clear();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
  return press;
}

// Where a picture's own tones divide into three about equal parts, so flat inks always show its shapes
export function tonesOf(src) {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, 48, 48);
  const d = g.getImageData(0, 0, 48, 48).data;
  const v = [];
  for (let i = 0; i < d.length; i += 4)
    if (d[i + 3] > 128) v.push((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255);
  v.sort((a, b) => a - b);
  return [v[Math.floor(v.length * 0.38)] ?? 0.33, v[Math.floor(v.length * 0.74)] ?? 0.66];
}
