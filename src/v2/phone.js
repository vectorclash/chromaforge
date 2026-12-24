// Whether the page is laid out for a phone
import { useSyncExternalStore } from 'react';

const using = query => {
  const m = matchMedia(query);
  const listen = fn => {
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  };
  return () => useSyncExternalStore(listen, () => m.matches);
};
export const usePhone = using('(max-width: 759px)');
// Where the studio's artwork, set beside its controls, would come out small: it takes the whole window there and
// they float on it (Aaron: "there should never be a state where the artwork is tiny")
export const useOver = using('(max-width: 1279px), (max-aspect-ratio: 6/5)');
// Where a piece from the gallery has no room beside it for anything but its name and its buttons
export const useNarrow = using('(max-width: 900px)');
