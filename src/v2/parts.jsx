// v2's shared parts. A page is made of these; if it needs something they can't do, the part changes, not
// the page. Shown, with what each is for, on /style.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import SettingsRange from '../components/ui/SettingsRange';
import { inkOn, inksOf } from './ink';
import { Blocks, Set, animate, calm, clamp01, play, tempo } from './motion';
import { cssVars, curve, glide, time } from './tokens';
import './v2.css';

/** @param {any} v */
const vars = v => /** @type {any} */ (v);

// The root of every v2 page: the look, and the current artwork's accent
// A link in the header or the footer to the very page they are on goes back to its top
const toTop = e => {
  const a = e.target.closest?.('.top a, .foot a');
  if (a && a.origin === location.origin && a.pathname === location.pathname) scrollTo(0, 0);
};

export function V2Root({ palette, children, ...rest }) {
  const accent = inksOf(palette)[0];
  return (
    <div
      className="v2"
      onClickCapture={toTop}
      style={vars({ ...cssVars, '--accent': accent, '--on-accent': inkOn(accent) })}
      {...rest}
    >
      {children}
    </div>
  );
}

/* ---------- pressing ---------- */

// `kind`: 'main' (one on a screen), 'plain', or 'link'
/** @param {any} props */
export function Button({ kind = 'plain', onClick, children, ...rest }) {
  const [run, setRun] = useState(0);
  return (
    <button
      type="button"
      className={kind === 'link' ? 'link' : `btn btn-${kind}`}
      onClick={e => {
        setRun(n => n + 1);
        onClick?.(e);
      }}
      {...rest}
    >
      {kind !== 'link' && <Blocks run={run} cols={12} rows={2} />}
      <span>{children}</span>
    </button>
  );
}

// Something opened for a moment: a panel in another's place (Download), or a section under what opened it (artwork
// to pick, the size guide). Focus goes to its heading (`data-sheet-title`) if it has one, Escape closes it, and
// focus comes back to the button that opened it (`data-opens`): that may have been replaced meanwhile, so it is
// found again by name.
export function useSheet(open, onClose) {
  const was = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const to = open
      ? document.querySelector('[data-sheet-title]')
      : was.current
        ? document.querySelector(`[data-opens="${was.current}"]`)
        : null;
    was.current = open;
    /** @type {HTMLElement} */ (to)?.focus({ preventScroll: true });
    if (!open) return undefined;
    const key = e => e.key === 'Escape' && close.current();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open]);
}

/* ---------- controls ---------- */

// options: [value, name][]
export function Choice({ label, value, options, onPick }) {
  return (
    <div className="ctl choice" role="group" aria-label={label}>
      <span className="ctl-name">{label}</span>
      <div>
        {options.map(([v, name]) => (
          <button
            type="button"
            key={v}
            aria-pressed={v === value}
            onClick={() => v !== value && onPick(v)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Check({ label, on, onToggle }) {
  return (
    <button
      type="button"
      className="ctl check"
      role="switch"
      aria-checked={on}
      onClick={() => onToggle(!on)}
    >
      <span>{label}</span>
      <i aria-hidden="true" />
    </button>
  );
}

export function Stepper({ label, value, min, max, format = String, onChange }) {
  return (
    <div className="ctl stepper" role="group" aria-label={label}>
      <span className="ctl-name">{label}</span>
      <div>
        <button
          type="button"
          aria-label={`Less ${label}`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
        <span className="data" aria-live="polite">
          {format(value)}
        </span>
        <button
          type="button"
          aria-label={`More ${label}`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

// `value` is a number, or [low, high]. `onDrag` runs while it is held, `onCommit` when it is let go: what is
// expensive waits for the second. `steps`: slider steps to 1.
/** @param {any} props */
export function Slide({
  label,
  value,
  min,
  max,
  steps = 1,
  format = String,
  onDrag,
  onCommit,
  onRelease
}) {
  const list = [].concat(value);
  const two = list.length > 1;
  // On the slider's own steps: a reroll deals values between them, and the run went on past the cursor
  const at = v => clamp01((Math.round(v * steps) / steps - min) / (max - min)) * 100;
  const put = (i, raw) => {
    const v = raw / steps;
    if (!two) return v;
    return i ? [list[0], Math.max(v, list[0])] : [Math.min(v, list[1]), list[1]];
  };
  const lo = two ? at(list[0]) : at(0);
  const hi = at(list[list.length - 1]);
  const said =
    two && list[0] !== list[1] ? `${format(list[0])} to ${format(list[1])}` : format(list[0]);
  return (
    <div className={`ctl slide ${two ? 'two' : ''}`}>
      <span className="ctl-name">{label}</span>
      <span className="data">{said}</span>
      <div
        className="rule"
        style={vars({ '--lo': `${Math.min(lo, hi)}%`, '--hi': `${Math.max(lo, hi)}%` })}
      >
        {list.map((v, i) => (
          <SettingsRange
            key={i}
            min={Math.round(min * steps)}
            max={Math.round(max * steps)}
            value={Math.round(v * steps)}
            aria-label={two ? `${i ? 'Largest' : 'Smallest'} ${label}` : label}
            // Pushed against the far end together, the lower thumb has to stay reachable
            style={two && i === 0 && at(v) > 50 ? { zIndex: 2 } : undefined}
            onDrag={raw => onDrag?.(put(i, raw))}
            onCommit={raw => onCommit?.(put(i, raw))}
            onPointerUp={onRelease}
            onPointerCancel={onRelease}
          />
        ))}
      </div>
    </div>
  );
}

// tabs: [id, name][]. `wrap`: on to a second line where there isn't room, for choices nobody should miss
export function Tabs({ label, tabs, value, onPick, wrap = false }) {
  const move = e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const i = tabs.findIndex(([id]) => id === value);
    const next = (i + by + tabs.length) % tabs.length;
    onPick(tabs[next][0]);
    e.currentTarget.children[next].focus();
  };
  return (
    <div
      className="tabs"
      data-wrap={wrap || undefined}
      role="tablist"
      aria-label={label}
      onKeyDown={move}
    >
      {tabs.map(([id, name]) => (
        <button
          type="button"
          key={id}
          role="tab"
          aria-selected={id === value}
          tabIndex={id === value ? 0 : -1}
          onClick={() => onPick(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/* ---------- opening ---------- */

const scrollerOf = el => {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return document.scrollingElement;
};

// A section that opens. `summary` is what is set inside, said while it is shut, so nothing chosen is hidden.
// As it opens, whatever scrolls it glides up until its first controls are in view: at the foot of a panel it
// would otherwise open out of sight and look as if nothing had happened.
export function Fold({ title, summary = '', children, open: first = false }) {
  const [open, setOpen] = useState(first);
  const [there, setThere] = useState(first);
  const box = useRef(null);
  const root = useRef(null);
  const settled = useRef(first);
  const stop = useRef(() => {});
  const tall = useRef(0); // how far open it is, in pixels
  useLayoutEffect(() => {
    if (settled.current === open) return undefined;
    settled.current = open;
    const el = box.current;
    if (!el) return undefined;
    const from = open ? tall.current : el.offsetHeight;
    const to = open ? el.scrollHeight : 0;
    const done = () => {
      tall.current = to;
      // Shut, it keeps its height of nothing until it is gone: let go first, all of it shows for a frame
      if (open) el.style.height = '';
      else setThere(false);
    };
    if (calm()) {
      done();
      return undefined;
    }
    const scroller = scrollerOf(el);
    const page = scroller === document.scrollingElement;
    const view = page ? { top: 0, height: innerHeight } : scroller.getBoundingClientRect();
    const key = root.current.getBoundingClientRect();
    const head = root.current.firstChild.offsetHeight;
    // Enough to show the section, but never pushing its own heading off the top
    // Room kept at the foot for what stays there (a page's scroll-padding-bottom)
    const kept = parseFloat(getComputedStyle(scroller).scrollPaddingBottom) || 0;
    const below = key.top - view.top + head + to - view.height + kept;
    const up = open ? Math.max(0, Math.min(below + 16, key.top - view.top - 64)) : 0;
    const start = scroller.scrollTop;
    el.style.height = `${from}px`;
    stop.current = play(t => {
      const p = glide(t / time.open[0]);
      tall.current = from + (to - from) * p;
      el.style.height = `${tall.current}px`;
      if (up) scroller.scrollTop = start + up * p;
      if (p < 1) return false;
      done();
      return true;
    });
    return () => stop.current();
  }, [open]);
  return (
    <div className="fold" ref={root}>
      <button
        type="button"
        className="fold-key"
        aria-expanded={open}
        onClick={() => {
          setThere(true);
          setOpen(v => !v);
        }}
      >
        <span>
          {title}
          {summary && !open && <small>{summary}</small>}
        </span>
        <i aria-hidden="true" />
      </button>
      {there && (
        <div className="fold-in" ref={box}>
          <div>{children}</div>
        </div>
      )}
    </div>
  );
}

// A title bar, as in the videos. One on a screen.
export function TitleBar({ children, ink = 'var(--fg)', on = 'var(--bg)' }) {
  return (
    <span className="bar" style={{ background: ink, color: on }}>
      <Set text={children} delay={time.appear[0]} />
    </span>
  );
}

// The phone's menu, over whatever box it is in. A title bar for each page. They open in the piece's inks, which then
// draw back to a strip at the edge (Aaron: filled, the colors "take it over fully"); under a finger the strip widens,
// and the one you pick crosses its bar and fills the screen, the page changes behind it (`onGo`), and it lifts away.
// Last comes the piece the colors are from, which opens in the studio.
// places: { id, name, note }[]
const HELD = 64; // the strip under a finger, in pixels. The others are in v2.css.
const STRIP = 20;
/** @param {{ open: boolean, places: any[], current: string, palette: string[], piece?: { seed: string, name: string, palette: string[] } | null, onGo: (id: string) => void, onClose: () => void }} props */
export function Menu({ open, places, current, palette, piece = null, onGo, onClose }) {
  const [shown, setShown] = useState(open);
  const [flood, setFlood] = useState(null);
  const [held, setHeld] = useState(null); // the bar under a finger
  const list = useRef(null);
  const sheet = useRef(null);
  const inks = useMemo(() => inksOf(palette), [palette]);
  useEffect(() => {
    if (open) {
      setShown(true);
      return undefined;
    }
    const t = setTimeout(
      () => setShown(false),
      calm()
        ? 0
        : time.glide[0] *
            1000 *
            (Number(document.documentElement.style.getPropertyValue('--k')) || 1)
    );
    return () => clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const key = e => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open, onClose]);
  useLayoutEffect(() => {
    if (!flood) return undefined;
    let on = true;
    const el = sheet.current;
    const ease = `cubic-bezier(${curve})`;
    (async () => {
      await animate(
        el,
        [
          {
            clipPath: `inset(${flood.top}px calc(100% - ${flood.from}px) ${flood.bottom}px 0px)`
          },
          { clipPath: `inset(${flood.top}px 0% ${flood.bottom}px 0px)`, offset: 0.35 },
          { clipPath: 'inset(0px 0% 0px 0px)' }
        ],
        time.open[0] * 1.4,
        ease
      ).finished;
      if (!on) return;
      onGo(flood.id);
      setShown(false);
      // The page behind gets a frame to be there
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (!on) return;
      await animate(
        el,
        [{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 100%)' }],
        time.open[0],
        ease
      ).finished;
      if (on) setFlood(null);
    })().catch(() => {});
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flood]);
  const pick = (e, id, ink, from) => {
    if (id === current) return onClose();
    const [r, o] = [e.currentTarget.getBoundingClientRect(), list.current.getBoundingClientRect()];
    return setFlood({ id, ink, from, top: r.top - o.top, bottom: o.bottom - r.bottom });
  };
  return (
    <>
      {shown && (
        <nav
          className="menu"
          aria-label="Menu"
          ref={list}
          onPointerUp={() => setHeld(null)}
          onPointerLeave={() => setHeld(null)}
          onPointerCancel={() => setHeld(null)}
          data-leaving={(!open && !flood) || undefined}
        >
          {places.map((p, i) => {
            const ink = inks[i % inks.length];
            return (
              <button
                type="button"
                key={p.id}
                aria-current={p.id === current ? 'page' : undefined}
                data-held={held === p.id || flood?.id === p.id || undefined}
                style={vars({ '--ink': ink, '--n': i })}
                onPointerDown={() => setHeld(p.id)}
                // Pressed with a key, its strip never widened
                onClick={e => pick(e, p.id, ink, e.detail ? HELD : STRIP)}
              >
                <i aria-hidden="true" />
                <Set text={p.name} delay={i * time.step[0] + time.appear[0]} />
                <span className="data">{p.id === current ? 'You’re here' : p.note}</span>
              </button>
            );
          })}
          {piece && (
            <button
              type="button"
              className="menu-piece"
              style={vars({ '--n': places.length })}
              onClick={e => pick(e, '/studio', inks[0], 0)}
            >
              <Emblem seed={piece.seed} palette={piece.palette} size={36} />
              <span>{piece.name}</span>
              {current !== '/studio' && <span className="data">Open in studio</span>}
            </button>
          )}
        </nav>
      )}
      {flood && <div className="menu-flood" ref={sheet} style={vars({ '--ink': flood.ink })} />}
    </>
  );
}

// Something in a column that is only there sometimes: it opens and closes by growing, and what is under it glides.
// Wrap what is shown or not in this. What it held is kept until it has closed. With `follow` the page glides along,
// as it does for a Fold: up to show what opened, and back to the row above it, which opened it, once it shuts.
export function Grow({ children, follow = false }) {
  const on = !!children;
  const held = useRef(null);
  if (on) held.current = children;
  const box = useRef(null);
  const run = useRef(null);
  const was = useRef(on);
  const stop = useRef(() => {});
  const [shut, setShut] = useState(!on);
  useLayoutEffect(() => {
    const el = box.current;
    if (was.current === on || !el) return;
    was.current = on;
    if (on) setShut(false);
    // Turned round on the way: from where it is
    const now = getComputedStyle(el);
    const from = run.current ? [now.height, now.marginBottom] : null;
    run.current?.cancel();
    // The space a grid keeps before it comes and goes with it
    const gap = -parseFloat(getComputedStyle(el.parentElement).rowGap) || 0;
    const closed = ['0px', `${gap}px`];
    const open = [`${el.offsetHeight}px`, '0px'];
    const frame = (/** @type {string[]} */ [height, marginBottom]) => ({ height, marginBottom });
    stop.current();
    if (follow) {
      const page = document.scrollingElement;
      const key = el.previousElementSibling.getBoundingClientRect();
      // Room kept for the header, and at the foot for what stays there
      const kept = getComputedStyle(page);
      const top = key.top - (parseFloat(kept.scrollPaddingTop) || 0);
      const below =
        key.bottom + el.offsetHeight + (parseFloat(kept.scrollPaddingBottom) || 0) - innerHeight;
      const by = on ? Math.max(0, Math.min(below, top)) : Math.min(0, top);
      const start = page.scrollTop;
      if (by)
        stop.current = play(t => {
          const p = calm() ? 1 : glide(t / time.open[0]);
          page.scrollTop = start + by * p;
          return p >= 1;
        });
    }
    el.style.overflow = 'hidden';
    const a = animate(
      el,
      [frame(from ?? (on ? closed : open)), frame(on ? open : closed)],
      time.open[0],
      `cubic-bezier(${curve})`
    );
    run.current = a;
    a.onfinish = () => {
      run.current = null;
      if (!on) return setShut(true);
      el.style.overflow = '';
      return a.cancel();
    };
  }, [on, follow]);
  useEffect(() => () => stop.current(), []);
  if (!on && shut) return null;
  return (
    <div className="grow" ref={box} inert={!on}>
      {held.current}
    </div>
  );
}

// Pictures in a row or a grid that change places glide to them. Give it the box, and what tells the order (null: they
// don't). Only a new order of the same pictures glides: filtering a page is instant.
export function useGlides(box, order) {
  const at = useRef(new Map());
  const was = useRef(order);
  useLayoutEffect(() => {
    const now = new Map();
    const moved = order !== null && was.current !== null && was.current !== order;
    was.current = order;
    for (const el of (order !== null && box.current?.children) || []) {
      const [x, y] = [el.offsetLeft, el.offsetTop];
      now.set(el, [x, y]);
      const old = at.current.get(el);
      if (!moved || !old || calm() || (old[0] === x && old[1] === y)) continue;
      animate(
        el,
        [{ translate: `${old[0] - x}px ${old[1] - y}px` }, { translate: '0 0' }],
        time.open[0],
        `cubic-bezier(${curve})`,
        'none'
      );
    }
    at.current = now;
  });
}

// The small black boxes of words: each opens out of a line and closes back into one, wherever it is (Shuffle's were
// first). Wrap what is shown or not in this, and give the box itself the class `shutter`. What it held is kept until
// it has closed.
/** @param {{ children?: any }} props */
export function Shutter({ children }) {
  const on = !!children;
  const held = useRef(null);
  if (on) held.current = children;
  const [shut, setShut] = useState(true);
  useEffect(() => {
    if (on) return setShut(false);
    const t = setTimeout(() => setShut(true), calm() ? 0 : time.glide[0] * 1000 * tempo());
    return () => clearTimeout(t);
  }, [on]);
  if (!on && shut) return null;
  return (
    <span className="shutter-of" data-out={!on || undefined}>
      {held.current}
    </span>
  );
}

// A line that says what was just done, with one thing to do about it: take it back (in place of asking first),
// or carry on from it. Give each its own `key`, and put it in a Shutter.
/** @param {{ children: any, action?: string, onAction?: (() => void) | null, onDone: () => void }} props */
export function Note({ children, action = 'Undo', onAction = null, onDone }) {
  const end = useRef(onDone);
  end.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => end.current(), time.stay[0] * 1000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="note shutter" role="status">
      <span>{children}</span>
      {onAction && (
        <Button kind="link" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

// A picture being made: squares in the new piece's colors come and go on it, each by itself, for as long as it
// takes, and the picture then lands in squares of its own. There is no run to finish, so a short wait and a long
// one look alike. `mask` keeps them to part of the picture (a product's fabric).
/** @param {{ on: boolean, palette: string[], mask?: string | null }} props */
export function Making({ on, palette, mask = null }) {
  const canvas = useRef(null);
  const live = useRef({ on, palette });
  live.current = { on, palette };
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (on && !calm()) setUp(true);
  }, [on]);
  useEffect(() => {
    if (!up || !canvas.current) return undefined;
    const c = canvas.current;
    // One pixel a square, enlarged by the browser
    const box = c.getBoundingClientRect();
    const rows = 18;
    const cols = Math.max(4, Math.round((rows * box.width) / (box.height || 1)));
    [c.width, c.height] = [cols, rows];
    const g = c.getContext('2d');
    const cells = Array.from({ length: rows * cols }, () => ({ at: Math.random() * 1.2, ink: '' }));
    const [fade, stay] = [time.block[0], time.blocks[0]];
    return play(t => {
      const { on: going, palette: inks } = live.current;
      g.clearRect(0, 0, cols, rows);
      let lit = 0;
      cells.forEach((cell, i) => {
        const s = t - cell.at;
        if (s < 0) return;
        if (s > stay || !cell.ink) {
          // Dark between times, and for good once the picture is there
          cell.at = t + (cell.ink ? 0.4 + Math.random() * 1.4 : 0);
          cell.ink = going && !cell.ink ? inks[(Math.random() * inks.length) | 0] : '';
          return;
        }
        lit++;
        g.globalAlpha = clamp01(Math.min(s, stay - s) / fade);
        g.fillStyle = cell.ink;
        g.fillRect(i % cols, (i / cols) | 0, 1, 1);
      });
      if (going || lit) return false;
      setUp(false);
      return true;
    });
  }, [up]);
  if (!up || calm()) return null;
  return (
    <canvas
      ref={canvas}
      className="making"
      style={mask ? vars({ '--mask': `url(${mask})` }) : undefined}
      data-masked={mask ? '' : undefined}
      aria-hidden="true"
    />
  );
}

/* ---------- the artwork's own data ---------- */

export const Marks = ({ open = false }) => (
  <span className="marks" data-open={open || undefined} aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </span>
);

// One color where a piece's colors are shown. A new one rises over the old, like ink filling a well; `empty`
// (its line work is still being plotted) lets it drain. `n`: its place among those changing together.
export function Ink({ color: c, empty = false, n = 0 }) {
  const live = useRef({ now: null, was: null, dry: true }).current;
  if (empty) live.dry = true;
  if (live.now !== c) {
    live.was = live.dry ? null : live.now;
    live.now = c;
  }
  if (!empty) live.dry = false;
  return (
    <span className="ink" data-empty={empty || undefined} aria-hidden="true">
      {live.was && <i style={{ background: live.was }} />}
      <i key={c} className="ink-new" style={vars({ background: c, '--n': n })} />
    </span>
  );
}
// Which of a set of colors just changed, in order: several go one after another, and one alone goes at once
export function useTurns(list) {
  const live = useRef({ key: '', list: [], turns: [] }).current;
  const key = list.join();
  if (live.key !== key) {
    let n = 0;
    live.turns = list.map((c, i) => (c === live.list[i] ? 0 : n++));
    Object.assign(live, { key, list });
  }
  return live.turns;
}

// Each color as wide as its share of the picture (or equal, until that is measured)
export const Shares = ({ palette, shares = null, empty = false }) => {
  const turns = useTurns(palette);
  return (
    <div className="shares" aria-hidden="true">
      {palette.map((c, i) => (
        <i key={i} style={{ flexGrow: Math.max(0.02, shares?.[i] ?? 1) }}>
          <Ink color={c} empty={empty} n={turns[i]} />
        </i>
      ))}
    </div>
  );
};

// A piece's own emblem: its seed's bits fill one sixth of a hexagon, turned round it. The logo is a faceted
// hexagon, so every piece's mark is of the same family.
export const Emblem = React.memo(function Emblem({ seed, palette, size = 32 }) {
  const cells = useMemo(() => {
    let h = 2166136261;
    const next = () => {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      return (h >>> 0) / 4294967296;
    };
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const ROWS = 3;
    const at = (r, i) => [(r - i + i * 0.5) / ROWS, (i * Math.sqrt(3)) / 2 / ROWS];
    const wedge = [];
    for (let r = 0; r < ROWS; r++) {
      const picks = [];
      for (let k = 0; k <= r; k++)
        picks.push(next() < 0.72 ? Math.floor(next() * palette.length) : -1);
      for (let k = 0; k < 2 * r + 1; k++) {
        const i = k >> 1;
        const tri =
          k % 2
            ? [at(r, i), at(r + 1, i + 1), at(r, i + 1)]
            : [at(r, i), at(r + 1, i), at(r + 1, i + 1)];
        wedge.push({ tri, c: picks[Math.min(k, 2 * r - k)] });
      }
    }
    return Array.from({ length: 6 }, (_, t) => (t * Math.PI) / 3 + Math.PI / 6).flatMap(a =>
      wedge
        .filter(w => w.c >= 0)
        .map(({ tri, c }) => ({
          c,
          d: tri
            .map(
              ([x, y]) =>
                `${(x * Math.cos(a) - y * Math.sin(a)).toFixed(3)},${(x * Math.sin(a) + y * Math.cos(a)).toFixed(3)}`
            )
            .join(' ')
        }))
    );
  }, [seed, palette.length]);
  return (
    <svg className="emblem" width={size} height={size} viewBox="-1 -1 2 2" aria-hidden="true">
      {cells.map((c, i) => (
        <polygon
          key={i}
          points={c.d}
          fill={palette[c.c]}
          stroke={palette[c.c]}
          strokeWidth="0.012"
        />
      ))}
    </svg>
  );
});
