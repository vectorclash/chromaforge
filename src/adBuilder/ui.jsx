// The builder's own set of the site's parts (src/v2/parts.jsx), with the names its panels already use.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button as SiteButton } from '../v2/parts';

// Over everything, but inside the root, where the site's colors and type are (AdBuilder.jsx)
const top = () => document.getElementById('ad-top') ?? document.body;
export const onTop = node => createPortal(node, top());

/** @param {any} props `variant`: 'primary' (the one thing to press) or 'ghost' */
export function Button({ variant = 'primary', size = 'md', className = '', ...rest }) {
  const kind = variant === 'primary' && size === 'md' ? 'main' : 'plain';
  return (
    <span className={`ad-btn ${variant} ${size} ${className}`}>
      <SiteButton kind={kind} {...rest} />
    </span>
  );
}

/** @param {any} props */
export function Toggle({ on = false, className = '', ...rest }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`ad-check ${className}`}
      {...rest}
    >
      <i aria-hidden="true" />
    </button>
  );
}

/** @param {{ value: any, options: any[], onChange: (v: any) => void, label: string, disabled?: boolean }} props */
export function Segmented({ value, options, onChange, label, disabled = false }) {
  return (
    <div className="ad-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          disabled={disabled}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// A named control on its hairline
export function Row({ name, children }) {
  return (
    <div className="ad-row">
      <span>{name}</span>
      {children}
    </div>
  );
}

const FOLDS = 'ad-builder-folds';
const folds = () => {
  try {
    return JSON.parse(localStorage.getItem(FOLDS) || '{}') || {};
  } catch {
    return {};
  }
};

/**
 * @param {{ title: string, children: any, aside?: any, fold?: string | null, summary?: string | null }} props
 *   `fold`: a name to remember it by, for a section that starts shut. `summary` says what is in it meanwhile.
 *   Shut, it is hidden and not taken away: a stock render goes on in its own section.
 */
export function Section({ title, children, aside = null, fold = null, summary = null }) {
  const [open, setOpen] = useState(() => !fold || !!folds()[fold]);
  const turn = () => {
    setOpen(!open);
    try {
      localStorage.setItem(FOLDS, JSON.stringify({ ...folds(), [fold]: !open }));
    } catch {
      /* it opens and shuts all the same */
    }
  };
  return (
    <section className="ad-section" data-shut={open ? undefined : ''}>
      <header>
        <h2>
          {fold ? (
            <button type="button" aria-expanded={open} onClick={turn}>
              {title}
              <i aria-hidden="true">{open ? '−' : '+'}</i>
            </button>
          ) : (
            title
          )}
        </h2>
        {!open && summary && <span className="ad-summary">{summary}</span>}
        {aside}
      </header>
      {fold ? <div hidden={!open}>{children}</div> : children}
    </section>
  );
}

/** @param {{ label: string, className?: string, onClose: () => void, children: any }} props */
export function Dialog({ label, className = '', onClose, children }) {
  const box = useRef(null);
  useEffect(() => {
    const d = box.current;
    d.showModal();
    return () => d.close();
  }, []);
  return onTop(
    <dialog
      ref={box}
      className={`ad-confirm ${className}`}
      aria-label={label}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => e.target === box.current && onClose()}
    >
      {children}
    </dialog>
  );
}

/** @param {{ title: string, className?: string, children: any, confirmLabel: string, cancelLabel?: string, onConfirm: () => void, onCancel: () => void }} props */
export function Confirm({
  title,
  className = '',
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel
}) {
  return (
    <Dialog label={title} className={className} onClose={onCancel}>
      <h2>{title}</h2>
      <div>{children}</div>
      <footer>
        <Button onClick={onConfirm}>{confirmLabel}</Button>
        <Button variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </footer>
    </Dialog>
  );
}
