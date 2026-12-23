// The files a piece can be downloaded as. The still and the video come out exactly as the site has always made
// them (components/DisplayCanvas.jsx renderStillBlob, encodeAnimationVideo): same renderer, sizes and bitrates.
import { generateArtwork } from '../../render/generateArtwork';
import renderArtwork from '../../render/renderArtwork';
import { geometrySvgBlob } from '../../render/geometrySvg';
import { generateLogoMark } from '../../render/generateLogoMark';
import { darkInkFor, logoBackdrop3D } from '../../render/logoInk';
import { prepareNebula } from '../../render/nebula';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { densityFloorSize } from '../../render/scale';
import { GEOMETRY_SVG_ARTWORK } from '../../lib/downloadOptions';
import { encodeMp4, exportBitrate } from '../../lib/videoEncode';
import { RAMP_FLOOR_3D, rampRush, rampTime } from '../../utils/speedRamp';

const free = c => (c.width = c.height = 0);

/** @returns {Promise<Blob>} the piece as a picture, `format` 'jpg' or 'png' */
export async function stillFile(design, { width, height, format }) {
  // Small files are drawn large and brought down, or fine stars and edges alias
  const gen = densityFloorSize(width, height);
  const built = generateArtwork(design.seed, gen.width, gen.height, design.colors, design.settings);
  await prepareNebula(built);
  let canvas = renderArtwork(built);
  while (canvas.width > width) {
    const next = document.createElement('canvas');
    next.width = Math.max(width, Math.round(canvas.width / 2));
    next.height = next.width === width ? height : Math.round(canvas.height / 2);
    const g = next.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, 0, 0, next.width, next.height);
    free(canvas);
    canvas = next;
  }
  const blob = await new Promise(done =>
    canvas.toBlob(done, format === 'png' ? 'image/png' : 'image/jpeg', 0.98)
  );
  free(canvas);
  // WebKit gives up on very large canvases when memory is short, and hands back nothing
  if (!blob) throw new Error('The browser could not encode an image this large.');
  return blob;
}

/** The shapes alone, as vectors: { blob, width, height }, or null for a piece that has none. */
export function shapesFile(design, title) {
  const { width, height } = GEOMETRY_SVG_ARTWORK;
  const built = generateArtwork(design.seed, width, height, design.colors, design.settings);
  return built.geometryConfig ? geometrySvgBlob(built.geometryConfig, { title }) : null;
}

// The logo that flies through, in light or dark ink by what is behind it at the seam. Kept per flight, so the
// file has the one the preview showed.
const marks = new Map();
export function logoFor(design, seconds) {
  const palette = resolveDesignPalette(design);
  const key = `${design.seed}|${palette}|${JSON.stringify(design.settings ?? null)}|${seconds}`;
  if (!marks.has(key)) {
    if (marks.size > 8) marks.clear();
    const mark = logoBackdrop3D(design, seconds).then(light =>
      generateLogoMark(design, { palette, darkInk: darkInkFor(light) })
    );
    marks.set(key, mark);
    mark.catch(() => marks.delete(key));
  }
  return marks.get(key);
}

/**
 * One loop of the flight as an MP4. `onProgress` 0..1.
 * @param {any} design
 * @param {{ width: number, height: number, fps: number, seconds: number, ramp: boolean, logo: boolean, mobile: boolean, onProgress: (p: number) => void }} o
 */
export async function flightFile(
  design,
  { width, height, fps, seconds, ramp, logo, mobile, onProgress }
) {
  const releases = [];
  try {
    const mark = logo ? await logoFor(design, seconds) : null;
    const [{ WebGLRenderer }, { createTunnelScene }] = await Promise.all([
      import('three'),
      import('../../animation3d/tunnelScene')
    ]);
    const renderer = new WebGLRenderer({ antialias: true });
    let world = null;
    let kept = true;
    // forceContextLoss, because dispose alone leaves the context alive until it is collected
    const drop = () => {
      if (!kept) return;
      kept = false;
      world?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
    releases.push(drop);
    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    world = createTunnelScene({
      seed: design.seed,
      colors: design.colors || [],
      settings: design.settings ?? null,
      duration: seconds,
      width,
      height,
      logoMark: mark,
      renderer,
      exact: true
    });
    await world.ready;
    const total = Math.ceil(seconds * fps);
    let crawl = 0;
    releases.push(() => clearInterval(crawl));
    const blob = await encodeMp4({
      width,
      height,
      fps,
      totalFrames: total,
      bitrate: exportBitrate({ width, height, fps, durationSec: seconds, mobile }),
      releases,
      renderFrame: f => {
        const t = f / fps;
        world.setTime(
          seconds + (ramp ? rampTime(t, seconds, RAMP_FLOOR_3D) : t),
          ramp ? rampRush(t, seconds) : 0,
          !!mark
        );
        world.render(renderer);
        return renderer.domElement;
      },
      onFrame: f => onProgress((0.9 * f) / total),
      beforeFlush: () => {
        drop();
        // The last stretch says nothing about how far it is
        let p = 0.9;
        crawl = window.setInterval(() => onProgress((p += (0.99 - p) * 0.15)), 200);
      }
    });
    return blob;
  } finally {
    for (const release of releases.reverse()) {
      try {
        release();
      } catch {
        // already let go
      }
    }
  }
}

export function saveFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
