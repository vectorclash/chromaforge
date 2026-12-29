// A product, wearing the piece you are on. Everything here comes from the product's own data, so a new one needs
// no page of its own. Buying stays plain; what moves tells you something about the product: a size plots its
// measurements over the photo, a panel is covered by its name while its art changes, and a choice that
// the photo cannot show says so on it. What has a good default is folded away, with what is set said on the fold.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStudio } from '../context/StudioContext';
import { useInstantBlank } from '../hooks/useInstantMockup';
import { useJsonLd } from '../hooks/useJsonLd';
import { usePageMeta } from '../hooks/usePageMeta';
import { humanError } from '../lib/errorMessage';
import { instantConfigFor, requestInstantBlank } from '../lib/instantMockupStore';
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
import { toCompactDesign } from '../render/compactDesign';
import { isSameDesign } from '../render/designSettings';
import { resolveDesignPalette } from '../render/resolvedPalette';
import Footer from './Footer';
import Header from './Header';
import { Set } from './motion';
import {
  Button,
  Check,
  Choice,
  Emblem,
  Fold,
  Grow,
  Note,
  Shutter,
  V2Root,
  useSheet
} from './parts';
import { time } from './tokens';
import { usePhone } from './phone';
import { useOpened, useWorn } from './piece';
import Panels from './product/Panels';
import Shot from './product/Shot';
import Wearing from './product/Wearing';
import { plainTitle } from './product/Card';
import { Dims } from './product/dims';
import { firstChoices, heldOrder, holdOrder, printOptions, startOrder } from './product/order';
import { usePhotos } from './product/photos';
import { ArtworkSheet, SizeSheet, readyWall } from './product/sheets';
import { useSwipe } from './product/swipe';
import { NAMES } from './product/names';
import { sizeFacts, useSizeGuide } from './product/sizes';
import { giveTitle, nameOf } from './studio/pictures';
import { build, toHex } from './studio/usePiece';
import './product.css';

const LEGS = {
  front: ['Across the front', 'One piece over both legs.'],
  detailed: ['Detailed', 'The whole pattern on each leg.'],
  oversized: ['Oversized', 'A few large shapes on each leg.']
};
const MAX = 10;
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

function Product({ id }) {
  const navigate = useNavigate();
  const phone = usePhone();
  const { user, authResolved } = useAuth();
  const { setCurrentDesign, recordRecentDesign, activateSavedDesign } = useStudio();
  const worn = useWorn('product');
  const { design, palette } = worn;
  const cfg = getMockupConfigForProduct(id);
  const { product, variants, specs, storeEnabled = true, error } = useProduct(id);

  // Back from signing in: as it was left
  const [kept] = useState(() => heldOrder(id));
  const [choices, setChoices] = useState(() => ({ ...firstChoices(cfg), ...kept?.choices }));
  const [variantId, setVariantId] = useState(kept?.variantId ?? null);
  const [quantity, setQuantity] = useState(kept?.quantity ?? 1);
  const [inside, setInside] = useState(() => {
    const i = kept?.inside;
    return i ? build(i.seed, i.colors ?? [], i.settings ?? null) : null;
  }); // the piece picked for the other face, if any
  const [view, setView] = useState(null);
  const [sheet, setSheet] = useState(null); // artwork being picked: null, 'art' or 'inside'
  const [measures, setMeasures] = useState(false); // the size guide is open
  const [picked, setPicked] = useState(0); // a size was just picked
  // A size is only ever one you chose: nobody should be sent the first in the list
  const [sized, setSized] = useState(!!kept);
  useEffect(() => holdOrder(null), []);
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
  const { views, shown, at, of, ready } = usePhotos(id, design, options, config, view);
  const photo = shown && of(shown);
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
  // What just changed is not in the photo being looked at: { say, to }. The photo is never turned for you (Aaron:
  // "it feels weird taking the user away from what they chose to look at"); a tag on it says so, and offers the
  // first photo that shows it.
  const [unseen, setUnseen] = useState(null);
  const shows = (v, key) =>
    !!v && (v.shows.includes(key) || (key === 'front' && v.shows.includes('default')));
  const changed = (key, what) => {
    if (shows(views[at], key)) return setUnseen(null);
    const to = views.find(v => shows(v, key));
    return setUnseen(
      views.length
        ? { key, to: to?.id, say: `${what} isn’t in ${to ? 'this photo' : 'these photos'}.` }
        : null
    );
  };
  const turn = to => {
    setView(to);
    if (
      !unseen ||
      shows(
        views.find(v => v.id === to),
        unseen.key
      )
    )
      setUnseen(null);
  };
  useEffect(() => {
    if (ready) recordRecentDesign(design);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, design]);
  useEffect(() => {
    if (ready && authResolved) readyWall(user?.id ?? null);
  }, [ready, authResolved, user?.id]);

  // A change made with the photo scrolled away shows it small for a moment
  const shot = useRef(null);
  useSwipe(shot, by => {
    const to = views[at + by];
    if (to) turn(to.id);
  });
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

  // The small one shows what changed, whatever the large one is turned to
  const small = unseen?.to ?? shown;
  const smallBare = useInstantBlank(config ? id : null, small ?? 'card', config);
  // The tag goes by itself once it has been there to read
  useEffect(() => {
    if (!unseen) return undefined;
    let left = time.stay[0];
    const t = setInterval(() => !away.current && --left <= 0 && setUnseen(null), 1000);
    return () => clearInterval(t);
  }, [unseen]);

  /* ---------- the piece ---------- */

  const generate = () => {
    look();
    setUnseen(null);
    worn.generate();
  };
  const shuffle = () => {
    look();
    setUnseen(null);
    worn.shuffle();
  };
  const wear = ({ design: next, row }) => {
    look();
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
    changed(key, `The ${panels.find(p => p.key === key).label.toLowerCase()}`);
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
      holdOrder({
        id,
        choices,
        variantId: variant.id,
        quantity,
        inside: second && toCompactDesign(second)
      });
      return navigate('/account', { state: { from: `/shop/${id}` } });
    }
    track('buy_click', { product: id, mockup: !!config });
    leaving.current = false;
    setNote(null);
    setOpening(0);
    try {
      const { url, orderId, picture } = await startOrder({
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
      sessionStorage.setItem('chromaforge:lastOrderPicture', picture ?? '');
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
    say('Checkout canceled. Nothing was charged.');
    navigate(window.location.pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = product ? plainTitle(product.title) : (NAMES[id] ?? '');
  usePageMeta(
    product
      ? {
          title: product.title,
          description: `Your own Chromaforge art on the ${product.title}. See it on the product before you buy. Printed when you order.`,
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

  useSheet(sheet, () => setSheet(null));
  useSheet(measures ? 'sizes' : null, () => setMeasures(false));
  // Both open in place, as the print options do (Aaron, 2026-12-28): they used to take the column's place, and on
  // a phone the page jumped and the picker could be out of sight
  const opener = (which, name) => (
    <Button
      kind="link"
      data-opens={which}
      aria-expanded={sheet === which}
      onClick={() => setSheet(sheet === which ? null : which)}
    >
      {sheet === which ? 'Done' : name}
    </Button>
  );
  const wall = which => (
    <Grow follow>
      {sheet === which && (
        <ArtworkSheet
          title={
            which === 'inside'
              ? `${both.label} artwork`
              : both
                ? `${both.primaryLabel} artwork`
                : 'Artwork'
          }
          design={which === 'inside' ? (inside ?? design) : design}
          palette={palette}
          onPick={wear}
          onClose={() => setSheet(null)}
        />
      )}
    </Grow>
  );
  const measuring = at === 0 && !!variant && chosen && (near || picked > 0);
  const row = (d, label, actions) => (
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
      <main className="product" data-wait={(!product && !error) || undefined}>
        <div className="shots" data-one={(config && views.length < 2) || undefined}>
          <div className="shot" ref={shot}>
            <div className="shot-in">
              {config || !product ? (
                <Shot
                  url={photo?.url}
                  bare={bare?.blank}
                  mask={bare?.mask}
                  palette={
                    second && views[at]?.name.includes(both.label)
                      ? resolveDesignPalette(second)
                      : palette
                  }
                  waiting={!photo?.fresh}
                  view={shown}
                  label={`${title || 'The product'} in ${nameOf(design.seed)}${views.length > 1 ? `, ${views[at]?.name}` : ''}`}
                />
              ) : (
                <img src={product.image} alt={title} />
              )}
              {measuring && <Dims id={id} guide={guide} size={variant.size} key={variant.size} />}
            </div>
            <Shutter>
              {unseen && (
                <div className="unseen shutter" role="status">
                  <span>{unseen.say}</span>
                  {unseen.to && (
                    <Button kind="link" onClick={() => turn(unseen.to)}>
                      Show it
                    </Button>
                  )}
                </div>
              )}
            </Shutter>
            <span className="data shot-note">
              {config
                ? views.length > 1 && <Set text={`${views[at].name} ${at + 1}/${views.length}`} />
                : product && 'No photo of this one yet. It prints the same way.'}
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
                  data-shows={(unseen && shows(v, unseen.key)) || undefined}
                  onClick={() => turn(v.id)}
                >
                  {of(v.id) && <img key={of(v.id).thumb} src={of(v.id).thumb} alt="" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="buying" inert={busy}>
          <div className="buying-head">
            <Link className="link" to="/shop">
              All products
            </Link>
            <h1>
              <Set text={title} />
            </h1>
            <p className="price">{price ? money(price) : ''}</p>
          </div>
          <div className="wearing">
            {row(
              design,
              both ? both.primaryLabel : 'Wearing',
              <>
                <Button kind="link" onClick={generate}>
                  Generate
                </Button>
                <Button kind="link" onClick={shuffle}>
                  Shuffle
                </Button>
                {opener('art', 'Change')}
              </>
            )}
            {wall('art')}
            {both && (
              <>
                <Grow>
                  {second &&
                    row(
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
                        {opener('inside', 'Change')}
                      </>
                    )}
                </Grow>
                <Grow>
                  {!second && (
                    <div className="worn-same">
                      <span>
                        <span className="dim">{both.label}</span> The same piece
                      </span>
                      {opener('inside', 'Pick another')}
                    </div>
                  )}
                </Grow>
                {wall('inside')}
              </>
            )}
          </div>

          <div className="field" role="group" aria-labelledby="size-name" ref={sizesAt}>
            <div className="field-head">
              <h3 id="size-name">{cfg.sizeLabel ?? 'Size'}</h3>
              {guide && (
                <Button
                  kind="link"
                  data-opens="sizes"
                  aria-expanded={measures}
                  onClick={() => setMeasures(!measures)}
                >
                  Size guide
                </Button>
              )}
            </div>
            <Grow follow>
              {measures && (
                <SizeSheet
                  guide={guide}
                  sizes={inColor.map(v => v.size)}
                  size={chosen ? variant.size : null}
                  words={sizeWords}
                  onPick={pickSize}
                  onClose={() => setMeasures(false)}
                />
              )}
            </Grow>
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
                      onPick={legs => choose({ legs })}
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
                        changed('back', 'The back');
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
                      changed('label_outside', 'The logo');
                    }}
                  />
                )}
                {stitches && (
                  <Choice
                    label="Stitching"
                    value={choices.stitch}
                    options={Object.entries(stitches.values)}
                    onPick={stitch => choose({ stitch })}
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
            Shipping and tax are added at checkout. Printed when you order and shipped by Printful.
            Custom prints can’t be returned for a change of mind, but we replace or refund defects.
            By ordering, you agree to our <Link to="/terms">Terms</Link>.
          </p>
        </div>
        <div className="checkout">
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
                        ? `Pick a ${cfg.sizeLabel.split(' ').pop()}`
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
      <Footer palette={palette} />
      {glance > 0 && config && (
        <div className="glance" aria-hidden="true">
          <Shot
            url={of(small)?.url}
            bare={smallBare?.blank}
            mask={smallBare?.mask}
            palette={
              second && views.find(v => v.id === small)?.name.includes(both.label)
                ? resolveDesignPalette(second)
                : palette
            }
            waiting={!of(small)?.fresh}
            view={small}
            label=""
          />
        </div>
      )}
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

export default function ProductPage() {
  const id = Number(useParams().productId);
  const open = useOpened();
  if (!open)
    return (
      <V2Root palette={[]}>
        <p className="opening" role="status">
          Opening
        </p>
      </V2Root>
    );
  return <Product key={id} id={id} />;
}
