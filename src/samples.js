// Templates: models that ship with the editor, each with a finished setup (look, lamps, smoke, camera).
// To add one, put <id>.glb, <id>.json and <id>.png (a square frame of it) into samples/ and list it here.
// The setup's "credit" line is shown under the scene, so the model's author is always named.
export const SAMPLES = [
  { id: 'littlest-tokyo', title: 'Night corner' },
];

export const sampleUrl = (id, ext) => new URL(`../samples/${id}.${ext}`, import.meta.url).href;
