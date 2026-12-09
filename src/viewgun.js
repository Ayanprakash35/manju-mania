// The gun you hold in the courtyard fight, with your hand and hoodie sleeve: chunky boxes like the rest of the game,
// each face shaded by hand (light from the top left) over a tiny pixel texture, so it reads through the retro filter
// without needing scene lights. Barrel along -z, origin at the top of the grip.
import * as THREE from 'three';

const texCache = {};
function pixTex(kind) {
  if (texCache[kind]) return texCache[kind];
  const S = 16, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const r = (n = 1) => Math.random() * n;
  const px = (x, y, v) => { g.fillStyle = `rgba(${v},${v},${v},1)`; g.fillRect(x, y, 1, 1); };
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
  if (kind === 'steel') { for (let i = 0; i < 40; i++) px(r(S) | 0, r(S) | 0, 205 + r(50) | 0); for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(255,255,255,1)'; g.fillRect(r(S) | 0, r(S) | 0, 3, 1); } }
  if (kind === 'serr') { for (let x = 0; x < S; x += 3) { g.fillStyle = '#9a9a9a'; g.fillRect(x, 0, 1, S); } }
  if (kind === 'wood') { for (let y = 0; y < S; y++) { const v = 200 + r(55) | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, S, 1); } for (let y = 1; y < S; y += 3) for (let x = (y % 2); x < S; x += 2) px(x, y, 150); }
  if (kind === 'skin') { for (let i = 0; i < 30; i++) px(r(S) | 0, r(S) | 0, 225 + r(30) | 0); }
  if (kind === 'cloth') { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if ((x + y) % 2 === 0) px(x, y, 222 + r(20) | 0); }
  if (kind === 'rib') { for (let x = 0; x < S; x += 2) { g.fillStyle = '#b8b8b8'; g.fillRect(x, 0, 1, S); } }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  return (texCache[kind] = t);
}
// faces: +x (far side), -x (near side, toward the view), +y top, -y bottom, +z back (toward you), -z front
const SHADE = [0.62, 0.92, 1.18, 0.42, 0.8, 0.7];
function box(parent, w, h, d, hex, kind, x, y, z, rx = 0, ry = 0, rz = 0) {
  const base = new THREE.Color(hex);
  const mats = SHADE.map((k) => new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(k), map: pixTex(kind), fog: false }));
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.userData.noRetro = true; m.userData.shade = mats.map((mm) => mm.color.clone());
  parent.add(m); return m;
}

export function makeViewGun() {
  const g = new THREE.Group();
  const STEEL = 0x5a606a, DARK = 0x3a3d44, WOOD = 0x8a5532, SKIN = 0xb87a55, SLEEVE = 0x4a5366;
  // slide, with rear serrations, ejection port, sights, hammer
  box(g, 0.05, 0.05, 0.27, STEEL, 'steel', 0, 0.03, -0.06);
  box(g, 0.051, 0.04, 0.06, STEEL, 'serr', 0, 0.03, 0.045);
  box(g, 0.012, 0.016, 0.05, 0x101114, 'steel', 0.02, 0.046, -0.07);          // ejection port (far side)
  box(g, 0.01, 0.014, 0.012, 0xd8d4c8, 'steel', 0, 0.062, -0.185);             // front sight (a white dot)
  box(g, 0.03, 0.014, 0.012, DARK, 'steel', 0, 0.062, 0.06);                   // rear sight
  box(g, 0.018, 0.022, 0.02, DARK, 'steel', 0, 0.045, 0.085, -0.5);            // hammer
  box(g, 0.022, 0.022, 0.02, 0x0b0c0e, 'steel', 0, 0.03, -0.199);              // muzzle bore
  // frame, trigger guard, trigger
  box(g, 0.044, 0.03, 0.2, DARK, 'steel', 0, -0.006, -0.04);
  box(g, 0.04, 0.008, 0.07, DARK, 'steel', 0, -0.058, -0.03);                  // guard bottom
  box(g, 0.04, 0.05, 0.008, DARK, 'steel', 0, -0.036, -0.066);                 // guard front
  box(g, 0.01, 0.026, 0.008, 0x111215, 'steel', 0, -0.034, -0.012, 0.25);      // trigger
  // grip: steel frame with wooden panels, magazine base
  box(g, 0.042, 0.13, 0.058, DARK, 'steel', 0, -0.075, 0.05, -0.28);
  box(g, 0.048, 0.105, 0.046, WOOD, 'wood', 0, -0.08, 0.052, -0.28);
  box(g, 0.046, 0.012, 0.064, 0x16171a, 'steel', 0, -0.142, 0.072, -0.28);
  // your hand round the grip: palm and fingers on the front, thumb along the near side, index finger by the trigger
  box(g, 0.062, 0.085, 0.05, SKIN, 'skin', 0.008, -0.088, 0.078, -0.28);       // palm (back of the grip)
  for (let i = 0; i < 3; i++) box(g, 0.056, 0.022, 0.026, SKIN, 'skin', 0.004, -0.06 - i * 0.026, 0.012 + i * 0.008, -0.28);
  box(g, 0.02, 0.02, 0.07, SKIN, 'skin', -0.03, -0.02, 0.03, 0.1);             // thumb
  box(g, 0.018, 0.018, 0.05, SKIN, 'skin', -0.026, -0.034, -0.035);            // index finger, off the trigger
  // wrist, cuff, sleeve running off the bottom right of the screen
  box(g, 0.058, 0.06, 0.06, SKIN, 'skin', 0.012, -0.14, 0.12, -0.6);
  box(g, 0.082, 0.082, 0.05, 0x2d333f, 'rib', 0.016, -0.17, 0.155, -0.6);
  box(g, 0.095, 0.095, 0.3, SLEEVE, 'cloth', 0.03, -0.24, 0.29, -0.6, 0.12);
  g.traverse((m) => { if (m.isMesh) m.frustumCulled = false; });
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -0.22); g.add(muzzle);
  return { group: g, muzzle };
}
// darken / brighten the whole thing (1 = as authored)
export function lightViewGun(group, k) {
  group.traverse((m) => { if (m.isMesh && m.userData.shade) m.material.forEach((mm, i) => mm.color.copy(m.userData.shade[i]).multiplyScalar(k)); });
}
