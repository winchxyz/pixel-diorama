// Renders frames of a model through the real page in headless Chromium.
//
//   node tools/shot.mjs <model path> <out dir> [frames=1] [json params] [scale=4]
//
// Needs the local server (node tools/serve.mjs) and a playwright-core install;
// set PLAYWRIGHT to its folder if it is not resolvable from here.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const [model, outDir, framesArg, paramsArg, scaleArg] = process.argv.slice(2);
const frames = Number(framesArg || 1);
// params: JSON text, or @file.json to read it from a file
const params = !paramsArg ? {} : JSON.parse(paramsArg.startsWith('@') ? fs.readFileSync(paramsArg.slice(1), 'utf8') : paramsArg);
const scale = Number(scaleArg || 4);
const port = process.env.PORT || 5187;

fs.mkdirSync(outDir, { recursive: true });
// GPU=1 runs the installed Google Chrome on the graphics card: many times faster on big scenes
const browser = await chromium.launch(process.env.GPU
  ? { channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] }
  : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.pd && window.pd.ready);
const url = `http://127.0.0.1:${port}/local/${model.replace(/\\/g, '/')}`;
// "lamps" and "smoke" in the params are placed the way a click would place them:
// each has x, y in picture coordinates (-1..1, y up) plus any of its own settings.
const info = await page.evaluate(async ([u, name, p]) => {
  const { lamps = [], smoke = [], fx = [], then = {}, ...look } = p;
  await window.pd.loadUrl(u, name);
  window.pd.setParams(look);
  const e = window.pd.engine;
  e.lights = [];
  e.fx = [];
  e.render(look.t ?? 0);
  const missed = [];
  for (const { x, y, ...v } of lamps) { const hit = e.pick(x, y); if (hit) e.addLamp(hit, v); else missed.push([x, y]); }
  for (const { x, y, ...v } of smoke) { const hit = e.pick(x, y); if (hit) e.addSmoke(hit, v); else missed.push([x, y]); }
  for (const { x, y, kind, ...v } of fx) { const hit = e.pick(x, y); if (hit) e.addFx(kind, hit, v); else missed.push([x, y]); }
  // "then" is applied after placing, so x and y above can be read off an unzoomed frame
  window.pd.setParams(then);
  window.pd.refresh();
  return { setup: e.getSetup(), ...window.pd.info(), clips: e.clipNames(), lamps: e.lights.length, smoke: e.fx.length, missed };
}, [url, path.basename(model), params]);
const { setup, ...brief } = info;
console.log(JSON.stringify(brief));
// SETUP=<file> keeps the finished setup (look, lamps, smoke, camera) as JSON
if (process.env.SETUP) fs.writeFileSync(process.env.SETUP, JSON.stringify(setup, null, 1));
for (let i = 0; i < frames; i++) {
  const t = frames === 1 ? (params.t ?? 0) : i / frames;
  const data = await page.evaluate(([tt, s]) => window.pd.framePng(tt, s), [t, scale]);
  fs.writeFileSync(path.join(outDir, `f_${String(i).padStart(4, '0')}.png`), Buffer.from(data.split(',')[1], 'base64'));
}
await browser.close();
