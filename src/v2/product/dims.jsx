// A size's measurements, drawn over the front photo where they are taken. `at` is where each one lies on that
// photo, in percent of it: its start, then how long it runs.
import React from 'react';
import { Set } from '../motion';
import { time } from '../tokens';
import { said } from './sizes';

const DIMS = {
  257: [
    { letter: 'A', along: 'x', at: [23.6, 41, 52.7] },
    { letter: 'B', along: 'y', at: [79, 7.8, 83] }
  ],
  388: [
    { letter: 'A', along: 'x', at: [27, 48, 47] },
    { letter: 'B', along: 'y', at: [64, 28.5, 67.5] }
  ],
  654: [
    { letter: 'B', along: 'y', at: [50, 32.5, 30.5] },
    { letter: 'C', along: 'y', at: [50, 63.5, 18.5] }
  ],
  693: [
    { letter: 'A', along: 'x', at: [26.5, 19, 46] },
    { letter: 'B', along: 'y', at: [49.3, 20, 45.5] },
    { letter: 'C', along: 'y', at: [49.3, 66.5, 19] }
  ]
};

export function Dims({ id, guide, size }) {
  const list = DIMS[id];
  const table = (guide || []).find(t => !t.body);
  if (!list || !table) return null;
  return (
    <div className="dims data" aria-hidden="true">
      {list.map(({ letter, along, at: [x, y, len] }, i) => {
        const values = table.columns.find(c => c.letter === letter)?.at[size];
        if (!values) return null;
        return (
          <span
            key={letter}
            className={`dim-line ${along}`}
            style={{ left: `${x}%`, top: `${y}%`, [along === 'x' ? 'width' : 'height']: `${len}%` }}
          >
            <b>
              <Set text={`${said(values)} in`} delay={time.press[0] + i * time.appear[0]} />
            </b>
          </span>
        );
      })}
    </div>
  );
}
