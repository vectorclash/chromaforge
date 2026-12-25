// The account: sign in, or your work, your orders and how you appear. Everything about one person lives in parts keyed by
// who they are, so the next person to sign in on this page starts from nothing.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { updatePassword } from '../lib/auth';
import { listMyDesigns } from '../lib/designs';
import { humanError } from '../lib/errorMessage';
import { hasStoredSession } from '../lib/sessionHint';
import { isSupabaseConfigured } from '../lib/supabase';
import Shell from './Shell';
import Entry from './account/Entry';
import Orders from './account/Orders';
import Profile from './account/Profile';
import SignIn from './account/SignIn';
import Work from './account/Work';
import { read } from './gallery/pieces';
import { Set } from './motion';
import { Button, Grow, Note, Shutter } from './parts';
import { useWorn } from './piece';
import './product.css';
import './gallery.css';
import './account.css';

function NewPassword({ email }) {
  const { clearRecoveryMode, showNotice } = useAuth();
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const submit = async e => {
    e.preventDefault();
    if (one !== two) return setBad('Those two don’t match.');
    setBad('');
    setBusy(true);
    try {
      await updatePassword(one);
      showNotice({ type: 'success', message: 'Password updated.' });
      return clearRecoveryMode();
    } catch (err) {
      setBad(humanError(err, 'We couldn’t set your new password. Try again.'));
      return setBusy(false);
    }
  };
  const field = (label, value, set) => (
    <Entry
      label={label}
      type="password"
      autoComplete="new-password"
      required
      minLength={6}
      value={value}
      onChange={e => set(e.target.value)}
    />
  );
  return (
    <div className="signing-form">
      <header className="page-head">
        <h1>New password</h1>
        <p className="dim">For {email}. At least 6 characters.</p>
      </header>
      <form onSubmit={submit}>
        {field('New password', one, setOne)}
        {field('New password again', two, setTwo)}
        <Grow>
          {bad && (
            <p className="said" role="alert" data-bad="">
              {bad}
            </p>
          )}
        </Grow>
        <Button kind="main" type="submit" disabled={busy}>
          <Set text={busy ? 'One moment' : 'Save password'} />
        </Button>
      </form>
    </div>
  );
}

function Yours({ ready, worn, onSaid }) {
  const [pieces, setPieces] = useState(null);
  const load = useCallback(
    () =>
      listMyDesigns()
        .then(read)
        .then(setPieces, err => onSaid(humanError(err, 'We couldn’t load your pieces.'))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked for once, and again after a first save
    []
  );
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);
  const latest = useMemo(() => pieces?.find(p => !p.flies) ?? null, [pieces]);
  return (
    <>
      <Work pieces={pieces} worn={worn} onSaved={load} onSaid={onSaid} />
      <div className="account-in">
        <Orders palette={worn.palette} ready={ready} latest={latest} />
        <Profile palette={worn.palette} ready={ready} onSaid={onSaid} />
      </div>
    </>
  );
}

let notes = 0;

export default function AccountPage() {
  const { user, authResolved, recoveryMode } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from ?? '';
  const worn = useWorn('account');
  const [note, setNote] = useState(null);
  usePageMeta({ title: user ? 'Account' : 'Sign in', path: '/account', noindex: true });
  // Signed in here, having been sent here to do it: back to what they were doing
  const out = useRef(false);
  if (authResolved && !user) out.current = true;
  const back = !!(user && out.current && from && !recoveryMode);
  useEffect(() => {
    if (back) navigate(from, { replace: true });
  }, [back, from, navigate]);
  // Not known yet, but this browser was signed in last time: the account's own layout, waiting
  const waiting = !user && !authResolved;
  const mine = user || (waiting && hasStoredSession());
  let page = null;
  if (!isSupabaseConfigured) page = <p>Accounts aren’t set up in this environment.</p>;
  else if (user && recoveryMode) page = <NewPassword email={user.email} />;
  else if (mine)
    page = (
      <>
        <header className="page-head">
          <h1>Account</h1>
          <p className="dim">
            <Set text={user?.email ?? ' '} />
          </p>
        </header>
        {/* Keyed on the person: the user object itself is replaced on every return to the tab */}
        <Yours
          key={user?.id ?? 'waiting'}
          ready={!!user}
          worn={worn}
          onSaid={text => setNote({ id: ++notes, text })}
        />
      </>
    );
  else if (!waiting) page = <SignIn from={from} worn={worn} />;
  return (
    <Shell page="account" worn={worn}>
      {page}
      <Shutter>
        {note && (
          <Note key={note.id} onDone={() => setNote(null)}>
            <Set text={note.text} />
          </Note>
        )}
      </Shutter>
    </Shell>
  );
}
