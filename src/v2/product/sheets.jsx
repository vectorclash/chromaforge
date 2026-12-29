// What opens in the buying column, under the row that asked for it: a wall to pick artwork from, or the size guide.
// The product wears whatever is picked, and nothing else on the page goes away.
import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useStudio } from '../../context/StudioContext';
import { listMyDesigns, listPublicDesigns } from '../../lib/designs';
import { humanError } from '../../lib/errorMessage';
import { designFromRow } from '../../lib/linkedDesign';
import { isSameDesign } from '../../render/designSettings';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { Button, Choice, Fold, Making, Tabs } from '../parts';
import { Contact } from '../studio/panels';
import { giveTitle, nameOf } from '../studio/pictures';
import { build, toHex } from '../studio/usePiece';
import SavedPic from '../SavedPic';
import { said } from './sizes';

// The first of them, asked for before anyone presses, so there is something to open on. Shown at once, and brought
// up to date each time.
const firsts = new Map();
const ask = (mine, me, before) => {
  const which = { limit: PAGE, before, kind: 'image' };
  return mine ? listMyDesigns(which) : listPublicDesigns({ ...which, excludeUserId: me });
};
const nameFor = (mine, me) => `${mine ? 'mine' : 'all'} ${me}`;
export function readyWall(me) {
  for (const mine of me ? [true, false] : [false]) {
    const key = nameFor(mine, me);
    if (firsts.has(key)) continue;
    firsts.set(key, []);
    ask(mine, me, null).then(
      rows => firsts.set(key, rows ?? []),
      () => firsts.delete(key)
    );
  }
}

const PAGE = 12; // three rows: sizes and the rest are right below

function Sheet({ title, onClose, more = null, children }) {
  return (
    <section className="sheet" aria-label={title}>
      {children}
      <footer>
        {more}
        <Button kind="link" onClick={onClose}>
          Done
        </Button>
      </footer>
    </section>
  );
}

function Wall({ mine, design, palette, onPick }) {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const key = nameFor(mine, me);
  const [rows, setRows] = useState(() => firsts.get(key) ?? []);
  // 'loading', 'more', 'end' or a sentence about what went wrong
  const [state, setState] = useState(
    !rows.length ? 'loading' : rows.length === PAGE ? 'more' : 'end'
  );
  const load = async after => {
    // Bringing what is already shown up to date is not worth a word
    const quiet = !after && rows.length > 0;
    if (!quiet) setState('loading');
    try {
      const got = (await ask(mine, me, after)) ?? [];
      if (!after) firsts.set(key, got);
      // More may have been asked for while the first were brought up to date
      setRows(r => (after ? [...r, ...got] : r.length > PAGE ? r : got));
      if (!quiet) setState(got.length === PAGE ? 'more' : 'end');
    } catch (e) {
      if (!quiet) setState(humanError(e, 'We couldn’t load these. Try again.'));
    }
  };
  useEffect(() => {
    load(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine]);
  const last = rows[rows.length - 1]?.created_at ?? null;
  return (
    <>
      <div className="wall" aria-busy={state === 'loading'}>
        {rows.map((row, i) => {
          giveTitle(row.data.seed, row.title);
          return (
            <button
              type="button"

              key={row.id}
              aria-pressed={isSameDesign(row.data, design)}
              aria-label={nameOf(row.data.seed)}
              onClick={() => onPick({ row })}
            >
              <SavedPic
                row={row}
                palette={resolveDesignPalette(row.data).map(toHex)}
                nth={i % PAGE}
              />
            </button>
          );
        })}
        {/* the room they will take, so nothing below moves when they come */}
        {state === 'loading' &&
          !rows.length &&
          Array.from({ length: PAGE }, (_, i) => <i key={i} />)}
        <Making on={state === 'loading' && !rows.length} palette={palette} />
      </div>
      {state === 'end' && !rows.length && (
        <p className="dim">Nothing saved yet. Pieces you save show up here.</p>
      )}
      {state === 'loading' && rows.length > 0 && <p className="dim">Loading</p>}
      {state === 'more' && <Button onClick={() => load(last)}>Show more</Button>}
      {!['loading', 'more', 'end'].includes(state) && (
        <p>
          {state}{' '}
          <Button kind="link" onClick={() => load(last)}>
            Try again
          </Button>
        </p>
      )}
    </>
  );
}

/** `onPick` gets { design, row? }: a whole design, and the gallery row it came from */
export function ArtworkSheet({ title, design, palette, onPick, onClose }) {
  const { user } = useAuth();
  const { renderDesignBlob, recentDesigns } = useStudio();
  const [tab, setTab] = useState(recentDesigns.length > 1 ? 'recent' : user ? 'mine' : 'all');
  const tabs = [['recent', 'Recent'], ...(user ? [['mine', 'Yours']] : []), ['all', 'Everyone’s']];
  const pick = ({ row }) => {
    const got = designFromRow(row);
    if (got) onPick({ design: got.design, row });
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <Tabs label="Where from" tabs={tabs} value={tab} onPick={setTab} />
      {tab === 'recent' ? (
        <Contact
          s={{
            renderDesignBlob,
            design,
            bars: true,
            recall: e =>
              onPick({ design: build(e.design.seed, e.design.colors, e.design.settings) })
          }}
        />
      ) : (
        <Wall key={tab} mine={tab === 'mine'} design={design} palette={palette} onPick={pick} />
      )}
    </Sheet>
  );
}

function Table({ table, metric, sizes, size, words, onPick }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Size</th>
          {table.columns.map(c => (
            <th scope="col" key={c.letter}>
              {c.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sizes.map(z => (
          <tr key={z} data-on={z === size || undefined}>
            <th scope="row">
              <button type="button" aria-pressed={z === size} onClick={() => onPick(z)}>
                {words(z)}
              </button>
            </th>
            {table.columns.map(c => (
              <td className="data" key={c.letter}>
                {c.at[z] ? said(c.at[z], metric) : '–'}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SizeSheet({ guide, sizes, size, words, onPick, onClose }) {
  const [unit, setUnit] = useState('in');
  return (
    <Sheet title="Size guide" onClose={onClose}>
      <Choice
        label="Units"
        value={unit}
        options={[
          ['in', 'Inches'],
          ['cm', 'Centimeters']
        ]}
        onPick={setUnit}
      />
      {guide.map(t => (
        <div className="guide-part" key={String(t.body)}>
          <h3>{t.body ? 'Your body' : 'The product'}</h3>
          <Table
            table={t}
            metric={unit === 'cm'}
            sizes={sizes}
            size={size}
            words={words}
            onPick={onPick}
          />
          <Fold title="How this is measured">
            {t.image && <img src={t.image} alt="" loading="lazy" />}
            {[t.about, t.text]
              .filter(Boolean)
              .join('\n')
              .split('\n')
              .map((line, i) => (
                <p key={i}>{line}</p>
              ))}
          </Fold>
        </div>
      ))}
    </Sheet>
  );
}
