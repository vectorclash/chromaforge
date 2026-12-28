import React from 'react';
import { Button, Toggle } from './ui';
import {
  MAX_SLIDES,
  SLIDE_LABELS,
  CLIP_LENGTHS,
  OBJECT_SHARES,
  everyAngleSlides,
  singlePhotoSlides,
  flightOptions,
  makeSlide
} from './feedPost';

function Choice({ value, options, onChange, label }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={` px-2 py-1 text-sm tabular-nums ${
            value === v
              ? 'bg-(--fg) text-(--bg)!'
              : 'text-(--dim) hover:bg-(--raise) hover:text-(--fg)'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// A flight's options: the selected flight slide's, or the Flight mode's. Each change rebuilds the
// preview's scene.
// `length` replaces the seconds choice, for the Flight mode with music: { label, value, options,
// onChange, note }.
export function FlightOptions({
  slide,
  design,
  onChange,
  title = 'Flight clip',
  boxed = true,
  length = null
}) {
  const o = flightOptions(slide, design);
  const set = patch => onChange({ ...slide, ...patch });
  return (
    <div className={`flex flex-col gap-3 text-sm ${boxed ? 'mt-3  bg-(--raise) p-3' : ''}`}>
      {title && <p className="text-xs text-(--dim)">{title}</p>}
      <div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-(--dim)">{length?.label ?? 'Length'}</span>
          <Choice
            label="Flight clip length"
            value={length ? length.value : o.seconds}
            options={length ? length.options : CLIP_LENGTHS.map(n => [n, `${n}s`])}
            onChange={length ? length.onChange : seconds => set({ seconds })}
          />
        </div>
        {length?.note && <p className="mt-1 text-xs text-(--dim)">{length.note}</p>}
      </div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-(--dim)">Speed ramp</p>
          <p className="text-xs text-(--dim)">
            {o.ramp ? 'Slows to a near stop at the loop seam.' : 'Constant speed.'}
          </p>
        </div>
        <Toggle
          className="shrink-0"
          on={o.ramp}
          onClick={() => set({ ramp: !o.ramp })}
          aria-label="Speed ramp"
        />
      </div>
      <div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-(--dim)">Objects</span>
          <Choice
            label="Share of plates carrying geometry"
            value={o.objects}
            options={OBJECT_SHARES.map(n => [n, `${Math.round(n * 100)}%`])}
            onChange={objects => set({ objects })}
          />
        </div>
        <p className="mt-1 text-xs text-(--dim)">
          How many of the flight&rsquo;s plates carry geometry; more also fills out the cage.
        </p>
      </div>
    </div>
  );
}

// The slides of a feed post, in order. Photos come from the products above; the rest are made
// from the design. Two starting points match the two shapes of post: every angle (a carousel) and
// a single photo standing in its own artwork (one image).
// `auto`: every angle, its photo slides following the products until a slide is added, moved or removed.
export default function FeedSlides({
  slides,
  auto,
  onChange,
  photos,
  labelOf,
  index,
  onSelect,
  design
}) {
  const full = slides.length >= MAX_SLIDES;
  const move = (i, d) => {
    const next = [...slides];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
    onSelect(i + d);
  };
  const remove = i => {
    onChange(slides.filter((_, k) => k !== i));
    onSelect(Math.max(0, Math.min(index, slides.length - 2)));
  };
  const add = s => {
    onChange([...slides, s]);
    onSelect(slides.length);
  };
  const urls = photos.map(p => p.url);

  return (
    <>
      <p className="mb-1.5 text-xs text-(--dim)">Start from</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={auto}
          onClick={() => (onChange(everyAngleSlides(urls), true), onSelect(0))}
        >
          Every angle
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => (onChange(singlePhotoSlides(urls[0])), onSelect(0))}
          title="One photo set into its own artwork, posted as a single image"
        >
          One photo
        </Button>
      </div>
      {auto && (
        <p className="mt-1.5 text-xs text-(--dim)">
          Photos you add to the products join the slides, until you change the slides yourself.
        </p>
      )}

      <ol className="mt-3 flex flex-col gap-1">
        {slides.map((s, i) => (
          <li
            key={s.id}
            className={`flex items-center gap-2  px-2 py-1.5 text-sm ${
              i === index ? 'bg-(--fg) text-(--bg)!' : 'text-(--dim) hover:bg-(--raise)'
            }`}
          >
            <button
              type="button"
              className="min-w-0 flex-1 truncate text-left"
              onClick={() => onSelect(i)}
            >
              <span className="mr-2 inline-block w-4 text-right tabular-nums text-(--dim)">
                {i + 1}
              </span>
              {s.type === 'photo' ? labelOf(s.url) : SLIDE_LABELS[s.type]}
              {s.type === 'flight' && <span className="text-(--dim)"> · video</span>}
            </button>
            <button
              type="button"
              aria-label="Move up"
              disabled={i === 0}
              onClick={() => move(i, -1)}
              className="px-1 text-(--dim) hover:text-(--fg) disabled:opacity-30"
            >
              ↑
            </button>
            <button
              type="button"
              aria-label="Move down"
              disabled={i === slides.length - 1}
              onClick={() => move(i, 1)}
              className="px-1 text-(--dim) hover:text-(--fg) disabled:opacity-30"
            >
              ↓
            </button>
            <button
              type="button"
              aria-label="Remove slide"
              onClick={() => remove(i)}
              className="px-1 text-(--dim) hover:underline"
            >
              ×
            </button>
          </li>
        ))}
      </ol>
      {!slides.length && <p className="text-xs text-(--dim)">No slides yet.</p>}
      {slides[index]?.type === 'flight' && (
        <FlightOptions
          slide={slides[index]}
          design={design}
          onChange={s =>
            onChange(
              slides.map((x, i) => (i === index ? s : x)),
              auto
            )
          }
        />
      )}

      <p className="mb-1.5 mt-4 text-xs text-(--dim)">
        Add a slide{' '}
        {full && <span className="ad-wrong/90">· Instagram takes at most {MAX_SLIDES}</span>}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {['art', 'macro', 'flight', 'seed'].map(type => (
          <button
            key={type}
            type="button"
            disabled={full}
            onClick={() => add(makeSlide(type))}
            className=" bg-(--raise) px-2.5 py-1 text-sm text-(--dim) hover:bg-(--raise) hover:text-(--fg) disabled:opacity-40"
          >
            + {SLIDE_LABELS[type]}
          </button>
        ))}
      </div>
      {photos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {photos.map(p => (
            <button
              key={p.url}
              type="button"
              disabled={full}
              onClick={() => add(makeSlide('photo', p.url))}
              title={`Add ${labelOf(p.url)}`}
              className="h-14 w-14 overflow-hidden bg-(--raise) ring-1 ring-(--line) hover:ring-(--line) disabled:opacity-40"
            >
              <img src={p.url} alt="" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      )}
      {!photos.length && (
        <p className="mt-2 text-xs text-(--dim)">
          Product photos chosen above can be added as slides.
        </p>
      )}
    </>
  );
}
