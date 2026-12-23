// The product page in Proof. Buying stays plain; what moves tells you something about the shirt:
// picking a size plots its real measurements over the photo, and each printed panel is a block that
// turns its shapes on or off (the live site's Geometry placement), covered by its name while its art
// is made again. The photo follows, since these are the same options an order is made from.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ProductPhoto from '../components/ui/ProductPhoto';
import { instantViews } from '../lib/instantMockupStore';
import { stableDefaultMockupOptions } from '../lib/mockupDefaults';
import { getCatalogProduct, getPrintfileSpecs, getSizeGuide } from '../lib/printful';
import { resolvePlacementEntries } from '../lib/printfulPlacements';
import { Emblem } from './artData';
import { Press, Set as Words, calm, tempo } from './proofMotion';

const TEE = { id: 257, title: "Men's all-over tee", image: null };
const PANEL = {
  default: ['Front', 'Front'],
  front: ['Front', 'Front'],
  back: ['Back', 'Back'],
  sleeve_left: ['Left sleeve', 'Left'],
  sleeve_right: ['Right sleeve', 'Right']
};
// A placement and the key its shapes are switched by, which differ for the front
const switchOf = key => (key === 'default' ? 'front' : key);

// The tee's measurements by size, in inches. The garment's letters are keyed to Printful's diagram:
// A is half the chest and B the length (checked against its own description of the diagram).
function useMeasures(id) {
  const [by, setBy] = useState({});
  useEffect(() => {
    let live = true;
    getSizeGuide(id)
      .then(({ size_tables: tables }) => {
        if (!live) return;
        const out = {};
        const take = (type, label, as) =>
          tables
            .find(t => t.type === type)
            ?.measurements.find(m => m.type_label === label)
            ?.values.forEach(v => ((out[v.size] ??= {})[as] = Number(v.value)));
        take('product_measure', 'A', 'width');
        take('product_measure', 'B', 'length');
        take('measure_yourself', 'Chest', 'chest');
        setBy(out);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return by;
}

function Panel({ s, id, file, on, has, i, onPress }) {
  const [url, setUrl] = useState(null);
  const [cover, setCover] = useState('in');
  useEffect(() => {
    let live = true;
    let made = null;
    const timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms * tempo()));
    const began = performance.now();
    setCover('in');
    const k = 420 / Math.max(file.width, file.height);
    s.renderDesignBlob(s.design, Math.round(file.width * k), Math.round(file.height * k), {
      includeGeometry: on,
      mirrorX: id === 'back'
    })
      .then(b => {
        if (!live) return;
        made = URL.createObjectURL(b);
        // Long enough to read, however fast the render was
        const wait = calm() ? 0 : Math.max(0, 420 + i * 70 - (performance.now() - began) / tempo());
        later(() => {
          setUrl(made);
          setCover('out');
          later(() => setCover(''), 120);
        }, wait);
      })
      .catch(() => live && setCover(''));
    return () => {
      live = false;
      timers.forEach(clearTimeout);
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.design, file, on]);
  const [name, short] = PANEL[id];
  const state = has ? `Shapes ${on ? 'on' : 'off'}` : 'No shapes';
  return (
    <Press
      className="layer print-panel"
      aria-pressed={on && has}
      aria-label={`${name}: ${state}`}
      disabled={!has}
      onClick={onPress}
    >
      <span className="layer-art">
        {url && (
          <img
            src={url}
            alt=""
            style={{ [file.height > file.width ? 'height' : 'width']: '100%' }}
          />
        )}
        {cover && !calm() && (
          <span
            className={`taken data ${cover}`}
            data-yours={!on || undefined}
            style={/** @type {any} */ ({ '--i': 0 })}
            aria-hidden="true"
          >
            <strong style={/** @type {any} */ ({ '--n': short.length })}>{short}</strong>
            <b>{state}</b>
          </span>
        )}
      </span>
      <span className="layer-name">{name}</span>
      <span className="data">
        {Math.round(file.width / file.dpi)} × {Math.round(file.height / file.dpi)} in
      </span>
      <span className="panel-state" data-on={(on && has) || undefined}>
        {has ? <Words text={on ? 'Shapes on' : 'Shapes off'} /> : 'No shapes'}
      </span>
    </Press>
  );
}

export default function Product({ s }) {
  const f = s.facts;
  const views = useMemo(() => instantViews(TEE.id).slice(0, 6), []);
  const label = v => v?.name || v?.display_name || 'Front';
  const [view, setView] = useState(views[0]?.id ?? 'card');
  const [variants, setVariants] = useState([]);
  const [specs, setSpecs] = useState(null);
  const [size, setSize] = useState('M');
  const [qty, setQty] = useState(1);
  const [off, setOff] = useState([]); // panels with their shapes switched off
  const [near, setNear] = useState(false); // the pointer is on the sizes
  const [picked, setPicked] = useState(0); // a size was just picked
  const measures = useMeasures(TEE.id);
  useEffect(() => {
    getCatalogProduct(TEE.id)
      .then(r => setVariants(r.variants ?? []))
      .catch(() => {});
    getPrintfileSpecs(TEE.id)
      .then(setSpecs)
      .catch(() => {});
  }, []);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const variant = variants.find(v => v.size === size);
  const files = useMemo(() => {
    const first = variants[0];
    return ((specs && first && resolvePlacementEntries(specs, first)) || [])
      .map(([key, id]) => ({ key, file: specs.printfiles.find(p => p.printfile_id === id) }))
      .filter(p => p.file && PANEL[p.key]);
  }, [specs, variants]);
  const options = useMemo(() => {
    const base = stableDefaultMockupOptions(TEE.id);
    if (!off.length) return base;
    return {
      ...base,
      geometryPlacements: new Set([...base.geometryPlacements].filter(k => !off.includes(k)))
    };
  }, [off]);
  const sizes = variants.length ? variants.map(v => v.size) : ['XS', 'S', 'M', 'L', 'XL', '2XL'];
  const price = Number(variant?.price ?? 0);
  const at = views.findIndex(v => v.id === view);
  const m = measures[size];
  const front = views[0]?.id;
  const back = views.find(v => label(v) === 'Back')?.id;
  const measuring = Boolean(m) && view === front && (near || picked > 0);
  const inches = n => `${n.toFixed(1)} in`;

  const pickSize = z => {
    setSize(z);
    setPicked(p => p + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPicked(0), 3500);
  };
  const toggle = key => {
    const k = switchOf(key);
    setOff(o => (o.includes(k) ? o.filter(x => x !== k) : [...o, k]));
    // Turn to the side it is on
    setView(k === 'back' ? (back ?? view) : front);
  };

  return (
    <section className="product">
      <div className="shots">
        <div className="shot">
          <ProductPhoto product={TEE} view={view} options={options} lazy={false} />
          {measuring && (
            <div className="dims data" key={size} aria-hidden="true">
              <span className="dim wide">
                <b>
                  <Words text={inches(m.width)} delay={0.12} />
                </b>
              </span>
              <span className="dim tall">
                <b>
                  <Words text={inches(m.length)} delay={0.2} />
                </b>
              </span>
            </div>
          )}
          <span className="data shot-note">
            <Words text={`${label(views[at])} ${at + 1}/${views.length}`} />
          </span>
        </div>
        <div className="thumbs">
          {views.map(v => (
            <button
              key={v.id}
              aria-pressed={v.id === view}
              aria-label={label(v)}
              onClick={() => setView(v.id)}
            >
              <ProductPhoto
                product={TEE}
                view={v.id}
                options={options}
                lazy={false}
                thumb
                shimmer={false}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="buybox">
        <div>
          <h1>
            <Words text={TEE.title} />
          </h1>
          <p className="price">{price ? `$${price.toFixed(2)}` : ' '}</p>
        </div>
        <div className="wearing">
          <Emblem seed={f.seed} palette={f.palette} size={44} />
          <div>
            <strong>
              <Words text={f.name} />
            </strong>
            <span className="data">
              <Words text={f.seed} />
            </span>
          </div>
          <button className="textlink" onClick={s.generate}>
            Generate
          </button>
          <button className="textlink" onClick={s.shuffle}>
            Shuffle
          </button>
        </div>
        <div>
          <span className="field" id="opt-size">
            Size
          </span>
          <div
            className="sizes"
            role="group"
            aria-labelledby="opt-size"
            onPointerEnter={e => e.pointerType === 'mouse' && setNear(true)}
            onPointerLeave={() => setNear(false)}
          >
            {sizes.map(z => (
              <button key={z} aria-pressed={z === size} onClick={() => pickSize(z)}>
                {z}
              </button>
            ))}
          </div>
          <p className="measure" aria-live="polite">
            {m
              ? `${size} is ${m.width.toFixed(1)} in across and ${m.length.toFixed(1)} in long, for a ${Math.round(m.chest)} in chest.`
              : ' '}
          </p>
        </div>
        <div>
          <span className="field" id="opt-panels">
            Printed panels
          </span>
          <div className="panels" role="group" aria-labelledby="opt-panels">
            {files.map(({ key, file }, i) => (
              <Panel
                key={key}
                s={s}
                id={key}
                file={file}
                i={i}
                has={f.shapes > 0}
                on={!off.includes(switchOf(key))}
                onPress={() => toggle(key)}
              />
            ))}
          </div>
        </div>
        <div className="checkout">
          <span className="qty" role="group" aria-label="Quantity">
            <button aria-label="One fewer" disabled={qty === 1} onClick={() => setQty(q => q - 1)}>
              −
            </button>
            <b aria-live="polite">{qty}</b>
            <button aria-label="One more" disabled={qty === 10} onClick={() => setQty(q => q + 1)}>
              +
            </button>
          </span>
          <Press className="primary buy">
            <span>Buy now</span>
            <span>{price ? `$${(price * qty).toFixed(2)}` : ''}</span>
          </Press>
        </div>
        <p className="fine">Shipping and tax are added at checkout.</p>
      </div>
    </section>
  );
}
