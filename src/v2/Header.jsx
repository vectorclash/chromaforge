// The top of every v2 page. On phones it is the logo and one button, which opens the menu.
import React, { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import logoUrl from '../assets/images/logo.svg';
import { useAuth } from '../context/AuthContext';
import { useScrollLock } from '../hooks/useScrollLock';
import { hasStoredSession } from '../lib/sessionHint';
import Person from './Person';
import { Set } from './motion';
import { Emblem, Menu, Note, Shutter } from './parts';

const PLACES = [
  { id: '/', name: 'Create', note: 'Make a piece' },
  { id: '/studio', name: 'Studio', note: 'Every setting' },
  { id: '/shop', name: 'Shop', note: '20 products' },
  { id: '/gallery', name: 'Gallery', note: 'By everyone' }
];

/** @param {{ phone: boolean, palette: string[], piece: { seed: string, name: string, palette: string[] } }} props */
export default function Header({ phone, palette, piece }) {
  const { user, authResolved, avatarUrl, avatarResolved, notice, showNotice } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const shut = useCallback(() => setOpen(false), []);
  useScrollLock(phone && open);
  const at =
    PLACES.find(p => (p.id === '/' ? pathname === '/' : pathname.startsWith(p.id)))?.id ?? '';
  const account = {
    id: '/account',
    name: 'Account',
    note: !authResolved ? '' : user ? 'Orders' : 'Sign in'
  };
  return (
    <>
      <header className="top">
        <Link className="brand" to="/">
          <img src={logoUrl} alt="" />
          <span>Chromaforge</span>
        </Link>
        {phone ? (
          <button
            type="button"
            className="menu-key"
            aria-expanded={open}
            onClick={() => setOpen(v => !v)}
          >
            <Set text={open ? 'Close' : 'Menu'} />
          </button>
        ) : (
          <>
            <nav aria-label="Main">
              {PLACES.map(p => (
                <Link key={p.id} to={p.id} aria-current={p.id === at ? 'page' : undefined}>
                  {p.name}
                </Link>
              ))}
            </nav>
            <span className="top-end">
              <Link className="top-piece" to="/studio" title="Open it in the studio">
                <Emblem seed={piece.seed} palette={piece.palette} size={28} />
                <Set text={piece.name} />
              </Link>
              <Link to="/account" aria-current={pathname === '/account' ? 'page' : undefined}>
                {(user || (!authResolved && hasStoredSession())) && (
                  <span className="top-who">
                    {user && avatarResolved && <Person id={user.id} url={avatarUrl} size={24} />}
                  </span>
                )}
                {authResolved && !user ? 'Sign in' : 'Account'}
              </Link>
            </span>
          </>
        )}
      </header>
      {phone && (
        <div className="menu-box">
          <Menu
            open={open}
            places={[...PLACES, account]}
            // This very page, not the part of the site it is in: from a product, Shop goes to the shop
            current={pathname}
            palette={palette}
            piece={piece}
            onClose={shut}
            onGo={to => {
              setOpen(false);
              navigate(to);
            }}
          />
        </div>
      )}
      {/* From signing in, wherever that landed them */}
      <Shutter>
        {notice && (
          <Note key={notice.message} onDone={() => showNotice(null)}>
            <Set text={notice.message} />
          </Note>
        )}
      </Shutter>
    </>
  );
}
