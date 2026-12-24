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
import { Set } from '../motion';
import { Button, Emblem, Marks, Shares } from '../parts';
import Person from '../Person';
import { Flight } from '../studio/flight';
import { Blueprint, GasPlot, StarClose, measure, useFacts } from '../studio/pictures';
import { build } from '../studio/usePiece';

/** @param {any} v */
const vars = v => /** @type {any} */ (v);

function Picture({ piece, design, onShares }) {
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
  const { piece, at, of, onStep, onClose, liked } = props;
  const box = useRef(null);
  useScrollLock(true);
  // Before the children's own effects: a flight sizes itself to the box it finds
  useLayoutEffect(() => {
    const d = box.current;
    d.showModal();
    d.focus();
    return () => d.close();
  }, []);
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
          <Marks />
          <div className="opened-pic" data-up={up === design || undefined}>
            <Picture key={piece.id} piece={piece} design={design} onShares={setShares} />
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
