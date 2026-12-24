import React, { useEffect, useState } from 'react';
import { shapesFile } from './files';
import { nameOf } from './pictures';

// The file itself: the piece's shapes alone, whole, on the page. Nothing of the artwork behind them is in it.
export function ShapesFile({ design }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let made = '';
    // After the panel has answered the press: the shapes are generated at the file's own size
    const raf = requestAnimationFrame(() => {
      const file = shapesFile(design, nameOf(design.seed));
      made = file ? URL.createObjectURL(file.blob) : '';
      setUrl(made);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (made) URL.revokeObjectURL(made);
    };
  }, [design]);
  return (
    <div className="shapes-file">{url && <img src={url} alt="The shapes, on their own" />}</div>
  );
}
