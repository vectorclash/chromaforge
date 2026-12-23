// The shirt in Proof (2026-12-22). The homepage shirt's glitch, sparks and charge belong to the
// old look (Aaron: "i'm not sure any of the effects on the 3d shirt feels connected"), so this one
// is treated as what it is, a printed and sewn thing:
//   Generate  the shirt is the last thing printed: the new print climbs it, hem to collar. (It turned round
//             once as it did, for a day: "feels a little silly".)
// Spin, flick and click work as they do on the homepage. Holding does nothing: it unfolded the tee
// into its four panels for a day, and Aaron found that neither useful nor fun. The scene can still
// do it (`open` in draw), for the film, where the panels wrap onto the tee. The flat pieces are the
// model's own UV islands (measured in TshirtPreview.jsx), and the seam lines are their edges.
import React, { useEffect, useRef, useState } from 'react';
import { PRIORITY_SHIRT } from '../render/renderOffThread';
import { NEBULA_PIXELS_LITE } from '../render/nebula';
import { composeShirtSheet, TEXTURE_SIZE } from '../components/TshirtPreview';
import {
  addStudioLighting,
  makeFabricTexture,
  applyFabricToShells
} from '../components/shirtStudio';
import { calm, play, tempo } from './proofMotion';

const ATLAS = 2048;
const BODY = [1062, 1366]; // the homepage shirt's own render sizes
const SLEEVE = [728, 437];
const ROOM = 1.6; // canvas over layout box, so the open pieces have somewhere to go
const OPEN = 1.36; // the open sheet's height, in layout boxes
const TAU = Math.PI * 2;

// Atlas rects, and the panel each belongs to (0 front, 1 back, 2 and 3 sleeves). `at` puts a trim
// strip under its panel's hem or over its neckline.
export const PIECES = [
  { x: 61, y: 440, w: 916, h: 1332, panel: 0 },
  { x: 1114, y: 520, w: 872, h: 1267, panel: 1 },
  { x: 125, y: 30, w: 729, h: 385, panel: 2 },
  { x: 1196, y: 33, w: 729, h: 385, panel: 3 },
  { x: 29, y: 1797, w: 918, h: 34, panel: 1, at: 'hem' },
  { x: 30, y: 1838, w: 917, h: 34, panel: 0, at: 'hem' },
  { x: 29, y: 1879, w: 725, h: 34, panel: 3, at: 'hem' },
  { x: 29, y: 1919, w: 725, h: 34, panel: 2, at: 'hem' },
  { x: 29, y: 1960, w: 494, h: 25, panel: 0, at: 'neck' },
  { x: 30, y: 1993, w: 329, h: 26, panel: 1, at: 'neck' }
];
const SHEET_H = 2130; // the open layout's height in atlas px
const ROW = { body: -285, sleeve: 815 }; // panel centres, y up
const COL = 485;

const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = v => Math.min(1, Math.max(0, v));

function pieceAt(px, py) {
  let best = 0;
  let near = Infinity;
  PIECES.forEach((r, i) => {
    const dx = Math.max(r.x - px, 0, px - r.x - r.w);
    const dy = Math.max(r.y - py, 0, py - r.y - r.h);
    if (dx + dy < near) [near, best] = [dx + dy, i];
  });
  return best;
}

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
const UNFOLD = /* glsl */ `
attribute vec3 aFlat;
attribute float aPanel;
uniform vec3 uFrom[4];
uniform vec3 uTo[4];
uniform float uTurn[4];
uniform float uOpen[4];
vec3 turnY(vec3 v, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
}
vec3 unfold(vec3 p) {
  int i = int(aPanel + 0.5);
  float t = uOpen[i];
  vec3 rel = mix(p - uFrom[i], turnY(aFlat, -uTurn[i]), t);
  return mix(uFrom[i], uTo[i], t) + turnY(rel, uTurn[i] * t);
}
vec3 unfoldNormal(vec3 n) {
  int i = int(aPanel + 0.5);
  return turnY(normalize(mix(n, turnY(vec3(0., 0., 1.), -uTurn[i]), uOpen[i])), uTurn[i] * uOpen[i]);
}
`;

/** `model`, `sheet` and `ratio`: the film's own, sharper (wear.js). */
export async function createScene(
  mount,
  size,
  { model = '/models/tshirt/tshirt.glb', sheet = TEXTURE_SIZE, ratio = 0 } = {}
) {
  const [THREE, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js')
  ]);
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(model);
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
    renderer.setPixelRatio(ratio || Math.min(2, devicePixelRatio || 1));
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
    const middle = box.getCenter(new THREE.Vector3());
    const dist = box.getBoundingSphere(new THREE.Sphere()).radius * 3.1;
    const half = Math.tan((14 * Math.PI) / 180);
    const camera = new THREE.PerspectiveCamera(
      (2 * Math.atan((px / size) * half) * 180) / Math.PI,
      1,
      0.05,
      50
    );
    camera.position.z = dist;
    const pivot = new THREE.Group();
    scene.add(pivot);

    const fabric = makeFabricTexture(THREE, renderer);
    undo.push(() => fabric.dispose());
    const { materials, printed } = applyFabricToShells(THREE, gltf.scene, fabric);
    const blank = document.createElement('canvas');
    blank.width = blank.height = sheet;
    const bg = blank.getContext('2d');
    bg.fillStyle = '#fff';
    bg.fillRect(0, 0, sheet, sheet);
    const bare = printed.find(m => m.map?.image)?.map.image;
    if (bare) bg.drawImage(bare, 0, 0, sheet, sheet);
    // Two sheets: the print being worn, and the one on its way
    const sheets = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TEXTURE_SIZE;
      const g = canvas.getContext('2d');
      g.drawImage(blank, 0, 0);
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
      materials.forEach(m => {
        m.map?.dispose();
        m.dispose();
      });
    });

    // World size of one atlas px in the open layout
    const unit = (2 * dist * half * OPEN) / SHEET_H;
    const from = [0, 1, 2, 3].map(() => new THREE.Vector3());
    const count = [0, 0, 0, 0];
    const shells = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => o.isMesh && shells.push(o));
    const baked = shells.map(o => {
      const { position: P, normal: N, uv: U } = o.geometry.attributes;
      const n = P.count;
      const pos = new Float32Array(n * 3);
      const nor = new Float32Array(n * 3);
      const uv = new Float32Array(n * 2);
      const piece = new Uint8Array(n);
      const v = new THREE.Vector3();
      const turn = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
      const outside = printed.includes(o.material);
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(P, i)
          .applyMatrix4(o.matrixWorld)
          .sub(middle)
          .toArray(pos, i * 3);
        uv[i * 2] = U.getX(i);
        uv[i * 2 + 1] = U.getY(i);
        piece[i] = pieceAt(uv[i * 2] * ATLAS, uv[i * 2 + 1] * ATLAS);
        if (outside && !PIECES[piece[i]].at) {
          from[PIECES[piece[i]].panel].add(v);
          count[PIECES[piece[i]].panel]++;
        }
        v.fromBufferAttribute(N, i)
          .applyMatrix3(turn)
          .normalize()
          .toArray(nor, i * 3);
      }
      return { pos, nor, uv, piece, outside, material: o.material, index: o.geometry.index };
    });
    from.forEach((c, i) => c.divideScalar(count[i] || 1));
    let [low, high] = [Infinity, -Infinity];
    for (const b of baked)
      for (let i = 1; i < b.pos.length; i += 3) {
        low = Math.min(low, b.pos[i]);
        high = Math.max(high, b.pos[i]);
      }
    // A sleeve's flat piece sits on the side it is worn, and turns to face us from there
    const side = i => (i === 0 ? -1 : i === 1 ? 1 : Math.sign(from[i].x) || 1);
    const spots = [0, 1, 2, 3].map(i => ({ x: side(i) * COL, y: i < 2 ? ROW.body : ROW.sleeve }));
    const uniforms = {
      uFrom: { value: from },
      uTo: { value: spots.map(s => new THREE.Vector3(s.x * unit, s.y * unit, 0)) },
      uTurn: { value: [0, Math.PI, (-side(2) * Math.PI) / 2, (-side(3) * Math.PI) / 2] },
      uOpen: { value: [0, 0, 0, 0] },
      // The print climbing the shirt: 0 is the old one, 1 the new one, from hem to collar
      uFresh: { value: sheets[1].texture },
      uClimb: { value: 0 },
      uSpan: { value: new THREE.Vector2(-1, 1) }
    };
    const inject = (m, lit) => {
      const cloth = printed.includes(m);
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, uniforms);
        if (cloth) {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vWorn;')
            .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWorn = position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', `#include <common>\n${CLIMB}`)
            .replace(
              '#include <map_fragment>',
              'diffuseColor *= climb(texture2D(map, vMapUv), vMapUv);'
            );
        }
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${UNFOLD}`)
          .replace('#include <begin_vertex>', 'vec3 transformed = unfold(position);');
        if (lit)
          sh.vertexShader = sh.vertexShader.replace(
            '#include <beginnormal_vertex>',
            '#include <beginnormal_vertex>\nobjectNormal = unfoldNormal(objectNormal);'
          );
        // Lines sit a hair nearer the camera than the cloth they lie on. (Pushing the cloth back
        // instead let the white lining show through along the side seams.)
        else
          sh.vertexShader = sh.vertexShader.replace(
            '#include <project_vertex>',
            '#include <project_vertex>\ngl_Position.z -= 0.0004 * gl_Position.w;'
          );
      };
      m.customProgramCacheKey = () => `unfold-${lit}-${cloth}`;
    };

    const cut = new THREE.LineBasicMaterial({ color: 0x131313, transparent: true, opacity: 0 });
    inject(cut, false);
    undo.push(() => cut.dispose());
    for (const b of baked) {
      const n = b.piece.length;
      const flat = new Float32Array(n * 3);
      const panel = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const r = PIECES[b.piece[i]];
        const p = PIECES[r.panel];
        panel[i] = r.panel;
        const x = b.uv[i * 2] * ATLAS - r.x - r.w / 2;
        // The atlas holds every piece hem-up, so v already runs up the garment
        let y = b.uv[i * 2 + 1] * ATLAS - r.y - r.h / 2;
        if (r.at === 'hem') y -= p.h / 2 + r.h / 2 + 8;
        if (r.at === 'neck') y += p.h / 2 + r.h / 2 + 8;
        flat.set([x * unit, y * unit, 0], i * 3);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(b.uv, 2));
      geo.setAttribute('aFlat', new THREE.BufferAttribute(flat, 3));
      geo.setAttribute('aPanel', new THREE.BufferAttribute(panel, 1));
      geo.setIndex(b.index);
      inject(b.material, true);
      const mesh = new THREE.Mesh(geo, b.material);
      mesh.frustumCulled = false;
      pivot.add(mesh);
      undo.push(() => geo.dispose());
      if (!b.outside) continue;
      // Cut lines: edges that only one triangle of a piece uses. Corners are matched by where they
      // sit on the sheet, since shading splits vertices along edges that are not cut at all.
      const ids = new Map();
      const id = i => {
        const k = `${Math.round(b.uv[i * 2] * 8192)},${Math.round(b.uv[i * 2 + 1] * 8192)}`;
        if (!ids.has(k)) ids.set(k, i);
        return ids.get(k);
      };
      const edges = new Map();
      const trim = i => PIECES[b.piece[i]].at;
      for (let t = 0; t < b.index.count; t += 3) {
        const c = [0, 1, 2].map(k => id(b.index.getX(t + k)));
        for (let k = 0; k < 3; k++) {
          const [p, q] = [c[k], c[(k + 1) % 3]].sort((a, z) => a - z);
          if (p === q || trim(p)) continue;
          const key = p * n + q;
          edges.set(key, edges.has(key) ? null : [p, q]);
        }
      }
      const lines = new THREE.BufferGeometry();
      for (const k of ['position', 'aFlat', 'aPanel']) lines.setAttribute(k, geo.getAttribute(k));
      lines.setIndex([...edges.values()].filter(Boolean).flat());
      const seams = new THREE.LineSegments(lines, cut);
      seams.frustumCulled = false;
      pivot.add(seams);
      undo.push(() => lines.dispose());
    }
    uniforms.uSpan.value.set(low, high);
    mount.appendChild(renderer.domElement);

    return {
      blank,
      dispose,
      // Loads the next print. One upload; `climb` then brings it on without touching it again.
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
      /** A sheet kept on the GPU, for `show`: the film swaps between several, and scrubs. */
      keep(img) {
        const c = document.createElement('canvas');
        c.width = c.height = sheet;
        c.getContext('2d').drawImage(img, 0, 0, sheet, sheet);
        const texture = new THREE.CanvasTexture(c);
        texture.flipY = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        renderer.initTexture(texture);
        undo.push(() => texture.dispose());
        return texture;
      },
      show(worn, fresh = null, p = 0) {
        for (const m of printed) m.map = worn;
        uniforms.uFresh.value = fresh ?? worn;
        uniforms.uClimb.value = fresh ? p : 0;
      },
      canvas: renderer.domElement,
      // The new print is on: it becomes the one being worn
      wear() {
        sheets.reverse();
        for (const m of printed) m.map = sheets[0].texture;
        uniforms.uFresh.value = sheets[1].texture;
        uniforms.uClimb.value = 0;
      },
      draw({ yaw, pitch, open, seams }) {
        // The sleeves come away first, then the back swings out from behind
        [0.1, 0.2, 0, 0].forEach((d, i) => {
          uniforms.uOpen.value[i] = ease(clamp01((open - d) / 0.8));
        });
        const shut = 1 - ease(clamp01(open * 1.6));
        pivot.rotation.set(pitch * shut, yaw * shut, 0);
        cut.opacity = seams;
        renderer.render(scene, camera);
      }
    };
  } catch (e) {
    dispose();
    throw e;
  }
}

/**
 * `design`: the piece to wear, or null while the next one is being made.
 * @param {{ size: number, design: any, renderDesignBlob: any, onClick: () => void }} props
 */
export default function ProofShirt({ size, design, renderDesignBlob, onClick }) {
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
    if (!design || design.colors.length < 2) return undefined;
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

  // The new print climbs from hem to collar. It waits until the
  // shirt is on screen, so on a phone it is there to be seen.
  const ready = sheet?.design === design ? sheet.img : null;
  const printing = useRef(null);
  const worn = useRef(false);
  useEffect(() => {
    if (!scene || !ready) return undefined;
    let stop = () => {};
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        scene.load(ready);
        if (calm() || !worn.current) {
          worn.current = true;
          scene.wear();
          wake.current();
          return;
        }
        printing.current = true;
        const halt = play(t => {
          const p = Math.min(1, t / 0.9);
          if (p === 1) {
            printing.current = null;
            scene.wear();
          } else {
            scene.climb(p);
          }
          wake.current();
          return p === 1;
        });
        stop = () => {
          halt();
          if (printing.current) scene.wear();
          printing.current = null;
          wake.current();
        };
      },
      { threshold: 0.35 }
    );
    io.observe(button.current);
    return () => {
      io.disconnect();
      stop();
    };
  }, [scene, ready]);

  // The hand: spin, flick, hold
  useEffect(() => {
    if (!scene) return undefined;
    const el = button.current;
    const still = calm();
    const q = { yaw: 0, pitch: 0, vel: 0, look: 0, lookTo: 0 };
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
          q.yaw = q.pitch = q.vel = 0;
          spring = null;
        }
      }
      if (Math.abs(q.lookTo - q.look) > 0.001) {
        q.look += (q.lookTo - q.look) * (1 - Math.exp(-7 * dt));
        busy = true;
      }
      scene.draw({
        yaw: q.yaw + q.look,
        pitch: q.pitch,
        open: 0,
        seams: 0
      });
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
    const look = e => {
      const r = el.getBoundingClientRect();
      q.lookTo = Math.max(-0.42, Math.min(0.42, (e.clientX - r.left - r.width / 2) / 900));
      wake.current();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('touchmove', touch, { passive: false });
    const follows = !still && matchMedia('(hover: hover)').matches;
    if (follows) window.addEventListener('mousemove', look);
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
    };
  }, [scene, size]);

  if (failed) return null;
  return (
    <button
      ref={button}
      type="button"
      className="pshirt"
      style={{ width: size, height: size }}
      aria-label="Shop this artwork"
      onClick={() => !dragged.current && onClick()}
    >
      <span ref={mount} />
    </button>
  );
}
