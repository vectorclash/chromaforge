// A saved piece among others: its picture, its colors, its name, and a line about it
import React from 'react';
import SavedPic from '../SavedPic';
import { Marks, Shares } from '../parts';

/** @param {{ piece: any, onOpen: () => void, onOver?: (over: boolean) => void, children: any }} props */
export default function Tile({ piece, onOpen, onOver, children }) {
  return (
    <button
      type="button"
      className="card"
      onClick={onOpen}
      onPointerEnter={e => e.pointerType === 'mouse' && onOver?.(true)}
      onPointerLeave={() => onOver?.(false)}
    >
      <SavedPic row={piece.row} />
      <Marks open />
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
