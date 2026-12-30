// One piece from the gallery, opened: as large as the screen allows, what it is made of, and what can be done with it.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStudio } from '../../context/StudioContext';
import { useScrollLock } from '../../hooks/useScrollLock';
import { getThumbnailUrl } from '../../lib/designs';
import { storedVideo } from '../../lib/savedAnimation';
import { copyText } from '../../utils/clipboard';
import { buildStudioShareUrl } from '../../utils/urlConfig';
import { isChaos, usePalette } from '../found';
import { inkOn } from '../ink';
import { Set, animate, calm, tempo } from '../motion';
import { Button, Emblem, Marks, Shares } from '../parts';
import { useNarrow } from '../phone';
import { Flight } from '../studio/flight';
import { Blueprint, GasPlot, StarClose, measure, useFacts } from '../studio/pictures';
import { build } from '../studio/usePiece';
import { curve, far, time } from '../tokens';
import { Apart, Sheets, layerId } from './Apart';

/** @param {any} v */
const vars = v => /** @type {any} */ (v);

const EASE = `cubic-bezier(${curve.join()})`;
const FAR = `cubic-bezier(${far.join()})`;
const FULL = { transform: 'translate(0px, 0px) scale(1)' };
const tileOf = id => document.querySelector(`[data-piece="${id}"] .pic`);
// Where this piece hangs on the wall behind, seen from `el`: null if it isn't on screen there
function fromWall(id, el) {
  const a = tileOf(id)?.getBoundingClientRect();
  if (!a?.width || a.bottom < 0 || a.top > innerHeight) return null;
  const b = el.getBoundingClientRect();
  return {
    transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})`
  };
}

// `from`: the side it comes in from over the last one (1 right, -1 left), or 0 when nothing was there
function Picture({ piece, design, onShares, from }) {
  const { renderDesignBlob } = useStudio();
  const box = useRef(null);
  const [sharp, setSharp] = useState(null);
  useEffect(() => {
    if (piece.flies || !design) return undefined;
    const gone = new AbortController();
    let url = null;
    const px = Math.min(1600, Math.ceil(box.current.clientWidth * Math.min(2, devicePixelRatio)));
    renderDesignBlob(design, px, px, { highDensity: true, signal: gone.signal })
      .then(async blob => {
        const m = measure(await createImageBitmap(blob), design);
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
    const away = { transform: `translateX(${100 * from}%)` };
    el.style.transform = away.transform;
    let on = true;
    const go = () => {
      if (!on) return;
      el.style.transform = '';
      animate(el, [away, { transform: 'translateX(0%)' }], time.open[0], EASE);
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

// What it is made of and what can be done with it
function Side(props) {
  const { piece, design, at, of, onStep, liked, pic, apart, setApart } = props;
  const f = useFacts(design);
  const narrow = useNarrow();
  // The pictures of its layers are drawn once the words are up
  const [still, setStill] = useState(calm());
  useEffect(() => {
    const t = setTimeout(
      () => setStill(true),
      1000 * tempo() * (time.appear[0] + 4 * time.step[0])
    );
    return () => clearTimeout(t);
  }, []);
  const kept = useMemo(() => (still ? { design, cfg: f.cfg } : null), [still, design, f.cfg]);
  const [said, setSaid] = useState('');
  useEffect(() => setSaid(''), [piece.id]);
  const copy = async () =>
    setSaid((await copyText(buildStudioShareUrl(piece.id))) ? 'Link copied' : 'Couldn’t copy');
  // Three to a row there
  const word = narrow ? { 'Link copied': 'Copied', 'Couldn’t copy': 'Not copied' }[said] : said;
  const likes = piece.row.likes_count || 0;
  // A layer in place of the whole, or the whole again. Nothing is worked out for a piece nobody takes apart.
  const press = id =>
    setApart({ open: true, layer: apart.layer === id ? null : id, touched: true });
  const [asked, setAsked] = useState(null);
  if (apart.open && asked !== design) setAsked(design);
  const layers = [
    // name, what it says, its picture, and what it says where there is hardly room
    [
      'Shapes',
      f.shapes ? `${f.shapes} in ${f.figure}` : 'None',
      <Blueprint key="b" cfg={f.cfg} />,
      f.shapes || 'None'
    ],
    ['Stars', `${f.starStyle} by ${f.scope}`, <StarClose key="s" kept={kept} />, f.starStyle],
    [
      'Nebula',
      f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`,
      <GasPlot key="g" kept={kept} />,
      f.nebula
    ]
  ];
  return (
    <div className="opened-side">
      <div className="piece">
        <Emblem seed={f.seed} palette={f.palette} size={44} />
        <div>
          <h1>
            <Set text={piece.name} />
          </h1>
          <span className="data dim by">
            <Set text={piece.by} />
          </span>
        </div>
      </div>
      {pic.current &&
        createPortal(
          <>
            {asked === design && <Sheets design={design} layer={apart.layer} />}
            {narrow && (
              <Apart
                design={design}
                layers={layers}
                open={apart.open}
                setOpen={open => setApart({ open, layer: null, touched: true })}
                layer={apart.layer}
                setLayer={press}
                touched={apart.touched}
              />
            )}
          </>,
          pic.current
        )}
      {/* On a phone they are over the picture instead (Apart.jsx) */}
      {!narrow && (
        <div className="layers" role="group" aria-label="Layers. Press one to see it alone">
          {layers.map(([name, note, art], i) => (
            <button
              type="button"
              className="layer"
              key={String(name)}
              aria-pressed={apart.layer === layerId(i)}
              onClick={() => press(layerId(i))}
            >
              <span className="layer-art">{art}</span>
              <span className="layer-name">{name}</span>
              <span className="data dim">{note}</span>
            </button>
          ))}
        </div>
      )}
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
            <Button onClick={props.onStudio} aria-label="Open in studio">
              {narrow ? 'Studio' : 'Open in studio'}
            </Button>
          </>
        )}
        <Button onClick={copy}>
          <Set text={word || 'Copy link'} />
        </Button>
        <Button onClick={props.onLike} aria-pressed={liked}>
          <Set text={liked ? 'Liked' : 'Like'} />
          {likes > 0 && <span className="data like-count">{likes}</span>}
        </Button>
      </div>
      {(props.onDelete || props.pick) && (
        <div className="opened-own">
          {props.onDelete && (
            <Button kind="link" onClick={props.onDelete}>
              Delete
            </Button>
          )}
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
  );
}

/**
 * @param {{ piece: any, at: number, of: number, onStep: (by: number) => void, onClose: () => void, onWear: () => void,
 *   onStudio: () => void, liked: boolean, onLike: () => void, onDelete: (() => void) | null,
 *   pick: { on: boolean, full: boolean, toggle: () => void } | null }} props
 */
export default function Opened(props) {
  const narrow = useNarrow();
  const { piece } = props;
  const box = useRef(null);
  const pic = useRef(null);
  // `in` while it is on its way up from the wall, `out` on its way back
  const [move, setMove] = useState(calm() ? '' : 'in');
  // Nothing else is worked out until it has landed: that takes long enough to be felt
  const [landed, setLanded] = useState(calm());
  const closing = useRef(false);
  useScrollLock(true);
  // Before the children's own effects: a flight sizes itself to the box it finds
  useLayoutEffect(() => {
    const d = box.current;
    d.showModal();
    d.focus();
    if (calm()) return () => d.close();
    const from = fromWall(piece.id, pic.current);
    let a = null;
    const land = () => {
      a?.cancel();
      setMove(m => (m === 'in' ? '' : m));
      setLanded(true);
    };
    if (!from) {
      land();
      return () => d.close();
    }
    // It stands where it hangs until the page under it is out of the way, then sets off
    pic.current.style.transform = from.transform;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        if (closing.current) return;
        a = animate(pic.current, [from, FULL], time.travel[0], FAR);
        pic.current.style.transform = '';
        a.onfinish = land;
      });
    });
    const el = pic.current;
    return () => {
      el.style.transform = '';
      cancelAnimationFrame(raf);
      if (a) a.onfinish = null;
      a?.cancel();
      d.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onClose = () => {
    if (closing.current) return;
    closing.current = true;
    const to = calm() ? null : fromWall(piece.id, pic.current);
    if (calm()) return props.onClose();
    setMove('out');
    // From wherever it is by now
    const { transform } = getComputedStyle(pic.current);
    const way = to
      ? [transform === 'none' ? FULL : { transform }, to]
      : [{ opacity: 1 }, { opacity: 0 }];
    animate(pic.current, way, time[to ? 'travel' : 'appear'][0], FAR).onfinish = props.onClose;
  };
  // The last one stays under the next while it comes in
  const [turn, setTurn] = useState({ by: 0, was: null });
  const onStep = by => {
    if (closing.current) return;
    setApart(a => ({ ...a, open: false, layer: null }));
    setTurn({ by, was: getThumbnailUrl(piece.row.user_id, piece.id) });
    props.onStep(by);
  };
  // As it was saved, never through `pinned`: it has to be the same picture
  const design = useMemo(
    () =>
      landed ? build(piece.data.seed, piece.data.colors ?? [], piece.data.settings ?? null) : null,
    [landed, piece.data]
  );
  // Of a chaos piece, those found in the picture its shares are measured on
  const found = usePalette(design ?? piece.data);
  // While it is up here its place on the wall is empty
  useLayoutEffect(() => {
    const tile = tileOf(piece.id);
    if (!tile) return undefined;
    tile.dataset.away = '';
    return () => {
      delete tile.dataset.away;
    };
  }, [piece.id]);
  const flight = useMemo(() => {
    if (!piece.flies) return null;
    const v = storedVideo(piece.row.data);
    return { seconds: v.cycleDuration, ramp: v.speedRamp, logo: v.logoMark };
  }, [piece]);
  const [up, setUp] = useState(null); // the design that is flying: its thumbnail stands there until it does
  const [shares, setShares] = useState(null);
  const [apart, setApart] = useState({ open: false, layer: null, touched: false });
  useEffect(() => {
    setShares(null);
    box.current.scrollTop = 0;
  }, [piece.id]);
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
          <div
            className="opened-pic"
            ref={pic}
            data-up={(design && up === design) || undefined}
            onClick={() =>
              (narrow || apart.open) &&
              setApart(a => ({ open: !a.open, layer: null, touched: true }))
            }
          >
            {turn.was && <img className="opened-was" src={turn.was} alt="" />}
            <Picture
              key={piece.id}
              piece={piece}
              design={design}
              onShares={setShares}
              from={turn.by}
            />
            {/* One for all of them: it changes flights without starting over */}
            {flight && design && <Flight design={design} flight={flight} onUp={setUp} />}
          </div>
          <Shares palette={shares && isChaos(design) ? found : piece.palette} shares={shares} />
        </div>
        {design ? (
          <Side
            {...props}
            design={design}
            onStep={onStep}
            pic={pic}
            apart={apart}
            setApart={setApart}
          />
        ) : (
          <div className="opened-side" />
        )}
        <div className="opened-close">
          <Button kind="link" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </dialog>
  );
}
