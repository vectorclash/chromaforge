// A stand-in for the film's track until Aaron's Orrery song: a slow kick, hats, soft seventh chords, a
// tick for every letter typed and a pluck for every group of shapes that lands. Not for the film.
const hz = m => 440 * 2 ** ((m - 69) / 12);
const CHORDS = [
  [41, 57, 60, 64, 67],
  [40, 55, 59, 62, 66],
  [38, 53, 57, 60, 64],
  [43, 55, 59, 62, 65]
];
const PLUCKS = [72, 76, 79, 83, 84, 79, 76, 74];

/** All times in seconds. `beatFrom`: when the kick comes in; `hush`: [from, to] without it. */
export async function standIn({ seconds, beat, types, locks, stars, beatFrom, hush, drop }) {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  const tone = (at, freq, gain, long, type = 'triangle', attack = 0.004, to = null) => {
    if (at >= seconds) return;
    const [o, g] = [ctx.createOscillator(), ctx.createGain()];
    o.type = /** @type {OscillatorType} */ (type);
    o.frequency.setValueAtTime(freq, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + long * 0.4);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + long);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + long);
  };
  const hiss = ctx.createBuffer(1, rate * 0.06, rate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / d.length) * 7);
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 7500;
  high.connect(out);
  const tick = (at, gain) => {
    const [n, g] = [ctx.createBufferSource(), ctx.createGain()];
    n.buffer = hiss;
    g.gain.value = gain;
    n.connect(g).connect(high);
    n.start(at);
  };
  types.forEach((t, i) => {
    tick(t, 0.5);
    tone(t, hz(PLUCKS[i % 8] - 12), 0.16, 0.5);
  });
  locks.forEach((t, i) => tone(t, hz(PLUCKS[(i * 3) % 8]), 0.2, 1.2));
  stars.forEach(t => tick(t, 0.45));
  const bar = 4 * beat;
  for (let n = 1; n * bar < seconds; n++)
    CHORDS[n % 4].forEach((m, i) =>
      tone(n * bar, hz(m), i ? 0.045 : 0.16, bar * 1.15, i ? 'sawtooth' : 'sine', i ? 0.25 : 0.02)
    );
  for (let t = beatFrom; t < seconds - beat; t += beat) {
    if (t > hush[0] - 0.01 && t < hush[1] - 0.01) continue;
    tone(t, 130, 0.7, 0.4, 'sine', 0.003, 42);
    tick(t + beat / 2, 0.16);
  }
  [29, 41, 53, 60, 64, 67, 72].forEach(m =>
    tone(drop, hz(m), m < 45 ? 0.5 : 0.09, 5, m < 45 ? 'sine' : 'sawtooth', 0.01)
  );
  return ctx.startRendering();
}
