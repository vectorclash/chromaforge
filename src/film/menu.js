// The explainer film's settings menu: one control on screen at a time, played on the beat, over a
// piece that is really being remade by the app's generator on every frame (it takes 2-5ms). How it
// is drawn is a look (menuLooks.js); this is the performance they all show.
import { generateArtwork } from '../render/generateArtwork';
import { STUDIO_DEFAULT_GEOMETRY_SETTINGS } from '../render/designSettings';
import { PALETTE_PRESETS } from '../render/palettePresets';
import { resolveDesignPalette } from '../render/resolvedPalette';
import { prepareNebula, drawNebula } from '../render/nebula';
import LinearGradient from '../components/Canvas/LinearGradient';
import StarField from '../components/Canvas/StarField';
import GeometricShape from '../components/Canvas/GeometricShape';
import { LOOKS, loadMenuFonts } from './menuLooks';

const STYLES = ['lattice', 'mosaic', 'flower', 'golden'];
export const MENU_BEATS = 24;

// Each control's turn: the beat it arrives, and what it does on which beat of its own
const TURNS = [
  { at: 0, kind: 'style', name: 'STYLE', steps: [[0, 0], [1.5, 1], [3, 2], [4.5, 3]] },
  { at: 6, kind: 'slider', name: 'SYMMETRY', key: 'coherence', keys: [[0, 0], [1, 0], [1.75, 0.35], [2.5, 0.35], [3.25, 0.7], [3.75, 0.7], [4.75, 1]], note: ['ONE FIGURE,', 'FROM LOOSE TO EXACT'] },
  { at: 12, kind: 'slider', name: 'SHAPES', key: 'density', keys: [[0, 1], [1, 1], [2, 0.2], [2.5, 0.2], [4.25, 1]], note: ['HOW MANY PIECES', 'IT IS MADE OF'] },
  { at: 18, kind: 'colors', name: 'COLORS', steps: [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]] }
];

// For the placeholder sound: a note on every step and every landing of a slider
export const MENU_HITS = {
  shapes: TURNS.flatMap(t => (t.steps ? t.steps.map(k => t.at + k[0]) : [t.at, ...t.keys.slice(2).map(k => t.at + k[0])])),
  stars: Array.from({ length: MENU_BEATS * 2 }, (_, i) => i / 2)
};

const clamp01 = x => Math.min(1, Math.max(0, x));
const swing = x => (x < 0.5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4);

function along(keys, b) {
  if (b <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b1, v1] = keys[i];
    const [b0, v0] = keys[i - 1];
    if (b <= b1) return v0 + (v1 - v0) * swing(clamp01((b - b0) / (b1 - b0)));
  }
  return keys[keys.length - 1][1];
}
const stepAt = (steps, b) => Math.max(0, steps.filter(([at]) => b >= at).length - 1);

/** @param {{ seed: string, colors?: string[] }} design */
export async function createMenu(design, { width: W, height: H, bpm = 80, look = 'cut' }) {
  await loadMenuFonts();
  const beat = 60 / bpm;
  const { seed } = design;
  const own = design.colors ?? [];
  const pick = name => PALETTE_PRESETS.find(p => p.name === name)?.colors;
  const palettes = [own, ...['Plasma', 'Spectrum', 'Diamonds', 'Chromaforge'].map((n, i) => pick(n) ?? PALETTE_PRESETS[i].colors)];
  const make = (geometry, colors) =>
    generateArtwork(seed, W, H, colors, {
      geometry: { ...STUDIO_DEFAULT_GEOMETRY_SETTINGS, chance: 1, finish: 'none', nebulaAmount: 'full', ...geometry }
    });

  // Everything but the geometry is the same whatever the shapes do, so it is drawn once a palette
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };
  const under = [];
  for (const colors of palettes) {
    const cfg = make({ style: 'mosaic' }, colors);
    await prepareNebula(cfg);
    const back = canvas();
    const g = back.getContext('2d');
    g.drawImage(LinearGradient(cfg.gradientBackgroundConfig), 0, 0);
    drawNebula(g, cfg);
    under.push({ back, stars: StarField(cfg.starFieldConfig), palette: resolveDesignPalette(cfg) });
  }

  /** What is being made at beat `b`: the settings, which palette, and the control in hand. */
  function stateAt(b) {
    const index = Math.max(0, TURNS.filter(t => b >= t.at).length - 1);
    const turn = TURNS[index];
    const local = b - turn.at;
    const settings = { style: 'mosaic', coherence: 1, density: 1 };
    let colors = 0;
    let selected = 0;
    let value = 0;
    let hitAt = turn.at;
    if (turn.kind === 'style') {
      selected = stepAt(turn.steps, local);
      hitAt = turn.at + turn.steps[selected][0];
      settings.style = STYLES[selected];
      settings.coherence = 0.6;
    } else if (turn.kind === 'slider') {
      value = along(turn.keys, local);
      settings[turn.key] = value;
    } else {
      selected = stepAt(turn.steps, local);
      hitAt = turn.at + turn.steps[selected][0];
      colors = selected;
    }
    return { index, turn, settings, colors, selected, value, hitAt };
  }

  const art = canvas();
  const next = canvas();
  let last = { key: '', shapes: [] };
  function paint(c, st) {
    const cfg = make(st.settings, palettes[st.colors]);
    const g = c.getContext('2d');
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.drawImage(under[st.colors].back, 0, 0);
    const layers = [
      () => {
        g.globalCompositeOperation = cfg.secondBlend;
        g.drawImage(under[st.colors].stars, 0, 0);
      },
      () => {
        g.globalCompositeOperation = cfg.thirdBlend;
        g.drawImage(GeometricShape(cfg.geometryConfig), 0, 0);
      }
    ];
    if (cfg.starsOnTop) layers.reverse();
    layers.forEach(f => f());
    return cfg.geometryConfig.shapes;
  }
  const keyOf = st => JSON.stringify([st.settings, st.colors]);

  // A few shapes worth pointing at: big enough to see, clear of the edges and of each other
  function targets(shapes) {
    const found = [];
    for (let i = shapes.length - 1; i >= 0 && found.length < 3; i--) {
      const pts = shapes[i].points;
      const x = ((W / 2 - (pts[0][1] + pts[1][1] + pts[2][1]) / 3) * 1920) / W;
      const y = ((H / 2 + (pts[0][0] + pts[1][0] + pts[2][0]) / 3) * 1080) / H;
      const r = (Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) * 1080) / H;
      if (r < 60 || x < 260 || x > 1640 || y < 330 || y > 690) continue;
      if (found.some(f => Math.hypot(f.x - x, f.y - y) < 420)) continue;
      found.push({ id: i + 1, x, y, r, color: shapes[i].colors[0] });
    }
    return found;
  }

  function draw(g, t) {
    const b = Math.min(t / beat, MENU_BEATS - 1e-6);
    const st = stateAt(b);
    const sinceHit = (b - st.hitAt) * beat;
    const key = keyOf(st);
    if (last.key !== key) last = { key, shapes: paint(art, st) };
    let shown = art;
    // A new style or palette cuts in as a run of hard-edged columns, not a fade
    const cut = 0.22;
    if (st.turn.kind !== 'slider' && sinceHit < cut && st.hitAt > 0) {
      paint(next, stateAt(st.hitAt - 1e-4));
      const n = next.getContext('2d');
      n.globalCompositeOperation = 'source-over';
      const cols = 12;
      for (let i = 0; i < cols; i++) {
        const p = clamp01((sinceHit - (i / cols) * cut * 0.6) / (cut * 0.4));
        const x = Math.floor((i * W) / cols);
        const w = Math.ceil(W / cols);
        const h = Math.ceil(H * Math.ceil(p * 3) / 3);
        if (h) n.drawImage(art, x, i % 2 ? H - h : 0, w, h, x, i % 2 ? H - h : 0, w, h);
      }
      shown = next;
    }
    const L = LOOKS[look] ?? LOOKS.cut;
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    if (!L.ownsFrame) g.drawImage(shown, 0, 0);
    g.save();
    g.scale(W / 1920, H / 1080);
    L.draw(
      g,
      {
        index: st.index,
        count: TURNS.length,
        kind: st.turn.kind,
        name: st.turn.name,
        note: st.turn.note ?? ['', ''],
        options: STYLES,
        selected: st.selected,
        value: st.value,
        // Where the control stands on its own range, whatever kind it is
        track: st.turn.kind === 'slider' ? st.value : 1 - st.selected / (st.turn.steps.length - 1),
        palette: under[st.colors].palette,
        seed,
        shapeCount: last.shapes.length,
        targets: targets(last.shapes),
        sinceStart: b * beat,
        sinceControl: (b - st.turn.at) * beat,
        sinceHit
      },
      shown
    );
    g.restore();
  }

  for (const b of [0.2, 1.6, 7, 13, 19]) draw(next.getContext('2d'), b * beat);
  last = { key: '', shapes: [] };
  return { width: W, height: H, seconds: MENU_BEATS * beat, draw, dispose() {} };
}
