import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Confirm, Toggle } from './ui';

// Posts to @chromaforge.app through the dev server (scripts/ad-builder-instagram.mjs), which holds
// the token and does the uploading: a Reel (with the cover the Cover
// section shows), or a feed post -- one image, or a carousel of images and videos.
//
// `why`: what stands in the way of posting, said beside the button. `warnings`: what to look at before it goes
// out, said in the confirmation with the cover and the caption. `onStart` saves the ad and returns the name it
// has; `onPosted` gets that name back with the record of the post.
// `foot`: where the button lives, the foot of the panel, always in reach.
//
// `buildFiles` returns { video, cover } for a Reel, or { items: [{ type, blob }] } for a feed post.

async function api(path, init) {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

const sendFile = async blob =>
  (
    await api('/__ads/instagram/file', {
      method: 'POST',
      headers: { 'Content-Type': blob.type },
      body: blob
    })
  ).id;

// Where a new token is made: the Chromaforge Poster app's Instagram API setup page. Linked whenever
// Instagram says the problem is the token or the app's access rather than the post.
const DEVELOPER_DASHBOARD = 'https://developers.facebook.com/apps/';

const DashboardLink = () => (
  <a
    href={DEVELOPER_DASHBOARD}
    target="_blank"
    rel="noreferrer"
    className="underline underline-offset-2 hover:text-(--fg)"
  >
    Open the Meta developer dashboard
  </a>
);

const when = iso =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });

const NOUN = { reel: 'Reel', image: 'image', carousel: 'carousel' };

const TONES = {
  neutral: 'border-(--line) bg-(--raise)',
  success: 'border-(--fg)/50 bg-(--fg)/10',
  error: 'border-(--line) bg-(--raise) ad-wrong'
};

function Card({ tone = 'neutral', children }) {
  return <div className={`mb-3 animate-fade-in border p-3 text-sm ${TONES[tone]}`}>{children}</div>;
}

function Row({ label, hint, on, onToggle, disabled }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm">{label}</p>
        <p className="text-xs text-(--dim)">{hint}</p>
      </div>
      <Toggle
        className="shrink-0"
        on={on}
        onClick={onToggle}
        disabled={disabled}
        aria-label={label}
      />
    </div>
  );
}

// The cover as the ad draws it, once, when the confirmation opens
function Poster({ draw }) {
  const ref = useRef(null);
  const drawRef = useRef(draw);
  useEffect(() => {
    let gone = false;
    drawRef
      .current()
      .then(picture => {
        const c = ref.current;
        if (gone || !picture || !c) return;
        c.height = Math.round((c.width * picture.height) / picture.width);
        c.getContext('2d').drawImage(picture, 0, 0, c.width, c.height);
      })
      .catch(e => console.error('[ad builder] the cover could not be drawn', e));
    return () => void (gone = true);
  }, []);
  return <canvas ref={ref} width={400} height={711} role="img" aria-label="What it looks like" />;
}

export default function InstagramPost({
  kind = 'reel',
  why: adWhy = null,
  warnings = [],
  drawPoster,
  foot,
  caption,
  posted,
  ad,
  buildFiles,
  onStart,
  onPosted,
  progress,
  durationSec
}) {
  const [setup, setSetup] = useState(null); // the dev server's status answer
  const [shareToFeed, setShareToFeed] = useState(true);
  const [trial, setTrial] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [stage, setStage] = useState(null); // null | text while a post is under way
  const [result, setResult] = useState(null); // { error, authError? } | { permalink, note? }
  const alive = useRef(true);
  const posting = !!stage;
  // Closing the page now could leave a post that went out and an ad that does not know it
  useEffect(() => {
    if (!posting) return;
    const ask = e => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [posting]);
  // Another ad was opened or started (`ad` counts them): the last one's result is not about it
  useEffect(() => setResult(null), [ad]);
  // Set on mount as well as cleared on unmount: StrictMode unmounts and remounts once in dev.
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const check = useCallback(() => {
    setSetup(null);
    api('/__ads/instagram/status')
      .then(s => alive.current && setSetup(s))
      .catch(e => alive.current && setSetup({ error: e.message }));
  }, []);
  useEffect(check, [check]);

  const ready = setup?.account && setup.sshKey;
  const tooLong = caption.length > 2200;
  const tooShort = kind === 'reel' && durationSec < 3; // Instagram's Reel minimum
  const why =
    adWhy ??
    (tooShort
      ? `Instagram needs a Reel of at least 3 seconds. This one is ${durationSec.toFixed(1)}s.`
      : tooLong
        ? 'The caption is over Instagram’s 2,200-character limit.'
        : !setup
          ? 'Checking the Instagram account…'
          : !ready
            ? 'Instagram isn’t connected. See Post, above.'
            : null);
  const notes = [
    ...warnings,
    ...(kind === 'reel' && trial ? ['It’s a trial reel: only non-followers see it at first.'] : []),
    ...(kind === 'reel' && !shareToFeed ? ['It won’t show in the profile grid.'] : []),
    ...(posted.length ? ['This has been posted before. It goes out again.'] : [])
  ];

  const post = async () => {
    setConfirming(false);
    setResult(null);
    try {
      setStage('Saving the ad');
      const savedAs = await onStart();
      setStage('Rendering for Instagram');
      const files = await buildFiles();
      setStage('Handing the files to the dev server');
      let body;
      if (files.items) {
        const items = [];
        for (const it of files.items) items.push({ type: it.type, id: await sendFile(it.blob) });
        body = { items, caption };
      } else {
        const video = await sendFile(files.video);
        // A cover is optional: without one Instagram uses the video's first frame.
        const cover = files.cover ? await sendFile(files.cover) : undefined;
        body = { video, cover, caption, shareToFeed, trial };
      }
      const { job } = await api('/__ads/instagram/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      for (;;) {
        await new Promise(r => setTimeout(r, 2000));
        const j = await api(`/__ads/instagram/jobs/${job}`);
        if (!alive.current) return;
        setStage(j.stage);
        if (!j.done) continue;
        if (j.error) throw Object.assign(new Error(j.error), { authError: j.authError });
        await onPosted(
          {
            at: new Date().toISOString(),
            permalink: j.permalink,
            mediaId: j.mediaId,
            kind,
            trial: kind === 'reel' && trial
          },
          savedAs
        );
        setResult({ permalink: j.permalink, note: j.cleanupError });
        check();
        break;
      }
    } catch (e) {
      if (alive.current) setResult({ error: e.message, authError: !!e.authError });
    } finally {
      if (alive.current) setStage(null);
    }
  };

  const dismiss = (
    <button
      type="button"
      className="px-1 hover:underline"
      onClick={() => setResult(null)}
      aria-label="Close this message"
    >
      ✕
    </button>
  );
  const atFoot = (
    <>
      {stage && (
        <Card>
          <p className="text-sm text-(--fg)">{progress ? progress.label : stage}</p>
          <div className="mt-2 h-1 overflow-hidden bg-(--raise)">
            {progress && progress.progress > 0 ? (
              <div
                className="h-full bg-(--fg) transition-[width] duration-300"
                style={{ width: `${Math.round(progress.progress * 100)}%` }}
              />
            ) : (
              <div className="h-full w-full animate-pulse bg-(--fg)/50" />
            )}
          </div>
          <p className="mt-2 text-xs text-(--dim)">
            Usually 1&ndash;3 minutes. Keep this tab open.
          </p>
        </Card>
      )}
      {result?.error && (
        <Card tone="error">
          <p className="flex justify-between text-sm font-semibold">Not posted {dismiss}</p>
          <p className="mt-1 text-xs">{result.error}</p>
          {result.authError && (
            <p className="mt-1 text-xs">
              <DashboardLink />
            </p>
          )}
        </Card>
      )}
      {result && !result.error && (
        <Card tone="success">
          <p className="flex items-center gap-2 text-sm font-semibold text-(--fg)">
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center bg-(--fg) text-xs text-(--bg)!"
            >
              ✓
            </span>
            Published to @{setup?.account || 'chromaforge.app'}
            <span className="ml-auto">{dismiss}</span>
          </p>
          {result.permalink && (
            <a
              href={result.permalink}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-block bg-(--fg) px-3 py-1.5 text-sm font-semibold text-(--bg)! hover:bg-(--fg)"
            >
              Open on Instagram ↗
            </a>
          )}
          {result.note && <p className="mt-2 text-xs ad-wrong/90">{result.note}</p>}
        </Card>
      )}
      {!stage && why && <p className="mb-2 text-xs text-(--dim)">{why}</p>}
      <Button className="w-full" disabled={!!stage || !!why} onClick={() => setConfirming(true)}>
        {stage ? 'Posting…' : `Post ${NOUN[kind]}`}
      </Button>
    </>
  );

  return (
    <div className="mt-5 border-t border-(--line) pt-4">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-(--fg)">Post to Instagram</h3>
        <button type="button" onClick={check} className="text-xs text-(--dim) hover:text-(--fg)">
          {setup ? 'Check again' : 'Checking…'}
        </button>
      </div>

      {setup && !ready && (
        <ul className="mt-2 list-disc pl-4 text-xs ad-wrong/90">
          {!setup.token && <li>Add INSTAGRAM_ACCESS_TOKEN to .env.local, then Check again.</li>}
          {setup.token && !setup.account && (
            <li>
              Instagram refused the token: {setup.error || 'unknown error'} <DashboardLink />
            </li>
          )}
          {!setup.sshKey && <li>No SSH key at {setup.sshKeyPath}.</li>}
          {!setup.token && setup.error && <li>{setup.error}</li>}
        </ul>
      )}
      {ready && (
        <p className="mt-1 text-xs text-(--dim)">
          As @{setup.account}
          {setup.quota &&
            ` · ${setup.quota.used} of ${setup.quota.total} API posts used in the last 24h`}
        </p>
      )}

      {kind === 'reel' && (
        <div className="mt-3 flex flex-col gap-3">
          <Row
            label="Also show in the grid"
            hint="Off keeps it in the Reels tab only."
            on={shareToFeed}
            onToggle={() => setShareToFeed(v => !v)}
            disabled={!!stage}
          />
          <Row
            label="Trial reel"
            hint="Shown to non-followers first, then shared to followers if it does well."
            on={trial}
            onToggle={() => setTrial(v => !v)}
            disabled={!!stage}
          />
        </div>
      )}

      {posted.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold text-(--dim) ">Posted from this ad</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {[...posted].reverse().map(p => (
              <li key={p.at} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-(--dim)">
                  {when(p.at)}
                  {p.kind && p.kind !== 'reel' && <span className="text-(--dim)"> · {p.kind}</span>}
                  {p.trial && <span className="text-(--dim)"> · trial</span>}
                </span>
                {p.permalink && (
                  <a
                    href={p.permalink}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-(--dim) underline hover:text-(--fg)"
                  >
                    View ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {foot && createPortal(atFoot, foot)}

      {/* The dialog goes to the top of the page (onTop), not in place: the builder's panel has
          will-change: transform (see AdBuilder), which makes it the containing block of anything
          fixed inside it. In place, it sat at the top of the panel's scrolled content, and its
          autofocused button scrolled the panel up to it. */}
      {confirming && (
        <Confirm
          title={`Post this ${NOUN[kind]}?`}
          className="ad-review"
          confirmLabel="Post"
          onConfirm={post}
          onCancel={() => setConfirming(false)}
        >
          <Poster draw={drawPoster} />
          <div>
            {notes.length > 0 && (
              <ul className="ad-notes">
                {notes.map(n => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            <p className="ad-scroll ad-caption">{caption}</p>
            <p className="text-xs text-(--dim)">
              It goes out publicly to @chromaforge.app, and can only be deleted from the app.
            </p>
          </div>
        </Confirm>
      )}
    </div>
  );
}
