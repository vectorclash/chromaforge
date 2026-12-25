// One of Aaron's picks. Pointed at, it is worn: the picture turns, in blocks, to a tee in this piece, which is what
// pressing it does to the whole shop.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useInstantMockup } from '../hooks/useInstantMockup';
import { stableDefaultMockupOptions } from '../lib/mockupDefaults';
import SavedPic from './SavedPic';
import { calm, clamp01, play } from './motion';
import { Marks, Shutter } from './parts';
import { FADE, blocks } from './studio/plate';
import { time } from './tokens';

const TEE = 257;

/**
 * `ahead`: make its tee now, before it is asked for. `onMade`: it is made, or cannot be.
 * @param {{ row: any, name: string, ahead: boolean, onMade: () => void, onPick: () => void }} props
 */
export default function Favorite({ row, name, ahead, onMade, onPick }) {
  const canvas = useRef(null);
  const [over, setOver] = useState(false);
  const { seed, colors, settings } = row.data;
  const design = useMemo(
    () => ({ seed, colors: colors ?? [], settings: settings ?? null }),
    [seed, colors, settings]
  );
  const wanted = over || ahead;
  const tee = useInstantMockup(wanted ? TEE : null, design, stableDefaultMockupOptions(TEE), {
    background: !over
  });
  // Decoded once and kept, so it is there however often it is pointed at
  const [photo, setPhoto] = useState(null);
  const made = useRef(onMade);
  made.current = onMade;
  useEffect(() => {
    if (!tee.settled) return undefined;
    let on = true;
    const img = new Image();
    img.src = tee.url ?? '';
    img
      .decode()
      .then(() => on && setPhoto(img))
      .catch(() => {}) // the piece itself stays up
      .finally(() => on && made.current());
    return () => {
      on = false;
    };
  }, [tee.settled, tee.url]);

  // Each block's own way there, so leaving part way turns back from where it is
  const cells = useRef(null);
  const worn = over && !!photo;
  useEffect(() => {
    const c = canvas.current;
    if (!photo || (!worn && !cells.current)) return undefined;
    const g = c.getContext('2d');
    if (!cells.current) {
      const px = Math.min(1000, Math.round(c.clientWidth * Math.min(2, devicePixelRatio)));
      c.width = px;
      c.height = px;
      cells.current = blocks(px, px, 12).map(b => ({ ...b, p: 0 }));
    }
    const all = cells.current;
    const k = photo.width / c.width;
    const secs = calm() ? 0 : time.blocks[0] * 0.7;
    const from = all.map(b => b.p);
    return play(t => {
      let left = 0;
      g.clearRect(0, 0, c.width, c.height);
      all.forEach((b, i) => {
        const q = calm() ? 1 : clamp01((t - b.t * secs) / FADE);
        b.p = worn ? Math.max(from[i], q) : Math.min(from[i], 1 - q);
        if (q < 1) left++;
        if (!b.p) return;
        g.globalAlpha = b.p;
        g.drawImage(photo, b.x * k, b.y * k, b.w * k, b.h * k, b.x, b.y, b.w, b.h);
      });
      g.globalAlpha = 1;
      if (left) return false;
      // Whole, with no seam where a block's edge fell inside a pixel; or gone
      if (worn) g.drawImage(photo, 0, 0, c.width, c.height);
      else cells.current = null;
      return true;
    });
  }, [worn, photo]);

  return (
    <button
      type="button"
      className="card"
      onClick={onPick}
      onPointerEnter={e => e.pointerType === 'mouse' && setOver(true)}
      onPointerLeave={() => setOver(false)}
      onFocus={e => e.currentTarget.matches(':focus-visible') && setOver(true)}
      onBlur={() => setOver(false)}
    >
      <span className="picked">
        <SavedPic row={row} />
        <canvas ref={canvas} aria-hidden="true" />
        <Shutter>{worn && <span className="data wear-it shutter">Wear it</span>}</Shutter>
      </span>
      <Marks open={!over} />
      <span className="card-name">{name}</span>
    </button>
  );
}
