// Toybox Heist: entry point. Scene, loop, input, guards' visuals, toys, gadgets, UI.
//
// Reading order: levels.js (data) -> guards.js (brains) -> room.js (ray helpers) ->
// hero.js (movement) -> this file.
import * as THREE from 'three';
import '@fontsource/luckiest-guy';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/900.css';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LEVELS, TOYS, START, TOYBOX, ROOM } from './levels.js';
import { Guard, stepMeter } from './guards.js';
import { Room } from './room.js';
import { Hero } from './hero.js';
import { Particles } from './fx.js';
import { Shake } from './shake.js';
import { Sound } from './sound.js';

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1230);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 300);

// Night lighting: cool moonlight through the window + a warm lamp (added by Room).
scene.add(new THREE.HemisphereLight(0x8a9cff, 0x2a1f3a, 1.25));
const moon = new THREE.DirectionalLight(0xa8c2ff, 2.2);
moon.position.set(-6, 34, -26);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 90 });
moon.shadow.bias = -0.0005;
scene.add(moon);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.4, 1.0));
composer.addPass(new OutputPass());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- DOM
const $ = (id) => document.getElementById(id);
const ui = {
  loading: $('loading'), title: $('title'), pause: $('pause'), win: $('win'), hud: $('hud'),
  level: $('level-name'), goal: $('goal'), meter: $('meter-fill'), eye: $('eye'), toys: $('toys'),
  decoys: $('decoys'), status: $('status'), prompt: $('prompt'), banner: $('banner'), toast: $('toast'),
  cards: $('cards'), winStats: $('win-stats'), winStars: $('win-stars'), next: $('next'), time: $('time'),
  mute: $('mute'), flash: $('flash'),
};

const SAVE_KEY = 'toybox-heist-save';
const save = Object.assign({ stars: [0, 0, 0] }, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));
const writeSave = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));

// ---------------------------------------------------------------- models
const NAMES = ['bed', 'chest-of-drawers', 'arc-floor-lamp', 'office-desk', 'dorm-desk-chair', 'alcove-bookcase',
  'dorm-wardrobe', 'cat-tree', 'ball-bin', 'area-rug', 'exercise-book-stack', 'iron-banded-chest',
  'kid-in-a-caped-hero-costume', 'lounging-cat', 'autonomous-mobile-robot', 'companion-drone', ...Object.keys(TOYS)];
const loader = new GLTFLoader();
let loadedCount = 0;
const gltfs = Object.fromEntries(await Promise.all(NAMES.map(async (n) => {
  const g = await loader.loadAsync(new URL(`../models/${n}.glb`, import.meta.url).href);
  ui.loading.textContent = `Loading ${++loadedCount} / ${NAMES.length}`;
  return [n, g];
})));
const models = Object.fromEntries(Object.entries(gltfs).map(([k, v]) => [k, v.scene]));
const clipsOf = (n) => gltfs[n].animations;

const room = new Room(scene, models);
const hero = new Hero(room);
const particles = new Particles(scene);
const shake = new Shake({ decay: 1.5, maxOffset: 0.35, maxRoll: 0.03 });
const sound = new Sound();

function fitHeight(obj, h) {
  obj.updateMatrixWorld(true);
  const s = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
  obj.scale.multiplyScalar(h / s.y);
}

// ---------------------------------------------------------------- hero visuals
const heroObj = gltfs['kid-in-a-caped-hero-costume'].scene;
heroObj.traverse((n) => { if (n.isMesh) n.castShadow = true; });
scene.add(heroObj);
const heroMixer = new THREE.AnimationMixer(heroObj);
const heroActs = Object.fromEntries(clipsOf('kid-in-a-caped-hero-costume').map((c) => [c.name, heroMixer.clipAction(c)]));
let heroAct = heroActs.Idle;
heroAct.play();
function playHero(name, timeScale = 1) {
  const next = heroActs[name];
  next.timeScale = timeScale;
  if (next === heroAct) return;
  next.reset().play();
  heroAct.crossFadeTo(next, 0.18, false);
  heroAct = next;
}

// Rope for the grapple.
const ropeGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const rope = new THREE.Line(ropeGeo, new THREE.LineBasicMaterial({ color: 0xffffff }));
rope.visible = false;
rope.frustumCulled = false;
scene.add(rope);

// Anchor markers: suction-cup targets on furniture tops.
const markerMat = new THREE.MeshBasicMaterial({ color: 0x5cf3ff, transparent: true, opacity: 0.5, toneMapped: false, depthWrite: false });
const markers = room.anchors.map((a) => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.75, 28).rotateX(-Math.PI / 2), markerMat.clone());
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2), m.material);
  m.add(dot);
  m.position.copy(a).add(new THREE.Vector3(0, 0.06, 0));
  scene.add(m);
  return m;
});

// Beacon over the toybox, shown once every toy is collected.
const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 30, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
beacon.position.set(TOYBOX.at[0], 15, TOYBOX.at[1]);
beacon.visible = false;
scene.add(beacon);

// ---------------------------------------------------------------- sprites ("!", "?", "Zzz")
function textSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.font = '900 84px Segoe UI, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 12;
  g.strokeStyle = '#1b1238';
  g.strokeText(text, 64, 68);
  g.fillStyle = color;
  g.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
  s.scale.set(1.8, 1.8, 1);
  s.renderOrder = 10;
  s.visible = false;
  return s;
}

// ---------------------------------------------------------------- guards' visuals
const CONE_N = 26;
const STATE_COLOR = { patrol: 0xffe066, look: 0xffe066, investigate: 0xff9a3c, alert: 0xff3b3b, tosleep: 0xffe066, sleep: 0x6688ff };

function makeFan(opacity) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((CONE_N + 2) * 3), 3));
  const idx = [];
  for (let k = 1; k <= CONE_N; k++) idx.push(0, k, k + 1);
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  m.renderOrder = 3;
  scene.add(m);
  return m;
}

function makeGuardView(guard) {
  const v = { guard, icons: { '!': textSprite('!', '#ff4d4d'), '?': textSprite('?', '#ffd23c'), z: textSprite('z', '#8fb4ff') }, y: 0, prevState: guard.state };
  if (guard.type === 'robot') {
    const obj = models['autonomous-mobile-robot'].clone();
    obj.scale.setScalar(4);
    obj.traverse((n) => { if (n.isMesh) n.castShadow = true; });
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.35, 0.2), new THREE.MeshBasicMaterial({ color: 0xffe066, toneMapped: false }));
    visor.position.set(0, 1.55, 1.45);
    const g = new THREE.Group();
    g.add(obj, visor);
    v.obj = g; v.visor = visor;
  } else if (guard.type === 'cat') {
    const obj = gltfs['lounging-cat'].scene;
    obj.scale.setScalar(9); // a cat is HUGE to a 20 cm action figure
    obj.traverse((n) => { if (n.isMesh) n.castShadow = true; });
    v.obj = obj;
    v.mixer = new THREE.AnimationMixer(obj);
    v.acts = Object.fromEntries(clipsOf('lounging-cat').map((c) => [c.name, v.mixer.clipAction(c)]));
    v.act = v.acts.Lounge;
    v.act.play();
  } else {
    const obj = models['companion-drone'].clone();
    fitHeight(obj, 1.6);
    v.obj = obj;
    v.spot = new THREE.SpotLight(0xd6e6ff, 140, 24, 0.45, 0.5, 1.4);
    scene.add(v.spot, v.spot.target);
    v.disc = new THREE.Mesh(new THREE.CircleGeometry(guard.t.lightRadius, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.3, depthWrite: false }));
    v.disc.renderOrder = 3;
    scene.add(v.disc);
  }
  scene.add(v.obj);
  for (const s of Object.values(v.icons)) scene.add(s);
  if (guard.type !== 'drone') { v.outer = makeFan(0.13); v.inner = makeFan(0.2); }
  return v;
}

function updateFan(mesh, gx, gy, gz, yaw, half, range) {
  const pos = mesh.geometry.attributes.position.array;
  const y = Math.max(gy, 0) + 0.78; // just above the rug so it never hides under it
  pos[0] = gx; pos[1] = y; pos[2] = gz;
  for (let k = 0; k <= CONE_N; k++) {
    const a = yaw - half + (2 * half * k) / CONE_N;
    const dx = Math.sin(a), dz = Math.cos(a);
    const d = Math.min(range, room.wallDist(gx, gy + 1.1, gz, dx, dz, range));
    pos.set([gx + dx * d, y, gz + dz * d], (k + 1) * 3);
  }
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function setCatAnim(v, name, timeScale = 1) {
  const next = v.acts[name];
  next.timeScale = timeScale;
  if (next === v.act) return;
  next.reset().play();
  v.act.crossFadeTo(next, 0.25, false);
  v.act = next;
}

// ---------------------------------------------------------------- run state
let state = 'loading'; // loading | title | play | caught | paused | win
let levelIndex = 0, level = null;
let guards = [], views = [], toys = [], decoys = [], rings = [];
let meter = 0, catches = 0, decoysLeft = 0, runTime = 0, caughtTimer = 0, stepTimer = 0, noiseTimer = 0;
let camYaw = 0.75, camDist = 10, camPitch = 0.68;
const camTarget = new THREE.Vector3();
let grappleTarget = -1, toastTimer = 0, lastHidden = false;
const keys = new Set();

function clearLevel() {
  for (const v of views) {
    scene.remove(v.obj);
    for (const s of Object.values(v.icons)) scene.remove(s);
    if (v.outer) { scene.remove(v.outer, v.inner); }
    if (v.spot) scene.remove(v.spot, v.spot.target, v.disc);
  }
  for (const t of toys) scene.remove(t.obj, t.glow);
  for (const d of decoys) scene.remove(d.obj);
  for (const r of rings) scene.remove(r);
  views = []; toys = []; decoys = []; rings = [];
}

function loadLevel(i) {
  clearLevel();
  levelIndex = i;
  level = LEVELS[i];
  guards = level.guards.map((g) => new Guard(g));
  views = guards.map(makeGuardView);
  toys = level.toys.map((t) => {
    const obj = models[t.toy].clone();
    fitHeight(obj, TOYS[t.toy]);
    obj.traverse((n) => { if (n.isMesh) n.castShadow = true; });
    const y = t.floor ? 0 : room.groundAt(t.at[0], 60, t.at[1]);
    const glow = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.1, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false }));
    glow.material.color.multiplyScalar(1.8);
    glow.position.set(t.at[0], y + 0.05, t.at[1]);
    scene.add(obj, glow);
    return { ...t, obj, glow, y, taken: false, name: t.toy.replace(/-/g, ' ').replace('miniature', 'figure') };
  });
  hero.place(...START);
  meter = 0; catches = 0; runTime = 0; decoysLeft = level.decoys;
  camYaw = 0.75;
  ui.level.textContent = level.name;
  renderToys();
  renderDecoys();
  setGoal();
}

function startLevel(i) {
  sound.start();
  sound.musicOn = true;
  loadLevel(i);
  state = 'play';
  show(null);
  ui.hud.hidden = false;
  toast(level.hint, 5);
}

function show(screen) {
  for (const s of [ui.title, ui.pause, ui.win]) s.hidden = s !== screen;
}

// ---------------------------------------------------------------- input
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyM') { ui.mute.textContent = sound.toggleMute() ? 'Sound off' : 'Sound on'; return; }
  if (state === 'play') {
    if (e.code === 'KeyE') tryGrapple();
    if (e.code === 'KeyQ') throwDecoy();
    if (e.code === 'KeyP' || e.code === 'Escape') { state = 'paused'; show(ui.pause); }
  } else if (state === 'paused' && (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Space')) {
    state = 'play'; show(null);
  } else if (state === 'win') {
    if (e.code === 'Enter' || e.code === 'Space') nextOrReplay();
  } else if (state === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
    startLevel(Math.min(firstUnfinished(), LEVELS.length - 1));
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); if (state === 'play') { state = 'paused'; show(ui.pause); } });

// Drag with the mouse to turn the camera; wheel to zoom.
let dragging = false;
canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camYaw -= e.movementX * 0.006;
  camPitch = Math.max(0.35, Math.min(1.25, camPitch + e.movementY * 0.004));
});
canvas.addEventListener('wheel', (e) => { camDist = Math.max(7, Math.min(20, camDist + e.deltaY * 0.01)); }, { passive: true });

// ---------------------------------------------------------------- HUD
function renderToys() {
  ui.toys.innerHTML = toys.map((t) => `<span class="toy${t.taken ? ' got' : ''}"></span>`).join('');
}
function renderDecoys() { ui.decoys.textContent = decoysLeft; }
function setGoal() {
  const left = toys.filter((t) => !t.taken).length;
  ui.goal.textContent = left ? `Find the toys: ${toys.length - left} / ${toys.length}` : 'Bring them back to the toybox!';
}
function toast(text, seconds = 2.5) {
  ui.toast.innerHTML = text;
  ui.toast.classList.add('show');
  toastTimer = seconds;
}
function flash(color) {
  ui.flash.style.background = color;
  ui.flash.classList.remove('go');
  void ui.flash.offsetWidth;
  ui.flash.classList.add('go');
}

// ---------------------------------------------------------------- gadgets
function tryGrapple() {
  if (grappleTarget < 0 || hero.grapple) return;
  hero.startGrapple(room.anchors[grappleTarget]);
  sound.grapple();
}

function pickGrappleTarget() {
  const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
  let best = -1, bestScore = Infinity;
  room.anchors.forEach((a, k) => {
    const dx = a.x - hero.pos.x, dz = a.z - hero.pos.z;
    const flat = Math.hypot(dx, dz);
    if (a.y < hero.pos.y + 1.2 || flat > 15 || flat < 0.8) return;
    const facing = (dx * fwd.x + dz * fwd.z) / flat; // 1 = straight ahead of the camera
    if (facing < 0.2) return;
    if (!room.los(hero.pos.x, hero.pos.y + 1.6, hero.pos.z, a.x, a.y + 1.2, a.z)) return;
    const score = flat * 0.15 + (1 - facing) * 4;
    if (score < bestScore) { bestScore = score; best = k; }
  });
  return best;
}

function throwDecoy() {
  if (decoysLeft <= 0 || hero.grapple) { if (decoysLeft <= 0) toast('No decoys left'); return; }
  decoysLeft--;
  renderDecoys();
  // Aim where the camera looks, at most 16 m away.
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const origin = new THREE.Vector3(hero.pos.x, hero.pos.y + 1.4, hero.pos.z);
  const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
  let to = origin.clone().addScaledVector(flat, 12);
  const hit = room.castRay(camera.position, dir, 60);
  if (hit && hit.point.distanceTo(origin) < 16) to = hit.point.clone();
  to.x = Math.max(ROOM.minX + 1, Math.min(ROOM.maxX - 1, to.x));
  to.z = Math.max(ROOM.minZ + 1, Math.min(ROOM.maxZ - 1, to.z));
  to.y = room.groundAt(to.x, Math.max(to.y + 1, 1), to.z);
  const obj = makeDecoyMesh();
  obj.position.copy(origin);
  scene.add(obj);
  decoys.push({ obj, from: origin, to, t: 0, life: 4.5, tick: 0, landed: false });
  sound.throw_();
}

function makeDecoyMesh() {
  // A little wind-up robot toy.
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.5), new THREE.MeshStandardMaterial({ color: 0xff4d6d, roughness: 0.4 }));
  body.position.y = 0.45;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.4), new THREE.MeshStandardMaterial({ color: 0xffd23c }));
  head.position.y = 0.95;
  const key = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.05, 8, 16), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.8, roughness: 0.3 }));
  key.position.set(0, 0.5, -0.35);
  key.name = 'key';
  g.add(body, head, key);
  g.traverse((n) => { if (n.isMesh) n.castShadow = true; });
  return g;
}

/** A noise at (x, y, z): guards in range come to check. Draws a ring so you SEE the noise. */
function noise(x, y, z, r) {
  for (let k = 0; k < guards.length; k++) {
    const g = guards[k];
    const wasSleeping = g.state === 'sleep';
    if (g.hear(x, z, r)) {
      views[k].huh = 1.2;
      if (wasSleeping) sound.meow(); else sound.huh();
    }
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
  ring.position.set(x, y + 0.08, z);
  ring.userData = { r, t: 0 };
  scene.add(ring);
  rings.push(ring);
}

// ---------------------------------------------------------------- game step
function step(dt) {
  runTime += dt;

  // Movement relative to the camera.
  const f = [-Math.sin(camYaw), -Math.cos(camYaw)];
  const r = [-f[1], f[0]];
  let mx = 0, mz = 0;
  if (keys.has('KeyW')) { mx += f[0]; mz += f[1]; }
  if (keys.has('KeyS')) { mx -= f[0]; mz -= f[1]; }
  if (keys.has('KeyD')) { mx += r[0]; mz += r[1]; }
  if (keys.has('KeyA')) { mx -= r[0]; mz -= r[1]; }
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  if (keys.has('ArrowLeft')) camYaw += dt * 2.2;
  if (keys.has('ArrowRight')) camYaw -= dt * 2.2;
  hero.crouch = keys.has('KeyC') || keys.has('ControlLeft');
  hero.sprint = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !hero.crouch;
  const ev = hero.update(dt, [mx, mz], keys.has('Space'));
  if (ev.jumped) sound.jump();
  if (ev.landed !== undefined) {
    sound.land(ev.landed);
    if (ev.landed > 3) { noise(hero.pos.x, hero.pos.y, hero.pos.z, 6); shake.add(0.2); }
    if (hero.grapple === null && ev.landed === 0.5) sound.thwip();
  }

  // Footsteps; sprinting is loud enough for guards to hear.
  const moving = hero.speed > 1 && hero.grounded && !hero.grapple;
  stepTimer -= dt * (hero.sprint ? 1.6 : 1);
  if (moving && stepTimer <= 0) { stepTimer = 0.34; sound.step_(hero.sprint); }
  noiseTimer -= dt;
  if (moving && hero.sprint && noiseTimer <= 0) { noiseTimer = 0.45; noise(hero.pos.x, hero.pos.y, hero.pos.z, 7.5); }

  // Hiding: something over your head (bed, desk, chair) and you're on the floor.
  const hidden = hero.pos.y < 1 && room.covered(hero.pos.x, hero.pos.y, hero.pos.z);
  if (hidden && !lastHidden) toast('Hidden under furniture', 1.2);
  lastHidden = hidden;

  // Guards: who can see me?
  const p = { x: hero.pos.x, y: hero.pos.y, z: hero.pos.z, hidden, crouch: hero.crouch };
  const los = (ax, ay, az, bx, by, bz) => room.los(ax, ay, az, bx, by, bz);
  let rate = 0;
  guards.forEach((g, k) => {
    const v = views[k];
    const eye = g.type === 'drone' ? 0 : v.y;
    const seen = g.sees({ ...p, y: p.y - eye }, (ax, ay, az, bx, by, bz) => los(ax, ay + eye, az, bx, by + eye, bz));
    rate = Math.max(rate, seen);
    const blocked = g.type === 'drone' ? undefined : (x0, z0, x1, z1) => {
      const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz) || 1;
      return room.wallDist(x0, v.y + 1.1, z0, dx / d, dz / d, d + (g.type === 'cat' ? 1.6 : 1.7)) < d + (g.type === 'cat' ? 1.6 : 1.7);
    };
    g.update(dt, seen > 0, p, blocked);
    if (g.state === 'alert' && v.prevState !== 'alert') sound.spotted();
    if (g.type === 'cat' && v.prevState === 'sleep' && g.state !== 'sleep' && !v.huh) sound.meow();
    v.prevState = g.state;
  });
  meter = stepMeter(meter, rate, dt);
  sound.tension = meter;
  if (meter >= 1) return caught();

  // Toys.
  for (const t of toys) {
    if (t.taken) continue;
    const d = Math.hypot(hero.pos.x - t.at[0], hero.pos.z - t.at[1]);
    if (d < 1.9 && Math.abs(hero.pos.y - t.y) < 1.8) {
      t.taken = true;
      t.obj.visible = t.glow.visible = false;
      particles.burst(t.at[0], t.y + 1, t.at[1], 50, 0xffd23c, 6, 0.8);
      sound.pickup();
      const got = toys.filter((x) => x.taken).length;
      toast(`Got the <b>${t.name}</b>! ${got} / ${toys.length}`);
      renderToys();
      setGoal();
    }
  }
  // Back at the toybox with everything?
  if (toys.every((t) => t.taken) && Math.hypot(hero.pos.x - TOYBOX.at[0], hero.pos.z - TOYBOX.at[1]) < 5 && hero.pos.y < 3.5) win();

  // Grapple target + prompt.
  grappleTarget = hero.grapple ? -1 : pickGrappleTarget();
  markers.forEach((m, k) => {
    m.material.opacity = k === grappleTarget ? 0.95 : 0.22;
    m.scale.setScalar(k === grappleTarget ? 1.2 + Math.sin(runTime * 8) * 0.1 : 1);
  });
  ui.prompt.innerHTML = grappleTarget >= 0 ? '<kbd>E</kbd> grapple up' : '';
  ui.prompt.classList.toggle('show', grappleTarget >= 0);

  // Status chip.
  ui.status.textContent = hidden ? 'Hidden' : hero.sprint && moving ? 'Noisy!' : hero.crouch ? 'Sneaking' : '';
  ui.status.dataset.kind = hidden ? 'hidden' : hero.sprint && moving ? 'noisy' : 'sneak';
  ui.status.hidden = !ui.status.textContent;
  ui.time.textContent = formatTime(runTime);
}

function caught() {
  state = 'caught';
  caughtTimer = 1.8;
  catches++;
  sound.caught();
  shake.add(0.6);
  flash('rgba(255,60,60,0.5)');
  ui.banner.textContent = 'Caught!';
  ui.banner.classList.add('show');
}

function respawn() {
  hero.place(...START);
  for (const g of guards) g.reset();
  for (const v of views) v.prevState = v.guard.state;
  meter = 0;
  ui.banner.classList.remove('show');
  toast('Back to the toybox. You kept your toys!', 2.5);
  state = 'play';
}

function win() {
  state = 'win';
  sound.win();
  sound.musicOn = false;
  const stars = catches === 0 ? 3 : catches <= 2 ? 2 : 1;
  save.stars[levelIndex] = Math.max(save.stars[levelIndex], stars);
  writeSave();
  ui.winStars.innerHTML = [1, 2, 3].map((k) => `<span class="star${k <= stars ? ' on' : ''}"></span>`).join('');
  ui.winStats.innerHTML = `
    <div><span>Time</span><b>${formatTime(runTime)}</b></div>
    <div><span>Caught</span><b>${catches}×</b></div>
    <div><span>Toys</span><b>${toys.length} / ${toys.length}</b></div>`;
  ui.next.textContent = levelIndex < LEVELS.length - 1 ? 'Next night' : 'Play again';
  ui.prompt.classList.remove('show');
  ui.toast.classList.remove('show');
  ui.hud.hidden = true;
  show(ui.win);
}

function nextOrReplay() {
  startLevel(levelIndex < LEVELS.length - 1 ? levelIndex + 1 : levelIndex);
}

const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------- per-frame visuals
const tmpV = new THREE.Vector3();
function updateVisuals(dt, t) {
  // Hero.
  heroObj.position.copy(hero.pos);
  heroObj.rotation.y = hero.facing;
  heroObj.scale.set(1, hero.crouch ? 0.72 : 1, 1);
  if (hero.grapple || !hero.grounded) playHero('Idle', 0.5);
  else if (hero.speed > 5.5) playHero('Run', 1.1);
  else if (hero.speed > 0.6) playHero('Walk', hero.crouch ? 0.6 : 1.2);
  else playHero('Idle');
  heroMixer.update(dt);

  rope.visible = !!hero.grapple;
  if (hero.grapple) {
    const pts = ropeGeo.attributes.position.array;
    pts.set([hero.pos.x, hero.pos.y + 1, hero.pos.z, hero.grapple.to.x, hero.grapple.to.y + 0.1, hero.grapple.to.z]);
    ropeGeo.attributes.position.needsUpdate = true;
  }

  // Guards.
  views.forEach((v) => {
    const g = v.guard;
    const color = STATE_COLOR[g.state] ?? 0xffe066;
    if (g.type === 'drone') {
      const bob = Math.sin(t * 2.4) * 0.3;
      v.obj.position.set(g.x, g.t.eye + bob, g.z);
      v.obj.rotation.y = g.yaw;
      const [cx, cz] = g.lightCentre;
      const gy = room.groundAt(cx, 30, cz);
      v.spot.position.set(g.x, g.t.eye - 0.3, g.z);
      v.spot.target.position.set(cx, gy, cz);
      v.spot.color.setHex(g.state === 'alert' ? 0xff8080 : 0xd6e6ff);
      v.disc.position.set(cx, gy + 0.06, cz);
      v.disc.material.color.setHex(color);
      v.y = 0;
    } else {
      // Ride over the rug instead of through it.
      const gy = room.groundAt(g.x, 2.5, g.z);
      v.y += (gy - v.y) * Math.min(1, dt * 8);
      v.obj.position.set(g.x, v.y, g.z);
      v.obj.rotation.y = g.yaw;
      const show = g.state !== 'sleep';
      v.outer.visible = v.inner.visible = show;
      if (show) {
        updateFan(v.outer, g.x, v.y, g.z, g.yaw, g.t.half, g.t.range);
        updateFan(v.inner, g.x, v.y, g.z, g.yaw, g.t.half, g.t.range * 0.6);
        v.outer.material.color.setHex(color);
        v.inner.material.color.setHex(color);
      }
      if (v.visor) v.visor.material.color.setHex(color);
      if (v.mixer) {
        if (g.state === 'sleep') setCatAnim(v, 'Lounge');
        else if (g.state === 'investigate') setCatAnim(v, 'Run', 0.9);
        else if (g.state === 'patrol' || g.state === 'tosleep') setCatAnim(v, 'Walk', 0.8);
        else setCatAnim(v, 'Idle');
        v.mixer.update(dt);
      }
    }
    // Icons above the head.
    v.huh = Math.max(0, (v.huh ?? 0) - dt);
    const top = (g.type === 'drone' ? g.t.eye + 1.6 : v.y + (g.type === 'cat' ? 4.8 : 3)) + Math.sin(t * 5) * 0.1;
    for (const s of Object.values(v.icons)) { s.visible = false; s.position.set(g.x, top, g.z); }
    if (g.state === 'alert') v.icons['!'].visible = true;
    else if (g.state === 'investigate' || v.huh > 0) v.icons['?'].visible = true;
    else if (g.state === 'sleep') { v.icons.z.visible = true; v.icons.z.position.y += (t % 1.5) * 0.6; }
  });

  beacon.visible = toys.length > 0 && toys.every((x) => x.taken);
  beacon.material.opacity = 0.14 + Math.sin(t * 3) * 0.06;

  // Toys bob and spin.
  for (const tt of toys) {
    if (tt.taken) continue;
    tt.obj.position.set(tt.at[0], tt.y + 0.35 + Math.sin(t * 2 + tt.at[0]) * 0.15, tt.at[1]);
    tt.obj.rotation.y = t * 0.8;
    tt.glow.material.opacity = 0.55 + Math.sin(t * 4) * 0.25;
  }

  // Decoys fly, land, tick, then vanish.
  decoys = decoys.filter((d) => {
    if (!d.landed) {
      d.t = Math.min(1, d.t + dt / 0.7);
      d.obj.position.lerpVectors(d.from, d.to, d.t);
      d.obj.position.y += Math.sin(d.t * Math.PI) * 3;
      d.obj.rotation.x += dt * 10;
      if (d.t >= 1) {
        d.landed = true;
        d.obj.rotation.x = 0;
        noise(d.to.x, d.to.y, d.to.z, 16);
        particles.burst(d.to.x, d.to.y + 0.5, d.to.z, 20, 0xffffff, 4, 0.5);
      }
      return true;
    }
    d.life -= dt;
    d.tick -= dt;
    d.obj.rotation.y += dt * 3;
    d.obj.position.y = d.to.y + Math.abs(Math.sin(t * 12)) * 0.15;
    d.obj.getObjectByName('key').rotation.z += dt * 8;
    if (d.tick <= 0) { d.tick = 0.3; sound.decoyTick(); }
    if (d.life <= 0) {
      particles.burst(d.obj.position.x, d.obj.position.y + 0.5, d.obj.position.z, 30, 0xff4d6d, 5, 0.6);
      scene.remove(d.obj);
      return false;
    }
    return true;
  });

  // Noise rings grow and fade.
  rings = rings.filter((r) => {
    r.userData.t += dt / 0.7;
    const k = r.userData.t;
    r.scale.setScalar(Math.max(0.01, k * r.userData.r));
    r.material.opacity = 0.6 * (1 - k);
    if (k >= 1) { scene.remove(r); return false; }
    return true;
  });

  // Camera: orbit behind the hero, pulled in if furniture is in the way.
  camTarget.lerp(tmpV.set(hero.pos.x, hero.pos.y + 1.4, hero.pos.z), Math.min(1, dt * 8));
  const dir = new THREE.Vector3(Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch), Math.cos(camYaw) * Math.cos(camPitch));
  const hit = room.castRay(camTarget, dir, camDist);
  const dist = hit ? Math.max(2.5, hit.distance - 0.6) : camDist;
  camera.position.copy(camTarget).addScaledVector(dir, dist);
  room.fadeWalls(camera.position);
  camera.lookAt(camTarget);
  camera.translateX(shake.x);
  camera.translateY(shake.y);
  camera.rotateZ(shake.roll);

  // HUD meter.
  ui.meter.style.width = `${meter * 100}%`;
  ui.meter.dataset.level = meter > 0.66 ? 'high' : meter > 0.25 ? 'mid' : 'low';
  ui.eye.dataset.open = meter > 0.02 ? '1' : '0';
  toastTimer -= dt;
  if (toastTimer <= 0) ui.toast.classList.remove('show');
}

// ---------------------------------------------------------------- title
function firstUnfinished() {
  const k = save.stars.findIndex((s) => s === 0);
  return k < 0 ? LEVELS.length - 1 : k;
}
function renderCards() {
  ui.cards.innerHTML = '';
  LEVELS.forEach((L, i) => {
    const open = i === 0 || save.stars[i - 1] > 0;
    const el = document.createElement('button');
    el.className = 'card' + (open ? '' : ' locked');
    el.innerHTML = `<span class="num">${i + 1}</span><span class="name">${L.name.split(': ')[1]}</span>
      <span class="stars">${[1, 2, 3].map((k) => `<span class="star${k <= save.stars[i] ? ' on' : ''}"></span>`).join('')}</span>
      <span class="hint">${open ? `${L.toys.length} toys · ${L.guards.length} guard${L.guards.length > 1 ? 's' : ''}` : '🔒 finish the night before'}</span>`;
    el.onclick = () => { if (open) startLevel(i); };
    ui.cards.append(el);
  });
}
function toTitle() {
  state = 'title';
  ui.hud.hidden = true;
  sound.musicOn = false;
  renderCards();
  show(ui.title);
}

$('resume').onclick = () => { state = 'play'; show(null); };
$('quit').onclick = () => toTitle();
ui.next.onclick = () => nextOrReplay();
$('replay').onclick = () => startLevel(levelIndex);
$('menu').onclick = () => toTitle();
ui.mute.onclick = () => { sound.start(); ui.mute.textContent = sound.toggleMute() ? 'Sound off' : 'Sound on'; };
ui.mute.textContent = sound.muted ? 'Sound off' : 'Sound on';

// ---------------------------------------------------------------- loop
loadLevel(0);
toTitle();
ui.loading.hidden = true;
const timer = new THREE.Timer();
let time = 0;
renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 1 / 20);
  time += dt;
  if (state === 'play') step(dt);
  else if (state === 'caught') {
    caughtTimer -= dt;
    if (caughtTimer <= 0) respawn();
  } else if (state === 'title') {
    camYaw += dt * 0.08; // slow orbit behind the menu
  }
  if (state !== 'paused') {
    updateVisuals(state === 'title' ? dt : dt, time);
    particles.update(dt);
  }
  shake.update(dt);
  composer.render();
});

window.th = { get state() { return state; }, get meter() { return meter; }, get catches() { return catches; }, setCam: (y, d) => { camYaw = y; if (d) camDist = d; }, hero, get guards() { return guards; }, get toys() { return toys; }, room, startLevel, scene };
