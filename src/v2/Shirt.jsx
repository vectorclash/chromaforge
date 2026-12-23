// The shirt on the homepage. Spin it, flick it, press it for the shop. A new piece is printed on it last: the
// print climbs from hem to collar in blocks, over cloth left bare just ahead of it.
// It has no other tricks on purpose. Unfolding into its panels ("doesn't really have much purpose") and turning
// round as it was printed ("a little silly") were both tried and taken out.
import React, { useEffect, useRef, useState } from 'react';
import {
  addStudioLighting,
  applyFabricToShells,
  makeFabricTexture
} from '../components/shirtStudio';
import { TEXTURE_SIZE, composeShirtSheet } from '../components/TshirtPreview';
import { NEBULA_PIXELS_LITE } from '../render/nebula';
import { PRIORITY_SHIRT } from '../render/renderOffThread';
import { calm, play, tempo } from './motion';
import { color } from './tokens';

const BODY = [1062, 1366]; // what the print is drawn at, about twice what the screen shows
const SLEEVE = [728, 437];
const ROOM = 1.3; // canvas over layout box, so a spinning sleeve is never cut
const TAU = Math.PI * 2;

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
    camera.position.z = box.getBoundingSphere(new THREE.Sphere()).radius * 3.1;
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
      if (!o.isMesh || !printed.includes(o.material)) return;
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
            'diffuseColor *= climb(texture2D(map, vMapUv), vMapUv);'
          );
      };
    });
    mount.appendChild(renderer.domElement);

    return {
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
      draw(yaw, pitch) {
        pivot.rotation.set(pitch, yaw, 0);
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
export default function Shirt({ size, design, renderDesignBlob, onClick }) {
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

  // The hand: spin and flick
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
      scene.draw(q.yaw + q.look, q.pitch);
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
      className="tee"
      style={{ width: size, height: size }}
      aria-label="Shop this artwork"
      onClick={() => !dragged.current && onClick()}
    >
      <span ref={mount} />
    </button>
  );
}
