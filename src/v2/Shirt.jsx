// The shirt on the homepage. Spin it, flick it, press it for the shop. A new piece is printed on it last: the
// print climbs from hem to collar in blocks, over cloth left bare just ahead of it. The first one does too: the shirt
// comes in blank.
// Shuffle breaks its picture up (the tearing and color split of v1's shirt) while the new print goes on, and so does a hard spin.
// It has no other tricks on purpose. Unfolding into its panels ("doesn't really have much purpose") and turning
// round as it was printed ("a little silly") were both tried and taken out.
import React, { useEffect, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import {
  addStudioLighting,
  applyFabricToShells,
  makeFabricTexture
} from '../components/shirtStudio';
import { TEXTURE_SIZE, composeShirtSheet } from '../components/TshirtPreview';
import { NEBULA_PIXELS_LITE } from '../render/nebula';
import { PRIORITY_SHIRT } from '../render/renderOffThread';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { inksOf } from './ink';
import { animate, calm, play, tempo } from './motion';
import { color, time } from './tokens';

const BODY = [1062, 1366]; // what the print is drawn at, about twice what the screen shows
const SLEEVE = [728, 437];
const ROOM = 1.3; // canvas over layout box, so a spinning sleeve is never cut
const TAU = Math.PI * 2;
// How fast it has to be turning, in radians a second, before its picture breaks up. A nudge or a single turn stays
// under this; a flick that sends it round twice does not.
const HARD = 12;

// The new print climbs the shirt in blocks. Just ahead of it the cloth is bare, the way a print head
// leaves nothing until it has passed.
const CLIMB = /* glsl */ `
uniform sampler2D uFresh;
uniform float uClimb;
uniform vec2 uSpan;
varying vec3 vWorn;
float grain(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
vec4 climb(vec4 worn, vec2 uv) {
  if (uClimb <= 0.0) return worn;
  float y = (vWorn.y - uSpan.x) / (uSpan.y - uSpan.x);
  float around = atan(vWorn.x, vWorn.z) / 6.2831853 + 0.5;
  vec2 cell = floor(vec2(around * 26.0, y * 20.0));
  float at = (cell.y + 0.5) / 20.0 * 0.74 + grain(cell) * 0.08;
  float gone = uClimb - at;
  vec4 bare = mix(worn, vec4(vec3(0.93), 1.0), smoothstep(0.0, 0.06, gone));
  return mix(bare, texture2D(uFresh, uv), smoothstep(0.1, 0.18, gone));
}
`;
// The picture breaking up, the way a signal does: several faults at once, each on its own uneven clock, most of
// them slight and a few hard. In one pass, three reads a pixel.
//   bands   cut to uneven heights; most slip a hair, now and then one goes far, and a thin one smears
//   patches a few areas at a time, wide ones, each a grid whose cells split into smaller grids. A cell is taken from
//           elsewhere, gone coarse, or turned to static or a barcode in the new piece's colors, and a patch mostly
//           has one of these, so it hangs together. Flat bars lie over it and run out past its ends.
//   color   never apart by the same amount twice
const GLITCH = /* glsl */ `
uniform sampler2D uPicture;
uniform float uAmount;
uniform float uTime;
uniform float uFront;
uniform float uScale;
uniform vec3 uInks[5];
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// Counts up unevenly: some of its beats are held, some hardly seen
float beat(float rate, float from) {
  float t = uTime * rate + from;
  return floor(t + 0.5 * sin(t * 1.7) + 0.2 * sin(t * 0.61));
}
vec3 inkAt(float h) {
  int n = int(h * 4.999);
  for (int i = 0; i < 5; i++) if (i == n) return uInks[i];
  return uInks[0];
}
void main() {
  vec2 uv = (vUv - 0.5) * uScale + 0.5;
  // Worst where the new print is going on
  float near = uFront < 0.0 ? 0.45 : 1.0 - smoothstep(0.03, 0.34, abs(uv.y - uFront));
  // Mostly slight, with moments that are not
  float surge = hash(vec2(beat(7.0, 3.0), 1.7));
  float power = uAmount * (surge < 0.3 ? 0.15 : 0.35 + 0.65 * surge);

  float now = beat(13.0, 0.0);
  float lo = 0.0;
  float hi = 1.0;
  float id = hash(vec2(now, 4.1));
  for (int i = 0; i < 6; i++) {
    float n = float(i);
    if (i > 1 && hash(vec2(id, 5.3 + n)) < 0.26) break;
    float cut = mix(lo, hi, 0.16 + 0.68 * hash(vec2(id, n)));
    if (uv.y < cut) hi = cut; else lo = cut;
    id = hash(vec2(id, uv.y < cut ? 11.0 : 23.0));
  }
  float tall = hi - lo;
  float how = hash(vec2(id, 2.0));
  float slip = step(0.4, hash(vec2(id, 1.0))) * (0.006 + 0.03 * how * how + 0.12 * pow(how, 16.0));
  slip *= sign(hash(vec2(id, 3.0)) - 0.5) * power * (0.5 + near);
  // A trembling of single lines
  float line = floor(uv.y * 150.0);
  slip += (hash(vec2(line, floor(uTime * 24.0))) - 0.5) * 0.01 * near * power;
  vec2 at = uv + vec2(slip, 0.0);
  if (tall < 0.05 && hash(vec2(id, 6.0)) < 0.35 * power) at.x = (floor(at.x * 7.0) + 0.5) / 7.0;

  vec4 paint = vec4(0.0); // a flat color over the picture, and how much of it there is
  float bars = 0.0;
  float loose = 0.0;
  vec2 unit = vec2(0.075, 0.045);
  for (int i = 0; i < 3; i++) {
    float n = float(i);
    vec2 key = vec2(beat(5.0 + 1.3 * n, n * 9.0), n * 17.0 + 3.0);
    if (hash(key) > 0.2 + 0.5 * uAmount) continue;
    vec2 most = vec2(4.0 + floor(5.0 * hash(key + 0.2)), 2.0 + floor(3.0 * hash(key + 0.4)));
    float up = uFront < 0.0 ? hash(key + 0.6) * 0.8 + 0.1 : uFront + (hash(key + 0.6) - 0.5) * 0.3;
    vec2 from = floor(vec2(0.15 + 0.7 * hash(key + 0.8), up) / unit - most * 0.5);
    vec2 spot = uv / unit - from;

    for (int k = 0; k < 4; k++) {
      vec2 bar = key + float(k) * 3.7 + 40.0;
      if (hash(bar) > 0.25 + 0.6 * uAmount) continue;
      float thick = hash(bar + 0.1);
      thick = 0.06 + 0.7 * thick * thick * thick;
      float mid = hash(bar + 0.3) * most.y;
      float left = (hash(bar + 0.5) * 1.1 - 0.35) * most.x;
      float wide = (0.25 + 0.7 * hash(bar + 0.7)) * most.x;
      if (abs(spot.y - mid) < thick * 0.5 && spot.x > left && spot.x < left + wide) {
        paint = vec4(inkAt(hash(bar + 0.9)), 1.0);
        bars = 1.0;
      }
    }

    if (spot.x < 0.0 || spot.y < 0.0 || spot.x >= most.x || spot.y >= most.y) continue;
    // Which cell of the grid, going down into a smaller grid wherever one has split
    vec2 cell = floor(spot);
    vec2 inside = fract(spot);
    float fine = 1.0;
    float roll = hash(cell + key * 1.7);
    // Its outline is ragged: cells at the rim are often whole
    bool rim = cell.x < 1.0 || cell.y < 1.0 || cell.x > most.x - 2.0 || cell.y > most.y - 2.0;
    if (rim && roll < 0.45) continue;
    for (int k = 0; k < 2; k++) {
      if (hash(vec2(roll, float(k) + 2.0)) < 0.45) break;
      vec2 quarter = floor(inside * 2.0);
      inside = fract(inside * 2.0);
      fine *= 2.0;
      roll = hash(quarter + vec2(roll * 91.0, float(k)));
    }
    loose = 1.0;
    float what = hash(vec2(roll, 8.0)) < 0.65 ? hash(key + 1.1) : hash(vec2(roll, 9.0));
    if (hash(vec2(roll, 10.0)) < 0.35) continue;
    if (what < 0.32) {
      // The whole patch looks the same way over; smaller cells look further
      vec2 way = floor((vec2(hash(key + 1.3), hash(key + 1.5)) - 0.5) * vec2(5.0, 4.0) + 0.5);
      at += way * unit * (0.5 + 0.5 * fine) * 0.5;
    } else if (what < 0.5) at = (floor(at * 17.0 * fine) + 0.5) / (17.0 * fine);
    else if (bars < 0.5) {
      // Static is whole pixels of its own, the same size in every cell, and a barcode runs on from cell to cell
      vec2 speck = floor(uv / unit * vec2(5.0, 3.0));
      if (what > 0.78) speck = vec2(speck.x * 2.0 + floor(fract(uv.x / unit.x * 5.0) * 2.0), cell.y);
      float h = hash(speck + key);
      if (what <= 0.78 || h > 0.45) paint = vec4(inkAt(hash(speck + key + 0.5)), 1.0);
    }
  }

  float apart = 0.006 * uAmount + 0.032 * power * hash(vec2(id, 7.0)) * (0.3 + near) + 0.012 * loose * uAmount;
  vec2 split = vec2(apart, apart * 0.25 * (hash(vec2(now, 8.0)) - 0.5));
  vec4 r = texture2D(uPicture, (at - split - 0.5) / uScale + 0.5);
  vec4 g = texture2D(uPicture, (at - 0.5) / uScale + 0.5);
  vec4 b = texture2D(uPicture, (at + split - 0.5) / uScale + 0.5);
  float a = max(max(r.a, g.a), b.a);
  // The scene is in linear light and the screen wants sRGB
  vec3 lin = clamp(vec3(r.r, g.g, b.b) / max(a, 1e-4), 0.0, 1.0);
  vec3 srgb = mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
  // Bars run on past the shirt; everything else stays on it
  a = max(a, bars);
  srgb = mix(srgb, paint.rgb, paint.a);
  gl_FragColor = vec4(srgb * a, a);
}
`;

async function createScene(mount, size) {
  const [THREE, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js')
  ]);
  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync('/models/tshirt/tshirt.glb');
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const undo = [
    () => {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    }
  ];
  const dispose = () => {
    while (undo.length) undo.pop()();
  };
  try {
    const px = size + 2 * Math.round((size * (ROOM - 1)) / 2);
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setSize(px, px);
    Object.assign(renderer.domElement.style, {
      position: 'absolute',
      left: `${(size - px) / 2}px`,
      top: `${(size - px) / 2}px`,
      pointerEvents: 'none'
    });
    const scene = new THREE.Scene();
    undo.push(addStudioLighting(THREE, scene, renderer));
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const half = Math.tan((14 * Math.PI) / 180);
    const camera = new THREE.PerspectiveCamera(
      (2 * Math.atan((px / size) * half) * 180) / Math.PI,
      1,
      0.05,
      50
    );
    const dist = box.getBoundingSphere(new THREE.Sphere()).radius * 3.1;
    camera.position.z = dist;
    const pivot = new THREE.Group();
    gltf.scene.position.sub(box.getCenter(new THREE.Vector3()));
    pivot.add(gltf.scene);
    scene.add(pivot);
    pivot.updateMatrixWorld(true);

    const fabric = makeFabricTexture(THREE, renderer);
    undo.push(() => fabric.dispose());
    const { materials, printed } = applyFabricToShells(THREE, gltf.scene, fabric);
    const bare = printed.find(m => m.map?.image)?.map.image;
    // Two sheets: the print being worn, and the one on its way
    const sheets = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TEXTURE_SIZE;
      const g = canvas.getContext('2d');
      g.fillStyle = color.white[0];
      g.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
      if (bare) g.drawImage(bare, 0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
      const texture = new THREE.CanvasTexture(canvas);
      texture.flipY = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      return { g, texture };
    });
    for (const m of printed) {
      m.map?.dispose();
      m.map = sheets[0].texture;
    }
    undo.push(() => {
      sheets.forEach(s => s.texture.dispose());
      materials.forEach(m => m.dispose());
      gltf.scene.traverse(o => o.isMesh && o.geometry.dispose());
    });

    const tall = (box.max.y - box.min.y) / 2;
    const uniforms = {
      uFresh: { value: sheets[1].texture },
      uClimb: { value: 0 }, // 0 is the old print, 1 the new one
      uSpan: { value: new THREE.Vector2(-tall, tall) }
    };
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      // The model's own lining pokes out past the cuffs in splinters. The cloth is one layer here instead, bare
      // on its inside.
      if (!printed.includes(o.material)) {
        o.visible = false;
        return;
      }
      o.material.side = THREE.DoubleSide;
      // From the model's own numbers to where the cloth hangs, whichever way it is turned
      const uHang = { value: o.matrixWorld.clone() };
      o.material.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, uniforms, { uHang });
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vWorn;\nuniform mat4 uHang;'
          )
          .replace(
            '#include <uv_vertex>',
            '#include <uv_vertex>\nvWorn = (uHang * vec4(position, 1.0)).xyz;'
          );
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\n${CLIMB}`)
          .replace(
            '#include <map_fragment>',
            'diffuseColor *= gl_FrontFacing ? climb(texture2D(map, vMapUv), vMapUv) : vec4(vec3(0.93), 1.0);'
          );
      };
    });
    // Only while something is hitting it is the shirt drawn by way of this
    const across = px * renderer.getPixelRatio();
    const picture = new THREE.WebGLRenderTarget(across, across, {
      type: THREE.HalfFloatType,
      samples: 4
    });
    const broken = new THREE.ShaderMaterial({
      uniforms: {
        uPicture: { value: picture.texture },
        uAmount: { value: 0 },
        uTime: { value: Math.random() * 99 }, // or the first one of a visit would always be the same
        uInks: { value: Array.from({ length: 5 }, () => new THREE.Vector3()) },
        uFront: { value: -1 },
        uScale: { value: px / size }
      },
      vertexShader:
        'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: GLITCH,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending
    });
    const sheetOf = new THREE.PlaneGeometry(2, 2);
    const screen = new THREE.Scene();
    const quad = new THREE.Mesh(sheetOf, broken);
    quad.frustumCulled = false;
    screen.add(quad);
    undo.push(() => {
      picture.dispose();
      broken.dispose();
      sheetOf.dispose();
    });
    const fx = broken.uniforms;
    const reach = tall / (dist * half); // how much of the layout box the shirt stands in
    const through = () => {
      renderer.setRenderTarget(picture);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(screen, camera);
    };
    through(); // its shaders are ready before the first hit
    mount.appendChild(renderer.domElement);
    const fade = animate(
      renderer.domElement,
      [{ opacity: 0 }, { opacity: 1 }],
      time.press[0],
      'linear'
    );
    // WebKit never frees an element taken off the page with its animation still attached, finished or not, and
    // counts its context for as long: the 16th visit home cost the page its oldest one
    undo.push(() => fade.cancel());

    return {
      // What it is painted with while it is broken up: the arriving piece's colors, and black
      inks(list) {
        fx.uInks.value.forEach((v, i) => {
          const { r, g, b } = tinycolor(i === 4 ? color.black[0] : list[i % list.length]).toRgb();
          v.set(r / 255, g / 255, b / 255);
        });
      },
      dispose,
      // One upload; `climb` then brings it on without touching it again
      load(img) {
        const next = sheets[1];
        next.g.drawImage(img, 0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
        next.texture.needsUpdate = true;
        uniforms.uFresh.value = next.texture;
        uniforms.uClimb.value = 0;
      },
      climb(p) {
        uniforms.uClimb.value = p;
      },
      // The new print is on: it becomes the one being worn
      wear() {
        sheets.reverse();
        for (const m of printed) m.map = sheets[0].texture;
        uniforms.uFresh.value = sheets[1].texture;
        uniforms.uClimb.value = 0;
      },
      draw(yaw, pitch, broke = 0, secs = 0) {
        pivot.rotation.set(pitch, yaw, 0);
        fx.uTime.value += secs;
        if (broke < 0.01) return renderer.render(scene, camera);
        const p = uniforms.uClimb.value;
        fx.uFront.value = p ? 0.5 + (p / 0.8 - 0.5) * reach : -1;
        fx.uAmount.value = broke;
        return through();
      }
    };
  } catch (e) {
    dispose();
    throw e;
  }
}

/**
 * `design`: the piece to wear, or null while the next one is being made. `hit`: Shuffle's own object while the
 * piece on its way is Shuffle's (a new one each time), else null.
 * @param {{ size: number, design: any, hit?: any, renderDesignBlob: any, onClick: () => void }} props
 */
export default function Shirt({ size, design, hit = null, renderDesignBlob, onClick }) {
  const button = useRef(null);
  const mount = useRef(null);
  const [scene, setScene] = useState(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState(null);
  const wake = useRef(() => {});
  const dragged = useRef(false);

  useEffect(() => {
    let on = true;
    let made = null;
    createScene(mount.current, size).then(
      sc => {
        if (!on) return sc.dispose();
        made = sc;
        return setScene(sc);
      },
      e => {
        console.warn('Shirt preview unavailable:', e);
        if (on) setFailed(true);
      }
    );
    return () => {
      on = false;
      setScene(null);
      made?.dispose();
    };
  }, [size]);

  // The new print's sheet
  useEffect(() => {
    if (!design) return undefined;
    let on = true;
    // Pressed again before these are made: they leave the queue instead of holding up the next piece
    const gone = new AbortController();
    const opts = {
      priority: PRIORITY_SHIRT,
      nebulaPixels: NEBULA_PIXELS_LITE,
      signal: gone.signal
    };
    Promise.all(
      [BODY, SLEEVE].map(([w, h]) =>
        renderDesignBlob(design, w, h, opts).then(b => createImageBitmap(b))
      )
    ).then(
      ([body, sleeve]) => {
        if (on) setSheet({ design, img: composeShirtSheet(body, body, sleeve) });
        body.close();
        sleeve.close();
      },
      e => on && console.warn('Shirt print failed:', e)
    );
    return () => {
      on = false;
      gone.abort();
    };
  }, [design, renderDesignBlob]);

  // The new print climbs from hem to collar, once the shirt is on screen to be seen doing it
  const ready = sheet?.design === design ? sheet.img : null;
  const printing = useRef(null);
  // How broken up the picture is, and is heading for
  const fx = useRef({ now: 0, to: 0, hit: null }).current;
  useEffect(() => {
    fx.hit = hit;
    if (!scene || !hit || calm()) {
      fx.to = 0;
      return undefined;
    }
    fx.to = 0.45;
    scene.inks(hit.inks);
    wake.current();
    // Whatever becomes of the print, it doesn't go on for ever
    const t = setTimeout(() => !printing.current && (fx.to = 0), 1500 * tempo());
    return () => clearTimeout(t);
  }, [scene, hit, fx]);
  // A print that has started is finished, whatever is pressed meanwhile: cut short, the rest of it would just be there.
  // The next one follows it.
  const queued = useRef(null);
  useEffect(
    () => () => {
      printing.current?.();
      printing.current = queued.current = null;
    },
    [scene]
  );
  useEffect(() => {
    if (!scene || !ready) return undefined;
    const print = () => {
      if (!fx.hit) scene.inks(inksOf(resolveDesignPalette(design)));
      scene.load(ready);
      if (calm()) {
        scene.wear();
        wake.current();
        return;
      }
      const hitBy = fx.hit;
      if (hitBy) fx.to = 0.8;
      printing.current = play(t => {
        const p = Math.min(1, t / 0.9);
        if (p > 0.85 && fx.hit === hitBy) fx.to = 0;
        if (p < 1) scene.climb(p);
        else {
          scene.wear();
          printing.current = null;
          queued.current?.();
          queued.current = null;
        }
        wake.current();
        return p === 1;
      });
    };
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        if (printing.current) queued.current = print;
        else print();
      },
      { threshold: 0.35 }
    );
    io.observe(button.current);
    return () => {
      io.disconnect();
      if (queued.current === print) queued.current = null;
    };
    // `ready` is this design's
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, ready, fx]);

  // The hand: spin and flick
  useEffect(() => {
    if (!scene) return undefined;
    const el = button.current;
    const still = calm();
    const q = { yaw: 0, pitch: 0, vel: 0, look: 0, lookTo: 0, tip: 0, tipTo: 0 };
    // How fast it is really turning, evened out over a moment: a finger's own speed jumps about from one event to the next
    let was = 0;
    let rate = 0;
    let raf = 0;
    let last = 0;
    let press = null;
    let spring = null;

    const step = now => {
      const dt = Math.min(0.05, (now - last) / 1000) / tempo();
      last = now;
      let busy = !!press?.drag;
      if (spring && !press?.drag) {
        // Critically damped, onto the front
        const x = q.yaw - spring.to;
        const e = Math.exp(-spring.w * dt);
        const c = q.vel + spring.w * x;
        q.yaw = spring.to + (x + c * dt) * e;
        q.vel = (q.vel - spring.w * c * dt) * e;
        q.pitch *= Math.exp(-7 * dt);
        busy = true;
        if (Math.abs(q.yaw - spring.to) < 0.001 && Math.abs(q.vel) < 0.01) {
          was -= q.yaw;
          q.yaw = q.pitch = q.vel = 0;
          spring = null;
        }
      }
      if (Math.abs(q.lookTo - q.look) + Math.abs(q.tipTo - q.tip) > 0.001) {
        const p = 1 - Math.exp(-7 * dt);
        q.look += (q.lookTo - q.look) * p;
        q.tip += (q.tipTo - q.tip) * p;
        busy = true;
      }
      // A hard spin shakes it loose too
      if (dt > 0) rate += (Math.abs(q.yaw - was) / dt - rate) * (1 - Math.exp(-dt / 0.12));
      was = q.yaw;
      const spun = still ? 0 : Math.min(0.5, Math.max(0, rate - HARD) / 12);
      fx.now += (fx.to - fx.now) * (1 - Math.exp(-14 * dt));
      if (fx.to || fx.now > 0.01) busy = true;
      scene.draw(q.yaw + q.look, q.pitch + q.tip, Math.max(fx.now, spun), dt);
      raf = busy ? requestAnimationFrame(step) : 0;
    };
    wake.current = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(step);
    };

    const settle = () => {
      const d0 = q.vel * 0.4;
      const to = Math.round((q.yaw + d0) / TAU) * TAU;
      const gap = to - q.yaw;
      const w = q.vel * gap > 0 ? Math.min(12, Math.max(4.5, q.vel / gap)) : 6;
      spring = { to, w };
    };
    const down = e => {
      if (e.button) return;
      dragged.current = false;
      press = { x: e.clientX, y: e.clientY, at: e.timeStamp, drag: false, id: e.pointerId };
    };
    const move = e => {
      if (!press) return;
      const dx = e.clientX - press.x;
      const dy = e.clientY - press.y;
      if (!press.drag) {
        if (Math.hypot(dx, dy) < 8) return;
        if (e.pointerType === 'touch' && Math.abs(dx) < Math.abs(dy)) {
          press = null;
          return;
        }
        press.drag = dragged.current = true;
        spring = null;
        el.setPointerCapture(e.pointerId);
      }
      const dt = Math.max(1, e.timeStamp - press.at) / 1000;
      const turn = (dx / size) * 3.4;
      q.yaw += turn;
      q.vel = 0.6 * q.vel + 0.4 * Math.max(-24, Math.min(24, turn / dt));
      q.pitch = Math.max(-0.26, Math.min(0.26, q.pitch + (dy / size) * 0.8));
      Object.assign(press, { x: e.clientX, y: e.clientY, at: e.timeStamp });
      wake.current();
    };
    const up = e => {
      if (press?.drag) {
        if (still || e.timeStamp - press.at > 90) q.vel = 0;
        settle();
        wake.current();
      }
      press = null;
    };
    const touch = e => {
      if (press?.drag && e.cancelable) e.preventDefault();
    };
    // It turns to a pointer that comes near, and back to the front when that leaves: followed from anywhere on
    // the page it spent its life facing whichever side the page was on
    const look = e => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) / size;
      const y = (e.clientY - r.top - r.height / 2) / size;
      const near = Math.min(1, Math.max(0, (1.5 - Math.hypot(x, y)) / 0.7));
      const [to, tip] = [near * x * 0.95, near * y * 0.35];
      if (to === q.lookTo && tip === q.tipTo) return;
      [q.lookTo, q.tipTo] = [to, tip];
      wake.current();
    };
    const away = () => {
      q.lookTo = q.tipTo = 0;
      wake.current();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('touchmove', touch, { passive: false });
    const follows = !still && matchMedia('(hover: hover)').matches;
    if (follows) {
      window.addEventListener('mousemove', look);
      document.documentElement.addEventListener('mouseleave', away);
    }
    wake.current();
    return () => {
      cancelAnimationFrame(raf);
      wake.current = () => {};
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('touchmove', touch);
      window.removeEventListener('mousemove', look);
      document.documentElement.removeEventListener('mouseleave', away);
    };
  }, [scene, size, fx]);

  if (failed) return null;
  return (
    <button
      ref={button}
      type="button"
      className="tee"
      style={{ width: size, height: size }}
      aria-label="Shop this artwork"
      onClick={() => !dragged.current && onClick()}
    >
      <span ref={mount} />
    </button>
  );
}
