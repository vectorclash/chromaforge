import React, { useEffect } from 'react';
import { Button, onTop } from './ui';

// Every long render's progress, where it can be seen (2026-11-22, Aaron: the stock export "should
// probably have some sort of bar indicator that's more visible so you know what's going on"). The
// exports used to report in one line of small text in the side panel, which is usually scrolled
// somewhere else by the time a render is under way. This is pinned to the top of the preview column
// (under the header, over the paused preview; the bottom holds the transport), and the tab's title
// carries the percentage, so a render can be watched from another tab. Rendered into document.body: the panel is `will-change: transform`, which makes it
// the containing block of anything `fixed` inside it.

/**
 * @param {{ label: string, progress?: number | null, detail?: string | null, onAction?: (() => void) | null,
 *   actionLabel?: string, tone?: 'busy' | 'warn' | 'done', stack?: number }} props
 *   `progress` 0..1, or null for a phase with no measure (the bar then runs a segment across).
 *   `onAction`: a button beside the percentage -- Cancel while running, Dismiss once done.
 *   `stack`: 1 sits under another bar (the queue's, under an export of this page's own).
 */
export default function ExportProgress({
  label,
  progress = null,
  detail = null,
  onAction = null,
  actionLabel = 'Cancel',
  tone = 'busy',
  stack = 0
}) {
  const pct = progress == null ? null : Math.max(0, Math.min(100, Math.round(progress * 100)));
  useEffect(() => {
    const base = document.title.replace(/^\d+% · /, '');
    document.title = pct == null || tone === 'done' ? base : `${pct}% · ${base}`;
    return () => {
      document.title = document.title.replace(/^\d+% · /, '');
    };
  }, [pct, tone]);
  return onTop(
    <div
      role="status"
      aria-live="polite"
      style={stack ? { top: `calc(4.5rem + ${stack} * 6.25rem)` } : undefined}
      className="export-progress fixed top-18 z-50 -translate-x-1/2 border border-(--line) bg-(--bg) px-4 py-3 text-sm "
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className={tone === 'warn' ? 'ad-wrong' : 'min-w-0 truncate '}>{label}</span>
        <span className="flex items-center gap-3">
          {pct != null && <span className=" tabular-nums text-(--fg)">{pct}%</span>}
          {onAction && (
            <Button size="sm" variant="ghost" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden bg-(--raise)">
        {pct == null ? (
          <div key="sweep" className="export-progress-indeterminate h-full w-1/3 " />
        ) : (
          // keyed apart from the sweep, or React reuses that element and the fill grows from its width
          <div
            key="fill"
            className="export-progress-fill h-full transition-[width] duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
      {detail && <p className="mt-1.5 text-xs tabular-nums text-(--dim)">{detail}</p>}
    </div>
  );
}
