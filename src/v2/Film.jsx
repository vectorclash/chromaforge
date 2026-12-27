// The film on the home page: a still and a Play button until it is pressed, and nothing is asked for before that.
// It opens and ends in black, so black blocks cover the still, the film takes over under them, and at the end they
// leave the still again.
import { useEffect, useMemo, useRef, useState } from 'react';
import still from '../assets/images/film-still.webp';
import { track } from '../lib/track';
import { canStream, streamInto } from './filmStream';
import { calm, clamp01, tempo } from './motion';
import { Button, Grow, Making, Marks } from './parts';
import { time } from './tokens';

// scripts/film-web.sh made these
const FILES = '/film/2026-12c';
const YOUTUBE = 'https://youtu.be/RI2OD8vRrKM';
const LENGTH = 116.6;
const INKS = ['#ff2d6f', '#1fd8a4', '#9b5cff', '#ffb20f']; // the film's own  style-ok
const pick = () => {
  const small =
    Math.min(screen.width, screen.height) < 760 ||
    /** @type {any} */ (navigator).connection?.saveData;
  return small
    ? { name: '720', type: 'video/mp4; codecs="avc1.640020, mp4a.40.2"' }
    : { name: '1080', type: 'video/mp4; codecs="avc1.64002a, mp4a.40.2"' };
};
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const loadedTo = v => (v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0);
// A seek stops this short of what has come down: the frames after the one shown have to be there too
const EDGE = 0.6;
// Safari can say a stream plays while its clock stands still, sound and picture together, whatever the film
// (2026-12-25, its reason unknown). Stood still this long, in ms, it gets the plain file, for the rest of the visit.
const STUCK = 700;
let noStream = false;
const [COLS, ROWS] = [32, 18];

export default function Film() {
  const box = useRef(null);
  const video = useRef(null);
  const rule = useRef(null);
  const live = useRef(
    /** @type {any} */ ({ detach: null, streamed: false, held: false, next: null, covered: 0 })
  ).current;
  // rest: the still. opening: black over it, until the film moves. on. closing: back to the still.
  const [phase, setPhase] = useState('rest');
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [seen, setSeen] = useState(false); // played before
  const [secs, setSecs] = useState(0);
  const open = phase === 'opening' || phase === 'on';

  const plain = () => {
    live.detach?.();
    live.detach = null;
    live.streamed = false;
    const at = video.current.currentTime;
    video.current.src = `${FILES}/${pick().name}.mp4`;
    // From where it was
    if (at) video.current.currentTime = at;
    go();
  };
  const load = () => {
    const v = video.current;
    const { name, type } = pick();
    live.detach?.();
    if (noStream || !canStream(type)) return plain();
    live.streamed = true;
    live.detach = streamInto(v, `${FILES}/${name}-stream.mp4`, type, { onFail: plain });
    return go();
  };
  // Refused, it is there to be pressed again
  const go = () => video.current.play().catch(e => e.name === 'NotAllowedError' && moving());
  const start = () => {
    track('home_section', { section: 'film_play' }, { once: 'home_section:film_play' });
    setFailed(false);
    setWaiting(true);
    setPhase('opening');
    live.moved = false;
    live.covered = performance.now() + (calm() ? 0 : COVER * tempo());
    // Within the press: that is what lets it have sound
    if (failed || !video.current.currentSrc) load();
    else {
      video.current.currentTime = 0;
      go();
    }
  };
  // What the button says. Dragging the timeline pauses the film, but not what was asked for
  const heard = () => setPlaying(live.held ? live.resume : !video.current.paused);
  const toggle = () => (video.current.paused ? go() : video.current.pause());

  // It moves. The still goes once all of it is covered.
  const moving = () => {
    if (live.moved) return;
    live.moved = true;
    setWaiting(false);
    clearTimeout(live.timer);
    live.timer = setTimeout(() => setPhase('on'), Math.max(0, live.covered - performance.now()));
  };
  const over = () => {
    track('home_section', { section: 'film_end' }, { once: 'home_section:film_end' });
    clearTimeout(live.timer);
    if (document.fullscreenElement) document.exitFullscreen();
    /** @type {any} */ (video.current).webkitExitFullscreen?.();
    setSeen(true);
    setPhase('closing');
    live.timer = setTimeout(() => setPhase('rest'), calm() ? 0 : COVER * tempo());
  };

  // One seek at a time, and only the latest asked for meanwhile
  const seek = to => {
    const v = video.current;
    const all = Number.isFinite(v.duration) ? v.duration : LENGTH;
    const end = live.streamed ? loadedTo(v) : all;
    const at = end >= all - 0.1 ? Math.min(to, all - 0.1) : Math.min(to, Math.max(0, end - EDGE));
    if (Math.abs(at - (live.next ?? v.currentTime)) < 0.01) return at;
    if (v.seeking) live.next = at;
    else v.currentTime = at;
    return at;
  };
  const seeked = () => {
    const to = live.next;
    live.next = null;
    if (to !== null) video.current.currentTime = to;
  };
  const show = at => {
    const el = rule.current;
    if (!el) return;
    el.querySelector('input').value = at;
    el.style.setProperty('--hi', `${clamp01(at / LENGTH) * 100}%`);
    setSecs(Math.floor(at));
  };
  // Paused while it is dragged: seeking is then all there is to decode. The plain file (an iPhone) is asked for
  // one place only, where the finger lets go. Listened for on the window: capturing the pointer stops Safari's slider.
  const hold = e => {
    // A right click may never be heard to end
    if (live.held || e.button !== 0 || e.ctrlKey) return;
    const v = video.current;
    const resume = !v.paused;
    live.resume = resume;
    live.held = true;
    v.pause();
    const end = () => {
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      const input = rule.current?.querySelector('input');
      if (input && !live.streamed) seek(Number(input.value));
      live.held = false;
      if (resume && input) go();
      if (input) heard();
    };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  const drag = e => {
    const to = Number(e.currentTarget.value);
    show(live.held && !live.streamed ? to : seek(to));
  };

  // The timeline, every frame while the film is there
  useEffect(() => {
    if (!open) return undefined;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (!v) return; // the page is left: one more frame can come before this is let go
      if (!live.held) show(live.next ?? v.currentTime);
      const now = performance.now();
      if (v.currentTime !== live.at || v.paused || v.seeking || v.readyState < 3) {
        if (!v.paused && !v.seeking && v.currentTime > live.at && v.currentTime < LENGTH - 1)
          moving();
        live.at = v.currentTime;
        live.since = now;
      } else if (live.streamed && now - live.since > STUCK) {
        noStream = true;
        setWaiting(true);
        plain();
      }
      rule.current?.style.setProperty(
        '--loaded',
        `${live.streamed ? clamp01(loadedTo(v) / LENGTH) * 100 : 0}%`
      );
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scrolled away from, it stops
  useEffect(() => {
    if (!open) return undefined;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting && !document.fullscreenElement) video.current?.pause();
    });
    io.observe(box.current);
    return () => io.disconnect();
  }, [open]);

  // The browser's own controls, full screen: an iPhone has no other
  useEffect(() => {
    const v = video.current;
    const full = () => {
      v.controls = document.fullscreenElement === v;
    };
    document.addEventListener('fullscreenchange', full);
    return () => {
      document.removeEventListener('fullscreenchange', full);
      clearTimeout(live.timer);
      live.detach?.();
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  }, [live]);
  const fill = () => {
    const v = /** @type {any} */ (video.current);
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
    else v.webkitEnterFullscreen?.();
  };

  const cells = useMemo(
    () => Array.from({ length: COLS * ROWS }, () => Math.random().toFixed(2)),
    []
  );
  // Nothing to say while it is only a moment
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting || !open || failed) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 700);
    return () => clearTimeout(t);
  }, [waiting, open, failed]);

  return (
    <section className="film" id="film">
      <header>
        <h2>See how it works</h2>
        <p className="dim">A 2-minute film, with music.</p>
      </header>
      <div className="screen-of">
        <div className="screen" ref={box} data-phase={phase}>
          <video
            ref={video}
            playsInline
            preload="none"
            tabIndex={-1}
            aria-label="Eight characters become shapes, stars and a nebula, then an artwork, then a shirt."
            onClick={() => phase === 'on' && toggle()}
            onPlay={heard}
            onPause={heard}
            onPlaying={() => setWaiting(false)}
            onWaiting={() => setWaiting(true)}
            onCanPlay={() => setWaiting(false)}
            onSeeked={seeked}
            onEnded={over}
            onVolumeChange={e => setMuted(e.currentTarget.muted)}
            onError={() => {
              // Taking a source away, or changing it, says so too
              if (!video.current?.error) return;
              if (live.streamed) {
                plain();
                return;
              }
              clearTimeout(live.timer);
              setFailed(true);
              setPhase('rest');
            }}
          />
          <img src={still} alt="" loading="lazy" width="1920" height="1080" />
          {(phase === 'opening' || phase === 'closing') && !calm() && (
            <span className="cover" aria-hidden="true">
              {cells.map((r, i) => (
                <i key={i} style={/** @type {any} */ ({ '--at': r })} />
              ))}
            </span>
          )}
          <Making on={slow} palette={INKS} />
          {!open && (
            <div className="start">
              {failed && <p role="alert">The film didn’t load.</p>}
              <Button kind="main" onClick={start}>
                {failed ? 'Try again' : seen ? 'Play again' : 'Play'}
              </Button>
            </div>
          )}
        </div>
        <Marks open={open} />
      </div>
      <Grow>
        {open && (
          <div className="player">
            <Button onClick={toggle}>{playing ? 'Pause' : 'Play'}</Button>
            <div className="rule" ref={rule}>
              <input
                type="range"
                min="0"
                max={LENGTH}
                step="0.1"
                defaultValue="0"
                aria-label="Place in the film"
                aria-valuetext={`${clock(secs)} of ${clock(LENGTH)}`}
                onPointerDown={hold}
                onChange={drag}
              />
            </div>
            <span className="data">
              {clock(secs)} / {clock(LENGTH)}
            </span>
            <Button
              aria-pressed={muted}
              onClick={() => {
                video.current.muted = !video.current.muted;
              }}
            >
              Mute
            </Button>
            <Button onClick={fill}>Full screen</Button>
          </div>
        )}
      </Grow>
      <p className="elsewhere">
        <a
          className="link"
          href={YOUTUBE}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => video.current.pause()}
        >
          Watch on YouTube
        </a>
      </p>
    </section>
  );
}
// Every block down, or gone: the last starts after `blocks` and takes `block`
const COVER = (time.blocks[0] + time.block[0]) * 1000;
