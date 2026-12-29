// The piece on the plate and how it comes to be there. A press asks for one with `make`; the plate reports each
// phase of printing it (`onPhase`); the rest of the page reads from here which piece is drawn, inked and at rest.
import { useEffect, useMemo, useRef, useState } from 'react';
import tinycolor from 'tinycolor2';
import { useStudio } from '../../context/StudioContext';
import { colorsForNewWork } from '../../render/autoPalette';
import { dealColors } from '../../render/dealColors';
import { generateArtwork } from '../../render/generateArtwork';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { inksOf } from '../ink';
import { forNewWork } from '../../render/designSettings';
import { shuffleDesign } from '../../render/shuffleDesign';
import { readySeed, stockSeeds } from './seeds';
import { overrides, settingsOf } from './shuffle';

export const toHex = c => tinycolor(c).toHexString().toUpperCase();

/** @returns {any} the design with these settings, as it stands */
export const build = (seed, colors, settings) =>
  generateArtwork(seed, 1080, 1080, colors, settings);

// A piece whose colors are stated. New work gets them written down, so changing one later leaves every shape and
// star, and every other color, where it was. A piece that is loaded is never put through this: it would be
// drawn differently from the one that was saved.
export function pinned(seed, colors, settings) {
  let list = colors.length ? colors : dealColors(seed);
  if (list.length === 1) list = resolveDesignPalette(build(seed, list, settings)).map(toHex);
  return build(seed, list.slice(0, 6), settings);
}

// New work from someone's own settings. `autoPalette` says the colors were dealt, not chosen, so no page takes
// them for the ones to keep (render/autoPalette).
export function newWork(seed, own) {
  const { colors } = colorsForNewWork(seed, own.colors);
  const design = pinned(seed, colors, { geometry: forNewWork(own.geo) });
  if (!own.colors.length) design.autoPalette = true;
  return design;
}

// What Shuffle deals: its own settings over yours, and which of them it overrode
export function shuffled(mine) {
  const p = shuffleDesign(mine);
  const seed = readySeed(p.geometry);
  // No second roll for a curated palette: Shuffle has had its own, and two made it two pieces in three
  const list = p.colors ?? mine.colors;
  const design = pinned(seed, list, { geometry: p.geometry });
  if (!mine.colors.length) design.autoPalette = true;
  return { design, taken: overrides(p, mine), mine };
}

// The newest version of the piece on a page that has one, until the shared design has caught up. The next page is drawn
// before the last one's goodbye reaches the shared design, so one that opened on the shared design alone came up
// a change behind, and then kept it (Aaron, 2026-12-26: "different geometry" on Home).
let ahead = null; // { design, over: the shared design it is ahead of }

/** The shared design, or what the page being left has just made of it */
export const newest = shared => (ahead?.over === shared ? ahead.design : shared);

export function usePiece(first) {
  const { currentDesign, setCurrentDesign, chosenSettings, renderDesignBlob } = useStudio();
  const [design, setDesign] = useState(first);
  // `drawn` is the piece whose line work is up, `inked` the one whose colors are, `rest` the last whose reveal
  // is over: what else is made from a piece waits for that one
  const [drawn, setDrawn] = useState(first);
  const [inked, setInked] = useState(first);
  const [rest, setRest] = useState(null);
  const [phase, setPhase] = useState('plot');
  const [shares, setShares] = useState(null);
  const [taken, setTaken] = useState(null);
  const kind = useRef('new');
  const again = useRef(null);
  const queued = useRef(null); // the piece `again` will show, when it is already made
  const waiting = (phase !== 'done' || inked !== design) && kind.current !== 'tune';
  const finished = phase === 'done' && inked === design;

  // Every other page wears the shared design, so it hears once this one is at rest -- or as the page is left
  const now = useRef(design);
  now.current = design;
  const over = useRef(currentDesign);
  over.current = currentDesign;
  useEffect(() => {
    if (!finished) return undefined;
    const a = setTimeout(() => setRest(design), 140);
    const b = setTimeout(() => setCurrentDesign(design), 1400);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [finished, design, setCurrentDesign]);
  // ...unless the page is being left for another piece, which is then the shared one (`leaveFor`)
  const kept = useRef(true);
  useEffect(() => {
    kept.current = true;
    return () => {
      // A change still waiting its turn goes too
      if (kept.current) setCurrentDesign(queued.current ?? now.current);
    };
  }, [setCurrentDesign]);
  const amount = chosenSettings.geometry.nebulaAmount ?? 'auto';
  useEffect(() => (finished ? stockSeeds([amount, 'full']) : undefined), [finished, amount]);

  // `what`: 'new' prints a piece from its line work; 'tune' changes the one on the plate; 'hack' is Shuffle
  // taking over (shuffle.jsx), whose `made` says what it overrode
  const make = (what, made) => {
    if (waiting) {
      again.current = () => make(what, made);
      queued.current = typeof made === 'function' ? null : what === 'hack' ? made.design : made;
      if (queued.current) ahead = { design: queued.current, over: over.current };
      return;
    }
    queued.current = null;
    const m = typeof made === 'function' ? made() : made;
    const next = what === 'hack' ? m.design : m;
    kind.current = what;
    if (what === 'new') setPhase('plot');
    if (what === 'hack') setPhase('hack');
    setTaken(
      what === 'hack'
        ? {
            ...m.taken,
            ink: inksOf(resolveDesignPalette(next))[0],
            inks: inksOf(resolveDesignPalette(next)),
            now: settingsOf(m.taken, m.mine, next)
          }
        : null
    );
    ahead = { design: next, over: over.current };
    setDesign(next);
  };
  useEffect(() => {
    if (waiting || !again.current) return;
    const run = again.current;
    again.current = null;
    run();
  }, [waiting]);

  const inks = useMemo(() => resolveDesignPalette(inked).map(toHex), [inked]);
  return {
    design,
    shown: drawn,
    inked,
    inks,
    rest: finished && rest === design ? rest : null,
    phase,
    shares,
    taken,
    waiting,
    make,
    leaveFor: () => {
      kept.current = false;
      ahead = null;
    },
    renderDesignBlob,
    isTune: () => kind.current !== 'new',
    isHack: () => kind.current === 'hack',
    onPhase: (to, d, sh) => {
      setPhase(to);
      setDrawn(d);
      if (to !== 'plot') setInked(d);
      if (sh) setShares(sh);
    }
  };
}
