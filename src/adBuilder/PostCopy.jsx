import React, { useEffect, useRef, useState } from 'react';
import { Button } from './ui';
import { copyText } from '../utils/clipboard';
import { HASHTAG_SETS, captionFor, fullCaption, tagLine } from './postText';

// The caption follows the ad (design name, products; the garment's credit in the explainer) until it is typed into; from then on it is
// the typed text, saved with the ad, until Reset hands it back to the ad.
// The store link lives with the design, in section 1 (ShopLink.jsx).
export default function PostCopy({ design, productNames, captionOpts, post, onChange }) {
  const [copied, setCopied] = useState(null); // 'caption' | null
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const auto = captionFor(design, productNames, captionOpts);
  const caption = post.caption ?? auto;
  const set = HASHTAG_SETS.find(s => s.id === post.tagSet) ?? HASHTAG_SETS[0];

  const copy = async (what, text) => {
    if (!(await copyText(text))) return;
    setCopied(what);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 1500);
  };

  return (
    <>
      <textarea
        value={caption}
        onChange={e => onChange({ ...post, caption: e.target.value })}
        rows={5}
        aria-label="Caption"
        className="w-full resize-y border border-(--line) bg-(--raise) px-2 py-1.5 text-sm"
      />
      {post.caption !== null && post.caption !== auto && (
        <button
          type="button"
          onClick={() => onChange({ ...post, caption: null })}
          className="mt-1 text-xs text-(--dim) hover:text-(--fg)"
        >
          Reset to the ad&rsquo;s caption
        </button>
      )}

      {/* The sets by name; only the chosen one's tags are spelled out, once, underneath. */}
      <p className="mb-1.5 mt-4 text-xs text-(--dim)">
        Hashtags · one set, since Instagram allows 5 per post (caption and first comment together)
      </p>
      <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Hashtags">
        {HASHTAG_SETS.map(s => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={s.id === set.id}
            onClick={() => onChange({ ...post, tagSet: s.id })}
            title={s.hint}
            className={` px-2.5 py-1.5 text-left text-sm ${
              s.id === set.id
                ? 'bg-(--fg) text-(--bg)!'
                : 'text-(--dim) hover:bg-(--raise) hover:text-(--fg)'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-(--dim)">{tagLine(set)}</p>
      <p className="mt-1 text-xs text-(--dim)">{set.hint}</p>

      <div className="mt-3 flex items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => copy('caption', fullCaption(post, design, productNames, captionOpts))}
        >
          {copied === 'caption' ? 'Copied' : 'Copy caption'}
        </Button>
      </div>
    </>
  );
}
