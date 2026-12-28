import React, { useEffect, useRef, useState } from 'react';
import { Button } from './ui';

// The cover as it will be posted, cut as a profile grid cuts it (the middle 3:4 of a 9:16 frame).
/**
 * @param {{ width: number, height: number, drawKey: string, draw: () => Promise<CanvasImageSource | null>,
 *   own: boolean, note: string, disabled: boolean, onUse: () => void, onReset: () => void, onDownload: () => void }} props
 *   `drawKey`: everything the picture depends on, or '' while it can't be drawn. `draw`: that picture.
 */
export default function Cover({
  width,
  height,
  drawKey,
  draw,
  own,
  note,
  disabled,
  onUse,
  onReset,
  onDownload
}) {
  const ref = useRef(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const [drawn, setDrawn] = useState(''); // the key of the picture showing
  const [failed, setFailed] = useState(''); // the key of one that could not be drawn
  const shownHeight = Math.min(height, (width * 4) / 3);

  // After a moment's quiet, so typing in a field does not draw one for every letter
  useEffect(() => {
    if (!drawKey) return;
    let gone = false;
    const id = setTimeout(async () => {
      try {
        const picture = await drawRef.current();
        const canvas = ref.current;
        if (gone || !picture || !canvas) return;
        const g = canvas.getContext('2d');
        const h = (canvas.width * height) / width;
        g.imageSmoothingQuality = 'high';
        g.drawImage(picture, 0, (canvas.height - h) / 2, canvas.width, h);
        setDrawn(drawKey);
      } catch (e) {
        console.error('[ad builder] cover preview failed', e);
        if (!gone) setFailed(drawKey);
      }
    }, 250);
    return () => {
      gone = true;
      clearTimeout(id);
    };
  }, [drawKey, width, height]);

  const current = !!drawKey && drawn === drawKey;
  const broken = !!drawKey && failed === drawKey;
  return (
    <div className="flex items-start gap-4">
      <canvas
        ref={ref}
        width={360}
        height={Math.round((360 * shownHeight) / width)}
        role="img"
        aria-label="The cover"
        className="w-36 shrink-0 bg-(--raise)"
        style={{ opacity: current ? 1 : 0.4 }}
      />
      <div className="flex min-w-0 flex-col items-start gap-2">
        <p className="text-sm text-(--fg)">{own ? 'The frame you chose.' : note}</p>
        <p className="mb-1 text-xs text-(--dim)">
          {broken
            ? 'The preview couldn’t be drawn.'
            : 'To change it, stop the video on a frame you like.'}
        </p>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onUse}>
          Use this frame
        </Button>
        {own && (
          <Button size="sm" variant="ghost" onClick={onReset}>
            Reset
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={disabled} onClick={onDownload}>
          Download
        </Button>
      </div>
    </div>
  );
}
