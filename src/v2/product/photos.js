// A product's photos in one piece, made in the browser (lib/instantMockupStore). The one being looked at is made
// first, ahead of everything else on the page, and shown as soon as it is there; the rest follow one by one.
// Waiting for all of them left the product bare for over a second (Aaron: "a little unresponsive").
import { useEffect, useMemo, useState } from 'react';
import { useStudio } from '../../context/StudioContext';
import { useKeptPhotos } from '../../hooks/useInstantMockup';
import {
  instantMockupKey,
  instantThumbOf,
  instantViews,
  requestInstantMockup
} from '../../lib/instantMockupStore';
import { PRIORITY_PLATE } from '../studio/seeds';

/**
 * `config` null: this version has no photos of its own. `view`: the id of the one being looked at.
 * @returns {{ views: any[], shown: any, at: number, of: (id: string) => any, ready: boolean }} `of(id)` is
 * { url, thumb, fresh }: the last photo made of that view, and whether it is of this piece
 */
export function usePhotos(productId, design, options, config, view) {
  const { renderDesignBlob } = useStudio();
  const second = !!options.secondaryDesign;
  const views = useMemo(
    () => (config ? instantViews(productId, config, { showsSecondary: second }) : []),
    [productId, config, second]
  );
  const at = Math.max(
    0,
    views.findIndex(v => v.id === view)
  );
  const shown = views[at]?.id ?? null;
  const keyOf = id => instantMockupKey(productId, design, options, id, config, true);
  const first = shown && keyOf(shown);
  const all = views.map(v => keyOf(v.id)).join('\n');
  const [made, setMade] = useState(/** @type {Record<string, any>} */ ({}));
  const keep = useKeptPhotos(); // what is in `made`, a slot for each view

  const ask = (id, signal) =>
    requestInstantMockup(
      productId,
      design,
      options,
      (d, w, h, o) => renderDesignBlob(d, w, h, { ...o, priority: PRIORITY_PLATE }),
      { view: id, config, detail: true, signal }
    ).then(url => {
      if (!url || signal.aborted) return;
      const key = keyOf(id);
      keep(id, url);
      setMade(m =>
        m[id]?.key === key ? m : { ...m, [id]: { key, url, thumb: instantThumbOf(url) || url } }
      );
    });
  // The keys below cover the product, the piece, the options and the views
  useEffect(() => {
    if (!first) return undefined;
    const gone = new AbortController();
    ask(shown, gone.signal);
    return () => gone.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first]);
  useEffect(() => {
    if (!all) return undefined;
    const gone = new AbortController();
    (async () => {
      await ask(shown, gone.signal);
      for (const v of views) if (!gone.signal.aborted) await ask(v.id, gone.signal);
    })();
    return () => gone.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);

  const of = id => made[id] && { ...made[id], fresh: made[id].key === keyOf(id) };
  return { views, shown, at, of, ready: views.length > 0 && views.every(v => of(v.id)?.fresh) };
}
