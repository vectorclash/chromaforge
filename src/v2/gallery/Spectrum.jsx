// The gallery as one color bar: a stripe for every piece, in order of hue, its strongest color above and all of
// its colors below. Dragged, it names the piece under the finger; let go, the page brings the nearest forward.
import React, { useLayoutEffect, useRef, useState } from 'react';
import SettingsRange from '../../components/ui/SettingsRange';
import { calm, play } from '../motion';
import { glide, time } from '../tokens';
import { Shutter } from '../parts';

// Its stripes rise from the first hue to the last, once in a visit: after that it is just there
let grown = false;

/** @param {{ pieces: any[], picked: number | null, over: number | null, onPick: (i: number) => void }} props */
export default function Spectrum({ pieces, picked, over, onPick }) {
  const canvas = useRef(null);
  const [at, setAt] = useState(null); // the stripe under the finger while it is dragged
  const n = pieces.length;
  const shown = at ?? over ?? picked;
  const risen = useRef(0); // seconds into its one rise, kept when the pieces change on the way
  useLayoutEffect(() => {
    const c = canvas.current;
    const secs = 2 * time.blocks[0];
    let now = grown || calm() ? Infinity : risen.current;
    const from = now;
    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const [w, h] = [Math.round(c.clientWidth * dpr), Math.round(c.clientHeight * dpr)];
      if (!w || !h) return;
      [c.width, c.height] = [w, h];
      const g = c.getContext('2d');
      const top = Math.round(h * 0.6);
      pieces.forEach((p, i) => {
        const [x, end] = [Math.round((i * w) / n), Math.round(((i + 1) * w) / n)];
        const up = Math.round(h * (1 - glide((now - (secs * i) / n) / time.open[0])));
        if (up >= h) return;
        g.save();
        g.beginPath();
        g.rect(x, up, end - x, h - up);
        g.clip();
        g.translate(0, up);
        g.fillStyle = p.main;
        g.fillRect(x, 0, end - x, top);
        p.palette.forEach((color, k) => {
          const y = top + Math.round((k * (h - top)) / p.palette.length);
          g.fillStyle = color;
          g.fillRect(x, y, end - x, h - y);
        });
        g.restore();
      });
    };
    draw();
    const stop =
      now === Infinity
        ? () => {}
        : play(t => {
            now = risen.current = from + t;
            draw();
            if (now < secs + time.open[0]) return false;
            now = Infinity;
            grown = true;
            draw();
            return true;
          });
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => {
      stop();
      ro.disconnect();
    };
  }, [pieces, n]);
  const p = shown === null ? null : pieces[shown];
  const x = p ? ((shown + 0.5) / n) * 100 : 0;
  return (
    <div className="spectrum">
      <canvas ref={canvas} aria-hidden="true" />
      <SettingsRange
        aria-label="Find artwork by color"
        aria-valuetext={p ? `${p.name}, ${p.main}` : 'No color picked'}
        min={0}
        max={n - 1}
        step={1}
        value={at ?? picked ?? Math.floor(n / 2)}
        onDrag={setAt}
        onCommit={i => {
          setAt(null);
          onPick(i);
        }}
      />
      <Shutter>
        {p && (
          <div className="spec-mark" style={{ left: `${x}%` }} aria-hidden="true">
            <span className="data shutter" style={{ translate: `-${x}%` }}>
              <i style={{ background: p.main }} />
              {p.name}
            </span>
          </div>
        )}
      </Shutter>
    </div>
  );
}
