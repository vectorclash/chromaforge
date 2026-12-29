// What opens in the buying column, under the row that asked for it: a wall to pick artwork from, or the size guide.
// The product wears whatever is picked, and nothing else on the page goes away.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useStudio } from '../../context/StudioContext';
import { listMyDesigns } from '../../lib/designs';
import { humanError } from '../../lib/errorMessage';
import { designFromRow } from '../../lib/linkedDesign';
import { isSameDesign } from '../../render/designSettings';
import Spectrum from '../gallery/Spectrum';
import { last, load, nearest, read } from '../gallery/pieces';
import { Button, Choice, Fold, Making, Tabs } from '../parts';
import { Contact } from '../studio/panels';
import { build } from '../studio/usePiece';
import SavedPic from '../SavedPic';
import { said } from './sizes';
import { useSwipe } from './swipe';

// Three rows, and never more: sizes and the rest are right below. All of the pieces are read at once, as the gallery
// does (they are small), so a page or a color is there as soon as it is asked for.
const PAGE = 12;
const yours = new Map(); // person -> their pieces, as last read
const readYours = me =>
  listMyDesigns({ kind: 'image' })
    .then(read)
    .then(list => {
      yours.set(me, list);
      return list;
    });

/** Before anyone presses, so there is something to open on */
export function readyWall(me) {
  if (!last()) load().catch(() => {});
  if (me && !yours.has(me)) readYours(me).catch(() => {});
}

function Sheet({ title, onClose, children }) {
  return (
    <section className="sheet" aria-label={title}>
      {children}
      <footer>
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
  const [all, setAll] = useState(() => (mine ? yours.get(me) : last()) ?? null);
  const [failed, setFailed] = useState('');
  const fetchAll = () => {
    setFailed('');
    // What was read before is shown meanwhile, and stays if this fails
    (mine ? readYours(me) : load()).then(setAll, e =>
      setFailed(all ? '' : humanError(e, 'We couldn’t load these. Try again.'))
    );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fetchAll, []);

  const some = useMemo(
    () => all?.filter(p => p.row.kind === 'image' && (mine || p.row.user_id !== me)) ?? [],
    [all, mine, me]
  );
  const bar = useMemo(() => [...some].sort((a, b) => a.hue - b.hue), [some]);
  const [want, setWant] = useState(null); // the piece whose color was picked
  const picked = want ? bar.findIndex(p => p.id === want.id) : -1;
  const list = useMemo(
    () => (picked >= 0 ? nearest(some, bar[picked]) : some),
    [some, bar, picked]
  );
  const [at, setAt] = useState(0);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const page = Math.min(at, pages - 1);
  // Round from the last to the first, so the oldest are one press away
  const turn = by => setAt((page + by + pages) % pages);
  const here = list.slice(page * PAGE, (page + 1) * PAGE);
  // The last page keeps the height of the others, and so does the wait for the first
  const many = !all || pages > 1;
  const spare = many ? PAGE - here.length : 0;
  const wall = useRef(null);
  useSwipe(wall, by => pages > 1 && turn(by));

  return (
    <div className="wall-of">
      {failed && (
        <p>
          {failed}{' '}
          <Button kind="link" onClick={fetchAll}>
            Try again
          </Button>
        </p>
      )}
      {all && !some.length && (
        <p className="dim">Nothing saved yet. Pieces you save show up here.</p>
      )}
      {many && !failed && (
        <div className="wall-bar">
          {all && (
            <Spectrum
              pieces={bar}
              picked={picked >= 0 ? picked : null}
              over={null}
              onPick={i => {
                setWant(bar[i]);
                setAt(0);
              }}
            />
          )}
        </div>
      )}
      {/* above the pictures, where a phone's Buy bar can't cover it */}
      {many && !failed && (
        <div className="pager" role="group" aria-label="Pages" inert={!all}>
          <button type="button" aria-label="The page before" onClick={() => turn(-1)}>
            ←
          </button>
          <button type="button" aria-label="The next page" onClick={() => turn(1)}>
            →
          </button>
          <span className="data" role="status">
            {all ? `${page + 1} / ${pages}` : ''}
          </span>
          {picked >= 0 && (
            <Button
              kind="link"
              onClick={() => {
                setWant(null);
                setAt(0);
              }}
            >
              Newest first
            </Button>
          )}
        </div>
      )}
      <div className="wall" aria-busy={!all} ref={wall} hidden={!!failed}>
        {here.map((p, i) => (
          <button
            type="button"
            key={p.id}
            aria-pressed={isSameDesign(p.data, design)}
            aria-label={p.name}
            onClick={() => onPick({ row: p.row })}
          >
            <SavedPic row={p.row} palette={p.palette} nth={i} />
          </button>
        ))}
        {Array.from({ length: spare }, (_, i) => (
          <i key={i} />
        ))}
        <Making on={!all && !failed} palette={palette} />
      </div>
    </div>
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
