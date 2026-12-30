// How v2 moves. Timings and the curve are in tokens.js; the rules:
//   1. Everything answers at once, and nothing drops a frame. What MOVES glides. What APPEARS cuts, or
//      fades within a tenth of a second. What comes in BLOCKS has each block fade by itself, in no order.
//   2. Lines first, then color.
//   3. Type is set in place: letters appear where they belong, in no order.
//   4. At rest, one quiet thing moves at a time.
// With reduced motion everything is simply there.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { time } from './tokens';

let K = 1;
export const setSlow = on => {
  K = on ? 5 : 1;
  document.documentElement.style.setProperty('--k', String(K));
};
export const tempo = () => K;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp01 = v => Math.min(1, Math.max(0, v));

// Run fn(seconds) every frame until it returns true. Returns a stop function.
export function play(fn) {
  const t0 = performance.now();
  let raf = requestAnimationFrame(function step(now) {
    if (!fn(Math.max(0, now - t0) / 1000 / K)) raf = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(raf);
}
// WebKit never frees an element that left the page with one of these still on it, finished or not, nor a canvas inside
// it: every visit to a product kept its photo's pixels. So each is cancelled as its element goes. Always animate
// through here, never with el.animate (CSS animations and transitions are let go by themselves).
const running = new globalThis.Set();
let leaving = null;
const letGo = () => {
  for (const a of running) {
    const gone = !a.effect?.target?.isConnected;
    if (gone) a.cancel();
    if (gone || a.playState === 'idle') running.delete(a);
  }
  if (!running.size) leaving.disconnect();
};
// An element's own animation, at the page's tempo
/** @param {FillMode} [fill] */
export const animate = (el, frames, secs, easing, fill = 'both') => {
  const a = el.animate(frames, { duration: calm() ? 0 : secs * 1000 * K, easing, fill });
  running.add(a);
  leaving ??= new MutationObserver(letGo);
  leaving.observe(document, { childList: true, subtree: true });
  return a;
};

// Safari doesn't kern across boxes, so a title's letters drew together as they became plain text. Each box is moved to
// where its letter will end up, read off a hidden copy set plain. The others kern them already, and a margin there
// would stop it.
const placesIn = words => {
  const r = document.createRange();
  return words.map(word =>
    [...word.childNodes].flatMap(n => {
      const node = n.firstChild ?? n;
      let at = 0;
      return [...node.data].map(c => {
        r.setStart(node, at);
        r.setEnd(node, (at += c.length));
        return r.getBoundingClientRect();
      });
    }),
  );
};
function kern(root) {
  if (!root) return;
  const words = [...root.querySelectorAll('.set-word')];
  for (const word of words) for (const b of word.children) b.style.marginLeft = '';
  const plain = document.createElement('span');
  plain.className = 'set-plain';
  words.forEach((word, w) => {
    const copy = document.createElement('span');
    copy.textContent = word.textContent;
    plain.append(w ? ' ' : '', copy);
  });
  root.append(plain);
  const to = placesIn([...plain.children]).flat();
  const from = placesIn(words).flat();
  const em = parseFloat(getComputedStyle(root).fontSize);
  plain.remove();
  // one that starts a line has nothing before it to be moved against
  const off = to.map((r, i) =>
    i && Math.abs(from[i].top - from[i - 1].top) < 1 ? r.left - to[i - 1].left - (from[i].left - from[i - 1].left) : 0,
  );
  if (!off.some(d => Math.abs(d) > em / 400)) return;
  let i = 0;
  for (const word of words) for (const b of word.children) b.style.marginLeft = `${off[i++] / em}em`;
}

// Text set in place. A change drops the old letters out and sets the new ones, both in no order.
// Once they have landed it is plain text again: a word in boxes, a letter to each, can't be selected properly on iOS.
export function Set({ text, delay = 0 }) {
  const [shown, setShown] = useState({ text: '', off: null });
  const now = useRef('');
  useEffect(() => {
    const old = now.current;
    now.current = text;
    if (calm() || old === text) {
      setShown({ text, off: null });
      return undefined;
    }
    const outAt = [...old].map(() => Math.random());
    const inAt = [...text].map(() => Math.random());
    const OUT = old ? time.appear[0] : 0;
    let last = '';
    return play(t => {
      const s = t - delay;
      if (s < 0) return false;
      const leaving = s < OUT;
      const p = leaving ? s / OUT : (s - OUT) / time.set[0];
      const off = leaving ? outAt.map(a => a < p) : inAt.map(a => a > p);
      const key = leaving + off.join();
      if (key !== last) {
        last = key;
        setShown({ text: leaving ? old : text, off });
      }
      // the last letters finish fading in before the boxes go
      if (leaving || s < OUT + time.set[0] + time.block[0]) return false;
      setShown({ text, off: null });
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const landed = !!shown.text && !shown.off;
  const letters = useRef(null);
  const words = shown.text || text;
  useLayoutEffect(() => {
    if (landed) return undefined;
    const fit = () => kern(letters.current);
    fit();
    document.fonts?.addEventListener('loadingdone', fit);
    return () => document.fonts?.removeEventListener('loadingdone', fit);
  }, [words, landed]);
  let i = 0;
  return (
    <span className="set" data-landed={landed || undefined}>
      <span className="sr-only">{text}</span>
      <span ref={letters} aria-hidden="true">
        {words.split(' ').map((word, w) => (
          <React.Fragment key={w}>
            {w > 0 && ' '}
            <span className="set-word" data-long={word.length > 16 || undefined}>
              {landed
                ? word
                : [...word].map((c, n) => {
                    const at = i++;
                    if (n === word.length - 1) i++;
                    return (
                      <span key={n} data-off={!shown.text || shown.off?.[at] || undefined}>
                        {c}
                      </span>
                    );
                  })}
            </span>
          </React.Fragment>
        ))}
      </span>
    </span>
  );
}

// A number that counts up to its value
export function Count({ value, secs = 0.35 }) {
  const [n, setN] = useState(calm() ? value : 0);
  useEffect(() => {
    if (calm()) {
      setN(value);
      return undefined;
    }
    return play(t => {
      const p = clamp01(t / secs);
      setN(Math.round(value * p));
      return p >= 1;
    });
  }, [value, secs]);
  return n.toLocaleString('en-US');
}

// Blocks that cover something and leave it, each by itself. Change `run` to play it.
export function Blocks({ run, cols = 16, rows = 6, ink = 'var(--fg)' }) {
  const cells = useMemo(
    () => Array.from({ length: cols * rows }, () => Math.random().toFixed(2)),
    [run, cols, rows] // eslint-disable-line react-hooks/exhaustive-deps
  );
  if (!run) return null;
  return (
    <span
      key={run}
      className="blocks"
      aria-hidden="true"
      style={{ gridTemplate: `repeat(${rows}, 1fr) / repeat(${cols}, 1fr)`, color: ink }}
    >
      {cells.map((r, i) => (
        <i key={i} style={/** @type {any} */ ({ '--at': r })} />
      ))}
    </span>
  );
}
