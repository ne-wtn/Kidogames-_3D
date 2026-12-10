// Gravity Glider: entry point. Sets up three.js, runs the game loop, handles input and UI.
//
// Reading order for learning: frame.js (the 4 surfaces) -> player.js (flips) ->
// track.js (course) -> world.js (meshes) -> this file.
import * as THREE from 'three';
import '@fontsource/russo-one';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/900.css';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HALF, upOf, rollOf, angleDelta, opposite, screenLeft, screenRight, boxOnSurface, lateralOn, heightAbove, pointOn } from './frame.js';
import { Track, SEG } from './track.js';
import { Rider, EDGE } from './player.js';
import { World } from './world.js';
import { BOARDS, makeBoard, isUnlocked, unlockText } from './boards.js';
import { Particles, SpeedLines } from './fx.js';
import { Shake } from './shake.js';
import { Sound } from './sound.js';

// ---------------------------------------------------------------- renderer & scene
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xf6cfc4, 150, 380);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 900);

// Sky: a big sphere around the camera with a colour gradient. Because the camera ROLLS
// when you flip, the gradient spins too, which is a strong cue for "which way is down".
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(500, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: new THREE.Vector3(0.3, 0.45, -1).normalize() } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 sun;
      void main(){
        float h = vDir.y;
        vec3 top = vec3(0.16,0.42,0.92), horizon = vec3(1.0,0.84,0.76), below = vec3(0.58,0.47,0.95);
        vec3 c = h > 0.0 ? mix(horizon, top, smoothstep(0.0, 0.65, h)) : mix(horizon, below, smoothstep(0.0, -0.7, h));
        float s = max(dot(vDir, sun), 0.0);
        c += vec3(1.0,0.85,0.6) * (pow(s, 400.0) * 3.0 + pow(s, 12.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }),
);
scene.add(sky);

scene.add(new THREE.HemisphereLight(0xdff1ff, 0xffd2b0, 0.95));
// The key light turns with the camera, so whichever surface you ride is lit from "above".
const key = new THREE.DirectionalLight(0xfff1dd, 1.5);
scene.add(key, key.target);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.3, 1.0);
composer.addPass(bloom);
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
  score: $('score'), mult: $('mult'), dist: $('dist'), rings: $('rings'), hearts: $('hearts'),
  prompt: $('prompt'), popups: $('popups'), flash: $('flash'), cards: $('cards'),
  overStats: $('over-stats'), overUnlock: $('over-unlock'), mute: $('mute'), boost: $('boost-vignette'),
};

// ---------------------------------------------------------------- save data
const SAVE_KEY = 'gravity-glider-save';
const save = Object.assign({ rings: 0, best: 0, board: 'breeze', runs: 0 }, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));
const writeSave = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));

// ---------------------------------------------------------------- load models
const MODELS = ['beginner-kid-skater', 'broken-stone-column', 'rock-spire', 'lair-crystal-column', 'rock-outcrop',
  'obsidian-fang-rock', 'towering-cloud', 'broken-cathedral-column', 'ruined-gable-end'];
const loader = new GLTFLoader();
let loaded = 0;
const gltfs = Object.fromEntries(await Promise.all(MODELS.map(async (name) => {
  const g = await loader.loadAsync(new URL(`../models/${name}.glb`, import.meta.url).href);
  ui.loading.textContent = `Loading ${++loaded} / ${MODELS.length}`;
  return [name, g];
})));
const models = Object.fromEntries(Object.entries(gltfs).map(([k, g]) => [k, g.scene]));

const world = new World(scene, models);
const particles = new Particles(scene);
const speedLines = new SpeedLines(scene);
const shake = new Shake({ decay: 1.6, maxOffset: 0.5, maxRoll: 0.06 });
const sound = new Sound();

// ---------------------------------------------------------------- rider visuals
// riderRoot: position + roll (which way is down)  ->  riderTilt: lean + trick spin  ->  board + kid
const riderRoot = new THREE.Group();
const riderTilt = new THREE.Group();
riderRoot.add(riderTilt);
scene.add(riderRoot);
const kid = gltfs['beginner-kid-skater'].scene;
kid.rotation.y = Math.PI / 2; // side-on stance, like a skateboarder
kid.position.y = 0.3;
kid.scale.setScalar(1.15);
riderTilt.add(kid);
const mixer = new THREE.AnimationMixer(kid);
mixer.clipAction(THREE.AnimationClip.findByName(gltfs['beginner-kid-skater'].animations, 'Idle')).play();
let boardMesh = null;
function setBoard(id) {
  const def = BOARDS.find((b) => b.id === id) ?? BOARDS[0];
  if (boardMesh) riderTilt.remove(boardMesh);
  boardMesh = makeBoard(def);
  riderTilt.add(boardMesh);
  return def;
}
let boardDef = setBoard(save.board);

// Blob shadow on the surface you are falling toward: it shows where you will land.
const shadowFrame = new THREE.Group();
const blob = new THREE.Mesh(
  new THREE.CircleGeometry(0.8, 24).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x1a1030, transparent: true, opacity: 0.4, depthWrite: false }),
);
blob.renderOrder = 4;
shadowFrame.add(blob);
scene.add(shadowFrame);

// ---------------------------------------------------------------- game state
let state = 'loading'; // loading | title | play | paused | over
let track, rider;
let speed = 0, boost = 0, slow = 0, invuln = 0, hitstop = 0;
let score = 0, combo = 0, runRings = 0, shields = 3, airBonus = 0;
let riderRoll = 0, camRoll = 0, spin = -1, spinsDone = 0, promptTimer = 0, overAt = 0;
const shownPrompts = new Set();
const keys = new Set();
let touchSteer = 0;

const PROMPTS = {
  steer: '<kbd>←</kbd><kbd>→</kbd> or <kbd>A</kbd><kbd>D</kbd> steer',
  flip: '<kbd>Space</kbd> flip to the ceiling!',
  air: 'Flip <b>through</b> pink rings for big points',
  walls: '<kbd>Q</kbd> / <kbd>E</kbd> flip onto the walls',
};

const multOf = () => Math.min(5, 1 + Math.floor(combo / 6));

function newRun() {
  track = new Track((Math.random() * 1e9) | 0);
  boardDef = setBoard(save.board);
  rider = new Rider(boardDef.stats);
  world.reset();
  speed = 16; boost = 0; slow = 0; invuln = 0; hitstop = 0;
  score = 0; combo = 0; runRings = 0; shields = boardDef.stats.shields; airBonus = 0;
  riderRoll = camRoll = 0; spin = -1; spinsDone = 0;
  shownPrompts.clear();
  ui.prompt.classList.remove('show');
  renderHearts();
}

function startRun() {
  sound.start();
  sound.music(true);
  newRun();
  state = 'play';
  show(null);
  ui.hud.hidden = false;
}

function show(screen) {
  for (const s of [ui.title, ui.pause, ui.over]) s.hidden = s !== screen;
}

// ---------------------------------------------------------------- input
const FLIP_KEYS = { Space: 'opp', KeyW: 'opp', ArrowUp: 'opp', KeyQ: 'left', KeyE: 'right' };
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyM') { ui.mute.textContent = sound.toggleMute() ? 'Sound off' : 'Sound on'; return; }
  if (state === 'title') {
    if (e.code === 'Space' || e.code === 'Enter') startRun();
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') cycleBoard(e.code === 'ArrowLeft' ? -1 : 1);
  } else if (state === 'play') {
    if (FLIP_KEYS[e.code]) doFlip(FLIP_KEYS[e.code]);
    if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.code === 'ShiftLeft') doTrick();
    if (e.code === 'KeyP' || e.code === 'Escape') { state = 'paused'; show(ui.pause); sound.music(false); }
  } else if (state === 'paused') {
    if (e.code === 'KeyP' || e.code === 'Escape' || e.code === 'Space') { state = 'play'; show(null); sound.music(true); }
  } else if (state === 'over' && performance.now() - overAt > 800) {
    if (e.code === 'Space' || e.code === 'Enter') startRun();
    if (e.code === 'KeyG') toTitle();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); if (state === 'play') { state = 'paused'; show(ui.pause); sound.music(false); } });

// Touch: hold the left/right side to steer, swipe up/left/right to flip, swipe down for a trick.
let touchStart = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'play') return;
  touchStart = { x: e.clientX, y: e.clientY };
  touchSteer = e.clientX < innerWidth / 2 ? -1 : 1;
});
canvas.addEventListener('pointermove', (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
  if (Math.hypot(dx, dy) < 45) return;
  touchSteer = 0;
  if (Math.abs(dy) > Math.abs(dx)) dy < 0 ? doFlip('opp') : doTrick();
  else doFlip(dx < 0 ? 'left' : 'right');
  touchStart = null;
});
addEventListener('pointerup', () => { touchStart = null; touchSteer = 0; });

function doFlip(dir) {
  const s = rider.surface;
  const target = dir === 'opp' ? opposite(s) : dir === 'left' ? screenLeft(s) : screenRight(s);
  if (rider.flip(target)) {
    sound.flip();
    shake.add(0.12);
    const [x, y] = rider.p;
    particles.burst(x, y, -rider.d, 18, boardDef.glow, 5, 0.5);
  }
}

function doTrick() {
  if (rider.grounded || spin >= 0) return;
  spin = 0; // spin progress 0..1; one full 360 turn
}

// ---------------------------------------------------------------- HUD helpers
function renderHearts() {
  ui.hearts.innerHTML = '';
  for (let i = 0; i < boardDef.stats.shields; i++) {
    const h = document.createElement('span');
    h.className = 'shield' + (i < shields ? '' : ' empty');
    ui.hearts.append(h);
  }
}

function popup(text, cls = '') {
  const el = document.createElement('div');
  el.className = 'popup ' + cls;
  el.innerHTML = text;
  el.style.left = `${45 + Math.random() * 10}%`;
  ui.popups.append(el);
  setTimeout(() => el.remove(), 1100);
}

function flash(color) {
  ui.flash.style.background = color;
  ui.flash.classList.remove('go');
  void ui.flash.offsetWidth; // restart the CSS animation
  ui.flash.classList.add('go');
}

// ---------------------------------------------------------------- game rules
function addCombo(points, label, cls) {
  combo++;
  const m = multOf();
  score += points * m;
  if (label) popup(`${label} <b>+${points * m}</b>`, cls);
}

function hurt(reason) {
  if (invuln > 0) return;
  shields--;
  combo = 0;
  invuln = 1.6;
  slow = 1;
  hitstop = 0.09;
  shake.add(0.7);
  flash('rgba(255,50,80,0.45)');
  renderHearts();
  if (reason === 'fell') { sound.fall(); popup('Whoops!', 'bad'); } else sound.hit();
  if (shields <= 0) gameOver();
}

function respawn() {
  // Land on the nearest platform that exists a little ahead.
  const s = rider.surface;
  const order = [s, opposite(s), screenLeft(s), screenRight(s)];
  const t = order.find((k) => track.presentAt(k, rider.d + 4) && track.presentAt(k, rider.d + 20)) ?? order.find((k) => track.presentAt(k, rider.d + 4));
  Object.assign(rider, { surface: t, from: t, grounded: true, u: 0, v: [0, 0], p: pointOn(t, 0) });
  const [x, y] = rider.p;
  particles.burst(x, y, -rider.d, 40, 0xffffff, 6, 0.8);
}

function gameOver() {
  state = 'over';
  overAt = performance.now();
  sound.music(false);
  const before = BOARDS.filter((b) => isUnlocked(b, save)).map((b) => b.id);
  const dist = Math.floor(rider.d);
  const final = Math.floor(score);
  const isBest = final > save.best;
  save.best = Math.max(save.best, final);
  save.rings += runRings;
  save.runs++;
  writeSave();
  const fresh = BOARDS.filter((b) => isUnlocked(b, save) && !before.includes(b.id));
  ui.overStats.innerHTML = `
    <div><span>Score</span><b>${final.toLocaleString()}</b></div>
    <div><span>Best</span><b>${save.best.toLocaleString()}${isBest ? ' ★' : ''}</b></div>
    <div><span>Distance</span><b>${dist} m</b></div>
    <div><span>Rings</span><b>${runRings}</b></div>`;
  ui.overUnlock.innerHTML = fresh.length ? `New board unlocked: <b>${fresh.map((b) => b.name).join(', ')}</b>!` : '';
  if (fresh.length) setTimeout(() => sound.unlock(), 300);
  ui.hud.hidden = true;
  show(ui.over);
}

function toTitle() {
  state = 'title';
  ui.hud.hidden = true;
  renderCards();
  show(ui.title);
}

const sphereHitsBox = (cx, cy, cz, r, b, z0, z1) => {
  const dx = Math.max(b.minX - cx, 0, cx - b.maxX);
  const dy = Math.max(b.minY - cy, 0, cy - b.maxY);
  const dz = Math.max(z0 - cz, 0, cz - z1);
  return dx * dx + dy * dy + dz * dz < r * r;
};

function step(dt) {
  // Speed: rises with distance, plus boost, minus a short slowdown after a hit.
  const base = 16 + Math.min(22, rider.d / 120);
  boost = Math.max(0, boost - dt * 0.7);
  slow = Math.max(0, slow - dt * 0.9);
  speed += (base + boost * 14 - slow * 8 - speed) * Math.min(1, dt * 3);

  let steer = touchSteer;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) steer -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) steer += 1;
  steer = Math.max(-1, Math.min(1, steer));
  rider.steerInput = steer;

  const prevD = rider.d;
  const present = (s, d) => track.presentAt(s, d);
  const ev = rider.update(dt, speed, steer, present);
  if (ev?.type === 'land') {
    if (spin >= 0) { spin = -1; popup('Wobbly!', 'meh'); }
    if (spinsDone) { addCombo(100 * spinsDone, spinsDone > 1 ? `${spinsDone}× Spin!` : 'Spin!', 'trick'); sound.trick(); }
    spinsDone = 0;
    sound.land(ev.airTime > 0.5);
    if (ev.airTime > 0.25) {
      shake.add(0.08);
      const [x, y] = rider.p;
      particles.burst(x, y, -rider.d, 16, 0xffffff, 4, 0.4);
    }
  } else if (ev?.type === 'fell') {
    hurt('fell');
    if (state === 'play') respawn();
  }
  if (state !== 'play') return;

  // Collisions with things in this and the next segment.
  const [bx, by] = rider.body;
  const d = rider.d;
  for (let i = Math.floor(prevD / SEG); i <= Math.floor(d / SEG) + 1; i++) {
    const seg = track.get(i);
    for (const o of seg.obstacles) {
      if (o.broken || Math.abs(o.d - d) > 4) continue;
      const box = boxOnSurface(o.s, o.u, o.hw, o.h);
      if (sphereHitsBox(bx, by, d, 0.5, box, o.d - o.depth / 2, o.d + o.depth / 2)) {
        if (invuln > 0) continue;
        o.broken = true;
        if (o.mesh) o.mesh.visible = false;
        particles.burst(bx, by, -o.d, 50, 0xd8c7a6, 9, 0.9, 2, [0, 0, -speed * 0.4]);
        hurt('hit');
      }
    }
    for (const f of seg.floaters) {
      if (f.broken) continue;
      if (Math.hypot(bx - f.x, by - f.y, d - f.d) < f.r + 0.5 && invuln <= 0) {
        f.broken = true;
        f.mesh.visible = false;
        particles.burst(f.x, f.y, -f.d, 40, 0x6a5a7a, 9, 0.9);
        hurt('hit');
      }
    }
    for (const r of seg.rings) {
      if (r.taken) continue;
      // Swept test: did we pass the ring's plane this frame, close enough to its centre?
      if (prevD <= r.d + 0.3 && d >= r.d - 0.3 && Math.hypot(bx - r.x, by - r.y) < (r.air ? 1.95 : 1.2)) {
        r.taken = true;
        r.mesh.visible = false;
        runRings++;
        if (r.air) {
          addCombo(75, 'Air ring', 'air');
          sound.airRing();
          particles.burst(r.x, r.y, -r.d, 60, 0xff5cf0, 10, 0.8);
          shake.add(0.15);
        } else {
          addCombo(20);
          sound.ring(combo);
          particles.burst(r.x, r.y, -r.d, 20, 0xffc93c, 5, 0.5);
        }
      }
    }
    for (const p of seg.pads) {
      if (p.used || !rider.grounded || rider.surface !== p.s) continue;
      if (d > p.d && d < p.d + 4 && Math.abs(rider.u - p.u) < 1.5) {
        p.used = true;
        boost = 1;
        sound.boost();
        shake.add(0.2);
        popup('Boost!', 'boost');
      }
    }
    if (seg.prompt && !shownPrompts.has(seg.prompt) && d > seg.d0 - 20) {
      shownPrompts.add(seg.prompt);
      ui.prompt.innerHTML = PROMPTS[seg.prompt];
      ui.prompt.classList.add('show');
      promptTimer = 3.6;
    }
  }

  // Trick spin: one full turn in 0.45 s. Chain more while you are still in the air.
  if (spin >= 0) {
    spin += dt / 0.45;
    if (spin >= 1) {
      spinsDone++;
      spin = -1;
      popup('360!', 'trick');
    }
  }

  promptTimer -= dt;
  if (promptTimer < 0) ui.prompt.classList.remove('show');
  invuln = Math.max(0, invuln - dt);
  score += (rider.d - prevD) * 1; // one point per metre

  // Board trail.
  const [x, y] = rider.p;
  const [ux, uy] = upOf(rider.surface);
  particles.burst(x + ux * 0.15, y + uy * 0.15, -rider.d + 1.1, boost > 0.2 ? 3 : 1, boardDef.glow, 0.6, 0.35, 0.5);
}

// ---------------------------------------------------------------- visuals each frame
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function updateVisuals(dt, realDt, t) {
  const p = rider.p, d = rider.d;
  // Rider rolls to the gravity direction; faster on the ground, smoother in the air.
  const targetRoll = rollOf(rider.surface);
  riderRoll += angleDelta(riderRoll, targetRoll) * Math.min(1, dt * (rider.grounded ? 22 : 9));
  riderRoot.position.set(p[0], p[1], -d);
  riderRoot.rotation.z = riderRoll;
  const steer = rider.steerInput ?? 0;
  riderTilt.rotation.z += (-steer * 0.25 - riderTilt.rotation.z) * Math.min(1, dt * 10);
  riderTilt.rotation.y = spin >= 0 ? spin * Math.PI * 2 : 0;
  riderTilt.position.y = rider.grounded ? 0.08 * Math.sin(t * 9) + 0.08 : 0.15;
  riderTilt.visible = invuln <= 0 || Math.floor(t * 14) % 2 === 0;
  for (const f of boardMesh.children) if (f.name === 'flame') f.scale.set(1, 0.8 + boost * 1.6 + Math.random() * 0.3, 1);
  mixer.update(realDt);

  // Shadow on the target surface.
  const s = rider.surface;
  const h = heightAbove(s, p);
  shadowFrame.rotation.z = rollOf(s);
  blob.position.set(Math.max(-EDGE, Math.min(EDGE, lateralOn(s, p))), -HALF + 0.04, -d);
  blob.visible = track.presentAt(s, d) && h > -0.5;
  blob.material.opacity = 0.45 * Math.max(0.15, 1 - h / 12);

  // Camera: rolls toward the current "down", sits behind and a bit above the rider.
  camRoll += angleDelta(camRoll, targetRoll) * Math.min(1, dt * (rider.grounded ? 7 : 4.5));
  const cu = [-Math.sin(camRoll), Math.cos(camRoll)];
  camPos.set(p[0] * 0.6 + cu[0] * 2.5, p[1] * 0.6 + cu[1] * 2.5, -d + 5.6);
  camLook.set(p[0] * 0.75 + cu[0] * 1.2, p[1] * 0.75 + cu[1] * 1.2, -d - 14);
  camera.position.copy(camPos);
  camera.up.set(cu[0], cu[1], 0);
  camera.lookAt(camLook);
  camera.translateX(shake.x);
  camera.translateY(shake.y);
  camera.rotateZ(shake.roll);
  const fov = 70 + (speed - 16) * 0.45 + boost * 10;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }

  key.position.set(camPos.x + cu[0] * 14 - cu[1] * 4, camPos.y + cu[1] * 14 + cu[0] * 4, camPos.z + 6);
  key.target.position.set(p[0], p[1], -d - 6);
  sky.position.copy(camera.position);

  speedLines.update(dt, camera.position.z, speed, Math.min(0.5, Math.max(0, (speed - 20) / 40) + boost * 0.4));
  ui.boost.style.opacity = boost * 0.9;
}

function updateHud() {
  ui.score.textContent = Math.floor(score).toLocaleString();
  const m = multOf();
  ui.mult.textContent = `×${m}`;
  ui.mult.dataset.level = m;
  ui.dist.textContent = `${Math.floor(rider.d)} m`;
  ui.rings.textContent = runRings;
}

// ---------------------------------------------------------------- title screen: garage
function renderCards() {
  ui.cards.innerHTML = '';
  for (const b of BOARDS) {
    const open = isUnlocked(b, save);
    const el = document.createElement('button');
    el.className = 'card' + (b.id === save.board ? ' selected' : '') + (open ? '' : ' locked');
    el.style.setProperty('--c', '#' + b.color.toString(16).padStart(6, '0'));
    el.style.setProperty('--g', '#' + b.glow.toString(16).padStart(6, '0'));
    el.innerHTML = `<span class="deck"></span><span class="name">${b.name}</span><span class="perk">${open ? b.perk : '🔒 ' + unlockText(b)}</span>`;
    el.onclick = () => { if (open) { save.board = b.id; writeSave(); boardDef = setBoard(b.id); sound.start(); sound.click(); renderCards(); } };
    ui.cards.append(el);
  }
  $('bank').innerHTML = `<b>${save.rings}</b> rings collected · best <b>${save.best.toLocaleString()}</b>`;
}

function cycleBoard(dir) {
  const open = BOARDS.filter((b) => isUnlocked(b, save));
  const i = open.findIndex((b) => b.id === save.board);
  const next = open[(i + dir + open.length) % open.length];
  save.board = next.id;
  writeSave();
  boardDef = setBoard(next.id);
  renderCards();
}

$('play').onclick = () => startRun();
$('again').onclick = () => startRun();
$('garage').onclick = () => toTitle();
$('resume').onclick = () => { state = 'play'; show(null); sound.music(true); };
ui.mute.onclick = () => { sound.start(); ui.mute.textContent = sound.toggleMute() ? 'Sound off' : 'Sound on'; };
ui.mute.textContent = sound.muted ? 'Sound off' : 'Sound on';

// ---------------------------------------------------------------- main loop
newRun();
toTitle();
ui.loading.hidden = true;
const timer = new THREE.Timer();
let time = 0;

renderer.setAnimationLoop(() => {
  timer.update();
  const realDt = Math.min(timer.getDelta(), 1 / 20);
  time += realDt;
  let dt = realDt;
  if (hitstop > 0) { hitstop -= realDt; dt = 0; } // freeze-frame on impact (game-feel)

  if (state === 'play') {
    step(dt);
    updateHud();
  } else if (state === 'title') {
    // Idle cruise behind the title screen.
    rider.d += 9 * realDt;
    speed = 9;
  }
  if (state !== 'paused') {
    if (state === 'title') { rider.grounded = true; rider.p = pointOn(0, Math.sin(time * 0.7) * 1.5); }
    updateVisuals(state === 'play' ? dt : realDt, realDt, time);
    world.update(track, rider.d, time);
    particles.update(dt || realDt * 0.2);
  }
  shake.update(realDt);
  sound.setHum(speed, state === 'play', boost);
  composer.render();
});

// Expose a few things for debugging from the browser console.
window.gg = { get rider() { return rider; }, get track() { return track; }, scene, camera, hurt };
