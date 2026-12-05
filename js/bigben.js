// Final section: scroll-driven 3D Big Ben + New Year countdown.
// Three.js scene, camera dolly-out + orbit scrubbed by GSAP ScrollTrigger.
// The model is a real GLB at MODEL_URL; without it the section says where to put it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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

  const scene = new THREE.Scene();
    const HORIZON = 0x1c2d5c;
  scene.fog = new THREE.FogExp2(HORIZON, 0.016);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 600);

  scene.add(makeSky(HORIZON));
  scene.add(makeGround());

  // moon-ish cool key + dim sky fill; warm floodlights from the ground
  scene.add(new THREE.HemisphereLight(0x4a64a8, 0x0b0d14, 0.55));
  const moon = new THREE.DirectionalLight(0x8fa8ff, 0.6);
  moon.position.set(-20, 30, 10);
  scene.add(moon);
  const floods = [];
  [[1, 1], [-1, 1], [1, -1], [-1, -1]].forEach(([sx, sz]) => {
    const s = new THREE.SpotLight(0xffb15c, FLOOD, 0, Math.PI / 6, 0.7, 0);
    s.position.set(sx * 3.2, 0.2, sz * 3.2);
    s.target.position.set(0, H * 0.5, 0);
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
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => {
          // no env map here: mirror-like metal only throws hot streaks from the floodlights
          if (m.metalness > 0.3) m.roughness = Math.max(m.roughness, 0.5);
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
  const state = { p: 0 };
  const tmp = new THREE.Vector3();
  const smooth = t => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;

  function finalFrame() {
    // tower takes the lower ~60% of the frame, the countdown lives above the spire
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const tan = Math.tan(vFov / 2);
    const viewH = Math.max(H / 0.6, (towerWidth * 3.2) / camera.aspect);
    return { dist: viewH / 2 / tan, ty: 0.46 * viewH } // base sits ~4% above the bottom edge;
  }

  function placeCamera() {
    const p = state.p;
    const e = smooth(p);
    const end = finalFrame();
    const startDist = Math.max(towerWidth * 3.4, H * 0.3);
    const dist = Math.exp(lerp(Math.log(startDist), Math.log(end.dist), e));
    const angle = THREE.MathUtils.degToRad(45) * (1 - e);
    const ty = lerp(H * clockY, end.ty, e);
    const cy = lerp(H * clockY - towerWidth * 0.55, end.ty, e);
    camera.position.set(Math.sin(angle) * dist, cy, Math.cos(angle) * dist);
    camera.lookAt(tmp.set(0, ty, 0));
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
    const t = clock.getElapsedTime();
    snow.material.uniforms.uTime.value = reduced ? 0 : t;
    floods.forEach((s, i) => { s.intensity = FLOOD * (0.96 + 0.04 * Math.sin(t * 1.3 + i)); });
    placeCamera();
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

  // ---------- scroll: pin + scrub ----------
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
      end: () => '+=' + Math.round(innerHeight * (mobile ? 2.6 : 3.2)),
      pin: stage,
      scrub: 1,
      anticipatePin: 1,
      invalidateOnRefresh: true,
      onUpdate: self => { if (reduced) kick(); }
    }
  });
  tl.to(state, { p: 1, duration: 1, onUpdate: kick })
    .to(timerWrap, {
      autoAlpha: 1, y: 0, duration: 0.18, ease: 'power2.out',
      onStart: () => { if (!shown) { shown = true; countdown.intro(); } }
    }, 0.9)
    .to({}, { duration: 0.12 }); // a short hold on the final frame before unpinning

  // sections above (wall, photos) load late and change height: keep pin positions right
  let refreshT = 0;
  new ResizeObserver(() => { clearTimeout(refreshT); refreshT = setTimeout(() => ST.refresh(), 200); })
    .observe(document.querySelector('.page') || document.body);

  placeCamera();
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

function makeGround() {
  const g = new THREE.Mesh(
    new THREE.CircleGeometry(220, 48),
    new THREE.MeshStandardMaterial({ color: 0x1b2233, roughness: 0.95, metalness: 0 })
  );
  g.rotation.x = -Math.PI / 2;
  return g;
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
