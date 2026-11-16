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
const params = paramsArg ? JSON.parse(paramsArg) : {};
const scale = Number(scaleArg || 4);
const port = process.env.PORT || 5187;

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.pd && window.pd.ready);
const url = `http://127.0.0.1:${port}/local/${model.replace(/\\/g, '/')}`;
const info = await page.evaluate(async ([u, name, p]) => {
  await window.pd.loadUrl(u, name);
  window.pd.setParams(p);
  return window.pd.info();
}, [url, path.basename(model), params]);
console.log(JSON.stringify(info));
for (let i = 0; i < frames; i++) {
  const t = frames === 1 ? (params.t ?? 0) : i / frames;
  const data = await page.evaluate(([tt, s]) => window.pd.framePng(tt, s), [t, scale]);
  fs.writeFileSync(path.join(outDir, `f_${String(i).padStart(4, '0')}.png`), Buffer.from(data.split(',')[1], 'base64'));
}
await browser.close();
