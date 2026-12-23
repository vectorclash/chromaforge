// What the buying column turns into for a moment: a wall to pick artwork from, or the size guide. The photo stays
// beside it, wearing whatever is picked.
import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useStudio } from '../../context/StudioContext';
import { getThumbnailUrl, listMyDesigns, listPublicDesigns } from '../../lib/designs';
import { humanError } from '../../lib/errorMessage';
import { designFromRow } from '../../lib/linkedDesign';
import { isSameDesign } from '../../render/designSettings';
import { Button, Choice, Fold, Tabs } from '../parts';
import { Contact } from '../studio/panels';
import { giveTitle, nameOf } from '../studio/pictures';
import { build } from '../studio/usePiece';
import { said } from './sizes';

const PAGE = 24;

export function Sheet({ title, onClose, children }) {
  return (
    <section className="sheet" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <Button kind="link" onClick={onClose}>
          Done
        </Button>
      </header>
      {children}
    </section>
  );
}

function Wall({ mine, design, onPick }) {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  // 'loading', 'more', 'end' or a sentence about what went wrong
  const [state, setState] = useState('loading');
  const load = async after => {
    setState('loading');
    try {
      const ask = { limit: PAGE, before: after, kind: 'image' };
      const got =
        (await (mine
          ? listMyDesigns(ask)
          : listPublicDesigns({ ...ask, excludeUserId: user?.id ?? null }))) ?? [];
      setRows(r => (after ? [...r, ...got] : got));
      setState(got.length === PAGE ? 'more' : 'end');
    } catch (e) {
      setState(humanError(e, 'We couldn’t load these. Try again.'));
    }
  };
  useEffect(() => {
    load(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine]);
  const last = rows[rows.length - 1]?.created_at ?? null;
  return (
    <>
      <div className="wall">
        {rows.map(row => {
          giveTitle(row.data.seed, row.title);
          return (
            <button
              type="button"
              className="pic"
              key={row.id}
              aria-pressed={isSameDesign(row.data, design)}
              aria-label={nameOf(row.data.seed)}
              onClick={() => onPick({ row })}
            >
              <img src={getThumbnailUrl(row.user_id, row.id)} alt="" loading="lazy" />
            </button>
          );
        })}
      </div>
      {state === 'end' && !rows.length && (
        <p className="dim">Nothing saved yet. Pieces you save show up here.</p>
      )}
      {state === 'loading' && <p className="dim">Loading</p>}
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
export function ArtworkSheet({ title, design, onPick, onClose }) {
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
            recall: e =>
              onPick({ design: build(e.design.seed, e.design.colors, e.design.settings) })
          }}
        />
      ) : (
        <Wall key={tab} mine={tab === 'mine'} design={design} onPick={pick} />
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
