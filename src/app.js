// The editor: panel controls, playback, file loading and export around the engine.
import { Engine, DEFAULTS, MAX_LAMPS, RIFT_STYLES, WEATHER } from './engine.js';
import { loadModel, filesFromList } from './loaders.js';
import { GifWriter } from './gif.js';
import { pickAvc, encodeMp4 } from './mp4.js';
import { PRESETS } from './presets.js';
import { SAMPLES, sampleUrl } from './samples.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const stage = $('stage');
const engine = new Engine(canvas);
engine.autoLearn = false;

const state = {
  loaded: false, playing: true, busy: false, t: 0, last: 0, changed: 0,
  name: 'diorama', preset: 'Amber dusk', scale: 4, fps: 30,
  placing: null,   // waits for a click on the scene: { done(hit) }
  selected: null,  // the lamp or smoke source whose controls are open
  moving: null,    // the one being dragged by its marker
  saveKey: '',
  tab: 'Look',
};

// ------------------------------------------------------------------ panel
const SECTIONS = [
  { tab: 'Look', title: 'Picture', rows: [
    { type: 'preset' },
    { type: 'range', key: 'height', label: 'Resolution', min: 90, max: 360, step: 2,
      text: () => `${engine.width} × ${engine.height}` },
    { type: 'select', key: 'aspect', label: 'Frame', options: ['16:9', '1:1', '4:5', '9:16'] },
    { type: 'range', key: 'colors', label: 'Colours', min: 4, max: 48, step: 1 },
    { type: 'range', key: 'dither', label: 'Dither', min: 0, max: 1, step: 0.01 },
  ] },
  { tab: 'Look', title: 'Colour', rows: [
    { type: 'range', key: 'grade', label: 'Tint', min: 0, max: 1, step: 0.01 },
    { type: 'color', key: 'lightCol', label: 'Light tone' },
    { type: 'color', key: 'darkCol', label: 'Dark tone' },
    { type: 'color', key: 'shadowCol', label: 'Shadow' },
    { type: 'range', key: 'shadowMix', label: 'Shadow tint', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'keep', label: 'Keep accents', min: 0, max: 1, step: 0.01 },
  ] },
  { tab: 'Light', title: 'Daylight', rows: [
    { type: 'range', key: 'lightAz', label: 'Direction', min: -180, max: 180, step: 1, unit: '°' },
    { type: 'range', key: 'lightEl', label: 'Height', min: 5, max: 85, step: 1, unit: '°' },
    { type: 'range', key: 'daylight', label: 'Daylight', min: 0, max: 1.5, step: 0.01 },
    { type: 'range', key: 'exposure', label: 'Sun', min: 0, max: 2, step: 0.01 },
    { type: 'range', key: 'bands', label: 'Steps', min: 2, max: 6, step: 1 },
    { type: 'range', key: 'soft', label: 'Soft steps', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'fill', label: 'Sky fill', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'rim', label: 'Back light', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'creases', label: 'Creases', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'edges', label: 'Edge light', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'outline', label: 'Outline', min: 0, max: 1, step: 0.01 },
  ] },
  { tab: 'Light', title: 'Stage', rows: [
    { type: 'color', key: 'bg', label: 'Background' },
    { type: 'range', key: 'glow', label: 'Ground glow', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'bloom', label: 'Bloom', min: 0, max: 1, step: 0.01 },
    { type: 'check', key: 'base', label: 'Round base' },
  ] },
  { tab: 'Light', title: 'Sky', rows: [
    { type: 'range', key: 'sky', label: 'Sky', min: 0, max: 1, step: 0.01 },
    { type: 'color', key: 'skyCol', label: 'Sky colour' },
    { type: 'range', key: 'stars', label: 'Stars', min: 0, max: 1, step: 0.01 },
  ] },
  { tab: 'Scene', items: 'lamps' },
  { tab: 'Scene', items: 'fx' },
  { tab: 'Scene', title: 'Weather', rows: [
    { type: 'select', key: 'particleMove', label: 'Kind', options: WEATHER,
      after: (kind) => { for (const [k, v] of Object.entries(WEATHER_LOOKS[kind])) engine.set(k, v); } },
    { type: 'range', key: 'particles', label: 'Amount', min: 0, max: 400, step: 1 },
    { type: 'color', key: 'particleCol', label: 'Colour' },
    { type: 'range', key: 'particleSize', label: 'Size', min: 1, max: 3, step: 1, unit: ' px' },
    { type: 'range', key: 'wind', label: 'Wind', min: -1, max: 1, step: 0.01 },
  ] },
  { tab: 'Scene', title: 'Fog', rows: [
    { type: 'range', key: 'fog', label: 'Fog', min: 0, max: 1, step: 0.01 },
    { type: 'color', key: 'fogCol', label: 'Colour' },
    { type: 'range', key: 'fogHeight', label: 'Height', min: 0.03, max: 1.5, step: 0.01 },
  ] },
  { tab: 'Camera', title: 'Motion', show: () => engine.clips.length > 0, rows: [
    { type: 'select', key: 'clip', label: 'Clip', options: () => ['All', ...engine.clipNames()] },
    { type: 'range', key: 'animSpeed', label: 'Speed', min: 0.25, max: 3, step: 0.05 },
  ] },
  { tab: 'Camera', title: 'Camera', rows: [
    { type: 'select', key: 'lens', label: 'Lens', options: ['Perspective', 'Isometric'] },
    { type: 'range', key: 'camEl', label: 'Height', min: 0, max: 70, step: 1, unit: '°' },
    { type: 'range', key: 'zoom', label: 'Zoom', min: 0.5, max: 3, step: 0.01 },
    { type: 'range', key: 'startAngle', label: 'Start angle', min: -180, max: 180, step: 1, unit: '°' },
    { type: 'range', key: 'turns', label: 'Turns', min: 0, max: 3, step: 1 },
    { type: 'range', key: 'push', label: 'Push-in', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'seconds', label: 'Loop length', min: 2, max: 30, step: 1, unit: ' s' },
  ] },
];

// What each kind of weather starts with; every value stays editable.
const WEATHER_LOOKS = {
  Dust: { particles: 24, particleCol: '#ffd978', particleSize: 1 },
  Fireflies: { particles: 28, particleCol: '#d8ff7a', particleSize: 1 },
  Petals: { particles: 60, particleCol: '#ffc2d4', particleSize: 1 },
  Leaves: { particles: 60, particleCol: '#d9822b', particleSize: 2 },
  Snow: { particles: 220, particleCol: '#ffffff', particleSize: 1 },
  Rain: { particles: 200, particleCol: '#a9c8ea', particleSize: 1 },
  Embers: { particles: 50, particleCol: '#ff9a3c', particleSize: 1 },
};

// The effects on offer: a name, the kind behind it and where its values start.
const FX_PRESETS = {
  Smoke: ['Smoke', {}],
  Steam: ['Smoke', { color: '#ffffff', amount: 0.5, height: 0.25, spread: 0.09, strands: 3 }],
  Campfire: ['Fire', { size: 0.22, sparks: 0.7, power: 1.5 }],
  Torch: ['Fire', { size: 0.1, sparks: 0.3, power: 1 }],
  Candle: ['Fire', { size: 0.045, sparks: 0, power: 0.5 }],
  'Claw marks': ['Rift', { style: 'Claws' }],
  Crack: ['Rift', { style: 'Crack', color: '#ff7a1e' }],
  Portal: ['Rift', { style: 'Portal', color: '#a05cff', size: 0.35, sparks: 0.6 }],
  Sparkles: ['Sparkles', {}],
  'Light beam': ['Beam', {}],
};
const is = (...kinds) => (it) => kinds.includes(it.kind);

// Things placed on the scene by a click. Each kind gets a panel section with one block per item.
const ITEMS = {
  lamps: {
    title: 'Lamps', add: 'Add lamp', hint: 'Click the scene where the lamp goes.',
    list: () => engine.lights, max: MAX_LAMPS,
    make: (hit) => engine.addLamp(hit),
    fields: [
      { type: 'select', key: 'kind', label: 'Kind', options: ['Lamp', 'Water'] },
      { type: 'color', key: 'color', label: 'Colour' },
      { type: 'range', key: 'power', label: 'Power', min: 0, max: 4, step: 0.01 },
      { type: 'range', key: 'range', label: 'Reach', min: 0.2, max: 4, step: 0.01 },
      { type: 'range', key: 'lift', label: 'Lift', min: 0, max: 1.5, step: 0.01 },
      { type: 'range', key: 'flicker', label: 'Flicker', min: 0, max: 1, step: 0.01, when: (it) => it.kind === 'Lamp' },
      { type: 'check', key: 'shadow', label: 'Shadows', when: (it) => it.kind === 'Lamp' },
    ],
  },
  fx: {
    title: 'Effects', add: 'Add effect…', hint: 'Click the scene where it goes.',
    list: () => engine.fx, max: 12,
    presets: FX_PRESETS,
    make: (hit, name) => engine.addFx(FX_PRESETS[name][0], hit, { ...FX_PRESETS[name][1], name }),
    fields: [
      { type: 'select', key: 'style', label: 'Shape', options: RIFT_STYLES, when: is('Rift') },
      { type: 'color', key: 'color', label: 'Colour' },
      { type: 'range', key: 'amount', label: 'Amount', min: 0, max: 1, step: 0.01, when: is('Smoke', 'Sparkles', 'Beam') },
      { type: 'range', key: 'size', label: 'Size', min: 0.02, max: 0.8, step: 0.005, when: is('Fire', 'Rift') },
      { type: 'range', key: 'height', label: 'Height', min: 0.05, max: 2, step: 0.01, when: is('Smoke') },
      { type: 'range', key: 'spread', label: 'Curl', min: 0, max: 0.3, step: 0.005, when: is('Smoke') },
      { type: 'range', key: 'spread', label: 'Spread', min: 0.02, max: 0.8, step: 0.01, when: is('Sparkles') },
      { type: 'range', key: 'strands', label: 'Strands', min: 1, max: 3, step: 1, when: is('Smoke') },
      { type: 'range', key: 'length', label: 'Length', min: 0.1, max: 3, step: 0.01, when: is('Beam') },
      { type: 'range', key: 'width', label: 'Width', min: 0.02, max: 0.6, step: 0.01, when: is('Beam') },
      { type: 'range', key: 'turn', label: 'Turn', min: -180, max: 180, step: 1, when: is('Beam', 'Rift') },
      { type: 'range', key: 'tilt', label: 'Slope', min: 5, max: 90, step: 1, when: is('Beam') },
      { type: 'range', key: 'power', label: 'Light', min: 0, max: 4, step: 0.01, when: is('Fire', 'Rift') },
      { type: 'range', key: 'sparks', label: 'Sparks', min: 0, max: 1, step: 0.01, when: is('Fire', 'Rift') },
      { type: 'range', key: 'pulse', label: 'Pulse', min: 0, max: 1, step: 0.01, when: is('Rift') },
      { type: 'check', key: 'shadow', label: 'Shadows', when: is('Fire') },
      { type: 'range', key: 'lift', label: 'Lift', min: 0, max: 1, step: 0.01 },
    ],
  },
};
const itemSections = {};   // kind -> { details, render, list }

const sync = [];   // functions that copy engine params back into the controls
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

function touched() {
  state.changed = performance.now();
  clearTimeout(touched.timer);
  touched.timer = setTimeout(save, 400);
}

function change(key, value) {
  engine.set(key, value);
  touched();
  if (key === 'height' || key === 'aspect') fitCanvas();
}

// The setup of each model is remembered in this browser, under the model's name and size.
function save() {
  if (!state.loaded || !state.saveKey) return;
  try {
    localStorage.setItem(state.saveKey, JSON.stringify({ preset: state.preset, ...engine.getSetup() }));
  } catch { /* storage may be off or full: the editor works without it */ }
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(state.saveKey) || 'null');
    if (!saved) return false;
    engine.setSetup(saved);
    state.preset = saved.preset || 'Custom';
    return true;
  } catch { return false; }
}

// One control for a field of a placed item (a lamp or a smoke source).
function buildField(item, f) {
  const wrap = el('div', 'row');
  const edit = (v) => { item[f.key] = v; engine.paletteDirty = true; touched(); };
  if (f.type === 'range') {
    const top = el('div', 'top');
    const text = (v) => (f.step < 1 ? Number(v).toFixed(2) : String(v));
    const val = el('span', 'val', text(item[f.key]));
    top.append(el('label', null, f.label), val);
    const input = el('input');
    Object.assign(input, { type: 'range', min: f.min, max: f.max, step: f.step });
    input.value = item[f.key];
    input.addEventListener('input', () => { edit(Number(input.value)); val.textContent = text(input.value); });
    wrap.append(top, input);
    return wrap;
  }
  wrap.classList.add('inline');
  wrap.append(el('label', null, f.label));
  let input;
  if (f.type === 'select') {
    input = el('select');
    for (const o of f.options) input.append(new Option(o, o));
    input.value = item[f.key];
    input.addEventListener('change', () => {
      edit(input.value);
      // a water lamp throws its pattern from a distance: right on the surface it is a dot
      if (item.kind === 'Water' && item.lift < 0.3) item.lift = 0.4;
      renderItems();
    });
  } else if (f.type === 'color') {
    input = el('input');
    input.type = 'color';
    input.value = item[f.key];
    input.addEventListener('input', () => edit(input.value));
  } else {
    input = el('input');
    input.type = 'checkbox';
    input.checked = !!item[f.key];
    input.addEventListener('change', () => edit(input.checked));
  }
  wrap.append(input);
  return wrap;
}

function buildItems(kind) {
  const def = ITEMS[kind];
  const d = el('section', 'card');
  d.append(el('h2', null, def.title));
  const g = el('div', 'group');
  d.append(g);
  const render = () => {
    g.replaceChildren();
    const list = def.list();
    list.forEach((item, i) => {
      const block = el('div', 'item');
      const head = el('button', 'itemhead');
      const dot = el('span', 'dot');
      dot.style.background = item.color;
      head.append(dot, el('span', null, `${item.name || item.kind} ${i + 1}`));
      head.setAttribute('aria-expanded', String(state.selected === item));
      head.addEventListener('click', () => { state.selected = state.selected === item ? null : item; renderItems(); });
      block.append(head);
      if (state.selected === item) {
        for (const f of def.fields) if (!f.when || f.when(item)) block.append(buildField(item, f));
        const rm = el('button', null, 'Remove');
        rm.addEventListener('click', () => { engine.remove(item); state.selected = null; touched(); renderItems(); });
        block.append(rm);
      }
      g.append(block);
    });
    const full = !state.loaded || list.length >= def.max;
    const place = (name) => {
      startPlacing(def.hint, (hit) => { state.selected = def.make(hit, name); touched(); renderItems(); });
    };
    if (def.presets) {
      // one list of everything that can be added
      const add = el('select', 'add');
      add.append(new Option(def.add, ''));
      for (const name of Object.keys(def.presets)) add.append(new Option(name, name));
      add.disabled = full;
      add.setAttribute('aria-label', def.add);
      add.addEventListener('change', () => { const name = add.value; add.value = ''; if (name) place(name); });
      g.append(add);
    } else {
      const add = el('button', null, def.add);
      add.disabled = full;
      add.addEventListener('click', () => place());
      g.append(add);
    }
  };
  itemSections[kind] = { render, list: def.list };
  render();
  return d;
}

function renderItems() { for (const s of Object.values(itemSections)) s.render(); }

function buildRow(row) {
  const wrap = el('div', 'row');
  if (row.type === 'preset') {
    wrap.classList.add('inline');
    wrap.append(el('label', null, 'Preset'));
    const sel = el('select');
    for (const name of [...Object.keys(PRESETS), 'Custom']) sel.append(new Option(name, name));
    sel.value = state.preset;
    sel.addEventListener('change', () => { if (PRESETS[sel.value]) applyPreset(sel.value); });
    sync.push(() => { sel.value = state.preset; });
    wrap.append(sel);
    return wrap;
  }
  const custom = () => { if (row.key in PRESETS['Amber dusk']) { state.preset = 'Custom'; sync[0](); } };
  if (row.type === 'range') {
    const top = el('div', 'top');
    const val = el('span', 'val');
    top.append(el('label', null, row.label), val);
    const input = el('input');
    Object.assign(input, { type: 'range', min: row.min, max: row.max, step: row.step });
    const show = () => {
      const v = engine.params[row.key];
      val.textContent = row.text ? row.text() : (row.step < 1 ? v.toFixed(2) : String(v)) + (row.unit || '');
    };
    input.addEventListener('input', () => { change(row.key, Number(input.value)); show(); custom(); });
    sync.push(() => { input.value = engine.params[row.key]; show(); });
    wrap.append(top, input);
    return wrap;
  }
  wrap.classList.add('inline');
  wrap.append(el('label', null, row.label));
  let input;
  if (row.type === 'select') {
    input = el('select');
    const fill = () => {
      const options = typeof row.options === 'function' ? row.options() : row.options;
      if (input.options.length !== options.length || options.some((o, i) => input.options[i].value !== o)) {
        input.replaceChildren(...options.map((o) => new Option(o, o)));
      }
    };
    fill();
    input.addEventListener('change', () => { change(row.key, input.value); row.after?.(input.value); syncAll(); });
    sync.push(() => { fill(); input.value = engine.params[row.key]; });
  } else if (row.type === 'color') {
    input = el('input');
    input.type = 'color';
    input.addEventListener('input', () => { change(row.key, input.value); custom(); });
    sync.push(() => { input.value = engine.params[row.key]; });
  } else {
    input = el('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => change(row.key, input.checked));
    sync.push(() => { input.checked = !!engine.params[row.key]; });
  }
  wrap.append(input);
  return wrap;
}

const TABS = ['Look', 'Light', 'Scene', 'Camera', 'Save'];
const panes = {};

function showTab(name) {
  state.tab = name;
  for (const t of TABS) {
    panes[t].pane.hidden = t !== name;
    panes[t].button.setAttribute('aria-selected', String(t === name));
  }
}

function buildPanel() {
  const root = $('controls');
  for (const name of TABS) {
    const button = el('button', null, name);
    button.setAttribute('role', 'tab');
    button.addEventListener('click', () => showTab(name));
    $('tabs').append(button);
    const pane = el('div', 'pane');
    pane.setAttribute('role', 'tabpanel');
    root.append(pane);
    panes[name] = { button, pane };
  }
  // templates lead the Look tab
  const tpl = el('section', 'card');
  tpl.append(el('h2', null, 'Templates'));
  const tiles = el('div', 'tiles');
  buildTiles(tiles);
  tpl.append(tiles);
  panes.Look.pane.append(tpl);
  for (const sec of SECTIONS) {
    if (sec.items) { panes[sec.tab].pane.append(buildItems(sec.items)); continue; }
    const d = el('section', 'card');
    if (sec.show) sync.push(() => { d.hidden = !sec.show(); });
    d.append(el('h2', null, sec.title));
    const g = el('div', 'group');
    for (const row of sec.rows) g.append(buildRow(row));
    d.append(g);
    panes[sec.tab].pane.append(d);
  }
  // export
  const d = el('section', 'card');
  d.append(el('h2', null, 'Export'));
  const g = el('div', 'group');
  const size = el('div', 'row inline');
  size.append(el('label', null, 'Size'));
  const sizeSel = el('select');
  const fillSizes = () => {
    sizeSel.replaceChildren();
    for (const s of [1, 2, 3, 4, 6, 8]) sizeSel.append(new Option(`${engine.width * s} × ${engine.height * s}`, s));
    sizeSel.value = state.scale;
  };
  sizeSel.addEventListener('change', () => { state.scale = Number(sizeSel.value); });
  sync.push(fillSizes);
  size.append(sizeSel);
  const fps = el('div', 'row inline');
  fps.append(el('label', null, 'Frame rate'));
  const fpsSel = el('select');
  for (const f of [25, 30, 50, 60]) fpsSel.append(new Option(String(f), f));
  fpsSel.value = state.fps;
  fpsSel.addEventListener('change', () => { state.fps = Number(fpsSel.value); });
  fps.append(fpsSel);
  const buttons = el('div', 'buttons');
  const mk = (label, fn) => {
    const b = el('button', 'export', label);
    b.addEventListener('click', () => runExport(fn));
    buttons.append(b);
  };
  mk('PNG', exportPng);
  mk('GIF', exportGif);
  mk('Video', exportVideo);
  const status = el('div', 'muted');
  status.id = 'status';
  g.append(size, fps, buttons, status);
  d.append(g);
  panes.Save.pane.append(d);
  showTab('Look');
  syncAll();
}

function syncAll() { for (const f of sync) f(); }

function applyPreset(name) {
  state.preset = name;
  for (const [k, v] of Object.entries(PRESETS[name])) engine.set(k, v);
  touched();
  syncAll();
}

// ------------------------------------------------------------------ stage
function fitCanvas() {
  const w = engine.width, h = engine.height;
  const availW = stage.clientWidth - 28, availH = stage.clientHeight - 28;
  // the picture always fills the stage, so changing the resolution changes the pixel size, not the picture size
  const k = Math.min(availW / w, availH / h);
  canvas.style.width = `${Math.round(w * k)}px`;
  canvas.style.height = `${Math.round(h * k)}px`;
}

function toast(text, ms = 0) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = !text;
  clearTimeout(toast.timer);
  if (text && ms) toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

function tick(now) {
  requestAnimationFrame(tick);
  if (!state.loaded || state.busy) { state.last = now; return; }
  const dt = Math.min((now - state.last) / 1000, 0.1);
  state.last = now;
  if (state.playing) {
    state.t = (state.t + dt / engine.params.seconds) % 1;
    $('scrub').value = state.t;
  }
  if (engine.paletteDirty && now - state.changed > 160) engine.learn();
  engine.render(state.t);
  updateMarks();
  // the page around the picture takes the scene background, so there is no frame
  if (stage.dataset.bg !== engine.params.bg) {
    stage.dataset.bg = engine.params.bg;
    stage.style.background = engine.params.bg;
  }
}

// ------------------------------------------------------------------ files
function adopt(model, setup = null) {
  save();
  engine.setModel(model.root, model.animations);
  state.name = model.name.replace(/\.[^.]+$/, '');
  state.saveKey = `pixel-diorama:${model.name}:${engine.stats.triangles}`;
  state.selected = null;
  state.loaded = true;
  state.changed = 0;
  state.credit = setup?.credit || '';
  if (restore()) {
    // the look saved for this model wins
  } else if (setup) {
    engine.setSetup(setup);
    state.preset = setup.preset || 'Custom';
  } else {
    // a model that moves by itself is framed as a still scene; a still one turns in front of the camera
    const moves = engine.clips.length > 0;
    engine.setAll({
      ...engine.params, turns: moves ? 0 : 1, push: moves ? 0 : 0.2,
      lens: moves ? 'Isometric' : 'Perspective', panX: 0, panY: 0, zoom: 1,
    });
  }
  canvas.hidden = false;
  $('empty').hidden = true;
  $('transport').hidden = false;
  $('info').textContent = state.credit
    || `${model.name} · ${engine.stats.triangles.toLocaleString('en-US')} triangles`;
  $('goSave').disabled = false;
  syncAll();
  renderItems();
  fitCanvas();
}

async function openFiles(files) {
  if (!files.length) return;
  toast('Loading the model…');
  try {
    adopt(await loadModel(files));
    toast('');
  } catch (err) {
    console.error(err);
    toast(`Could not read this model: ${err.message}`, 6000);
  }
}

$('file').addEventListener('change', (e) => { openFiles(filesFromList(e.target.files)); e.target.value = ''; });
$('choose').addEventListener('click', () => $('file').click());
$('goSave').addEventListener('click', () => showTab('Save'));

// Templates: models that ship with the editor, with lamps and smoke already placed.
async function openSample(id = SAMPLES[0].id) {
  toast('Loading the template…');
  try {
    const [model, setup] = await Promise.all([
      loadModel([{ name: `${id}.glb`, url: sampleUrl(id, 'glb') }]),
      fetch(sampleUrl(id, 'json')).then((r) => r.json()),
    ]);
    adopt(model, setup);
    toast('');
  } catch (err) {
    console.error(err);
    toast(`Could not load the template: ${err.message}`, 6000);
  }
}

// one picture button per template, on the start screen and in the Look tab
function buildTiles(root) {
  for (const s of SAMPLES) {
    const b = el('button', 'tile');
    const img = el('img');
    Object.assign(img, { src: sampleUrl(s.id, 'png'), alt: '', width: 133, height: 133, loading: 'lazy' });
    b.append(img, el('span', null, s.title));
    b.addEventListener('click', () => openSample(s.id));
    root.append(b);
  }
}
buildTiles($('templates'));

// the live star count, asked for at most once an hour
(function stars() {
  const show = (n) => {
    if (!(n >= 0)) return;
    $('stars').textContent = n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
    $('stars').hidden = false;
  };
  let seen = [];
  try { seen = (localStorage.getItem('pixel-diorama.stars') || '').split('|'); } catch { /* no storage */ }
  if (seen.length === 2 && Date.now() - Number(seen[1]) < 3600000) { show(Number(seen[0])); return; }
  fetch('https://api.github.com/repos/winchxyz/pixel-diorama', { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j && typeof j.stargazers_count === 'number') {
        show(j.stargazers_count);
        try { localStorage.setItem('pixel-diorama.stars', `${j.stargazers_count}|${Date.now()}`); } catch { /* no storage */ }
      } else if (seen.length === 2) show(Number(seen[0]));
    })
    .catch(() => { if (seen.length === 2) show(Number(seen[0])); });
})();
$('open').addEventListener('click', () => $('file').click());
window.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drag'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) stage.classList.remove('drag'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  stage.classList.remove('drag');
  openFiles(filesFromList(e.dataTransfer.files));
});
window.addEventListener('resize', fitCanvas);

$('play').addEventListener('click', () => {
  state.playing = !state.playing;
  $('play').textContent = state.playing ? 'Pause' : 'Play';
  $('play').setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
});
$('scrub').addEventListener('input', (e) => { state.t = Number(e.target.value); });

// ------------------------------------------------------------------ placing
// a point of the page as picture coordinates: -1..1, y up
const pictureXY = (e) => {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2];
};

function startPlacing(hint, done) {
  state.placing = { done };
  canvas.classList.add('placing');
  toast(`${hint} Esc cancels.`);
}

function stopPlacing() {
  state.placing = null;
  canvas.classList.remove('placing');
  toast('');
}

window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.placing) stopPlacing(); });

// a small ring marks every lamp and smoke source while its section is open; drag it to move the thing
const markEls = new Map();
function makeMark(item) {
  const m = el('button', 'mark-ring');
  m.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.selected = item;
    state.moving = item;
    m.setPointerCapture(e.pointerId);
    renderItems();
  });
  m.addEventListener('pointermove', (e) => {
    if (state.moving !== item) return;
    const hit = engine.pick(...pictureXY(e));
    if (!hit) return;
    item.at = hit.at;
    item.n = hit.n;
    engine.paletteDirty = true;
    touched();
  });
  const end = () => { if (state.moving === item) state.moving = null; };
  m.addEventListener('pointerup', end);
  m.addEventListener('pointercancel', end);
  $('marks').append(m);
  return m;
}

function updateMarks() {
  const r = canvas.getBoundingClientRect();
  const s = stage.getBoundingClientRect();
  const live = new Set();
  for (const sec of Object.values(itemSections)) {
    if (state.tab !== 'Scene') continue;
    sec.list().forEach((item, i) => {
      live.add(item.id);
      if (!markEls.has(item.id)) markEls.set(item.id, makeMark(item));
      const m = markEls.get(item.id);
      const p = engine.project(item);
      m.hidden = !p.inside;
      m.style.left = `${r.left - s.left + p.x * r.width}px`;
      m.style.top = `${r.top - s.top + p.y * r.height}px`;
      m.style.setProperty('--c', item.color);
      m.classList.toggle('on', state.selected === item);
      m.setAttribute('aria-label', `${item.name || item.kind} ${i + 1}: drag to move`);
    });
  }
  for (const [id, m] of markEls) if (!live.has(id)) { m.remove(); markEls.delete(id); }
}

// drag the picture to turn and tilt the camera, Shift-drag or right-drag to slide the frame, scroll to zoom
let drag = null;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (state.placing) {
    const hit = engine.pick(...pictureXY(e));
    if (!hit) { toast('Click on the model itself. Esc cancels.'); return; }
    const { done } = state.placing;
    stopPlacing();
    done(hit);
    return;
  }
  drag = {
    x: e.clientX, y: e.clientY, az: engine.params.startAngle, el: engine.params.camEl,
    panX: engine.params.panX, panY: engine.params.panY, slide: e.shiftKey || e.button !== 0,
  };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('dblclick', () => { change('panX', 0); change('panY', 0); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (drag.slide) {
    // one screen pixel of drag moves the scene by one screen pixel
    const k = (engine.pxWorld * engine.height) / canvas.getBoundingClientRect().height;
    change('panX', drag.panX - (e.clientX - drag.x) * k);
    change('panY', drag.panY + (e.clientY - drag.y) * k);
    return;
  }
  let az = drag.az - (e.clientX - drag.x) * 0.4;
  az = ((((az + 180) % 360) + 360) % 360) - 180;
  change('startAngle', Math.round(az));
  change('camEl', Math.round(clamp(drag.el + (e.clientY - drag.y) * 0.25, 0, 70)));
  syncAll();
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  change('zoom', Number(clamp(engine.params.zoom * Math.exp(-e.deltaY * 0.001), 0.5, 3).toFixed(2)));
  syncAll();
}, { passive: false });

// ------------------------------------------------------------------ export
const pause = () => new Promise((r) => setTimeout(r, 0));
const status = (text) => { $('status').textContent = text; };

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function frameCanvas(t, scale) {
  const w = engine.width, h = engine.height;
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  small.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(engine.readFrame(t)), w, h), 0, 0);
  const big = document.createElement('canvas');
  big.width = w * scale;
  big.height = h * scale;
  const ctx = big.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, big.width, big.height);
  return big;
}

async function runExport(fn) {
  if (!state.loaded || state.busy) return;
  state.busy = true;
  for (const b of document.querySelectorAll('button.export')) b.disabled = true;
  try {
    await fn();
  } catch (err) {
    console.error(err);
    status(`Export failed: ${err.message}`);
  }
  for (const b of document.querySelectorAll('button.export')) b.disabled = false;
  state.busy = false;
}

async function exportPng() {
  const blob = await new Promise((r) => frameCanvas(state.t, state.scale).toBlob(r, 'image/png'));
  download(blob, `${state.name}.png`);
  status('PNG saved.');
}

async function exportGif() {
  const delay = Math.max(2, Math.round(100 / state.fps));   // GIF time is in 1/100 s
  const n = Math.max(2, Math.round((engine.params.seconds * 100) / delay));
  const scale = Math.min(state.scale, 4);
  const gif = new GifWriter(engine.width, engine.height, scale);
  for (let i = 0; i < n; i++) {
    gif.addFrame(engine.readFrame(i / n), delay);
    if (i % 3 === 0) { status(`GIF: frame ${i + 1} of ${n}`); await pause(); }
  }
  const bytes = gif.finish();
  download(new Blob([bytes], { type: 'image/gif' }), `${state.name}.gif`);
  status(`GIF saved, ${(bytes.length / 1048576).toFixed(1)} MB.`);
}

async function exportVideo() {
  // exact frame timing when the browser can encode H.264 itself
  const fps = state.fps;
  const count = Math.round(engine.params.seconds * fps);
  const config = await pickAvc(engine.width * state.scale, engine.height * state.scale, fps);
  if (config) {
    const blob = await encodeMp4({
      config, fps, count,
      frameAt: (i) => frameCanvas(i / count, state.scale),
      onProgress: (i) => status(`Video: frame ${i + 1} of ${count}`),
    });
    download(blob, `${state.name}.mp4`);
    status(`Video saved, ${(blob.size / 1048576).toFixed(1)} MB.`);
    return;
  }
  // otherwise record the canvas in real time
  const types = ['video/mp4;codecs=avc1.640028', 'video/webm;codecs=vp9', 'video/webm']
    .filter((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  // a browser may claim a format and still record nothing, so fall through until one works
  for (const mime of types) {
    const blob = await recordLoop(mime);
    if (blob.size > 1000) {
      const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
      download(blob, `${state.name}.${ext}`);
      status(`Video saved as .${ext}.`);
      return;
    }
  }
  throw new Error('this browser cannot record video');
}

async function recordLoop(mime) {
  const fps = state.fps;
  const n = Math.round(engine.params.seconds * fps);
  const first = frameCanvas(0, state.scale);
  const out = document.createElement('canvas');
  out.width = first.width;
  out.height = first.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(first, 0, 0);
  const stream = out.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 24e6 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });
  rec.start();
  const start = performance.now();
  for (let i = 0; i < n; i++) {
    ctx.drawImage(frameCanvas(i / n, state.scale), 0, 0);
    track.requestFrame();
    if (i % 5 === 0) status(`Video: frame ${i + 1} of ${n} (records in real time)`);
    const wait = start + ((i + 1) * 1000) / fps - performance.now();
    await new Promise((r) => setTimeout(r, Math.max(0, wait)));
  }
  rec.stop();
  await stopped;
  track.stop();
  return new Blob(chunks, { type: mime.split(';')[0] });
}

// ------------------------------------------------------------------ start
buildPanel();
applyPreset(state.preset);
fitCanvas();
requestAnimationFrame(tick);

// Hooks for automated checks (tools/shot.mjs).
window.pd = {
  ready: true,
  engine,
  async loadUrl(url, name) { await openFiles([{ name, url }]); },
  loadObject(root, animations = [], name = 'test.glb') { adopt({ root, animations, name }); },
  openSample,
  showTab,
  refresh() { syncAll(); renderItems(); },
  setParams(p) {
    if (p.preset && PRESETS[p.preset]) applyPreset(p.preset);
    engine.setAll({ ...engine.params, ...p });
    syncAll();
    fitCanvas();
  },
  info: () => ({ w: engine.width, h: engine.height, ...engine.stats, loaded: state.loaded, palette: engine.palette.length }),
  framePng: (t, scale) => frameCanvas(t, scale).toDataURL('image/png'),
  freeze(t) { state.playing = false; state.t = t; },
};
export { DEFAULTS };
