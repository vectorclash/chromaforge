import React from 'react';
import { Segmented } from './ui';

// The ad builder's Flight quality section (flightQuality.js): how the flight is rendered in every
// export. (Not FlightQuality.jsx: macOS's case-insensitive filesystem would resolve
// ./flightQuality to it -- the PostCopy/postText trap.)

function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-(--dim)">{label}</span>
      {children}
    </div>
  );
}

// `blurs`: this format's flight is blurred (Proof's Reel and Explainer never are). `drawn`: its nebula is a drawn
// style, or the queue may vary it into one. A setting that would do nothing is not shown.
/** @param {{ blurs: boolean, drawn: boolean, value: { nebula: string, stars: string, blur: number, detail?: string }, onChange: (v: any) => void }} props */
export default function FlightQualityPanel({ blurs, drawn, value, onChange }) {
  const set = patch => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-2.5 text-sm">
      <p className="text-xs text-(--dim)">
        How the flight renders in every exported file and post. The preview keeps the site&rsquo;s
        flight so it plays in real time.
      </p>
      <Row label="Nebula">
        <Segmented
          label="Nebula"
          value={value.nebula}
          onChange={nebula => set({ nebula })}
          options={[
            ['site', 'Site'],
            ['high', 'High'],
            ['ultra', 'Ultra'],
            ['blender', 'New']
          ]}
        />
      </Row>
      {drawn && (
        <div>
          <Row label="Style detail">
            <Segmented
              label="Nebula style detail"
              value={value.detail ?? 'standard'}
              onChange={detail => set({ detail })}
              options={[
                ['standard', 'Standard'],
                ['fine', 'Fine']
              ]}
            />
          </Row>
          <p className="mt-1 text-xs text-(--dim)">
            For a drawn nebula (Contours, Lines, Halftone, Columns, Cut paper): Fine follows more of
            the cloud and draws smaller.
          </p>
        </div>
      )}
      <Row label="Stars">
        <Segmented
          label="Stars"
          value={value.stars}
          onChange={stars => set({ stars })}
          options={[
            ['site', 'Site'],
            ['more', 'More'],
            ['deep', 'More + deep']
          ]}
        />
      </Row>
      {blurs && (
        <div>
          <Row label="Flight blur">
            <Segmented
              label="Flight motion blur"
              value={value.blur}
              onChange={blur => set({ blur })}
              options={[
                [0, 'Off'],
                [90, '90°'],
                [180, '180°']
              ]}
            />
          </Row>
        </div>
      )}
    </div>
  );
}
