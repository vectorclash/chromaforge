// The first page: a piece being printed, and everything it is made of within reach. Each layer is a picture of
// itself and a button that makes that layer again; each color is a button that changes it.
// Below: where this came from, a few chosen pieces, and what a piece can be worn on.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { useJsonLd } from '../hooks/useJsonLd';
import { usePageMeta } from '../hooks/usePageMeta';
import { MAX_FEATURED, listFeaturedDesigns, listTopLikedDesigns } from '../lib/designs';
import { humanError } from '../lib/errorMessage';
import { STARTER_PRODUCT_IDS } from '../lib/printful';
import { track, visibleMs } from '../lib/track';
import { copyText } from '../utils/clipboard';
import { buildStudioShareUrl, getDesignIdFromUrl } from '../utils/urlConfig';
import Footer from './Footer';
import Header from './Header';
import Favorite from './Favorite';
import Shirt from './Shirt';
import { isChaos } from './found';
import { inkOn, inksOf } from './ink';
import { Set as Words } from './motion';
import { Button, Emblem, Ink, Marks, Note, Shares, Shutter, V2Root, useTurns } from './parts';
import { PALETTE_PRESETS, isPresetPalette } from '../render/palettePresets';
import { randomSeed } from '../render/prng';
import Film from './Film';
import { usePhone } from './phone';
import Card from './product/Card';
import {
  GasPlot,
  ShapePlot,
  StarClose,
  giveTitle,
  useKept,
  nameOf,
  useFacts
} from './studio/pictures';
import { Guide, Plate } from './studio/plate';
import { REROLL, recolor, rollColors } from './studio/reroll';
import { readySeed } from './studio/seeds';
import { Taken, Takeover } from './studio/shuffle';
import { newest, build, newWork, shuffled, usePiece } from './studio/usePiece';
import './studio.css';
import './product.css';
import './home.css';

const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', name: 'Chromaforge', url: 'https://chromaforge.app/' },
    {
      '@type': 'Organization',
      name: 'Chromaforge',
      url: 'https://chromaforge.app/',
      logo: 'https://chromaforge.app/apple-touch-icon.png'
    }
  ]
};
const DOING = { plot: 'Plotting', ink: 'Printing', stars: 'Printing' };
const WORN = [257, 388, 654, 274]; // one of each kind, to stand for the shop
/** @param {any} v */
const vars = v => /** @type {any} */ (v);
let notes = 0;

function Hero({ site, onSave, saveWord, saving, onInks }) {
  const navigate = useNavigate();
  const phone = usePhone();
  const { chosenSettings, renderDesignBlob, recordRecentDesign } = useStudio();
  const { design, phase, inks, taken } = site;
  const f = useFacts(site.shown);
  const [guide, setGuide] = useState(null);
  const lines = useRef(null); // the plate's hold on it
  // The print is down: the line work over it has done its job
  useEffect(() => {
    if (phase === 'done' && site.inked === design) setGuide(null);
  }, [phase, site.inked, design]);
  useEffect(() => onInks(inks), [inks, onInks]);
  useEffect(() => {
    if (phase !== 'done') return;
    recordRecentDesign(design);
    track(
      'hero_shown',
      { ms: Math.round(performance.now()), visible_ms: visibleMs() },
      { once: 'hero_shown' }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, design]);

  const mine = { colors: chosenSettings.colors, geometry: chosenSettings.geometry };
  const generate = () => {
    track('generate', { surface: 'hero' });
    const own = { geo: { ...mine.geometry }, colors: mine.colors };
    site.make('new', () => newWork(readySeed(own.geo), own));
  };
  const shuffle = () => {
    track('generate', { surface: 'hero_shuffle' });
    site.make('hack', () => shuffled(mine));
  };
  const tune = (layer, colors, patch) => {
    const geometry = { ...design.settings.geometry, ...patch };
    if (layer === 'shapes' || layer === 'stars')
      setGuide({ layer, seed: design.seed, colors, settings: { geometry } });
    const made = build(design.seed, colors, { geometry });
    if (design.autoPalette) made.autoPalette = true;
    site.make('tune', made);
  };
  const chaotic = isChaos(design);
  const reroll = layer =>
    tune(
      layer,
      layer === 'color' && !chaotic ? rollColors(site.inks.length) : design.colors,
      layer === 'color'
        ? chaotic && { colorSeed: randomSeed() }
        : {
            ...REROLL[layer](),
            // A layer asked for is there: no coin is tossed again
            ...(layer === 'shapes' ? { present: true, model: 'lattice' } : null)
          }
    );
  const change = i => tune('color', recolor(inks, i), chaotic ? { coloring: 'wild' } : null);

  const inked = phase !== 'plot';
  const kept = useKept(site, f);
  const star = useKept(site, f, true);
  const turns = useTurns(inks);
  const preset = PALETTE_PRESETS.find(p => isPresetPalette(p, inks));
  const layers = [
    [
      'shapes',
      'Shapes',
      f.shapes ? `${f.shapes} in ${f.figure}` : 'None',
      <ShapePlot key="p" cfg={f.cfg} />
    ],
    ['stars', 'Stars', inked && `${f.starStyle} by ${f.scope}`, <StarClose key="p" kept={star} />],
    [
      'nebula',
      'Nebula',
      inked && (f.nebula === 'None' ? 'None' : `${f.nebula} ${f.nebulaShape.toLowerCase()}`),
      <GasPlot key="p" kept={kept} />
    ]
  ];
  const shop = () => {
    track('shop_click', { from: 'hero_shirt' });
    navigate('/shop');
  };
  return (
    <section className="hero" data-phase={phase} aria-label="Make a piece">
      <div className="plate">
        <Marks open={phase !== 'done'} />
        <Plate
          design={design}
          renderDesignBlob={renderDesignBlob}
          isTune={site.isTune}
          isHack={site.isHack}
          onPhase={site.onPhase}
          over={lines}
        />
        <Guide guide={guide} over={lines} />
        <Takeover phase={phase} taken={taken} />
        <div className="colorbar">
          <Shares palette={inks} shares={inked ? site.shares : null} empty={!inked} />
        </div>
      </div>
      <div className="under">
        <div className="lead">
          <div className="piece" data-lined={!inked || undefined}>
            <Emblem seed={f.seed} palette={f.palette} size={44} />
            <div>
              <h1>
                <Words text={f.name} />
              </h1>
              <span className="data dim">
                <Words text={phase === 'hack' ? 'override' : f.seed} />
              </span>
            </div>
          </div>
          <div className="actions">
            <Button kind="main" onClick={generate} aria-busy={site.waiting}>
              <Words text={(site.waiting && DOING[phase]) || 'Generate'} />
            </Button>
            <Button onClick={shuffle}>Shuffle</Button>
            <Button onClick={() => onSave(design)} aria-busy={saving}>
              <Words text={saveWord} />
            </Button>
          </div>
        </div>
        <div className="layers" role="group" aria-label="Layers. Press one to make it again">
          {layers.map(([id, name, note, art], i) => (
            <button
              type="button"
              className="layer"
              key={String(id)}
              onClick={() => reroll(id)}
              aria-label={`Reroll ${String(name).toLowerCase()}`}
            >
              <span className="layer-art">
                {art}
                <Taken taken={taken} id={id} i={i} phase={phase} />
              </span>
              <span className="layer-name">
                {name} <u>Reroll</u>
              </span>
              <span className="data dim">{note ? <Words text={String(note)} /> : '\u00a0'}</span>
            </button>
          ))}
        </div>
        <div className="coloring">
          <div className="ink-row" role="group" aria-label="Colors. Press one to change it">
            {inks.map((c, i) => (
              <button
                type="button"
                key={i}
                style={vars({ color: inkOn(c) })}
                onClick={() => change(i)}
                aria-label={`Change ${c}`}
              >
                <Ink color={c} empty={!inked} n={turns[i]} />
                <span className="data">
                  <Words text={c} />
                </span>
              </button>
            ))}
            <Taken taken={taken} id="color" i={3} phase={phase} />
          </div>
          <button
            type="button"
            className="layer"
            onClick={() => reroll('color')}
            aria-label="Reroll color"
          >
            <span className="layer-name">
              Color <u>Reroll</u>
            </span>
            <span className="data dim">
              {inked ? <Words text={preset?.name ?? `${inks.length} colors`} /> : '\u00a0'}
            </span>
          </button>
        </div>
        <div className="wearing-it">
          <Shirt
            size={phone ? 150 : 182}
            design={site.rest}
            hit={taken}
            renderDesignBlob={renderDesignBlob}
            onClick={shop}
          />
          <Link
            className="layer"
            to="/shop"
            onClick={() => track('shop_click', { from: 'hero_print' })}
          >
            <span className="layer-name">
              Tee <u>Print it</u>
            </span>
            <span className="data dim">or {STARTER_PRODUCT_IDS.length - 1} other products</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

// Its seed, a character at a time, each in one of its colors with the number the generator reads it as
function SeedPlot({ seed, palette }) {
  const inks = inksOf(palette);
  return (
    <div className="seedplot" role="img" aria-label={`The seed ${seed}`}>
      {[...seed].map((c, i) => {
        const code = c.charCodeAt(0);
        const ink = inks[i % inks.length];
        return (
          <span
            key={i}
            style={vars({ '--h': `${(code / 122) * 100}%`, background: ink, color: inkOn(ink) })}
          >
            <b>
              <Words text={c} />
            </b>
            <span className="data">{code}</span>
          </span>
        );
      })}
    </div>
  );
}

function About({ seed, palette }) {
  return (
    <section className="about-us" id="about">
      <h2>
        <span>{seed.length} characters</span> <span>made your artwork.</span>
      </h2>
      <SeedPlot seed={seed} palette={palette} />
      <div>
        <div>
          <h3>It’s called a seed</h3>
          <p>
            The generator reads it to work out everything else: where the shapes land, how the stars
            scatter, what the nebula does. Same seed, same settings, same piece, sharp on a phone
            and sharp on a hoodie.
          </p>
        </div>
        <div>
          <h3>How it started</h3>
          <p>
            I wanted to make art with code, so I wrote a few small scripts. Then I added stars. Then
            nebulas. Then shapes that build themselves. I never really stopped.
          </p>
        </div>
        <div>
          <h3>Your turn</h3>
          <p>
            Press Generate until one stops you. Save it, wear it, or take it apart in{' '}
            <Link to="/studio">the studio</Link>, where every setting is yours.
          </p>
        </div>
      </div>
    </section>
  );
}

// A saved piece's name, as everywhere else in v2
const titled = row => {
  giveTitle(row.data.seed, row.title);
  return nameOf(row.data.seed);
};

// Aaron's own picks. Pressing one makes it the piece everything wears, and opens the shop.
/** @param {{ onLeave: () => void }} props `onLeave`: this page's own piece is not to be handed on */
function Favorites({ onLeave }) {
  const { activateSavedDesign } = useStudio();
  const navigate = useNavigate();
  // null while asked for
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let on = true;
    (async () => {
      const list = (await listFeaturedDesigns().catch(() => [])).slice(0, MAX_FEATURED);
      if (list.length < MAX_FEATURED) {
        const have = new Set(list.map(d => d.id));
        const more = await listTopLikedDesigns({ limit: MAX_FEATURED * 3 }).catch(() => []);
        list.push(
          ...more
            .filter(d => d.kind !== 'animation' && !have.has(d.id))
            .slice(0, MAX_FEATURED - list.length)
        );
      }
      if (on) setRows(list);
    })();
    return () => {
      on = false;
    };
  }, []);
  // Where there is a pointer, each is made as a tee once the section is near, one at a time and behind everything else
  const grid = useRef(null);
  const [near, setNear] = useState(false);
  const [made, setMade] = useState(0);
  useEffect(() => {
    if (!rows?.length || !matchMedia('(hover: hover)').matches) return undefined;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      rootMargin: '300px'
    });
    io.observe(grid.current);
    return () => io.disconnect();
  }, [rows]);
  if (rows && !rows.length) return null;
  const wear = row => {
    if (!activateSavedDesign(row)) return;
    onLeave();
    track('shop_click', { from: 'featured' });
    navigate('/shop');
  };
  return (
    <section className="picks" id="gallery">
      <header>
        <h2>A few of my favorites</h2>
        <p className="dim">Pick one to see it on everything in the shop.</p>
      </header>
      <div ref={grid}>
        {(rows ?? Array.from({ length: MAX_FEATURED }, () => null)).map((row, i) =>
          row ? (
            <Favorite
              key={row.id}
              row={row}
              name={titled(row)}
              ahead={near && i <= made}
              onMade={() => setMade(n => Math.max(n, i + 1))}
              onPick={() => wear(row)}
            />
          ) : (
            <span key={i} className="card">
              <span className="pic" />
              <span className="card-name" />
            </span>
          )
        )}
      </div>
    </section>
  );
}

function Wear({ design }) {
  return (
    <section className="wear" id="shop">
      <header>
        <h2>Wear what you make</h2>
        <Link className="link" to="/shop">
          All {STARTER_PRODUCT_IDS.length} products
        </Link>
      </header>
      <div className="cards">
        {WORN.map(id => (
          <Card key={id} id={id} design={design} />
        ))}
      </div>
    </section>
  );
}

// How far down a visit gets: one event as each section's top first reaches the middle of the screen
function useSections() {
  useEffect(() => {
    const left = new Map([
      ['film', '#film'],
      ['about', '#about'],
      ['gallery', '#gallery'],
      ['shop', '#shop'],
      ['footer', '.foot']
    ]);
    let raf = 0;
    const check = () => {
      raf = 0;
      for (const [section, find] of left) {
        const top = document.querySelector(find)?.getBoundingClientRect().top;
        if (top === undefined || top > innerHeight * (section === 'footer' ? 1 : 0.5)) continue;
        left.delete(section);
        track('home_section', { section }, { once: `home_section:${section}` });
      }
    };
    const onScroll = () => {
      raf ||= requestAnimationFrame(check);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
}

function Home() {
  const navigate = useNavigate();
  const phone = usePhone();
  const { user } = useAuth();
  const {
    currentDesign,
    setCurrentDesign,
    saveCurrentDesign,
    isCurrentDesignSaved,
    savedDesignId,
    savedDesignTitle
  } = useStudio();
  if (isCurrentDesignSaved && savedDesignTitle) giveTitle(currentDesign.seed, savedDesignTitle);
  const site = usePiece(newest(currentDesign));
  const { design } = site;
  const [inks, setInks] = useState(site.inks);
  useSections();
  // The gallery row this piece is, if it is one
  const [saved, setSaved] = useState(
    isCurrentDesignSaved && savedDesignId ? { design: currentDesign, id: savedDesignId } : null
  );
  const isSaved = saved?.design === design;
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState(null);
  const say = (text, action = '', onAction = null) =>
    setNote({ id: ++notes, text, action, onAction });
  const link = async id => {
    const ok = await copyText(buildStudioShareUrl(id));
    say(ok ? 'Link copied.' : 'We couldn’t copy the link. Your browser may be blocking it.');
  };
  const busy = useRef(false);
  const save = async piece => {
    track('save_click', { surface: 'hero' });
    if (isSaved) return link(saved.id);
    if (!user)
      return say('Saving needs an account. It’s free.', 'Sign in', () => {
        setCurrentDesign(piece);
        navigate('/account', { state: { from: '/' } });
      });
    if (busy.current) return undefined;
    busy.current = true;
    setSaving(true);
    try {
      setCurrentDesign(piece);
      const row = await saveCurrentDesign('image', piece, nameOf(piece.seed));
      setSaved({ design: piece, id: row.id });
      say('Saved, and in the public gallery.', 'Copy link', () => link(row.id));
    } catch (e) {
      say(humanError(e, 'We couldn’t save this piece. Try again.'));
    }
    busy.current = false;
    return setSaving(false);
  };
  const { inked } = site;
  const name = nameOf(inked.seed);
  // What the products wear: the last piece whose reveal is over
  const last = useRef(null);
  if (site.rest) last.current = site.rest;
  const piece = useMemo(() => ({ seed: inked.seed, name, palette: inks }), [inked, name, inks]);
  return (
    <V2Root palette={inks} data-page="home">
      <Header phone={phone} palette={inks} piece={piece} />
      <main className="home">
        <Hero
          site={site}
          onSave={save}
          saving={saving}
          saveWord={saving ? 'Saving' : isSaved ? 'Copy link' : 'Save'}
          onInks={setInks}
        />
        <Film />
        <Wear design={last.current ?? currentDesign} />
        <About seed={inked.seed} palette={inks} />
        <Favorites onLeave={site.leaveFor} />
      </main>
      <Footer palette={inks} />
      <Shutter>
        {note && (
          <Note
            key={note.id}
            action={note.action}
            onAction={note.onAction}
            onDone={() => setNote(null)}
          >
            {note.text}
          </Note>
        )}
      </Shutter>
    </V2Root>
  );
}

export default function HomePage() {
  usePageMeta({ path: '/' });
  useJsonLd(JSON_LD);
  // A shared piece opens in the studio, whichever page its link names
  const id = getDesignIdFromUrl();
  return id ? <Navigate to={`/studio?id=${id}`} replace /> : <Home />;
}
