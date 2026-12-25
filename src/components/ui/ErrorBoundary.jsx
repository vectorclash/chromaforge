import React from 'react';
import { color, cssVars } from '../../v2/tokens';

// Last-resort catch for render errors anywhere in the tree -- without this, any uncaught
// error during render unmounts the whole app to a permanently blank page with nothing to
// act on. Class component because error boundaries have no hook equivalent. Deliberately
// uses no router/context/shared components and no stylesheet: it has to render even when those
// are what broke, so it is plain elements styled from v2's values alone.
const link = {
  color: 'inherit',
  textDecoration: 'underline',
  textUnderlineOffset: 4,
  lineHeight: '44px'
};

export default class ErrorBoundary extends React.Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled render error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          ...cssVars,
          minHeight: '100dvh',
          display: 'grid',
          alignContent: 'center',
          justifyItems: 'start',
          gap: 16,
          padding: 32,
          background: color.bg[0],
          color: color.fg[0],
          font: '450 15px/1.5 Archivo, system-ui, sans-serif'
        }}
      >
        <h1 style={{ margin: 0, font: 'var(--t-title)', fontStretch: 'var(--w-title)' }}>
          That broke
        </h1>
        <p style={{ margin: 0, maxWidth: '34em' }}>
          Something went wrong on this page. Reloading usually fixes it. Your saved pieces and
          orders are safe.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            minHeight: 60,
            padding: '0 24px',
            border: 0,
            background: color.fg[0],
            color: color.bg[0],
            font: 'var(--t-head)',
            cursor: 'pointer'
          }}
        >
          Reload
        </button>
        <a href="/" style={link}>
          Start over from the first page
        </a>
      </div>
    );
  }
}
