// 自分の銃（箱を組んだライフル）と、それを持つ両手。世界を描いたあと、深度を消して上から重ねて描く。
import * as THREE from 'three';
import cfg from '../../../shared/config.js';
import { WEAPON_ID, LOOK_DEFAULT } from '../../../shared/constants.js';
import { teamColor } from './colors.js';
import { fxTextures } from './fxTextures.js';
import { Kit, rbox, tube } from './geomkit.js';
import { buildRifle, rifleMaterials, rifleKindFromUrl, RIFLE_KINDS, MAG_POS, MAG_ROT_X } from './rifle.js';
import { bodyStyleFromUrl, clothColor, camoTexture, BODY_STYLES } from './soldier.js';

// ---- 見た目だけの数値
const SIGHT_Y = 0.075;                     // 照準の線の高さ（銃の中心から）。ADS ではこの線が画面の中央に来る
const HIP_POS = [0.165, -0.205, -0.52];    // 腰だめの位置（カメラから見て）。画面の右下 1/4 くらいに収まる
const HIP_ROT = [0.02, 0.07, 0];           // 腰だめでは、銃口を少し画面の中央へ向ける
const ADS_POS = [0, -SIGHT_Y, -0.48];      // ADS の位置（前後の照準が画面の中央で重なる）。リアル寄りの銃では、銃ごとの値で上書きする
const SPRINT_POS = [0.05, -0.05, 0.05];    // ダッシュ中に足すずれ
const SPRINT_ROT = [-0.35, 0.55, 0.12];
const CROUCH_POS = [-0.012, 0.012, 0.02];  // しゃがんでいる間に足すずれ（少し引きつけて、傾ける）
const CROUCH_ROLL = 0.07;
const COLOR_BODY = 0x2b2f36, COLOR_DARK = 0x15181d, COLOR_ACCENT = 0x596170, COLOR_GLOVE = 0x24272c;
// リアル寄りの手（?gun= のとき）
const GLOVE_PALM_DEFAULT = 0x2a2c30, GLOVE_FINGER_DEFAULT = 0x1e2024, GLOVE_GUARD = 0x4a4d53, CUFF_SHADE = 0.55;
const LENS_COLOR = 0x9fd0e8, LENS_OPACITY = 0.14, DOT_COLOR = 0xff3020;
const SLEEVE_SHADE = 0.62;                 // 袖は、チームの色を少し暗くした色（まぶしくならないように）
const KICK_IMPULSE = 2.0;                  // 撃ったときに後ろへ跳ねる強さ
const KICK_STIFF = 240, KICK_DAMP = 24;    // 跳ねを戻すバネ
const KICK_PITCH = 1.6;                    // 跳ねに合わせて銃口が上がる量
const BOB_FREQ = 1.5, BOB_AMP = 0.012, BOB_AMP_SPRINT = 0.026;
const RELOAD_DROP = 0.09, RELOAD_ROLL = 0.75, RELOAD_PITCH = 0.3;
const MAG_DROP = 0.3;
const MUZZLE_Z = -0.69;                    // 銃口の先（銃の中心から）
const BARREL_Y = 0.012;
// 銃口の光
const FLASH_TIME = 0.045;                  // 2〜3フレームで消える
const FLASH_COLOR = 0xffd9a0;
const FLASH_STAR = [0.15, 0.24];           // 正面の星形の大きさ（m。毎発この間でばらつく）
const FLASH_TONGUE = [0.16, 0.26];         // 前へ伸びる炎の長さ
const FLASH_ADS_MUL = 0.8;                 // ADS 中は的が隠れないよう少し小さく
const FLASH_GLOW = 2.1, FLASH_GLOW_OPACITY = 0.42;      // 星形のまわりの、ぼけた光（星形の何倍の大きさか）
const FLASH_LIGHT = 0.55, FLASH_LIGHT_DISTANCE = 1.6;   // 手元の銃と腕を照らす光
const FLASH_LIGHT_COLOR = 0xffc27a;
// 連射のあとの煙
const SMOKE_MAX = 8;
const SMOKE_HEAT_MIN = 4;                  // これだけ続けて撃つと、撃ちやんだあとに煙が出る
const SMOKE_HEAT_MAX = 14, SMOKE_HEAT_COOL = 5;          // たまる上限と、1秒に冷める量
const SMOKE_DELAY = 0.2, SMOKE_RATE = 12;  // 撃ちやんでから出はじめるまで（秒）と、1秒に出る数
const SMOKE_LIFE = 0.9, SMOKE_SIZE = [0.035, 0.2], SMOKE_OPACITY = 0.3, SMOKE_RISE = 0.17;
const SMOKE_COLOR = 0xd9d9d9;

const RELOAD_SEC = cfg.weapons[WEAPON_ID].reloadTicks / cfg.net.tickRate;

let root = null, gun = null, mag = null, armMat = null;
let adsPos = ADS_POS;         // ADS の位置（銃ごと）
let bodyStyle = null;         // 自分の人の見た目（そでと手袋の色をそれに合わせる）。箱の銃のときは null
let gunKind = null;           // 自分の銃の見た目。箱の銃のときは null
let lookKey = '';             // 今組んである見た目
let lastTeam = null;
const URL_BODY = bodyStyleFromUrl(), URL_GUN = rifleKindFromUrl();   // 確認用（?body=・?gun=）
let flash = null, flashStar = null, flashGlow = null, flashT1 = null, flashT2 = null, flashLight = null, flashScale = 1, tx = null;
let kick = 0, kickV = 0;
let bob = 0;
let flashT = 0;
let reloadT = -1;            // リロードが始まってからの秒数（-1 ならしていない）
let heat = 0, sinceShot = 9, smokeLeft = 0, smokeAcc = 0, smokeNext = 0;
let plain = false;           // ?svg の簡易描画（絵つきの板が色の四角になってしまうので、銃口の光と煙は出さない）
const smokes = [];
const magHome = new THREE.Vector3();
const _m = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);

function box(w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  return m;
}

function buildGun(body, dark, accent) {
  const g = new THREE.Group();
  // 銃の中心は機関部。前は -z、照準の線は y = SIGHT_Y
  g.add(box(0.05, 0.075, 0.34, body, 0, 0, 0));                    // 機関部
  g.add(box(0.03, 0.014, 0.3, accent, 0, 0.044, -0.02));           // 上のレール
  g.add(box(0.004, 0.02, 0.05, dark, 0.026, 0.012, -0.02));        // 排きょう口
  g.add(box(0.024, 0.024, 0.3, dark, 0, BARREL_Y, -0.47));         // 銃身
  g.add(box(0.034, 0.034, 0.06, dark, 0, BARREL_Y, -0.65));        // 銃口の部品
  g.add(box(0.052, 0.058, 0.24, accent, 0, 0.004, -0.29));         // ハンドガード
  g.add(box(0.04, 0.014, 0.2, dark, 0, -0.03, -0.29));             // ハンドガードの下の段
  g.add(box(0.056, 0.012, 0.03, dark, 0, 0.004, -0.2));            // ハンドガードの帯
  g.add(box(0.056, 0.012, 0.03, dark, 0, 0.004, -0.38));
  // 前の照準: 台と、細い柱（先が照準の線）
  g.add(box(0.018, 0.02, 0.022, dark, 0, 0.035, -0.4));
  g.add(box(0.007, 0.03, 0.007, dark, 0, SIGHT_Y - 0.015, -0.4));
  // 後ろの照準: 台と、左右の柱（あいだから前の柱を見る）
  g.add(box(0.036, 0.012, 0.02, dark, 0, 0.056, 0.1));
  g.add(box(0.005, 0.016, 0.01, dark, -0.0125, SIGHT_Y - 0.004, 0.1));
  g.add(box(0.005, 0.016, 0.01, dark, 0.0125, SIGHT_Y - 0.004, 0.1));
  // ストック
  g.add(box(0.03, 0.036, 0.1, dark, 0, -0.01, 0.21));              // 付け根
  g.add(box(0.036, 0.06, 0.14, body, 0, -0.024, 0.31));
  g.add(box(0.04, 0.086, 0.028, dark, 0, -0.032, 0.39));           // 肩当て
  // グリップと引き金まわり
  g.add(box(0.04, 0.1, 0.045, dark, 0, -0.082, 0.115, 0.28));
  g.add(box(0.012, 0.008, 0.075, dark, 0, -0.05, 0.045));
  return g;
}

function buildHands(glove) {
  const h = new THREE.Group();
  // 左手（ハンドガードを下から支える）: てのひら、にぎる指、親指、前腕
  h.add(box(0.062, 0.03, 0.1, glove, -0.004, -0.052, -0.29));
  for (let i = 0; i < 4; i++) h.add(box(0.014, 0.05, 0.019, glove, 0.033, -0.022, -0.327 + i * 0.024));
  h.add(box(0.014, 0.04, 0.05, glove, -0.034, -0.026, -0.275));
  h.add(box(0.054, 0.054, 0.24, armMat, -0.052, -0.125, -0.205, 0.62, -0.36, 0));
  // 右手（グリップをにぎる）: にぎりこぶし、引き金の指、前腕
  h.add(box(0.052, 0.07, 0.06, glove, 0, -0.085, 0.12, 0.28));
  h.add(box(0.012, 0.014, 0.05, glove, 0.022, -0.04, 0.07));
  h.add(box(0.062, 0.062, 0.3, armMat, 0.045, -0.165, 0.265, -0.5, 0.2, 0));
  return h;
}

/** リアル寄りの手と前腕。→ { glove, sleeve }（どちらも頂点ごとに色。sleeve は服の色の材質で描く） */
function buildRealHands() {
  const g = new Kit(), sl = new Kit();
  const st = bodyStyle ? BODY_STYLES[bodyStyle] : null;
  const GLOVE_PALM = st ? st.glove : GLOVE_PALM_DEFAULT, GLOVE_FINGER = st ? new THREE.Color(st.glove).multiplyScalar(0.8).getHex() : GLOVE_FINGER_DEFAULT;
  // 左手（ハンドガードを下から包む）: てのひら、巻きつく指、親指、こぶしの当て
  g.add(rbox(0.07, 0.026, 0.098, 0.011), { p: [-0.003, -0.030, -0.29], c: GLOVE_PALM });
  for (let i = 0; i < 4; i++) {
    const z = -0.326 + i * 0.0238;
    g.add(rbox(0.016, 0.044, 0.021, 0.007), { p: [0.037, -0.012, z], r: [0, 0, 0.22], c: GLOVE_FINGER });
    g.add(rbox(0.015, 0.03, 0.020, 0.0065), { p: [0.030, 0.024, z], r: [0, 0, 0.95], c: GLOVE_FINGER });
  }
  g.add(rbox(0.012, 0.018, 0.088, 0.005), { p: [0.046, -0.024, -0.29], c: GLOVE_GUARD });
  g.add(rbox(0.018, 0.034, 0.026, 0.008), { p: [-0.038, -0.014, -0.268], r: [0, 0, -0.3], c: GLOVE_FINGER });
  g.add(rbox(0.016, 0.018, 0.056, 0.007), { p: [-0.034, 0.006, -0.292], r: [0, 0.08, -0.5], c: GLOVE_FINGER });
  g.add(rbox(0.066, 0.034, 0.05, 0.014), { p: [-0.012, -0.05, -0.248], r: [0.5, -0.3, 0], c: GLOVE_PALM });
  // 右手（握りをにぎる）: こぶし、左側に回りこむ指先、親指、引き金の指、手の甲
  g.add(rbox(0.05, 0.078, 0.062, 0.015), { p: [0.001, -0.094, 0.124], r: [0.3, 0, 0], c: GLOVE_PALM });
  for (let i = 0; i < 3; i++) g.add(rbox(0.014, 0.017, 0.036, 0.006), { p: [-0.022, -0.078 - i * 0.02, 0.098 + i * 0.006], r: [0.3, 0, 0], c: GLOVE_FINGER });
  g.add(rbox(0.016, 0.018, 0.052, 0.007), { p: [-0.024, -0.052, 0.098], r: [0.12, 0, 0], c: GLOVE_FINGER });
  g.add(rbox(0.013, 0.014, 0.056, 0.006), { p: [0.021, -0.044, 0.078], c: GLOVE_FINGER });
  g.add(rbox(0.054, 0.05, 0.05, 0.016), { p: [0.006, -0.108, 0.158], r: [0.3, 0, 0], c: GLOVE_PALM });
  g.add(rbox(0.04, 0.012, 0.034, 0.005), { p: [0.008, -0.079, 0.172], r: [0.3, 0, 0], c: GLOVE_GUARD });
  // 前腕（そで）。手首が前（-z）、ひじが後ろ。そで口と手袋のバンドをつける
  const arm = (wrist, elbow, len) => {
    const k = new Kit();
    k.add(tube(wrist, elbow, len, 12), { p: [0, 0, 0], c: 0xffffff });
    k.add(tube(wrist + 0.004, wrist + 0.005, 0.03, 12), { p: [0, 0, -len / 2 + 0.03], c: new THREE.Color(CUFF_SHADE, CUFF_SHADE, CUFF_SHADE).getHex() });
    return k.build();
  };
  sl.add(arm(0.03, 0.044, 0.26), { p: [-0.056, -0.135, -0.195], r: [0.62, -0.36, 0] });
  sl.add(arm(0.033, 0.048, 0.32), { p: [0.05, -0.178, 0.285], r: [-0.5, 0.2, 0] });
  g.add(tube(0.034, 0.034, 0.022, 12), { p: [-0.026, -0.078, -0.262], r: [0.62, -0.36, 0], c: GLOVE_FINGER });
  g.add(tube(0.037, 0.037, 0.024, 12), { p: [0.022, -0.118, 0.172], r: [-0.5, 0.2, 0], c: GLOVE_FINGER });
  return { glove: g.build(), sleeve: sl.build() };
}

/** リアル寄りの銃（rifle.js）と手を組む。→ 銃の Group。mag・magHome・adsPos も決める */
function buildRealGun(kind) {
  const r = buildRifle(kind), mats = rifleMaterials(r.wood);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(r.metal, mats.metal), new THREE.Mesh(r.furn, mats.furn));
  mag = new THREE.Mesh(r.mag, r.wood ? mats.metal : mats.furn);
  mag.position.set(MAG_POS[0], MAG_POS[1], MAG_POS[2]);
  mag.rotation.x = MAG_ROT_X;
  if (r.lens) {
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(r.lens.w, r.lens.h),
      new THREE.MeshBasicMaterial({ color: LENS_COLOR, transparent: true, opacity: LENS_OPACITY, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    lens.position.set(r.lens.pos[0], r.lens.pos[1], r.lens.pos[2]);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(r.dot.r, 14),
      new THREE.MeshBasicMaterial({ color: DOT_COLOR, toneMapped: false, depthWrite: false, fog: false }));
    dot.position.set(r.dot.pos[0], r.dot.pos[1], r.dot.pos[2]);
    dot.renderOrder = 2;
    g.add(lens, dot);
  }
  const hands = buildRealHands();
  const gloveMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  g.add(new THREE.Mesh(hands.glove, gloveMat), new THREE.Mesh(hands.sleeve, armMat));
  adsPos = [0, -r.sightY, r.adsZ];
  return g;
}

/** 銃の Group を捨てる（形と材質）。銃口の光は付けかえて使うので、先に外しておくこと */
function disposeGun(g) {
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) m.dispose();   // 絵（map）は使い回すので捨てない
  });
}

/** 銃と手を組み直す。body・kind が null なら箱の銃（?svg の簡易描画） */
function mountGun(body, kind) {
  if (gun) {
    if (flash) gun.remove(flash);
    if (flashLight) gun.remove(flashLight);
    root.remove(gun);
    disposeGun(gun);
  }
  bodyStyle = body; gunKind = kind;
  adsPos = ADS_POS;
  if (kind) {
    armMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, map: camoTexture() });
    gun = buildRealGun(kind);
  } else {
    armMat = new THREE.MeshLambertMaterial();
    const m = (color) => new THREE.MeshLambertMaterial({ color });
    const accent = m(COLOR_ACCENT);
    gun = buildGun(m(COLOR_BODY), m(COLOR_DARK), accent);
    mag = box(0.036, 0.14, 0.06, accent, 0, -0.105, -0.05, 0.12);   // マガジン
    gun.add(buildHands(m(COLOR_GLOVE)));
  }
  magHome.copy(mag.position);
  gun.add(mag);
  if (flash) gun.add(flash);
  if (flashLight) gun.add(flashLight);
  root.add(gun);
  vmSetTeam(lastTeam);
}

/**
 * 自分の見た目（人と銃）を知らせる。変わったときだけ、銃と手を組み直す。
 * 知らない名前は既定にする。?svg の簡易描画では何もしない（箱の銃のまま）
 */
export function vmSetLook(body, kind) {
  if (!root || plain) return;
  const b = URL_BODY || (BODY_STYLES[body] ? body : LOOK_DEFAULT.body);
  const k = URL_GUN || (RIFLE_KINDS[kind] ? kind : LOOK_DEFAULT.gun);
  const key = b + '|' + k;
  if (key === lookKey) return;
  lookKey = key;
  mountGun(b, k);
}

export function initViewmodel(gfx) {
  tx = fxTextures();
  plain = !!gfx.svg;
  root = new THREE.Group();

  // 銃口の光: 正面の星形（毎発ちがう形）と、前へ伸びる炎（2枚を十字に）
  const fm = (map) => new THREE.MeshBasicMaterial({
    map, color: FLASH_COLOR, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  flash = new THREE.Group();
  flashStar = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fm(tx.stars[0]));
  const tongueGeo = new THREE.PlaneGeometry(1, 1);
  tongueGeo.translate(0.5, 0, 0);                                  // 左はし（銃口）を原点に
  flashT1 = new THREE.Mesh(tongueGeo, fm(tx.tongues[0]));
  flashT2 = new THREE.Mesh(tongueGeo, flashT1.material);
  // 絵の右（先）が -z（前）へ向くように回し、そのあと銃身のまわり（z）に回す
  flashT1.rotation.order = 'ZYX'; flashT2.rotation.order = 'ZYX';
  flashT1.rotation.set(0, Math.PI / 2, 0);
  flashT2.rotation.set(0, Math.PI / 2, Math.PI / 2);
  flashGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fm(tx.glow));
  flash.add(flashGlow, flashStar, flashT1, flashT2);
  flash.position.set(0, BARREL_Y, MUZZLE_Z);
  flash.visible = false;
  // 撃った瞬間に、銃と腕を照らす光（置いたままにして強さだけ変える）
  flashLight = new THREE.PointLight(FLASH_LIGHT_COLOR, 0, FLASH_LIGHT_DISTANCE, 2);
  flashLight.position.set(0.02, 0.1, MUZZLE_Z + 0.22);

  // 連射のあとに銃口から上がる煙
  for (let i = 0; i < SMOKE_MAX; i++) {
    const mat = new THREE.SpriteMaterial({ map: tx.smoke, color: SMOKE_COLOR, transparent: true, opacity: 0, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    root.add(sprite);
    smokes.push({ sprite, mat, life: 0, vx: 0, vy: 0 });
  }

  // 銃と手。ふつうは既定の見た目で組んでおき、自分の見た目が分かったら vmSetLook で組み直す
  if (plain) mountGun(null, null); else vmSetLook(null, null);
  root.visible = false;
  gfx.vmScene.add(root);
}

export function vmFire() {
  kickV += KICK_IMPULSE;
  flashT = FLASH_TIME;
  heat = Math.min(SMOKE_HEAT_MAX, heat + 1); sinceShot = 0; smokeLeft = 0;
  if (!flash) return;
  // 毎発、形・向き・大きさを変える
  flashStar.material.map = tx.stars[(Math.random() * tx.stars.length) | 0];
  flashT1.material.map = tx.tongues[(Math.random() * tx.tongues.length) | 0];
  flashStar.rotation.z = Math.random() * Math.PI * 2;
  const s = rand(FLASH_STAR[0], FLASH_STAR[1]), l = rand(FLASH_TONGUE[0], FLASH_TONGUE[1]);
  flashStar.scale.set(s, s, 1);
  flashGlow.scale.set(s * FLASH_GLOW, s * FLASH_GLOW, 1);
  flashT1.scale.set(l, s * 0.55, 1); flashT2.scale.set(l, s * 0.55, 1);
  flashT1.rotation.z = Math.random() * Math.PI;                    // 炎の十字を、銃身のまわりに回す
  flashT2.rotation.z = flashT1.rotation.z + Math.PI / 2;
}
export function vmReloadStart() { reloadT = 0; }
export function vmReloadEnd() { reloadT = -1; }
export function vmReset() {
  kick = 0; kickV = 0; reloadT = -1; flashT = 0; heat = 0; sinceShot = 9; smokeLeft = 0;
  for (const s of smokes) { s.life = 0; s.sprite.visible = false; }
  if (flashLight) flashLight.intensity = 0;
}

/** 腕（袖）の色をチームの色にする */
export function vmSetTeam(team) {
  lastTeam = team;
  if (!armMat) return;
  if (bodyStyle) clothColor(bodyStyle, team, armMat.color);
  else armMat.color.setHex(teamColor(team)).multiplyScalar(SLEEVE_SHADE);
}

/** 銃口の位置（銃のカメラから見た座標）を out に入れる。まだ無ければ false */
export function vmMuzzle(out) {
  if (!root || !flash) return false;
  root.updateWorldMatrix(true, true);
  flash.getWorldPosition(out);
  return true;
}

/** 排きょう口の位置（銃のカメラから見た座標）を out に入れる */
export function vmEjectPort(out) {
  if (!root || !gun) return false;
  root.updateWorldMatrix(true, true);
  out.set(0.03, 0.02, -0.02);
  gun.localToWorld(out);
  return true;
}

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

function emitSmoke() {
  if (plain) return;
  const s = smokes[smokeNext]; smokeNext = (smokeNext + 1) % SMOKE_MAX;
  flash.getWorldPosition(_m);            // 銃口（root の親 = vmScene は動かないので、そのまま root の中の座標として使える）
  root.worldToLocal(_m);
  s.life = SMOKE_LIFE;
  s.vx = rand(-0.03, 0.03); s.vy = SMOKE_RISE * rand(0.7, 1.2);
  s.mat.rotation = Math.random() * Math.PI * 2;
  s.sprite.position.copy(_m);
  s.sprite.scale.set(SMOKE_SIZE[0], SMOKE_SIZE[0], 1);
  s.sprite.visible = true;
}

/**
 * @param o.visible  出すかどうか
 * @param o.adsF     ADS の度合い（0〜1）
 * @param o.sprintF  ダッシュの度合い（0〜1）
 * @param o.speed    水平の速さ（m/秒）
 * @param o.onGround 地面にいるか
 * @param o.reloading リロード中か（sim の状態）
 * @param o.duck     しゃがみの度合い（0〜1。無ければ 0）
 */
export function updateViewmodel(dt, o) {
  if (!root) return;
  root.visible = !!o.visible;
  if (!root.visible) { if (flashLight) flashLight.intensity = 0; return; }

  // 跳ねのバネ（細かく刻んで安定させる）
  let left = Math.min(dt, 0.05);
  while (left > 1e-6) {
    const h = Math.min(left, 1 / 120); left -= h;
    kickV += (-kick * KICK_STIFF - kickV * KICK_DAMP) * h;
    kick += kickV * h;
  }

  // 歩きの揺れ
  const moving = o.onGround ? Math.min(1, o.speed / cfg.player.walkSpeed) : 0;
  bob += dt * o.speed * BOB_FREQ;
  const amp = lerp(BOB_AMP, BOB_AMP_SPRINT, o.sprintF) * moving * (1 - o.adsF * 0.85);
  const bx = Math.cos(bob) * amp, by = -Math.abs(Math.sin(bob)) * amp;

  // リロード（sim が終わりを知らせるまで。知らせを取りこぼしても sim の状態で止める）
  let rl = 0, magOff = 0;
  if (reloadT >= 0) {
    if (!o.reloading && reloadT > 0.2) reloadT = -1;
    else {
      reloadT += dt;
      const t = Math.min(1, reloadT / RELOAD_SEC);
      rl = Math.sin(Math.PI * smooth(t));                           // 下げて、戻す
      const mt = t < 0.2 ? 0 : t < 0.45 ? (t - 0.2) / 0.25 : t < 0.6 ? 1 : t < 0.8 ? 1 - (t - 0.6) / 0.2 : 0;
      magOff = smooth(mt);                                          // マガジンを抜いて、差す
    }
  }
  const sF = o.sprintF * (1 - rl);
  const a = o.adsF, hip = 1 - a;
  const cr = (o.duck || 0) * hip;                                   // しゃがみの持ち方は、腰だめのときだけ

  root.position.set(
    lerp(HIP_POS[0], adsPos[0], a) + bx + SPRINT_POS[0] * sF + CROUCH_POS[0] * cr,
    lerp(HIP_POS[1], adsPos[1], a) + by + SPRINT_POS[1] * sF - RELOAD_DROP * rl + CROUCH_POS[1] * cr,
    lerp(HIP_POS[2], adsPos[2], a) + kick * 0.05 + SPRINT_POS[2] * sF + CROUCH_POS[2] * cr,
  );
  root.rotation.set(
    HIP_ROT[0] * hip + kick * KICK_PITCH * 0.05 * (1 - a * 0.6) + SPRINT_ROT[0] * sF + RELOAD_PITCH * rl,
    HIP_ROT[1] * hip + SPRINT_ROT[1] * sF,
    HIP_ROT[2] * hip + SPRINT_ROT[2] * sF + RELOAD_ROLL * rl + CROUCH_ROLL * cr,
  );
  mag.position.set(magHome.x, magHome.y - MAG_DROP * magOff, magHome.z);
  mag.visible = magOff < 0.98;

  // 銃口の光と、手元を照らす光
  if (flashT > 0) {
    const k = flashT / FLASH_TIME;
    flashT -= dt;
    flashScale = lerp(1, FLASH_ADS_MUL, a);
    flash.visible = !plain;
    flash.scale.setScalar(flashScale * (0.75 + 0.25 * k));
    flashStar.material.opacity = 0.95 * k;
    flashT1.material.opacity = 0.9 * k;
    flashGlow.material.opacity = FLASH_GLOW_OPACITY * k;
    flashLight.intensity = FLASH_LIGHT * k;
  } else {
    flash.visible = false;
    flashLight.intensity = 0;
  }

  // 連射のあとの煙（撃っている間はためるだけ。撃ちやんだら、たまったぶんだけ出す）
  sinceShot += dt;
  if (sinceShot > SMOKE_DELAY && heat >= SMOKE_HEAT_MIN && smokeLeft <= 0) { smokeLeft = heat / SMOKE_HEAT_MAX * 0.9; heat = 0; }
  if (sinceShot > SMOKE_DELAY) heat = Math.max(0, heat - SMOKE_HEAT_COOL * dt);
  if (smokeLeft > 0) {
    smokeLeft -= dt; smokeAcc += dt * SMOKE_RATE;
    while (smokeAcc >= 1) { smokeAcc -= 1; emitSmoke(); }
  }
  for (const s of smokes) {
    if (s.life <= 0) continue;
    s.life -= dt;
    if (s.life <= 0) { s.sprite.visible = false; continue; }
    const t = 1 - s.life / SMOKE_LIFE, size = lerp(SMOKE_SIZE[0], SMOKE_SIZE[1], t);
    s.sprite.position.x += s.vx * dt; s.sprite.position.y += s.vy * dt;
    s.sprite.scale.set(size, size, 1);
    s.mat.opacity = SMOKE_OPACITY * (t < 0.15 ? t / 0.15 : (1 - t) / 0.85) * (1 - a * 0.5);
  }
}
