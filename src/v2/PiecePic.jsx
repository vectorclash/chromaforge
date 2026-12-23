// A piece drawn at the size its box has, with squares of its colors while it is being made
import React, { useEffect, useRef, useState } from 'react';
import { useStudio } from '../context/StudioContext';
import { Making } from './parts';

/** @param {{ design: any, palette: string[], label?: string }} props */
export default function PiecePic({ design, palette, label = '' }) {
  const { renderDesignBlob } = useStudio();
  const box = useRef(null);
  const [pic, setPic] = useState(null); // { design, url }
  useEffect(() => {
    const gone = new AbortController();
    let url = null;
    const { clientWidth: w, clientHeight: h } = box.current;
    const by = Math.min(2, devicePixelRatio || 1);
    renderDesignBlob(design, Math.ceil(w * by) || 2, Math.ceil(h * by) || 2, {
      highDensity: true,
      signal: gone.signal
    }).then(
      blob => {
        if (!blob || gone.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPic({ design, url });
      },
      () => {}
    );
    return () => {
      gone.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [design, renderDesignBlob]);
  const here = pic?.design === design;
  return (
    <span className="piece-pic" ref={box}>
      {here && <img className="pic-sharp" src={pic.url} alt={label} />}
      <Making on={!here} palette={palette} />
    </span>
  );
}
