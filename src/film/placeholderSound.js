// A stand-in for the film's song: a pluck on every lock, a tick on every star wave and a chord on the
// drop, so the assembly shot can be judged against notes before there is any music. Not for the film.
const SCALE = [57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

export async function placeholderSound({ hits, beat, drop, seconds }) {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  const tone = (at, midi, gain, ring, type = 'triangle', attack = 0.004) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = /** @type {OscillatorType} */ (type);
    o.frequency.value = hz(midi);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + ring);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + ring);
  };
  hits.shapes.forEach((b, i) => tone(b * beat, SCALE[(i * 3) % SCALE.length], 0.4, 1.4));
  const noise = ctx.createBuffer(1, rate * 0.05, rate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / d.length) * 7);
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 7000;
  high.connect(master);
  hits.stars.forEach(b => {
    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.connect(high);
    n.start(b * beat);
  });
  if (drop != null) for (const m of [33, 45, 57, 60, 64, 67, 71]) tone(drop, m, m < 50 ? 0.5 : 0.16, 4.5, m < 50 ? 'sine' : 'sawtooth', 0.01);
  return ctx.startRendering();
}
