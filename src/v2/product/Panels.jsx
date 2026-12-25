// The printed panels, each a block that turns its shapes on or off. While its art is made again it is covered by
// its own name, as Shuffle covers the studio's layers.
import React, { useEffect, useState } from 'react';
import { useStudio } from '../../context/StudioContext';
import { NEBULA_PIXELS_LITE } from '../../render/nebula';
import { Set, calm, tempo } from '../motion';
import { time } from '../tokens';

/** @param {any} v */
const vars = v => /** @type {any} */ (v);
const SIZE = 300;

function Panel({ design, name, file, on, has, mirrored, i, onPress }) {
  const { renderDesignBlob } = useStudio();
  const [url, setUrl] = useState(null);
  const [cover, setCover] = useState('in');
  useEffect(() => {
    let live = true;
    let made = null;
    const timers = [];
    const later = (fn, secs) => timers.push(setTimeout(fn, secs * 1000 * tempo()));
    const began = performance.now();
    setCover('in');
    const k = SIZE / Math.max(file.width, file.height);
    renderDesignBlob(design, Math.round(file.width * k), Math.round(file.height * k), {
      includeGeometry: on,
      mirrorX: mirrored,
      // Drawn large and shrunk: at its own size every fine star fills a pixel, and a starry piece is static
      highDensity: true,
      nebulaPixels: NEBULA_PIXELS_LITE,
      priority: 0
    })
      .then(b => {
        if (!live || !b) return;
        made = URL.createObjectURL(b);
        // Up long enough to be read, however fast the render was
        const passed = (performance.now() - began) / 1000 / tempo();
        later(
          () => {
            setUrl(made);
            setCover('out');
            later(() => setCover(''), time.press[0]);
          },
          calm() ? 0 : Math.max(0, 0.42 + i * time.block[0] - passed)
        );
      })
      .catch(() => live && setCover(''));
    return () => {
      live = false;
      timers.forEach(clearTimeout);
      if (made) setTimeout(() => URL.revokeObjectURL(made), 1000);
    };
  }, [design, file, on, mirrored, i, renderDesignBlob]);
  const state = has ? (on ? 'Shapes on' : 'Shapes off') : 'No shapes';
  return (
    <button
      type="button"
      className="panel"
      role="switch"
      aria-checked={on && has}
      aria-label={`${name}: ${state}`}
      disabled={!has}
      onClick={onPress}
    >
      <span className="panel-art pic">
        {url && <img src={url} alt="" />}
        {cover && !calm() && (
          <span
            className={`taken data ${cover}`}
            data-yours={!on || undefined}
            style={vars({ '--i': 0 })}
            aria-hidden="true"
          >
            <strong style={vars({ '--n': name.length })}>{name}</strong>
          </span>
        )}
      </span>
      <span className="panel-name">{name}</span>
      <span className="data dim">
        {Math.round(file.width / file.dpi)} × {Math.round(file.height / file.dpi)} in
      </span>
      <span className="panel-state">
        <Set text={state} />
      </span>
    </button>
  );
}

/** panels: { key, label, file, design, mirrored }[] */
export default function Panels({ panels, off, onToggle }) {
  return (
    <div className="field" role="group" aria-labelledby="panels-name">
      <h3 id="panels-name">Printed panels</h3>
      <div className="panels">
        {panels.map((p, i) => (
          <Panel
            key={p.key}
            design={p.design}
            name={p.label}
            file={p.file}
            mirrored={p.mirrored}
            i={i}
            on={!off.includes(p.key)}
            has={p.design.geometryConfig?.shapes?.length > 0}
            onPress={() => onToggle(p.key)}
          />
        ))}
      </div>
    </div>
  );
}
