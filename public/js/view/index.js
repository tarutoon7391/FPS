// 描画の入口（docs/02_仕様書.md §6.5）。main.js が init() を1回、render(dt) を毎フレーム呼ぶ。
// state を読むだけで、書きかえない。
import * as THREE from 'three';
import cfg from '../../../shared/config.js';
import { SEV, FLAG, WEAPON_ID } from '../../../shared/constants.js';
import { raycastWorld } from '../../../shared/collide.js';
import { eyeHeightOf, crouchDrop } from '../../../shared/sim.js';
import { getMap, DEFAULT_MAP_ID } from '../../../shared/maps/index.js';
import { state, bus } from '../state.js';
import { gfx, initScene, initSvgFallback, SVG_WANTED, FOV_BASE } from './scene.js';
import { updateSky } from './sky.js';
import { input, initInput } from './input.js';
import { buildMapMesh } from './mapMesh.js';
import { setupSunShadow, stageStyleFromUrl } from './stage.js';
import { loadStage } from '../look.js';
import { initPost, beginPost, endPost, postStyleName } from './post.js';
import { initAvatars, updateAvatars, flashAvatar, getMuzzleWorld, kickAvatar } from './avatars.js';
import { initViewmodel, updateViewmodel, vmFire, vmReloadStart, vmReloadEnd, vmReset, vmSetTeam, vmSetLook, vmMuzzle, vmEjectPort } from './viewmodel.js';
import { initFx, updateFx, clearFx, addTracer, addSparks, addFlash, addLight, addImpact, addHitFx, addShell } from './fx.js';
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
const EYE_LERP = 10;                   // 倒れたときに目が下がる速さ（1/秒）
const EYE_LERP_ALIVE = 30;             // しゃがみ・立ちの目の高さを追う速さ（sim の duck はティックごとに動くので、少しだけならす）
const ROLL_PER_SPEED = 0.0032, ROLL_LERP = 8;
const DIP_STIFF = 120, DIP_DAMP = 15, DIP_IMPULSE = 2.6;   // 着地の沈みこみ
const ORBIT_SPEED = 0.05, ORBIT_RX = 40, ORBIT_RZ = 31, ORBIT_Y = 17, ORBIT_FOV = 60;
const TRACER_MAX_LEN = 140;
const MUZZLE_FALLBACK = [0.16, -0.16, 1.1];   // 銃がまだ無いときの、自分の弾の出どころ（右・上・前）
const OWN_LIGHT = 5;                   // 自分が撃ったときに、まわりを照らす光の強さ（控えめ）
// 撃ったときの画面の震え（見た目だけ。狙いは変えない。本物の反動は input.js にある）
const SHAKE_PITCH = 0.0042, SHAKE_YAW = 0.0022, SHAKE_ROLL = 0.0035;   // 1発あたり（rad。0.24度くらい）
const SHAKE_TIME = 0.04;               // 戻る速さ（秒）
const SHAKE_ADS_MUL = 0.45;            // ADS 中は弱く
const SHAKE_MAX = 2.2;                 // 連射で積もる上限（1発ぶんの何倍まで）
// 薬きょうの飛び方（カメラから見て 右・上・前、m/秒）
const SHELL_VEL = [2.3, 1.5, -0.3], SHELL_VEL_RAND = 0.6;
// ほかの人の弾: 当たった所が壁かどうかを調べるときの許す誤差（m）
const WALL_HIT_EPS = 0.3;
// 人に当たった印: サーバーの SHOT の終点を使う。これより的から離れていたら、的の体の位置に出す
const HIT_POS_MAX_DIST = 1.6, HIT_POS_MAX_AGE_MS = 400;
const BODY_HIT_Y = 1.0;                // 終点が分からないときの、体の当たりの高さ
const STEP_DISTANCE = 2.5;             // 足音の間隔（m）
const KILL_BURST = 16;

const pc = cfg.player;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

let mapGroup = null, mapId = null, map = null, stageName = null;
const URL_STAGE = stageStyleFromUrl();      // 自分の画面だけの上書き（?stage=名前）
let orbitT = 0;
let adsF = 0, sprintF = 0;
let eyeH = pc.eyeHeight, roll = 0;
let dip = 0, dipV = 0;
let stepOff = 0, lastX = 0, lastY = 0, lastZ = 0, camValid = false, wasDead = true;
let stepDist = 0;
let shP = 0, shY = 0, shR = 0;          // 画面の震え（rad）
const lastShot = new Map();             // 撃った人 → { x, y, z, at }（いちばん新しい弾の終点）
const _v = new THREE.Vector3();

const mySlot = () => (state.you ? state.you.slot : -1);

function ensureMap() {
  const id = (state.match && state.match.mapId) || DEFAULT_MAP_ID;
  // ステージの見た目: 部屋の設定（ホストが選ぶ）。部屋に入る前は、前に選んだもの
  const stage = URL_STAGE || (state.room && state.room.stage) || loadStage();
  if (id === mapId && stage === stageName) return;
  const m = getMap(id) || getMap(DEFAULT_MAP_ID);
  if (!m) return;
  if (mapGroup) { gfx.scene.remove(mapGroup); mapGroup.userData.dispose(); }
  map = m; mapId = id; stageName = stage;
  mapGroup = buildMapMesh(m, stage);
  gfx.scene.add(mapGroup);
  if (mapGroup.userData.shadows) setupSunShadow(gfx, m);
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
  // 生きている間は、しゃがみの度合いに合わせた目の高さ（弾の出どころと同じ）
  if (wasDead && !me.dead) { eyeH = eyeHeightOf(me, cfg); roll = 0; }
  wasDead = !!me.dead;
  if (me.dead) eyeH += (DEAD_EYE - eyeH) * (1 - Math.exp(-EYE_LERP * dt));
  else eyeH += (eyeHeightOf(me, cfg) - eyeH) * (1 - Math.exp(-EYE_LERP_ALIVE * dt));

  const yaw = input.yaw(), pitch = input.pitch();
  // 横に動くと少し傾く
  const lv = me.vx * Math.cos(yaw) - me.vz * Math.sin(yaw);
  const rollT = me.dead ? DEAD_ROLL : -lv * ROLL_PER_SPEED * (1 - adsF * 0.7);
  roll += (rollT - roll) * (1 - Math.exp(-ROLL_LERP * dt));

  // 撃ったときの震え（すぐ戻る）
  const sk = Math.exp(-dt / SHAKE_TIME);
  shP *= sk; shY *= sk; shR *= sk;

  cam.position.set(x, y + eyeH + stepOff + dip, z);
  cam.rotation.set(pitch + shP, yaw + shY, roll + shR);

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
/** カメラから見た (右, 上, 前) を世界の座標にして out へ */
function camToWorld(right, up, fwd, out) {
  const cam = gfx.camera, m = cam.matrixWorld.elements;      // 列0 = 右、列1 = 上、列2 = 後ろ
  return out.set(
    cam.position.x + m[0] * right + m[4] * up - m[8] * fwd,
    cam.position.y + m[1] * right + m[5] * up - m[9] * fwd,
    cam.position.z + m[2] * right + m[6] * up - m[10] * fwd,
  );
}

/** 銃のカメラ（視野がちがう）で見えている点を、世界のカメラで同じ画面の位置に見える点へ直す。out = (右, 上, 前) */
function vmToCam(out) {
  const k = Math.tan(gfx.camera.fov * Math.PI / 360) / Math.tan(gfx.vmCamera.fov * Math.PI / 360);
  return out.set(out.x * k, out.y * k, -out.z);
}

/** 自分が撃った: 光の筋・弾痕はすぐ出す（人に当たった印はサーバーの知らせを待つ） */
function onOwnFire(e) {
  vmFire();
  sfx.shot();
  if (!gfx.ok || !map || !e.o || !e.d) return;
  const range = cfg.weapons[WEAPON_ID].range;
  const cam = gfx.camera, me = state.me;
  cam.updateMatrixWorld();

  // 画面の震え（見た目だけ）
  const mul = lerp(1, SHAKE_ADS_MUL, adsF);
  shP = Math.min(SHAKE_PITCH * SHAKE_MAX, shP + SHAKE_PITCH * mul);
  shY = clamp(shY + (Math.random() * 2 - 1) * SHAKE_YAW * mul, -SHAKE_YAW * SHAKE_MAX, SHAKE_YAW * SHAKE_MAX);
  shR = clamp(shR + (Math.random() * 2 - 1) * SHAKE_ROLL * mul, -SHAKE_ROLL * SHAKE_MAX, SHAKE_ROLL * SHAKE_MAX);

  // 手元の銃口（画面で見えている位置）から出す
  if (vmMuzzle(_v)) vmToCam(_v); else _v.set(MUZZLE_FALLBACK[0], MUZZLE_FALLBACK[1], MUZZLE_FALLBACK[2]);
  camToWorld(_v.x, _v.y, _v.z, _v);
  const sx = _v.x, sy = _v.y, sz = _v.z;
  addLight(sx, sy, sz, OWN_LIGHT);

  const o = { x: e.o[0], y: e.o[1], z: e.o[2] };
  for (const dir of e.d) {
    const d = { x: dir[0], y: dir[1], z: dir[2] };
    const hit = raycastWorld(map.solids, o, d, range);
    const t = hit ? hit.t : Math.min(range, TRACER_MAX_LEN);
    const ex = o.x + d.x * t, ey = o.y + d.y * t, ez = o.z + d.z * t;
    addTracer(sx, sy, sz, ex, ey, ez);
    if (hit) addImpact(ex, ey, ez, hit.n);
  }

  // 薬きょう: 銃の右の排きょう口から、右上へ
  if (vmEjectPort(_v)) {
    vmToCam(_v);
    camToWorld(_v.x, _v.y, _v.z, _v);
    const px = _v.x, py = _v.y, pz = _v.z;
    const r = () => (Math.random() * 2 - 1) * SHELL_VEL_RAND;
    camToWorld(SHELL_VEL[0] + r(), SHELL_VEL[1] + r(), SHELL_VEL[2] + r(), _v);
    const c = cam.position;
    addShell(px, py, pz, _v.x - c.x + (me ? me.vx : 0), _v.y - c.y, _v.z - c.z + (me ? me.vz : 0), me ? me.y : 0);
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

/** だれかが撃った（サーバーの知らせ）。自分の弾は、終点を覚えるだけ（絵は onOwnFire がもう出している） */
function onShot(e) {
  if (!e || !e.o || !e.h) return;
  const [ox, oy, oz] = e.o, [hx, hy, hz] = e.h;
  let rec = lastShot.get(e.by);
  if (!rec) { rec = { x: 0, y: 0, z: 0, at: 0 }; lastShot.set(e.by, rec); }
  rec.x = hx; rec.y = hy; rec.z = hz; rec.at = performance.now();
  if (e.by === mySlot()) return;

  const dx = hx - ox, dy = hy - oy, dz = hz - oz, len = Math.hypot(dx, dy, dz) || 1;
  // 出どころ: その人の銃口。分からなければ、目の位置から少し前・少し下（銃のあたり）
  let sx, sy, sz;
  if (getMuzzleWorld(e.by, _v)) { sx = _v.x; sy = _v.y; sz = _v.z; }
  else {
    const k = Math.min(0.7, len * 0.5);
    sx = ox + dx / len * k; sy = oy + dy / len * k - 0.14; sz = oz + dz / len * k;
  }
  addTracer(sx, sy, sz, hx, hy, hz);
  addFlash(sx, sy, sz);
  kickAvatar(e.by);                 // 撃った人の銃を少し跳ねさせる
  // 終点が壁・床・箱なら、弾痕と砂ぼこりと火花（人に当たった弾は、面が見つからないので何も出さない）
  if (map) {
    const hit = raycastWorld(map.solids, { x: ox, y: oy, z: oz }, { x: dx / len, y: dy / len, z: dz / len }, len + WALL_HIT_EPS);
    if (hit && Math.abs(hit.t - len) <= WALL_HIT_EPS) addImpact(hx, hy, hz, hit.n);
  }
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
    // 印を出す場所: その弾の終点（サーバーが当たりを決めた場所）。遠すぎる・古すぎるなら、的の体の位置
    const rec = lastShot.get(e.by);
    let x = p.x, z = p.z;
    const drop = ((p.flags | 0) & FLAG.CROUCH) !== 0 ? crouchDrop(cfg) : 0;
    let y = p.y + (e.head ? cfg.hitbox.headCenterY - drop : BODY_HIT_Y - drop * 0.6);
    if (rec && performance.now() - rec.at < HIT_POS_MAX_AGE_MS && Math.hypot(rec.x - p.x, rec.z - p.z) < HIT_POS_MAX_DIST) {
      x = rec.x; y = rec.y; z = rec.z;
    }
    addHitFx(x, y, z, !!e.head);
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
  shP = 0; shY = 0; shR = 0; lastShot.clear();
}

function initWorld() {
  initAvatars(gfx);
  initViewmodel(gfx);
  initFx(gfx);
  // 画面全体の仕上げ（光のにじみ・色味 など）。使えない環境と ?post=off では、今までどおり画面へじかに描く
  const postName = postStyleName();
  if (postName) initPost(gfx, postName);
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
  updateSky(dt);
  const me = state.me;
  if (inGame && state.you) { vmSetLook(state.you.body, state.you.gun); vmSetTeam(state.you.team); }
  updateViewmodel(dt, {
    visible: inGame && !me.dead,
    adsF, sprintF,
    speed: inGame ? Math.hypot(me.vx, me.vz) : 0,
    onGround: inGame ? !!me.onGround : true,
    reloading: inGame ? me.reloadEndAt > 0 : false,
    duck: inGame ? (me.duck || 0) : 0,
  });

  const r = gfx.renderer;
  const finishing = beginPost(gfx);      // 仕上げを使うときは、いったん絵に描く
  r.clear();
  r.render(gfx.scene, gfx.camera);
  if (inGame && !me.dead) { r.clearDepth(); r.render(gfx.vmScene, gfx.vmCamera); }
  if (finishing) endPost(gfx, dt);
}
