// Timings from the phone copy of the mockup (2026-12-22): only the copy served from this Mac over home
// Wi-Fi (port 5443) records, and only to that server. What a press costs on a real phone cannot be
// imitated here, and guessing at it went wrong twice.
import { subscribeRenderLog } from '../render/renderOffThread';

const ON = typeof location !== 'undefined' && location.port === '5443';
let run = null;
let renders = [];
if (ON) {
  try {
    localStorage.setItem('cf-debug:render', '1');
  } catch {
    // private browsing: phases and frames still record
  }
  subscribeRenderLog(l => (renders = l.slice()));
}

export function logPress(what) {
  if (!ON) return;
  if (run) send();
  const t0 = performance.now();
  const at = performance.timeOrigin + t0;
  const mine = { what, t0, at, marks: [], gaps: [] };
  run = mine;
  let last = t0;
  requestAnimationFrame(function step() {
    if (run !== mine) return;
    const t = performance.now();
    if (t - last > 30) mine.gaps.push(`${Math.round(last - t0)}+${Math.round(t - last)}`);
    last = t;
    if (t - t0 < 6000) requestAnimationFrame(step);
    else send();
  });
}
export const logMark = name => run?.marks.push(`${name}@${Math.round(performance.now() - run.t0)}`);

function send() {
  const { what, at, marks, gaps } = run;
  run = null;
  const made = renders
    .filter(r => r.at > at)
    .map(r => `${r.size}@${Math.round(r.at - at)} wait${r.wait} ${r.phases}`);
  const body = JSON.stringify({ what, marks, gaps, made, page: location.hash });
  fetch('/__perf', { method: 'POST', body }).catch(() => {});
}
