// Nothing lives at this address, but an address is enough to make a piece from: it becomes the seed.
import React, { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useStudio } from '../context/StudioContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { getStudioGeometrySettings } from '../render/designSettings';
import { makeRng } from '../render/prng';
import { resolveDesignPalette } from '../render/resolvedPalette';
import PiecePic from './PiecePic';
import Shell from './Shell';
import { Button, Marks, Shares } from './parts';
import { useWorn } from './piece';
import { nameOf } from './studio/pictures';
import { newWork, toHex } from './studio/usePiece';
import './legal.css';

const CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';

export default function NotFoundPage() {
  usePageMeta({ title: 'Page not found', noindex: true });
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { setCurrentDesign } = useStudio();
  const worn = useWorn('lost');
  // Eight characters like any other seed, always the same ones for the same address
  const design = useMemo(() => {
    const rng = makeRng(pathname);
    const seed = Array.from({ length: 8 }, () => CHARS[Math.floor(rng() * CHARS.length)]).join('');
    // From the site's own settings, not yours: the same address has to make the same piece for everyone
    return newWork(seed, { geo: getStudioGeometrySettings(null), colors: [] });
  }, [pathname]);
  const palette = useMemo(() => resolveDesignPalette(design).map(toHex), [design]);
  const name = nameOf(design.seed);
  const take = to => () => {
    setCurrentDesign(design);
    navigate(to);
  };
  return (
    <Shell page="lost-page" worn={{ ...worn, design, palette, name }}>
      <header className="page-head">
        <h1>No page here</h1>
        <p>But any address can be a seed. This one makes {name}, and it always will.</p>
      </header>
      <div className="lost-piece">
        <Marks />
        <PiecePic design={design} palette={palette} label={name} />
        <Shares palette={palette} />
      </div>
      <div className="order-next">
        <Button kind="main" onClick={take('/')}>
          Keep this one
        </Button>
        <Button onClick={take('/shop')}>Wear it</Button>
        <Button kind="link" onClick={() => navigate('/')}>
          Back to Create
        </Button>
      </div>
    </Shell>
  );
}
