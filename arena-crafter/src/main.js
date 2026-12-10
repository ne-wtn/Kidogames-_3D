// Arena Crafter: entry point. Rendering, input, combat, building, waves, HUD.
//
// Reading order: grid.js (cells + flow fields) -> bots.js (bot brains, waves) -> this file.
import * as THREE from 'three';
import '@fontsource/bungee';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/900.css';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Grid, N, CELL, HALF, GATES, CRATES, EMPTY, CRATE, WALL, PAD, TURRET, idx, toCell, cellCentre, inside } from './grid.js';
import { Bot, BOT_TYPES, waveList, TOTAL_WAVES, resolveCells, separate } from './bots.js';
import { Particles } from './fx.js';
import { Shake } from './shake.js';
import { Sound } from './sound.js';

// ---------------------------------------------------------------- tuning
const PIECES = {
  wall:   { key: 'Digit1', cost: 20, hp: 6, label: 'Wall' },
  pad:    { key: 'Digit2', cost: 25, hp: 0, label: 'Bounce pad' },
  turret: { key: 'Digit3', cost: 45, hp: 8, label: 'Turret' },
};
const KIND_OF = { wall: WALL, pad: PAD, turret: TURRET };
const REACH = 13;          // how far from you you can build
const MAX_TURRETS = 4;
const FOAM_MAX = 100, FOAM_REGEN = 5;
const PLAYER = { hp: 100, speed: 7.5, radius: 0.5, fireEvery: 0.13, dartSpeed: 36, dashSpeed: 22, dashTime: 0.2, dashCooldown: 1.1 };
const BREAK_TIME = 9;

// ---------------------------------------------------------------- renderer / scene
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd3ff);
scene.fog = new THREE.Fog(0x8fd3ff, 70, 140);
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 400);

scene.add(new THREE.HemisphereLight(0xdff4ff, 0x6f8a4a, 1.5));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.4);
sun.position.set(18, 40, 22);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 100 });
sun.shadow.bias = -0.0004;
scene.add(sun);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.3, 1.0));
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
  loading: $('loading'), title: $('title'), pause: $('pause'), over: $('over'), hud: $('hud'),
  hp: $('hp-fill'), foam: $('foam-fill'), foamNum: $('foam-num'), wave: $('wave'), left: $('left'), score: $('score'),
  bar: $('hotbar'), banner: $('banner'), sub: $('banner-sub'), overTitle: $('over-title'), overStats: $('over-stats'),
  dash: $('dash'), mute: $('mute'), flash: $('flash'), best: $('best'),
};
const SAVE_KEY = 'arena-crafter-save';
const save = Object.assign({ best: 0, bestWave: 0 }, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));

// ---------------------------------------------------------------- models
const NAMES = ['schoolkid', 'combat-robot', 'companion-drone', 'deployable-turret', 'backyard-trampoline', 'cargo-crate', 'traffic-cone', 'basketball-backboard'];
const loader = new GLTFLoader();
let nLoaded = 0;
const gltfs = Object.fromEntries(await Promise.all(NAMES.map(async (n) => {
  const g = await loader.loadAsync(new URL(`../models/${n}.glb`, import.meta.url).href);
  ui.loading.textContent = `Loading ${++nLoaded} / ${NAMES.length}`;
  return [n, g];
})));
const models = Object.fromEntries(Object.entries(gltfs).map(([k, v]) => [k, v.scene]));

/** Clone a model, fit it to a size, sit it on y = 0, centre it, and give it shadows. */
function prep(name, { height, width, tint } = {}) {
  // SkeletonUtils.clone also copies skeletons, so animated characters keep working.
  const inner = SkeletonUtils.clone(models[name]);
  inner.traverse((n) => {
    if (n.isMesh) {
      n.castShadow = n.receiveShadow = true;
      if (tint) { n.material = n.material.clone(); n.material.color.lerp(new THREE.Color(tint), 0.55); }
    }
  });
  inner.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  inner.scale.multiplyScalar(height ? height / size.y : width / Math.max(size.x, size.z));
  inner.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

// ---------------------------------------------------------------- arena
function matTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64 * N;
  const g = c.getContext('2d');
  const colors = ['#ffd6e7', '#d6ecff', '#e3ffd6', '#fff3c4'];
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    g.fillStyle = colors[(x + z) % 2 ? ((x >> 2) + (z >> 2)) % 4 : (((x >> 2) + (z >> 2)) + 2) % 4];
    g.fillRect(x * 64, z * 64, 64, 64);
    g.strokeStyle = 'rgba(80,60,120,0.18)';
    g.lineWidth = 3;
    g.strokeRect(x * 64 + 1.5, z * 64 + 1.5, 61, 61);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const arena = new THREE.Mesh(new THREE.PlaneGeometry(N * CELL, N * CELL).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.9 }));
arena.receiveShadow = true;
scene.add(arena);
const grass = new THREE.Mesh(new THREE.CircleGeometry(160, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7cc46a }));
grass.position.y = -0.02;
grass.receiveShadow = true;
scene.add(grass);

// Inflatable bumper walls around the edge, with gaps at the four gates.
const bumperMat = [0xff6b9a, 0x4dc3ff, 0xffc83d, 0x7be36b].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }));
const bumperGeo = new THREE.CapsuleGeometry(0.7, CELL - 1.4 + 0.6, 6, 12).rotateZ(Math.PI / 2);
for (let side = 0; side < 4; side++) {
  for (let k = -1; k <= N; k++) {
    if (Math.abs(k - N / 2) <= 1 || Math.abs(k - (N / 2 - 1)) === 0) continue; // gate gap
    const along = k * CELL - HALF + CELL / 2;
    const m = new THREE.Mesh(bumperGeo, bumperMat[(k + side) % 4]);
    m.castShadow = true;
    const off = HALF + 0.8;
    if (side === 0) m.position.set(along, 0.75, -off);
    if (side === 1) { m.position.set(off, 0.75, along); m.rotation.y = Math.PI / 2; }
    if (side === 2) m.position.set(along, 0.75, off);
    if (side === 3) { m.position.set(-off, 0.75, along); m.rotation.y = Math.PI / 2; }
    scene.add(m);
  }
}
// Gate arches.
const gateMat = new THREE.MeshStandardMaterial({ color: 0x6b4dff, emissive: 0x3b1dff, emissiveIntensity: 0.6 });
for (const [gx, gz] of GATES) {
  const [x, z] = cellCentre(gx, gz);
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.35, 10, 24, Math.PI), gateMat);
  const ox = gx === 0 ? -1 : gx === N - 1 ? 1 : 0, oz = gz === 0 ? -1 : gz === N - 1 ? 1 : 0;
  arch.position.set(x + ox * 1.6, 0, z + oz * 1.6);
  arch.rotation.y = ox ? Math.PI / 2 : 0;
  arch.castShadow = true;
  scene.add(arch);
}
// Decorations outside the arena.
for (let k = 0; k < 18; k++) {
  const a = (k / 18) * Math.PI * 2, r = HALF + 5 + (k % 3) * 2;
  const cone = prep('traffic-cone', { height: 1.2 });
  cone.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
  scene.add(cone);
}
for (const [x, z, ry] of [[-HALF - 6, -12, Math.PI / 2], [HALF + 6, 12, -Math.PI / 2]]) {
  const hoop = prep('basketball-backboard', { height: 6 });
  hoop.position.set(x, 0, z);
  hoop.rotation.y = ry;
  scene.add(hoop);
}

// ---------------------------------------------------------------- grid + pieces
const grid = new Grid();
const pieceMeshes = new Map(); // cell index -> mesh
const wallColors = [0xff7aa8, 0x5cc8ff, 0xffcf4a, 0x8ef07a, 0xb48cff];
const wallGeo = new THREE.BoxGeometry(CELL - 0.08, 2.2, CELL - 0.08);
const padArrowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(64, 10); g.lineTo(112, 70); g.lineTo(82, 70); g.lineTo(82, 118); g.lineTo(46, 118); g.lineTo(46, 70); g.lineTo(16, 70); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

function makePieceMesh(type, dir = 0) {
  if (type === 'wall') {
    const m = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ color: wallColors[(Math.random() * wallColors.length) | 0], roughness: 0.55 }));
    m.position.y = 1.1;
    m.castShadow = m.receiveShadow = true;
    const g = new THREE.Group();
    g.add(m);
    g.userData.body = m;
    return g;
  }
  if (type === 'pad') {
    const g = prep('backyard-trampoline', { width: CELL - 0.1 });
    const arrow = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: padArrowTex, transparent: true, color: 0x3dff9a, toneMapped: false }));
    arrow.material.color.multiplyScalar(1.6);
    arrow.position.y = 1.08;
    arrow.rotation.y = 0;
    const holder = new THREE.Group();
    holder.add(arrow);
    holder.rotation.y = -dir * Math.PI / 2;
    // Arrow texture points "up" the canvas = -Z in the plane's frame.
    g.add(holder);
    return g;
  }
  const g = prep('deployable-turret', { height: 1.5 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4dc3ff, toneMapped: false }));
  ring.material.color.multiplyScalar(1.6);
  ring.position.y = 0.05;
  g.add(ring);
  return g;
}

function placePiece(cx, cz, type, dir = 0) {
  const kind = KIND_OF[type];
  grid.set(cx, cz, kind, PIECES[type].hp, { type, dir, cooldown: 0, built: true });
  const mesh = makePieceMesh(type, dir);
  const [x, z] = cellCentre(cx, cz);
  mesh.position.set(x, 0, z);
  mesh.userData.pop = 0;
  scene.add(mesh);
  pieceMeshes.set(idx(cx, cz), mesh);
}

function removePiece(cx, cz) {
  const i = idx(cx, cz);
  const m = pieceMeshes.get(i);
  if (m) { scene.remove(m); pieceMeshes.delete(i); }
  grid.clear(cx, cz);
}

function damagePiece(cx, cz, dmg) {
  const k = grid.get(cx, cz);
  if (k !== WALL && k !== TURRET) return;
  const i = idx(cx, cz);
  grid.hp[i] -= dmg;
  const m = pieceMeshes.get(i);
  if (m?.userData.body) m.userData.body.material.emissive.setHex(0xff2020).multiplyScalar(0.4);
  if (m) m.userData.hurt = 0.12;
  if (grid.hp[i] <= 0) {
    const [x, z] = cellCentre(cx, cz);
    confetti.burst(x, 1.2, z, 40, k === WALL ? m.userData.body.material.color.getHex() : 0x4dc3ff, 7, 1.2, 1.5);
    sound.smash();
    removePiece(cx, cz);
  }
}

function buildCrates() {
  for (const [cx, cz] of CRATES) {
    grid.set(cx, cz, CRATE);
    const m = prep('cargo-crate', { width: CELL - 0.1 });
    const [x, z] = cellCentre(cx, cz);
    m.position.set(x, 0, z);
    m.rotation.y = ((cx * 7 + cz) % 4) * Math.PI / 2;
    scene.add(m);
  }
}
buildCrates();

// ---------------------------------------------------------------- player
const playerObj = prep('schoolkid', { height: 1.35 });
scene.add(playerObj);
const kid = playerObj.children[0];
const mixer = new THREE.AnimationMixer(kid);
const acts = Object.fromEntries(gltfs.schoolkid.animations.map((c) => [c.name, mixer.clipAction(c)]));
let act = acts.Idle;
act.play();
function anim(name, ts = 1) {
  const a = acts[name];
  a.timeScale = ts;
  if (a === act) return;
  a.reset().play();
  act.crossFadeTo(a, 0.15, false);
  act = a;
}
// A chunky foam blaster in the kid's hands.
const blaster = new THREE.Group();
const bBody = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.7), new THREE.MeshStandardMaterial({ color: 0xff8a1f, roughness: 0.4 }));
const bBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.4, 10).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2f6bff }));
bBarrel.position.z = 0.5;
blaster.add(bBody, bBarrel);
blaster.position.set(0.25, 0.8, 0.25);
playerObj.add(blaster);

const player = { x: 0, z: 2, vx: 0, vz: 0, hp: PLAYER.hp, aim: 0, fire: 0, sinceHurt: 9, dash: 0, dashCd: 0, dashDir: [0, 0], air: null, y: 0 };

// ---------------------------------------------------------------- projectiles (instanced)
const MAX_DARTS = 260, MAX_BALLS = 80;
const dartMesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.07, 0.32, 4, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), MAX_DARTS);
dartMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
dartMesh.frustumCulled = false;
scene.add(dartMesh);
const ballMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 14, 10), new THREE.MeshBasicMaterial({ color: 0xc04dff, toneMapped: false }), MAX_BALLS);
ballMesh.material.color.multiplyScalar(1.6);
ballMesh.frustumCulled = false;
scene.add(ballMesh);
let darts = [], balls = [];
const dartOrange = new THREE.Color(0xff8a1f), dartBlue = new THREE.Color(0x3fa9ff);
for (let i = 0; i < MAX_DARTS; i++) dartMesh.setColorAt(i, dartOrange);

// Foam pickups dropped by bots.
const blobGeo = new THREE.IcosahedronGeometry(0.35, 1);
const blobMat = new THREE.MeshStandardMaterial({ color: 0xfff1a8, emissive: 0xffd23c, emissiveIntensity: 0.8, roughness: 0.3 });
let blobs = [];

// ---------------------------------------------------------------- bots' visuals
function makeBotMesh(type) {
  if (type === 'rusher') { const g = prep('companion-drone', { height: 0.9 }); g.userData.hover = 0.9; return g; }
  if (type === 'blaster') return prep('combat-robot', { height: 2 });
  return prep('combat-robot', { height: 2.9, tint: 0xff3b3b });
}
function makeHpBar() {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.16), new THREE.MeshBasicMaterial({ color: 0x1b1238, depthTest: false }));
  const fg = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.12), new THREE.MeshBasicMaterial({ color: 0x5dff7a, depthTest: false }));
  fg.position.z = 0.001;
  bg.renderOrder = 8; fg.renderOrder = 9;
  g.add(bg, fg);
  g.userData.fg = fg;
  g.visible = false;
  scene.add(g);
  return g;
}

// ---------------------------------------------------------------- build ghost + aim marker
const ghostMat = new THREE.MeshBasicMaterial({ color: 0x5dff7a, transparent: true, opacity: 0.35, depthWrite: false });
const ghost = new THREE.Mesh(new THREE.BoxGeometry(CELL, 2.2, CELL), ghostMat);
ghost.renderOrder = 5;
scene.add(ghost);
const ghostArrow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: padArrowTex, transparent: true, depthWrite: false }));
scene.add(ghostArrow);
const reticle = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3b6b, depthWrite: false, transparent: true }));
reticle.renderOrder = 6;
scene.add(reticle);
const reachRing = new THREE.Mesh(new THREE.RingGeometry(REACH - 0.12, REACH, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false }));
scene.add(reachRing);

const sparks = new Particles(scene, 500, true);
const confetti = new Particles(scene, 900, false);
confetti.points.material.size = 0.28;
const shake = new Shake({ decay: 1.8, maxOffset: 0.6, maxRoll: 0.02 });
const sound = new Sound();

// ---------------------------------------------------------------- state
let state = 'loading'; // loading | title | break | fight | paused | over | win
let bots = [], spawnQueue = [], spawnTimer = 0, wave = 0, breakTimer = 0, score = 0, foam = 60, pops = 0;
let selected = 'wall', padDir = 0, fieldKey = '', hard = null, soft = null, hitstop = 0, bannerTimer = 0;
const keys = new Set();
const mouse = { x: 0, y: 0, left: false, right: false, ground: new THREE.Vector3() };
let lastBuildCell = -1;

function resetGame() {
  for (const b of bots) { scene.remove(b.mesh, b.bar); }
  for (const bl of blobs) scene.remove(bl.mesh);
  for (const i of [...pieceMeshes.keys()]) removePiece(i % N, (i / N) | 0);
  bots = []; blobs = []; darts = []; balls = []; spawnQueue = [];
  Object.assign(player, { x: 0, z: 2, vx: 0, vz: 0, hp: PLAYER.hp, sinceHurt: 9, dash: 0, dashCd: 0, air: null, y: 0 });
  wave = 0; score = 0; foam = 60; pops = 0; fieldKey = '';
}

function startGame() {
  sound.start();
  sound.musicOn = true;
  resetGame();
  show(null);
  ui.hud.hidden = false;
  beginBreak(5, 'Get ready!');
}

function beginBreak(seconds, text) {
  state = 'break';
  breakTimer = seconds;
  sound.intensity = 0;
  banner(text, 'Build time! · <kbd>Enter</kbd> to go');
}

function beginWave() {
  wave++;
  state = 'fight';
  sound.intensity = 1;
  spawnQueue = waveList(wave);
  spawnTimer = 0.5;
  sound.waveStart();
  banner(wave === TOTAL_WAVES ? 'Boss wave!' : `Wave ${wave}`, `${spawnQueue.length} bots incoming`, 2);
}

function show(screen) { for (const s of [ui.title, ui.pause, ui.over]) s.hidden = s !== screen; }
function banner(text, sub = '', seconds = 0) {
  ui.banner.textContent = text;
  ui.sub.innerHTML = sub;
  ui.banner.parentElement.classList.add('show');
  bannerTimer = seconds || 999;
}
function flash(color) {
  ui.flash.style.background = color;
  ui.flash.classList.remove('go');
  void ui.flash.offsetWidth;
  ui.flash.classList.add('go');
}

// ---------------------------------------------------------------- input
addEventListener('keydown', (e) => {
  if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyM') { ui.mute.textContent = sound.toggleMute() ? 'Sound off' : 'Sound on'; return; }
  if (state === 'title' || state === 'over' || state === 'win') {
    if (e.code === 'Space' || e.code === 'Enter') startGame();
    return;
  }
  if (state === 'paused') { if (['KeyP', 'Escape', 'Space'].includes(e.code)) { state = pausedFrom; show(null); } return; }
  for (const [name, p] of Object.entries(PIECES)) if (e.code === p.key) { selected = name; sound.click(); renderHotbar(); }
  if (e.code === 'KeyR') { padDir = (padDir + 1) % 4; sound.click(); }
  if (e.code === 'KeyF') recycleAtCursor();
  if (e.code === 'Space') tryDash();
  if (e.code === 'Enter' && state === 'break') breakTimer = 0;
  if (e.code === 'KeyP' || e.code === 'Escape') { pausedFrom = state; state = 'paused'; show(ui.pause); }
});
let pausedFrom = 'fight';
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouse.left = mouse.right = false; if (state === 'fight' || state === 'break') { pausedFrom = state; state = 'paused'; show(ui.pause); } });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) mouse.left = true;
  if (e.button === 2) { mouse.right = true; lastBuildCell = -1; }
});
addEventListener('pointerup', (e) => {
  if (e.button === 0) mouse.left = false;
  if (e.button === 2) mouse.right = false;
});
canvas.addEventListener('wheel', (e) => {
  const order = Object.keys(PIECES);
  selected = order[(order.indexOf(selected) + (e.deltaY > 0 ? 1 : 2)) % 3];
  renderHotbar();
}, { passive: true });

const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function updateMouseGround() {
  raycaster.setFromCamera(new THREE.Vector2((mouse.x / innerWidth) * 2 - 1, -(mouse.y / innerHeight) * 2 + 1), camera);
  raycaster.ray.intersectPlane(groundPlane, mouse.ground);
}

// ---------------------------------------------------------------- building
function cursorCell() { return toCell(mouse.ground.x, mouse.ground.z); }
function buildCheck(cx, cz) {
  const p = PIECES[selected];
  if (!inside(cx, cz)) return 'Outside the arena';
  const [x, z] = cellCentre(cx, cz);
  if (Math.hypot(x - player.x, z - player.z) > REACH) return 'Too far';
  const occupied = [toCell(player.x, player.z), ...bots.filter((b) => !b.air).map((b) => toCell(b.x, b.z))];
  if (!grid.canBuild(cx, cz, occupied)) return 'Blocked';
  if (foam < p.cost) return 'Need more foam';
  if (selected === 'turret' && countTurrets() >= MAX_TURRETS) return `Max ${MAX_TURRETS} turrets`;
  return null;
}
const countTurrets = () => [...pieceMeshes.keys()].filter((i) => grid.kind[i] === TURRET).length;

function tryBuild() {
  const [cx, cz] = cursorCell();
  const i = inside(cx, cz) ? idx(cx, cz) : -1;
  if (i === lastBuildCell) return; // dragging: one piece per cell
  lastBuildCell = i;
  const why = buildCheck(cx, cz);
  if (why) { if (why !== 'Blocked' || selected !== 'wall') sound.denied(); return; }
  foam -= PIECES[selected].cost;
  placePiece(cx, cz, selected, padDir);
  pieceMeshes.get(idx(cx, cz)).scale.setScalar(0.2);
  sound.build();
  const [x, z] = cellCentre(cx, cz);
  sparks.burst(x, 0.3, z, 12, 0xffffff, 4, 0.4);
  if (selected !== 'wall') mouse.right = false; // walls can be painted; others one click each
}

function recycleAtCursor() {
  const [cx, cz] = cursorCell();
  const d = inside(cx, cz) ? grid.data[idx(cx, cz)] : null;
  if (!d?.built) return;
  foam = Math.min(FOAM_MAX, foam + Math.floor(PIECES[d.type].cost / 2));
  removePiece(cx, cz);
  sound.click();
}

// ---------------------------------------------------------------- combat
function tryDash() {
  if (player.dashCd > 0 || player.air) return;
  let dx = 0, dz = 0;
  if (keys.has('KeyW')) dz -= 1;
  if (keys.has('KeyS')) dz += 1;
  if (keys.has('KeyA')) dx -= 1;
  if (keys.has('KeyD')) dx += 1;
  if (!dx && !dz) { dx = Math.sin(player.aim); dz = Math.cos(player.aim); }
  const l = Math.hypot(dx, dz);
  player.dashDir = [dx / l, dz / l];
  player.dash = PLAYER.dashTime;
  player.dashCd = PLAYER.dashCooldown;
  sound.dash();
}

function fireDart(x, z, angle, fromTurret) {
  if (darts.length >= MAX_DARTS) return;
  darts.push({ x, z, y: 1.0, vx: Math.sin(angle) * PLAYER.dartSpeed, vz: Math.cos(angle) * PLAYER.dartSpeed, life: 0.75, turret: fromTurret });
}

function hurtPlayer(dmg, fromX, fromZ) {
  if (player.dash > 0 || player.air || state !== 'fight') return;
  player.hp -= dmg;
  player.sinceHurt = 0;
  const dx = player.x - fromX, dz = player.z - fromZ, d = Math.hypot(dx, dz) || 1;
  player.vx += (dx / d) * 9; player.vz += (dz / d) * 9;
  shake.add(0.35);
  hitstop = 0.05;
  flash('rgba(255,60,90,0.35)');
  sound.hurt();
  if (player.hp <= 0) gameOver(false);
}

function popBot(b) {
  b.alive = false;
  scene.remove(b.mesh, b.bar);
  const big = b.type === 'tank';
  confetti.burst(b.x, 1.2, b.z, big ? 90 : 45, [0xff6b9a, 0x4dc3ff, 0xffc83d, 0x7be36b][pops % 4], big ? 11 : 8, 1.3, 1.2, [0, 6, 0]);
  confetti.burst(b.x, 1.2, b.z, big ? 60 : 25, 0xffffff, big ? 10 : 7, 1.2, 1.2, [0, 6, 0]);
  sound.pop(big);
  shake.add(big ? 0.4 : 0.1);
  if (big) hitstop = 0.06;
  pops++;
  score += b.t.score * (1 + Math.floor(wave / 3));
  // Drop foam.
  const mesh = new THREE.Mesh(blobGeo, blobMat);
  mesh.position.set(b.x, 0.5, b.z);
  mesh.castShadow = true;
  scene.add(mesh);
  blobs.push({ mesh, x: b.x, z: b.z, amount: b.t.foam, life: 12 });
}

function spawnBot(type) {
  const [gx, gz] = GATES[(Math.random() * 4) | 0];
  const [x, z] = cellCentre(gx, gz);
  const b = new Bot(type, x, z);
  b.mesh = makeBotMesh(type);
  b.bar = makeHpBar();
  scene.add(b.mesh);
  bots.push(b);
  sparks.burst(x, 1, z, 20, 0x8a5cff, 5, 0.5);
}

function gameOver(won) {
  state = won ? 'win' : 'over';
  sound.musicOn = false;
  sound.intensity = 0;
  won ? sound.waveClear() : sound.over();
  const best = score > save.best;
  save.best = Math.max(save.best, score);
  save.bestWave = Math.max(save.bestWave, won ? TOTAL_WAVES : wave);
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  ui.overTitle.textContent = won ? 'Arena champion!' : 'Popped!';
  ui.overStats.innerHTML = `
    <div><span>Wave</span><b>${wave} / ${TOTAL_WAVES}</b></div>
    <div><span>Bots popped</span><b>${pops}</b></div>
    <div><span>Score</span><b>${score.toLocaleString()}${best ? ' ★' : ''}</b></div>`;
  ui.hud.hidden = true;
  ui.banner.parentElement.classList.remove('show');
  show(ui.over);
  if (won) for (let k = 0; k < 6; k++) setTimeout(() => confetti.burst(player.x + (Math.random() - 0.5) * 12, 2, player.z + (Math.random() - 0.5) * 8, 80, [0xff6b9a, 0x4dc3ff, 0xffc83d, 0x7be36b][k % 4], 12, 2, 1, [0, 10, 0]), k * 250);
}

function launch(e, dir, dist) {
  const dx = [0, 1, 0, -1][dir], dz = [-1, 0, 1, 0][dir];
  let tx = e.x + dx * dist, tz = e.z + dz * dist;
  tx = Math.max(-HALF + 1, Math.min(HALF - 1, tx));
  tz = Math.max(-HALF + 1, Math.min(HALF - 1, tz));
  return { t: 0, fromX: e.x, fromZ: e.z, toX: tx, toZ: tz };
}

// ---------------------------------------------------------------- step
function step(dt) {
  // Flow fields: recompute when the player changes cell or the layout changes.
  const [pcx, pcz] = toCell(player.x, player.z);
  const key = `${pcx},${pcz},${grid.version}`;
  if (key !== fieldKey) { fieldKey = key; hard = grid.field(pcx, pcz, false); soft = grid.field(pcx, pcz, true); }

  foam = Math.min(FOAM_MAX, foam + FOAM_REGEN * dt * (state === 'break' ? 2 : 1));
  player.sinceHurt += dt;
  if (player.sinceHurt > 3) player.hp = Math.min(PLAYER.hp, player.hp + 6 * dt);

  // --- player movement
  player.dashCd = Math.max(0, player.dashCd - dt);
  if (player.air) {
    const a = player.air;
    a.t = Math.min(1, a.t + dt / 0.9);
    player.x = a.fromX + (a.toX - a.fromX) * a.t;
    player.z = a.fromZ + (a.toZ - a.fromZ) * a.t;
    player.y = Math.sin(a.t * Math.PI) * 4.5;
    if (a.t >= 1) { player.air = null; player.y = 0; resolveCells(player, PLAYER.radius, grid); confetti.burst(player.x, 0.2, player.z, 12, 0xffffff, 3, 0.4); }
  } else if (player.dash > 0) {
    player.dash -= dt;
    player.x += player.dashDir[0] * PLAYER.dashSpeed * dt;
    player.z += player.dashDir[1] * PLAYER.dashSpeed * dt;
    sparks.burst(player.x, 0.6, player.z, 2, 0x9ff9ff, 1, 0.3);
  } else {
    let mx = 0, mz = 0;
    if (keys.has('KeyW')) mz -= 1;
    if (keys.has('KeyS')) mz += 1;
    if (keys.has('KeyA')) mx -= 1;
    if (keys.has('KeyD')) mx += 1;
    const l = Math.hypot(mx, mz) || 1;
    const k = Math.min(1, dt * 12);
    player.vx += ((mx / l) * PLAYER.speed - player.vx) * k;
    player.vz += ((mz / l) * PLAYER.speed - player.vz) * k;
    player.x += player.vx * dt;
    player.z += player.vz * dt;
  }
  if (!player.air) resolveCells(player, PLAYER.radius, grid);
  // Stepping onto a bounce pad?
  const [ncx, ncz] = toCell(player.x, player.z);
  if (!player.air && grid.get(ncx, ncz) === PAD) {
    player.air = launch(player, grid.data[idx(ncx, ncz)].dir, 11);
    sound.boing();
    pieceMeshes.get(idx(ncx, ncz)).userData.pop = 1;
  }

  // --- aiming & shooting
  player.aim = Math.atan2(mouse.ground.x - player.x, mouse.ground.z - player.z);
  player.fire -= dt;
  if (mouse.left && player.fire <= 0 && (state === 'fight' || state === 'break')) {
    player.fire = PLAYER.fireEvery;
    const spread = (Math.random() - 0.5) * 0.08;
    fireDart(player.x + Math.sin(player.aim) * 0.6, player.z + Math.cos(player.aim) * 0.6, player.aim + spread, false);
    sound.shoot();
  }
  if (mouse.right) tryBuild();

  // --- spawning & waves
  if (state === 'fight') {
    spawnTimer -= dt;
    if (spawnQueue.length && spawnTimer <= 0) { spawnBot(spawnQueue.shift()); spawnTimer = Math.max(0.35, 0.9 - wave * 0.05); }
    if (!spawnQueue.length && bots.length === 0) {
      if (wave >= TOTAL_WAVES) return gameOver(true);
      sound.waveClear();
      score += wave * 50;
      beginBreak(BREAK_TIME, `Wave ${wave} cleared!`);
    }
  } else if (state === 'break') {
    breakTimer -= dt;
    ui.sub.innerHTML = `Next wave in <b>${Math.ceil(breakTimer)}</b> · <kbd>Enter</kbd> to go`;
    if (breakTimer <= 0) beginWave();
  }

  // --- bots
  const ctx = { grid, hard, soft, px: player.x, pz: player.z, chew: (cx, cz, d) => { damagePiece(cx, cz, d); } };
  for (const b of bots) {
    const ev = b.update(dt, ctx);
    if (ev === 'shoot' && balls.length < MAX_BALLS) {
      const dx = player.x - b.x, dz = player.z - b.z, d = Math.hypot(dx, dz) || 1;
      balls.push({ x: b.x + (dx / d) * 0.9, z: b.z + (dz / d) * 0.9, vx: (dx / d) * 12, vz: (dz / d) * 12, life: 2.5 });
      sound.blasterFire();
    }
    if (ev === 'landed') { b.hp -= 1; sparks.burst(b.x, 0.3, b.z, 12, 0xffffff, 4, 0.4); if (b.hp <= 0) popBot(b); }
    if (!b.alive) continue;
    if (b.chewing && Math.random() < dt * 4) sound.chew();
    // Bots that step on a pad get flung.
    const [bx, bz] = toCell(b.x, b.z);
    if (!b.air && grid.get(bx, bz) === PAD) {
      b.air = launch(b, grid.data[idx(bx, bz)].dir, 9);
      sound.boing();
      pieceMeshes.get(idx(bx, bz)).userData.pop = 1;
    }
    // Contact damage.
    if (b.t.contact && !b.air && b.touch <= 0 && Math.hypot(b.x - player.x, b.z - player.z) < b.t.radius + PLAYER.radius + 0.1) {
      b.touch = 1;
      hurtPlayer(b.t.contact, b.x, b.z);
      const dx = b.x - player.x, dz = b.z - player.z, d = Math.hypot(dx, dz) || 1;
      if (b.type === 'rusher') { b.vx = (dx / d) * 10; b.vz = (dz / d) * 10; }
    }
  }
  bots = bots.filter((b) => b.alive);
  separate(bots);

  // --- turrets
  for (const [i, mesh] of pieceMeshes) {
    if (grid.kind[i] !== TURRET) continue;
    const d = grid.data[i];
    d.cooldown -= dt;
    const [tx, tz] = cellCentre(i % N, (i / N) | 0);
    let target = null, best = 14;
    for (const b of bots) {
      const dist = Math.hypot(b.x - tx, b.z - tz);
      if (dist < best && !b.air && grid.lineClear(tx, tz, b.x, b.z)) { best = dist; target = b; }
    }
    if (target) {
      const ang = Math.atan2(target.x - tx, target.z - tz);
      mesh.rotation.y = ang;
      if (d.cooldown <= 0) { d.cooldown = 0.45; fireDart(tx + Math.sin(ang) * 0.9, tz + Math.cos(ang) * 0.9, ang, true); sound.turret(); }
    }
  }

  // --- darts
  darts = darts.filter((p) => {
    p.life -= dt;
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (p.life <= 0) return false;
    const [cx, cz] = toCell(p.x, p.z);
    const k = grid.get(cx, cz);
    if (k === CRATE || (p.turret && k === WALL)) { sparks.burst(p.x, p.y, p.z, 4, 0xffc83d, 2, 0.2); return false; }
    for (const b of bots) {
      if (Math.hypot(b.x - p.x, b.z - p.z) < b.t.radius + 0.15) {
        b.hp -= 1;
        b.flash = 0.08;
        b.vx += p.vx * 0.03; b.vz += p.vz * 0.03;
        sparks.burst(p.x, 1, p.z, 5, 0xffc83d, 3, 0.25);
        sound.hitBot();
        if (b.hp <= 0 && b.alive) popBot(b);
        return false;
      }
    }
    return true;
  });
  bots = bots.filter((b) => b.alive);

  // --- enemy foam balls: blocked by walls, crates and turrets (they damage your pieces)
  balls = balls.filter((p) => {
    p.life -= dt;
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (p.life <= 0 || Math.abs(p.x) > HALF || Math.abs(p.z) > HALF) return false;
    const [cx, cz] = toCell(p.x, p.z);
    if (grid.blocking(cx, cz)) { damagePiece(cx, cz, 1); sparks.burst(p.x, 1, p.z, 10, 0xc04dff, 4, 0.3); return false; }
    if (Math.hypot(p.x - player.x, p.z - player.z) < PLAYER.radius + 0.3) {
      hurtPlayer(12, p.x - p.vx, p.z - p.vz);
      sparks.burst(p.x, 1, p.z, 16, 0xc04dff, 5, 0.4);
      return false;
    }
    return true;
  });

  // --- foam pickups (magnet when close)
  blobs = blobs.filter((bl) => {
    bl.life -= dt;
    const dx = player.x - bl.x, dz = player.z - bl.z, d = Math.hypot(dx, dz);
    if (d < 3.5) { bl.x += (dx / d) * 12 * dt; bl.z += (dz / d) * 12 * dt; }
    if (d < 0.8 || bl.life <= 0) {
      if (d < 0.8) { foam = Math.min(FOAM_MAX, foam + bl.amount); sound.pickup(); }
      scene.remove(bl.mesh);
      return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------- visuals
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
const camOffset = new THREE.Vector3(0, 14.5, 9);
function updateVisuals(dt, t) {
  // Player.
  playerObj.position.set(player.x, player.y, player.z);
  playerObj.rotation.y = player.aim;
  const sp = Math.hypot(player.vx, player.vz);
  if (player.air) anim('Idle', 0.5);
  else if (sp > 5) anim('Run', 1.2);
  else if (sp > 0.5) anim('Walk', 1.4);
  else anim('Idle');
  mixer.update(dt);

  // Bots.
  for (const b of bots) {
    const hover = b.mesh.userData.hover ?? 0;
    const air = b.air ? Math.sin(b.air.t * Math.PI) * 3.5 : 0;
    b.mesh.position.set(b.x, hover + air + (hover ? Math.sin(t * 6 + b.x) * 0.15 : 0), b.z);
    b.mesh.rotation.y = b.facing;
    b.mesh.rotation.z = b.stun > 0 || b.air ? Math.sin(t * 20) * 0.3 : 0;
    b.flash = Math.max(0, (b.flash ?? 0) - dt);
    b.mesh.scale.setScalar(b.flash > 0 ? 1.12 : 1);
    b.bar.visible = b.hp < b.t.hp;
    if (b.bar.visible) {
      const h = b.type === 'tank' ? 3.4 : b.type === 'blaster' ? 2.5 : 1.8;
      b.bar.position.set(b.x, h + air, b.z);
      b.bar.quaternion.copy(camera.quaternion);
      const k = Math.max(0, b.hp / b.t.hp);
      b.bar.userData.fg.scale.x = k;
      b.bar.userData.fg.position.x = -(1 - k) * 0.58;
      b.bar.userData.fg.material.color.setHex(k > 0.5 ? 0x5dff7a : k > 0.25 ? 0xffc83d : 0xff4d4d);
    }
  }

  // Pieces: pop-in scale, hurt flash, pad bounce.
  for (const [i, m] of pieceMeshes) {
    const target = 1;
    if (m.scale.x < target) m.scale.setScalar(Math.min(target, m.scale.x + dt * 6));
    if (m.userData.hurt > 0) {
      m.userData.hurt -= dt;
      if (m.userData.hurt <= 0 && m.userData.body) m.userData.body.material.emissive.setHex(0x000000);
    }
    if (m.userData.body) {
      const k = grid.hp[i] / PIECES.wall.hp;
      m.userData.body.scale.y = 0.6 + 0.4 * Math.max(0, k); // squashed as it gets chewed
      m.userData.body.position.y = 1.1 * m.userData.body.scale.y;
    }
    if (m.userData.pop > 0) { m.userData.pop -= dt * 3; m.scale.y = 1 - Math.sin(m.userData.pop * Math.PI) * 0.35; }
  }

  // Projectiles.
  darts.forEach((p, k) => {
    q.setFromAxisAngle(up, Math.atan2(p.vx, p.vz));
    m4.compose(v3.set(p.x, p.y, p.z), q, s1);
    dartMesh.setMatrixAt(k, m4);
    dartMesh.setColorAt(k, p.turret ? dartBlue : dartOrange);
  });
  dartMesh.count = darts.length;
  dartMesh.instanceMatrix.needsUpdate = true;
  if (dartMesh.instanceColor) dartMesh.instanceColor.needsUpdate = true;
  balls.forEach((p, k) => {
    m4.compose(v3.set(p.x, 1.0, p.z), q.identity(), s1.setScalar(1 + Math.sin(t * 20) * 0.1));
    ballMesh.setMatrixAt(k, m4);
  });
  s1.set(1, 1, 1);
  ballMesh.count = balls.length;
  ballMesh.instanceMatrix.needsUpdate = true;
  for (const bl of blobs) {
    bl.mesh.position.set(bl.x, 0.5 + Math.sin(t * 4 + bl.x) * 0.15, bl.z);
    bl.mesh.rotation.y += dt * 2;
    bl.mesh.visible = bl.life > 3 || Math.floor(t * 8) % 2 === 0;
  }

  // Camera: high and angled, leaning a little toward where you aim.
  updateMouseGround();
  const lead = v3.set(mouse.ground.x - player.x, 0, mouse.ground.z - player.z).clampLength(0, 6).multiplyScalar(0.35);
  const target = new THREE.Vector3(player.x + lead.x, 0, player.z + lead.z);
  camera.position.lerp(target.clone().add(camOffset), Math.min(1, dt * 6));
  camera.lookAt(camera.position.x - camOffset.x, 0, camera.position.z - camOffset.z);
  camera.translateX(shake.x);
  camera.translateY(shake.y);
  camera.rotateZ(shake.roll);

  // Build ghost + reticle.
  const playing = state === 'fight' || state === 'break';
  const [cx, cz] = cursorCell();
  const why = playing ? buildCheck(cx, cz) : 'x';
  ghost.visible = playing && inside(cx, cz);
  if (ghost.visible) {
    const [gx, gz] = cellCentre(cx, cz);
    const h = selected === 'wall' ? 2.2 : selected === 'turret' ? 1.5 : 0.25;
    ghost.scale.set(1, h / 2.2, 1);
    ghost.position.set(gx, h / 2, gz);
    ghostMat.color.setHex(why ? 0xff4d6d : 0x5dff7a);
    ghostArrow.visible = selected === 'pad';
    ghostArrow.position.set(gx, 0.3, gz);
    ghostArrow.rotation.y = -padDir * Math.PI / 2;
  } else ghostArrow.visible = false;
  reticle.position.set(mouse.ground.x, 0.06, mouse.ground.z);
  reachRing.position.set(player.x, 0.05, player.z);
  reachRing.visible = playing && mouse.right;
}

function renderHotbar() {
  ui.bar.innerHTML = Object.entries(PIECES).map(([name, p], k) => `
    <div class="slot${name === selected ? ' on' : ''}${foam < p.cost ? ' poor' : ''}" data-piece="${name}">
      <kbd>${k + 1}</kbd><span class="icon ${name}"></span><span class="label">${p.label}</span><span class="cost">${p.cost}</span>
    </div>`).join('');
}
let lastPoor = '';
function updateHud() {
  ui.hp.style.width = `${(player.hp / PLAYER.hp) * 100}%`;
  ui.hp.dataset.low = player.hp < 35 ? '1' : '0';
  ui.foam.style.width = `${(foam / FOAM_MAX) * 100}%`;
  ui.foamNum.textContent = Math.floor(foam);
  ui.wave.textContent = `Wave ${Math.max(1, wave)} / ${TOTAL_WAVES}`;
  ui.left.textContent = state === 'fight' ? `${bots.length + spawnQueue.length} bots left` : 'Build time';
  ui.score.textContent = score.toLocaleString();
  ui.dash.dataset.ready = player.dashCd <= 0 ? '1' : '0';
  const poor = Object.values(PIECES).map((p) => (foam < p.cost ? 1 : 0)).join('') + selected;
  if (poor !== lastPoor) { lastPoor = poor; renderHotbar(); }
}

// ---------------------------------------------------------------- title + loop
$('play').onclick = () => startGame();
$('again').onclick = () => startGame();
$('resume').onclick = () => { state = pausedFrom; show(null); };
ui.mute.onclick = () => { sound.start(); ui.mute.textContent = sound.toggleMute() ? 'Sound off' : 'Sound on'; };
ui.mute.textContent = sound.muted ? 'Sound off' : 'Sound on';
ui.best.innerHTML = save.best ? `Best: <b>${save.best.toLocaleString()}</b> · reached wave <b>${save.bestWave}</b>` : '';

state = 'title';
show(ui.title);
ui.loading.hidden = true;
renderHotbar();
camera.position.copy(camOffset);
const timer = new THREE.Timer();
let time = 0;
renderer.setAnimationLoop(() => {
  timer.update();
  const real = Math.min(timer.getDelta(), 1 / 20);
  time += real;
  let dt = real;
  if (hitstop > 0) { hitstop -= real; dt = 0; }
  if (state === 'fight' || state === 'break') { step(dt); updateHud(); }
  if (state !== 'paused') {
    updateVisuals(real, time);
    sparks.update(real);
    confetti.update(real);
  }
  bannerTimer -= real;
  if (bannerTimer <= 0) ui.banner.parentElement.classList.remove('show');
  if (state === 'fight' && bannerTimer > 100) bannerTimer = 0;
  shake.update(real);
  composer.render();
});

window.ac = { scene, camera, ghost, reticle, get breakTimer() { return breakTimer; }, get state() { return state; }, get bots() { return bots; }, get player() { return player; }, get foam() { return foam; }, set foam(v) { foam = v; }, grid, mouse, placePiece, startGame, beginWave, get wave() { return wave; } };
