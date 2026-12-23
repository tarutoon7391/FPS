// 描画の入口（docs/02_仕様書.md §6.5）。main.js が init() を1回、render(dt) を毎フレーム呼ぶ。
// state を読むだけで、書きかえない。
import cfg from '../../../shared/config.js';
import { SEV, WEAPON_ID } from '../../../shared/constants.js';
import { raycastWorld } from '../../../shared/collide.js';
import { getMap, DEFAULT_MAP_ID } from '../../../shared/maps/index.js';
import { state, bus } from '../state.js';
import { gfx, initScene, initSvgFallback, SVG_WANTED, FOV_BASE } from './scene.js';
import { input, initInput } from './input.js';
import { buildMapMesh } from './mapMesh.js';
import { initAvatars, updateAvatars, flashAvatar } from './avatars.js';
import { initViewmodel, updateViewmodel, vmFire, vmReloadStart, vmReloadEnd, vmReset, vmSetTeam } from './viewmodel.js';
import { initFx, updateFx, clearFx, addTracer, addSparks, addFlash, SPARK_WALL, SPARK_HIT } from './fx.js';
import { initAudio, sfx } from './audio.js';
import { teamColor } from './colors.js';

// ---- 見た目だけの数値
const ADS_ZOOM = 1.35;                 // ADS で寄る倍率
const ADS_LERP = 14, SPRINT_LERP = 6;
const SPRINT_FOV_MUL = 0.06;           // ダッシュ中に視野が少し広がる
const STEP_SNAP_MIN = 0.05;            // 地面の上でこれ以上いきなり高さが変わったら、段差としてならす
const STEP_OFF_MAX = 0.7;
const STEP_SMOOTH = 13;                // 段差のならしが戻る速さ（1/秒）
const TELEPORT_DIST = 1.5;             // これ以上いきなり動いたら（復活など）、ならさない
const DEAD_EYE = 0.4, DEAD_ROLL = 0.5; // 倒れている間の目の高さと傾き
const EYE_LERP = 10;
const ROLL_PER_SPEED = 0.0032, ROLL_LERP = 8;
const DIP_STIFF = 120, DIP_DAMP = 15, DIP_IMPULSE = 2.6;   // 着地の沈みこみ
const ORBIT_SPEED = 0.05, ORBIT_RX = 40, ORBIT_RZ = 31, ORBIT_Y = 17, ORBIT_FOV = 60;
const TRACER_MAX_LEN = 140;
const MUZZLE_HIP = [0.2, -0.17, 0.9];  // 自分の軌跡の出どころ（右・上・前）。腰だめ
const MUZZLE_ADS = [0, -0.1, 0.9];
const STEP_DISTANCE = 2.5;             // 足音の間隔（m）
const KILL_BURST = 16;

const pc = cfg.player;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

let mapGroup = null, mapId = null, map = null;
let orbitT = 0;
let adsF = 0, sprintF = 0;
let eyeH = pc.eyeHeight, roll = 0;
let dip = 0, dipV = 0;
let stepOff = 0, lastX = 0, lastY = 0, lastZ = 0, camValid = false, wasDead = true;
let stepDist = 0;

const mySlot = () => (state.you ? state.you.slot : -1);

function ensureMap() {
  const id = (state.match && state.match.mapId) || DEFAULT_MAP_ID;
  if (id === mapId) return;
  const m = getMap(id) || getMap(DEFAULT_MAP_ID);
  if (!m) return;
  if (mapGroup) { gfx.scene.remove(mapGroup); mapGroup.userData.dispose(); }
  map = m; mapId = id;
  mapGroup = buildMapMesh(m);
  gfx.scene.add(mapGroup);
}

// ---- カメラ
function orbitCamera(dt) {
  orbitT += dt;
  const a = orbitT * ORBIT_SPEED + 0.6, cam = gfx.camera;
  cam.position.set(Math.sin(a) * ORBIT_RX, ORBIT_Y, Math.cos(a) * ORBIT_RZ);
  cam.lookAt(0, 1, 0);
  if (cam.fov !== ORBIT_FOV) { cam.fov = ORBIT_FOV; cam.updateProjectionMatrix(); }
}

function gameCamera(dt) {
  const me = state.me, cam = gfx.camera;
  const x = Number.isFinite(me.rx) ? me.rx : me.x;
  const y = Number.isFinite(me.ry) ? me.ry : me.y;
  const z = Number.isFinite(me.rz) ? me.rz : me.z;

  // 段差を登るときにカクッとならないよう、いきなりの高さの変化をならす
  if (!camValid) { lastX = x; lastY = y; lastZ = z; stepOff = 0; camValid = true; }
  const dy = y - lastY;
  const jumped = Math.hypot(x - lastX, dy, z - lastZ) > TELEPORT_DIST;
  lastX = x; lastY = y; lastZ = z;
  if (jumped) { stepOff = 0; dip = 0; dipV = 0; }
  else if (me.onGround && !me.dead && Math.abs(dy) > STEP_SNAP_MIN) stepOff = clamp(stepOff - dy, -STEP_OFF_MAX, STEP_OFF_MAX);
  stepOff *= Math.exp(-STEP_SMOOTH * dt);

  // 着地の沈みこみ（バネ）
  let left = Math.min(dt, 0.05);
  while (left > 1e-6) {
    const h = Math.min(left, 1 / 120); left -= h;
    dipV += (-dip * DIP_STIFF - dipV * DIP_DAMP) * h;
    dip += dipV * h;
  }

  // 倒れている間は目を下げて傾ける
  if (wasDead && !me.dead) { eyeH = pc.eyeHeight; roll = 0; }
  wasDead = !!me.dead;
  eyeH += ((me.dead ? DEAD_EYE : pc.eyeHeight) - eyeH) * (1 - Math.exp(-EYE_LERP * dt));

  const yaw = input.yaw(), pitch = input.pitch();
  // 横に動くと少し傾く
  const lv = me.vx * Math.cos(yaw) - me.vz * Math.sin(yaw);
  const rollT = me.dead ? DEAD_ROLL : -lv * ROLL_PER_SPEED * (1 - adsF * 0.7);
  roll += (rollT - roll) * (1 - Math.exp(-ROLL_LERP * dt));

  cam.position.set(x, y + eyeH + stepOff + dip, z);
  cam.rotation.set(pitch, yaw, roll);

  adsF += ((me.ads && !me.dead ? 1 : 0) - adsF) * (1 - Math.exp(-ADS_LERP * dt));
  sprintF += ((me.sprinting && !me.dead ? 1 : 0) - sprintF) * (1 - Math.exp(-SPRINT_LERP * dt));
  const fov = lerp(FOV_BASE, FOV_BASE / ADS_ZOOM, adsF) * (1 + SPRINT_FOV_MUL * sprintF);
  if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }

  // 足音
  const sp = Math.hypot(me.vx, me.vz);
  if (me.onGround && !me.dead && sp > 1.5) {
    stepDist += sp * dt;
    if (stepDist >= STEP_DISTANCE) { stepDist = 0; sfx.step(); }
  }
}

// ---- 出来事
/** 自分が撃った: 軌跡はすぐ出す（当たりの印はサーバーの知らせを待つ。出すのは ui） */
function onOwnFire(e) {
  vmFire();
  sfx.shot();
  if (!gfx.ok || !map || !e.o || !e.d) return;
  const range = cfg.weapons[WEAPON_ID].range;
  const cam = gfx.camera;
  cam.updateMatrixWorld();
  const m = cam.matrixWorld.elements;      // 列0 = 右、列1 = 上、列2 = 後ろ
  const off = MUZZLE_HIP.map((v, i) => lerp(v, MUZZLE_ADS[i], adsF));
  const sx = cam.position.x + m[0] * off[0] + m[4] * off[1] - m[8] * off[2];
  const sy = cam.position.y + m[1] * off[0] + m[5] * off[1] - m[9] * off[2];
  const sz = cam.position.z + m[2] * off[0] + m[6] * off[1] - m[10] * off[2];
  const o = { x: e.o[0], y: e.o[1], z: e.o[2] };
  for (const dir of e.d) {
    const d = { x: dir[0], y: dir[1], z: dir[2] };
    const hit = raycastWorld(map.solids, o, d, range);
    const t = hit ? hit.t : Math.min(range, TRACER_MAX_LEN);
    const ex = o.x + d.x * t, ey = o.y + d.y * t, ez = o.z + d.z * t;
    addTracer(sx, sy, sz, ex, ey, ez);
    if (hit) addSparks(ex, ey, ez, 4, SPARK_WALL, 3.5, 0.25, undefined, hit.n);
  }
}

function onSim(e) {
  if (!e) return;
  switch (e.k) {
    case SEV.FIRE: onOwnFire(e); break;
    case SEV.RELOAD_START: vmReloadStart(); sfx.reloadStart(); break;
    case SEV.RELOAD_END: vmReloadEnd(); sfx.reloadEnd(); break;
    case SEV.JUMP: sfx.jump(); break;
    case SEV.LAND: {
      const li = clamp((e.speed || 0) / 15, 0, 1);
      if (li > 0.15) dipV -= DIP_IMPULSE * li;
      sfx.land(e.speed || 0);
      break;
    }
    default: break;
  }
}

/** ほかの人が撃った */
function onShot(e) {
  if (!e || !e.o || !e.h || e.by === mySlot()) return;
  const [ox, oy, oz] = e.o, [hx, hy, hz] = e.h;
  const dx = hx - ox, dy = hy - oy, dz = hz - oz, len = Math.hypot(dx, dy, dz) || 1;
  // 目の位置から少し前・少し下（銃のあたり）を出どころにする
  const k = Math.min(0.7, len * 0.5);
  const sx = ox + dx / len * k, sy = oy + dy / len * k - 0.14, sz = oz + dz / len * k;
  addTracer(sx, sy, sz, hx, hy, hz);
  addFlash(sx, sy, sz);
  addSparks(hx, hy, hz, 3, SPARK_WALL, 3, 0.22);
  if (gfx.ok) {
    const c = gfx.camera.position;
    sfx.shotFar(Math.hypot(ox - c.x, oy - c.y, oz - c.z));
  }
}

function onHit(e) {
  if (!e) return;
  const me = mySlot();
  if (e.to === me) sfx.hitTake();
  if (e.by === me) sfx.hitGive(!!e.head);
  const p = state.players.get(e.to);
  if (p) {
    flashAvatar(e.to);
    const y = p.y + (e.head ? cfg.hitbox.headCenterY : 1.0);
    addSparks(p.x, y, p.z, e.head ? 7 : 4, SPARK_HIT, 3.5, 0.25);
  }
}

function onKill(e) {
  if (!e) return;
  const me = mySlot();
  if (e.by === me && e.to !== me) sfx.kill();
  if (e.to === me) sfx.death();
  const p = state.players.get(e.to);
  if (p) addSparks(p.x, p.y + 1.0, p.z, KILL_BURST, teamColor(p.team), 5, 0.6, 0.13);
}

function onScreen() {
  clearFx();
  vmReset();
  camValid = false; stepOff = 0; dip = 0; dipV = 0; adsF = 0; sprintF = 0; wasDead = true; stepDist = 0;
}

function initWorld() {
  initAvatars(gfx);
  initViewmodel(gfx);
  initFx(gfx);
  ensureMap();

  bus.on('screen', onScreen);
  bus.on('sim', onSim);
  bus.on('shot', onShot);
  bus.on('hit', onHit);
  bus.on('kill', onKill);
  bus.on('spawn', (e) => {
    if (e && e.slot === mySlot()) { camValid = false; vmReset(); }
  });
}

export function init() {
  initInput();
  initAudio();
  initScene();
  if (gfx.ok) { initWorld(); return; }
  // WebGL が使えない: 確認用の ?svg なら簡易描画、そうでなければ画面に知らせる
  if (SVG_WANTED) {
    initSvgFallback().then((ok) => { if (ok) initWorld(); });
  } else {
    setTimeout(() => bus.emit('error', { code: 'NO_WEBGL', msg: 'このブラウザでは3Dを描けない（WebGL が使えない）' }), 500);
  }
}

export function render(dt) {
  input.update(dt);
  if (!gfx.ok) return;
  ensureMap();

  const inGame = state.screen === 'game' && !!state.me;
  if (inGame) gameCamera(dt); else orbitCamera(dt);

  updateAvatars(dt);
  updateFx(dt);
  const me = state.me;
  if (inGame && state.you) vmSetTeam(state.you.team);
  updateViewmodel(dt, {
    visible: inGame && !me.dead,
    adsF, sprintF,
    speed: inGame ? Math.hypot(me.vx, me.vz) : 0,
    onGround: inGame ? !!me.onGround : true,
    reloading: inGame ? me.reloadEndAt > 0 : false,
  });

  const r = gfx.renderer;
  r.clear();
  r.render(gfx.scene, gfx.camera);
  if (inGame && !me.dead) { r.clearDepth(); r.render(gfx.vmScene, gfx.vmCamera); }
}
