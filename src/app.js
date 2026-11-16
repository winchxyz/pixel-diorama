// The editor: panel controls, playback, file loading and export around the engine.
import { Engine, DEFAULTS } from './engine.js';
import { loadModel, filesFromList } from './loaders.js';
import { GifWriter } from './gif.js';
import { pickAvc, encodeMp4 } from './mp4.js';
import { PRESETS } from './presets.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const stage = $('stage');
const engine = new Engine(canvas);
engine.autoLearn = false;

const state = {
  loaded: false, playing: true, busy: false, t: 0, last: 0, changed: 0,
  name: 'diorama', preset: 'Amber dusk', scale: 4, fps: 30,
};

// ------------------------------------------------------------------ panel
const SECTIONS = [
  { title: 'Look', open: true, rows: [
    { type: 'preset' },
    { type: 'range', key: 'height', label: 'Resolution', min: 90, max: 360, step: 2,
      text: () => `${engine.width} × ${engine.height}` },
    { type: 'select', key: 'aspect', label: 'Frame', options: ['16:9', '1:1', '4:5', '9:16'] },
    { type: 'range', key: 'colors', label: 'Colours', min: 4, max: 48, step: 1 },
    { type: 'range', key: 'dither', label: 'Dither', min: 0, max: 1, step: 0.01 },
  ] },
  { title: 'Colour', rows: [
    { type: 'range', key: 'grade', label: 'Tint', min: 0, max: 1, step: 0.01 },
    { type: 'color', key: 'lightCol', label: 'Light tone' },
    { type: 'color', key: 'darkCol', label: 'Dark tone' },
    { type: 'color', key: 'shadowCol', label: 'Shadow' },
    { type: 'range', key: 'shadowMix', label: 'Shadow tint', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'keep', label: 'Keep accents', min: 0, max: 1, step: 0.01 },
  ] },
  { title: 'Light', rows: [
    { type: 'range', key: 'lightAz', label: 'Direction', min: -180, max: 180, step: 1, unit: '°' },
    { type: 'range', key: 'lightEl', label: 'Height', min: 5, max: 85, step: 1, unit: '°' },
    { type: 'range', key: 'exposure', label: 'Amount', min: 0.4, max: 2, step: 0.01 },
    { type: 'range', key: 'bands', label: 'Steps', min: 2, max: 6, step: 1 },
    { type: 'range', key: 'soft', label: 'Soft steps', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'fill', label: 'Sky fill', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'rim', label: 'Back light', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'creases', label: 'Creases', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'edges', label: 'Edge light', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'outline', label: 'Outline', min: 0, max: 1, step: 0.01 },
  ] },
  { title: 'Stage', rows: [
    { type: 'color', key: 'bg', label: 'Background' },
    { type: 'range', key: 'glow', label: 'Glow', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'particles', label: 'Particles', min: 0, max: 160, step: 1 },
    { type: 'color', key: 'particleCol', label: 'Particle colour' },
    { type: 'check', key: 'base', label: 'Round base' },
  ] },
  { title: 'Camera', rows: [
    { type: 'range', key: 'camEl', label: 'Height', min: 0, max: 70, step: 1, unit: '°' },
    { type: 'range', key: 'zoom', label: 'Zoom', min: 0.5, max: 3, step: 0.01 },
    { type: 'range', key: 'startAngle', label: 'Start angle', min: -180, max: 180, step: 1, unit: '°' },
    { type: 'range', key: 'turns', label: 'Turns', min: 0, max: 3, step: 1 },
    { type: 'range', key: 'push', label: 'Push-in', min: 0, max: 1, step: 0.01 },
    { type: 'range', key: 'seconds', label: 'Loop length', min: 2, max: 30, step: 1, unit: ' s' },
  ] },
];

const sync = [];   // functions that copy engine params back into the controls
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

function change(key, value) {
  engine.set(key, value);
  state.changed = performance.now();
  if (key === 'height' || key === 'aspect') fitCanvas();
}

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
    for (const o of row.options) input.append(new Option(o, o));
    input.addEventListener('change', () => { change(row.key, input.value); syncAll(); });
    sync.push(() => { input.value = engine.params[row.key]; });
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

function buildPanel() {
  const root = $('controls');
  for (const sec of SECTIONS) {
    const d = el('details');
    d.open = !!sec.open;
    d.append(el('summary', null, sec.title));
    const g = el('div', 'group');
    for (const row of sec.rows) g.append(buildRow(row));
    d.append(g);
    root.append(d);
  }
  // export
  const d = el('details');
  d.open = true;
  d.append(el('summary', null, 'Export'));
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
  root.append(d);
  syncAll();
}

function syncAll() { for (const f of sync) f(); }

function applyPreset(name) {
  state.preset = name;
  for (const [k, v] of Object.entries(PRESETS[name])) engine.set(k, v);
  state.changed = performance.now();
  syncAll();
}

// ------------------------------------------------------------------ stage
function fitCanvas() {
  const w = engine.width, h = engine.height;
  const availW = stage.clientWidth - 32, availH = stage.clientHeight - 96;
  let k = Math.min(availW / w, availH / h);
  k = k >= 1 ? Math.floor(k) : k;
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
  // the page around the picture takes the scene background, so there is no frame
  if (stage.dataset.bg !== engine.params.bg) {
    stage.dataset.bg = engine.params.bg;
    stage.style.background = engine.params.bg;
  }
}

// ------------------------------------------------------------------ files
async function openFiles(files) {
  if (!files.length) return;
  toast('Loading the model…');
  try {
    const model = await loadModel(files);
    engine.setModel(model.root, model.animations);
    state.name = model.name.replace(/\.[^.]+$/, '');
    state.loaded = true;
    state.changed = 0;
    canvas.hidden = false;
    $('empty').hidden = true;
    $('transport').hidden = false;
    $('info').textContent = `${model.name} · ${engine.stats.triangles.toLocaleString('en-US')} triangles`;
    fitCanvas();
    toast('');
  } catch (err) {
    console.error(err);
    toast(`Could not read this model: ${err.message}`, 6000);
  }
}

$('file').addEventListener('change', (e) => { openFiles(filesFromList(e.target.files)); e.target.value = ''; });
$('choose').addEventListener('click', () => $('file').click());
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

// drag the picture to turn and tilt the camera, scroll to zoom
let drag = null;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
canvas.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, az: engine.params.startAngle, el: engine.params.camEl };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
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
