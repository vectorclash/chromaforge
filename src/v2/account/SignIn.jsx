// Signing in, signing up, and a way back in for someone who forgot. The piece they were on stands beside it.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import GoogleIcon from '../../components/buttons/GoogleIcon';
import Turnstile from '../../components/ui/Turnstile';
import {
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail
} from '../../lib/auth';
import { humanError } from '../../lib/errorMessage';
import { track } from '../../lib/track';
import { comeBackTo } from '../../utils/comeBack';
import PiecePic from '../PiecePic';
import { Set } from '../motion';
import { Button, Grow, Marks, Shares } from '../parts';
import Entry from './Entry';

const WORDS = {
  signin: ['Sign in', 'Sign in', 'We couldn’t sign you in. Try again.'],
  signup: ['Create account', 'Create account', 'We couldn’t create your account. Try again.'],
  forgot: ['Reset password', 'Send reset link', 'We couldn’t send the reset link. Try again.']
};
const why = (from, name) => {
  if (from.startsWith('/shop/')) return `Sign in to order. ${name} comes with you.`;
  if (from === '/' || from.startsWith('/studio')) return `Sign in to save ${name}.`;
  if (from.startsWith('/gallery')) return 'Sign in to like pieces and see your own.';
  return 'Save your pieces and order prints.';
};

/** @param {{ from: string, worn: any }} props `from`: the page that sent them here, if one did */
export default function SignIn({ from, worn }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null); // { bad, text }
  const [token, setToken] = useState(null);
  const [spent, setSpent] = useState(0); // a token is good for one try
  const [title, action, failed] = WORDS[mode];
  const to = next => {
    setMode(next);
    setSaid(null);
  };
  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setSaid(null);
    const event = { signin: 'signin_submit', signup: 'signup_submit' }[mode];
    try {
      if (mode === 'forgot') {
        await requestPasswordReset(email, token);
        // Whether the address has an account is not said, here or by the server
        setSaid({ text: 'If that email has an account, a reset link is on its way.' });
      } else if (mode === 'signup') {
        const { needsConfirmation, alreadyRegistered } = await signUpWithEmail(
          email,
          password,
          token
        );
        track(event, {
          result: alreadyRegistered
            ? 'already_registered'
            : needsConfirmation
              ? 'confirm_email'
              : 'ok'
        });
        if (alreadyRegistered) {
          setMode('signin');
          setSaid({ bad: true, text: 'That email already has an account. Sign in instead.' });
        } else if (needsConfirmation) {
          setSaid({ text: 'Check your email for a link to confirm your account.' });
        }
      } else {
        await signInWithEmail(email, password, token);
        track(event, { result: 'ok' });
      }
    } catch (err) {
      if (event) track(event, { result: 'error' });
      setSaid({ bad: true, text: humanError(err, failed) });
    } finally {
      setToken(null);
      setSpent(n => n + 1);
      setBusy(false);
    }
  };
  const google = () => {
    // In Instagram's own browser Google refuses to sign anyone in: `webview` says whether this could have worked
    track('google_click', { webview: /Instagram|FBAN|FBAV/i.test(navigator.userAgent) });
    comeBackTo(from || '/account');
    signInWithGoogle().catch(err => setSaid({ bad: true, text: humanError(err, failed) }));
  };
  return (
    <div className="signing">
      <div className="signing-form">
        <header className="page-head">
          <h1>
            <Set text={title} />
          </h1>
          <p className="dim">
            {mode === 'forgot'
              ? 'We’ll email you a link to choose a new password.'
              : why(from, worn.name)}
          </p>
        </header>
        <form onSubmit={submit}>
          <Entry
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
          />
          <Grow>
            {mode !== 'forgot' && (
              <Entry
                label="Password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={mode === 'signup' ? 6 : undefined}
                hint={mode === 'signup' ? 'At least 6 characters.' : ''}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            )}
          </Grow>
          <Turnstile onToken={setToken} resetSignal={spent} theme="light" />
          <Grow>
            {said && (
              <p className="said" role="alert" data-bad={said.bad || undefined}>
                {said.text}
              </p>
            )}
          </Grow>
          <Button kind="main" type="submit" disabled={busy} aria-busy={busy}>
            <Set text={busy ? 'One moment' : action} />
          </Button>
          <Grow>
            {mode !== 'forgot' && (
              <Button onClick={google} disabled={busy}>
                <span className="google">
                  <GoogleIcon size={18} />
                  Continue with Google
                </span>
              </Button>
            )}
          </Grow>
        </form>
        <div className="signing-else">
          {mode !== 'signin' && (
            <Button kind="link" onClick={() => to('signin')}>
              {mode === 'forgot' ? 'Back to sign in' : 'I have an account'}
            </Button>
          )}
          {mode === 'signin' && (
            <>
              <Button kind="link" onClick={() => to('signup')}>
                Create an account
              </Button>
              <Button kind="link" onClick={() => to('forgot')}>
                Forgot password?
              </Button>
            </>
          )}
        </div>
        {mode !== 'forgot' && (
          <p className="agree dim">
            By continuing, you agree to our <Link to="/terms">Terms</Link> and{' '}
            <Link to="/privacy">Privacy Policy</Link>. Pieces you save are public.
          </p>
        )}
      </div>
      <figure className="signing-piece">
        <div>
          <Marks />
          <PiecePic design={worn.design} palette={worn.palette} label={worn.name} />
        </div>
        <Shares palette={worn.palette} />
        <figcaption>
          {worn.name} <span className="data dim">{worn.design.seed}</span>
        </figcaption>
      </figure>
    </div>
  );
}
