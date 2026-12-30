// The colors a page shows for a piece. A piece made from colors has those; a chaos piece has the ones found in its
// picture (render/foundColors.js), and until there is one, its background's.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import tinycolor from 'tinycolor2';
import { useStudio } from '../context/StudioContext';
import { foundCount, foundIn, isChaos, learn, lookFor, onFound } from '../render/foundColors';
import { resolveDesignPalette } from '../render/resolvedPalette';

export { isChaos, learn };

export const paletteOf = design => foundIn(design) ?? resolveDesignPalette(design);

/** `paletteOf`, as hex and kept up to date: a chaos piece's colors arrive with its picture. */
export function usePalette(design) {
  const n = useSyncExternalStore(onFound, foundCount);
  return useMemo(
    () => (design ? paletteOf(design).map(c => tinycolor(c).toHexString().toUpperCase()) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [design, isChaos(design) ? n : 0]
  );
}

/** For a page that shows the piece only on something else, where nothing would find its colors. */
export function useLookFor(design) {
  const { renderDesignBlob } = useStudio();
  useEffect(() => {
    lookFor(design, renderDesignBlob);
  }, [design, renderDesignBlob]);
}
