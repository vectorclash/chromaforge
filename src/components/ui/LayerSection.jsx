import { useEffect, useState } from 'react';

// One collapsible section of the studio's Layers tab: Geometry, Stars or Nebula. The header names
// the layer, says what it is set to while closed, and carries a shuffle for that layer alone.
// `more` is the rows behind its Fine-tune; a section without any has no such button.

const Chevron = () => (
  <svg className="layer-chevron" viewBox="0 0 10 6" width="11" height="7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="m1 1 4 4 4-4" />
  </svg>
);

// The site's one disclosure motion (components.css's .disclosure-panel, shared with the size guide
// and Print options). The clip that makes the unfold possible is dropped once it has finished, or
// it would slice a slider thumb's shadow and every focus ring. Its content is a <section>, not the
// div that rule's own cascade looks for: the studio flies these rows itself (DisplayCanvas.flyRows),
// and two animations on one row's opacity fight.
function Unfold({ open, children }) {
  const [settled, setSettled] = useState(open);
  useEffect(() => {
    if (!open) setSettled(false);
  }, [open]);
  return (
    <div
      className={'disclosure-panel' + (open ? ' is-open' : '') + (settled ? ' is-settled' : '')}
      style={/** @type {any} */ ({ '--panel-gap': '0px' })}
      inert={!open}
      onTransitionEnd={e => {
        if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows' && open) setSettled(true);
      }}
    >
      <div className="disclosure-inner">{children}</div>
    </div>
  );
}

export default function LayerSection({ id, name, summary, open, onToggle, onShuffle, more, moreOpen, onToggleMore, children }) {
  const [spins, setSpins] = useState(0);
  return (
    <div className={'layer-section' + (open ? ' is-open' : '')} data-layer={id}>
      <div className="layer-head">
        <button type="button" className="layer-toggle" aria-expanded={open} onClick={onToggle}>
          <span className="layer-name">{name}</span>
          <span className="layer-summary">{summary}</span>
          <Chevron />
        </button>
        <button
          type="button"
          className="layer-shuffle"
          title={`Shuffle ${name.toLowerCase()}`}
          aria-label={`Shuffle ${name.toLowerCase()}`}
          onClick={() => {
            setSpins(n => n + 1);
            onShuffle();
          }}
        >
          <svg key={spins} className={spins ? 'is-spinning' : undefined} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5.5 5.5" />
          </svg>
        </button>
      </div>
      <Unfold open={open}>
        <section className="layer-rows" aria-label={name}>
          {children}
          {more && (
            <>
              <button type="button" className={'layer-fine' + (moreOpen ? ' is-open' : '')} aria-expanded={moreOpen} onClick={onToggleMore}>
                Fine-tune <Chevron />
              </button>
              <Unfold open={moreOpen}>
                <section className="layer-more">{more}</section>
              </Unfold>
            </>
          )}
        </section>
      </Unfold>
    </div>
  );
}
