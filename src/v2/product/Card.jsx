// A product in the current piece, on its way to its page. Pointed at, it turns round.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInstantBlank, useInstantMockup } from '../../hooks/useInstantMockup';
import { instantCardViewId, instantViews } from '../../lib/instantMockupStore';
import { stableDefaultMockupOptions } from '../../lib/mockupDefaults';
import { resolveDesignPalette } from '../../render/resolvedPalette';
import { Marks } from '../parts';
import Shot from './Shot';
import { NAMES } from './names';

export const plainTitle = t => t.replace(/^All-Over Print /, '');

// What a card turns to: whoever is wearing it from behind, else the first photo it isn't already showing
function otherSide(id) {
  const front = instantCardViewId(id);
  const views = instantViews(id).filter(v => v.id !== front);
  return (views.find(v => /^Back.*model/.test(v.name)) ?? views[0])?.id ?? null;
}

/** @param {{ id: number, title?: string, design: any }} props `title`: to say something other than its name */
export default function Card({ id, title = NAMES[id], design }) {
  const box = useRef(null);
  // Follows the piece only while near the screen: away from it, it makes nothing
  const [near, setNear] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      rootMargin: '300px'
    });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);
  const last = useRef(null);
  if (near) last.current = design;
  const worn = last.current;
  const [over, setOver] = useState(false);
  // Which piece the other side may be made for ahead of a visit
  const [ahead, setAhead] = useState(null);

  const palette = useMemo(() => (worn ? resolveDesignPalette(worn) : []), [worn]);
  const options = stableDefaultMockupOptions(id);
  const front = useInstantMockup(worn ? id : null, worn, options, { background: true });
  const other = over || (near && ahead === worn) ? otherSide(id) : null;
  const turned = useInstantMockup(worn && other ? id : null, worn, options, {
    view: other ?? 'card',
    background: !over
  });
  const bare = useInstantBlank(worn ? id : null);
  // Where there is a mouse, the other side is made once this one is up and the piece has stayed a moment, so
  // it is ready before it is asked for
  useEffect(() => {
    if (!near || !worn || !front.settled || !matchMedia('(hover: hover)').matches) return undefined;
    const t = setTimeout(() => setAhead(worn), 500);
    return () => clearTimeout(t);
  }, [near, worn, front.settled]);
  const round = over && other && turned.settled && turned.url;
  return (
    <Link
      className="card"
      to={`/shop/${id}`}
      ref={box}
      onPointerEnter={e => e.pointerType === 'mouse' && setOver(true)}
      onPointerLeave={() => setOver(false)}
    >
      <span className="card-photo">
        <Shot
          url={round ? turned.url : front.url}
          bare={bare?.blank}
          mask={bare?.mask}
          palette={palette}
          waiting={near && !round && !front.settled}
          view={round ? other : 'card'}
          label=""
        />
      </span>
      <Marks open={!over} />
      <span className="card-name">{title}</span>
    </Link>
  );
}
