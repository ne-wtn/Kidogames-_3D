// The giant bedroom: floor, walls, furniture, and ray-cast helpers for physics and sight.
//
// LESSON (collide against the real meshes): instead of hand-placing invisible boxes, the game
// casts rays at the actual furniture models. "What is under my feet?" is a ray pointing down,
// "is something over my head?" (hiding under the bed) is a ray pointing up, and "can that
// robot see me?" is a ray from its eye to my chest. That way the collision always matches what
// you see, including the gap under the bed.
import * as THREE from 'three';
import { ROOM, K, FURNITURE, TOYBOX, ANCHORS } from './levels.js';

function canvasTex(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

const floorTex = () => canvasTex(512, 512, (g, w, h) => {
  // Wooden floorboards.
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    const y = (r * h) / rows;
    let x = -((r * 97) % 200);
    while (x < w) {
      const len = 180 + ((x * 13 + r * 31) % 140);
      const tone = 120 + ((x + r * 53) % 30);
      g.fillStyle = `rgb(${tone + 40},${tone + 6},${tone - 40})`;
      g.fillRect(x, y, len, h / rows);
      g.strokeStyle = 'rgba(40,20,5,0.5)';
      g.lineWidth = 3;
      g.strokeRect(x, y, len, h / rows);
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = 'rgba(60,30,10,0.15)';
        g.beginPath();
        const yy = y + 6 + Math.random() * (h / rows - 12);
        g.moveTo(x + 4, yy); g.bezierCurveTo(x + len * 0.3, yy + 4, x + len * 0.6, yy - 4, x + len - 4, yy);
        g.stroke();
      }
      x += len;
    }
  }
}, [6, 4.5]);

const wallTex = () => canvasTex(256, 256, (g, w, h) => {
  // Starry wallpaper.
  g.fillStyle = '#3b4a8c';
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 16, h);
  g.fillStyle = '#ffe9a8';
  const star = (cx, cy, r) => {
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5 - Math.PI / 2, rr = k % 2 ? r * 0.45 : r;
      g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    g.fill();
  };
  star(60, 70, 14); star(190, 40, 9); star(140, 170, 16); star(40, 210, 8); star(220, 200, 11);
  g.beginPath(); g.arc(110, 90, 3, 0, 7); g.fill();
}, [6, 2.5]);

export class Room {
  constructor(scene, models) {
    this.scene = scene;
    this.solid = [];   // meshes you collide with and stand on
    this.sight = [];   // meshes that block line of sight (solid minus the flat rug)
    this.ray = new THREE.Raycaster();
    this.tmpA = new THREE.Vector3();
    this.tmpB = new THREE.Vector3();

    // Floor + walls.
    const W = ROOM.maxX - ROOM.minX, D = ROOM.maxZ - ROOM.minZ, H = ROOM.wallHeight;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: floorTex(), roughness: 0.75 }));
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex(), roughness: 0.95 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.6 });
    const walls = [
      { w: W, pos: [0, H / 2, ROOM.minZ], rot: 0 },
      { w: W, pos: [0, H / 2, ROOM.maxZ], rot: Math.PI },
      { w: D, pos: [ROOM.minX, H / 2, 0], rot: Math.PI / 2 },
      { w: D, pos: [ROOM.maxX, H / 2, 0], rot: -Math.PI / 2 },
    ];
    this.walls = [];
    for (const wd of walls) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(new THREE.PlaneGeometry(wd.w, H), wallMat.clone());
      m.receiveShadow = true;
      g.add(m);
      const base = new THREE.Mesh(new THREE.BoxGeometry(wd.w, 1.1, 0.3), baseMat);
      base.position.set(0, -H / 2 + 0.55, 0.15);
      g.add(base);
      g.position.set(...wd.pos);
      g.rotation.y = wd.rot;
      m.material.transparent = true;
      g.userData = { mat: m.material, base, normal: new THREE.Vector3(Math.sin(wd.rot), 0, Math.cos(wd.rot)) };
      scene.add(g);
      this.walls.push(g);
    }
    this.#window();

    // Furniture.
    for (const f of FURNITURE) {
      const obj = models[f.model].clone();
      obj.scale.setScalar(K);
      obj.rotation.y = f.rot;
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      obj.position.set(f.at[0], -box.min.y, f.at[1]);
      obj.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
      scene.add(obj);
      obj.updateMatrixWorld(true);
      this.solid.push(obj);
      if (f.model !== 'area-rug' && f.model !== 'exercise-book-stack') this.sight.push(obj);
      if (f.light) this.#lampLight(obj);
    }

    // The toybox: where toys go home.
    const tb = models['iron-banded-chest'].clone();
    tb.scale.setScalar(K);
    tb.rotation.y = TOYBOX.rot;
    tb.position.set(TOYBOX.at[0], 0, TOYBOX.at[1]);
    tb.traverse((n) => { if (n.isMesh) n.castShadow = n.receiveShadow = true; });
    scene.add(tb);
    tb.updateMatrixWorld(true);
    this.solid.push(tb);
    this.sight.push(tb);
    this.toybox = tb;

    // Anchors need the world matrices, so compute their heights last.
    this.anchors = ANCHORS.map(([x, z]) => new THREE.Vector3(x, this.groundAt(x, 60, z), z));
  }

  /** Walls between the camera and the room turn see-through (the camera may sit outside). */
  fadeWalls(cam) {
    for (const w of this.walls) {
      const { mat, base, normal } = w.userData;
      const outside = cam.clone().sub(w.position).dot(normal) < 0.5;
      const target = outside ? 0.1 : 1;
      mat.opacity += (target - mat.opacity) * 0.15;
      mat.depthWrite = mat.opacity > 0.9;
      base.visible = !outside;
    }
  }

  #window() {
    // A moonlit window on the back wall: a glowing pane with a frame.
    const g = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), new THREE.MeshBasicMaterial({ color: 0x9fc6ff }));
    pane.material.color.multiplyScalar(1.4);
    g.add(pane);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6 });
    for (const [w, h, x, y] of [[10.8, 0.6, 0, 4.1], [10.8, 0.6, 0, -4.1], [0.6, 8.8, 5.1, 0], [0.6, 8.8, -5.1, 0], [0.35, 8, 0, 0], [10, 0.35, 0, 0]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), frameMat);
      b.position.set(x, y, 0.1);
      g.add(b);
    }
    const moon = new THREE.Mesh(new THREE.CircleGeometry(1.1, 24), new THREE.MeshBasicMaterial({ color: 0xfffbe8 }));
    moon.material.color.multiplyScalar(2);
    moon.position.set(2.6, 2, 0.02);
    g.add(moon);
    g.position.set(-3, 13, ROOM.minZ + 0.05);
    this.scene.add(g);
  }

  #lampLight(obj) {
    const box = new THREE.Box3().setFromObject(obj);
    const light = new THREE.PointLight(0xffb36b, 60, 26, 1.6);
    light.position.set((box.min.x + box.max.x) / 2, box.max.y - 0.8, (box.min.z + box.max.z) / 2);
    this.scene.add(light);
  }

  #cast(ox, oy, oz, dx, dy, dz, far, list = this.solid) {
    this.ray.set(this.tmpA.set(ox, oy, oz), this.tmpB.set(dx, dy, dz).normalize());
    this.ray.far = far;
    return this.ray.intersectObjects(list, true)[0] ?? null;
  }

  /** Height of whatever is under (x, z), looking down from height y. The floor is 0. */
  groundAt(x, y, z) {
    const hit = this.#cast(x, y, z, 0, -1, 0, y + 0.01);
    return hit ? hit.point.y : 0;
  }

  /** Is there furniture within `range` metres above this point? (= hiding under it) */
  covered(x, y, z, range = 9) {
    return !!this.#cast(x, y + 1.0, z, 0, 1, 0, range);
  }

  /** Distance to the nearest solid thing from (x,y,z) along direction (dx, dz), up to `far`. */
  wallDist(x, y, z, dx, dz, far) {
    const hit = this.#cast(x, y, z, dx, 0, dz, far);
    return hit ? hit.distance : Infinity;
  }

  /** True if nothing blocks the straight line between two points. */
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    return !this.#cast(ax, ay, az, dx, dy, dz, d - 0.3, this.sight);
  }

  /** First solid hit along any ray (for aiming decoys and the camera). */
  castRay(origin, dir, far) {
    this.ray.set(origin, dir);
    this.ray.far = far;
    return this.ray.intersectObjects(this.solid, true)[0] ?? null;
  }
}
