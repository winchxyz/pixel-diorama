<h1 align="center"><img src="docs/logo.svg" width="356" alt="Pixel Diorama"></h1>

<p align="center">
  Turn any 3D model into a pixel-art loop, then light it with your own lamps.<br>
  Runs in the browser. No install, no upload, no server.
</p>

<p align="center">
  <a href="https://winchxyz.github.io/pixel-diorama/"><b>Open the live app →</b></a>
</p>

<p align="center">
  <a href="https://winchxyz.github.io/pixel-diorama/"><img src="docs/night.gif" width="400" alt="A small Tokyo street corner at night as pixel art: warm shop light, a teal shop window, smoke from the roof"></a>
  <a href="https://winchxyz.github.io/pixel-diorama/"><img src="docs/dusk.gif" width="400" alt="The same street corner at dusk, with a tram passing and petals falling"></a>
</p>

<p align="center"><sub>Both loops are the same model with two setups. Model: Littlest Tokyo by Glen Fox, CC BY 4.0.</sub></p>

## What it does

You drop a model. The editor draws it at a low resolution with hard pixels, cuts the light into a few flat steps and snaps every pixel to one short palette learned for the whole loop. Then you set the scene:

| You do | You get |
| --- | --- |
| Click a wall, a window or a floor | A coloured lamp there, with shadows and an optional flicker |
| Switch a lamp to *Water* | Moving light, as under an aquarium |
| Click a chimney or a cup | Thin curling smoke |
| Pick *Campfire*, *Torch* or *Candle* and click | A flame with sparks that lights what is around it |
| Pick *Claw marks*, *Crack* or *Portal* and click a wall | A glowing, breathing mark on that surface |
| Choose *Snow*, *Rain* or *Leaves* | Weather over the whole scene, with wind |
| Pick *Night street* or *Blue hour* | The daylight goes down and the lamps take over |
| Press *Save* | A PNG, a GIF or an MP4 that loops without a jump |

<p align="center">
  <img src="docs/effects.png" width="532" alt="The street corner on a snowy night: a campfire, glowing claw marks on a wall, a violet portal, ground fog and stars">
</p>

<p align="center">
  <img src="docs/templates.png" width="798" alt="Four of the templates: a café at night, a fairy's brewing cave with a waterfall, a sunny bedroom and a spell book with a glowing red stone">
</p>

<p align="center">
  <img src="docs/ui.png" alt="The editor: the scene on the left with a ring on every lamp, the lamp settings on the right">
</p>

## Features

- **Your own models.** GLB, GLTF, FBX, OBJ, STL and PLY. Draco and meshopt compression are supported.
- **Templates.** Five scenes, from a night street corner to a spell book, load in one click with lamps, effects and weather already placed.
- **Animation.** The model's own clips play, each a whole number of times, so the loop closes. Clips that move different parts play together; when they are alternatives (idle, walk, run), pick one.
- **Two lenses.** Perspective or isometric. The camera turns around the model or stands still. Drag to turn and tilt, Shift-drag to slide the frame, scroll to zoom, double-click to centre.
- **Lamps.** Up to six, each with a colour, power, reach, flicker and shadows. A ring marks each one on the scene: drag the ring to move the lamp.
- **Water light.** A lamp that projects a moving web of light.
- **Smoke and steam.** One to three strands, with height, curl and colour.
- **Fire.** Campfire, torch or candle: a three-tone flame, sparks, and a flickering light of its own.
- **Rifts.** Claw marks, a jagged crack or a round portal, drawn on any surface. They glow, pulse, shed sparks and light the wall.
- **Sparkles and light beams.** Glints that flare into a small cross, and a shaft of light from a window.
- **Weather.** Dust, fireflies, petals, leaves, snow, rain or embers, up to 400 pieces, with wind.
- **Fog.** Ground fog that thins with height, churns slowly and takes the colour of the lamps in it.
- **Sky.** A second colour that rises behind the scene in dithered bands, and twinkling stars.
- **Glass.** Clear materials are drawn over the scene, so what is behind them stays visible.
- **Glow.** Bright parts of the model bloom into the pixels around them.
- **Ten looks.** Amber dusk, Violet ruin, Toxic lab, Swamp, Mint, Ember, Ink, Model colours, Night street and Blue hour. Each is a start: every colour and amount stays editable.
- **Palette.** 4 to 48 colours, learned once for the whole loop, so colours do not flicker between frames. Optional ordered dither that eases off in the dark.
- **Depth cues.** Darker creases, lighter outer edges and an optional outline, all taken from the depth buffer.
- **Export.** PNG frame, GIF loop (exact palette, no colour loss) or MP4 loop (H.264, exact frame timing), from 1× to 8× with hard pixels.
- **It remembers.** The setup of each model is kept in the browser and comes back when the same file is opened again.
- **Private.** The model never leaves the browser. There is nothing to upload to.

## Use it

1. Open **https://winchxyz.github.io/pixel-diorama/**
2. Drop a model on the stage, or pick a template.
3. Pick a look. In *Scene*, press *Add lamp* and click the model.
4. Press *Save* and choose PNG, GIF or Video.

It needs a browser with WebGL 2 (current Chrome, Edge, Firefox and Safari).

## A good result needs a detailed model

The filter shows the detail a model has. It does not invent detail. A scene with bricks, planks, plants and small props turns into rich pixel art. A smooth blob turns into a smooth blob with fewer colours.

Free models to try: [poly.pizza](https://poly.pizza), [kenney.nl](https://kenney.nl/assets), [sketchfab.com](https://sketchfab.com/features/free-3d-models).

## How it works

```
model ──► colour   own colours and textures, no light
      ──► light    white surfaces: key light + shadows (R), sky (G), back light (B)
      ──► lamps    white surfaces under the placed lamps, in full colour
      ──► glow     emissive parts, fires and rifts ──► blur ──► bloom;  then weather and sparks
      ──► over     smoke, light beams and glass, hidden where the scene is nearer
                        │
                        ▼
        composite: tint ► light steps ► creases and edges ► + lamps ► fog ► + glow ► + smoke
                        │
                        ▼
        final: ordered dither ► nearest colour of the loop's palette
```

- **Everything is drawn at the target size**, 90 to 360 lines tall, and scaled up with hard pixels. Nothing is shrunk afterwards, so there are no half-covered pixels.
- **Light steps.** The daylight is cut into two to six flat tones with a separate shadow colour. That is what makes shapes read the way hand-drawn pixel art does.
- **Lamps** are real point and spot lights with shadow maps. They are added in linear light on top of the stepped daylight, so a dark scene can live on them alone.
- **Water light** is a spot light with a projected pattern: the borders between moving cells of a noise field, drawn fresh every frame.
- **Smoke** is a few camera-facing ribbons, at least one and a half pixels wide so no row is skipped, tested against the scene's depth.
- **Fire and rifts** are small cards with a shader: noise that repeats, scrolled by a whole number of periods and cut into three flat tones. A fire stands upright and faces the camera; a rift lies on the surface that was clicked. Each brings a lamp of its own.
- **Fog** is worked out per pixel from the depth buffer: the height of the surface above the ground decides how much of it there is.
- **The loop closes** because every moving thing (clips, flicker, water, smoke, flames, weather) depends on the loop position through whole-number frequencies only.
- **The palette** is learned once per loop with k-means from eight moments of it. The background is always a colour of its own, so glow and smoke fade into it cleanly.

No build step. Plain ES modules, [three.js](https://threejs.org) is vendored in `vendor/`.

## Develop

```bash
node tools/serve.mjs
```

Then open http://127.0.0.1:5187.

| File | What it holds |
| --- | --- |
| `src/engine.js` | The renderer: passes, shaders, lamps, effects, weather, camera, palette |
| `src/app.js` | The editor: panel, placing, markers, export, saved setups |
| `src/palette.js`, `src/gif.js`, `src/mp4.js` | k-means palette, GIF writer, MP4 writer (WebCodecs) |
| `samples/`, `src/samples.js` | The templates: a model, its setup and a thumbnail each |
| `tools/` | Local server, headless checks and `pack.mjs`, which packs a glTF folder into one small GLB |

Headless renders for checking changes (they need `playwright-core`; set `PLAYWRIGHT` to its folder):

```bash
node tools/shot.mjs path/to/model.glb out 1 @setup.json 3
```

```bash
node tools/scene.mjs out
```

`tools/logo.mjs` redraws the mark into `favicon.svg` and `docs/logo.svg`.

## Limits

- Lamps are capped at six, and lamps plus the lights of fires and rifts at eight: each one with shadows draws the scene six more times.
- Glass is drawn as a flat tint. It does not bend or reflect what is behind it.
- Skinned glass and animated materials are not handled.
- Video needs WebCodecs for exact frame timing. Without it the editor records the canvas in real time.
- A model with hundreds of thousands of triangles needs a real graphics card.

## Credits and licences

Code: [MIT](LICENSE).

Template models, all [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/):

| Template | Model | Author |
| --- | --- | --- |
| Night corner | [Littlest Tokyo](https://artstation.com/artwork/1AGwX) | [Glen Fox](https://artstation.com/glenatron) |
| Late café | [(FREE) Isometric Cafe](https://sketchfab.com/3d-models/free-isometric-cafe-a945f20219c44e94a77cf76929368470) | [LowPolyBoy](https://sketchfab.com/lowPolyBoy) |
| Fairy brew | [DAE Crib - Fairy's Magic Brew Boutique](https://sketchfab.com/3d-models/dae-crib-fairys-magic-brew-boutique-e07ecacebd3f4a06a566139310162bf1) | [Julija_Prysmantaite](https://sketchfab.com/Julija_Prysmantaite) |
| Morning room | [Tiny Isometric Room](https://sketchfab.com/3d-models/tiny-isometric-room-6db0b351424141099e30834c6115f40a) | [3DECraft](https://sketchfab.com/3DECraft) |
| Spell book | [Magic Book [Stylized]](https://sketchfab.com/3d-models/magic-book-stylized-6aa861a786824ff0b9553b851422f09a) | [MAR.COS.](https://sketchfab.com/mar.cos.) |

Littlest Tokyo is used unchanged and shown in the images above. The other four were packed for the web with `tools/pack.mjs`: textures resized to 1024 pixels, roughness, occlusion and transmission maps left out. Two more changes: the café's outer wall no longer glows, and the room lost its painted light ray and the glow of its walls, so the editor's own light can work.

Bundled: three.js and its loaders (MIT), Draco decoder (Apache 2.0), meshoptimizer decoder (MIT), fflate (MIT), Inter typeface (SIL Open Font License 1.1).
