// End-to-end check of the editor in headless Chromium:
//   node tools/uitest.mjs <model path> <out dir>
// Opens the page, loads a model through the real file input, moves controls,
// runs all three exports and saves page screenshots plus the exported files.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const [model, outDir] = process.argv.slice(2);
const port = process.env.PORT || 5187;
fs.mkdirSync(outDir, { recursive: true });

// CHANNEL=chrome runs the installed Google Chrome, which can encode H.264
const browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push(e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.pd && window.pd.ready);
await page.screenshot({ path: path.join(outDir, 'ui_empty.png') });

await page.setInputFiles('#file', model);
await page.waitForFunction(() => window.pd.info().loaded);
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(outDir, 'ui_loaded.png') });

// open every section, switch the preset, shorten the loop for the export checks
await page.evaluate(() => { for (const d of document.querySelectorAll('details')) d.open = true; });
await page.selectOption('#controls select', 'Violet ruin');
await page.evaluate(() => { window.pd.setParams({ seconds: 2, height: 180 }); });
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(outDir, 'ui_open.png'), fullPage: false });

const save = async (label) => {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 120000 }),
    page.click(`button.export:text-is("${label}")`),
  ]);
  const file = path.join(outDir, dl.suggestedFilename());
  await dl.saveAs(file);
  await page.waitForFunction(() => !document.querySelector('button.export').disabled);
  console.log(label, '->', path.basename(file), fs.statSync(file).size, 'bytes |', await page.textContent('#status'));
};
await save('PNG');
await save('GIF');
await save('Video');

await page.setViewportSize({ width: 390, height: 800 });
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, 'ui_phone.png') });
console.log('problems:', problems.length ? problems : 'none');
await browser.close();
