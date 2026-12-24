// A saved piece's picture. The stored thumbnail (640px) comes first; where the page shows it larger than that, the
// piece is drawn again from its seed at the size it is shown, and laid over it. They are the same composition. So is
// a piece whose thumbnail is missing or refused: a card is never left blank.
import React, { useEffect, useRef, useState } from 'react';
import GalleryThumbnail from '../components/ui/GalleryThumbnail';
import { useStudio } from '../context/StudioContext';
import { getThumbnailUrl } from '../lib/designs';
import { flightDesignOf, is3DAnimation } from '../lib/savedAnimation';
import { PRIORITY_LOW } from '../render/renderOffThread';

const STORED = 720; // it is 640: a little larger is not worth drawing again
const drawn = new Map(); // `id size` -> its address, for the visit

/** @param {{ row: any }} props */
export default function SavedPic({ row }) {
  const { renderDesignBlob } = useStudio();
  const box = useRef(null);
  const [sharp, setSharp] = useState(null);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const el = box.current;
    const px = Math.ceil((el.clientWidth * Math.min(2, devicePixelRatio)) / 80) * 80;
    // A flight's thumbnail is a frame of it, which its seed alone would not give
    const flies = is3DAnimation(row.data);
    const from = flies ? flightDesignOf(row.data) : row.data;
    if (!from?.seed || (!lost && (px <= STORED || flies))) return undefined;
    const key = `${row.id} ${px}`;
    if (drawn.has(key)) return setSharp(drawn.get(key));
    const gone = new AbortController();
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const { seed, colors = [], settings = null } = from;
        renderDesignBlob({ seed, colors, settings }, px, px, {
          highDensity: true,
          priority: PRIORITY_LOW,
          signal: gone.signal
        }).then(
          blob => {
            if (!blob || gone.signal.aborted) return;
            drawn.set(key, URL.createObjectURL(blob));
            setSharp(drawn.get(key));
          },
          () => {} // the thumbnail stays
        );
      },
      { rootMargin: '400px' }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      gone.abort();
    };
  }, [row, lost, renderDesignBlob]);
  return (
    <span className="pic" ref={box}>
      {getThumbnailUrl(row.user_id, row.id) && (
        <GalleryThumbnail design={row} className="" onFail={() => setLost(true)} />
      )}
      {sharp && <img className="pic-sharp" src={sharp} alt="" />}
    </span>
  );
}
