// Final section: scroll-driven 3D Big Ben + New Year countdown.
// Three.js scene (tower, streets with traffic, snow), camera keyframes scrubbed by GSAP ScrollTrigger;
// the camera eases toward the scroll target with lag, banks into moves and leans to the cursor.
// The model is a real GLB at MODEL_URL; without it the section says where to put it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const MODEL_URL = 'models/big-ben.glb';
// Tuning for the model: which way its clock face looks, and where the dials sit (share of height).
const CLOCK_MAT = /clock|dial|Material\.007/i; // dial material(s) in the GLB: they glow, and they set the framing
const FRONT_YAW = 0;          // extra turn (radians) if a different face should end up in front
let clockY = 0.6;             // dial centre height / tower height (measured from the model on load)
const H = 10;                 // tower height in scene units after normalising
const FLOOD = 3.2;            // warm floodlight strength
const TARGET_DATE = new Date(2027, 0, 1, 0, 0, 0); // local midnight

const section = document.getElementById('bigben');
const stage = section && section.querySelector('.bb-stage');
if (section && stage) init();

function init() {
  const canvas = stage.querySelector('.bb-canvas');
  const note = stage.querySelector('.bb-note');
  const timerWrap = stage.querySelector('.bb-final');
  const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const countdown = makeCountdown(stage.querySelector('.bb-count'));

  // ---------- renderer / scene ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 1.6));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
    const HORIZON = 0x1c2d5c;
  scene.fog = new THREE.FogExp2(HORIZON, 0.011);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 600);

  scene.add(makeSky(HORIZON));
  // soft studio reflections so stone, metal and the roof read as detailed, not flat
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.18;
  const city = makeCity(scene, mobile);

  // moon-ish cool key + dim sky fill; warm floodlights from the ground
  scene.add(new THREE.HemisphereLight(0x4a64a8, 0x0b0d14, 0.55));
  const moon = new THREE.DirectionalLight(0x9fb4ff, 0.9);
  moon.position.set(-14, 26, 9);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  Object.assign(moon.shadow.camera, { left: -9, right: 9, top: 13, bottom: -2, near: 1, far: 70 });
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.02;
  scene.add(moon);
  const floods = [];
  [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([sx, sz]) => {
    const s = new THREE.SpotLight(0xffb15c, FLOOD, 0, Math.PI / 6, 0.7, 0);
    s.position.set(sx * 3.2, 0.2, sz * 3.2);
    s.target.position.set(0, H * 0.5, 0);
    // one floodlight casts shadows: buttresses and ledges throw lines up the shaft
    if (sx === 1 && sz === 1) {
      s.castShadow = true;
      s.shadow.mapSize.setScalar(mobile ? 512 : 1024);
      s.shadow.bias = -0.0006;
      s.shadow.camera.near = 0.5;
      s.shadow.camera.far = H * 1.5;
    }
    scene.add(s, s.target);
    floods.push(s);
  });
  const crown = new THREE.PointLight(0xffd38a, 1.2, H * 0.35, 0);
  crown.position.set(0, H * 0.82, 0);
  scene.add(crown);

  const snow = makeSnow(mobile ? 1400 : 3600);
  scene.add(snow);

  // ---------- post: bloom + grading (tone map in OutputPass) ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------- model ----------
  const tower = new THREE.Group();
  scene.add(tower);
  let towerWidth = H * 0.13;
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
  loader.setDRACOLoader(draco);
  let loadStarted = false;
  function loadModel() {
    if (loadStarted) return;
    loadStarted = true;
    note.textContent = 'Загружаем Биг-Бен…';
    note.hidden = false;
    loader.load(MODEL_URL, gltf => {
      const model = gltf.scene;
      const clocks = [];
      model.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => {
          // near-mirror metal only throws hot streaks from the floodlights
          if (m.metalness > 0.3) m.roughness = Math.max(m.roughness, 0.42);
          m.side = THREE.FrontSide; // double-sided faces break shadow maps (acne on both sides)
          if (!CLOCK_MAT.test(m.name || '')) return;
          clocks.push(o);
          m.emissive = new THREE.Color(0xffd890);
          m.emissiveMap = m.map;
          m.emissiveIntensity = 1.6;
        });
      });
      // normalise: height H, base on the ground, centred on the axis
      let box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      model.scale.setScalar(H / size.y);
      model.updateMatrixWorld(true);
      box.setFromObject(model);
      const c = box.getCenter(new THREE.Vector3());
      model.position.set(-c.x, -box.min.y, -c.z);
      model.updateMatrixWorld(true);
      // turn the dial nearest to +Z so it looks straight at +Z (the final, frontal shot)
      const centres = clocks.map(o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()));
      const pivot = new THREE.Group();
      pivot.add(model);
      if (centres.length) {
        const front = centres.reduce((a, b) => (b.z > a.z ? b : a));
        pivot.rotation.y = -Math.atan2(front.x, front.z) + FRONT_YAW;
        clockY = centres.reduce((a, v) => a + v.y, 0) / centres.length / H;
      } else pivot.rotation.y = FRONT_YAW;
      pivot.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(pivot);
      const sz = box.getSize(new THREE.Vector3());
      towerWidth = Math.min(sz.x, sz.z);
      tower.add(pivot);
      addDialGlow(clocks.map(o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3())));
      note.hidden = true;
      kick();
    }, undefined, err => {
      console.warn('[bigben] model failed', err);
      note.innerHTML = '3D-модель Биг-Бена не найдена.<br><small>Положите файл <b>' + MODEL_URL + '</b> в репозиторий сайта.</small>';
      note.hidden = false;
      note.classList.add('is-error');
    });
  }

  // soft additive glow in front of each dial, so faces read as lit from inside
  function addDialGlow(centres) {
    const tex = glowTexture();
    centres.forEach(p => {
      const out = new THREE.Vector3(p.x, 0, p.z).normalize();
      const mat = new THREE.SpriteMaterial({ map: tex, color: 0xffc865, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.4, fog: false });
      const s = new THREE.Sprite(mat);
      s.position.copy(p).addScaledVector(out, 0.08);
      s.scale.setScalar(towerWidth * 0.95);
      tower.add(s);
    });
  }

  // ---------- camera path ----------
  // Keyframes like a shot list; the camera holds at each, flies in between (ease in-out),
  // dips toward the street mid-move and catches up to the scroll with lag.
  const tmp = new THREE.Vector3();
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const DEG = Math.PI / 180;

  function finalFrame() {
    // tower takes the lower ~60% of the frame, the countdown lives above the spire
    const tan = Math.tan(camera.fov * DEG / 2);
    const viewH = Math.max(H / 0.6, (towerWidth * 3.2) / camera.aspect);
    return { dist: viewH / 2 / tan, ty: 0.46 * viewH }; // base sits ~4% above the bottom edge
  }
  function keys() {
    const end = finalFrame();
    const cY = H * clockY;
    return [
      // 0: close on the dials, 45° so two faces show
      { a: 45, d: Math.max(towerWidth * 3.4, H * 0.3), ty: cY, cy: cY - towerWidth * 0.55, roll: 0 },
      // 1: swoop down over the street: traffic and lamps below, the tower rising out of the city
      { a: 34, d: H * 1.5, ty: H * 0.42, cy: H * 0.3, roll: -3 },
      // 2: rise and pull back, the city opens up, angle closing
      { a: 14, d: end.dist * 0.72, ty: H * 0.52, cy: H * 0.42, roll: 2 },
      // 3: frontal and symmetric, room for the countdown above
      { a: 0, d: end.dist, ty: end.ty, cy: end.ty, roll: 0 }
    ];
  }
  function targetAt(p) {
    const K = keys();
    const x = clamp(p, 0, 1) * (K.length - 1);
    const i = Math.min(K.length - 2, Math.floor(x)), f = x - i;
    const t = ease(clamp((f - 0.12) / 0.76, 0, 1));
    const A = K[i], B = K[i + 1], m = Math.sin(t * Math.PI);
    return {
      a: lerp(A.a, B.a, t),
      d: Math.exp(lerp(Math.log(A.d), Math.log(B.d), t)),
      ty: lerp(A.ty, B.ty, t),
      cy: lerp(A.cy, B.cy, t) - m * H * 0.05, // the dip mid-move
      roll: lerp(A.roll, B.roll, t),
      moving: m
    };
  }
  const state = { p: 0 };
  const cur = targetAt(0);
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  if (!mobile) addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = 1 - e.clientY / innerHeight * 2; }, { passive: true });

  function placeCamera(dt, t) {
    const tg = targetAt(state.p);
    const k = reduced ? 1 : 1 - Math.exp(-dt * 3.2);
    const prevA = cur.a;
    ['a', 'd', 'ty', 'cy', 'roll', 'moving'].forEach(n => { cur[n] += (tg[n] - cur[n]) * k; });
    const va = dt > 0 ? (cur.a - prevA) / dt : 0;
    const km = 1 - Math.exp(-dt * 2);
    mouse.sx += (mouse.x - mouse.sx) * km;
    mouse.sy += (mouse.y - mouse.sy) * km;
    // the lean to the cursor and the hand-held float fade out on the final frontal frame
    const free = reduced ? 0 : 1 - clamp((state.p - 0.85) / 0.15, 0, 1);
    const hover = (Math.sin(t * 0.7) * 0.6 + Math.sin(t * 1.3) * 0.25) * free;
    const angle = (cur.a + mouse.sx * 4 * free) * DEG;
    camera.position.set(Math.sin(angle) * cur.d, cur.cy + (hover * 0.04 + mouse.sy * 0.25 * free) * H * 0.1, Math.cos(angle) * cur.d);
    camera.lookAt(tmp.set(0, cur.ty, 0));
    // bank into the orbit like a drone
    camera.rotateZ((cur.roll + clamp(va * 0.6, -6, 6) + hover * 0.6) * DEG);
    camera.updateMatrixWorld();
  }

  // ---------- size / loop ----------
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w * (mobile ? 0.5 : 1), h * (mobile ? 0.5 : 1));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    kick();
  }
  new ResizeObserver(resize).observe(stage);

  let visible = false, raf = 0;
  const clock = new THREE.Clock();
  function frame() {
    raf = 0;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    snow.material.uniforms.uTime.value = reduced ? 0 : t;
    city.update(reduced ? 0 : t);
    floods.forEach((s, i) => { s.intensity = FLOOD * (0.96 + 0.04 * Math.sin(t * 1.3 + i)); });
    placeCamera(dt, t);
    composer.render();
    if (visible && !reduced) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  new IntersectionObserver(entries => {
    const e = entries[0];
    if (e.isIntersecting) loadModel();
    visible = e.intersectionRatio > 0 && e.isIntersecting;
    countdown.setRunning(visible);
    if (visible) kick();
  }, { rootMargin: '120% 0px 120% 0px' }).observe(section);

  // ---------- scroll: sticky stage + scrub ----------
  // The stage is pinned by CSS (position: sticky inside a tall section), not by ScrollTrigger's pin:
  // a JS pin could get stuck as a fixed layer over the wall when the page height changed
  // (e.g. after posting a message) and ScrollTrigger refreshed mid-scroll.
  const gsap = window.gsap, ST = window.ScrollTrigger;
  if (!gsap || !ST) {
    note.textContent = 'Не загрузилась анимация (GSAP). Обновите страницу.';
    note.hidden = false;
    return;
  }
  gsap.registerPlugin(ST);
  gsap.set(timerWrap, { autoAlpha: 0, y: 30 });
  let shown = false;
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: section,
      start: 'top top',
      end: 'bottom bottom',
      scrub: true, // the camera adds its own lag (see placeCamera)
      invalidateOnRefresh: true,
      onUpdate: self => { if (reduced) kick(); }
    }
  });
  tl.to(state, { p: 1, duration: 1, onUpdate: kick })
    .to(timerWrap, {
      autoAlpha: 1, y: 0, duration: 0.18, ease: 'power2.out',
      onStart: () => { if (!shown) { shown = true; countdown.intro(); } }
    }, 0.9)
    .to({}, { duration: 0.12 }); // a short hold on the final frame before the page moves on

  // refresh() jumps the scroll to 0 and back to measure; with html { scroll-behavior: smooth }
  // that jump becomes an animation and the measurements go wrong. Make it instant while it runs.
  const root = document.documentElement;
  ST.addEventListener('refreshInit', () => { root.style.scrollBehavior = 'auto'; });
  ST.addEventListener('refresh', () => { root.style.scrollBehavior = ''; });

  // sections above (wall, photos) load late and change height: keep the scrub range right
  let refreshT = 0;
  new ResizeObserver(() => { clearTimeout(refreshT); refreshT = setTimeout(() => ST.refresh(), 200); })
    .observe(document.querySelector('.page') || document.body);

  placeCamera(0, 0);
  resize();
}

// ---------- scene pieces ----------
function makeSky(horizonHex) {
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uHorizon: { value: new THREE.Color(horizonHex) },
      uMid: { value: new THREE.Color(0x0b1638) },
      uZenith: { value: new THREE.Color(0x02060f) }
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uHorizon, uMid, uZenith;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        // horizon = fog colour, so the ground melts into the sky
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, h));
        col = mix(col, uZenith, smoothstep(0.3, 0.95, h));
        vec3 cell = floor(vDir * 260.0);
        float s = hash(cell);
        float star = step(0.9975, s) * smoothstep(0.05, 0.4, h);
        col += vec3(0.9, 0.92, 1.0) * star * (0.4 + 0.6*hash(cell+3.0));
        gl_FragColor = vec4(col, 1.0);
      }`
  });
  return new THREE.Mesh(geo, mat);
}

// ---------- Westminster-ish night city: roads, river, lamps, lit blocks, moving traffic ----------
// Scale: H = 10 units ≈ 96 m, so 1 unit ≈ 10 m. Everything is instanced: a handful of draw calls.
function makeCity(scene, mobile) {
  const ROAD_W = 1.6, RIVER_X0 = 8, RIVER_X1 = 22;
  const roads = [ // axis, fixed coordinate, from, to
    { ax: 'x', c: 3.2, from: -70, to: 70 },   // in front of the tower, runs over the bridge
    { ax: 'z', c: 3.2, from: -70, to: 2.4 },  // beside it, up to the junction
    { ax: 'x', c: -6, from: -70, to: RIVER_X0 - 0.5 },
    { ax: 'z', c: -5.5, from: -70, to: 2.4 }
  ];
  const onRoad = (x, z, pad) => roads.some(r => r.ax === 'x'
    ? Math.abs(z - r.c) < ROAD_W / 2 + pad && x > r.from - pad && x < r.to + pad
    : Math.abs(x - r.c) < ROAD_W / 2 + pad && z > r.from - pad && z < r.to + pad);

  // ground: snow-dusted pavement; a stone plaza under the tower
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x2b3343, roughness: 0.9 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.8 }));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.005;
  plaza.receiveShadow = true;
  scene.add(plaza);

  // roads with lane markings
  const roadTex = canvasTex(64, 256, g => {
    g.fillStyle = '#16181d'; g.fillRect(0, 0, 64, 256);
    g.fillStyle = '#9a8f78'; g.fillRect(31, 0, 2, 120);           // dashed centre line
    g.fillStyle = '#6f6a5e'; g.fillRect(3, 0, 2, 256); g.fillRect(59, 0, 2, 256); // edges
  });
  roadTex.wrapT = THREE.RepeatWrapping;
  roads.forEach(r => {
    const len = r.to - r.from;
    const tex = roadTex.clone();
    tex.repeat.set(1, len / 4);
    tex.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, len), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.1 }));
    m.rotation.x = -Math.PI / 2;
    if (r.ax === 'x') { m.rotation.z = Math.PI / 2; m.position.set((r.from + r.to) / 2, 0.01, r.c); }
    else m.position.set(r.c, 0.01, (r.from + r.to) / 2);
    m.receiveShadow = true;
    scene.add(m);
  });

  // the Thames: dark, glossy, picks up the lights; a bridge carries the front road across
  const river = new THREE.Mesh(new THREE.PlaneGeometry(RIVER_X1 - RIVER_X0, 400),
    new THREE.MeshStandardMaterial({ color: 0x14233f, roughness: 0.22, metalness: 0.55 }));
  river.rotation.x = -Math.PI / 2;
  river.position.set((RIVER_X0 + RIVER_X1) / 2, 0.02, 0);
  scene.add(river);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(RIVER_X1 - RIVER_X0 + 1, 0.12, ROAD_W + 0.5), new THREE.MeshStandardMaterial({ color: 0x2f4a3c, roughness: 0.6 }));
  bridge.position.set((RIVER_X0 + RIVER_X1) / 2, 0.0, 3.2);
  scene.add(bridge);

  // city blocks on a grid, kept off the roads, the river, the plaza and the frontal sight line.
  // Windows are drawn in the shader from world position, so every building gets the same
  // floor height and window size whatever its proportions.
  const blockMat = new THREE.MeshStandardMaterial({ color: 0x4d463f, roughness: 0.85 });
  blockMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 wp4 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwp4 = instanceMatrix * wp4;\n#endif\nwp4 = modelMatrix * wp4; vWP = wp4.xyz;\nvWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;\nfloat h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float side = abs(vWN.x) > 0.5 ? vWP.z : vWP.x;
        vec2 g = vec2(side / 0.26, vWP.y / 0.34);
        vec2 cell = floor(g), f = fract(g);
        float win = step(0.28, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.85);
        float lit = step(0.6, h21(cell + floor(vWP.xz * 0.37))) * step(0.12, vWP.y) * (1.0 - step(0.5, vWN.y));
        float warm = h21(cell * 1.7);
        diffuseColor.rgb *= 1.0 - 0.55 * win;
        totalEmissiveRadiance += win * lit * mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.85, 0.6), warm) * (0.45 + 0.45 * warm);`);
  };
  const lots = [];
  const CELL = 3.4;
  for (let gx = -18; gx <= 18; gx++) for (let gz = -18; gz <= 18; gz++) {
    const x = gx * CELL + 1.1, z = gz * CELL - 0.6, r = 1.35;
    if (Math.abs(x) < 3 + r && Math.abs(z) < 3 + r) continue;          // tower plaza
    if (x + r > RIVER_X0 - 0.3 && x - r < RIVER_X1 + 0.3) continue;      // river
    if (Math.abs(x) < 4.8 + r && z > 0) continue;                         // frontal sight line
    if (onRoad(x, z, r + 0.3)) continue;
    if (Math.hypot(x, z) > 62) continue;
    lots.push([x, z]);
  }
  if (mobile) lots.splice(0, lots.length, ...lots.filter(([x, z]) => Math.hypot(x, z) < 40));
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), blockMat, lots.length);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
  lots.forEach(([x, z], i) => {
    const near = Math.hypot(x, z) < 14;
    const floors = 3 + Math.floor(Math.random() * (near ? 5 : 10));
    blocks.setMatrixAt(i, M.compose(P.set(x, 0, z), Q.identity(), S.set(2.3 + Math.random() * 0.6, floors * 0.34 + 0.1, 2.3 + Math.random() * 0.6)));
  });
  blocks.receiveShadow = true;
  scene.add(blocks);

  // street lamps: dark poles, warm bulbs (bloom makes them glow), soft pools of light on the road
  const lampSpots = [];
  roads.forEach(r => {
    for (let u = r.from + 1; u < r.to - 0.5; u += 2.4) for (const side of [-1, 1]) {
      const off = side * (ROAD_W / 2 + 0.18);
      const x = r.ax === 'x' ? u : r.c + off, z = r.ax === 'x' ? r.c + off : u;
      if (Math.abs(x) < 2.6 && Math.abs(z) < 2.6) continue;
      if (x > RIVER_X0 && x < RIVER_X1 && r.ax !== 'x') continue;
      lampSpots.push([x, z]);
    }
  });
  if (mobile) lampSpots.splice(0, lampSpots.length, ...lampSpots.filter((_, i) => i % 2 === 0));
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.026, 0.55, 5).translate(0, 0.275, 0),
    new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.5, metalness: 0.6 }), lampSpots.length);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6).translate(0, 0.58, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 1.2) }), lampSpots.length);
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2).translate(0, 0.02, 0),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffb466, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }), lampSpots.length);
  lampSpots.forEach(([x, z], i) => {
    M.makeTranslation(x, 0, z);
    poles.setMatrixAt(i, M); bulbs.setMatrixAt(i, M); pool.setMatrixAt(i, M);
  });
  scene.add(poles, bulbs, pool);

  // traffic: two lanes per road, cars loop along their lane
  const carGeo = mergeBoxes([[0.46, 0.1, 0.2, 0, 0.075, 0], [0.26, 0.08, 0.18, -0.03, 0.16, 0]]);
  const headGeo = mergeBoxes([[0.02, 0.03, 0.04, 0.235, 0.09, 0.06], [0.02, 0.03, 0.04, 0.235, 0.09, -0.06]]);
  const tailGeo = mergeBoxes([[0.02, 0.025, 0.05, -0.235, 0.095, 0.06], [0.02, 0.025, 0.05, -0.235, 0.095, -0.06]]);
  const beamGeo = new THREE.PlaneGeometry(1.1, 0.5).rotateX(-Math.PI / 2).translate(0.8, 0.025, 0);
  const lanes = [];
  roads.forEach(r => [-1, 1].forEach(dir => lanes.push({ r, dir, off: -dir * ROAD_W * 0.22 })));
  const perLane = mobile ? 5 : 9;
  const cars = [];
  lanes.forEach(l => {
    const len = l.r.to - l.r.from;
    for (let i = 0; i < perLane; i++) cars.push({ l, len, s0: (i + Math.random() * 0.6) * len / perLane, v: 1.4 + Math.random() * 1.4 });
  });
  const palette = [0x15161a, 0x5a1614, 0xd8d6d0, 0x23304a, 0x2b2b2e, 0x6d6a62, 0x10351f];
  const body = new THREE.InstancedMesh(carGeo, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5 }), cars.length);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.5, 5.4) }), cars.length);
  const tails = new THREE.InstancedMesh(tailGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.25, 0.15) }), cars.length);
  const beams = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ map: beamTexture(), color: 0xfff1d0, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }), cars.length);
  const col = new THREE.Color();
  cars.forEach((c, i) => body.setColorAt(i, col.set(palette[i % palette.length])));
  [body, heads, tails, beams].forEach(m => { m.frustumCulled = false; scene.add(m); });
  body.castShadow = true;

  function update(t) {
    cars.forEach((c, i) => {
      const { r, dir, off } = c.l;
      const u = r.from + ((c.s0 + c.v * t) % c.len);
      const along = dir > 0 ? u : r.to - (u - r.from);
      const x = r.ax === 'x' ? along : r.c + off;
      const z = r.ax === 'x' ? r.c + off : along;
      const yaw = r.ax === 'x' ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      const y = r.ax === 'x' && x > RIVER_X0 && x < RIVER_X1 ? 0.06 : 0;
      M.compose(P.set(x, y, z), Q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw), S.setScalar(1.35)); // a touch oversized so traffic reads from afar
      body.setMatrixAt(i, M); heads.setMatrixAt(i, M); tails.setMatrixAt(i, M); beams.setMatrixAt(i, M);
    });
    [body, heads, tails, beams].forEach(m => { m.instanceMatrix.needsUpdate = true; });
  }
  update(0);
  return { update };
}

function mergeBoxes(list) {
  // a few boxes as one geometry (no BufferGeometryUtils needed for this)
  const pos = [], nor = [], idx = [];
  list.forEach(([w, h, d, x, y, z]) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const base = pos.length / 3;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    idx.push(...Array.from(g.index.array, i => i + base));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function beamTexture() {
  // headlight cone on the asphalt: bright at the car, fading forward and to the sides
  return canvasTex(128, 64, g => {
    const grd = g.createLinearGradient(0, 0, 128, 0);
    grd.addColorStop(0, 'rgba(255,240,210,0.9)');
    grd.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(0, 28); g.lineTo(128, 0); g.lineTo(128, 64); g.lineTo(0, 36); g.closePath(); g.fill();
  });
}

function makeSnow(count) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // denser near the tower, thinning out with distance: reads as depth
    const r = 2 + Math.pow(Math.random(), 0.7) * 60;
    const a = Math.random() * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = Math.random() * 30;
    pos[i * 3 + 2] = Math.sin(a) * r;
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: Math.min(devicePixelRatio, 1.6) * 30 } },
    vertexShader: `
      attribute float seed; uniform float uTime; uniform float uScale; varying float vA;
      void main(){
        vec3 p = position;
        float speed = 0.35 + seed * 0.55;
        p.y = mod(p.y - uTime * speed, 30.0);
        p.x += sin(uTime * 0.6 + seed * 40.0) * 0.35;
        p.z += cos(uTime * 0.45 + seed * 23.0) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = (0.6 + seed * 1.2);
        gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 22.0);
        vA = smoothstep(0.0, 2.0, p.y) * (1.0 - smoothstep(28.0, 30.0, p.y)) * clamp(1.4 - (-mv.z) / 70.0, 0.15, 1.0);
      }`,
    fragmentShader: `
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vec3(0.92, 0.95, 1.0) * a * vA * 0.75, 1.0);
      }`
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,240,200,1)');
  grd.addColorStop(0.25, 'rgba(255,200,110,0.55)');
  grd.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- countdown with rolling digits (vanilla port of React Bits <Counter/>) ----------
function makeCountdown(root) {
  const TAU = Math.PI * 2;
  const DURATION = 0.7, BOUNCE = 0.3, STAGGER = 0.05;
  const mod = (v, b) => ((v % b) + b) % b;
  const wrap = o => mod(o + 5, 10) - 5;
  const reducedQ = matchMedia('(prefers-reduced-motion: reduce)');
  const sr = root.querySelector('.bb-sr');
  const doneEl = root.parentElement.querySelector('.bb-done');
  const groups = [...root.querySelectorAll('[data-unit]')];
  const digits = []; // {pos, vel, target, wait, nums[]}

  groups.forEach(g => {
    const n = 2;
    const row = g.querySelector('.bb-digits');
    for (let i = 0; i < n; i++) {
      const box = document.createElement('span');
      box.className = 'bb-digit';
      box.innerHTML = '<span class="bb-sizer">0</span><span class="bb-window">' +
        Array.from({ length: 10 }, (_, d) => '<span class="bb-num">' + d + '</span>').join('') + '</span>';
      row.appendChild(box);
      const item = { pos: 0, vel: 0, target: 0, wait: 0, nums: [...box.querySelectorAll('.bb-num')], el: box, unit: g.dataset.unit };
      digits.push(item);
      paint(item);
    }
  });

  function paint(it) {
    it.nums.forEach((el, n) => { el.style.transform = 'translateY(' + (wrap(n - it.pos) * 100).toFixed(2) + '%)'; });
  }

  let raf = 0, last = 0;
  function frame(now) {
    raf = 0;
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    const omega = TAU / DURATION, zeta = 1 - BOUNCE;
    let busy = false;
    digits.forEach(it => {
      if (reducedQ.matches) { it.pos = it.target; it.vel = 0; it.wait = 0; }
      else {
        let left = dt;
        if (it.wait > 0) { const u = Math.min(it.wait, left); it.wait -= u; left -= u; }
        const steps = Math.ceil(left * 240);
        for (let i = 0; i < steps; i++) {
          const h = left / steps;
          it.vel += (-omega * omega * (it.pos - it.target) - 2 * zeta * omega * it.vel) * h;
          it.pos += it.vel * h;
        }
      }
      if (it.wait <= 0 && Math.abs(it.pos - it.target) < 0.002 && Math.abs(it.vel) < 0.02) {
        it.target = mod(Math.round(it.target), 10); it.pos = it.target; it.vel = 0;
      } else busy = true;
      paint(it);
      const blur = Math.min(Math.max((Math.abs(it.vel) - 3) * 0.06, 0), 3);
      it.el.style.filter = blur > 0.2 ? 'blur(' + blur.toFixed(1) + 'px)' : '';
    });
    if (busy) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  function values() {
    let ms = Math.max(0, TARGET_DATE - new Date());
    const s = Math.floor(ms / 1000);
    return { ms, d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
  }

  let lastSr = '';
  function update() {
    const v = values();
    const text = String(Math.min(v.d, 99)).padStart(2, '0') + String(v.h).padStart(2, '0') + String(v.m).padStart(2, '0') + String(v.s).padStart(2, '0');
    const moving = [];
    digits.forEach((it, i) => {
      const want = +text[i];
      const up = mod(want - mod(Math.round(it.target), 10), 10);
      const step = up === 0 ? 0 : up - 10; // countdown: always roll down
      if (step) { it.target += step; moving.push(i); }
    });
    // ripple from the right, like the original stagger
    moving.reverse().forEach((i, order) => { digits[i].wait = order * STAGGER; });
    if (moving.length) kick();
    const srText = v.d + ' дн. ' + v.h + ' ч ' + v.m + ' мин';
    if (srText !== lastSr && sr) { sr.textContent = srText; lastSr = srText; }
    if (v.ms === 0 && doneEl) { doneEl.hidden = false; root.hidden = true; }
  }

  let timer = 0;
  update();
  return {
    setRunning(on) {
      if (on && !timer) { update(); timer = setInterval(update, 1000); }
      if (!on && timer) { clearInterval(timer); timer = 0; }
    },
    intro() {
      if (reducedQ.matches) return;
      digits.forEach((it, order) => { it.target -= 10; it.wait = order * STAGGER; });
      kick();
    }
  };
}
