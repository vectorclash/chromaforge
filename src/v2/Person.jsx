// A person: an emblem like a piece's, on a color, and round. A piece's is always bare, and nothing else is round, so
// the two are never taken for each other. It is drawn from who they are, never loaded: the number their profile's
// avatar address carries changes when they ask for a new one, and is the seed with their id.
import React, { useMemo } from 'react';
import { PERSON_INKS } from '../render/personInks';
import { makeRng } from '../render/prng';
import { inkOn } from './ink';
import { Emblem } from './parts';

/** @param {{ id: string, url?: string | null, size?: number }} props `url`: their profile's avatar_url */
export default function Person({ id, url = '', size = 24 }) {
  const seed = `${id}${/[?&]v=(\d+)/.exec(url || '')?.[1] ?? ''}`;
  const { ground, inks } = useMemo(() => {
    const rng = makeRng(`${seed}-colors`);
    const set = PERSON_INKS[Math.floor(rng() * PERSON_INKS.length)];
    const turn = Math.floor(rng() * set.length);
    const [first, ...rest] = [...set.slice(turn), ...set.slice(0, turn)];
    return { ground: first, inks: [inkOn(first), ...rest.slice(0, 2)] };
  }, [seed]);
  return (
    <span className="person" style={{ width: size, height: size, background: ground }}>
      <Emblem seed={seed} palette={inks} size={size * 0.76} />
    </span>
  );
}
