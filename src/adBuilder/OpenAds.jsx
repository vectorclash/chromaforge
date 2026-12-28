import React, { useEffect, useState } from 'react';
import { adCoverUrl, deleteAd, listSavedAds, restoreAd } from './devApi';
import { dropDraft, otherDrafts } from './drafts';
import { slotPhotos } from './ProductSlot';
import { Button, Dialog } from './ui';

const KINDS = { reel: 'Reel', feed: 'Feed post', flight: 'Flight', explain: 'Explainer' };
const day = t =>
  new Date(t).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' })
  });

function Tile({ picture, name, line, posted = false, onOpen, children }) {
  return (
    <li>
      <button type="button" className="ad-tile" onClick={onOpen} title={`Open ${name}`}>
        <span className="ad-tile-picture">
          {picture && <img src={picture} alt="" loading="lazy" />}
          {posted && <b>Posted</b>}
        </span>
        <strong>{name}</strong>
        <span className="text-(--dim)">{line}</span>
      </button>
      <div className="ad-tile-do">{children}</div>
    </li>
  );
}

// Every saved ad as its cover, the last saved first, after any work put away without saving.
export default function OpenAds({
  current,
  onOpen,
  onCopy,
  onDraft,
  onDeleted,
  onRestored,
  onClose
}) {
  const [ads, setAds] = useState(null);
  const [drafts, setDrafts] = useState([]);
  const [find, setFind] = useState('');
  const [gone, setGone] = useState(null); // the ad deleted last, for its Undo: { id, name }
  const [error, setError] = useState(null);

  const load = () =>
    Promise.all([listSavedAds(), otherDrafts()])
      .then(([a, d]) => {
        setAds(a);
        setDrafts(d);
      })
      .catch(e => setError(`The saved ads couldn’t be read: ${e.message}`));
  useEffect(() => void load(), []);

  const act = async (what, fn) => {
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(`${what}: ${e.message}`);
    }
  };
  const remove = name =>
    act(`${name} couldn’t be deleted`, async () => {
      const id = await deleteAd(name);
      setGone({ id, name });
      onDeleted(name);
    });
  const bringBack = () =>
    act(`${gone.name} couldn’t be brought back`, async () => {
      await restoreAd(gone.id);
      onRestored(gone.name);
      setGone(null);
    });

  // Work on a saved ad shows that ad's cover; work never saved, its first photo
  const pictureOf = d => {
    const saved = ads?.find(a => a.name === d.slug);
    if (saved?.cover) return adCoverUrl(saved.name, saved.cover);
    return (d.ad.slots ?? []).flatMap(slotPhotos).find(p => p.url)?.url;
  };

  const wanted = find.trim().toLowerCase().replace(/\s+/g, '-');
  const shown = (ads ?? []).filter(a => a.name.includes(wanted));
  return (
    <Dialog label="Saved ads" className="ad-open" onClose={onClose}>
      <header>
        <h2>Saved ads</h2>
        <input
          value={find}
          onChange={e => setFind(e.target.value)}
          placeholder="Find by name"
          aria-label="Find by name"
        />
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </header>
      {error && <p className="ad-wrong">{error}</p>}
      {gone && (
        <p role="status">
          Deleted {gone.name}.{' '}
          <button type="button" className="underline" onClick={bringBack}>
            Undo
          </button>
        </p>
      )}
      <ul className="ad-scroll">
        {!wanted &&
          drafts.map(d => (
            <Tile
              key={d.id}
              picture={pictureOf(d)}
              name={d.ad.name || d.slug || d.ad.design?.title || 'Unnamed'}
              line={`Not saved · ${KINDS[d.ad.format] ?? 'Reel'}, ${day(d.at)}`}
              onOpen={() => onDraft(d)}
            >
              <button
                type="button"
                onClick={() => {
                  dropDraft(d.id);
                  load();
                }}
              >
                Discard
              </button>
            </Tile>
          ))}
        {shown.map(a => (
          <Tile
            key={a.name}
            picture={a.cover ? adCoverUrl(a.name, a.cover) : a.photo}
            name={a.name}
            line={`${KINDS[a.format] ?? 'Reel'}, ${a.posted ? `posted ${day(a.posted)}` : `saved ${day(a.savedAt)}`}${a.name === current ? ' · open now' : ''}`}
            posted={!!a.posted}
            onOpen={() => onOpen(a.name)}
          >
            <button type="button" onClick={() => onCopy(a.name)}>
              Duplicate
            </button>
            <button type="button" onClick={() => remove(a.name)}>
              Delete
            </button>
          </Tile>
        ))}
      </ul>
      {ads && !shown.length && (wanted || !drafts.length) && (
        <p className="text-(--dim)">
          {wanted ? 'No ad has that in its name.' : 'No saved ads yet.'}
        </p>
      )}
    </Dialog>
  );
}
