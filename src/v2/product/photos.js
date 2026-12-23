// Every photo of a product in one piece, made in the browser (lib/instantMockupStore). They change as a set: the
// last set stands until every photo of the next is ready, so a page never shows two pieces at once.
import { useEffect, useMemo, useState } from 'react';
import { useStudio } from '../../context/StudioContext';
import {
  instantMockupKey,
  instantThumbOf,
  instantViews,
  requestInstantMockup
} from '../../lib/instantMockupStore';

/** `config` null: this version has no photos of its own. @returns {{ views: any[], set: any, ready: boolean }} */
export function usePhotos(productId, design, options, config) {
  const { renderDesignBlob } = useStudio();
  const second = !!options.secondaryDesign;
  const views = useMemo(
    () => (config ? instantViews(productId, config, { showsSecondary: second }) : []),
    [productId, config, second]
  );
  const keys = design
    ? views.map(v => instantMockupKey(productId, design, options, v.id, config, true))
    : [];
  const want = keys.join('\n');
  const [set, setSet] = useState(null);
  useEffect(() => {
    if (!want) return undefined;
    let on = true;
    const gone = new AbortController();
    Promise.all(
      views.map(v =>
        requestInstantMockup(productId, design, options, renderDesignBlob, {
          view: v.id,
          config,
          detail: true,
          signal: gone.signal
        })
      )
    ).then(urls => {
      if (!on || !urls.every(Boolean)) return;
      const by = Object.fromEntries(
        views.map((v, i) => [v.id, { url: urls[i], thumb: instantThumbOf(urls[i]) || urls[i] }])
      );
      setSet({ want, by });
    });
    return () => {
      on = false;
      gone.abort();
    };
    // `want` covers the product, the design, the options and the views
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);
  return { views, set, ready: !!want && set?.want === want };
}
