// Whether the page is laid out for a phone
import { useSyncExternalStore } from 'react';

const small = matchMedia('(max-width: 759px)');
export const usePhone = () =>
  useSyncExternalStore(
    fn => {
      small.addEventListener('change', fn);
      return () => small.removeEventListener('change', fn);
    },
    () => small.matches
  );
