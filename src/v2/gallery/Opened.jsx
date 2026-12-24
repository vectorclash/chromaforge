// One piece from the gallery, opened: as large as the screen allows, what it is made of, and what can be done with it.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '../../context/StudioContext';
import { useScrollLock } from '../../hooks/useScrollLock';
import { getThumbnailUrl } from '../../lib/designs';
import { storedVideo } from '../../lib/savedAnimation';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { copyText } from '../../utils/clipboard';
import { buildStudioShareUrl } from '../../utils/urlConfig';
import { inkOn } from '../ink';
import { Set, animate, calm, tempo } from '../motion';
import { Button, Emblem, Marks, Shares } from '../parts';
import Person from '../Person';
import { Flight } from '../studio/flight';
import { Blueprint, GasPlot, StarClose, measure, useFacts } from '../studio/pictures';
import { build } from '../studio/usePiece';
import { curve, time } from '../tokens';

/** @param {any} v */
const vars = v => /** @type {any} */ (v);

const EASE = `cubic-bezier(${curve.join()})`;
const FULL = { transform: 'none' };
// Where this piece hangs on the wall behind, seen from `el`: null if it isn't on screen there
function fromWall(id, el) {
  const a = document.querySelector(`[data-piece="${id}"] .pic`)?.getBoundingClientRect();
  if (!a?.width || a.bottom < 0 || a.top > innerHeight) return null;
  const b = el.getBoundingClientRect();
  return {
    transformOrigin: '0 0',
    transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})`
  };
}

// `from`: the side it comes in from over the last one (1 right, -1 left), or 0 when nothing was there
function Picture({ piece, design, onShares, from }) {
  const { renderDesignBlob } = useStudio();
  const box = useRef(null);
  const [sharp, setSharp] = useState(null);
  useEffect(() => {
    if (piece.flies) return undefined;
    const gone = new AbortController();
    let url = null;
    const px = Math.min(1600, Math.ceil(box.current.clientWidth * Math.min(2, devicePixelRatio)));
    renderDesignBlob(design, px, px, { highDensity: true, signal: gone.signal })
      .then(async blob => {
        const m = measure(await createImageBitmap(blob), resolveDesignPalette(design));
        if (gone.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSharp(url);
        onShares(m.shares);
      })
      .catch(() => {}); // the thumbnail stays
    return () => {
      gone.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [piece, design, onShares, renderDesignBlob]);
  useLayoutEffect(() => {
    if (!from || calm()) return undefined;
    const el = box.current;
    const shut = { clipPath: from > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' };
    el.style.clipPath = shut.clipPath;
    let on = true;
    const go = () => {
      if (!on) return;
      el.style.clipPath = '';
      animate(el, [shut, { clipPath: 'inset(0)' }], time.open[0], EASE);
    };
    el.firstChild.decode().then(go, go);
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="opened-still" ref={box}>
      <img src={getThumbnailUrl(piece.row.user_id, piece.id)} alt="" />
      {sharp && <img className="pic-sharp" src={sharp} alt={piece.name} />}
    </div>
  );
}

/**
 * @param {{ piece: any, at: number, of: number, onStep: (by: number) => void, onClose: () => void, onWear: () => void,
 *   onStudio: () => void, liked: boolean, onLike: () => void, onDelete: (() => void) | null,
 *   pick: { on: boolean, full: boolean, toggle: () => void } | null }} props
 */
export default function Opened(props) {
  const { piece, at, of, liked } = props;
  const box = useRef(null);
  const pic = useRef(null);
  // `in` while it is on its way up from the wall, `out` on its way back
  const [move, setMove] = useState(calm() ? '' : 'in');
  useScrollLock(true);
  // Before the children's own effects: a flight sizes itself to the box it finds
  useLayoutEffect(() => {
    const d = box.current;
    d.showModal();
    d.focus();
    if (calm()) return () => d.close();
    const from = fromWall(piece.id, pic.current);
    const a = animate(pic.current, [from ?? FULL, FULL], from ? time.open[0] : 0, EASE);
    a.onfinish = () => a.cancel();
    // It is as good as there well before it stops
    const there = setTimeout(
      () => setMove(m => (m === 'in' ? '' : m)),
      from ? time.open[0] * 600 * tempo() : 0
    );
    return () => {
      clearTimeout(there);
      a.onfinish = null;
      a.cancel();
      d.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onClose = () => {
    if (move === 'out') return;
    const to = calm() ? null : fromWall(piece.id, pic.current);
    if (calm()) return props.onClose();
    setMove('out');
    // From wherever it is by now
    const { transform } = getComputedStyle(pic.current);
    const way = to ? [{ transformOrigin: '0 0', transform }, to] : [{ opacity: 1 }, { opacity: 0 }];
    animate(pic.current, way, time[to ? 'open' : 'appear'][0], EASE).onfinish = props.onClose;
  };
  // The last one stays under the next while it comes in
  const [turn, setTurn] = useState({ by: 0, was: null });
  const onStep = by => {
    if (move === 'out') return;
    setTurn({ by, was: getThumbnailUrl(piece.row.user_id, piece.id) });
    props.onStep(by);
  };
  // As it was saved, never through `pinned`: it has to be the same picture
  const design = useMemo(
    () => build(piece.data.seed, piece.data.colors ?? [], piece.data.settings ?? null),
    [piece.data]
  );
  const flight = useMemo(() => {
    if (!piece.flies) return null;
    const v = storedVideo(piece.row.data);
    return { seconds: v.cycleDuration, ramp: v.speedRamp, logo: v.logoMark };
  }, [piece]);
  const [up, setUp] = useState(null); // the design that is flying: its thumbnail stands there until it does
  const f = useFacts(design);
  const kept = useMemo(() => ({ design, cfg: f.cfg }), [design, f.cfg]);
  const [shares, setShares] = useState(null);
  const [said, setSaid] = useState('');
  useEffect(() => {
    setSaid('');
    setShares(null);
    box.current.scrollTop = 0;
  }, [piece.id]);
  const copy = async () =>
    setSaid((await copyText(buildStudioShareUrl(piece.id))) ? 'Link copied' : 'Couldn’t copy');
  const likes = piece.row.likes_count || 0;
  const layers = [
    ['Shapes', f.shapes ? `${f.shapes} in ${f.style}` : 'None', <Blueprint key="b" cfg={f.cfg} />],
    ['Stars', `${f.starStyle} by ${f.scope}`, <StarClose key="s" kept={kept} />],
    [
      'Nebula',
      f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`,
      <GasPlot key="g" kept={kept} />
    ]
  ];
  return (
    <dialog
      ref={box}
      className="opened"
      data-move={move || undefined}
      tabIndex={-1}
      style={vars({ '--accent': piece.main, '--on-accent': inkOn(piece.main) })}
      aria-label={`${piece.name}, by ${piece.by}`}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={e => {
        if (e.key === 'ArrowRight') onStep(1);
        if (e.key === 'ArrowLeft') onStep(-1);
      }}
    >
      <div className="opened-in">
        <div className="opened-art">
          <Marks open={!!move} />
          <div className="opened-pic" ref={pic} data-up={up === design || undefined}>
            {turn.was && <img className="opened-was" src={turn.was} alt="" />}
            <Picture
              key={piece.id}
              piece={piece}
              design={design}
              onShares={setShares}
              from={turn.by}
            />
            {/* One for all of them: it changes flights without starting over */}
            {flight && <Flight design={design} flight={flight} onUp={setUp} />}
          </div>
          <Shares palette={f.palette} shares={shares} />
        </div>
        <div className="opened-side">
          <div className="piece">
            <Emblem seed={f.seed} palette={f.palette} size={44} />
            <div>
              <h1>
                <Set text={piece.name} />
              </h1>
              <span className="data dim by">
                <Person id={piece.row.user_id} url={piece.row.profiles?.avatar_url} size={22} />
                <Set text={piece.by} />
              </span>
            </div>
          </div>
          <div className="layers">
            {layers.map(([name, note, art]) => (
              <div className="layer" key={String(name)}>
                <span className="layer-art">{art}</span>
                <span className="layer-name">{name}</span>
                <span className="data dim">{note}</span>
              </div>
            ))}
          </div>
          <div className="actions">
            {piece.flies ? (
              <Button kind="main" onClick={props.onStudio}>
                Open in studio
              </Button>
            ) : (
              <>
                <Button kind="main" onClick={props.onWear}>
                  Wear it
                </Button>
                <Button onClick={props.onStudio}>Open in studio</Button>
              </>
            )}
            <Button onClick={copy}>
              <Set text={said || 'Copy link'} />
            </Button>
            <Button onClick={props.onLike} aria-pressed={liked}>
              <Set text={liked ? 'Liked' : 'Like'} />
              {likes > 0 && <span className="data like-count">{likes}</span>}
            </Button>
          </div>
          {(props.onDelete || props.pick) && (
            <div className="opened-own">
              {props.pick && (
                <Button
                  kind="link"
                  onClick={props.pick.toggle}
                  disabled={props.pick.full && !props.pick.on}
                >
                  {props.pick.on
                    ? 'Take off the homepage'
                    : props.pick.full
                      ? 'Homepage is full'
                      : 'Put on the homepage'}
                </Button>
              )}
              {props.onDelete && (
                <Button kind="link" onClick={props.onDelete}>
                  Delete
                </Button>
              )}
            </div>
          )}
          <div className="opened-step">
            <Button kind="link" onClick={() => onStep(-1)}>
              Previous
            </Button>
            <span className="data dim">
              {at + 1} of {of}
            </span>
            <Button kind="link" onClick={() => onStep(1)}>
              Next
            </Button>
          </div>
        </div>
        <div className="opened-close">
          <Button kind="link" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </dialog>
  );
}
