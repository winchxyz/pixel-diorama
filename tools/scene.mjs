// Checks the scene features (lamps, water light, smoke, glass, clips, isometric lens) on a
// scene built in the page from boxes. It is a functional check, not a picture to show anyone.
//
//   node tools/scene.mjs <out dir> [frames=4]
//
// Needs the local server (node tools/serve.mjs) and PLAYWRIGHT pointing at playwright-core.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright-core');
const [outDir, framesArg] = process.argv.slice(2);
const frames = Number(framesArg || 4);
const port = process.env.PORT || 5187;

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
let problems = 0;
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { problems++; console.log('[page]', m.text()); } });
page.on('pageerror', (e) => { problems++; console.log('[pageerror]', e.message); });
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.pd && window.pd.ready);

const info = await page.evaluate(async () => {
  const THREE = await import('three');
  const root = new THREE.Group();
  const box = (w, h, d, color, x, y, z, extra = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, ...extra }));
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };
  box(4, 0.2, 3, 0x6f7f86, 0, -0.1, 0);                 // street
  box(4, 3, 0.2, 0x39505c, 0, 1.5, -1.4);               // wall
  box(1.6, 0.5, 0.7, 0x2f4a55, -0.6, 0.25, -0.9);       // counter
  box(1.5, 0.8, 0.6, 0x9fe8ff, -0.6, 0.9, -0.9, { transparent: true, opacity: 0.2 });   // tank glass
  box(1.5, 0.05, 0.6, 0x66ffd0, -0.6, 1.33, -0.9, { emissive: 0x66ffd0, emissiveIntensity: 2 }); // tank lamp
  box(0.3, 0.3, 0.3, 0xcc4433, 1.2, 0.15, 0.2);         // stool
  box(0.25, 0.25, 0.25, 0xd8d8d8, 1.3, 0.75, -0.9);     // pot
  box(0.18, 0.26, 0.18, 0xff7a3c, 1.6, 2.0, -1.1, { emissive: 0xff7a3c, emissiveIntensity: 2 }); // lantern
  const fish = box(0.16, 0.08, 0.05, 0xff5a2a, -0.9, 0.9, -0.9);
  fish.name = 'fish';
  const walker = box(0.3, 0.9, 0.3, 0xe8e2d4, -0.4, 0.45, 0.1);
  walker.name = 'walker';
  const clips = [
    new THREE.AnimationClip('swim', 4, [new THREE.VectorKeyframeTrack('fish.position', [0, 2, 4],
      [-1.1, 0.9, -0.9, -0.1, 1.05, -0.9, -1.1, 0.9, -0.9])]),
    new THREE.AnimationClip('sway', 2, [new THREE.VectorKeyframeTrack('walker.scale', [0, 1, 2],
      [1, 1, 1, 1, 1.08, 1, 1, 1, 1])]),
  ];
  window.pd.loadObject(root, clips, 'feature-check.glb');
  window.pd.setParams({ preset: 'Night street', height: 200, aspect: '1:1', camEl: 32, startAngle: 40, colors: 32, dither: 0.4 });
  const e = window.pd.engine;
  e.lights = [];
  e.fx = [];
  e.render(0);   // sets the camera, which the picks below look through
  const water = e.addLamp(e.pick(-0.15, -0.35), { kind: 'Water', color: '#4fffd2', power: 1.6, range: 2.5, lift: 0.5 });
  const lamp = e.addLamp(e.pick(0.55, 0.45), { color: '#ff9a4a', power: 1.4, range: 1.2, lift: 0.15, flicker: 0.6 });
  const smoke = e.addSmoke(e.pick(0.42, 0.05), { height: 0.6 });
  // one of every other effect, with weather, fog and a sky
  const put = (kind, x, y, v) => { const hit = e.pick(x, y); return hit && e.addFx(kind, hit, v); };
  const fx = [
    put('Fire', 0.1, -0.3, { size: 0.2 }),
    put('Rift', -0.05, 0.05, { style: 'Claws', size: 0.25 }),
    put('Rift', 0.3, -0.4, { style: 'Portal', color: '#a05cff', size: 0.2 }),
    put('Rift', 0.0, 0.4, { style: 'Crack', color: '#ff7a1e', size: 0.25 }),
    put('Sparkles', -0.3, -0.2, { amount: 1 }),
    put('Beam', 0.25, 0.3, { lift: 0.05, length: 1.4, amount: 0.6 }),
  ];
  window.pd.setParams({ particleMove: 'Snow', particles: 150, particleCol: '#ffffff', fog: 0.5, sky: 0.8, stars: 0.5 });
  window.pd.refresh();
  return { ...window.pd.info(), lens: e.params.lens, turns: e.params.turns, clip: e.params.clip,
    placed: [!!water, !!lamp, !!smoke], fx: fx.filter(Boolean).length, glass: e.glass.length };
});
console.log(JSON.stringify(info));

// every frame of a loop must differ from its neighbour (things move) and the loop must close
const shots = [];
for (let i = 0; i < frames; i++) {
  const data = await page.evaluate(([t]) => window.pd.framePng(t, 3), [i / frames]);
  shots.push(data);
  fs.writeFileSync(path.join(outDir, `f_${String(i).padStart(4, '0')}.png`), Buffer.from(data.split(',')[1], 'base64'));
}
const wrap = await page.evaluate(() => window.pd.framePng(1, 3));
console.log(JSON.stringify({ moves: shots[0] !== shots[1], closes: wrap === shots[0], problems }));

// the panel: add a lamp by a click on the scene, turn it into a water lamp, drag its marker, remove the smoke
const count = () => page.evaluate(() => ({ lamps: window.pd.engine.lights.length, smoke: window.pd.engine.fx.length }));
await page.evaluate(() => window.pd.freeze(0));
await page.click('#tabs button:text-is("Scene")');
await page.click('button:text-is("Add lamp")');
const view = await page.locator('#view').boundingBox();
await page.mouse.click(view.x + view.width * 0.5, view.y + view.height * 0.72);
const afterAdd = await count();
await page.selectOption('.item select', 'Water');
const kind = await page.evaluate(() => window.pd.engine.lights.at(-1).kind);
const before = await page.evaluate(() => window.pd.engine.lights.at(-1).at.slice());
const mark = await page.locator('.mark-ring.on').boundingBox();
await page.mouse.move(mark.x + 7, mark.y + 7);
await page.mouse.down();
await page.mouse.move(mark.x + 60, mark.y + 20, { steps: 4 });
await page.mouse.up();
const after = await page.evaluate(() => window.pd.engine.lights.at(-1).at.slice());
await page.click('.itemhead:has-text("Smoke 1")');
await page.click('button:text-is("Remove")');
const afterRemove = await count();
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(outDir, 'page.png') });

// the setup comes back when the same model is opened again
const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pixel-diorama:')));
console.log(JSON.stringify({
  afterAdd, kind, moved: before.join() !== after.join(), afterRemove, saved, marks: await page.locator('.mark-ring').count(),
  problems,
}));
await browser.close();
