import { useCallback, useEffect, useState } from 'react';
import { useStudio } from '../context/StudioContext';
import {
  hasInstantMockup,
  instantMockupKey,
  keepInstantMockup,
  peekInstantBlank,
  peekInstantMockup,
  requestInstantBlank,
  requestInstantMockup
} from '../lib/instantMockupStore';

// What a surface has up, so the store does not free it: `keep(slot, url)` takes the slot's new photo
// and lets go of its last; no url just lets go. Everything is let go of when the surface leaves.
// Call it where the photo lands, before React draws it: in an effect it would be too late.
export function useKeptPhotos() {
  const [kept] = useState(() => new Map()); // slot -> how to let go
  useEffect(
    () => () => {
      kept.forEach(letGo => letGo());
      kept.clear();
    },
    [kept]
  );
  return useCallback(
    (slot, url = null) => {
      const last = kept.get(slot);
      if (url) kept.set(slot, keepInstantMockup(url));
      else kept.delete(slot);
      last?.();
    },
    [kept]
  );
}

// The instant mockup (lib/instantMockup.js) of `productId` wearing `design`, as an image URL, or
// null while it is being made or for a product with no calibration. While a NEW design is being
// made it keeps returning the previous one's URL, so a crossfade has something to fade from.
// `options` are the product page's print options (lib/printful.js's renderAndUploadPrintFiles);
// pass a stable object -- it is part of the cache key. `view` is a view id or a surface name
// ('card', the shop's on-model front); `config` the calibration configuration (null: the default).
export function useInstantMockup(productId, design, options = null, { view = 'card', background = false, config = null, detail = false } = {}) {
  const { renderDesignBlob } = useStudio();
  const key = hasInstantMockup(productId) ? instantMockupKey(productId, design, options, view, config, detail) : null;
  const [state, setState] = useState(() => {
    const cached = peekInstantMockup(key);
    return { key: cached ? key : null, url: cached };
  });
  const keep = useKeptPhotos();
  useEffect(() => {
    if (!key) {
      keep('photo');
      setState({ key: null, url: null });
      return undefined;
    }
    const cached = peekInstantMockup(key);
    if (cached) {
      keep('photo', cached);
      setState({ key, url: cached });
      return undefined;
    }
    let live = true;
    // This surface wants the photo until it unmounts or moves to another key; once no surface
    // does, its renders leave the queue (instantMockupStore's heldWork).
    const abort = new AbortController();
    // A failed photo still SETTLES the key, keeping the previous URL: a surface waiting on it
    // (ProductPhoto's loading state) must end rather than wait forever.
    requestInstantMockup(productId, design, options, renderDesignBlob, { view, background, config, detail, signal: abort.signal }).then(url => {
      if (!live) return;
      if (url) keep('photo', url); // failed: the previous one stays up, and kept
      setState(prev => ({ key, url: url || prev.url }));
    });
    return () => {
      live = false;
      abort.abort();
    };
    // `key` covers productId, view, design and options.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // `settled`: the photo for THIS design, view and options has landed (or failed). Until then
  // `url` is the previous one's.
  return { url: key ? state.url : null, settled: !!key && state.key === key, supported: !!key };
}

// The view's blank shirt and fabric mask ({ blank, mask } object URLs), made from the calibration
// alone, or null until ready / for a product with no calibration. See requestInstantBlank.
export function useInstantBlank(productId, view = 'card', config = null, thumb = false) {
  const key = productId && hasInstantMockup(productId) ? `${productId}:${config}:${view}:${thumb}` : null;
  const [state, setState] = useState(() => {
    const ready = key ? peekInstantBlank(productId, view, config, thumb) : null;
    return ready ? { key, ...ready } : null;
  });
  useEffect(() => {
    if (!key) {
      setState(null);
      return undefined;
    }
    let live = true;
    requestInstantBlank(productId, view, config, thumb).then(b => {
      if (live) setState(b ? { key, ...b } : null);
    });
    return () => {
      live = false;
    };
    // `key` covers productId and view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state && state.key === key ? state : null;
}
