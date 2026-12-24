// Chromaforge v2's look, in one place. Everything with a color, a size or a timing reads it from here:
// the parts and pages through CSS variables (cssVars, set once on the root by V2Root), canvas and script
// through these exports. scripts/check-v2-style.mjs fails on a v2 file that states its own.
// The rules behind the values are on the style guide page (/style, StyleGuide.jsx).

export const color = {
  bg: ['#f4f4f1', 'Paper. The ground of every page.'],
  raise: ['#e6e6e1', 'Paper, one step down: resting buttons, wells.'],
  line: ['#c9c9c2', 'Hairlines, ticks, the edges of empty things.'],
  dim: ['#63635e', 'Secondary words: labels, readouts, notes.'],
  fg: ['#131313', 'Ink. Words, chosen things, edges that matter.'],
  black: ['#0c0c0e', 'The deepest ink: words on color, film titles.'],
  white: ['#ffffff', 'Words on ink, and flashes. Never a page.']
};
// Two more come from the artwork, never from here: --accent (the one thing to press) and --on-accent.

export const family = {
  sans: 'Archivo, "Arial Black", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, monospace'
};

// size, line height, weight, width (font-stretch), what it is for
export const type = {
  loud: [
    'clamp(44px, 9vw, 116px)',
    0.95,
    900,
    '125%',
    'One per page at most. The thing to look at.'
  ],
  title: ['clamp(28px, 4vw, 44px)', 1.05, 850, '122%', 'Page titles, menu names.'],
  head: ['24px', 1.15, 750, '118%', 'Section headings.'],
  part: ['16px', 1.25, 750, '118%', 'Headings inside a panel.'],
  body: ['15px', 1.5, 450, '100%', 'Everything meant to be read.'],
  label: ['14px', 1.35, 600, '100%', 'Controls and their names.']
};
export const data = ['13px', 1.4, 500, 'Facts, in mono: seeds, sizes, counts, color codes.'];

export const space = {
  1: '4px',
  2: '8px',
  3: '12px',
  4: '16px',
  5: '24px',
  6: '32px',
  7: '48px',
  8: '80px'
};
export const hit = '44px'; // nothing pressable is smaller, in at least one direction

// Seconds. What moves GLIDES; what appears cuts, or fades within `appear`; what comes in blocks has each
// block fade by itself (`block`), in no order, all of them within `blocks`.
/** @type {Record<string, [number, string]>} */
export const time = {
  appear: [0.1, 'Something shows up. A cut, or a fade this short.'],
  block: [0.08, 'One block, from nothing to there.'],
  blocks: [0.3, 'All the blocks of one change.'],
  press: [0.2, 'The flicker of a pressed button.'],
  set: [0.2, 'A word set in place, its letters in no order.'],
  glide: [0.2, 'Something moves: a mark, a switch, a slider’s run.'],
  travel: [0.4, 'A picture crosses the screen, from the wall to full size and back.'],
  open: [0.26, 'Something larger opens: a section, the menu, a panel.'],
  step: [0.04, 'Between one thing and the next, when several come together.'],
  drift: [0.5, 'The inspector, going from star to star.'],
  stay: [6, 'How long an Undo is offered.']
};
// Most of the way at once, then settling. The only curve anything moves on.
export const curve = [0.16, 1, 0.3, 1];
// ...but one: a picture crossing the screen has too far to go for that, and sets off gently
export const far = [0.4, 0, 0.1, 1];

// The same curve for canvas and script (a cubic bezier solved for x)
export function glide(x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const [ax, ay, bx, by] = curve;
  const at = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid, ax, bx) < x) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2, ay, by);
}

/** @type {Record<string, string>} */
export const cssVars = {
  ...Object.fromEntries(Object.entries(color).map(([k, [v]]) => [`--${k}`, v])),
  ...Object.fromEntries(Object.entries(family).map(([k, v]) => [`--${k}`, v])),
  ...Object.fromEntries(
    Object.entries(type).flatMap(([k, [size, lh, w, stretch]]) => [
      [`--t-${k}`, `${w} ${size}/${lh} var(--sans)`],
      [`--w-${k}`, String(stretch)]
    ])
  ),
  '--t-data': `${data[2]} ${data[0]}/${data[1]} var(--mono)`,
  ...Object.fromEntries(Object.entries(space).map(([k, v]) => [`--s${k}`, v])),
  '--hit': hit,
  '--glide': `cubic-bezier(${curve.join(', ')})`,
  '--far': `cubic-bezier(${far.join(', ')})`,
  // Every duration is multiplied by --k, which slow motion raises (motion.jsx setSlow)
  ...Object.fromEntries(
    Object.entries(time).map(([k, [v]]) => [`--d-${k}`, `calc(${v}s * var(--k, 1))`])
  )
};
