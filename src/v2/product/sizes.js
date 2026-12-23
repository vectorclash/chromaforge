// What a size is, in numbers: Printful's own guide, read into words. Always inches here; the table converts.
import { useEffect, useState } from 'react';
import { getSizeGuide } from '../../lib/printful';
import { htmlToText, parseLegend } from '../../lib/sizeGuide';

export const cm = inches => inches * 2.54;
const read = v =>
  v.value !== undefined ? [Number(v.value)] : [Number(v.min_value), Number(v.max_value)];

/** null while it loads, false when there is none; else the tables, the body's first */
export function useSizeGuide(id, has) {
  const [guide, setGuide] = useState(null);
  useEffect(() => {
    if (!has) return setGuide(false);
    let on = true;
    getSizeGuide(id).then(
      g => {
        if (!on) return;
        const tables = (g?.size_tables ?? []).map(t => {
          const text = htmlToText(t.image_description);
          const legend = parseLegend(
            text,
            t.measurements.map(m => m.type_label)
          );
          return {
            body: t.type === 'measure_yourself',
            image: t.image_url,
            about: htmlToText(t.description),
            text,
            columns: t.measurements.map(m => ({
              letter: m.type_label,
              name: legend?.[m.type_label] ?? m.type_label,
              at: Object.fromEntries((m.values ?? []).map(v => [v.size, read(v)]))
            }))
          };
        });
        setGuide(tables.length ? tables.sort((a, b) => +b.body - +a.body) : false);
      },
      () => on && setGuide(false)
    );
    return () => {
      on = false;
    };
  }, [id, has]);
  return guide;
}

export const said = (values, metric = false) =>
  values.map(v => (metric ? cm(v).toFixed(0) : String(Math.round(v * 10) / 10))).join(' to ');

// 'Fits' a body, and what the thing itself 'Measures'
export function sizeFacts(guide, size) {
  return (guide || [])
    .map(t => {
      const got = t.columns.filter(c => c.at[size] && c.name.length > 1);
      if (!got.length) return null;
      const flat = got.some(c => c.name.startsWith('1/2'));
      const words = got.map(c => {
        const name = c.name.replace(/^1\/2 /, '').replace(/^(\S+) width$/, '$1');
        return `${name.toLowerCase()} ${said(c.at[size])}`;
      });
      return [t.body ? 'Fits' : flat ? 'Laid flat' : 'Measures', `${words.join(', ')} in`];
    })
    .filter(Boolean);
}
