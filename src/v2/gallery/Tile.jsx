// A saved piece among others: its picture, its colors, its name, and a line about it
import React, { useState } from 'react';
import SavedPic from '../SavedPic';
import { Marks, Shares } from '../parts';

/** @param {{ piece: any, onOpen: () => void, onOver?: (over: boolean) => void, children: any, nth?: number }} props */
export default function Tile({ piece, onOpen, onOver, children, nth = 0 }) {
  const [over, setOver] = useState(false);
  const point = on => {
    setOver(on);
    onOver?.(on);
  };
  return (
    <button
      type="button"
      className="card"
      onClick={onOpen}
      data-piece={piece.id}
      onPointerEnter={e => e.pointerType === 'mouse' && point(true)}
      onPointerLeave={() => point(false)}
    >
      <SavedPic row={piece.row} palette={piece.palette} nth={nth} />
      <Marks open={!over} />
      {piece.flies && <span className="data flies">Animation</span>}
      <Shares palette={piece.palette} />
      <span className="card-name">{piece.name}</span>
      <span className="data dim">{children}</span>
    </button>
  );
}
export const savedOn = row =>
  new Date(row.created_at).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
