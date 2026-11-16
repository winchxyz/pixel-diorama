// Reads a dropped model (plus any side files such as .bin and textures) into a scene.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const FORMATS = ['glb', 'gltf', 'obj', 'fbx', 'stl', 'ply'];

const ext = (name) => name.split('.').pop().toLowerCase();

// files: [{ name, url }] - the first one with a model extension is the model,
// the rest are looked up by file name when the model refers to them.
export async function loadModel(files) {
  const main = files.find((f) => FORMATS.includes(ext(f.name)));
  if (!main) throw new Error('No 3D model in these files. Supported: ' + FORMATS.join(', ').toUpperCase());
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f.url]));
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith('blob:') || url.startsWith('data:')) {
      // a relative path resolved against a blob URL: look the file up by its name
      const tail = decodeURIComponent(url.split('/').pop().split('?')[0]).toLowerCase();
      return byName.get(tail) || url;
    }
    const tail = decodeURIComponent(url.split('/').pop().split('?')[0]).toLowerCase();
    return byName.get(tail) || url;
  });

  const kind = ext(main.name);
  if (kind === 'glb' || kind === 'gltf') {
    const loader = new GLTFLoader(manager);
    const draco = new DRACOLoader(manager);
    draco.setDecoderPath(new URL('../vendor/addons/libs/draco/', import.meta.url).href);
    loader.setDRACOLoader(draco);
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(main.url);
    return { root: gltf.scene || gltf.scenes[0], animations: gltf.animations || [], name: main.name };
  }
  if (kind === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const root = await new OBJLoader(manager).loadAsync(main.url);
    return { root, animations: [], name: main.name };
  }
  if (kind === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    const root = await new FBXLoader(manager).loadAsync(main.url);
    return { root, animations: root.animations || [], name: main.name };
  }
  // bare geometry formats
  let geometry;
  if (kind === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    geometry = await new STLLoader(manager).loadAsync(main.url);
    geometry.rotateX(-Math.PI / 2); // STL is usually Z-up
  } else {
    const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
    geometry = await new PLYLoader(manager).loadAsync(main.url);
  }
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color: 0xbdbdbd, vertexColors: !!geometry.attributes.color,
  });
  return { root: new THREE.Mesh(geometry, material), animations: [], name: main.name };
}

export function filesFromList(list) {
  return Array.from(list).map((f) => ({ name: f.name, url: URL.createObjectURL(f) }));
}
