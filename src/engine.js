// The renderer: any 3D model in, a low-resolution palette picture out.
//
// Each frame the model is drawn three times at the target pixel size:
//   albedo   - the model's own colours, unlit
//   light    - white surfaces under a key light (R), sky fill (G) and back light (B)
//   emissive - glowing parts and the floating particles
// A composite pass turns those into banded, tinted colour, and a final pass
// snaps every pixel to a palette learned from the whole loop.
import * as THREE from 'three';
import { learnPalette } from './palette.js';

export const DEFAULTS = {
  // frame
  height: 270,
  aspect: '16:9',
  // colour
  grade: 0.85,
  lightCol: '#f0b24a',
  darkCol: '#4a2410',
  shadowCol: '#232c63',
  shadowMix: 0.85,
  keep: 0.7,
  colors: 20,
  dither: 0.0,
  // light
  lightAz: 50,
  lightEl: 42,
  exposure: 1.0,
  daylight: 1.0,
  bands: 4,
  soft: 0.0,
  fill: 0.3,
  rim: 0.0,
  creases: 0.6,
  edges: 0.3,
  outline: 0.0,
  // stage
  bg: '#07060f',
  glow: 0.7,
  bloom: 0.5,
  particles: 24,
  particleCol: '#ffd978',
  particleMove: 'Rise',
  particleSize: 1,
  base: false,
  // camera
  lens: 'Perspective',
  camEl: 26,
  zoom: 1.0,
  panX: 0,
  panY: 0,
  startAngle: -30,
  turns: 1,
  push: 0.2,
  seconds: 12,
  // motion
  clip: 'All',
  animSpeed: 1,
};

export const MAX_LAMPS = 6;
export const LAMP = {
  kind: 'Lamp', color: '#ffb469', power: 1, range: 1, lift: 0.12, flicker: 0, shadow: true,
};
export const SMOKE = {
  kind: 'Smoke', color: '#dcdce6', amount: 0.7, height: 0.5, spread: 0.06, strands: 2, lift: 0,
};
const SEG = 40;
const STRANDS = 3;

const ASPECTS = { '16:9': 16 / 9, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 };
const MAX_PAL = 64;
const FOV = 18;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const COMMON = /* glsl */ `
float bayer(vec2 p) {
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  const float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  return (m[y * 4 + x] + 0.5) / 16.0;
}
vec3 toGamma(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
float luma(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tAlbedo;
uniform sampler2D tLight;
uniform sampler2D tEmis;
uniform sampler2D tDepth;
uniform sampler2D tLocal;
uniform sampler2D tFx;
uniform sampler2D tBloom;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform int uMode;
uniform int uOrtho;
uniform float uDay;
uniform float uBloom;
uniform vec3 uBg;
uniform vec3 uLightCol;
uniform vec3 uDarkCol;
uniform vec3 uShadowCol;
uniform float uGrade;
uniform float uKeep;
uniform float uShadowMix;
uniform float uLumLo;
uniform float uLumHi;
uniform float uExposure;
uniform float uBands;
uniform float uSoft;
uniform float uFill;
uniform float uRim;
uniform float uCreases;
uniform float uEdges;
uniform float uOutline;
varying vec2 vUv;
${COMMON}
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  if (uOrtho == 1) return uNear + d * (uFar - uNear);
  float z = d * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}
void main() {
  vec4 A = texture2D(tAlbedo, vUv);
  vec4 E = texture2D(tEmis, vUv);
  float em = max(E.r, max(E.g, E.b));
  vec4 F = texture2D(tFx, vUv);
  vec3 B = texture2D(tBloom, vUv).rgb * uBloom;
  if (A.a < 0.5) {
    // nothing here, or a particle, glow or smoke over the background
    vec3 o = toGamma(pow(uBg, vec3(2.2)) + E.rgb + B);
    o = o * (1.0 - F.a) + F.rgb;
    vec3 far = abs(o - uBg);
    if (uMode == 1 || max(far.r, max(far.g, far.b)) < 0.012) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(o, 1.0);
    return;
  }
  vec3 a = toGamma(A.rgb);
  if (uMode == 1) { gl_FragColor = vec4(a, 1.0); return; }
  float b = bayer(floor(vUv * uRes));

  // tint: grey and dull surfaces take the scene ramp, strong colours stay as accents
  float ln = clamp((luma(a) - uLumLo) / max(uLumHi - uLumLo, 0.05), 0.0, 1.0);
  vec3 hi = mix(uLightCol, vec3(1.0), 0.55);
  vec3 ramp = ln < 0.62 ? mix(uDarkCol, uLightCol, ln / 0.62) : mix(uLightCol, hi, (ln - 0.62) / 0.38);
  float mx = max(a.r, max(a.g, a.b));
  float mn = min(a.r, min(a.g, a.b));
  float sat = (mx - mn) / (mx + 0.02);
  float keep = uKeep * smoothstep(0.35, 0.7, sat) * smoothstep(0.1, 0.3, mx);
  vec3 c0 = mix(a, ramp, uGrade * (1.0 - keep));
  float l0 = luma(c0);

  // depth cues from the depth buffer: creases darken, outer edges catch light
  vec2 t = 1.0 / uRes;
  float d0 = viewZ(vUv);
  float crease = 0.0;
  float ridge = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = (i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(0.0, 1.0) : i == 2 ? vec2(0.7, 0.7) : vec2(0.7, -0.7)) * 2.0 * t;
    float s = clamp((viewZ(vUv + o) + viewZ(vUv - o) - 2.0 * d0) / 0.06, -1.0, 1.0);
    crease += max(-s, 0.0);
    ridge += max(s, 0.0);
  }
  crease *= 0.25;
  ridge *= 0.25;

  // light, cut into bands
  vec3 L = texture2D(tLight, vUv).rgb;
  float li = (L.r + uFill * L.g + uRim * L.b) * uExposure;
  li = li * (1.0 - uCreases * crease) + uEdges * ridge * 0.5;
  float q = floor(clamp(li, 0.0, 0.999) * uBands + (b - 0.5) * uSoft) / (uBands - 1.0);
  q = clamp(q, 0.0, 1.0);
  vec3 tintSh = uShadowCol * (0.55 + 0.9 * l0);
  vec3 sh = mix(c0 * 0.42, tintSh, uShadowMix);
  vec3 md = mix(c0 * 0.72, tintSh * 1.3, 0.22 * uShadowMix);
  vec3 top = mix(c0, hi, 0.32);
  // four tones along the light: shadow, half shadow, the surface colour, highlight
  vec3 c = q < 0.4 ? mix(sh, md, q / 0.4)
         : q < 0.75 ? mix(md, c0, (q - 0.4) / 0.35)
         : mix(c0, top, (q - 0.75) / 0.25);

  // outline on the model's own silhouette pixels
  if (uOutline > 0.0) {
    float edge = 0.0;
    edge = max(edge, step(d0 + 0.08, viewZ(vUv + vec2(t.x, 0.0))));
    edge = max(edge, step(d0 + 0.08, viewZ(vUv - vec2(t.x, 0.0))));
    edge = max(edge, step(d0 + 0.08, viewZ(vUv + vec2(0.0, t.y))));
    edge = max(edge, step(d0 + 0.08, viewZ(vUv - vec2(0.0, t.y))));
    c = mix(c, uShadowCol * 0.35, uOutline * edge);
  }

  // lamps add their own colour on top of the daylight, in linear light
  vec3 lamp = texture2D(tLocal, vUv).rgb * (1.0 - 0.5 * uCreases * crease);
  c = toGamma(pow(c * uDay, vec3(2.2)) + pow(c0, vec3(2.2)) * lamp + B);

  if (em > 0.04) c = mix(c, toGamma(min(E.rgb, vec3(1.0))), smoothstep(0.04, 0.35, em));
  c = c * (1.0 - F.a) + F.rgb;
  gl_FragColor = vec4(c, 1.0);
}
`;

const FINAL = /* glsl */ `
uniform sampler2D tComp;
uniform vec2 uRes;
uniform vec3 uPal[${MAX_PAL}];
uniform int uPalN;
uniform float uDither;
uniform vec3 uBg;
uniform vec3 uHalo1;
uniform vec3 uHalo2;
uniform vec2 uHaloC;
uniform vec2 uHaloR;
uniform float uHaloAmt;
varying vec2 vUv;
${COMMON}
void main() {
  vec4 c = texture2D(tComp, vUv);
  float b = bayer(floor(vUv * uRes));
  if (c.a < 0.5) {
    float h = clamp(1.0 - length((vUv - uHaloC) / uHaloR), 0.0, 1.0);
    h = h * h * uHaloAmt * 2.2;
    float lv = floor(h + b * 0.8 + 0.1);
    gl_FragColor = vec4(lv < 0.5 ? uBg : (lv < 1.5 ? uHalo1 : uHalo2), 1.0);
    return;
  }
  // dark tones sit close together: full-strength dither there reads as noise, so it eases off
  vec3 q = c.rgb + (b - 0.5) * uDither * mix(0.2, 1.0, smoothstep(0.0, 0.45, luma(c.rgb)));
  if (uPalN > 0) {
    float bd = 1e9;
    vec3 bc = q;
    for (int i = 0; i < ${MAX_PAL}; i++) {
      if (i >= uPalN) break;
      vec3 d = q - uPal[i];
      float dd = dot(d * d, vec3(2.0, 4.0, 3.0));
      if (dd < bd) { bd = dd; bc = uPal[i]; }
    }
    // the background is always a colour of its own, so glow and smoke fade into it cleanly
    vec3 db = q - uBg;
    if (dot(db * db, vec3(2.0, 4.0, 3.0)) < bd) bc = uBg;
    q = bc;
  }
  gl_FragColor = vec4(q, 1.0);
}
`;

const COPY = /* glsl */ `
uniform sampler2D tMap;
varying vec2 vUv;
void main() { gl_FragColor = texture2D(tMap, vUv); }
`;

const BLUR = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tMap, vUv).rgb * 0.227;
  s += (texture2D(tMap, vUv + uStep * 1.0).rgb + texture2D(tMap, vUv - uStep * 1.0).rgb) * 0.1945;
  s += (texture2D(tMap, vUv + uStep * 2.0).rgb + texture2D(tMap, vUv - uStep * 2.0).rgb) * 0.1216;
  s += (texture2D(tMap, vUv + uStep * 3.0).rgb + texture2D(tMap, vUv - uStep * 3.0).rgb) * 0.0541;
  s += (texture2D(tMap, vUv + uStep * 4.0).rgb + texture2D(tMap, vUv - uStep * 4.0).rgb) * 0.0162;
  gl_FragColor = vec4(s, 1.0);
}
`;

// Light through moving water: a web of bright lines, periodic in uT.
const WATER = /* glsl */ `
uniform float uT;
uniform float uCycles;
varying vec2 vUv;
vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float web(vec2 p) {
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 h = hash2(ip + g);
      vec2 o = 0.5 + 0.4 * vec2(cos(6.2831853 * (uT * uCycles + h.x)), sin(6.2831853 * (uT * uCycles + h.y)));
      float d = length(g + o - fp);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return f2 - f1;
}
void main() {
  vec2 p = vUv * 5.0;
  float c = pow(1.0 - smoothstep(0.0, 0.35, web(p)), 3.0)
          + 0.5 * pow(1.0 - smoothstep(0.0, 0.3, web(p * 1.7 + 3.1)), 3.0);
  float edge = smoothstep(0.5, 0.28, length(vUv - 0.5));
  gl_FragColor = vec4(vec3((0.1 + 1.7 * c) * edge), 1.0);
}
`;

// Smoke and glass: drawn over the finished scene, hidden where the scene is nearer.
const FX_VERT = /* glsl */ `
#ifdef USE_AALPHA
attribute float aAlpha;
#endif
varying float vAlpha;
void main() {
  #ifdef USE_AALPHA
  vAlpha = aAlpha;
  #else
  vAlpha = 1.0;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FX_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  if (gl_FragCoord.z > texture2D(tDepth, gl_FragCoord.xy / uRes).x) discard;
  gl_FragColor = vec4(uColor, uOpacity * vAlpha);
}
`;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex3 = (hex) => {
  const c = new THREE.Color(hex);
  // colours are authored and mixed in display (gamma) space
  const s = c.clone().convertLinearToSRGB();
  return new THREE.Vector3(s.r, s.g, s.b);
};

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.params = { ...DEFAULTS };
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.persp = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 50);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    this.camera = this.persp;
    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.meshes = [];
    this.glass = [];
    this.mixer = null;
    this.clips = [];
    this.actions = [];
    this.lights = [];        // lamps the user placed: plain data, see LAMP
    this.fx = [];            // smoke sources: plain data, see SMOKE
    this._lampObjs = new Map();
    this._fxObjs = new Map();
    this._id = 1;
    this.pxWorld = 0.01;
    this.ray = new THREE.Raycaster();
    this.target = new THREE.Vector3(0, 0.5, 0);
    this.half = { y: 0.5, r: 0.7 };
    this.t = 0;
    this.palette = [];
    this.paletteDirty = true;
    this.autoLearn = true;   // the app turns this off and re-learns once a slider settles
    this.stats = { triangles: 0, meshes: 0 };

    // light rig: every light owns one colour channel of the light pass
    this.key = new THREE.DirectionalLight(new THREE.Color(1, 0, 0), Math.PI);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.012;
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -1.7;
    sc.right = sc.top = 1.7;
    sc.near = 0.5;
    sc.far = 12;
    this.scene.add(this.key, this.key.target);
    this.sky = new THREE.HemisphereLight(new THREE.Color(0, 1, 0), new THREE.Color(0, 0.2, 0), Math.PI);
    this.scene.add(this.sky);
    this.back = new THREE.DirectionalLight(new THREE.Color(0, 0, 1), Math.PI);
    this.scene.add(this.back, this.back.target);

    // optional round base under models that have no ground of their own
    this.base = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1.06, 0.12, 56),
      new THREE.MeshStandardMaterial({ color: 0x8a8a8a })
    );
    this.base.visible = false;
    this.scene.add(this.base);
    this._adopt(this.base);

    // floating particles
    this.pointsGeo = new THREE.BufferGeometry();
    this.pointsMat = new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, color: 0xffffff });
    this.points = new THREE.Points(this.pointsGeo, this.pointsMat);
    this.points.frustumCulled = false;
    this.points.layers.set(2);
    this.points.visible = false;
    this.scene.add(this.points);
    this.motes = [];

    // full-screen passes
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const v3 = () => new THREE.Vector3();
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COMPOSITE,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tAlbedo: { value: null }, tLight: { value: null }, tEmis: { value: null }, tDepth: { value: null },
        tLocal: { value: null }, tFx: { value: null }, tBloom: { value: null },
        uOrtho: { value: 0 }, uDay: { value: 1 }, uBloom: { value: 0 }, uBg: { value: v3() },
        uRes: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 50 }, uMode: { value: 0 },
        uLightCol: { value: v3() }, uDarkCol: { value: v3() }, uShadowCol: { value: v3() },
        uGrade: { value: 0 }, uKeep: { value: 0 }, uShadowMix: { value: 0 },
        uLumLo: { value: 0 }, uLumHi: { value: 1 }, uExposure: { value: 1 },
        uBands: { value: 3 }, uSoft: { value: 0 }, uFill: { value: 0 }, uRim: { value: 0 },
        uCreases: { value: 0 }, uEdges: { value: 0 }, uOutline: { value: 0 },
      },
    });
    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FINAL,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tComp: { value: null }, uRes: { value: new THREE.Vector2() },
        uPal: { value: Array.from({ length: MAX_PAL }, v3) }, uPalN: { value: 0 }, uDither: { value: 0 },
        uBg: { value: v3() }, uHalo1: { value: v3() }, uHalo2: { value: v3() },
        uHaloC: { value: new THREE.Vector2(0.5, 0.4) }, uHaloR: { value: new THREE.Vector2(0.3, 0.2) },
        uHaloAmt: { value: 0 },
      },
    });
    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COPY,
      depthTest: false,
      depthWrite: false,
      uniforms: { tMap: { value: null } },
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: BLUR,
      depthTest: false,
      depthWrite: false,
      uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() } },
    });
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: WATER,
      depthTest: false,
      depthWrite: false,
      uniforms: { uT: { value: 0 }, uCycles: { value: 1 } },
    });
    // the moving water pattern that Water lamps project
    this.rtWater = new THREE.WebGLRenderTarget(256, 256, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false,
    });
    // uniforms every smoke and glass material shares
    this.fxShared = { tDepth: { value: null }, uRes: { value: new THREE.Vector2() } };

    this._resize();
    this._buildMotes();
  }

  get width() { return this.w; }
  get height() { return this.h; }

  // ------------------------------------------------------------- targets
  _resize() {
    const h = Math.round(this.params.height / 2) * 2;
    const w = Math.round((h * ASPECTS[this.params.aspect]) / 2) * 2;
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.persp.aspect = w / h;
    for (const rt of [this.rtAlbedo, this.rtLight, this.rtLocal, this.rtEmis, this.rtFx, this.rtBlurA, this.rtBlurB,
      this.rtComp, this.rtFinal]) rt?.dispose();
    const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const hdr = { ...opts, type: THREE.HalfFloatType };
    const soft = { ...hdr, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rtAlbedo = new THREE.WebGLRenderTarget(w, h, hdr);
    this.rtAlbedo.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.rtLight = new THREE.WebGLRenderTarget(w, h, hdr);
    this.rtLocal = new THREE.WebGLRenderTarget(w, h, hdr);
    this.rtEmis = new THREE.WebGLRenderTarget(w, h, hdr);
    this.rtFx = new THREE.WebGLRenderTarget(w, h, { ...hdr, depthBuffer: false });
    this.rtBlurA = new THREE.WebGLRenderTarget(w, h, soft);
    this.rtBlurB = new THREE.WebGLRenderTarget(w, h, soft);
    this.fxShared.uRes.value.set(w, h);
    this.localCleared = false;
    this.rtComp = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: false });
    this.rtFinal = new THREE.WebGLRenderTarget(w, h, { ...opts, depthBuffer: false });
    this.compMat.uniforms.uRes.value.set(w, h);
    this.finalMat.uniforms.uRes.value.set(w, h);
    this._fit();
  }

  // ------------------------------------------------------------- model
  _variants(m) {
    const color = m.color ? m.color.clone() : new THREE.Color(0.8, 0.8, 0.8);
    const cutout = m.alphaTest > 0 || (m.transparent && m.map);
    const alphaTest = m.alphaTest > 0 ? m.alphaTest : cutout ? 0.5 : 0;
    const common = { side: m.side ?? THREE.FrontSide, alphaTest };
    const albedo = new THREE.MeshBasicMaterial({
      ...common, color, map: m.map || null, vertexColors: !!m.vertexColors,
    });
    const light = new THREE.MeshLambertMaterial({
      ...common, color: 0xffffff, map: alphaTest ? m.map || null : null,
      normalMap: m.normalMap || null, flatShading: !!m.flatShading,
    });
    if (m.normalScale) light.normalScale.copy(m.normalScale);
    light.shadowSide = THREE.DoubleSide;
    light.onBeforeCompile = (s) => {
      // keep the cutout, drop the colour: the light pass is white surfaces only
      s.fragmentShader = s.fragmentShader.replace(
        '#include <alphatest_fragment>',
        '#include <alphatest_fragment>\n\tdiffuseColor.rgb = vec3( 1.0 );'
      );
    };
    const glow = m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0;
    const emis = new THREE.MeshBasicMaterial({
      ...common,
      color: glow ? m.emissive.clone().multiplyScalar(Math.min(m.emissiveIntensity ?? 1, 4)) : new THREE.Color(0, 0, 0),
      map: glow ? m.emissiveMap || null : alphaTest ? m.map || null : null,
    });
    return { albedo, light, emis };
  }

  _adopt(mesh) {
    const src = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const sets = src.map((m) => this._variants(m || {}));
    const pick = (k) => (Array.isArray(mesh.material) ? sets.map((s) => s[k]) : sets[0][k]);
    mesh.userData.pd = { albedo: pick('albedo'), light: pick('light'), emis: pick('emis'), sets };
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.isSkinnedMesh) mesh.frustumCulled = false;
  }

  // Clear glass has no place in the colour and light passes: it is drawn over them.
  _isGlass(mesh) {
    const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!m || mesh.isSkinnedMesh || m.alphaTest > 0) return false;
    if (m.transmission > 0) return true;
    return !!m.transparent && !m.map && m.opacity < 0.98;
  }

  _adoptGlass(mesh) {
    const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const c = (m.color ? m.color.clone() : new THREE.Color(1, 1, 1)).convertLinearToSRGB();
    mesh.material = new THREE.ShaderMaterial({
      vertexShader: FX_VERT, fragmentShader: FX_FRAG, transparent: true, depthTest: false, depthWrite: false,
      uniforms: {
        ...this.fxShared, uColor: { value: new THREE.Vector3(c.r, c.g, c.b) },
        uOpacity: { value: m.transmission > 0 ? 0.14 : Math.min(m.opacity, 0.6) },
      },
    });
    mesh.layers.set(1);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  }

  setModel(root, animations = []) {
    for (const mesh of this.meshes) {
      for (const s of mesh.userData.pd.sets) { s.albedo.dispose(); s.light.dispose(); s.emis.dispose(); }
      mesh.geometry?.dispose?.();
    }
    for (const mesh of this.glass) { mesh.material.dispose(); mesh.geometry?.dispose?.(); }
    this.holder.clear();
    this.meshes = [];
    this.glass = [];
    this.mixer = null;
    this.clips = [];
    this.actions = [];
    this.lights = [];
    this.fx = [];
    const found = [];
    let triangles = 0;
    root.traverse((o) => {
      if (o.isMesh) {
        const g = o.geometry;
        triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
        if (this._isGlass(o)) { this._adoptGlass(o); this.glass.push(o); return; }
        this._adopt(o);
        this.meshes.push(o);
      } else if (o.isLine || o.isPoints || o.isLight || o.isCamera) {
        if (o.isPointLight || o.isSpotLight) found.push(o);
        o.visible = false;
      }
    });
    this.stats = { triangles: Math.round(triangles), meshes: this.meshes.length + this.glass.length };

    this.holder.add(root);
    this.holder.position.set(0, 0, 0);
    this.holder.scale.setScalar(1);
    if (animations.length) {
      this.mixer = new THREE.AnimationMixer(root);
      this.clips = animations;
      this.actions = animations.map((c) => this.mixer.clipAction(c));
      // clips that move the same parts are alternatives (idle, walk, run): play the longest one.
      // Clips that move different parts belong together: play them all.
      const seen = new Set();
      let shared = false;
      for (const c of animations) {
        const nodes = new Set(c.tracks.map((tr) => tr.name.split('.')[0]));
        for (const n of nodes) { if (seen.has(n)) shared = true; seen.add(n); }
      }
      let longest = 0;
      animations.forEach((c, i) => { if (c.duration > animations[longest].duration) longest = i; });
      this.params.clip = shared ? animations[longest].name || `Clip ${longest + 1}` : 'All';
    } else {
      this.params.clip = 'All';
    }
    this.holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, triangles < 1500000);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.y / 2, Math.hypot(size.x, size.z) / 2) || 1;
    const s = 1 / radius;
    this.holder.scale.setScalar(s);
    this.holder.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    this.half = { y: (size.y * s) / 2, r: (Math.hypot(size.x, size.z) * s) / 2 };
    this.target.set(0, this.half.y, 0);
    const br = Math.min(this.half.r * 0.86 + 0.08, 1.5);
    this.base.scale.set(br, 1, br);
    this.base.position.set(0, -0.06, 0);
    // lamps the model brought with it
    this.holder.updateMatrixWorld(true);
    for (const l of found.slice(0, MAX_LAMPS)) {
      const at = l.getWorldPosition(new THREE.Vector3());
      this.lights.push({
        ...LAMP, id: this._id++, color: '#' + l.color.getHexString(), lift: 0,
        at: at.toArray(), n: [0, 1, 0],
      });
    }
    this._fit();
    this._buildMotes();
    this.paletteDirty = true;
  }

  clipNames() { return this.clips.map((c, i) => c.name || `Clip ${i + 1}`); }

  _fit() {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const el = THREE.MathUtils.degToRad(this.params.camEl);
    const aspect = this.w / this.h;
    const vert = this.half.y * Math.cos(el) + this.half.r * Math.sin(el);
    this.fitDist = Math.max(vert / tan, this.half.r / (tan * aspect)) * 1.16 + this.half.r;
    this.fitHalf = Math.max(vert, this.half.r / aspect) * 1.12;
  }

  // ------------------------------------------------------------- lamps, smoke
  addLamp(hit, values = {}) {
    if (this.lights.length >= MAX_LAMPS) return null;
    const item = { ...LAMP, ...values, id: this._id++, at: hit.at, n: hit.n };
    this.lights.push(item);
    this.paletteDirty = true;
    return item;
  }

  addSmoke(hit, values = {}) {
    const item = { ...SMOKE, ...values, id: this._id++, at: hit.at, n: hit.n };
    this.fx.push(item);
    this.paletteDirty = true;
    return item;
  }

  remove(item) {
    this.lights = this.lights.filter((l) => l !== item);
    this.fx = this.fx.filter((f) => f !== item);
    this.paletteDirty = true;
  }

  place(item) {
    return new THREE.Vector3().fromArray(item.at).addScaledVector(new THREE.Vector3().fromArray(item.n), item.lift);
  }

  // What is under a point of the picture. x, y run -1..1, y up.
  pick(x, y) {
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const list = this.base.visible ? [...this.meshes, this.base] : this.meshes;
    const hit = this.ray.intersectObjects(list, false).find((h) => h.face);
    if (!hit) return null;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(this.ray.ray.direction) > 0) n.negate();
    return { at: hit.point.toArray(), n: n.toArray() };
  }

  // Where a lamp or smoke source is pinned to the scene, in the picture: 0..1 from the top left.
  // It is the clicked point, not the lifted one, so a marker stays under the pointer while dragged.
  project(item) {
    const v = new THREE.Vector3().fromArray(item.at).project(this.camera);
    return { x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, inside: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 };
  }

  getSetup() {
    const strip = ({ id, ...rest }) => rest;
    return { params: { ...this.params }, lights: this.lights.map(strip), fx: this.fx.map(strip) };
  }

  setSetup(setup) {
    const keepClip = this.params.clip;
    this.setAll({ ...this.params, ...(setup.params || {}) });
    if (this.params.clip !== 'All' && !this.clipNames().includes(this.params.clip)) this.params.clip = keepClip;
    this.lights = (setup.lights || []).slice(0, MAX_LAMPS).map((l) => ({ ...LAMP, ...l, id: this._id++ }));
    this.fx = (setup.fx || []).map((f) => ({ ...SMOKE, ...f, id: this._id++ }));
    this.paletteDirty = true;
  }

  _syncLamps(t) {
    const live = new Set();
    for (const item of this.lights) {
      live.add(item.id);
      let o = this._lampObjs.get(item.id);
      const water = item.kind === 'Water';
      if (o && o.isSpotLight !== water) { this._dropLamp(item.id); o = null; }
      if (!o) {
        o = water ? new THREE.SpotLight(0xffffff, 1, 1, 0.9, 0.7, 2) : new THREE.PointLight(0xffffff, 1, 1, 2);
        o.shadow.mapSize.set(water ? 1024 : 512, water ? 1024 : 512);
        o.shadow.camera.near = 0.02;
        o.shadow.bias = water ? -0.0006 : -0.003;
        o.shadow.normalBias = 0.02;
        if (water) { o.map = this.rtWater.texture; this.scene.add(o.target); }
        o.visible = false;
        this.scene.add(o);
        this._lampObjs.set(item.id, o);
      }
      const at = new THREE.Vector3().fromArray(item.at);
      const lift = water ? Math.max(item.lift, 0.05) : item.lift;
      o.position.copy(at).addScaledVector(new THREE.Vector3().fromArray(item.n), lift);
      o.color.set(item.color);
      o.distance = item.range;
      // a light that follows the inverse-square law, scaled so "power" reads the same at any reach
      const flick = item.flicker
        ? 1 + item.flicker * (0.3 * Math.sin(2 * Math.PI * (7 * t + item.id * 0.37))
          + 0.2 * Math.sin(2 * Math.PI * (13 * t + item.id * 0.11)) + 0.12 * Math.sin(2 * Math.PI * (29 * t)))
        : 1;
      const d = water ? lift : 0.3 * item.range;
      o.intensity = Math.max(0, item.power * flick) * Math.PI * d * d * (water ? 1.6 : 1);
      // a water lamp always casts shadows: three.js only projects its pattern when it does
      o.castShadow = water || !!item.shadow;
      if (water) o.target.position.copy(at);
    }
    for (const id of [...this._lampObjs.keys()]) if (!live.has(id)) this._dropLamp(id);
  }

  _dropLamp(id) {
    const o = this._lampObjs.get(id);
    if (!o) return;
    this.scene.remove(o);
    if (o.target) this.scene.remove(o.target);
    o.shadow?.map?.dispose?.();
    o.dispose?.();
    this._lampObjs.delete(id);
  }

  _syncSmoke(t) {
    const live = new Set();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const cyc = Math.max(1, Math.round(this.params.seconds / 4));
    const TAU = Math.PI * 2;
    for (const item of this.fx) {
      live.add(item.id);
      let o = this._fxObjs.get(item.id);
      if (!o) {
        const geo = new THREE.BufferGeometry();
        const n = STRANDS * SEG * 2;
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
        const index = [];
        for (let j = 0; j < STRANDS; j++) {
          for (let i = 0; i < SEG - 1; i++) {
            const a = (j * SEG + i) * 2;
            index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
        geo.setIndex(index);
        o = new THREE.Mesh(geo, new THREE.ShaderMaterial({
          vertexShader: FX_VERT, fragmentShader: FX_FRAG, defines: { USE_AALPHA: 1 },
          transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { ...this.fxShared, uColor: { value: new THREE.Vector3() }, uOpacity: { value: 1 } },
        }));
        o.frustumCulled = false;
        o.layers.set(1);
        this.scene.add(o);
        this._fxObjs.set(item.id, o);
      }
      o.material.uniforms.uColor.value.copy(hex3(item.color));
      const origin = this.place(item);
      const pos = o.geometry.attributes.position;
      const alpha = o.geometry.attributes.aAlpha;
      const strands = Math.round(item.strands);
      for (let j = 0; j < STRANDS; j++) {
        const ph = j * 2.399 + item.id;
        for (let i = 0; i < SEG; i++) {
          const s = i / (SEG - 1);
          const k = (j * SEG + i) * 2;
          const amp = item.spread * (0.12 + s);
          const x = amp * (Math.sin(TAU * (1.2 * s - cyc * t) + ph) + 0.5 * Math.sin(TAU * (2.7 * s - 2 * cyc * t) + ph * 1.7));
          const z = amp * (Math.sin(TAU * (1.0 * s - cyc * t) + ph + 1.9) + 0.5 * Math.sin(TAU * (3.1 * s - 2 * cyc * t) + ph * 2.3));
          const half = this.pxWorld * (0.75 + 1.5 * s);
          const px = origin.x + x, py = origin.y + s * item.height, pz = origin.z + z;
          pos.setXYZ(k, px - right.x * half, py - right.y * half, pz - right.z * half);
          pos.setXYZ(k + 1, px + right.x * half, py + right.y * half, pz + right.z * half);
          const fade = Math.min(s / 0.1, 1) * Math.pow(1 - s, 1.2);
          const a = j < strands ? item.amount * fade * (0.7 + 0.3 * Math.sin(TAU * (2 * s - cyc * t) + ph)) : 0;
          alpha.setX(k, a);
          alpha.setX(k + 1, a);
        }
      }
      pos.needsUpdate = true;
      alpha.needsUpdate = true;
    }
    for (const id of [...this._fxObjs.keys()]) {
      if (live.has(id)) continue;
      const o = this._fxObjs.get(id);
      this.scene.remove(o);
      o.geometry.dispose();
      o.material.dispose();
      this._fxObjs.delete(id);
    }
  }

  _buildMotes() {
    const r = rng(7);
    const n = 160;
    this.motes = [];
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const rad = (0.3 + 0.75 * Math.sqrt(r())) * (this.half.r + 0.25);
      this.motes.push({
        x: Math.cos(a) * rad, z: Math.sin(a) * rad, ph: r(), k: r() < 0.7 ? 1 : 2,
        wob: r() * 6.283, tw: r(), twk: 2 + Math.floor(r() * 4),
      });
    }
    this.pointsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  }

  // ------------------------------------------------------------- params
  set(key, value) {
    if (this.params[key] === value) return;
    this.params[key] = value;
    if (key === 'height' || key === 'aspect') this._resize();
    if (key === 'camEl') this._fit();
    this.paletteDirty = true;
  }

  setAll(values) {
    for (const [k, v] of Object.entries(values)) if (k in DEFAULTS) this.params[k] = v;
    this.w = 0;
    this._resize();
    this.paletteDirty = true;
  }

  // ------------------------------------------------------------- frame
  _pose(t) {
    const p = this.params;
    t = ((t % 1) + 1) % 1;
    this.t = t;
    if (this.mixer) {
      // every clip runs a whole number of times, so the loop closes on itself
      const names = this.clipNames();
      this.actions.forEach((action, i) => {
        const on = p.clip === 'All' || p.clip === names[i];
        if (on !== action.isRunning()) { if (on) action.play(); else action.stop(); }
        if (!on) return;
        const d = Math.max(this.clips[i].duration, 0.01);
        const cycles = Math.max(1, Math.round((p.seconds * p.animSpeed) / d));
        action.time = ((t * cycles) % 1) * d * 0.99999;
      });
      this.mixer.update(0);
    }

    // particles rise, fall or hang in the air, and twinkle: all periodic in t
    const pos = this.pointsGeo.attributes.position;
    const n = Math.min(Math.round(p.particles), this.motes.length);
    const top = this.half.y * 2 + 0.25;
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const u = (m.ph + m.k * t) % 1;
      const sway = Math.sin(m.wob + 4 * Math.PI * t);
      if (i >= n) { pos.setXYZ(i, 0, -999, 0); continue; }
      if (p.particleMove === 'Fall') {
        pos.setXYZ(i, m.x + 0.06 * sway + 0.35 * u, 0.02 + (1 - u) * top, m.z + 0.03 * sway);
      } else if (p.particleMove === 'Float') {
        const on = ((m.tw + m.twk * t) % 1) < 0.72;
        if (on) pos.setXYZ(i, m.x + 0.05 * sway, 0.05 + m.ph * top + 0.04 * Math.cos(m.wob + 2 * Math.PI * t), m.z);
        else pos.setXYZ(i, 0, -999, 0);
      } else {
        const on = ((m.tw + m.twk * t) % 1) < 0.72;
        if (on) pos.setXYZ(i, m.x + 0.04 * sway, 0.02 + u * top, m.z);
        else pos.setXYZ(i, 0, -999, 0);
      }
    }
    pos.needsUpdate = true;

    // camera: stands still or turns around the model, with an eased push-in at mid loop
    let k = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
    k = k * k * (3 - 2 * k);
    const az = THREE.MathUtils.degToRad(p.startAngle + 360 * Math.round(p.turns) * t);
    const el = THREE.MathUtils.degToRad(p.camEl);
    const zoom = p.zoom * (1 + p.push * k);
    const iso = p.lens === 'Isometric';
    const cam = iso ? this.ortho : this.persp;
    this.camera = cam;
    const dist = iso ? 8 : this.fitDist / zoom;
    // the frame slides sideways and up along the picture plane
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const up = new THREE.Vector3(-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el));
    const look = this.target.clone().addScaledVector(right, p.panX).addScaledVector(up, p.panY);
    cam.position.set(
      look.x + dist * Math.sin(az) * Math.cos(el),
      look.y + dist * Math.sin(el),
      look.z + dist * Math.cos(az) * Math.cos(el)
    );
    cam.near = Math.max(0.05, dist - 4);
    cam.far = dist + 4;
    if (iso) {
      const hh = this.fitHalf / zoom;
      cam.top = hh;
      cam.bottom = -hh;
      cam.right = hh * (this.w / this.h);
      cam.left = -cam.right;
      this.pxWorld = (2 * hh) / this.h;
    } else {
      this.pxWorld = (2 * dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / this.h;
    }
    cam.lookAt(look);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this._syncLamps(t);
    this._syncSmoke(t);

    const la = THREE.MathUtils.degToRad(p.lightAz);
    const le = THREE.MathUtils.degToRad(p.lightEl);
    const dir = new THREE.Vector3(Math.sin(la) * Math.cos(le), Math.sin(le), Math.cos(la) * Math.cos(le));
    this.key.position.copy(this.target).addScaledVector(dir, 6);
    this.key.target.position.copy(this.target);
    this.back.position.copy(this.target).addScaledVector(new THREE.Vector3(-dir.x, 0.35, -dir.z).normalize(), 6);
    this.back.target.position.copy(this.target);
    this.base.visible = !!p.base;
  }

  _uniforms() {
    const p = this.params;
    const c = this.compMat.uniforms;
    c.tAlbedo.value = this.rtAlbedo.texture;
    c.tDepth.value = this.rtAlbedo.depthTexture;
    c.tLight.value = this.rtLight.texture;
    c.tEmis.value = this.rtEmis.texture;
    c.tLocal.value = this.rtLocal.texture;
    c.tFx.value = this.rtFx.texture;
    c.tBloom.value = this.rtBlurA.texture;
    c.uOrtho.value = this.camera.isOrthographicCamera ? 1 : 0;
    c.uDay.value = p.daylight;
    c.uBloom.value = p.bloom * 1.6;
    c.uBg.value.copy(hex3(p.bg));
    c.uNear.value = this.camera.near;
    c.uFar.value = this.camera.far;
    c.uLightCol.value.copy(hex3(p.lightCol));
    c.uDarkCol.value.copy(hex3(p.darkCol));
    c.uShadowCol.value.copy(hex3(p.shadowCol));
    c.uGrade.value = p.grade;
    c.uKeep.value = p.keep;
    c.uShadowMix.value = p.shadowMix;
    c.uExposure.value = p.exposure;
    c.uBands.value = Math.round(p.bands);
    c.uSoft.value = p.soft;
    c.uFill.value = p.fill;
    c.uRim.value = p.rim;
    c.uCreases.value = p.creases;
    c.uEdges.value = p.edges;
    c.uOutline.value = p.outline;

    const f = this.finalMat.uniforms;
    f.tComp.value = this.rtComp.texture;
    f.uDither.value = p.dither * 0.14;
    const bg = hex3(p.bg);
    const tint = hex3(p.grade > 0.3 ? p.lightCol : p.shadowCol);
    f.uBg.value.copy(bg);
    f.uHalo1.value.copy(bg).lerp(tint, 0.08);
    f.uHalo2.value.copy(bg).lerp(tint, 0.16);
    for (const u of [f.uBg, f.uHalo1, f.uHalo2]) u.value.multiplyScalar(255).round().divideScalar(255);
    f.uHaloAmt.value = p.glow;
    // the glow sits on the ground under the model
    const g = new THREE.Vector3(0, -0.05, 0).project(this.camera);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const e = new THREE.Vector3(0, -0.05, 0).addScaledVector(right, (this.half.r + 0.2) * 1.45).project(this.camera);
    const rx = Math.abs(e.x - g.x) * 0.5;
    f.uHaloC.value.set(g.x * 0.5 + 0.5, g.y * 0.5 + 0.5);
    f.uHaloR.value.set(rx, Math.max(rx * (this.w / this.h) * Math.sin(THREE.MathUtils.degToRad(p.camEl)), 0.02));
  }

  _pass(name, target) {
    for (const mesh of this.meshes) mesh.material = mesh.userData.pd[name];
    this.base.material = this.base.userData.pd[name];
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
  }

  _quad(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  // The daylight rig and the lamps never shine in the same pass.
  _rig(lamps) {
    this.key.visible = this.sky.visible = this.back.visible = !lamps;
    for (const o of this._lampObjs.values()) o.visible = lamps;
  }

  _draw(mode) {
    const r = this.renderer;
    const p = this.params;
    this.points.visible = false;
    this._rig(false);
    this._pass('albedo', this.rtAlbedo);
    r.shadowMap.needsUpdate = true;
    this._pass('light', this.rtLight);
    if (mode === 0) {
      // lamps: white surfaces under the coloured lights
      if (this._lampObjs.size) {
        this.waterMat.uniforms.uT.value = this.t;
        this.waterMat.uniforms.uCycles.value = Math.max(1, Math.round(p.seconds / 5));
        this._quad(this.waterMat, this.rtWater);
        this._rig(true);
        r.shadowMap.needsUpdate = true;
        this._pass('light', this.rtLocal);
        this._rig(false);
        this.localCleared = false;
      } else if (!this.localCleared) {
        r.setRenderTarget(this.rtLocal);
        r.clear();
        this.localCleared = true;
      }
      this._pass('emis', this.rtEmis);
      // smoke and glass, tested against the scene's depth
      this.fxShared.tDepth.value = this.rtAlbedo.depthTexture;
      this.camera.layers.set(1);
      r.setRenderTarget(this.rtFx);
      r.clear();
      r.render(this.scene, this.camera);
      this.camera.layers.set(0);
      // the glow around bright things
      const b = this.blurMat.uniforms;
      const blur = (from, to, x, y) => {
        b.tMap.value = from.texture;
        b.uStep.value.set(x / this.w, y / this.h);
        this._quad(this.blurMat, to);
      };
      blur(this.rtEmis, this.rtBlurB, 1, 0);
      blur(this.rtBlurB, this.rtBlurA, 0, 1);
      blur(this.rtBlurA, this.rtBlurB, 2.5, 0);
      blur(this.rtBlurB, this.rtBlurA, 0, 2.5);
      // particles go in after the glow is taken, so each stays one crisp dot
      if (p.particles > 0) {
        this.pointsMat.color.set(p.particleCol);
        this.pointsMat.size = Math.round(p.particleSize);
        this.points.visible = true;
        this.camera.layers.set(2);
        r.autoClear = false;
        r.setRenderTarget(this.rtEmis);
        r.render(this.scene, this.camera);
        r.autoClear = true;
        this.camera.layers.set(0);
        this.points.visible = false;
      }
    }
    this._uniforms();
    this.compMat.uniforms.uMode.value = mode;
    this._quad(this.compMat, this.rtComp);
  }

  _read(target) {
    const buf = new Uint8Array(this.w * this.h * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, this.w, this.h, buf);
    return buf;
  }

  // Looks at the whole loop and fixes the tone range and the palette for it.
  learn() {
    const keep = this.t;
    const steps = 8;
    const c = this.compMat.uniforms;
    // tone range of the model's own colours
    const hist = new Float64Array(256);
    let total = 0;
    for (let i = 0; i < steps; i += 2) {
      this._pose(i / steps);
      this._draw(1);
      const px = this._read(this.rtComp);
      for (let j = 0; j < px.length; j += 4) {
        if (px[j + 3] < 128) continue;
        hist[Math.round(0.3 * px[j] + 0.59 * px[j + 1] + 0.11 * px[j + 2])]++;
        total++;
      }
    }
    let lo = 0, hi = 255, acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.03) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.03) { hi = i; break; } }
    lo = total ? lo / 255 : 0;
    hi = total ? hi / 255 : 1;
    if (hi - lo < 0.3) {
      // a model with one flat colour: park it on the light tone, let the light do the rest
      const mid = (hi + lo) / 2;
      lo = mid - 0.18;
      hi = mid + 0.12;
    }
    c.uLumLo.value = lo;
    c.uLumHi.value = hi;

    const frames = [];
    for (let i = 0; i < steps; i++) {
      this._pose(i / steps);
      this._draw(0);
      frames.push(this._read(this.rtComp));
    }
    const n = Math.max(2, Math.min(Math.round(this.params.colors), MAX_PAL - 1));
    this.palette = learnPalette(frames, n);
    const u = this.finalMat.uniforms;
    this.palette.forEach((col, i) => u.uPal.value[i].set(col[0] / 255, col[1] / 255, col[2] / 255));
    u.uPalN.value = this.palette.length;
    this.paletteDirty = false;
    this._pose(keep);
  }

  // Draws loop position t (0..1). With toScreen false the picture stays in rtFinal.
  render(t, toScreen = true) {
    if (this.paletteDirty && (this.autoLearn || !this.palette.length)) { this.t = t; this.learn(); }
    this._pose(t);
    this._draw(0);
    this._quad(this.finalMat, this.rtFinal);
    if (toScreen) {
      this.copyMat.uniforms.tMap.value = this.rtFinal.texture;
      this._quad(this.copyMat, null);
    }
  }

  // The finished frame as RGBA bytes, top row first.
  readFrame(t) {
    if (this.paletteDirty) { this.t = t; this.learn(); }
    this.render(t, false);
    const raw = this._read(this.rtFinal);
    const out = new Uint8Array(raw.length);
    const row = this.w * 4;
    for (let y = 0; y < this.h; y++) out.set(raw.subarray((this.h - 1 - y) * row, (this.h - y) * row), y * row);
    return out;
  }
}
