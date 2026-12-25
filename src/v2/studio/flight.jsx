// The animation: a flight through the piece. It plays under the plate, which opens onto it.
import React, { useEffect, useState } from 'react';
import Animation3DPreview from '../../components/Animation3DPreview';
import { RAMP_FLOOR_3D, rampTime } from '../../utils/speedRamp';
import { logoFor } from './files';
import { Shutter } from '../parts';

/** @param {{ design: any, flight: any, paused: boolean, onPause: (on: boolean) => void, frozen?: boolean, onUp: (design: any) => void }} props */
export function Flight({ design, flight, paused, onPause, frozen = false, onUp }) {
  const [broken, setBroken] = useState('');
  const [mark, setMark] = useState(null);
  useEffect(() => {
    if (!flight.logo) {
      setMark(null);
      return undefined;
    }
    let on = true;
    logoFor(design, flight.seconds).then(
      m => on && setMark(m),
      () => {}
    );
    return () => {
      on = false;
    };
  }, [design, flight.logo, flight.seconds]);
  if (broken) return <p className="flight-note flight-broken shutter">{broken}</p>;
  return (
    <div className="flight" data-paused={paused}>
      <Animation3DPreview
        design={design}
        cycleDuration={flight.seconds}
        speedRamp={flight.ramp}
        logoMark={mark}
        paused={paused || frozen}
        onClick={() => onPause(!paused)}
        onInitError={err => {
          setBroken(
            err?.webglUnavailable
              ? 'Animations need WebGL, which this browser doesn’t have on.'
              : 'We couldn’t load the animation. Reloading the page should fix it.'
          );
          onUp(design);
        }}
        onSceneReady={() => onUp(design)}
      />
      <Shutter>{paused && <span className="data flight-note shutter">Paused</span>}</Shutter>
    </div>
  );
}

// Where the camera is through one loop: the ramp's own curve
export function RampPlot({ ramp }) {
  const d = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    return `${i ? 'L' : 'M'}${(t * 100).toFixed(1)} ${(96 - (ramp ? rampTime(t, 1, RAMP_FLOOR_3D) : t) * 92).toFixed(1)}`;
  }).join('');
  return (
    <svg className="plot" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
