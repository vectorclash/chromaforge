// Which moment of a video is its cover (2026-12-27, Aaron picked these from renders of his own ads; it used to be
// wherever the playhead happened to be). One default for each format, worked out from its timeline so it lands
// right at any tempo and length, until a frame is chosen. A chosen frame is kept with the ad, one per format.
import { AD_FPS } from './adTimeline';

/** @typedef {'reel' | 'explain' | 'flight'} VideoFormat */

// Beats into the last product by which everything over its photo has settled: the window has passed, the
// name is up. A product shorter than this is drawn on past its end, as if it had stayed.
const SETTLED = 4;

const defaultTime = {
  reel: ({ beat, products, total }) =>
    Math.max(
      total - 1 / AD_FPS,
      products.length ? products[products.length - 1].start + SETTLED * beat : 0
    ),
  // The printed garment and WEAR IT.
  explain: ({ total }) => total - 1 / AD_FPS,
  // No moment is right for every piece. This one was the best over three: slowing down, with the words still on
  flight: ({ total }) => total * 0.8
};

export const COVER_NOTES = {
  reel: 'The last product, with its name.',
  explain: 'The end: your piece on the garment.',
  flight: 'Most of the way through the flight.'
};

/**
 * The cover's moment. `own`: chosen by hand, so it is exactly that frame; a default may be drawn its own way
 * (`cover` in the Reel's draw).
 * @param {{ covers?: Partial<Record<VideoFormat, number>> }} post
 * @param {VideoFormat} format
 * @param {any} timeline the ad's; for a flight only its `total`
 */
export function coverOf(post, format, timeline) {
  const own = post.covers?.[format];
  return typeof own === 'number'
    ? { t: Math.min(own, timeline.total), own: true }
    : { t: defaultTime[format](timeline), own: false };
}

/** The post with a frame chosen for this format, or with `t` null, back on the default. */
export function withCover(post, format, t) {
  const covers = { ...post.covers };
  if (t === null) delete covers[format];
  else covers[format] = t;
  return { ...post, covers };
}
