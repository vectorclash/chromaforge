// What you have made, first on your page: all of it as one color bar, a few facts it adds up to, and the latest.
// Before there is any, the piece you are on, which could be the first.
import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import tinycolor from 'tinycolor2';
import { useStudio } from '../../context/StudioContext';
import { humanError } from '../../lib/errorMessage';
import { track } from '../../lib/track';
import PiecePic from '../PiecePic';
import Spectrum from '../gallery/Spectrum';
import Tile, { savedOn } from '../gallery/Tile';
import { nearest } from '../gallery/pieces';
import { Set } from '../motion';
import { Button, Marks, Shares } from '../parts';

const HUES = [
  [14, 'Red'],
  [42, 'Orange'],
  [66, 'Yellow'],
  [92, 'Lime'],
  [156, 'Green'],
  [186, 'Teal'],
  [204, 'Cyan'],
  [252, 'Blue'],
  [286, 'Violet'],
  [326, 'Magenta'],
  [346, 'Pink'],
  [361, 'Red']
];
const STYLES = { lattice: 'Lattice', mosaic: 'Mosaic', flower: 'Flower', golden: 'Golden' };

// The commonest thing `of` says about the pieces, with the pieces it is said of
function most(pieces, of) {
  const groups = new Map();
  for (const p of pieces) {
    const k = of(p);
    if (k) groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length)[0] ?? [null, []];
}

function Facts({ pieces }) {
  const facts = useMemo(() => {
    if (!pieces) return null;
    const likes = pieces.reduce((n, p) => n + (p.row.likes_count || 0), 0);
    const [hue, those] = most(pieces, p => HUES.find(([to]) => p.hue < to)[1]);
    // Its commonest shade among them
    const [shade] = most(those, p => tinycolor(p.main).toHexString());
    const [style] = most(pieces, p => p.style);
    return [
      [String(pieces.length), pieces.length === 1 ? 'piece saved' : 'pieces saved'],
      [String(likes), likes === 1 ? 'like' : 'likes'],
      [hue, 'your most used color', shade],
      [STYLES[style] ?? 'None', 'your most used shapes']
    ];
  }, [pieces]);
  return (
    <div className="facts-row">
      {(facts ?? Array.from({ length: 4 }, () => [' ', ' '])).map(([value, what, shade], i) => (
        <div key={i}>
          <strong>
            {shade && <i style={{ background: shade }} />}
            <Set text={value} />
          </strong>
          <span className="dim">{what}</span>
        </div>
      ))}
    </div>
  );
}

function First({ worn, onSaved, onSaid }) {
  const { saveCurrentDesign } = useStudio();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    track('save_click', { surface: 'account' });
    try {
      await saveCurrentDesign('image', worn.design, worn.name);
      onSaid('Saved, and in the public gallery.');
      onSaved();
    } catch (err) {
      onSaid(humanError(err, 'We couldn’t save this piece. Try again.'));
      setBusy(false);
    }
  };
  return (
    <div className="first">
      <div>
        <Marks />
        <PiecePic design={worn.design} palette={worn.palette} label={worn.name} />
        <Shares palette={worn.palette} />
      </div>
      <div>
        <h3>Nothing saved yet</h3>
        <p>{worn.name} could be your first. Everything you save turns up here, in its colors.</p>
        <Button kind="main" onClick={save} disabled={busy}>
          <Set text={busy ? 'Saving' : 'Save it'} />
        </Button>
        <Link to="/">Or make another</Link>
      </div>
    </div>
  );
}

/** @param {{ pieces: any[] | null, worn: any, onSaved: () => void, onSaid: (text: string) => void }} props */
export default function Work({ pieces, worn, onSaved, onSaid }) {
  const navigate = useNavigate();
  const [want, setWant] = useState(null);
  const [over, setOver] = useState(null);
  const bar = useMemo(() => [...(pieces ?? [])].sort((a, b) => a.hue - b.hue), [pieces]);
  const list = useMemo(
    () => (want ? nearest(pieces, want) : (pieces ?? [])).slice(0, 5),
    [pieces, want]
  );
  const at = p => (p ? bar.findIndex(q => q.id === p.id) : -1);
  // Opened in the gallery, among the rest of yours; closing it comes back here
  const open = p => navigate(`/gallery?show=mine&piece=${p.id}`, { state: { over: '/account' } });
  return (
    <section className="work" aria-busy={!pieces}>
      <h2>Your work</h2>
      {pieces && !pieces.length ? (
        <First worn={worn} onSaved={onSaved} onSaid={onSaid} />
      ) : (
        <>
          {/* One piece is not a bar to look along */}
          {(!pieces || bar.length > 1) && (
            <div className="spec-hold" data-empty={!pieces || undefined}>
              {pieces && (
                <Spectrum
                  pieces={bar}
                  picked={want ? at(want) : null}
                  over={over ? at(over) : null}
                  onPick={i => setWant(bar[i])}
                />
              )}
            </div>
          )}
          <Facts pieces={pieces} />
          <div className="work-head">
            <h3>{want ? `Nearest to ${want.name}` : 'Latest'}</h3>
            {want && (
              <Button kind="link" onClick={() => setWant(null)}>
                Back to the latest
              </Button>
            )}
            <Link to="/gallery?show=mine">See all of yours</Link>
          </div>
          <ul className="pieces">
            {(pieces ? list : Array.from({ length: 5 }, () => null)).map((p, i) => (
              <li key={p?.id ?? i}>
                {p ? (
                  <Tile piece={p} onOpen={() => open(p)} onOver={on => setOver(on ? p : null)}>
                    {savedOn(p.row)}
                  </Tile>
                ) : (
                  <>
                    <span className="pic" />
                    <span className="blank-lines" />
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
