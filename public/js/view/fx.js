// エフェクト（弾の軌跡・銃口の光・着弾の火花・倒れたときの破片）。数は上限つきで使い回す。
import * as THREE from 'three';

// ---- 見た目だけの数値
const TRACER_MAX = 28;
const TRACER_LIFE = 0.09;              // 軌跡が消えるまで（秒）
const TRACER_WIDTH = 0.028;
const TRACER_COLOR = 0xffe6a8;
const SPARK_MAX = 72;
const SPARK_SIZE = 0.055;
const SPARK_GRAVITY = 14;
const FLASH_MAX = 8;
const FLASH_LIFE = 0.06;
const FLASH_SIZE = 0.7;
const FLASH_COLOR = 0xffd27a;
export const SPARK_WALL = 0xffd98a;    // 壁に当たった
export const SPARK_HIT = 0xffffff;     // 人に当たった

let scene = null;
const tracers = [], sparks = [], flashes = [];
let tracerNext = 0, sparkNext = 0, flashNext = 0;
const sparkMats = new Map();           // 色 → マテリアル
const _target = new THREE.Vector3();

function sparkMat(color) {
  let m = sparkMats.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color }); sparkMats.set(color, m); }
  return m;
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function initFx(gfx) {
  scene = gfx.scene;
  const unit = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < TRACER_MAX; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: TRACER_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(unit, mat);
    mesh.visible = false; mesh.frustumCulled = false;
    scene.add(mesh);
    tracers.push({ mesh, mat, life: 0 });
  }
  for (let i = 0; i < SPARK_MAX; i++) {
    const mesh = new THREE.Mesh(unit, sparkMat(SPARK_WALL));
    mesh.visible = false;
    scene.add(mesh);
    sparks.push({ mesh, life: 0, total: 1, vx: 0, vy: 0, vz: 0, size: SPARK_SIZE });
  }
  const glow = makeGlowTexture();
  for (let i = 0; i < FLASH_MAX; i++) {
    const mat = new THREE.SpriteMaterial({
      map: glow, color: FLASH_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    scene.add(sprite);
    flashes.push({ sprite, mat, life: 0 });
  }
}

/** 弾の軌跡（a から b へ） */
export function addTracer(ax, ay, az, bx, by, bz, color = TRACER_COLOR) {
  if (!scene) return;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0.05)) return;
  const t = tracers[tracerNext]; tracerNext = (tracerNext + 1) % TRACER_MAX;
  t.life = TRACER_LIFE;
  t.mat.color.setHex(color);
  t.mat.opacity = 0.9;
  t.mesh.position.set(ax + dx / 2, ay + dy / 2, az + dz / 2);
  _target.set(bx, by, bz);
  t.mesh.lookAt(_target);
  t.mesh.scale.set(TRACER_WIDTH, TRACER_WIDTH, len);
  t.mesh.visible = true;
}

/** 火花・破片。n 個を (x, y, z) から散らす。nrm があればその向きへ寄せる */
export function addSparks(x, y, z, n, color = SPARK_WALL, speed = 4, life = 0.3, size = SPARK_SIZE, nrm = null) {
  if (!scene) return;
  for (let i = 0; i < n; i++) {
    const s = sparks[sparkNext]; sparkNext = (sparkNext + 1) % SPARK_MAX;
    let vx = Math.random() * 2 - 1, vy = Math.random() * 2 - 0.4, vz = Math.random() * 2 - 1;
    if (nrm) { vx += nrm[0] * 1.2; vy += nrm[1] * 1.2; vz += nrm[2] * 1.2; }
    const l = Math.hypot(vx, vy, vz) || 1, sp = speed * (0.4 + Math.random() * 0.8);
    s.vx = vx / l * sp; s.vy = vy / l * sp; s.vz = vz / l * sp;
    s.life = s.total = life * (0.6 + Math.random() * 0.6);
    s.size = size;
    s.mesh.material = sparkMat(color);
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    s.mesh.scale.setScalar(size);
    s.mesh.visible = true;
  }
}

/** 銃口の光（ほかの人が撃ったとき） */
export function addFlash(x, y, z, size = FLASH_SIZE) {
  if (!scene) return;
  const f = flashes[flashNext]; flashNext = (flashNext + 1) % FLASH_MAX;
  f.life = FLASH_LIFE;
  f.mat.opacity = 0.95;
  f.sprite.position.set(x, y, z);
  f.sprite.scale.set(size, size, 1);
  f.sprite.visible = true;
}

export function clearFx() {
  for (const t of tracers) { t.life = 0; t.mesh.visible = false; }
  for (const s of sparks) { s.life = 0; s.mesh.visible = false; }
  for (const f of flashes) { f.life = 0; f.sprite.visible = false; }
}

export function updateFx(dt) {
  for (const t of tracers) {
    if (t.life <= 0) continue;
    t.life -= dt;
    if (t.life <= 0) { t.mesh.visible = false; continue; }
    t.mat.opacity = 0.9 * (t.life / TRACER_LIFE);
  }
  for (const s of sparks) {
    if (s.life <= 0) continue;
    s.life -= dt;
    if (s.life <= 0) { s.mesh.visible = false; continue; }
    s.vy -= SPARK_GRAVITY * dt;
    const p = s.mesh.position;
    p.x += s.vx * dt; p.y += s.vy * dt; p.z += s.vz * dt;
    if (p.y < 0.02) { p.y = 0.02; s.vy = -s.vy * 0.3; s.vx *= 0.6; s.vz *= 0.6; }
    s.mesh.scale.setScalar(Math.max(0.001, s.size * (s.life / s.total)));
  }
  for (const f of flashes) {
    if (f.life <= 0) continue;
    f.life -= dt;
    if (f.life <= 0) { f.sprite.visible = false; continue; }
    f.mat.opacity = 0.95 * (f.life / FLASH_LIFE);
  }
}
