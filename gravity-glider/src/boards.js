// Hover-boards: what you unlock, and the mesh for each one (built in code, no model file).
//
// LESSON (progression): unlocks are earned with things you collect across ALL runs (rings)
// or a best score, saved in localStorage. Stat differences are kept small on purpose, so a
// new board feels a bit better without making the early boards useless.
import * as THREE from 'three';

export const BOARDS = [
  { id: 'breeze', name: 'Breeze', color: 0x3ec5ff, glow: 0x7df9ff, unlock: null,
    stats: { steer: 11, gravity: 55, sideHop: 12, shields: 3 }, perk: 'Starter board' },
  { id: 'comet', name: 'Comet', color: 0xff7a2f, glow: 0xffc14d, unlock: { rings: 40 },
    stats: { steer: 12.5, gravity: 55, sideHop: 12, shields: 3 }, perk: 'Quicker steering' },
  { id: 'glitch', name: 'Glitch', color: 0x2bd96b, glow: 0xb6ff3b, unlock: { rings: 120 },
    stats: { steer: 12, gravity: 64, sideHop: 13, shields: 3 }, perk: 'Faster flips' },
  { id: 'nova', name: 'Nova', color: 0x9a5cff, glow: 0xff6bf0, unlock: { best: 6000 },
    stats: { steer: 12, gravity: 60, sideHop: 12.5, shields: 4 }, perk: 'Extra shield' },
  { id: 'flare', name: 'Solar Flare', color: 0xffc400, glow: 0xffffff, unlock: { rings: 350 },
    stats: { steer: 13, gravity: 64, sideHop: 13, shields: 4 }, perk: 'Best at everything' },
];

export function isUnlocked(board, save) {
  if (!board.unlock) return true;
  if (board.unlock.rings) return save.rings >= board.unlock.rings;
  if (board.unlock.best) return save.best >= board.unlock.best;
  return false;
}

export function unlockText(board) {
  if (!board.unlock) return '';
  if (board.unlock.rings) return `${board.unlock.rings} rings`;
  return `Score ${board.unlock.best}`;
}

/** Builds a board: rounded deck, glowing underside, two little thrusters. Points along -Z. */
export function makeBoard(def) {
  const g = new THREE.Group();

  // Deck: a rounded rectangle extruded to a thin slab.
  const w = 0.3, l = 0.68, r = 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -l);
  shape.lineTo(w - r, -l);
  shape.quadraticCurveTo(w, -l, w, -l + r);
  shape.lineTo(w, l - r);
  shape.quadraticCurveTo(w, l, w - r, l);
  shape.lineTo(-w + r, l);
  shape.quadraticCurveTo(-w, l, -w, l - r);
  shape.lineTo(-w, -l + r);
  shape.quadraticCurveTo(-w, -l, -w + r, -l);
  const deckGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 });
  deckGeo.rotateX(Math.PI / 2); // lie flat: shape's y becomes z
  const deck = new THREE.Mesh(deckGeo, new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.35, metalness: 0.4 }));
  deck.position.y = 0.2;
  deck.castShadow = true;
  g.add(deck);

  // Glow strip under the deck: this is what the bloom pass makes shine.
  const glowMat = new THREE.MeshBasicMaterial({ color: def.glow, toneMapped: false });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 1.5, 0.03, l * 1.8), glowMat);
  strip.position.y = 0.1;
  g.add(strip);

  // Two thruster pods at the back.
  const podGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.22, 12);
  podGeo.rotateX(Math.PI / 2);
  const podMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, metalness: 0.7, roughness: 0.3 });
  for (const x of [-0.14, 0.14]) {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(x, 0.12, l - 0.05);
    g.add(pod);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.3, 10), glowMat);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(x, 0.12, l + 0.2);
    flame.name = 'flame';
    g.add(flame);
  }
  g.userData.glowMat = glowMat;
  return g;
}
