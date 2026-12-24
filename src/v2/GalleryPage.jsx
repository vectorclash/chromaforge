// The gallery. Its color bar is the whole of it; under that the pieces, newest first until a color is picked.
// What is open and what is shown are in the address, so Back closes a piece and a link can open on one.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import {
  MAX_FEATURED,
  deleteDesign,
  listFeaturedDesigns,
  listMyDesigns,
  listMyLikes,
  setDesignFeatured,
  setFeaturedOrder,
  toggleLike
} from '../lib/designs';
import { humanError } from '../lib/errorMessage';
import { track } from '../lib/track';
import Person from './Person';
import SavedPic from './SavedPic';
import Shell from './Shell';
import Opened from './gallery/Opened';
import Spectrum from './gallery/Spectrum';
import { forget, last, load, nearest, read } from './gallery/pieces';
import { Set as Words } from './motion';
import { Button, Marks, Note, Shares, Tabs } from './parts';
import { useWorn } from './piece';
import './studio.css';
import './home.css';
import './product.css';
import './gallery.css';

const PAGE = 24;
const KINDS = [
  ['all', 'All'],
  ['lattice', 'Lattice'],
  ['mosaic', 'Mosaic'],
  ['flower', 'Flower'],
  ['golden', 'Golden'],
  ['animation', 'Animations']
];
const isKind = k => p => k === 'all' || (k === 'animation' ? p.flies : p.style === k && !p.flies);
let notes = 0;

export default function GalleryPage() {
  usePageMeta({
    title: 'Gallery',
    description:
      'Browse art people have made in Chromaforge, and put your favorites on a tee, a hoodie and more.',
    path: '/gallery'
  });
  const navigate = useNavigate();
  const { user, isAdmin, authResolved } = useAuth();
  const { activateSavedDesign, markDesignDeleted } = useStudio();
  const worn = useWorn('gallery');
  const [params, setParams] = useSearchParams();
  const change = (next, how) =>
    setParams(
      old => {
        const p = new URLSearchParams(old);
        for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
        return p;
      },
      { replace: how !== 'push' }
    );
  const kind = KINDS.some(([k]) => k === params.get('kind')) ? params.get('kind') : 'all';
  const asked = params.get('show');
  const whose =
    (user && (asked === 'mine' || asked === 'liked')) || (isAdmin && asked === 'home')
      ? asked
      : 'all';

  const [note, setNote] = useState(null);
  const say = useCallback(
    (text, action = '', onAction = null) => setNote({ id: ++notes, text, action, onAction }),
    []
  );

  /* ---------- the pieces ---------- */

  const [everyone, setEveryone] = useState(last);
  const [failed, setFailed] = useState(false);
  const fetchAll = useCallback(() => {
    setFailed(false);
    load().then(setEveryone, err => {
      console.warn('Gallery:', err?.message ?? err);
      // What was read before stays
      setFailed(!last());
    });
  }, []);
  useEffect(fetchAll, [fetchAll]);

  // Yours are asked for by themselves: they may not all be among the public ones
  const userId = user?.id ?? null;
  const [mine, setMine] = useState(null);
  const [likes, setLikes] = useState(/** @type {Set<string>} */ (new Set()));
  const [picks, setPicks] = useState(null);
  useEffect(() => {
    setMine(null);
    setLikes(new Set());
    if (!userId) return undefined;
    let on = true;
    listMyLikes().then(
      ids => on && setLikes(new Set(ids)),
      () => {}
    );
    listMyDesigns()
      .then(read)
      .then(
        list => on && setMine(list),
        err => on && say(humanError(err, 'We couldn’t load your pieces.'))
      );
    return () => {
      on = false;
    };
  }, [userId, say]);
  useEffect(() => {
    setPicks(null);
    if (!isAdmin) return undefined;
    let on = true;
    listFeaturedDesigns().then(
      rows => on && setPicks(rows.map(r => r.id)),
      () => {}
    );
    return () => {
      on = false;
    };
  }, [isAdmin]);

  // Being deleted: gone from the page now, from the gallery once the chance to undo it has passed
  const going = useRef(/** @type {any} */ (null));
  const [gone, setGone] = useState(/** @type {Set<string>} */ (new Set()));
  const without = (set, id) => new Set([...set].filter(x => x !== id));
  const finish = useCallback(() => {
    const p = going.current;
    going.current = null;
    if (!p) return;
    deleteDesign(p.id).then(
      () => {
        forget(p.id);
        markDesignDeleted(p.id);
        setMine(list => list?.filter(q => q.id !== p.id) ?? null);
        setEveryone(last());
      },
      err => {
        setGone(s => without(s, p.id));
        say(humanError(err, 'We couldn’t delete that piece.'));
      }
    );
  }, [markDesignDeleted, say]);
  const finishing = useRef(finish);
  finishing.current = finish;
  useEffect(() => () => finishing.current(), []);

  const pool = useMemo(() => {
    const list =
      whose === 'mine'
        ? mine
        : whose === 'liked'
          ? (everyone?.filter(p => likes.has(p.id)) ?? null)
          : whose === 'home'
            ? everyone && picks && picks.map(id => everyone.find(p => p.id === id)).filter(Boolean)
            : everyone;
    return list && list.filter(p => !gone.has(p.id));
  }, [whose, mine, everyone, likes, picks, gone]);
  const some = useMemo(() => (pool ?? []).filter(isKind(kind)), [pool, kind]);
  const bar = useMemo(() => [...some].sort((a, b) => a.hue - b.hue), [some]);

  const [want, setWant] = useState(null); // the piece whose color was picked
  const [over, setOver] = useState(null);
  const picked = want ? bar.findIndex(p => p.id === want.id) : -1;
  const list = useMemo(
    () => (want && picked >= 0 ? nearest(some, bar[picked]) : some),
    [some, bar, want, picked]
  );
  const [count, setCount] = useState(PAGE);
  const end = useRef(null);
  useEffect(() => {
    if (count >= list.length) return undefined;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setCount(c => c + PAGE), {
      rootMargin: '700px'
    });
    io.observe(end.current);
    return () => io.disconnect();
  }, [count, list]);
  const refilter = next => {
    setWant(null);
    setOver(null);
    setCount(PAGE);
    change(next);
  };

  /* ---------- one, opened ---------- */

  const openId = params.get('piece');
  const open = openId
    ? (list.find(p => p.id === openId) ?? everyone?.find(p => p.id === openId) ?? null)
    : null;
  const pushed = useRef(false);
  const show = p => {
    pushed.current = true;
    setOver(null);
    change({ piece: p.id }, 'push');
  };
  const close = () => {
    if (pushed.current) navigate(-1);
    else change({ piece: null });
    pushed.current = false;
  };
  const like = async p => {
    if (!user) return navigate('/account', { state: { from: `/gallery?${params}` } });
    const was = likes.has(p.id);
    const flip = yes => {
      setLikes(s => (yes ? new Set([...s, p.id]) : without(s, p.id)));
      const by = yes ? 1 : -1;
      const bump = ps =>
        ps?.map(q =>
          q.id === p.id
            ? { ...q, row: { ...q.row, likes_count: Math.max(0, (q.row.likes_count || 0) + by) } }
            : q
        ) ?? null;
      setEveryone(bump);
      setMine(bump);
    };
    flip(!was);
    return toggleLike(p.id).catch(() => flip(was));
  };
  const remove = p => {
    finish(); // one at a time: the last one's chance is over
    going.current = p;
    setGone(s => new Set([...s, p.id]));
    close();
    say(`${p.name} is deleted.`, 'Undo', () => {
      going.current = null;
      setGone(s => without(s, p.id));
      setNote(null);
    });
  };
  const togglePick = async p => {
    const was = picks;
    const on = picks.includes(p.id);
    setPicks(on ? picks.filter(id => id !== p.id) : [...picks, p.id]);
    try {
      await setDesignFeatured(p.id, !on);
    } catch (err) {
      setPicks(was);
      say(humanError(err, 'We couldn’t update the homepage.'));
    }
  };
  const writes = useRef(Promise.resolve());
  const move = (p, by) => {
    const was = picks;
    const next = [...picks];
    const i = next.indexOf(p.id);
    if (!next[i + by]) return;
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setPicks(next);
    writes.current = writes.current
      .then(() => setFeaturedOrder(next))
      .catch(err => {
        setPicks(was);
        say(humanError(err, 'We couldn’t save the new order.'));
      });
  };

  const tabs = KINDS.map(([k, label]) => [
    k,
    <React.Fragment key={k}>
      {label} <span className="data dim">{pool ? pool.filter(isKind(k)).length : ''}</span>
    </React.Fragment>
  ]);
  const views = [
    ['all', 'Everyone'],
    ['mine', 'Yours'],
    ['liked', 'Liked'],
    ...(isAdmin ? [['home', 'Homepage']] : [])
  ];
  const empty = {
    all: 'Nothing of this kind yet.',
    mine: kind === 'all' ? 'Nothing saved yet.' : 'None of yours are this kind.',
    liked: 'Nothing liked yet. Open a piece and press Like.',
    home: 'Nothing on the homepage yet. Open a piece and put it there.'
  }[whose];

  return (
    <Shell page="gallery" worn={worn}>
      <header className="page-head">
        <h1>Gallery</h1>
        <p className="dim" role="status">
          {failed
            ? 'We couldn’t load the gallery.'
            : everyone
              ? `${everyone.length} pieces. Drag the colors to find one.`
              : 'Reading every piece’s colors.'}
        </p>
      </header>
      {failed && <Button onClick={fetchAll}>Try again</Button>}
      <div className="spec-hold" data-empty={bar.length < 2 || undefined}>
        {bar.length > 1 && (
          <Spectrum
            pieces={bar}
            picked={picked >= 0 ? picked : null}
            over={over}
            onPick={i => {
              setWant(bar[i]);
              setCount(PAGE);
            }}
          />
        )}
      </div>
      <div className="gal-tabs">
        <Tabs
          label="Kind of artwork"
          tabs={tabs}
          value={kind}
          onPick={k => refilter({ kind: k === 'all' ? null : k })}
          wrap
        />
        {authResolved && user && (
          <Tabs
            label="Whose"
            tabs={views}
            value={whose}
            onPick={k => refilter({ show: k === 'all' ? null : k })}
            wrap
          />
        )}
      </div>
      {want && picked >= 0 && (
        <p className="nearest">
          <i style={{ background: want.main }} />
          Nearest to {want.name}
          <Button kind="link" onClick={() => setWant(null)}>
            Clear
          </Button>
        </p>
      )}
      {pool && !some.length ? (
        <p className="gal-none dim">{empty}</p>
      ) : (
        <ul className="pieces">
          {(pool ? list.slice(0, count) : Array.from({ length: 10 }, () => null)).map((p, i) =>
            p ? (
              <li key={p.id}>
                <button
                  type="button"
                  className="card"
                  onClick={() => show(p)}
                  onPointerEnter={e =>
                    e.pointerType === 'mouse' && setOver(bar.findIndex(q => q.id === p.id))
                  }
                  onPointerLeave={() => setOver(null)}
                >
                  <SavedPic row={p.row} />
                  <Marks open />
                  {p.flies && <span className="data flies">Animation</span>}
                  <Shares palette={p.palette} />
                  <span className="card-name">{p.name}</span>
                  <span className="data dim">
                    {whose === 'mine' ? (
                      new Date(p.row.created_at).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric'
                      })
                    ) : (
                      <span className="by">
                        <Person id={p.row.user_id} url={p.row.profiles?.avatar_url} size={18} />
                        {p.by}
                      </span>
                    )}
                  </span>
                </button>
                {whose === 'home' && kind === 'all' && !want && (
                  <span className="move">
                    <Button kind="link" onClick={() => move(p, -1)} disabled={!i}>
                      Earlier
                    </Button>
                    <Button kind="link" onClick={() => move(p, 1)} disabled={i === list.length - 1}>
                      Later
                    </Button>
                  </span>
                )}
              </li>
            ) : (
              <li key={i}>
                <span className="pic blank" />
              </li>
            )
          )}
        </ul>
      )}
      <div ref={end} />
      {open && (
        <Opened
          piece={open}
          at={Math.max(
            0,
            list.findIndex(p => p.id === open.id)
          )}
          of={list.length}
          onStep={by => {
            const i = list.findIndex(p => p.id === open.id);
            const next = list[(i + by + list.length) % list.length];
            if (next) change({ piece: next.id });
          }}
          onClose={close}
          onWear={() => {
            if (!activateSavedDesign(open.row)) return;
            track('shop_click', { from: 'gallery' });
            navigate('/shop');
          }}
          onStudio={() => navigate(`/studio?id=${open.id}`)}
          liked={likes.has(open.id)}
          onLike={() => like(open)}
          onDelete={user && open.row.user_id === user.id ? () => remove(open) : null}
          pick={
            isAdmin && picks && !open.flies
              ? {
                  on: picks.includes(open.id),
                  full: picks.length >= MAX_FEATURED,
                  toggle: () => togglePick(open)
                }
              : null
          }
        />
      )}
      {note && (
        <Note
          key={note.id}
          action={note.action}
          onAction={note.onAction}
          onDone={() => {
            finish();
            setNote(null);
          }}
        >
          <Words text={note.text} />
        </Note>
      )}
    </Shell>
  );
}
