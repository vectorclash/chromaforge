// The builder's own set of the site's parts (src/v2/parts.jsx), with the names its panels already use.
import React, { useEffect, useRef } from 'react';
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

export function Segmented({ value, options, onChange, label }) {
  return (
    <div className="ad-seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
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

export function Section({ title, children, aside = null }) {
  return (
    <section className="ad-section">
      <header>
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** @param {{ title: string, children: any, confirmLabel: string, cancelLabel?: string, onConfirm: () => void, onCancel: () => void }} props */
export function Confirm({
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel
}) {
  const box = useRef(null);
  useEffect(() => {
    const d = box.current;
    d.showModal();
    return () => d.close();
  }, []);
  return onTop(
    <dialog
      ref={box}
      className="ad-confirm"
      aria-label={title}
      onCancel={e => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2>{title}</h2>
      <div>{children}</div>
      <footer>
        <Button onClick={onConfirm}>{confirmLabel}</Button>
        <Button variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </footer>
    </dialog>
  );
}
