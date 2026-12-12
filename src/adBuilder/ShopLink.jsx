import React, { useEffect, useRef, useState } from 'react';
import Button from '../components/ui/Button';
import { copyText } from '../utils/clipboard';
import { shopLink, tagSlug } from './postText';

// A link opening already wearing the chosen design (`?id=`): the homepage (its hero loads the id
// itself), the shop, or one product page (lib/linkedDesign.js). For an ad's Shop Now button. The target is saved with the ad
// (`post.linkTarget`); `adProductIds` (the products this ad shows) are offered first, and the first
// of them is the default.
// It is tagged for tracking by default (utm_source=instagram, a campaign, and the ad's name as
// utm_content), so the visits an ad sends are recorded as its own: `post.linkTag` false turns that
// off, `post.linkCampaign` names the campaign (default: the format and month, e.g.
// explainer-2026-12).
export default function ShopLink({ design, post, onChange, catalog = [], adProductIds = [], format = 'reel', adName = '' }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const target = post.linkTarget ?? adProductIds[0] ?? 'shop';
  const tagged = post.linkTag !== false;
  const defaultCampaign = `${format === 'explain' ? 'explainer' : format}-${new Date().toISOString().slice(0, 7)}`;
  const campaign = tagSlug(post.linkCampaign) || defaultCampaign;
  const url = shopLink(design, target, tagged ? { campaign, content: tagSlug(adName) } : null);
  const linkable = Boolean(design?.id);
  const nameOf = p => p.title.replace(/^All-Over Print\s*/, '');
  const adProducts = adProductIds.map(id => catalog.find(c => c.id === id)).filter(Boolean);
  const otherProducts = catalog.filter(c => !adProductIds.includes(c.id));

  const copy = async () => {
    if (!(await copyText(url))) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="mt-4">
      <p className="mb-1.5 text-xs text-neutral-500">Link · opens on this design</p>
      <div className="flex items-center gap-2">
        <select
          value={String(target)}
          onChange={e => {
            const v = e.target.value;
            onChange({ ...post, linkTarget: v === 'shop' || v === 'home' ? v : Number(v) });
          }}
          aria-label="Link goes to"
          className="min-w-0 flex-1 rounded-md border border-white/15 bg-neutral-900 px-2 py-1.5 text-sm"
        >
          <option value="home">The homepage</option>
          <option value="shop">The shop (every product)</option>
          {adProducts.length > 0 && (
            <optgroup label="In this ad">
              {adProducts.map(p => (
                <option key={p.id} value={p.id}>
                  {nameOf(p)}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={adProducts.length ? 'Other products' : 'Products'}>
            {otherProducts.map(p => (
              <option key={p.id} value={p.id}>
                {nameOf(p)}
              </option>
            ))}
          </optgroup>
        </select>
        <Button size="sm" variant="ghost" onClick={copy} disabled={!linkable}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <input
        readOnly
        value={linkable ? url : ''}
        placeholder="Pick a saved design above"
        onFocus={e => e.target.select()}
        aria-label="Design link"
        className="mt-1.5 w-full rounded-md border border-white/10 bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-300"
      />
      <div className="mt-2 flex items-center gap-2 text-xs">
        <label className="flex shrink-0 items-center gap-1.5 text-neutral-400">
          <input
            type="checkbox"
            checked={tagged}
            onChange={e => onChange({ ...post, linkTag: e.target.checked })}
          />
          Track as
        </label>
        <input
          value={post.linkCampaign ?? ''}
          placeholder={defaultCampaign}
          disabled={!tagged}
          onChange={e => onChange({ ...post, linkCampaign: e.target.value })}
          onBlur={e => onChange({ ...post, linkCampaign: tagSlug(e.target.value) })}
          aria-label="Campaign name"
          className="min-w-0 flex-1 rounded-md border border-white/10 bg-neutral-950 px-2 py-1 font-mono text-neutral-300 disabled:opacity-40"
        />
      </div>
      {tagged && (
        <p className="mt-1 text-xs text-neutral-500">
          Visits from this link are recorded under this campaign{adName ? ' and the ad’s name' : ''}.
        </p>
      )}
      {design && !linkable && (
        <p className="mt-1 text-xs text-amber-400">
          This design isn&rsquo;t saved, so it can&rsquo;t be linked. Pick one of your saved designs, or save it in the studio first.
        </p>
      )}
    </div>
  );
}
