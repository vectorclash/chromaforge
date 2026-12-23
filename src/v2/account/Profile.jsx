// How you appear in the gallery, and what you have made
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AvatarBuild from '../../components/ui/AvatarBuild';
import FadeImage from '../../components/ui/FadeImage';
import { useAuth } from '../../context/AuthContext';
import { signOut } from '../../lib/auth';
import { getMyDesignStats } from '../../lib/designs';
import { humanError } from '../../lib/errorMessage';
import { getMyProfile, updateMyProfile } from '../../lib/profiles';
import { Set } from '../motion';
import { Button } from '../parts';
import Entry from './Entry';

const EMPTY = { display_name: '', username: '' };

/** @param {{ ready: boolean, onSaid: (text: string) => void }} props */
export default function Profile({ ready, onSaid }) {
  const { avatarUrl, avatarResolved, avatarBusy, avatarError, freshAvatar, regenerateAvatar } =
    useAuth();
  const [saved, setSaved] = useState(null); // as the server has it
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const [stats, setStats] = useState(null);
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
    getMyDesignStats().then(
      s => on && setStats(s),
      () => {}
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
  const count = (n, one, many) => (
    <div>
      <strong>
        <Set text={n === undefined ? ' ' : String(n)} />
      </strong>
      <span className="dim">{n === 1 ? one : many}</span>
    </div>
  );
  return (
    <section className="profile">
      <h2>You</h2>
      <div className="avatar-row">
        <span className="avatar">
          {avatarUrl && <FadeImage src={avatarUrl} alt="Your avatar" />}
          <AvatarBuild fresh={freshAvatar} />
        </span>
        <div>
          <Button kind="link" onClick={regenerateAvatar} disabled={!avatarResolved || avatarBusy}>
            {avatarBusy ? 'Making one' : 'New avatar'}
          </Button>
          {avatarError && (
            <p className="said" data-bad="">
              {avatarError}
            </p>
          )}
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
        <p className="said" role="status" data-bad="">
          {bad}
        </p>
        <Button type="submit" disabled={!changed || busy}>
          <Set text={busy ? 'Saving' : 'Save profile'} />
        </Button>
      </form>
      <div className="stats">
        {count(stats?.designCount, 'piece saved', 'pieces saved')}
        {count(stats?.totalLikes, 'like', 'likes')}
        <Link to="/gallery?show=mine">See your pieces</Link>
      </div>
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
