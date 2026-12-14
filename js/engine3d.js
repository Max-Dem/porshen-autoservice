import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const C = {
  crankRadius: 0.30,
  rodLength: 0.75,
  sleeveR: 0.315,
  sleeveY: 0.67,
  sleeveH: 1.75,
  plinthY: -1.22,
  revPerSec: 0.9,
  explodeAngle: 0.62,
  frameTop: 1.80,
  frameBottom: -1.26,
  frameHalfWidth: 0.98,
};

/* Cutaway shell: the jacket spans the back of the bore, the opening always faces the camera. */
const ARC = Math.PI * 1.06;
const ARC_START = Math.PI - ARC / 2;

/* Scroll choreography: [start, end] of the section's progress for each tagged part. */
const STOPS = [
  { id: 'piston', from: 0.30, to: 0.42 },
  { id: 'rings', from: 0.42, to: 0.54 },
  { id: 'rod', from: 0.54, to: 0.66 },
  { id: 'crank', from: 0.66, to: 0.78 },
];
const STROKES = ['впуск', 'сжатие', 'рабочий ход', 'выпуск'];

const root = document.getElementById('engine');
let parts = {};
let explode = 0;

function boot() {
  const canvas = root.querySelector('#engine-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.02).texture;
  pmrem.dispose();

  const mats = buildMaterials();
  parts = {
    piston: pistonGroup(mats),
    rings: ringsGroup(mats),
    rod: rodGroup(mats),
    crank: crankGroup(mats),
    sleeve: sleeveGroup(mats),
    block: blockGroup(mats),
  };
  const assembly = new THREE.Group();
  Object.values(parts).forEach((p) => assembly.add(p.group));

  const flame = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.12, 32, 1, true), mats.flame);
  const flash = new THREE.PointLight(0xff8a3c, 0, 3.6, 2);
  assembly.add(flame, flash);
  scene.add(assembly);

  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.34 }));
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = C.plinthY + 0.05;

  const key = new THREE.DirectionalLight(0xfff2e6, 2.1);
  key.position.set(2.4, 3.8, 2.7);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { near: 0.5, far: 12, left: -2, right: 2, top: 3, bottom: -2 });
  key.shadow.bias = -0.0015;
  const rim = new THREE.DirectionalLight(0x9fb6c6, 1.2);
  rim.position.set(-2.8, 1.6, -1.9);
  const brand = new THREE.PointLight(0xe4570f, 0.55, 5, 2);
  brand.position.set(0, 0.4, 1.25);
  scene.add(catcher, key, rim, brand);

  const tagEls = [...root.querySelectorAll('[data-tag]')];
  const readoutAngle = root.querySelector('[data-readout="angle"]');
  const readoutStroke = root.querySelector('[data-readout="stroke"]');
  const gauge = root.querySelector('[data-readout="gauge"]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const v3 = new THREE.Vector3();

  let theta = 0;
  let step = -1;
  let last = performance.now();
  let raf = 0;

  function resize() {
    const box = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(1, Math.round(box.width));
    const h = Math.max(1, Math.round(box.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 760 ? 46 : w < 1080 ? 39 : 34;
    camera.updateProjectionMatrix();
  }
  resize();
  new ResizeObserver(resize).observe(canvas.parentElement);

  /* Distance that keeps the whole assembly inside the frame at any aspect ratio. */
  function fitDistance(margin, lift) {
    const top = C.frameTop + lift;
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    const tanH = tanV * camera.aspect;
    return Math.max(((top - C.frameBottom) / 2) * margin / tanV, C.frameHalfWidth * margin / tanH);
  }

  function progress() {
    const span = root.offsetHeight - innerHeight;
    if (span <= 0) return 0;
    return clamp01(-root.getBoundingClientRect().top / span);
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const p = progress();

    const freeze = smoothstep(p, 0.18, 0.28) - smoothstep(p, 0.80, 0.90);
    explode = clamp01(smoothstep(p, 0.26, 0.72) - smoothstep(p, 0.86, 0.98));
    if (!reduce.matches) theta += dt * C.revPerSec * Math.PI * 2 * (1 - freeze);
    const angle = reduce.matches ? 0.7 : lerp(theta, C.explodeAngle, freeze);

    kinematics(angle);

    const cycle = mod(angle, Math.PI * 4);
    const strokeIndex = Math.floor(cycle / Math.PI) % 4;
    const ignition = Math.max(0, 1 - Math.abs(mod(cycle + Math.PI * 4 - 1.9, Math.PI * 4) - Math.PI * 2 + 0.15) / 0.45);
    const fire = (1 - explode) * (reduce.matches ? 0 : 1) * (1 - freeze * 0.6);
    mats.flame.opacity = ignition * ignition * 0.9 * fire;
    flash.intensity = ignition * ignition * 10 * fire;
    flame.position.y = parts.piston.group.position.y + 0.6;
    flash.position.set(0, parts.piston.group.position.y + 0.55, 0.15);

    const orbit = reduce.matches
      ? 0.12
      : smoothstep(p, 0, 0.12) * 0.30 + smoothstep(p, 0.86, 1) * 0.55 + Math.sin(now / 9000) * 0.10;
    const lift = explode * 1.65;
    const distance = fitDistance(1.0, lift);
    const centre = (C.frameTop + lift + C.frameBottom) / 2;
    camera.position.set(Math.sin(orbit) * distance, centre + 0.62, Math.cos(orbit) * distance);
    camera.lookAt(0, centre + 0.06, 0);

    const nextStep = stepFor(p);
    if (nextStep !== step) {
      step = nextStep;
      root.querySelectorAll('.engine-step').forEach((el, i) => el.classList.toggle('is-active', i === step));
      tagEls.forEach((el) => el.classList.toggle('is-active', el.dataset.tag === (STOPS[step] || {}).id));
    }
    if (readoutAngle) readoutAngle.textContent = String(Math.round(cycle * 180 / Math.PI)).padStart(3, '0') + '°';
    if (readoutStroke) readoutStroke.textContent = STROKES[strokeIndex];
    if (gauge) gauge.style.setProperty('--fill', (p * 100).toFixed(1) + '%');

    projectTags();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  function projectTags() {
    const box = canvas.getBoundingClientRect();
    for (const el of tagEls) {
      const part = parts[el.dataset.tag];
      if (!part) continue;
      v3.set(Number(el.dataset.x || 0), Number(el.dataset.y || 0), Number(el.dataset.z || 0));
      part.group.localToWorld(v3).project(camera);
      el.style.setProperty('--tx', ((v3.x * 0.5 + 0.5) * box.width).toFixed(1) + 'px');
      el.style.setProperty('--ty', ((-v3.y * 0.5 + 0.5) * box.height).toFixed(1) + 'px');
      el.style.setProperty('--behind', v3.z > 1 ? '1' : '0');
    }
  }

  function start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()), { rootMargin: '120px' }).observe(root);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  root.classList.add('is-live');
  start();
}

/* Slider-crank: pin height from crank angle, rod tilts to stay pinned at both ends. */
function kinematics(angle) {
  const r = C.crankRadius;
  const l = C.rodLength;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const pinY = r * cos + Math.sqrt(l * l - r * r * sin * sin);
  const bigX = -r * sin;
  const bigY = r * cos;

  parts.piston.group.position.y = pinY + explode * 1.00;
  parts.rings.group.position.y = pinY + explode * 0.28;
  parts.rod.group.position.set(bigX, bigY - explode * 0.24, 0);
  parts.rod.group.rotation.z = Math.atan2(bigX, pinY - bigY) * (1 - explode);
  parts.crank.group.rotation.z = angle;
  parts.crank.group.position.y = -explode * 0.70;
  parts.sleeve.group.position.y = explode * 1.50;
  parts.block.group.position.y = -explode * 0.25;
  setOpacity(parts.sleeve, 1 - explode * 0.8);
  setOpacity(parts.block, 1 - explode * 0.9);
}

function setOpacity(part, value) {
  part.group.traverse((node) => {
    if (node.isMesh) node.material.opacity = value;
  });
}

function buildMaterials() {
  const grain = noiseTexture(256, 0.6);
  const marks = crownTexture(256);
  return {
    piston: new THREE.MeshStandardMaterial({ color: 0xa9b0b6, metalness: 0.8, roughness: 0.78, roughnessMap: marks, bumpMap: grain, bumpScale: 0.4, envMapIntensity: 0.6 }),
    alu: new THREE.MeshStandardMaterial({ color: 0xc6cace, metalness: 0.93, roughness: 0.4, bumpMap: grain, bumpScale: 0.3 }),
    polish: new THREE.MeshStandardMaterial({ color: 0xb2bac0, metalness: 1, roughness: 0.13 }),
    ring: new THREE.MeshStandardMaterial({ color: 0x31373b, metalness: 1, roughness: 0.26 }),
    rod: new THREE.MeshStandardMaterial({ color: 0x8d959b, metalness: 1, roughness: 0.34, bumpMap: grain, bumpScale: 0.3 }),
    forged: new THREE.MeshStandardMaterial({ color: 0x767e85, metalness: 1, roughness: 0.44, bumpMap: grain, bumpScale: 0.45 }),
    sleeve: new THREE.MeshStandardMaterial({ color: 0x454b50, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide, transparent: true }),
    sleeveCast: new THREE.MeshStandardMaterial({ color: 0x6a7176, metalness: 0.62, roughness: 0.7, bumpMap: grain, bumpScale: 0.8, transparent: true }),
    blockCast: new THREE.MeshStandardMaterial({ color: 0x3c4247, metalness: 0.32, roughness: 0.9, bumpMap: grain, bumpScale: 1, envMapIntensity: 0.7, transparent: true }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1d2124, metalness: 0.3, roughness: 0.85 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffb066, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    marks,
  };
}

function pistonGroup(m) {
  const profile = [
    [0, -0.62], [0.205, -0.62], [0.215, -0.55], [0.295, -0.53], [0.295, -0.36],
    [0.271, -0.34], [0.271, -0.315], [0.295, -0.30],
    [0.271, -0.27], [0.271, -0.245], [0.295, -0.23],
    [0.271, -0.2], [0.271, -0.175], [0.295, -0.16],
    [0.295, 0.34], [0.292, 0.40], [0.268, 0.43], [0.15, 0.445], [0, 0.45],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 72), m.piston);
  body.castShadow = true;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.66, 28), m.polish);
  pin.rotation.x = Math.PI / 2;
  pin.position.y = -0.06;
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 28, 1, true), m.alu);
  boss.rotation.x = Math.PI / 2;
  boss.position.y = -0.06;
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.212, 0.212, 0.3, 48, 1, true), m.alu);
  skirt.position.y = -0.45;
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 8, 48), m.ring);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = 0.43;
  return grouped(body, pin, boss, skirt, crown);
}

function ringsGroup(m) {
  const group = new THREE.Group();
  [-0.325, -0.255, -0.185].forEach((y, i) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.293, i === 2 ? 0.017 : 0.024, 12, 80), m.ring);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    ring.castShadow = true;
    group.add(ring);
  });
  return { group };
}

function rodGroup(m) {
  const L = C.rodLength;
  const web = new THREE.Mesh(new THREE.BoxGeometry(0.05, L - 0.22, 0.17), m.rod);
  web.position.y = L / 2;
  const flangeA = new THREE.Mesh(new THREE.BoxGeometry(0.12, L - 0.26, 0.04), m.rod);
  flangeA.position.set(0, L / 2, 0.062);
  const flangeB = flangeA.clone();
  flangeB.position.z = -0.062;
  [web, flangeA, flangeB].forEach((mesh) => { mesh.castShadow = true; });

  const bigEnd = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.048, 16, 48), m.rod);
  bigEnd.rotation.x = Math.PI / 2;
  bigEnd.castShadow = true;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.15, 44, 1, false, Math.PI * 0.04, Math.PI * 0.92), m.forged);
  cap.rotation.x = Math.PI / 2;
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.006, 0.16), m.dark);
  seam.position.y = 0.03;
  const boltGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.22, 14);
  const boltL = new THREE.Mesh(boltGeo, m.polish);
  boltL.position.set(-0.145, -0.05, 0);
  const boltR = new THREE.Mesh(boltGeo, m.polish);
  boltR.position.set(0.145, -0.05, 0);

  const smallEnd = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.036, 16, 44), m.rod);
  smallEnd.rotation.x = Math.PI / 2;
  smallEnd.position.y = L;
  smallEnd.castShadow = true;
  const bush = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.22, 26, 1, true), m.polish);
  bush.rotation.x = Math.PI / 2;
  bush.position.y = L;

  return grouped(web, flangeA, flangeB, bigEnd, cap, seam, boltL, boltR, smallEnd, bush);
}

function crankGroup(m) {
  const group = new THREE.Group();
  const journal = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 1.08, 44), m.polish);
  journal.rotation.x = Math.PI / 2;
  journal.castShadow = true;

  const extrude = { depth: 0.1, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 2 };
  const armGeo = new THREE.ExtrudeGeometry(crankArmShape(), extrude);
  [-0.21, 0.13].forEach((z) => {
    const arm = new THREE.Mesh(armGeo, m.forged);
    arm.position.z = z;
    arm.castShadow = true;
    group.add(arm);
  });
  const weight = new THREE.Mesh(new THREE.ExtrudeGeometry(counterweightShape(), extrude), m.forged);
  weight.position.z = -0.05;
  weight.castShadow = true;

  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.44, 34), m.polish);
  pin.rotation.x = Math.PI / 2;
  pin.position.y = C.crankRadius;

  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.34, 26), m.polish);
  snout.rotation.x = Math.PI / 2;
  snout.position.z = 0.52;
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 6), m.forged);
  nut.rotation.x = Math.PI / 2;
  nut.position.z = 0.7;
  const flywheel = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.06, 60), m.forged);
  flywheel.rotation.x = Math.PI / 2;
  flywheel.position.z = -0.62;
  flywheel.castShadow = true;
  const teeth = new THREE.Mesh(new THREE.TorusGeometry(0.435, 0.016, 8, 90), m.polish);
  teeth.position.z = -0.62;
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 48), m.forged);
  face.rotation.x = Math.PI / 2;
  face.position.z = -0.58;

  group.add(journal, weight, pin, snout, nut, flywheel, teeth, face);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.085, 14), m.polish);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, -0.62);
    group.add(bolt);
  }
  return { group };
}

function sleeveGroup(m) {
  const group = new THREE.Group();
  const liner = new THREE.Mesh(new THREE.CylinderGeometry(C.sleeveR, C.sleeveR, C.sleeveH, 64, 1, true, ARC_START, ARC), m.sleeve);
  liner.position.y = C.sleeveY;
  liner.receiveShadow = true;
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(C.sleeveR + 0.085, C.sleeveR + 0.085, 0.09, 56, 1, true, ARC_START, ARC), m.sleeveCast);
  deck.position.y = C.sleeveY + C.sleeveH / 2 - 0.03;
  group.add(liner, deck);
  const finGeo = new THREE.CylinderGeometry(C.sleeveR + 0.105, C.sleeveR + 0.105, 0.045, 48, 1, true, ARC_START, ARC);
  for (let i = 0; i < 8; i++) {
    const fin = new THREE.Mesh(finGeo, m.sleeveCast);
    fin.position.y = C.sleeveY - 0.72 + i * 0.2;
    group.add(fin);
  }
  return { group };
}

function blockGroup(m) {
  const group = new THREE.Group();
  const webGeo = new THREE.BoxGeometry(0.16, 1.0, 0.92);
  const webL = new THREE.Mesh(webGeo, m.blockCast);
  webL.position.set(-0.66, -0.24, -0.06);
  const webR = new THREE.Mesh(webGeo, m.blockCast);
  webR.position.set(0.66, -0.24, -0.06);
  [webL, webR].forEach((mesh) => { mesh.receiveShadow = true; });
  const rail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 0.98), m.blockCast);
  rail.position.y = -0.80;
  rail.receiveShadow = true;
  const pan = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.3, 0.84), m.blockCast);
  pan.position.y = -1.02;
  const ribGeo = new THREE.BoxGeometry(0.06, 0.7, 0.7);
  const ribL = new THREE.Mesh(ribGeo, m.blockCast);
  ribL.position.set(-0.78, -0.3, -0.06);
  const ribR = new THREE.Mesh(ribGeo, m.blockCast);
  ribR.position.set(0.78, -0.3, -0.06);
  group.add(webL, webR, rail, pan, ribL, ribR);
  return { group };
}

function grouped(...meshes) {
  const group = new THREE.Group();
  group.add(...meshes);
  return { group };
}

function crankArmShape() {
  const r = C.crankRadius;
  const s = new THREE.Shape();
  s.moveTo(-0.145, 0);
  s.lineTo(-0.115, r);
  s.absarc(0, r, 0.115, Math.PI, 0, false);
  s.lineTo(0.145, 0);
  s.absarc(0, 0, 0.145, 0, Math.PI, true);
  return s;
}

function counterweightShape() {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.45, Math.PI * 1.12, Math.PI * 1.88, false);
  s.absarc(0, 0, 0.15, Math.PI * 1.88, Math.PI * 1.12, true);
  return s;
}

function noiseTexture(size, strength) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 148 + (Math.random() - 0.5) * 200 * strength;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function crownTexture(size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#8f8f8f';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  for (let r = 3; r < size / 2; r += 2) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = r % 6 < 2 ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.12)';
    ctx.stroke();
  }
  return new THREE.CanvasTexture(cv);
}

function stepFor(p) {
  for (let i = 0; i < STOPS.length; i++) {
    if (p >= STOPS[i].from && p < STOPS[i].to) return i;
  }
  return -1;
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const mod = (a, n) => ((a % n) + n) % n;
function smoothstep(x, a, b) {
  const t = clamp01((x - a) / (b - a || 1));
  return t * t * (3 - 2 * t);
}

if (root) {
  try {
    boot();
  } catch (err) {
    console.warn('3d-сцена отключена:', err && err.message);
  }
}
