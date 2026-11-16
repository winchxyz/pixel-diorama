// Exports a loop through the editor's own export buttons, without opening a window:
//   node tools/export.mjs <model path> <out dir> <PNG|GIF|Video> [json params]
// Uses the installed Google Chrome so the video is real H.264.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const [model, outDir, kind = 'Video', paramsArg] = process.argv.slice(2);
const params = paramsArg ? JSON.parse(paramsArg) : {};
const port = process.env.PORT || 5187;
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome', args: ['--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.pd && window.pd.ready);
await page.setInputFiles('#file', model);
await page.waitForFunction(() => window.pd.info().loaded);
await page.evaluate((p) => window.pd.setParams(p), params);
if (params.scale) await page.selectOption('details:last-of-type select >> nth=0', String(params.scale));
if (params.fps) await page.selectOption('details:last-of-type select >> nth=1', String(params.fps));
const [dl] = await Promise.all([
  page.waitForEvent('download', { timeout: 600000 }),
  page.click(`button.export:text-is("${kind}")`),
]);
const file = path.join(outDir, params.name ? params.name + path.extname(dl.suggestedFilename()) : dl.suggestedFilename());
await dl.saveAs(file);
console.log(file, fs.statSync(file).size, 'bytes');
await browser.close();
