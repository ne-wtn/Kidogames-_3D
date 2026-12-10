// Turns track segments into three.js meshes, and keeps scenery floating around the course.
//
// LESSON (surface frames): every segment gets four "surface frame" groups, each rotated
// around Z by that surface's roll angle. Inside a frame, the surface is always the floor:
// x = across it, y = up from it, z = along the course. So placing an obstacle on the
// ceiling is written exactly like placing it on the floor. three.js does the rotating.
import * as THREE from 'three';
import { HALF, SLAB_HALF, rollOf } from './frame.js';
import { SEG } from './track.js';

const AHEAD = 280;  // metres of course kept built in front of the rider
const BEHIND = 30;  // ...and behind (so it does not vanish while still on screen)

// Platform tints: each surface has its own colour so you always know where you are.
const TINTS = [0xf0c77e, 0x7fd6a8, 0xb594ec, 0x7fbdf0]; // sand, mint, lilac, sky

// ---------- textures drawn with the 2D canvas (no image files) ----------
function stoneTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e6e0';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const v = 200 + Math.random() * 55;
    g.fillStyle = `rgba(${v},${v},${v - 8},0.5)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 5, 2 + Math.random() * 5);
  }
  // Big tile joints.
  g.strokeStyle = 'rgba(120,110,100,0.45)';
  g.lineWidth = 3;
  for (const p of [0, 128, 256]) {
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
  }
  // Faint dashed lane guides between the three lanes (u = +/-1.3 m on an 8 m slab).
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  g.lineWidth = 4;
  g.setLineDash([22, 26]);
  for (const u of [-1.3, 1.3]) {
    const x = ((u + SLAB_HALF) / (SLAB_HALF * 2)) * 256;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function chevronTexture(color) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = color;
  g.lineWidth = 16;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const y of [40, 96]) {
    g.beginPath(); g.moveTo(20, y + 18); g.lineTo(64, y - 18); g.lineTo(108, y + 18); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Scales a model so it is `h` metres tall, and returns the scale used. */
function fitHeight(obj, h) {
  const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
  const k = h / size.y;
  obj.scale.setScalar(k);
  return k;
}

/** A glowing material: bright colours above 1.0 are what the bloom pass picks up. */
export function glow(hex, boost = 2) {
  const m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
  m.color.multiplyScalar(boost);
  return m;
}

export class World {
  constructor(scene, models) {
    this.scene = scene;
    this.models = models;
    this.built = new Map(); // segment index -> group

    const stone = stoneTexture();
    stone.repeat.set(1, SEG / (SLAB_HALF * 2));
    this.slabGeo = new THREE.BoxGeometry(SLAB_HALF * 2, 0.6, SEG);
    this.slabMats = TINTS.map((t) => new THREE.MeshStandardMaterial({ color: t, map: stone, roughness: 0.85 }));
    this.edgeGeo = new THREE.BoxGeometry(0.16, 0.14, SEG);
    this.edgeMat = glow(0x7df9ff, 1.3);
    this.warnTex = chevronTexture('#ff3355');
    this.warnMat = new THREE.MeshBasicMaterial({ map: this.warnTex, transparent: true, toneMapped: false, depthWrite: false });
    this.warnMat.color.setScalar(2.2);
    this.warnGeo = new THREE.PlaneGeometry(SLAB_HALF * 2 - 0.4, 6).rotateX(-Math.PI / 2);
    this.padTex = chevronTexture('#3dff9a');
    this.padMat = new THREE.MeshBasicMaterial({ map: this.padTex, transparent: true, toneMapped: false, depthWrite: false });
    this.padMat.color.setScalar(2);
    this.padGeo = new THREE.PlaneGeometry(2.4, 4).rotateX(-Math.PI / 2);
    this.padBaseMat = new THREE.MeshBasicMaterial({ color: 0x0b5a3a, transparent: true, opacity: 0.7, depthWrite: false });

    this.ringGeo = new THREE.TorusGeometry(0.85, 0.11, 10, 36); // sits 1.1 m up: clears the platform
    this.ringMat = new THREE.MeshStandardMaterial({ color: 0xffc93c, emissive: 0xffa000, emissiveIntensity: 1.6, metalness: 0.5, roughness: 0.3 });
    this.airRingGeo = new THREE.TorusGeometry(1.85, 0.2, 12, 48);
    this.airRingMat = glow(0xff5cf0, 2.2);

    this.barrierMat = new THREE.MeshStandardMaterial({ color: 0xb9a990, map: stone, roughness: 0.9 });
    this.barrierGlow = glow(0xff3355, 2.4);

    this.scenery = [];
    this.#buildScenery();
  }

  /** Drop everything (new run). */
  reset() {
    for (const g of this.built.values()) this.scene.remove(g);
    this.built.clear();
  }

  /** Build segments ahead of distance d and remove the ones far behind. */
  update(track, d, time) {
    const first = Math.max(0, Math.floor((d - BEHIND) / SEG));
    const last = Math.floor((d + AHEAD) / SEG);
    for (const [i, g] of this.built) {
      if (i < first) { this.scene.remove(g); this.built.delete(i); }
    }
    for (let i = first; i <= last; i++) {
      if (!this.built.has(i)) {
        const g = this.#buildSegment(track.get(i));
        this.built.set(i, g);
        this.scene.add(g);
      }
    }
    // Animate: spin rings and rocks, scroll the chevrons, pulse warnings.
    this.padTex.offset.y = (time * 1.6) % 1;
    this.warnMat.opacity = 0.55 + 0.45 * Math.sin(time * 10);
    for (const g of this.built.values()) {
      for (const r of g.userData.spinners) r.rotation.z += 0.02;
      for (const f of g.userData.floaters) { f.rotation.x += 0.01; f.rotation.y += 0.013; }
    }
    this.#updateScenery(d);
  }

  #buildSegment(seg) {
    const root = new THREE.Group();
    root.userData = { spinners: [], floaters: [] };
    const zMid = -(seg.d0 + SEG / 2);
    const frames = [0, 1, 2, 3].map((s) => {
      const f = new THREE.Group();
      f.rotation.z = rollOf(s);
      root.add(f);
      return f;
    });
    // Inside a frame, the surface top is at y = -HALF.
    const Y = -HALF;

    for (let s = 0; s < 4; s++) {
      if (!seg.present[s]) continue;
      const f = frames[s];
      const slab = new THREE.Mesh(this.slabGeo, this.slabMats[s]);
      slab.position.set(0, Y - 0.3, zMid);
      slab.receiveShadow = true;
      f.add(slab);
      for (const x of [-SLAB_HALF, SLAB_HALF]) {
        const edge = new THREE.Mesh(this.edgeGeo, this.edgeMat);
        edge.position.set(x, Y, zMid);
        f.add(edge);
      }
      // A chunk of floating rock under the platform, so it reads as a sky ruin.
      if (this.models['rock-outcrop']) {
        const rock = this.models['rock-outcrop'].clone();
        rock.rotation.z = Math.PI;
        rock.rotation.y = (seg.i * 1.7 + s) % 6;
        rock.scale.set(2.6, 1.3 + ((seg.i + s) % 3) * 0.4, 3.2);
        rock.position.set(((seg.i + s) % 2 ? 1 : -1) * 1.2, Y - 0.5, zMid + ((seg.i * 7 + s * 3) % 10) - 5);
        f.add(rock);
      }
      if (seg.warn[s]) {
        const w = new THREE.Mesh(this.warnGeo, this.warnMat);
        w.position.set(0, Y + 0.03, -(seg.d0 + SEG - 3.2));
        w.renderOrder = 2;
        f.add(w);
      }
    }

    for (const o of seg.obstacles) {
      const mesh = o.kind === 'barrier' ? this.#barrier() : this.#obstacleMesh(o, seg.i);
      mesh.position.set(o.u, Y, -o.d);
      frames[o.s].add(mesh);
      o.mesh = mesh;
      o.broken = false;
    }
    for (const p of seg.pads) {
      const base = new THREE.Mesh(this.padGeo, this.padBaseMat);
      base.position.set(p.u, Y + 0.02, -(p.d + 2));
      const arrows = new THREE.Mesh(this.padGeo, this.padMat);
      arrows.position.set(p.u, Y + 0.04, -(p.d + 2));
      arrows.renderOrder = 3;
      frames[p.s].add(base, arrows);
      p.used = false;
    }
    for (const r of seg.rings) {
      const m = new THREE.Mesh(r.air ? this.airRingGeo : this.ringGeo, r.air ? this.airRingMat : this.ringMat);
      m.position.set(r.x, r.y, -r.d);
      root.add(m);
      root.userData.spinners.push(m);
      r.mesh = m;
      r.taken = false;
    }
    for (const fl of seg.floaters) {
      const name = seg.i % 2 ? 'obsidian-fang-rock' : 'rock-outcrop';
      const m = this.models[name].clone();
      fitHeight(m, fl.r * 2.1);
      // Centre the model on its position (models stand on y = 0).
      const holder = new THREE.Group();
      m.position.y = -fl.r;
      holder.add(m);
      holder.position.set(fl.x, fl.y, -fl.d);
      root.add(holder);
      root.userData.floaters.push(holder);
      fl.mesh = holder;
      fl.broken = false;
    }
    // Ruins standing just outside the tube's open corners, every other segment.
    if (seg.i % 2 === 0) {
      const ruinNames = ['broken-cathedral-column', 'broken-stone-column'];
      const s = seg.i % 4;
      const name = ruinNames[(seg.i / 2) % ruinNames.length];
      const ruin = this.models[name].clone();
      fitHeight(ruin, 3.2);
      ruin.position.set((seg.i % 3 ? 1 : -1) * (SLAB_HALF + 3.2), Y - 0.8, zMid);
      ruin.rotation.y = seg.i;
      frames[s].add(ruin);
      const ledge = new THREE.Mesh(this.slabGeo, this.slabMats[s]);
      ledge.scale.set(0.45, 1, 0.22);
      ledge.position.set(ruin.position.x, Y - 1.1, zMid);
      frames[s].add(ledge);
    }
    return root;
  }

  #obstacleMesh(o, i) {
    const pickName = { column: 'broken-stone-column', spire: 'rock-spire', crystal: 'lair-crystal-column' }[o.kind];
    const m = this.models[pickName].clone();
    fitHeight(m, o.h);
    m.rotation.y = (o.d * 1.3 + i) % (Math.PI * 2);
    // A red danger ring at the base makes every obstacle readable at speed.
    const g = new THREE.Group();
    g.add(m);
    const base = new THREE.Mesh(new THREE.RingGeometry(o.hw * 0.9, o.hw * 1.05, 24).rotateX(-Math.PI / 2), this.barrierGlow);
    base.position.y = 0.05;
    g.add(base);
    return g;
  }

  #barrier() {
    const g = new THREE.Group();
    const w = SLAB_HALF * 2;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.9, 1.2), this.barrierMat);
    wall.position.y = 0.95;
    g.add(wall);
    // Broken battlements on top.
    for (let k = 0; k < 6; k++) {
      const h = 0.4 + ((k * 37) % 7) / 10;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w / 6 - 0.15, h, 1.2), this.barrierMat);
      b.position.set(-w / 2 + (k + 0.5) * (w / 6), 1.9 + h / 2, 0);
      g.add(b);
    }
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.22, 1.22), this.barrierGlow);
    band.position.y = 1.1;
    g.add(band);
    return g;
  }

  // ---------- scenery: clouds, floating islands, far crystals ----------
  #buildScenery() {
    const rand = (a, b) => a + Math.random() * (b - a);
    for (let k = 0; k < 46; k++) {
      let obj;
      const kind = k % 3;
      if (kind === 0) {
        obj = this.models['towering-cloud'].clone();
        obj.scale.setScalar(rand(0.7, 1.8));
        obj.traverse((n) => { if (n.isMesh) n.castShadow = n.receiveShadow = false; });
      } else {
        obj = new THREE.Group();
        const rock = this.models['rock-outcrop'].clone();
        rock.scale.set(rand(3, 6), rand(2, 4), rand(3, 6));
        rock.rotation.z = Math.PI; // pointy underside
        obj.add(rock);
        const top = this.models[kind === 1 ? 'ruined-gable-end' : 'lair-crystal-column'].clone();
        top.scale.setScalar(kind === 1 ? rand(1, 1.8) : rand(2, 4));
        obj.add(top);
      }
      this.#placeScenery(obj, -rand(-40, 320));
      this.scene.add(obj);
      this.scenery.push(obj);
    }
  }

  #placeScenery(obj, z) {
    const a = Math.random() * Math.PI * 2;
    const r = 32 + Math.random() * 70;
    obj.position.set(Math.cos(a) * r, Math.sin(a) * r, z);
    obj.rotation.y = Math.random() * 6;
    obj.userData.bob = Math.random() * 6;
  }

  #updateScenery(d) {
    for (const o of this.scenery) {
      if (o.position.z > -d + 40) this.#placeScenery(o, -d - 300 - Math.random() * 40);
    }
  }
}
