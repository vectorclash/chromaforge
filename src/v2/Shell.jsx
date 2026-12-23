// What the pages other than Home and the studio share: the header, the page, the foot, all in the current piece's colors.
import React from 'react';
import Footer from './Footer';
import Header from './Header';
import { V2Root } from './parts';
import { usePhone } from './phone';

/** @param {{ page: string, worn: any, children: any }} props `worn`: from useWorn (piece.js) */
export default function Shell({ page, worn, children }) {
  const phone = usePhone();
  const { design, palette, name } = worn;
  return (
    <V2Root palette={palette} data-page={page}>
      <Header phone={phone} palette={palette} piece={{ seed: design.seed, name, palette }} />
      <main className={`page ${page}`}>{children}</main>
      <Footer palette={palette} />
    </V2Root>
  );
}
