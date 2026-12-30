// The piece every page is wearing, for the pages that show it on something else.
import { useEffect, useState } from 'react';
import { useStudio } from '../context/StudioContext';
import { waitForLinkedDesign } from '../lib/linkedDesign';
import { track } from '../lib/track';
import { useLookFor, usePalette } from './found';
import { giveTitle, nameOf } from './studio/pictures';
import { readySeed, stockSeeds } from './studio/seeds';
import { newWork, shuffled } from './studio/usePiece';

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
  useLookFor(design);
  const palette = usePalette(design);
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
