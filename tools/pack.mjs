// Packs a .gltf folder (scene.gltf + scene.bin + textures) into one small .glb for samples/.
//
//   node tools/pack.mjs <folder with scene.gltf> <out.glb> [json options | @file.json]
//
// Options:
//   max        longest texture side in pixels (default 1024)
//   normals    keep normal maps (default true)
//   materials  { "<material name>": { emissive: false, transmission: false, opaque: true } }
//   drop       [material names]: meshes that use them are removed
//
// The editor reads colour, emissive and normal maps only, so roughness, occlusion and
// transmission maps are left out. Needs ffmpeg on the PATH to resize the pictures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [dir, out, optArg] = process.argv.slice(2);
if (!dir || !out) { console.log('usage: node tools/pack.mjs <folder> <out.glb> [options]'); process.exit(1); }
const opt = !optArg ? {} : JSON.parse(optArg.startsWith('@') ? fs.readFileSync(optArg.slice(1), 'utf8') : optArg);
const max = opt.max || 1024;
const g = JSON.parse(fs.readFileSync(path.join(dir, 'scene.gltf'), 'utf8'));
if ((g.buffers || []).length !== 1) throw new Error('expected one buffer');
const bin = fs.readFileSync(path.join(dir, g.buffers[0].uri));

// ---- materials: keep only what the editor reads
const alphaImages = new Set();
(g.materials || []).forEach((m) => {
  const fix = opt.materials?.[m.name] || {};
  const p = m.pbrMetallicRoughness || (m.pbrMetallicRoughness = {});
  delete p.metallicRoughnessTexture;
  delete m.occlusionTexture;
  if (opt.normals === false) delete m.normalTexture;
  if (m.extensions) {
    delete m.extensions.KHR_materials_specular;
    delete m.extensions.KHR_materials_clearcoat;
    if (fix.transmission === false || m.extensions.KHR_materials_transmission?.transmissionTexture) {
      delete m.extensions.KHR_materials_transmission;
    }
    if (!Object.keys(m.extensions).length) delete m.extensions;
  }
  if (fix.emissive === false) {
    delete m.emissiveTexture;
    delete m.emissiveFactor;
    if (m.extensions) delete m.extensions.KHR_materials_emissive_strength;
  }
  if (fix.opaque) { delete m.alphaMode; delete m.alphaCutoff; }
  if (m.alphaMode && p.baseColorTexture) alphaImages.add(g.textures[p.baseColorTexture.index].source);
});

// ---- meshes of dropped materials
if (opt.drop?.length) {
  const gone = new Set(opt.drop.map((n) => g.materials.findIndex((m) => m.name === n)));
  const empty = new Set();
  g.meshes.forEach((mesh, i) => {
    const left = mesh.primitives.filter((p) => !gone.has(p.material));
    // a mesh with nothing left stays as it is (glTF has no empty meshes), but no node shows it
    if (left.length) mesh.primitives = left; else empty.add(i);
  });
  for (const n of g.nodes) if (empty.has(n.mesh)) delete n.mesh;
}

// ---- textures still in use
const used = new Map();
const keep = (ref) => {
  if (!ref) return;
  if (!used.has(ref.index)) used.set(ref.index, used.size);
  ref.index = used.get(ref.index);
};
for (const m of g.materials || []) {
  keep(m.pbrMetallicRoughness?.baseColorTexture);
  keep(m.emissiveTexture);
  keep(m.normalTexture);
}
const oldTextures = g.textures || [];
const textures = [...used.keys()].map((i) => ({ ...oldTextures[i] }));
const imgMap = new Map();
for (const t of textures) {
  if (!imgMap.has(t.source)) imgMap.set(t.source, imgMap.size);
}

// ---- resize the pictures and append them to the buffer
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pack-'));
const chunks = [bin];
let length = bin.length;
const pad = () => { const r = (4 - (length % 4)) % 4; if (r) { chunks.push(Buffer.alloc(r)); length += r; } };
const images = [];
for (const [old, now] of imgMap) {
  const src = path.join(dir, decodeURIComponent(g.images[old].uri));
  const alpha = alphaImages.has(old);
  const file = path.join(tmp, `${now}.${alpha ? 'png' : 'jpg'}`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', src,
    '-vf', `scale='min(${max},iw)':'min(${max},ih)':flags=lanczos`,
    ...(alpha ? ['-pix_fmt', 'rgba'] : ['-q:v', '2', '-pix_fmt', 'yuvj444p']), file]);
  const data = fs.readFileSync(file);
  pad();
  g.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: data.length });
  images[now] = { bufferView: g.bufferViews.length - 1, mimeType: alpha ? 'image/png' : 'image/jpeg', name: g.images[old].name };
  chunks.push(data);
  length += data.length;
  console.log(`  ${path.basename(src)} -> ${(data.length / 1024).toFixed(0)} KB ${alpha ? 'png' : 'jpg'}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
for (const t of textures) t.source = imgMap.get(t.source);
g.textures = textures;
g.images = images;
if (!textures.length) { delete g.textures; delete g.images; delete g.samplers; }
pad();
g.buffers = [{ byteLength: length }];
const still = new Set();
for (const m of g.materials || []) for (const k of Object.keys(m.extensions || {})) still.add(k);
g.extensionsUsed = (g.extensionsUsed || []).filter((e) => still.has(e));
if (!g.extensionsUsed.length) delete g.extensionsUsed;

// ---- write the .glb
let json = Buffer.from(JSON.stringify(g), 'utf8');
if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
const body = Buffer.concat(chunks);
const head = Buffer.alloc(12);
head.writeUInt32LE(0x46546c67, 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + 8 + json.length + 8 + body.length, 8);
const jh = Buffer.alloc(8);
jh.writeUInt32LE(json.length, 0);
jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8);
bh.writeUInt32LE(body.length, 0);
bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(out, Buffer.concat([head, jh, json, bh, body]));
console.log(`${out}: ${(fs.statSync(out).size / 1048576).toFixed(2)} MB`);
