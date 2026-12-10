// Particles and speed lines.
//
// LESSON (pooling): creating and deleting objects every frame makes the garbage collector
// stutter. Both systems here allocate a fixed pool once and recycle slots, writing straight
// into typed arrays that the GPU reads.
import * as THREE from 'three';

export class Particles {
  constructor(scene, max = 700) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);  // seconds left; 0 = free slot
    this.span = new Float32Array(max);  // starting life, for fading
    this.drag = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.35, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.tmp = new THREE.Color();
  }

  /** Spray `n` particles from (x,y,z). `spread` is the speed in m/s. */
  burst(x, y, z, n, color, spread = 6, life = 0.7, drag = 2.5, push = [0, 0, 0]) {
    this.tmp.set(color);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      this.pos.set([x, y, z], i * 3);
      // Random direction on a sphere.
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const sp = spread * (0.4 + Math.random() * 0.6);
      this.vel.set([s * Math.cos(a) * sp + push[0], s * Math.sin(a) * sp + push[1], u * sp + push[2]], i * 3);
      this.base.set([this.tmp.r * 2, this.tmp.g * 2, this.tmp.b * 2], i * 3);
      this.life[i] = this.span[i] = life * (0.6 + Math.random() * 0.4);
      this.drag[i] = drag;
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.span[i]);
      const f = Math.exp(-this.drag[i] * dt);
      for (let c = 0; c < 3; c++) {
        this.vel[i * 3 + c] *= f;
        this.pos[i * 3 + c] += this.vel[i * 3 + c] * dt;
        this.col[i * 3 + c] = this.base[i * 3 + c] * k; // additive: fading to black = fading out
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

/** Thin white streaks that rush past the camera: the cheapest way to sell speed. */
export class SpeedLines {
  constructor(scene, count = 90) {
    this.count = count;
    this.pos = new Float32Array(count * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    scene.add(this.lines);
    this.ready = false;
  }

  #spawn(i, z) {
    const a = Math.random() * Math.PI * 2;
    const r = 2 + Math.random() * 9;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    this.pos.set([x, y, z, x, y, z + 2.5], i * 6);
  }

  update(dt, camZ, speed, strength) {
    if (!this.ready) {
      for (let i = 0; i < this.count; i++) this.#spawn(i, camZ - Math.random() * 90);
      this.ready = true;
    }
    const len = 1 + speed * 0.09;
    for (let i = 0; i < this.count; i++) {
      let z = this.pos[i * 6 + 2] + speed * 0.6 * dt; // lines drift toward the camera too
      if (z > camZ + 2) { this.#spawn(i, camZ - 70 - Math.random() * 30); continue; }
      this.pos[i * 6 + 2] = z;
      this.pos[i * 6 + 5] = z + len;
    }
    this.mat.opacity = strength;
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
