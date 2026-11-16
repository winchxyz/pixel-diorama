# Pixel Diorama

Drop a 3D model, get a rotating pixel-art diorama. Runs in the browser, nothing is uploaded.

**Try it:** https://winchxyz.github.io/pixel-diorama/

## What it does

- Reads GLB, GLTF, FBX, OBJ, STL and PLY. Skinned and animated models play their animation, looped to fit.
- Draws the model at a low resolution (90 to 360 lines) and keeps the pixels hard.
- Cuts the light into a few flat steps, with a separate shadow colour, so shapes read the way hand-drawn pixel art does.
- Tints the scene with one colour ramp and keeps strong colours as accents. Or keeps the model's own colours.
- Learns one short palette (4 to 48 colours) for the whole loop, so colours do not flicker between frames.
- Adds a soft glow under the model, floating particles and an optional round base.
- Exports a PNG frame, a GIF loop (exact palette, no colour loss) or an MP4 loop (H.264, exact frame timing).

Drag the picture to turn and tilt the camera. Scroll to zoom.

## A good result needs a detailed model

The filter shows the detail a model has. It does not invent detail. A scene with bricks, planks, plants and small props turns into rich pixel art. A smooth blob turns into a smooth blob with fewer colours.

Free models to try: [poly.pizza](https://poly.pizza), [kenney.nl](https://kenney.nl/assets), [sketchfab.com](https://sketchfab.com/features/free-3d-models).

## How it works

Each frame the model is drawn three times at the target size:

1. **Colour**: the model's own colours and textures, with no light.
2. **Light**: white surfaces under a key light with hard shadows, a sky fill and a back light, one colour channel each.
3. **Glow**: emissive parts and the particles.

A composite pass turns these into tinted, stepped colour and adds depth cues from the depth buffer (darker creases, lighter outer edges, an optional outline). A final pass snaps every pixel to the palette. The palette is learned once per loop from eight views with k-means.

No build step. Plain ES modules, [three.js](https://threejs.org) is vendored in `vendor/`.

## Run it locally

```bash
node tools/serve.mjs
```

Then open http://127.0.0.1:5187.

`tools/shot.mjs`, `tools/export.mjs` and `tools/uitest.mjs` drive the page in headless Chrome for checks and batch exports. They need `playwright-core`.

## Licences

Code: MIT, see `LICENSE`.

Bundled: three.js and its loaders (MIT), Draco decoder (Apache 2.0), meshoptimizer decoder (MIT), fflate (MIT), Inter typeface (SIL Open Font License 1.1).
