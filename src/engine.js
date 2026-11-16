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
  particles: 24,
  particleCol: '#ffd978',
  base: false,
  // camera
  camEl: 26,
  zoom: 1.0,
  startAngle: -30,
  turns: 1,
  push: 0.2,
  seconds: 12,
};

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
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform int uMode;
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
  float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}
void main() {
  vec4 A = texture2D(tAlbedo, vUv);
  vec4 E = texture2D(tEmis, vUv);
  float em = max(E.r, max(E.g, E.b));
  if (A.a < 0.5) {
    // nothing here, or a particle floating over the background
    gl_FragColor = em > 0.04 ? vec4(toGamma(E.rgb), 1.0) : vec4(0.0);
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

  if (em > 0.04) c = mix(c, toGamma(min(E.rgb, vec3(1.0))), smoothstep(0.04, 0.35, em));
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
  vec3 q = c.rgb + (b - 0.5) * uDither;
  if (uPalN > 0) {
    float bd = 1e9;
    vec3 bc = q;
    for (int i = 0; i < ${MAX_PAL}; i++) {
      if (i >= uPalN) break;
      vec3 d = q - uPal[i];
      float dd = dot(d * d, vec3(2.0, 4.0, 3.0));
      if (dd < bd) { bd = dd; bc = uPal[i]; }
    }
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
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 50);
    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.meshes = [];
    this.mixer = null;
    this.clip = null;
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
    this.camera.aspect = w / h;
    for (const rt of [this.rtAlbedo, this.rtLight, this.rtEmis, this.rtComp, this.rtFinal]) rt?.dispose();
    const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const hdr = { ...opts, type: THREE.HalfFloatType };
    this.rtAlbedo = new THREE.WebGLRenderTarget(w, h, hdr);
    this.rtAlbedo.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.rtLight = new THREE.WebGLRenderTarget(w, h, hdr);
    this.rtEmis = new THREE.WebGLRenderTarget(w, h, hdr);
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

  setModel(root, animations = []) {
    for (const mesh of this.meshes) {
      for (const s of mesh.userData.pd.sets) { s.albedo.dispose(); s.light.dispose(); s.emis.dispose(); }
      mesh.geometry?.dispose?.();
    }
    this.holder.clear();
    this.meshes = [];
    this.mixer = null;
    this.clip = null;
    let triangles = 0;
    root.traverse((o) => {
      if (o.isMesh) {
        this._adopt(o);
        this.meshes.push(o);
        const g = o.geometry;
        triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
      } else if (o.isLine || o.isPoints || o.isLight || o.isCamera) {
        o.visible = false;
      }
    });
    this.stats = { triangles: Math.round(triangles), meshes: this.meshes.length };

    this.holder.add(root);
    this.holder.position.set(0, 0, 0);
    this.holder.scale.setScalar(1);
    if (animations.length) {
      this.mixer = new THREE.AnimationMixer(root);
      this.clip = animations.reduce((a, b) => (b.duration > a.duration ? b : a));
      this.mixer.clipAction(this.clip).play();
      this.mixer.setTime(0);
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
    this._fit();
    this._buildMotes();
    this.paletteDirty = true;
  }

  _fit() {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const el = THREE.MathUtils.degToRad(this.params.camEl);
    const vert = this.half.y * Math.cos(el) + this.half.r * Math.sin(el);
    this.fitDist = Math.max(vert / tan, this.half.r / (tan * this.camera.aspect)) * 1.16 + this.half.r;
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
      const d = Math.max(this.clip.duration, 0.01);
      const cycles = Math.max(1, Math.round(p.seconds / d));
      this.mixer.setTime(t * cycles * d * 0.99999);
    }

    // particles rise and twinkle, all periodic in t
    const pos = this.pointsGeo.attributes.position;
    const n = Math.min(Math.round(p.particles), this.motes.length);
    const top = this.half.y * 2 + 0.25;
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const u = (m.ph + m.k * t) % 1;
      const on = i < n && ((m.tw + m.twk * t) % 1) < 0.72;
      if (on) pos.setXYZ(i, m.x + 0.04 * Math.sin(m.wob + 4 * Math.PI * t), 0.02 + u * top, m.z);
      else pos.setXYZ(i, 0, -999, 0);
    }
    pos.needsUpdate = true;

    // camera: turns around the model, with an eased push-in at mid loop
    let k = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
    k = k * k * (3 - 2 * k);
    const az = THREE.MathUtils.degToRad(p.startAngle + 360 * Math.round(p.turns) * t);
    const el = THREE.MathUtils.degToRad(p.camEl);
    const dist = this.fitDist / (p.zoom * (1 + p.push * k));
    this.camera.position.set(
      this.target.x + dist * Math.sin(az) * Math.cos(el),
      this.target.y + dist * Math.sin(el),
      this.target.z + dist * Math.cos(az) * Math.cos(el)
    );
    this.camera.near = Math.max(0.05, dist - 4);
    this.camera.far = dist + 4;
    this.camera.lookAt(this.target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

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

  _draw(mode) {
    const r = this.renderer;
    this.points.visible = false;
    this._pass('albedo', this.rtAlbedo);
    r.shadowMap.needsUpdate = true;
    this._pass('light', this.rtLight);
    this.points.visible = this.params.particles > 0;
    this.pointsMat.color.set(this.params.particleCol);
    this._pass('emis', this.rtEmis);
    this.points.visible = false;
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
