// The design's own flight, as the Reel flies it.
import { SCENE_DURATION, SEAM_LEAD } from '../adBuilder/adTimeline';
import { RAMP_FLOOR_3D, rampRush, rampTime } from '../utils/speedRamp';
import { H, W } from './adProofKit';

export async function createFlight(design) {
  const [{ WebGLRenderer }, { createTunnelScene, warmTunnelStars }] = await Promise.all([
    import('three'),
    import('../animation3d/tunnelScene')
  ]);
  await warmTunnelStars(SCENE_DURATION);
  const renderer = new WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const world = createTunnelScene({
    seed: design.seed,
    colors: design.colors || [],
    settings: design.settings ?? null,
    duration: SCENE_DURATION,
    width: W,
    height: H,
    renderer
  });
  await world.ready;
  return {
    canvas: renderer.domElement,
    // As the Reel flies it: slowing into the first product, then drifting on behind
    draw(t, flight) {
      const cut = SCENE_DURATION - SEAM_LEAD;
      const tau = t < flight ? cut - flight + t : cut + (t - flight) * 0.35;
      world.setTime(
        rampTime(tau % SCENE_DURATION, SCENE_DURATION, RAMP_FLOOR_3D),
        rampRush(tau % SCENE_DURATION, SCENE_DURATION),
        false
      );
      world.render(renderer);
    }
  };
}
