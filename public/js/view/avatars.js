// ほかの人のアバター（箱・円柱・球を組んだ人の形。両手でライフルを構える）。state.players を読んで動かす。
// 関節は毎フレーム計算で決める: 腰の位置 → 胴 → 肩 → 銃 → 手、の順に場所を出し、
// ひじ・ひざは「付け根と先」から2本の骨の曲がりを解く（だから手は銃から離れず、腰を落とすとひざが曲がる）。
import * as THREE from 'three';
import cfg from '../../../shared/config.js';
import { FLAG, LOOK_DEFAULT } from '../../../shared/constants.js';
import { crouchDrop } from '../../../shared/sim.js';
import { state } from '../state.js';
import { teamColor, teamCss } from './colors.js';
import { bodyStyleFromUrl, soldierParts, soldierMaterials, setSoldierTeam, gearMaterial, makeBlobShadow, BODY_STYLES } from './soldier.js';
import { buildRifle, rifleMaterials, rifleKindFromUrl, RIFLE_KINDS, MAG_POS, MAG_ROT_X, MUZZLE_Z, BARREL_Y } from './rifle.js';

// ---- 見た目だけの数値（大きさは当たりの形 §1.7 に合わせてある。向きは前が -z、右が +x）
const HEAD_R = cfg.hitbox.headRadius;
const HEAD_Y = cfg.hitbox.headCenterY;          // 立っているときの頭の中心の高さ
const DROP = crouchDrop(cfg);                   // しゃがみきると、頭がこれだけ下がる
// 胴（腰を原点にした位置）
const NECK_Y = 0.50;                            // 腰 → 首の付け根
const HEAD_UP = 0.16;                           // 首の付け根 → 頭の中心
const SHOULDER_X = 0.225, SHOULDER_Y = 0.41;
const HIP_X = 0.10, HIP_DROP = 0.10;            // 腰 → 脚の付け根
const PELVIS_DROP = 0.07;
// 腕と脚
const UPPER_ARM = 0.30, FORE_ARM = 0.29, ARM_W = 0.085, FORE_W = 0.07;
const THIGH = 0.39, SHIN = 0.39, THIGH_W = 0.135, SHIN_W = 0.105;
const ANKLE_Y = 0.09, KNEE_MIN_Y = 0.07;
const FOOT = [0.105, 0.08, 0.25], FOOT_FWD = 0.055;
const HAND = [0.07, 0.085, 0.09];
// 色
const SKIN_COLOR = 0xe8c6a2, VISOR_COLOR = 0x14171c, GEAR_COLOR = 0x2c3038, PACK_COLOR = 0x3a3f49;
const PANTS_COLOR = 0x6c727c, SHIN_COLOR = 0x4b505a, BOOT_COLOR = 0x1c1f24, GLOVE_COLOR = 0x23262c;
const GUN_BODY = 0x262a31, GUN_DARK = 0x14171b, GUN_ACCENT = 0x565d69;
// 銃（ストックの後ろ端が原点。前は -z）
const GUN_PARTS = [
  // [幅, 高さ, 奥行き, x, y, z, 色]
  [0.045, 0.085, 0.20, 0, -0.025, -0.10, GUN_BODY],     // ストック
  [0.055, 0.095, 0.27, 0, -0.01, -0.325, GUN_BODY],     // 機関部
  [0.042, 0.11, 0.05, 0, -0.105, -0.245, GUN_DARK],     // グリップ
  [0.038, 0.15, 0.065, 0, -0.125, -0.385, GUN_ACCENT],  // マガジン
  [0.052, 0.06, 0.24, 0, 0.0, -0.575, GUN_ACCENT],      // ハンドガード
  [0.024, 0.024, 0.15, 0, 0.008, -0.765, GUN_DARK],     // 銃身
  [0.034, 0.034, 0.045, 0, 0.008, -0.86, GUN_DARK],     // 銃口
  [0.034, 0.04, 0.10, 0, 0.058, -0.36, GUN_DARK],       // 照準器
  [0.012, 0.038, 0.012, 0, 0.045, -0.67, GUN_DARK],     // 前の照準
];
// 銃の上の大事な場所（箱の銃）。muzzle = 銃口、grip = 右手が握る所、fore = 左手が支える所、mag = リロードで左手が行く所
const BOX_GUN_PTS = { muzzle: [0, 0.008, -0.885], grip: [0, -0.10, -0.245], fore: [0, -0.045, -0.49], mag: [0, -0.21, -0.385] };
// リアル寄りの銃（rifle.js）: 手元の銃と同じ形を、この倍率で持たせる。ストックの後ろはしを原点に合わせる
const REAL_GUN_SCALE = 0.82, REAL_GUN_BACK = 0.405;
const rg = (x, y, z) => [x * REAL_GUN_SCALE, y * REAL_GUN_SCALE, (z - REAL_GUN_BACK) * REAL_GUN_SCALE];
const REAL_GUN_PTS = { muzzle: rg(0, BARREL_Y, MUZZLE_Z), grip: rg(0, -0.09, 0.12), fore: rg(0, -0.032, -0.20), mag: rg(0, -0.19, -0.055) };
const SHADOW_Y = 0.015;                         // 足もとの影を置く高さ（床すれすれ）
// 構え
const LEAN_STAND = 0.10, LEAN_CROUCH = 0.24, LEAN_SPRINT = 0.24;   // 前かがみ（rad）
const BLADE = -0.42;                            // 体を斜めに向ける（右肩を引く）
const TORSO_PITCH = 0.18, HEAD_PITCH = 0.7;     // 上下の向きのうち、胴と頭が受け持つ割合
const POCKET = [-0.07, -0.03, -0.08];           // 右肩から見た、ストックを当てる所
const ADS_FROM_HEAD = [0.085, -0.10, 0.045];    // ADS のとき、頭の中心から見たストックの位置（頬づけ）
const ADS_HEAD_TILT = 0.13;
const SPRINT_GUN_POS = [0.17, 0.17, -0.10];     // ダッシュ中の銃（腰を原点に、胴の向きで）
const SPRINT_GUN_YAW = 0.95, SPRINT_GUN_PITCH = 0.45;
const RELOAD_ROLL = 0.45, RELOAD_PITCH = 0.28;
const KICK_BACK = 0.035, KICK_PITCH = 0.05, KICK_DECAY = 14;       // 撃ったときの跳ね
// 足の置き場（足首。体の軸が原点）
const STANCE_L = [-0.12, ANKLE_Y, -0.13], STANCE_R = [0.13, ANKLE_Y, 0.12];
const KNEEL_L = [-0.13, ANKLE_Y, -0.25], KNEEL_R = [0.13, ANKLE_Y + 0.045, 0.33];
const WALK_SIDE = 0.105;
const STEP_WALK = 0.27, STEP_SPRINT = 0.40, STEP_CROUCH = 0.15;    // 歩幅の半分（m）
const LIFT_WALK = 0.10, LIFT_SPRINT = 0.19, LIFT_CROUCH = 0.06;
const STRIDE_WALK = 2.3, STRIDE_SPRINT = 3.1, STRIDE_CROUCH = 1.3; // 1周期で進む距離（m）
const WALK_BOB = 0.022;
const AIR_TUCK = 0.16;
const KNEEL_TOE = -0.95;                        // ひざをついた足の、つま先立ちの角度
// 動きの速さ
const VEL_LERP = 12, STATE_LERP = 12, MOVE_FULL = 0.55;            // MOVE_FULL: 歩く速さのこの割合で「歩き」になりきる
const TELEPORT_DIST = 3;
const BREATH_FREQ = 1.7, BREATH_AMP = 0.012;
const LABEL_Y = 2.12;
const LABEL_W = 1.9, LABEL_H = 0.475;
const FLASH_GAIN = 0.45;                         // 撃たれたときの白い光の強さ（強すぎると、当たった所の印が見えなくなる）
const FLASH_DECAY = 9;                          // 撃たれたときの白い光が消える速さ（1/秒）
const DEATH_TIME = 0.55, DEATH_ANGLE = 1.45, DEATH_SINK = 0.25;    // 倒れるときに後ろへ崩れる

const pc = cfg.player;
const DUCK_RATE = cfg.net.tickRate / pc.crouchTicks;               // 立ち⇔しゃがみの速さ（1/秒）
const RELOAD_SEC = cfg.weapons.rifle.reloadTicks / cfg.net.tickRate;

let scene = null;
const avatars = new Map();             // slot → avatar
let geo = null, sharedMats = null;
// 見た目は1人ずつ（部屋の members の body・gun。§1.10）。確認用に ?body=名前・?gun=名前 で全員を同じ見た目にできる。
// ?svg の簡易描画（boxOnly）では、箱の人と箱の銃で描く
const URL_BODY = bodyStyleFromUrl(), URL_GUN = rifleKindFromUrl();
let boxOnly = false;
const realGuns = new Map();            // 銃の種類 → { r, mats }（全員で使い回す）
function lookOf(p) {
  if (boxOnly) return { body: null, gun: null, key: 'box' };
  const body = URL_BODY || (BODY_STYLES[p.body] ? p.body : LOOK_DEFAULT.body);
  const gun = URL_GUN || (RIFLE_KINDS[p.gun] ? p.gun : LOOK_DEFAULT.gun);
  return { body, gun, key: body + '|' + gun };
}
let clock = 0;

// 使い回す入れ物（毎フレーム new しない）
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _qt = new THREE.Quaternion(), _qh = new THREE.Quaternion(), _qg = new THREE.Quaternion(), _qs = new THREE.Quaternion();
const _w = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
const _sl = new THREE.Vector3(), _sr = new THREE.Vector3(), _gp = new THREE.Vector3(), _gp2 = new THREE.Vector3();
const _hl = new THREE.Vector3(), _hr = new THREE.Vector3(), _el = new THREE.Vector3();
const _hip = new THREE.Vector3(), _foot = new THREE.Vector3(), _knee = new THREE.Vector3(), _pole = new THREE.Vector3();
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3();
const _bx = new THREE.Vector3(), _bz = new THREE.Vector3(), _front = new THREE.Vector3(), _basis = new THREE.Matrix4();
let useFront = false;                  // placeSeg が、部品の前（-z）を _front へ向けて置くか

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const approach = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));

/** 箱をいくつか1つの形にまとめる（頂点ごとに色を持つ） */
function mergeBoxes(parts) {
  const pos = [], nrm = [], col = [], idx = [];
  const c = new THREE.Color();
  let base = 0;
  for (const [w, h, d, x, y, z, color] of parts) {
    const g = new THREE.BoxGeometry(w, h, d);
    const gp = g.attributes.position, gn = g.attributes.normal, gi = g.index;
    c.setHex(color ?? 0xffffff);
    for (let i = 0; i < gp.count; i++) {
      pos.push(gp.getX(i) + x, gp.getY(i) + y, gp.getZ(i) + z);
      nrm.push(gn.getX(i), gn.getY(i), gn.getZ(i));
      col.push(c.r, c.g, c.b);
    }
    for (let i = 0; i < gi.count; i++) idx.push(gi.getX(i) + base);
    base += gp.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  return out;
}

function ensureShared() {
  if (geo) return;
  geo = {
    box: new THREE.BoxGeometry(1, 1, 1),
    // チームの色で塗るところ（ベスト・肩当て）
    torsoTeam: mergeBoxes([
      [0.40, 0.44, 0.24, 0, 0.25, 0],
      [0.14, 0.085, 0.18, SHOULDER_X + 0.01, 0.435, 0],
      [0.14, 0.085, 0.18, -SHOULDER_X - 0.01, 0.435, 0],
    ]),
    // 装備（ベルト・ポーチ・背中の荷物・首）
    torsoGear: mergeBoxes([
      [0.41, 0.065, 0.25, 0, 0.02, 0, GEAR_COLOR],
      [0.10, 0.11, 0.05, -0.12, 0.13, -0.14, GEAR_COLOR],
      [0.10, 0.11, 0.05, 0.0, 0.13, -0.14, GEAR_COLOR],
      [0.10, 0.11, 0.05, 0.12, 0.13, -0.14, GEAR_COLOR],
      [0.24, 0.27, 0.09, 0, 0.27, 0.155, PACK_COLOR],
      [0.11, 0.07, 0.11, 0, 0.49, 0, SKIN_COLOR],
    ]),
    head: new THREE.SphereGeometry(HEAD_R * 0.9, 14, 10),
    helmet: new THREE.SphereGeometry(HEAD_R * 1.0, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    visor: new THREE.BoxGeometry(HEAD_R * 1.25, HEAD_R * 0.34, 0.07),
    gun: mergeBoxes(GUN_PARTS),
  };
  sharedMats = {
    skin: new THREE.MeshLambertMaterial({ color: SKIN_COLOR }),
    visor: new THREE.MeshLambertMaterial({ color: VISOR_COLOR }),
    tint: new THREE.MeshLambertMaterial({ vertexColors: true }),   // 色は形のほうに持たせてある
    pants: new THREE.MeshLambertMaterial({ color: PANTS_COLOR }),
    shin: new THREE.MeshLambertMaterial({ color: SHIN_COLOR }),
    boot: new THREE.MeshLambertMaterial({ color: BOOT_COLOR }),
    glove: new THREE.MeshLambertMaterial({ color: GLOVE_COLOR }),
  };
}

function makeLabel(name, team) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px system-ui, "Segoe UI", "Yu Gothic UI", Meiryo, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0, 0, 0, 0.75)'; g.lineJoin = 'round';
  g.strokeText(name, 128, 34, 244);
  g.fillStyle = teamCss(team);
  g.fillText(name, 128, 34, 244);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(LABEL_W, LABEL_H, 1);
  sprite.position.y = LABEL_Y;
  sprite.renderOrder = 10;
  return sprite;
}
function disposeLabel(sprite) {
  if (!sprite) return;
  if (sprite.material.map) sprite.material.map.dispose();
  sprite.material.dispose();
}

/** リアル寄りの銃（全員で形と材質を使い回す）。→ ストックの後ろはしが原点の Group */
function makeRealGun(kind) {
  if (!realGuns.has(kind)) {
    const r = buildRifle(kind);
    realGuns.set(kind, { r, mats: rifleMaterials(r.wood) });
  }
  const { r, mats } = realGuns.get(kind);
  const inner = new THREE.Group();
  const mag = new THREE.Mesh(r.mag, r.wood ? mats.metal : mats.furn);
  mag.position.set(MAG_POS[0], MAG_POS[1], MAG_POS[2]);
  mag.rotation.x = MAG_ROT_X;
  inner.add(new THREE.Mesh(r.metal, mats.metal), new THREE.Mesh(r.furn, mats.furn), mag);
  inner.scale.setScalar(REAL_GUN_SCALE);
  inner.position.set(0, 0, -REAL_GUN_BACK * REAL_GUN_SCALE);
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

const avatarState = (p) => ({
  label: null, team: p.team, name: null, labelShown: null, flash: 0,
  // 動きの状態
  hasPrev: false, px: 0, pz: 0, vx: 0, vz: 0, phase: 0,
  duck: 0, ads: 0, sprint: 0, reload: 0, air: 0, relT: 0, kick: 0,
  wasDead: true, deathT: DEATH_TIME,
  muzzle: new THREE.Vector3(0, 1.3, -0.9), seed: (p.slot | 0) * 1.7,
});

/** リアル寄りの人（soldier.js の部品）。骨組みと動きは箱の人と同じ */
function createRealAvatar(p, lk) {
  const L = { upperArm: UPPER_ARM, foreArm: FORE_ARM, thigh: THIGH, shin: SHIN, foot: FOOT, headUp: HEAD_UP };
  const parts = soldierParts(lk.body, L), mats = soldierMaterials(lk.body, p.team), gearMat = gearMaterial();
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const bundle = (...meshes) => { const g = new THREE.Group(); g.add(...meshes); group.add(g); return g; };
  const torso = bundle(new THREE.Mesh(parts.torso.cloth, mats.cloth), new THREE.Mesh(parts.torso.gear, gearMat), new THREE.Mesh(parts.torso.accent, mats.accent));
  const head = bundle(new THREE.Mesh(parts.head.gear, gearMat), new THREE.Mesh(parts.head.helmet, mats.helmet), new THREE.Mesh(parts.head.accent, mats.accent));
  const hips = bundle(new THREE.Mesh(parts.hips.cloth, mats.cloth), new THREE.Mesh(parts.hips.gear, gearMat));
  // 骨に沿う部品。len = 作ったときの長さ（placeSeg がこれを基準に伸び縮みさせる）
  const limb = (g, mat, len, extra, extraMat) => {
    const m = new THREE.Mesh(g, mat);
    m.userData.len = len;
    if (extra) m.add(new THREE.Mesh(extra, extraMat));
    group.add(m);
    return m;
  };
  const piece = (g) => { const m = new THREE.Mesh(g, gearMat); group.add(m); return m; };
  const P = parts.limb;
  const gun = makeRealGun(lk.gun);
  group.add(gun);
  const shadow = makeBlobShadow();
  shadow.position.y = SHADOW_Y;
  group.add(shadow);
  const arm = (handGeo) => [limb(P.upperArm, mats.cloth, UPPER_ARM, P.armband, mats.accent), limb(P.foreArm, mats.cloth, FORE_ARM, P.cuff, gearMat), piece(handGeo)];
  // 太ももの部品は、置いたときに +x が左（世界の -x）を向く。左脚は外側のポケットが +x の B、右脚は A
  const leg = (thighGeo) => [limb(thighGeo, mats.cloth, THIGH), limb(P.shin, mats.cloth, SHIN, P.shinGear, gearMat), piece(P.foot)];
  const a = {
    group, bodyMat: mats.cloth, mats, torso, head, gun, hips, shadow, real: true, groundY: 0, lookKey: lk.key,
    armL: arm(P.handL), armR: arm(P.handR), legL: leg(P.thighB), legR: leg(P.thighA),
    gunPts: REAL_GUN_PTS,
    ...avatarState(p),
  };
  // ステージの物の影に入ったら暗くなる（影を落とすのはステージの動かない物だけ。人の足もとは丸い影のまま）
  group.traverse((o) => { if (o.isMesh && o !== shadow) o.receiveShadow = true; });
  scene.add(group);
  avatars.set(p.slot, a);
  return a;
}

function createAvatar(p) {
  const lk = lookOf(p);
  if (lk.body) return createRealAvatar(p, lk);
  ensureShared();
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';        // 向き（y）を先に、倒れる傾き（x）をそのあとに
  const bodyMat = new THREE.MeshLambertMaterial({ color: teamColor(p.team) });
  const seg = (mat, w, d) => {
    const m = new THREE.Mesh(geo.box, mat);
    m.scale.set(w, 1, d);
    group.add(m);
    return m;
  };
  const boxAt = (mat, s) => {
    const m = new THREE.Mesh(geo.box, mat);
    m.scale.set(s[0], s[1], s[2]);
    group.add(m);
    return m;
  };

  // 胴（腰が原点）
  const torso = new THREE.Group();
  torso.add(new THREE.Mesh(geo.torsoTeam, bodyMat), new THREE.Mesh(geo.torsoGear, sharedMats.tint));
  // 頭（首の付け根が原点）
  const head = new THREE.Group();
  const skull = new THREE.Mesh(geo.head, sharedMats.skin);
  skull.position.y = HEAD_UP;
  const helmet = new THREE.Mesh(geo.helmet, bodyMat);
  helmet.position.y = HEAD_UP + 0.012;
  const visor = new THREE.Mesh(geo.visor, sharedMats.visor);
  visor.position.set(0, HEAD_UP, -HEAD_R * 0.80);
  head.add(skull, helmet, visor);
  // 銃
  const gun = new THREE.Mesh(geo.gun, sharedMats.tint);
  group.add(torso, head, gun);

  const a = {
    group, bodyMat, torso, head, gun,
    hips: boxAt(sharedMats.pants, [0.36, 0.17, 0.22]),
    armL: [seg(bodyMat, ARM_W, ARM_W), seg(sharedMats.skin, FORE_W, FORE_W), boxAt(sharedMats.glove, HAND)],
    armR: [seg(bodyMat, ARM_W, ARM_W), seg(sharedMats.skin, FORE_W, FORE_W), boxAt(sharedMats.glove, HAND)],
    legL: [seg(sharedMats.pants, THIGH_W, THIGH_W), seg(sharedMats.shin, SHIN_W, SHIN_W), boxAt(sharedMats.boot, FOOT)],
    legR: [seg(sharedMats.pants, THIGH_W, THIGH_W), seg(sharedMats.shin, SHIN_W, SHIN_W), boxAt(sharedMats.boot, FOOT)],
    gunPts: BOX_GUN_PTS, lookKey: lk.key,
    ...avatarState(p),
  };
  scene.add(group);
  avatars.set(p.slot, a);
  return a;
}

function removeAvatar(slot) {
  const a = avatars.get(slot);
  if (!a) return;
  scene.remove(a.group);
  if (a.real) {
    a.mats.cloth.dispose(); a.mats.accent.dispose(); a.mats.helmet.dispose();
    a.shadow.geometry.dispose(); a.shadow.material.dispose();
  } else a.bodyMat.dispose();
  disposeLabel(a.label);
  avatars.delete(slot);
}

/** 骨1本: a から b へ伸びる部品にする（箱の人は単位の箱を伸ばす。リアル寄りの人は、作った長さを基準に合わせる） */
function placeSeg(mesh, a, b) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-4;
  mesh.position.copy(a).addScaledVector(_d, 0.5);
  _d.divideScalar(len);
  const base = mesh.userData.len;
  if (base && useFront) {
    // 部品の前（-z）を _front へ向ける（ひざ当てやポケットの向きが、骨のまわりで回ってしまわないように）
    _bz.copy(_front).addScaledVector(_d, -_front.dot(_d));
    if (_bz.lengthSq() < 1e-6) _bz.set(0, 0, -1).addScaledVector(_d, _d.z);
    _bz.normalize().negate();
    _bx.crossVectors(_d, _bz);
    mesh.quaternion.setFromRotationMatrix(_basis.makeBasis(_bx, _d, _bz));
  } else {
    mesh.quaternion.setFromUnitVectors(Y_AXIS, _d);
  }
  mesh.scale.y = base ? len / base : len + 0.03;   // 箱は、関節のすき間を埋めるぶん少しだけ長く
}

/**
 * 2本の骨の曲がりを解く。root（付け根）から target（先）へ、長さ la・lb の骨2本でつなぐ。
 * pole は関節（ひじ・ひざ）を曲げたい向き。関節の位置を outJoint に、届いた先を outEnd に入れる。
 */
function solveTwoBone(root, target, la, lb, pole, outJoint, outEnd) {
  _d.subVectors(target, root);
  let d = _d.length();
  if (d < 1e-4) { _d.set(0, -1, 0); d = 1e-4; }
  _d.divideScalar(d);
  const dc = clamp(d, Math.abs(la - lb) + 0.01, la + lb - 0.004);
  const x = (la * la - lb * lb + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, la * la - x * x));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));    // pole から、骨の向きの成分を抜く
  if (_p.lengthSq() < 1e-6) _p.set(0, 0, -1).addScaledVector(_d, _d.z);
  _p.normalize();
  outJoint.copy(root).addScaledVector(_d, x).addScaledVector(_p, h);
  outEnd.copy(root).addScaledVector(_d, dc);
}

function poseLeg(a, leg, side, footTarget, poleY, poleZ, footPitch) {
  _hip.set(_w.x + side * HIP_X, _w.y - HIP_DROP, _w.z);
  _pole.set(side * 0.18, poleY, poleZ);
  solveTwoBone(_hip, footTarget, THIGH, SHIN, _pole, _knee, _foot);
  if (_knee.y < KNEE_MIN_Y) _knee.y = KNEE_MIN_Y;
  if (_foot.y < ANKLE_Y) _foot.y = ANKLE_Y;
  _front.copy(_pole); useFront = true;             // 脚の前は、ひざを曲げる向き
  placeSeg(leg[0], _hip, _knee);
  placeSeg(leg[1], _knee, _foot);
  useFront = false;
  const f = leg[2];
  f.quaternion.setFromAxisAngle(X_AXIS, footPitch);
  _t.set(0, -ANKLE_Y + FOOT[1] / 2, -FOOT_FWD).applyQuaternion(f.quaternion);
  f.position.copy(_foot).add(_t);
}

function poseArm(arm, shoulder, hand, poleX, poleY, poleZ, handQuat) {
  _pole.set(poleX, poleY, poleZ);
  solveTwoBone(shoulder, hand, UPPER_ARM, FORE_ARM, _pole, _el, _t);
  placeSeg(arm[0], shoulder, _el);
  placeSeg(arm[1], _el, _t);
  arm[2].position.copy(_t);
  arm[2].quaternion.copy(handQuat);
}

/** 1人ぶんの姿勢を決める（体の軸の足もとが原点。前は -z） */
function pose(a, p, dt) {
  const f = p.flags | 0;
  // ---- 速さ（位置の変化から。大きく飛んだときは数えない）
  if (a.hasPrev && dt > 1e-5) {
    const dx = p.x - a.px, dz = p.z - a.pz;
    if (Math.hypot(dx, dz) < TELEPORT_DIST) {
      a.vx = approach(a.vx, dx / dt, VEL_LERP, dt);
      a.vz = approach(a.vz, dz / dt, VEL_LERP, dt);
    } else { a.vx = 0; a.vz = 0; }
  }
  a.px = p.x; a.pz = p.z; a.hasPrev = true;
  const yaw = p.yaw || 0, sy = Math.sin(yaw), cy = Math.cos(yaw);
  const lvx = a.vx * cy - a.vz * sy, lvz = a.vx * sy + a.vz * cy;   // 自分から見た動き（右が +x、前が -z）
  const speed = Math.hypot(lvx, lvz);

  // ---- 状態をなめらかに
  const crouching = (f & FLAG.CROUCH) !== 0;
  a.duck = clamp(a.duck + (crouching ? 1 : -1) * DUCK_RATE * dt, 0, 1);
  a.ads = approach(a.ads, (f & FLAG.ADS) ? 1 : 0, STATE_LERP, dt);
  a.sprint = approach(a.sprint, (f & FLAG.SPRINT) ? 1 : 0, STATE_LERP * 0.7, dt);
  a.reload = approach(a.reload, (f & FLAG.RELOADING) ? 1 : 0, STATE_LERP, dt);
  a.air = approach(a.air, (f & FLAG.ON_GROUND) ? 0 : 1, STATE_LERP, dt);
  a.relT = (f & FLAG.RELOADING) ? a.relT + dt : 0;
  a.kick = Math.max(0, a.kick - KICK_DECAY * dt * Math.max(0.15, a.kick));
  const duck = smooth(a.duck), ads = a.ads * (1 - a.sprint), air = a.air;
  const m = clamp(speed / (pc.walkSpeed * MOVE_FULL), 0, 1) * (1 - air * 0.6);   // 歩いている度合い
  const sF = a.sprint * m * (1 - duck);                                       // 走っている度合い
  const kneel = duck * (1 - m);                                                // 片ひざ立ちの度合い
  const stride = lerp(lerp(STRIDE_WALK, STRIDE_SPRINT, sF), STRIDE_CROUCH, duck);
  a.phase = (a.phase + speed * dt * Math.PI * 2 / stride) % (Math.PI * 2);
  const breath = Math.sin(clock * BREATH_FREQ + a.seed);
  const pitch = clamp(p.pitch || 0, -pc.pitchLimit, pc.pitchLimit);

  // ---- 胴と頭の向き
  const lean = LEAN_STAND + LEAN_CROUCH * duck + LEAN_SPRINT * sF + breath * BREATH_AMP;
  _qt.setFromAxisAngle(X_AXIS, -lean + pitch * TORSO_PITCH);
  _qt.multiply(_qa.setFromAxisAngle(Y_AXIS, BLADE * (1 - sF) + Math.sin(a.phase) * 0.10 * sF));
  _qh.setFromAxisAngle(X_AXIS, pitch * HEAD_PITCH * (1 - sF * 0.5));
  _qh.multiply(_qa.setFromAxisAngle(Z_AXIS, -ADS_HEAD_TILT * ads));

  // ---- 腰の位置: 頭の中心が、当たりの形の頭（体の軸の上・決まった高さ）に来るように逆算する
  _n.set(0, NECK_Y, 0).applyQuaternion(_qt);
  _c.set(0, HEAD_UP, 0).applyQuaternion(_qh).add(_n);                 // 腰から見た頭の中心
  const headY = HEAD_Y - DROP * duck - WALK_BOB * m * Math.abs(Math.sin(a.phase)) * (1 - duck * 0.5);
  _w.set(-_c.x, headY - _c.y, -_c.z);
  a.torso.position.copy(_w);
  a.torso.quaternion.copy(_qt);
  a.head.position.copy(_w).add(_n);
  a.head.quaternion.copy(_qh);
  _c.add(_w);                                                          // 頭の中心（体の軸から）
  a.hips.position.set(_w.x, _w.y - PELVIS_DROP, _w.z);
  a.hips.quaternion.setFromAxisAngle(Y_AXIS, BLADE * 0.35 * (1 - sF));

  // ---- 脚（足首の置き場 → ひざ）
  const dl = speed > 0.05 ? 1 / speed : 0;
  const dirX = lvx * dl, dirZ = lvz * dl;
  const step = lerp(lerp(STEP_WALK, STEP_SPRINT, sF), STEP_CROUCH, duck);
  const lift = lerp(lerp(LIFT_WALK, LIFT_SPRINT, sF), LIFT_CROUCH, duck);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1, leg = i === 0 ? a.legL : a.legR;
    const st = i === 0 ? STANCE_L : STANCE_R, kn = i === 0 ? KNEEL_L : KNEEL_R;
    const ph = a.phase + (i === 0 ? 0 : Math.PI);
    const along = -Math.cos(ph) * step, up = Math.max(0, Math.sin(ph)) * lift;
    // 止まっているとき（立ち⇔片ひざ立ち）と、歩いているときを混ぜる
    const sx = lerp(st[0], kn[0], duck), syy = lerp(st[1], kn[1], duck), sz = lerp(st[2], kn[2], duck);
    const wx = side * WALK_SIDE + dirX * along, wy = ANKLE_Y + up, wz = dirZ * along + 0.03;
    _foot.set(lerp(sx, wx, m), lerp(syy, wy, m) + AIR_TUCK * air, lerp(sz, wz, m) + (i === 0 ? -0.05 : 0.10) * air);
    _hl.copy(_foot);
    // ひざの向き: ふつうは前。片ひざ立ちの後ろ足だけ、ひざを地面へ向ける
    const down = i === 1 ? kneel : 0;
    const poleY = lerp(0.15, -1, down), poleZ = lerp(-1, -0.45, down);
    const toe = (i === 1 ? KNEEL_TOE * kneel : 0) + (up > 0 ? -0.35 * (up / (lift || 1)) * m : 0);
    poseLeg(a, leg, side, _hl, poleY, poleZ, toe);
  }

  // ---- 銃（肩づけ ⇔ 頬づけ ⇔ ダッシュ中の斜め持ち）
  _sl.set(-SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(_qt).add(_w);
  _sr.set(SHOULDER_X, SHOULDER_Y, 0).applyQuaternion(_qt).add(_w);
  const kick = a.kick;
  _qg.setFromAxisAngle(X_AXIS, pitch + kick * KICK_PITCH);
  _gp.set(POCKET[0], POCKET[1], POCKET[2]).applyQuaternion(_qg).add(_sr);          // 肩づけ
  _gp2.set(ADS_FROM_HEAD[0], ADS_FROM_HEAD[1], ADS_FROM_HEAD[2]).applyQuaternion(_qg).add(_c);   // 頬づけ
  _gp.lerp(_gp2, ads);
  _gp.addScaledVector(_t.set(0, 0, 1).applyQuaternion(_qg), kick * KICK_BACK);
  if (sF > 0.001) {
    _qs.setFromAxisAngle(Y_AXIS, SPRINT_GUN_YAW).multiply(_qa.setFromAxisAngle(X_AXIS, SPRINT_GUN_PITCH));
    _qg.slerp(_qs, sF);
    _gp2.set(SPRINT_GUN_POS[0], SPRINT_GUN_POS[1] + Math.sin(a.phase * 2) * 0.02, SPRINT_GUN_POS[2]).applyQuaternion(_qt).add(_w);
    _gp.lerp(_gp2, sF);
  }
  let magF = 0;
  if (a.reload > 0.001) {
    _qg.multiply(_qa.setFromAxisAngle(Z_AXIS, RELOAD_ROLL * a.reload));
    _qg.multiply(_qa.setFromAxisAngle(X_AXIS, RELOAD_PITCH * a.reload));
    const t = clamp(a.relT / RELOAD_SEC, 0, 1);
    magF = (t < 0.15 ? t / 0.15 : t < 0.75 ? 1 : (1 - t) / 0.25) * a.reload;      // 左手がマガジンへ行って、戻る
  }
  a.gun.position.copy(_gp);
  a.gun.quaternion.copy(_qg);
  const GP = a.gunPts, GUN_GRIP = GP.grip, GUN_FORE = GP.fore, GUN_MAG = GP.mag;
  a.muzzle.set(GP.muzzle[0], GP.muzzle[1], GP.muzzle[2]).applyQuaternion(_qg).add(_gp);

  // ---- 腕（肩 → 銃を握る手）
  _hr.set(GUN_GRIP[0], GUN_GRIP[1], GUN_GRIP[2]).applyQuaternion(_qg).add(_gp);
  const pull = magF > 0 ? Math.sin(clamp((a.relT / RELOAD_SEC - 0.25) / 0.35, 0, 1) * Math.PI) * 0.09 : 0;   // マガジンを抜いて差す
  _hl.set(
    lerp(GUN_FORE[0], GUN_MAG[0], magF),
    lerp(GUN_FORE[1], GUN_MAG[1] - pull, magF),
    lerp(GUN_FORE[2], GUN_MAG[2], magF),
  ).applyQuaternion(_qg).add(_gp);
  poseArm(a.armR, _sr, _hr, 0.75, -1, 0.55, _qg);
  poseArm(a.armL, _sl, _hl, -0.8, -1, 0.15, _qg);
}

export function initAvatars(gfx) { scene = gfx.scene; boxOnly = !!gfx.svg; }

/** 撃たれた人を一瞬白く光らせる */
export function flashAvatar(slot) {
  const a = avatars.get(slot);
  if (a) a.flash = 1;
}

/** その人が撃った（銃を少し跳ねさせる） */
export function kickAvatar(slot) {
  const a = avatars.get(slot);
  if (a) a.kick = 1;
}

/**
 * その人の銃口の位置（世界座標）を out（THREE.Vector3）に入れる。
 * 居ない・見えていない・倒れているときは false（out は変えない）
 */
export function getMuzzleWorld(slot, out) {
  const a = avatars.get(slot);
  if (!a || !a.group.visible || a.wasDead) return false;
  out.copy(a.muzzle).applyAxisAngle(Y_AXIS, a.group.rotation.y).add(a.group.position);
  return true;
}

export function clearAvatars() {
  for (const slot of [...avatars.keys()]) removeAvatar(slot);
}

export function updateAvatars(dt) {
  if (!scene) return;
  clock += dt;
  const show = state.screen === 'game' || state.screen === 'result';
  const myTeam = state.you ? state.you.team : null;
  // 居なくなった人を片づける
  for (const slot of [...avatars.keys()]) if (!state.players.has(slot)) removeAvatar(slot);

  for (const p of state.players.values()) {
    let a = avatars.get(p.slot);
    // 見た目が変わったら（ロビーで選び直した、など）作り直す
    if (a && a.lookKey !== lookOf(p).key) { removeAvatar(p.slot); a = null; }
    if (!a) a = createAvatar(p);
    if (a.team !== p.team) {
      a.team = p.team; a.name = null;
      if (a.real) setSoldierTeam(a.mats, p.team); else a.bodyMat.color.setHex(teamColor(p.team));
    }
    // 名前は味方だけ出す（壁ごしでも見える）
    const wantLabel = !!myTeam && p.team === myTeam;
    const name = String(p.name ?? '');
    if (a.name !== name || a.labelShown !== wantLabel) {
      if (a.label) { a.group.remove(a.label); disposeLabel(a.label); a.label = null; }
      if (wantLabel && name) { a.label = makeLabel(name, p.team); a.group.add(a.label); }
      a.name = name; a.labelShown = wantLabel;
    }
    const dead = ((p.flags | 0) & FLAG.DEAD) !== 0;
    const placed = show && Number.isFinite(p.x) && Number.isFinite(p.z);
    // 倒れた瞬間から少しのあいだ、後ろへ崩れ落ちてから消える
    if (dead && !a.wasDead) a.deathT = 0;
    if (!dead && a.wasDead) { a.deathT = DEATH_TIME; a.hasPrev = false; a.vx = 0; a.vz = 0; a.duck = 0; a.kick = 0; }
    a.wasDead = dead;
    const falling = dead && a.deathT < DEATH_TIME;
    a.group.visible = placed && (!dead || falling);
    if (!a.group.visible) { a.hasPrev = false; continue; }
    a.group.position.set(p.x, p.y, p.z);
    a.group.rotation.y = p.yaw || 0;
    if (falling) {
      a.deathT += dt;
      const t = smooth(clamp(a.deathT / DEATH_TIME, 0, 1));
      a.group.rotation.x = DEATH_ANGLE * t;
      a.group.position.y = p.y - DEATH_SINK * t * t;
      if (a.label) a.label.visible = false;
      if (a.shadow) a.shadow.visible = false;
    } else {
      a.group.rotation.x = 0;
      pose(a, p, dt);
      if (a.shadow) {
        // 影は、最後に立っていた高さに残す（跳んでいるあいだ、体といっしょに浮かないように）
        if (((p.flags | 0) & FLAG.ON_GROUND) !== 0) a.groundY = p.y;
        a.shadow.visible = true;
        a.shadow.position.y = a.groundY - p.y + SHADOW_Y;
      }
      if (a.label) { a.label.visible = true; a.label.position.y = LABEL_Y - DROP * smooth(a.duck); }
    }
    if (a.flash > 0) {
      a.flash = Math.max(0, a.flash - FLASH_DECAY * dt);
      a.bodyMat.emissive.setScalar(a.flash * FLASH_GAIN);
    }
  }
}
