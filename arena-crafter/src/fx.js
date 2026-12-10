// Particles and speed lines.
//
// LESSON (pooling): creating and deleting objects every frame makes the garbage collector
// stutter. Both systems here allocate a fixed pool once and recycle slots, writing straight
// into typed arrays that the GPU reads.
import * as THREE from 'three';

export class Particles {
  constructor(scene, max = 700, additive = true) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);  // seconds left; 0 = free slot
    this.span = new Float32Array(max);  // starting life, for fading
    this.drag = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    this.next = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -100; // park unused particles out of sight
    this.fade = additive;          // additive particles fade by going dark
    this.gain = additive ? 2 : 1;  // ...and are boosted so bloom catches them
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.35, vertexColors: true, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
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
      this.base.set([this.tmp.r * this.gain, this.tmp.g * this.gain, this.tmp.b * this.gain], i * 3);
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
      if (!this.fade) this.vel[i * 3 + 1] -= 12 * dt; // confetti falls
      for (let c = 0; c < 3; c++) {
        this.vel[i * 3 + c] *= f;
        this.pos[i * 3 + c] += this.vel[i * 3 + c] * dt;
        this.col[i * 3 + c] = this.base[i * 3 + c] * (this.fade ? k : 1);
        if (!this.fade && k <= 0) this.pos[i * 3 + 1] = -100; // confetti: hide when done
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

