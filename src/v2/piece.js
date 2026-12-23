// The piece every page is wearing, for the pages that show it on something else.
import { useEffect, useMemo, useState } from 'react';
import { useStudio } from '../context/StudioContext';
import { waitForLinkedDesign } from '../lib/linkedDesign';
import { track } from '../lib/track';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { giveTitle, nameOf } from './studio/pictures';
import { readySeed, stockSeeds } from './studio/seeds';
import { newWork, shuffled, toHex } from './studio/usePiece';

// An address that names a piece (?id=) opens in it, not in one that is then swapped. False until it is known.
export function useOpened() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let on = true;
    const go = () => on && setOpen(true);
    waitForLinkedDesign().then(go, go);
    return () => {
      on = false;
    };
  }, []);
  return open;
}

/** `surface` names the page in the visit events */
export function useWorn(surface) {
  const {
    currentDesign: design,
    setCurrentDesign,
    chosenSettings,
    isCurrentDesignSaved,
    savedDesignTitle
  } = useStudio();
  if (isCurrentDesignSaved && savedDesignTitle) giveTitle(design.seed, savedDesignTitle);
  const palette = useMemo(() => resolveDesignPalette(design).map(toHex), [design]);
  const amount = chosenSettings.geometry.nebulaAmount ?? 'auto';
  useEffect(() => stockSeeds([amount, 'full']), [design, amount]);
  return {
    design,
    palette,
    name: nameOf(design.seed),
    generate: () => {
      track('generate', { surface });
      const own = { geo: { ...chosenSettings.geometry }, colors: chosenSettings.colors };
      setCurrentDesign(newWork(readySeed(own.geo), own));
    },
    shuffle: () => {
      track('generate', { surface: `${surface}_shuffle` });
      setCurrentDesign(
        shuffled({ colors: chosenSettings.colors, geometry: chosenSettings.geometry }).design
      );
    }
  };
}
