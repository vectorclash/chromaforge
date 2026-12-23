// Reading Printful's size guides (lib/printful.js getSizeGuide).

// The description fields are HTML fragments from Printful (<p>, <strong>, <span style>,
// &nbsp;). They're rendered as TEXT, never via dangerouslySetInnerHTML: it's third-party
// markup on a page that also takes payment, and nothing in these strings needs formatting
// badly enough to justify an injection surface. Block tags become line breaks so the
// original paragraph structure survives as plain text.
//
// Entity decoding is a string-only allowlist plus numeric escapes -- deliberately NOT the
// usual "assign innerHTML to a detached element and read textContent" trick, which decodes
// everything but is exactly the injection surface this function exists to avoid.
// Scanning all 18 products' real size payloads (re-run 2026-08-28 over 169 description,
// image_description, unit and measurement-label fields) turns up only four named entities:
// &nbsp; (75), &quot; (64), &rsquo; (17, including the men's tee) and &Prime; (2, the crossbody
// bag) -- every one of them already in the list below, and the only tags present are p, strong,
// span and br, all of which the generic strip above removes. &rsquo; and &Prime; were once
// missed and rendered literally as "they&rsquo;re" on most products' size guides -- found while
// adding the bandana. The rest of the typographic
// set below is Printful's own WYSIWYG vocabulary, decoded pre-emptively so a copy edit
// upstream can't reintroduce the same visible defect.
// &amp; is decoded LAST: doing it first (as this used to) turns a literal "&amp;rsquo;" into
// "&rsquo;" and then into an apostrophe, double-decoding text Printful meant literally.

// String.fromCodePoint throws a RangeError on anything outside 0..0x10FFFF (and on
// surrogates via fromCodePoint's own rules), which would take the whole modal down mid-render
// over a malformed third-party string. An out-of-range escape is left exactly as written
// instead -- ugly, but it's what Printful sent.
function codePoint(value, original) {
  if (!Number.isInteger(value) || value < 0 || value > 0x10ffff) return original;
  try {
    return String.fromCodePoint(value);
  } catch {
    return original;
  }
}

export function htmlToText(html) {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rdquo;/g, '”')
    .replace(/&ldquo;/g, '“')
    .replace(/&Prime;/g, '″')
    .replace(/&prime;/g, '′')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&deg;/g, '°')
    .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => codePoint(parseInt(hex, 16), m))
    .replace(/&#(\d+);/g, (m, dec) => codePoint(Number(dec), m))
    .replace(/&amp;/g, '&')
    .replace(/\n{2,}/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

// The flat-garment table's columns are bare letters (A, B, C) keyed to Printful's diagram, and
// what each letter means only arrives as image_description prose beneath it -- so a reader had
// to scroll past the diagram to learn what "A" was, then back up to read the numbers. This
// lifts the names into the column headers. Every product's legend (all 18, checked
// 2026-10-01) is one "letter, optional dash, name" per line once htmlToText has run:
// "A 1/2 chest width", "B -  Length", "A Waist" followed by a sentence of instructions.
// Returns a map only when EVERY column letter got a name: a partial legend would leave some
// columns explained in the header and the rest only below, which is worse than either.
export function parseLegend(text, labels) {
  if (!text || !labels.length) return null;
  const names = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^([A-Z])\s*[-–—:]?\s+(.+)$/) || line.match(/^([A-Z])\s*[-–—:]\s*(.+)$/);
    if (!m || !labels.includes(m[1]) || names[m[1]]) continue;
    const name = m[2].trim();
    // Every real name is a short noun phrase ("1/2 hem width" is the longest at 3 words). A
    // longer or punctuated line is prose that merely starts with the word "A".
    if (name.split(/\s+/).length > 3 || /[.!?]$/.test(name)) continue;
    names[m[1]] =name.charAt(0).toUpperCase() + name.slice(1);
  }
  return labels.every(l => names[l]) ? names : null;
}
