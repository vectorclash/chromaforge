// A product, wearing the piece you are on. Everything here comes from the product's own data, so a new one needs
// no page of its own. Buying stays plain; what moves tells you something about the product: a size plots its
// measurements over the photo, a panel is covered by its name while its art changes, and any choice turns the
// photo to the side it shows on. What has a good default is folded away, with what is set said on the fold.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { useInstantBlank } from '../hooks/useInstantMockup';
import { useJsonLd } from '../hooks/useJsonLd';
import { usePageMeta } from '../hooks/usePageMeta';
import { humanError } from '../lib/errorMessage';
import { instantConfigFor, requestInstantBlank } from '../lib/instantMockupStore';
import { waitForLinkedDesign } from '../lib/linkedDesign';
import {
  STARTER_PRODUCT_IDS,
  getCatalogProduct,
  getGeometryPlacementOptions,
  getMirrorPlacements,
  getMockupConfigForProduct,
  getPrintfileSpecs,
  getSecondaryDesignConfig,
  getStitchColorOption,
  hasTwoLegCanvas,
  resolvePlacementEntries
} from '../lib/printful';
import { isVisibleLogo } from '../lib/printfulPlacements';
import { track } from '../lib/track';
import { isSameDesign } from '../render/designSettings';
import { resolveDesignPalette } from '../render/resolvedPalette';
import Header from './Header';
import { Set } from './motion';
import { Button, Check, Choice, Emblem, Fold, Note, V2Root } from './parts';
import { usePhone } from './phone';
import Panels from './product/Panels';
import Shot from './product/Shot';
import Wearing from './product/Wearing';
import { Dims } from './product/dims';
import { firstChoices, printOptions, startOrder } from './product/order';
import { usePhotos } from './product/photos';
import { ArtworkSheet, SizeSheet } from './product/sheets';
import { sizeFacts, useSizeGuide } from './product/sizes';
import { giveTitle, nameOf } from './studio/pictures';
import { readySeed, stockSeeds } from './studio/seeds';
import { newWork, shuffled, toHex } from './studio/usePiece';
import './product.css';

const LEGS = {
  front: ['Across the front', 'One piece over both legs.'],
  detailed: ['Detailed', 'The whole pattern on each leg.'],
  oversized: ['Oversized', 'A few large shapes on each leg.']
};
const MAX = 10;
export const plainTitle = t => t.replace(/^All-Over Print /, '');
const money = n => `$${n.toFixed(2)}`;
let notes = 0;

function useProduct(id) {
  const [got, setGot] = useState(/** @type {any} */ ({}));
  useEffect(() => {
    let on = true;
    Promise.all([getCatalogProduct(id), getPrintfileSpecs(id)]).then(
      ([d, specs]) => {
        if (!on) return;
        track('product_view', { product: id });
        setGot({ ...d, specs });
      },
      e => on && setGot({ error: humanError(e, 'We couldn’t load this product.') })
    );
    return () => {
      on = false;
    };
  }, [id]);
  return got;
}

function Product({ id, design }) {
  const navigate = useNavigate();
  const phone = usePhone();
  const { user, authResolved } = useAuth();
  const {
    chosenSettings,
    setCurrentDesign,
    recordRecentDesign,
    activateSavedDesign,
    savedDesignTitle,
    isCurrentDesignSaved
  } = useStudio();
  const cfg = getMockupConfigForProduct(id);
  const { product, variants, specs, storeEnabled = true, error } = useProduct(id);
  if (isCurrentDesignSaved && savedDesignTitle) giveTitle(design.seed, savedDesignTitle);
  const palette = useMemo(() => resolveDesignPalette(design).map(toHex), [design]);

  const [choices, setChoices] = useState(() => firstChoices(cfg));
  const [variantId, setVariantId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [inside, setInside] = useState(null); // the piece picked for the other face, if any
  const [view, setView] = useState(null);
  const [sheet, setSheet] = useState(null); // null, 'art', 'inside' or 'sizes'
  const [picked, setPicked] = useState(0); // a size was just picked
  // A size is only ever one you chose: nobody should be sent the first in the list
  const [sized, setSized] = useState(false);
  const [asked, setAsked] = useState(0); // Buy was pressed without one
  const [near, setNear] = useState(false); // the pointer is on the sizes
  const [note, setNote] = useState(null);
  const say = (text, action = '', onAction = null) =>
    setNote({ id: ++notes, text, action, onAction });

  const variant = variants?.find(v => v.id === variantId) ?? variants?.[0] ?? null;
  const both = getSecondaryDesignConfig(cfg);
  const second = inside && !isSameDesign(inside, design) ? inside : null;
  const options = useMemo(() => printOptions(cfg, choices, second), [cfg, choices, second]);

  /* ---------- the photos ---------- */

  // Before the product has loaded, its default version: the photo need not wait for the price
  const config = variant || !variants ? instantConfigFor(id, variant?.id, choices.stitch) : null;
  const { views, set, ready } = usePhotos(id, design, options, config);
  const at = Math.max(
    0,
    views.findIndex(v => v.id === view)
  );
  const shown = views[at]?.id ?? null;
  const bare = useInstantBlank(config ? id : null, shown ?? 'card', config);
  // A view not looked at yet comes down at once
  useEffect(() => {
    views.forEach(v => requestInstantBlank(id, v.id, config));
  }, [views, id, config]);
  const strip = useRef(null);
  useEffect(() => {
    const to = strip.current?.children[at];
    if (to) strip.current.scrollTo({ left: to.offsetLeft - strip.current.offsetLeft - 120 });
  }, [at, views]);
  // Turns to the first photo whose name starts like this, if there is one
  const turn = (...names) => {
    for (const n of names) {
      const to = views.find(v => v.name.startsWith(n));
      if (to) return setView(to.id);
    }
    return undefined;
  };
  useEffect(() => {
    if (!ready) return undefined;
    recordRecentDesign(design);
    return stockSeeds([chosenSettings.geometry.nebulaAmount ?? 'auto', 'full']);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, design]);

  // A change made with the photo scrolled away shows it small for a moment
  const shot = useRef(null);
  const away = useRef(false);
  const [glance, setGlance] = useState(0);
  const look = () => away.current && setGlance(n => n + 1);
  useEffect(() => {
    if (!shot.current) return undefined;
    const io = new IntersectionObserver(
      ([e]) => {
        away.current = e.intersectionRatio < 0.35;
        if (!away.current) setGlance(0);
      },
      { threshold: [0, 0.35] }
    );
    io.observe(shot.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!glance || !ready) return undefined;
    const t = setTimeout(() => setGlance(0), 2600);
    return () => clearTimeout(t);
  }, [glance, ready]);

  /* ---------- the piece ---------- */

  const generate = () => {
    track('generate', { surface: 'product' });
    look();
    const own = { geo: { ...chosenSettings.geometry }, colors: chosenSettings.colors };
    setCurrentDesign(newWork(readySeed(own.geo), own));
  };
  const shuffle = () => {
    track('generate', { surface: 'product_shuffle' });
    look();
    setCurrentDesign(
      shuffled({ colors: chosenSettings.colors, geometry: chosenSettings.geometry }).design
    );
  };
  const wear = ({ design: next, row }) => {
    if (sheet === 'inside') {
      giveTitle(next.seed, row?.title);
      setInside(next);
      return;
    }
    if (row) activateSavedDesign(row);
    else setCurrentDesign(next);
  };
  // The other face's photos exist once a different piece is on it
  useEffect(() => {
    if (!second) return;
    const to = views.find(v => v.name.includes(both.label));
    if (to) setView(to.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [second, views]);

  /* ---------- sizes and colors ---------- */

  const guide = useSizeGuide(id, cfg.sizeGuide !== false);
  const colors = [...new globalThis.Set((variants ?? []).map(v => v.color).filter(Boolean))];
  const finish = colors.length > 1 && !!cfg.colorLabel && cfg.colorLabel !== 'Color';
  const inColor =
    colors.length > 1 ? variants.filter(v => v.color === variant.color) : (variants ?? []);
  const sizeWords = z =>
    cfg.sizePrefix && String(z).startsWith(cfg.sizePrefix)
      ? String(z).slice(cfg.sizePrefix.length)
      : String(z);
  const long = inColor.some(v => sizeWords(v.size).length > 6);
  const chosen = sized || inColor.length === 1;
  const facts = variant && chosen ? sizeFacts(guide, variant.size) : [];
  const timer = useRef(0);
  const sizesAt = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pickSize = size => {
    setVariantId(inColor.find(v => v.size === size).id);
    setSized(true);
    setPicked(n => n + 1);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPicked(0), 3500);
  };
  const pickColor = color => {
    look();
    setVariantId(
      (
        variants.find(v => v.color === color && v.size === variant.size) ??
        variants.find(v => v.color === color)
      ).id
    );
  };

  /* ---------- how it prints ---------- */

  const choose = patch => {
    look();
    setChoices({ ...choices, ...patch });
  };
  const twoLegs = hasTwoLegCanvas(cfg);
  const mirrors = getMirrorPlacements(cfg);
  const stitches = product ? getStitchColorOption(product) : null;
  const placements = specs?.variant_printfiles?.[0]?.placements;
  const canLogo =
    !!placements && Object.keys(placements).some(k => isVisibleLogo(k, options.labelInsideRegion));
  const panels = useMemo(() => {
    const list = getGeometryPlacementOptions(cfg);
    if (twoLegs || list.length < 2 || !specs || !variant) return [];
    const files = Object.fromEntries(resolvePlacementEntries(specs, variant) ?? []);
    return list
      .map(({ key, label }) => ({
        key,
        label,
        file: specs.printfiles.find(
          p => p.printfile_id === (files[key] ?? (key === 'front' && files.default))
        ),
        design: second && both?.placements.includes(key) ? second : design,
        mirrored: !!options.mirrorPlacements?.includes(key)
      }))
      .filter(p => p.file);
  }, [cfg, twoLegs, specs, variant, second, both, design, options.mirrorPlacements]);
  const toggle = key => {
    const { off } = choices;
    choose({ off: off.includes(key) ? off.filter(k => k !== key) : [...off, key] });
    if (key.startsWith('inside')) {
      if (second) turn(both.label, `Front ${both.label}`);
    } else if (key.endsWith('back')) turn('Back');
    else if (key === 'sleeve_left') turn('Left', 'Front');
    else if (key === 'sleeve_right') turn('Right', 'Front');
    else turn('Front');
  };
  const said = [
    twoLegs && LEGS[choices.legs][0],
    cfg.geometryScaleOptions &&
      `${cfg.geometryScaleOptions.find(o => o.key === choices.scale)?.label} shapes`,
    mirrors && (choices.mirror ? 'Back mirrored' : 'Back same as front'),
    canLogo && (choices.logo ? 'Logo on' : 'No logo'),
    stitches && choices.stitch && `${stitches.values[choices.stitch] ?? choices.stitch} stitching`,
    finish && `${variant.color} ${cfg.colorLabel.toLowerCase()}`
  ].filter(Boolean);
  const summary = said.join(', ').replace(/, (.)/g, (_, c) => `, ${c.toLowerCase()}`);

  /* ---------- buying ---------- */

  const price = Number(variant?.price ?? 0);
  // null, or how many seconds checkout has been opening
  const [opening, setOpening] = useState(null);
  const leaving = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    // Back from Stripe can bring this page back just as it was left
    const back = e => e.persisted && setOpening(null);
    window.addEventListener('pageshow', back);
    return () => {
      here.current = false;
      window.removeEventListener('pageshow', back);
    };
  }, []);
  const busy = opening !== null;
  useEffect(() => {
    if (!busy) return undefined;
    const tick = setInterval(() => setOpening(n => (n === null ? n : n + 1)), 1000);
    const stay = e => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', stay);
    return () => {
      clearInterval(tick);
      window.removeEventListener('beforeunload', stay);
    };
  }, [busy]);
  const buy = async () => {
    if (!chosen) {
      setAsked(n => n + 1);
      sizesAt.current.scrollIntoView({ block: 'nearest' });
      return undefined;
    }
    if (!user) {
      track('buy_click', { product: id, needs_signin: true });
      return navigate('/account', { state: { from: `/shop/${id}` } });
    }
    track('buy_click', { product: id, mockup: !!config });
    leaving.current = false;
    setNote(null);
    setOpening(0);
    try {
      const { url, orderId } = await startOrder({
        cfg,
        product,
        variants,
        variant,
        specs,
        design,
        options,
        stitch: choices.stitch,
        quantity,
        photo: config && { view: shown ?? 'card', config }
      });
      // Gone to another page meanwhile: nothing pulls them to Stripe from there
      if (!here.current) return undefined;
      sessionStorage.setItem('chromaforge:lastOrderId', orderId);
      leaving.current = true;
      track('checkout_redirect', { product: id, qty: quantity });
      window.location.href = url;
    } catch (e) {
      if (!here.current) return undefined;
      setOpening(null);
      say(humanError(e, 'We couldn’t start checkout. Nothing was charged.'), 'Try again', buy);
    }
    return undefined;
  };
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('checkout') !== 'canceled') return;
    say('Checkout canceled. Your card was not charged.');
    navigate(window.location.pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = product ? plainTitle(product.title) : '';
  usePageMeta(
    product
      ? {
          title: product.title,
          description: `Put your own Chromaforge art on the ${product.title}. See it on the product before you buy, and it's printed just for you.`,
          image: product.image,
          path: `/shop/${id}`
        }
      : { title: 'Shop', path: `/shop/${id}` }
  );
  useJsonLd(
    useMemo(
      () =>
        product && {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: product.title,
          image: [product.image].filter(Boolean),
          description: `${product.title}, printed with your own Chromaforge art.`,
          offers: {
            '@type': 'Offer',
            url: `https://chromaforge.app/shop/${id}`,
            priceCurrency: 'USD',
            price: variants[0].price,
            availability: 'https://schema.org/InStock'
          }
        },
      [product, variants, id]
    )
  );

  /* ---------- the page ---------- */

  const top = useRef(null);
  const show = s => {
    setSheet(s);
    // The column has a new length: start it from the top, with the photo in sight
    if (top.current?.getBoundingClientRect().top < 0) top.current.scrollIntoView();
  };
  const measuring = at === 0 && !!variant && chosen && (near || picked > 0);
  const worn = (d, label, actions) => (
    <div className="worn">
      <Emblem seed={d.seed} palette={resolveDesignPalette(d).map(toHex)} size={44} />
      <div>
        <span className="dim">{label}</span>
        <strong>
          <Set text={nameOf(d.seed)} />
        </strong>
        <span className="data dim">
          <Set text={d.seed} />
        </span>
      </div>
      <span className="worn-acts">{actions}</span>
    </div>
  );

  if (error)
    return (
      <V2Root palette={palette}>
        <Header
          phone={phone}
          palette={palette}
          piece={{ seed: design.seed, name: nameOf(design.seed), palette }}
        />
        <main className="lost">
          <h1>This product isn’t here</h1>
          <p>{error}</p>
          <Button kind="main" onClick={() => navigate('/shop')}>
            See everything
          </Button>
        </main>
      </V2Root>
    );

  return (
    <V2Root palette={palette} data-page="product">
      <Header
        phone={phone}
        palette={palette}
        piece={{ seed: design.seed, name: nameOf(design.seed), palette }}
      />
      <main className="product" ref={top}>
        <div className="shots">
          <div className="shot" ref={shot}>
            <div className="shot-in">
              {config || !product ? (
                <Shot
                  url={set?.by[shown]?.url}
                  bare={bare?.blank}
                  waiting={!ready}
                  view={shown}
                  label={`${title || 'The product'} in ${nameOf(design.seed)}, ${views[at]?.name ?? ''}`}
                />
              ) : (
                <img src={product.image} alt={title} />
              )}
              {measuring && <Dims id={id} guide={guide} size={variant.size} key={variant.size} />}
            </div>
            <span className="data shot-note">
              {config
                ? views.length > 0 && <Set text={`${views[at].name} ${at + 1}/${views.length}`} />
                : product && 'No photo of this version yet. It prints the same way.'}
            </span>
          </div>
          {views.length > 1 && (
            <div className="shot-strip" ref={strip} role="group" aria-label="Photos">
              {views.map(v => (
                <button
                  type="button"
                  className="pic"
                  key={v.id}
                  aria-pressed={v.id === shown}
                  aria-label={v.name}
                  onClick={() => setView(v.id)}
                >
                  {set?.by[v.id] && <img src={set.by[v.id].thumb} alt="" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {sheet === 'sizes' ? (
          <SizeSheet
            guide={guide}
            sizes={inColor.map(v => v.size)}
            size={chosen ? variant.size : null}
            words={sizeWords}
            onPick={pickSize}
            onClose={() => show(null)}
          />
        ) : sheet ? (
          <ArtworkSheet
            key={sheet}
            title={
              sheet === 'inside'
                ? `${both.label} artwork`
                : both
                  ? `${both.primaryLabel} artwork`
                  : 'Artwork'
            }
            design={sheet === 'inside' ? (inside ?? design) : design}
            onPick={wear}
            onClose={() => show(null)}
          />
        ) : (
          <div className="buying" inert={busy}>
            <div className="buying-head">
              <h1>
                <Set text={title} />
              </h1>
              <p className="price">{price ? money(price) : ''}</p>
            </div>
            <div className="wearing">
              {worn(
                design,
                both ? both.primaryLabel : 'Wearing',
                <>
                  <Button kind="link" onClick={generate}>
                    Generate
                  </Button>
                  <Button kind="link" onClick={shuffle}>
                    Shuffle
                  </Button>
                  <Button kind="link" onClick={() => show('art')}>
                    Change
                  </Button>
                </>
              )}
              {both &&
                (second ? (
                  worn(
                    second,
                    both.label,
                    <>
                      <Button
                        kind="link"
                        onClick={() => {
                          setInside(null);
                          setView(null);
                        }}
                      >
                        Same as {both.primaryLabel.toLowerCase()}
                      </Button>
                      <Button kind="link" onClick={() => show('inside')}>
                        Change
                      </Button>
                    </>
                  )
                ) : (
                  <div className="worn-same">
                    <span>
                      <span className="dim">{both.label}</span> The same piece
                    </span>
                    <Button kind="link" onClick={() => show('inside')}>
                      Pick another
                    </Button>
                  </div>
                ))}
            </div>

            <div className="field" role="group" aria-labelledby="size-name" ref={sizesAt}>
              <div className="field-head">
                <h3 id="size-name">{cfg.sizeLabel ?? 'Size'}</h3>
                {guide && (
                  <Button kind="link" onClick={() => show('sizes')}>
                    Size guide
                  </Button>
                )}
              </div>
              <div
                className="sizes"
                key={asked}
                data-asked={asked > 0 || undefined}
                data-long={long || undefined}
                onPointerEnter={e => e.pointerType === 'mouse' && setNear(true)}
                onPointerLeave={() => setNear(false)}
              >
                {inColor.map(v => (
                  <button
                    type="button"
                    key={v.id}
                    aria-pressed={chosen && v.id === variant.id}
                    onClick={() => pickSize(v.size)}
                  >
                    {sizeWords(v.size)}
                  </button>
                ))}
              </div>
              <dl className="size-facts" aria-live="polite">
                {!chosen && guide && <div className="dim">Pick one to see its measurements.</div>}
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {colors.length > 1 && !finish && (
              <Choice
                label="Color"
                value={variant.color}
                options={colors.map(c => [c, c])}
                onPick={pickColor}
              />
            )}
            {panels.length > 0 && <Panels panels={panels} off={choices.off} onToggle={toggle} />}

            {said.length > 0 && (
              <div className="print-options">
                <Fold title="Print options" summary={summary}>
                  {twoLegs && (
                    <div>
                      <Choice
                        label="Artwork"
                        value={choices.legs}
                        options={Object.entries(LEGS).map(([k, [name]]) => [k, name])}
                        onPick={legs => {
                          choose({ legs });
                          turn('Front');
                        }}
                      />
                      <p className="hint">{LEGS[choices.legs][1]}</p>
                    </div>
                  )}
                  {cfg.geometryScaleOptions && (
                    <Choice
                      label="Shape size"
                      value={choices.scale}
                      options={cfg.geometryScaleOptions.map(o => [o.key, o.label])}
                      onPick={scale => choose({ scale })}
                    />
                  )}
                  {mirrors && (
                    <div>
                      <Choice
                        label="Back"
                        value={choices.mirror}
                        options={[
                          [true, 'Mirrored'],
                          [false, 'Same as front']
                        ]}
                        onPick={mirror => {
                          choose({ mirror });
                          turn('Back');
                        }}
                      />
                      <p className="hint">
                        {choices.mirror
                          ? 'The pattern carries on around the sides.'
                          : 'The pattern starts again at each side.'}
                      </p>
                    </div>
                  )}
                  {canLogo && (
                    <Check
                      label="A small logo over the artwork"
                      on={choices.logo}
                      onToggle={logo => {
                        choose({ logo });
                        turn('Front');
                      }}
                    />
                  )}
                  {stitches && (
                    <Choice
                      label="Stitching"
                      value={choices.stitch}
                      options={Object.entries(stitches.values)}
                      onPick={stitch => {
                        choose({ stitch });
                        turn('Product Details');
                      }}
                    />
                  )}
                  {finish && (
                    <div>
                      <Choice
                        label={cfg.colorLabel}
                        value={variant.color}
                        options={colors.map(c => [c, c])}
                        onPick={pickColor}
                      />
                      {cfg.colorHint && <p className="hint">{cfg.colorHint}</p>}
                    </div>
                  )}
                </Fold>
              </div>
            )}

            <p className="fine">
              Shipping and tax are added at checkout. Printed when you order and shipped by
              Printful. Custom prints can’t be returned for a change of mind, but we replace or
              refund defects. By ordering, you agree to our <Link to="/terms">Terms</Link>.
            </p>
          </div>
        )}
        <div className="checkout" hidden={!!sheet}>
          <span className="quantity" role="group" aria-label="Quantity" inert={busy}>
            <button
              type="button"
              aria-label="One fewer"
              disabled={quantity === 1}
              onClick={() => setQuantity(quantity - 1)}
            >
              −
            </button>
            <b className="data" aria-live="polite">
              {quantity}
            </b>
            <button
              type="button"
              aria-label="One more"
              disabled={quantity === MAX}
              onClick={() => setQuantity(quantity + 1)}
            >
              +
            </button>
          </span>
          <Button
            kind="main"
            onClick={buy}
            aria-busy={busy || !authResolved}
            disabled={!variant || !authResolved || busy || !storeEnabled}
          >
            <Set
              text={
                !storeEnabled
                  ? 'Back soon'
                  : busy
                    ? opening > 5
                      ? 'Still opening'
                      : 'Opening checkout'
                    : !chosen && variant
                      ? cfg.sizeLabel
                        ? `Pick your ${cfg.sizeLabel}`
                        : 'Pick a size'
                      : authResolved && !user
                        ? 'Sign in to buy'
                        : 'Buy now'
              }
            />
            {!busy && storeEnabled && price > 0 && (
              <span className="data">{money(price * quantity)}</span>
            )}
          </Button>
          {!storeEnabled && <p>We’re not taking orders right now. Everything else works.</p>}
          {busy && opening > 5 && (
            <p role="status">Nothing has been charged. Keep this page open.</p>
          )}
        </div>
      </main>
      <Wearing id={id} design={design} />
      {glance > 0 && config && (
        <div className="glance" aria-hidden="true">
          <Shot
            url={set?.by[shown]?.url}
            bare={bare?.blank}
            waiting={!ready}
            view={shown}
            label=""
          />
        </div>
      )}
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
    </V2Root>
  );
}

export default function ProductPage() {
  const id = Number(useParams().productId);
  const { currentDesign } = useStudio();
  // An address that names a piece (?id=) opens in it, not in one that is then swapped
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let on = true;
    waitForLinkedDesign().then(
      () => on && setOpen(true),
      () => on && setOpen(true)
    );
    return () => {
      on = false;
    };
  }, []);
  if (!open)
    return (
      <V2Root palette={[]}>
        <p className="opening" role="status">
          Opening
        </p>
      </V2Root>
    );
  return <Product key={id} id={id} design={currentDesign} />;
}
