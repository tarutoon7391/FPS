// エフェクト（弾の光の筋・銃口の光・着弾の火花と弾痕と砂ぼこり・人に当たった印・薬きょう・倒れたときの破片）。
// 数は上限つきで使い回す（毎フレーム new しない）。光は短く控えめに（まぶしくて敵が見えなくならないように）。
import * as THREE from 'three';
import { fxTextures } from './fxTextures.js';

// ---- 見た目だけの数値
// 弾の光の筋
const TRACER_MAX = 28;
const TRACER_SPEED = 320;              // 筋の先頭が進む速さ（m/秒）
const TRACER_LEN = 7;                  // 筋の長さ（m）
const TRACER_LEAD = 2.5;               // 撃った瞬間に、もうここまで進んでいることにする（m）
const TRACER_MIN_LIFE = 0.05;          // 近い的でも、これだけの間は見せる（秒）
const TRACER_WIDTH = 0.08;             // 筋の太さ（m。芯はこの 1/5 くらい）
const TRACER_WIDTH_PER_M = 0.006;      // 遠い筋が細くなりすぎないよう、カメラからの距離で太らせる量
const TRACER_COLOR = 0xffd27a;
const TRACER_OPACITY = 0.9;
// 火花・破片
const SPARK_MAX = 96;
const SPARK_SIZE = 0.045;
const SPARK_STRETCH = 0.05;            // 速いほど、進む向きへ伸ばす（速さ×これ）
const SPARK_GRAVITY = 14;
export const SPARK_WALL = 0xffc870;    // 壁に当たった
export const SPARK_HIT = 0xffffff;     // 人に当たった
// 銃口の光（ほかの人が撃ったとき）
const FLASH_MAX = 8;
const FLASH_LIFE = 0.05;               // 3フレームくらいで消える
const FLASH_SIZE = 0.55;
const FLASH_COLOR = 0xffd9a0;
const FLASH_GLOW_MUL = 1.7;            // 星形のまわりの、ぼけた光の大きさ
const LIGHT_MAX = 3;                   // まわりを照らす光の数（シェーダーに効くので少なく）
const LIGHT_COLOR = 0xffc27a;
const LIGHT_INTENSITY = 9, LIGHT_DISTANCE = 6, LIGHT_LIFE = 0.06;
// 当たった所
const DECAL_MAX = 48;
const DECAL_SIZE = [0.11, 0.17];       // 弾痕の大きさ（m。この間でばらつく）
const DECAL_LIFE = 13, DECAL_FADE = 3; // 消えるまでの秒と、そのうち薄れていく秒
const DECAL_LIFT = 0.012;              // 面から浮かせる量（ちらつき防止）
const DUST_MAX = 20;
const DUST_LIFE = 0.55;
const DUST_SIZE = [0.14, 0.62];        // 砂ぼこりの大きさ（出はじめ → 消えるとき）
const DUST_COLOR = 0xb9b2a4, DUST_OPACITY = 0.7;
const DUST_SPEED = 0.7;
const IMPACT_SPARKS = 5;
const IMPACT_GLOW = 0.22, IMPACT_GLOW_LIFE = 0.04;
// 人に当たった印
const HITFX_BODY = { sparks: 5, color: 0xff6a3c, puff: 0xc8261c, puffSize: [0.14, 0.42], star: 0 };
const HITFX_HEAD = { sparks: 10, color: 0xffe14a, puff: 0xd8281e, puffSize: [0.2, 0.7], star: 0.5 };
const HITFX_STAR_COLOR = 0xfff0b0, HITFX_STAR_LIFE = 0.09;
const HITFX_PUFF_OPACITY = 0.9;
// 薬きょう
const SHELL_MAX = 14;
const SHELL_SIZE = [0.009, 0.009, 0.026];
const SHELL_COLOR = 0xc9a24a;
const SHELL_LIFE = 1.3, SHELL_GRAVITY = 15, SHELL_BOUNCE = 0.35;

let scene = null, camera = null, tx = null;
let plain = false;                     // ?svg の簡易描画（絵つきの板が色の四角になってしまうので、光と煙は出さない）
const tracers = [], sparks = [], flashes = [], lights = [], decals = [], dusts = [], shells = [];
let tracerNext = 0, sparkNext = 0, flashNext = 0, lightNext = 0, decalNext = 0, dustNext = 0, shellNext = 0;
const sparkMats = new Map();           // 色 → マテリアル
const _v = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

function sparkMat(color) {
  let m = sparkMats.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color, fog: false }); sparkMats.set(color, m); }
  return m;
}

/** 筋の形: 2枚の板を十字に組む。長さは z（-0.5 = うしろ、+0.5 = 先頭）、絵の横（u）を長さに合わせる */
function makeStreakGeometry() {
  const g = new THREE.BufferGeometry();
  const pos = [], uv = [], idx = [];
  const quad = (ax, ay) => {
    const b = pos.length / 3;
    pos.push(-ax * 0.5, -ay * 0.5, -0.5, ax * 0.5, ay * 0.5, -0.5, ax * 0.5, ay * 0.5, 0.5, -ax * 0.5, -ay * 0.5, 0.5);
    uv.push(0, 0, 0, 1, 1, 1, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad(1, 0); quad(0, 1);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function initFx(gfx) {
  scene = gfx.scene; camera = gfx.camera;
  plain = !!gfx.svg;
  tx = fxTextures();
  const unit = new THREE.BoxGeometry(1, 1, 1);

  const streakGeo = makeStreakGeometry();
  for (let i = 0; i < TRACER_MAX; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tx.streak, color: TRACER_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const mesh = new THREE.Mesh(streakGeo, mat);
    mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4;
    scene.add(mesh);
    tracers.push({ mesh, mat, on: false, t: 0, len: 0, ax: 0, ay: 0, az: 0, dx: 0, dy: 0, dz: 0 });
  }

  for (let i = 0; i < SPARK_MAX; i++) {
    const mesh = new THREE.Mesh(unit, sparkMat(SPARK_WALL));
    mesh.visible = false;
    scene.add(mesh);
    sparks.push({ mesh, life: 0, total: 1, vx: 0, vy: 0, vz: 0, size: SPARK_SIZE });
  }

  // 銃口の光: 星形（毎回ちがう形・向き）と、そのまわりのぼけた光
  for (let i = 0; i < FLASH_MAX; i++) {
    const starMat = new THREE.SpriteMaterial({
      map: tx.stars[0], color: FLASH_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const glowMat = new THREE.SpriteMaterial({
      map: tx.glow, color: FLASH_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const star = new THREE.Sprite(starMat), glow = new THREE.Sprite(glowMat);
    star.visible = false; glow.visible = false; star.renderOrder = 5; glow.renderOrder = 5;
    scene.add(star, glow);
    flashes.push({ star, glow, starMat, glowMat, life: 0, total: FLASH_LIFE, peak: 1 });
  }
  // まわりを一瞬照らす光。数が変わるとシェーダーが作り直しになるので、最初から置いて強さだけ変える
  for (let i = 0; i < LIGHT_MAX; i++) {
    const l = new THREE.PointLight(LIGHT_COLOR, 0, LIGHT_DISTANCE, 2);
    scene.add(l);
    lights.push({ l, life: 0, peak: LIGHT_INTENSITY });
  }

  // 弾痕
  const plane = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < DECAL_MAX; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tx.holes[i % tx.holes.length], transparent: true, opacity: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(plane, mat);
    mesh.visible = false; mesh.renderOrder = 1;
    scene.add(mesh);
    decals.push({ mesh, mat, life: 0 });
  }

  // 砂ぼこり・人に当たったときの煙
  for (let i = 0; i < DUST_MAX; i++) {
    const mat = new THREE.SpriteMaterial({ map: tx.smoke, color: DUST_COLOR, transparent: true, opacity: 0, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false; sprite.renderOrder = 3;
    scene.add(sprite);
    dusts.push({ sprite, mat, life: 0, total: DUST_LIFE, vx: 0, vy: 0, vz: 0, s0: DUST_SIZE[0], s1: DUST_SIZE[1], peak: DUST_OPACITY });
  }

  // 薬きょう
  const shellGeo = new THREE.BoxGeometry(SHELL_SIZE[0], SHELL_SIZE[1], SHELL_SIZE[2]);
  const shellMat = new THREE.MeshLambertMaterial({ color: SHELL_COLOR, emissive: 0x3a2c0c });
  for (let i = 0; i < SHELL_MAX; i++) {
    const mesh = new THREE.Mesh(shellGeo, shellMat);
    mesh.visible = false;
    scene.add(mesh);
    shells.push({ mesh, life: 0, vx: 0, vy: 0, vz: 0, floor: 0, sx: 0, sy: 0, sz: 0, bounced: false });
  }
}

/** 弾の光の筋（a から b へ飛んでいく） */
export function addTracer(ax, ay, az, bx, by, bz, color = TRACER_COLOR) {
  if (!scene) return;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 0.3)) return;
  const t = tracers[tracerNext]; tracerNext = (tracerNext + 1) % TRACER_MAX;
  t.on = true; t.t = 0; t.len = len;
  t.ax = ax; t.ay = ay; t.az = az;
  t.dx = dx / len; t.dy = dy / len; t.dz = dz / len;
  t.mat.color.setHex(color);
  // 向きは変わらないので、ここで1回だけ決める（+z を進む向きへ）
  t.mesh.position.set(ax, ay, az);
  _v.set(bx, by, bz);
  t.mesh.lookAt(_v);
  placeTracer(t);
}

function placeTracer(t) {
  const head = Math.min(t.len, TRACER_LEAD + TRACER_SPEED * t.t);
  let tail = Math.max(0, TRACER_LEAD + TRACER_SPEED * t.t - TRACER_LEN);
  let fade = 1;
  if (tail >= t.len) {
    // 飛びきった。近い的のときは、最後の形のまま少しだけ残して薄れさせる
    if (t.t >= TRACER_MIN_LIFE) { t.on = false; t.mesh.visible = false; return; }
    tail = Math.max(0, t.len - TRACER_LEN);
    fade = 1 - t.t / TRACER_MIN_LIFE;
  }
  const seg = Math.max(0.05, head - tail), mid = (head + tail) / 2;
  const px = t.ax + t.dx * mid, py = t.ay + t.dy * mid, pz = t.az + t.dz * mid;
  let w = TRACER_WIDTH;
  if (camera) {
    const c = camera.position;
    w = Math.max(w, Math.hypot(px - c.x, py - c.y, pz - c.z) * TRACER_WIDTH_PER_M);
  }
  t.mesh.position.set(px, py, pz);
  t.mesh.scale.set(w, w, seg);
  t.mat.opacity = TRACER_OPACITY * fade;
  t.mesh.visible = true;
}

/** 火花・破片。n 個を (x, y, z) から散らす。nrm があればその向きへ寄せる */
export function addSparks(x, y, z, n, color = SPARK_WALL, speed = 4, life = 0.3, size = SPARK_SIZE, nrm = null) {
  if (!scene) return;
  for (let i = 0; i < n; i++) {
    const s = sparks[sparkNext]; sparkNext = (sparkNext + 1) % SPARK_MAX;
    let vx = Math.random() * 2 - 1, vy = Math.random() * 2 - 0.4, vz = Math.random() * 2 - 1;
    if (nrm) { vx += nrm[0] * 1.4; vy += nrm[1] * 1.4; vz += nrm[2] * 1.4; }
    const l = Math.hypot(vx, vy, vz) || 1, sp = speed * (0.4 + Math.random() * 0.8);
    s.vx = vx / l * sp; s.vy = vy / l * sp; s.vz = vz / l * sp;
    s.life = s.total = life * (0.6 + Math.random() * 0.6);
    s.size = size;
    s.mesh.material = sparkMat(color);
    s.mesh.position.set(x, y, z);
    s.mesh.scale.setScalar(size);
    s.mesh.visible = true;
  }
}

/** まわりを一瞬照らす光 */
export function addLight(x, y, z, intensity = LIGHT_INTENSITY) {
  if (!scene) return;
  const o = lights[lightNext]; lightNext = (lightNext + 1) % LIGHT_MAX;
  o.life = LIGHT_LIFE; o.peak = intensity;
  o.l.position.set(x, y, z);
  o.l.intensity = intensity;
}

function addStar(x, y, z, size, color, life, glowMul) {
  if (plain) return;
  const f = flashes[flashNext]; flashNext = (flashNext + 1) % FLASH_MAX;
  f.life = f.total = life; f.peak = 0.95;
  f.starMat.map = pick(tx.stars);
  f.starMat.rotation = Math.random() * Math.PI * 2;
  f.starMat.color.setHex(color); f.glowMat.color.setHex(color);
  f.starMat.opacity = 0.95; f.glowMat.opacity = 0.5;
  const s = size * rand(0.8, 1.2);
  f.star.position.set(x, y, z); f.glow.position.set(x, y, z);
  f.star.scale.set(s, s, 1); f.glow.scale.set(s * glowMul, s * glowMul, 1);
  f.star.visible = true; f.glow.visible = glowMul > 0;
}

/** 銃口の光（ほかの人が撃ったとき）。星形の光と、まわりを照らす光 */
export function addFlash(x, y, z, size = FLASH_SIZE) {
  if (!scene) return;
  addStar(x, y, z, size, FLASH_COLOR, FLASH_LIFE, FLASH_GLOW_MUL);
  addLight(x, y, z);
}

function addPuff(x, y, z, color, s0, s1, life, opacity, vx, vy, vz) {
  if (plain) return;
  const d = dusts[dustNext]; dustNext = (dustNext + 1) % DUST_MAX;
  d.life = d.total = life; d.s0 = s0; d.s1 = s1; d.peak = opacity;
  d.vx = vx; d.vy = vy; d.vz = vz;
  d.mat.color.setHex(color); d.mat.opacity = opacity;
  d.mat.rotation = Math.random() * Math.PI * 2;
  d.sprite.position.set(x, y, z);
  d.sprite.scale.set(s0, s0, 1);
  d.sprite.visible = true;
}

/** 壁・床・箱に当たった所: 弾痕、砂ぼこり、面の向きへ飛ぶ火花。nrm = [x, y, z]（面の向き） */
export function addImpact(x, y, z, nrm) {
  if (!scene) return;
  const n = nrm || [0, 1, 0];
  // 弾痕（面に貼る）
  const d = decals[decalNext]; decalNext = (decalNext + 1) % DECAL_MAX;
  d.life = DECAL_LIFE;
  d.mat.opacity = 1;
  const px = x + n[0] * DECAL_LIFT, py = y + n[1] * DECAL_LIFT, pz = z + n[2] * DECAL_LIFT;
  d.mesh.position.set(px, py, pz);
  if (Math.abs(n[1]) > 0.99) d.mesh.rotation.set(n[1] > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0);
  else { _v.set(px + n[0], py + n[1], pz + n[2]); d.mesh.lookAt(_v); }
  d.mesh.rotateZ(Math.random() * Math.PI * 2);
  const s = rand(DECAL_SIZE[0], DECAL_SIZE[1]);
  d.mesh.scale.set(s, s, 1);
  d.mesh.visible = true;
  // 砂ぼこりと火花と、当たった瞬間の小さな光
  const ox = x + n[0] * 0.05, oy = y + n[1] * 0.05, oz = z + n[2] * 0.05;
  addPuff(ox, oy, oz, DUST_COLOR, DUST_SIZE[0], DUST_SIZE[1], DUST_LIFE, DUST_OPACITY,
    n[0] * DUST_SPEED, n[1] * DUST_SPEED + 0.25, n[2] * DUST_SPEED);
  addSparks(ox, oy, oz, IMPACT_SPARKS, SPARK_WALL, 3.8, 0.24, SPARK_SIZE, n);
  addStar(ox, oy, oz, IMPACT_GLOW, FLASH_COLOR, IMPACT_GLOW_LIFE, 0);
}

/** 人に当たった印。体と頭で見分けがつくようにする（頭は大きく、黄色い光つき） */
export function addHitFx(x, y, z, head) {
  if (!scene) return;
  const k = head ? HITFX_HEAD : HITFX_BODY;
  addSparks(x, y, z, k.sparks, k.color, head ? 4.5 : 3.2, head ? 0.32 : 0.22, head ? SPARK_SIZE * 1.25 : SPARK_SIZE);
  addPuff(x, y, z, k.puff, k.puffSize[0], k.puffSize[1], head ? 0.45 : 0.3, HITFX_PUFF_OPACITY, 0, 0.5, 0);
  if (k.star > 0) addStar(x, y, z, k.star, HITFX_STAR_COLOR, HITFX_STAR_LIFE, 1.3);
}

/** 薬きょう。(x, y, z) から速さ (vx, vy, vz) で飛ばす。floorY = 落ちて跳ねる高さ */
export function addShell(x, y, z, vx, vy, vz, floorY = 0) {
  if (!scene) return;
  const s = shells[shellNext]; shellNext = (shellNext + 1) % SHELL_MAX;
  s.life = SHELL_LIFE; s.vx = vx; s.vy = vy; s.vz = vz; s.floor = floorY; s.bounced = false;
  s.sx = rand(-18, 18); s.sy = rand(-18, 18); s.sz = rand(-10, 10);
  s.mesh.position.set(x, y, z);
  s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  s.mesh.scale.setScalar(1);
  s.mesh.visible = true;
}

export function clearFx() {
  for (const t of tracers) { t.on = false; t.mesh.visible = false; }
  for (const s of sparks) { s.life = 0; s.mesh.visible = false; }
  for (const f of flashes) { f.life = 0; f.star.visible = false; f.glow.visible = false; }
  for (const o of lights) { o.life = 0; o.l.intensity = 0; }
  for (const d of decals) { d.life = 0; d.mesh.visible = false; }
  for (const d of dusts) { d.life = 0; d.sprite.visible = false; }
  for (const s of shells) { s.life = 0; s.mesh.visible = false; }
}

export function updateFx(dt) {
  for (const t of tracers) {
    if (!t.on) continue;
    t.t += dt;
    placeTracer(t);
  }
  for (const s of sparks) {
    if (s.life <= 0) continue;
    s.life -= dt;
    if (s.life <= 0) { s.mesh.visible = false; continue; }
    s.vy -= SPARK_GRAVITY * dt;
    const p = s.mesh.position;
    p.x += s.vx * dt; p.y += s.vy * dt; p.z += s.vz * dt;
    if (p.y < 0.02) { p.y = 0.02; s.vy = -s.vy * 0.3; s.vx *= 0.6; s.vz *= 0.6; }
    // 進む向きへ伸ばす（光の粒が流れて見える）
    const sp = Math.hypot(s.vx, s.vy, s.vz), k = Math.max(0.001, s.size * (s.life / s.total));
    _v.set(p.x + s.vx, p.y + s.vy, p.z + s.vz);
    s.mesh.lookAt(_v);
    s.mesh.scale.set(k * 0.6, k * 0.6, k + sp * SPARK_STRETCH * (s.life / s.total));
  }
  for (const f of flashes) {
    if (f.life <= 0) continue;
    f.life -= dt;
    if (f.life <= 0) { f.star.visible = false; f.glow.visible = false; continue; }
    const a = f.life / f.total;
    f.starMat.opacity = f.peak * a; f.glowMat.opacity = 0.5 * a;
  }
  for (const o of lights) {
    if (o.life <= 0) continue;
    o.life -= dt;
    o.l.intensity = o.life > 0 ? o.peak * (o.life / LIGHT_LIFE) : 0;
  }
  for (const d of decals) {
    if (d.life <= 0) continue;
    d.life -= dt;
    if (d.life <= 0) { d.mesh.visible = false; continue; }
    d.mat.opacity = Math.min(1, d.life / DECAL_FADE);
  }
  for (const d of dusts) {
    if (d.life <= 0) continue;
    d.life -= dt;
    if (d.life <= 0) { d.sprite.visible = false; continue; }
    const a = d.life / d.total, s = d.s0 + (d.s1 - d.s0) * (1 - a);
    const p = d.sprite.position;
    p.x += d.vx * dt; p.y += d.vy * dt; p.z += d.vz * dt;
    d.vx *= 1 - Math.min(1, 4 * dt); d.vz *= 1 - Math.min(1, 4 * dt);
    d.sprite.scale.set(s, s, 1);
    d.mat.opacity = d.peak * a;
  }
  for (const s of shells) {
    if (s.life <= 0) continue;
    s.life -= dt;
    if (s.life <= 0) { s.mesh.visible = false; continue; }
    s.vy -= SHELL_GRAVITY * dt;
    const p = s.mesh.position, r = s.mesh.rotation;
    p.x += s.vx * dt; p.y += s.vy * dt; p.z += s.vz * dt;
    if (p.y < s.floor + 0.01) {
      p.y = s.floor + 0.01;
      if (!s.bounced && s.vy < -1) { s.vy = -s.vy * SHELL_BOUNCE; s.vx *= 0.5; s.vz *= 0.5; s.bounced = true; s.sx *= 0.4; s.sy *= 0.4; s.sz *= 0.4; }
      else { s.vy = 0; s.vx *= 0.8; s.vz *= 0.8; s.sx = 0; s.sy = 0; s.sz = 0; }
    }
    r.x += s.sx * dt; r.y += s.sy * dt; r.z += s.sz * dt;
    if (s.life < 0.25) s.mesh.scale.setScalar(Math.max(0.01, s.life / 0.25));
  }
}
