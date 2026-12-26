// v2's look comes from one file, src/v2/tokens.js. This fails on a v2 file that states its own color, timing,
// curve or typeface, which is how a site drifts into five nearly-the-same greys. No secrets, no network.
//   node scripts/check-v2-style.mjs
// A line that truly has to can say so: a comment containing  style-ok
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'src/v2');
const files = fs
  .readdirSync(ROOT, { recursive: true })
  .map(String)
  .filter(f => /\.(css|jsx?)$/.test(f) && f !== 'tokens.js');
// Margins, padding and gaps are on the scale. Anything up to 1.5px is an overlap that hides a seam, not a space, and
// inside a calc() the header (60px) and the studio's panel (376px) may be named
const offScale = code => {
  const m = code.match(
    /(?:^|[\s{;'"])((?:scroll-)?(?:margin|padding)[\w-]*|(?:row-|column-)?gap)\s*:\s*([^;]+)/i
  );
  if (!m) return false;
  const sizes = m[2].matchAll(/(\d*\.?\d+)px/g);
  return [...sizes].some(
    ([, n]) => +n > 1.5 && !(/calc\(/.test(m[2]) && ['60', '376'].includes(n))
  );
};
const RULES = [
  [
    /#[0-9a-f]{3,8}\b(?![^'"`\n]*['"`]?\s*\/i)/i,
    'a color of its own (use a variable, or color from tokens.js)'
  ],
  [/\b(?:rgba?|hsla?|oklch)\(/i, 'a color of its own'],
  [/(?:transition|animation)[^;{]*?\b\d*\.?\d+m?s\b/, 'a timing of its own (use a --d- variable)'],
  [/cubic-bezier\(\s*[\d.]/, 'a curve of its own (use --glide)'],
  [
    /(?:transition|animation)[^;{]*\bease(?:-in|-out)?\b/,
    'a curve of its own (use --glide, or linear for a fade)'
  ],
  [
    { test: code => offScale(code) },
    'a space of its own (use --s1 to --s8, the rules are under Space on /style)'
  ],
  [/font-family\s*:/, 'a typeface of its own (use a --t- variable)'],
  [/border-radius:\s*[1-9]/, 'a rounded corner (v2 has none)'],
  [/filter:[^;]*blur|box-shadow:[^;]*\d+px \d+px [1-9]/, 'a blur or a soft shadow (v2 has none)']
];
let bad = 0;
for (const f of files) {
  const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (/style-ok/.test(line)) return;
    const code = line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, '');
    for (const [re, what] of RULES)
      if (re.test(code)) {
        bad++;
        console.log(`src/v2/${f}:${i + 1}: ${what}\n    ${line.trim()}`);
      }
  });
}
// Every page's styles end up loaded together, so a name one page has styled belongs to it. The gallery and the product
// pages both had a `.sheet`, and the gallery's hid the product's (Aaron, 2026-12-24: "breaks the page").
const owner = new Map();
for (const f of files.filter(x => x.endsWith('.css'))) {
  const css = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const names = new Set();
  for (const [, selectors] of css.matchAll(/([^{};]+)\{/g))
    for (const one of selectors.replace(/\([^()]*\)/g, '()').split(','))
      if (/^\s*\.[\w-]+\s*$/.test(one)) names.add(one.trim());
  for (const name of names) {
    if (owner.has(name)) {
      bad++;
      console.log(`${name} is styled by both src/v2/${owner.get(name)} and src/v2/${f}`);
    } else owner.set(name, f);
  }
}
if (!files.length) {
  console.log('FAIL: no v2 files found');
  process.exit(1);
}
console.log(
  bad
    ? `FAIL: ${bad} in ${files.length} files`
    : `PASS: ${files.length} v2 files take their look from tokens.js`
);
process.exit(bad ? 1 : 0);
