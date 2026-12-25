// How you appear in the gallery
import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { signOut } from '../../lib/auth';
import { humanError } from '../../lib/errorMessage';
import { getMyProfile, updateMyProfile } from '../../lib/profiles';
import { Set } from '../motion';
import Person from '../Person';
import { Button, Grow, Making } from '../parts';
import Entry from './Entry';

const EMPTY = { display_name: '', username: '' };

/** @param {{ palette: string[], ready: boolean, onSaid: (text: string) => void }} props */
export default function Profile({ palette, ready, onSaid }) {
  const { user, avatarUrl, avatarResolved, avatarBusy, avatarError, regenerateAvatar } = useAuth();
  const [saved, setSaved] = useState(null); // as the server has it
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  useEffect(() => {
    if (!ready) return undefined;
    let on = true;
    getMyProfile().then(
      p => {
        if (!on) return;
        const mine = { display_name: p.display_name || '', username: p.username || '' };
        setSaved(mine);
        setForm(mine);
      },
      err => on && setBad(humanError(err, 'We couldn’t load your profile.'))
    );
    return () => {
      on = false;
    };
  }, [ready]);
  const next = { display_name: form.display_name.trim(), username: form.username.trim() };
  const changed =
    saved && (next.display_name !== saved.display_name || next.username !== saved.username);
  const save = async e => {
    e.preventDefault();
    if (!changed) return;
    setBusy(true);
    setBad('');
    try {
      await updateMyProfile(next);
      setSaved(next);
      setForm(next);
      onSaid('Profile saved.');
    } catch (err) {
      setBad(humanError(err, 'We couldn’t save your profile. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const field = key => ({
    value: form[key],
    disabled: !saved,
    onChange: e => setForm(f => ({ ...f, [key]: e.target.value }))
  });
  return (
    <section className="profile">
      <h2>You</h2>
      <div className="avatar-row">
        <span className="avatar">
          {user && avatarResolved && <Person id={user.id} url={avatarUrl} size={88} />}
          <Making on={avatarBusy} palette={palette} />
        </span>
        <div>
          <Button kind="link" onClick={regenerateAvatar} disabled={!avatarResolved || avatarBusy}>
            <Set text={avatarBusy ? 'Making one' : 'New avatar'} />
          </Button>
          <Grow>
            {avatarError && (
              <p className="said" role="alert" data-bad="">
                {avatarError}
              </p>
            )}
          </Grow>
        </div>
      </div>
      <form onSubmit={save}>
        <Entry
          label="Name, shown with your pieces"
          autoComplete="nickname"
          {...field('display_name')}
        />
        <Entry
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          {...field('username')}
        />
        <Grow>
          {bad && (
            <p className="said" role="alert" data-bad="">
              {bad}
            </p>
          )}
        </Grow>
        <Button type="submit" disabled={!changed || busy}>
          <Set text={busy ? 'Saving' : 'Save profile'} />
        </Button>
      </form>
      <Button
        kind="link"
        disabled={!ready}
        onClick={() =>
          signOut().catch(err => onSaid(humanError(err, 'We couldn’t sign you out. Try again.')))
        }
      >
        Sign out
      </Button>
    </section>
  );
}
