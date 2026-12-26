// ライフルの形（リアル寄り）。自分の手元の銃（viewmodel.js）と、ほかの人が持つ銃（avatars.js）の両方で使う。
// 座標は銃の中心（機関部）が原点。前は -z、上は +y。実在の銃の写しではなく、よくある形を組んだもの。
// どの種類も、照準の線（y = SIGHT_Y）・銃身の高さ・銃口の位置・マガジンと握りの位置は同じにしてある（動きを共通にするため）。
import * as THREE from 'three';
import { Kit, rbox, cyl, tube, ball } from './geomkit.js';
import { LOOK_GUN } from '../../../shared/constants.js';

// ---- 見た目だけの数値
export const SIGHT_Y = 0.075;          // 照準の線の高さ（金属の照準）
const DOT_Y = 0.089;                   // ドットサイトの赤い点の高さ（わくの中央）
export const BARREL_Y = 0.012;         // 銃身の軸の高さ
export const MUZZLE_Z = -0.69;         // 銃口の先
export const MAG_POS = [0, -0.105, -0.05], MAG_ROT_X = 0.12;
const BLK = 0x30333a, BLK2 = 0x3d4149, STEEL = 0x565b64, DARK = 0x121316, RUBBER = 0x1c1d20;
const POLY = 0x34373d, TAN = 0x9a8262, TAN2 = 0x7c6846;
const WOOD = 0x8a5429, WOOD2 = 0x6d411e, BLUED = 0x333842;
const RAIL_STEP = 0.0125;

/** 使える種類。label は人に見せる名前 */
export const RIFLE_KINDS = {
  [LOOK_GUN.CARBINE]: { label: '黒いカービン（金属の照準）' },
  [LOOK_GUN.TAN]: { label: '砂色のカービン（ドットサイト）' },
  [LOOK_GUN.WOOD]: { label: '木と鉄のライフル' },
};

function rail(k, z0, z1, y, c) {
  k.add(rbox(0.021, 0.010, z1 - z0, 0.002), { p: [0, y, (z0 + z1) / 2], c });
  for (let z = z0 + RAIL_STEP / 2; z < z1; z += RAIL_STEP) k.add(new THREE.BoxGeometry(0.0225, 0.006, 0.0065), { p: [0, y + 0.007, z], c });
}

function triggerGroup(k, c) {
  k.add(rbox(0.012, 0.005, 0.072, 0.002), { p: [0, -0.064, 0.052], c });            // 用心金（下）
  k.add(rbox(0.012, 0.022, 0.005, 0.002), { p: [0, -0.055, 0.017], c });            // 用心金（前）
  k.add(rbox(0.006, 0.022, 0.007, 0.002), { p: [0, -0.05, 0.058], r: [0.35, 0, 0], c: DARK });   // 引き金
}

function buildCarbine(tan) {
  const m = new Kit(), f = new Kit();
  const FURN = tan ? TAN : POLY, FURN2 = tan ? TAN2 : BLK2;
  // 機関部（上・下）とマガジンの差し口
  m.add(rbox(0.044, 0.052, 0.30, 0.009), { p: [0, 0.012, 0], c: BLK });
  m.add(rbox(0.040, 0.042, 0.215, 0.006), { p: [0, -0.03, 0.035], c: BLK });
  m.add(rbox(0.041, 0.072, 0.078, 0.006), { p: [0, -0.05, -0.052], r: [0.06, 0, 0], c: BLK });
  m.add(rbox(0.036, 0.02, 0.05, 0.005), { p: [0, -0.024, 0.16], c: BLK });           // 後ろの受け
  // 右側: 排きょう口・ふた・ボルトを押すつまみ・薬きょうよけ
  m.add(rbox(0.003, 0.021, 0.062, 0.001), { p: [0.0222, 0.016, -0.03], c: DARK });
  m.add(rbox(0.004, 0.011, 0.066, 0.001), { p: [0.0232, -0.003, -0.03], c: BLK2 });
  m.add(rbox(0.012, 0.022, 0.024, 0.005), { p: [0.022, 0.016, 0.032], c: BLK });
  m.add(ball(0.0075, 10, 6), { p: [0.025, 0.014, 0.068], c: BLK2 });
  m.add(cyl(0.0055, 0.0055, 0.006, 10), { p: [0.0215, -0.03, -0.004], r: [0, 0, Math.PI / 2], c: BLK2 });
  // 左側: ボルト止め・切りかえレバー
  m.add(rbox(0.004, 0.03, 0.012, 0.0015), { p: [-0.0215, -0.012, -0.016], c: BLK2 });
  m.add(cyl(0.0065, 0.0065, 0.006, 10), { p: [-0.021, -0.03, 0.086], r: [0, 0, Math.PI / 2], c: BLK2 });
  m.add(rbox(0.004, 0.006, 0.022, 0.0015), { p: [-0.0235, -0.03, 0.075], c: BLK2 });
  for (const z of [-0.005, 0.125]) for (const s of [-1, 1]) m.add(cyl(0.003, 0.003, 0.002, 8), { p: [s * 0.0205, -0.03, z], r: [0, 0, Math.PI / 2], c: STEEL });
  // 引き手
  m.add(rbox(0.032, 0.008, 0.022, 0.002), { p: [0, 0.036, 0.156], c: BLK2 });
  // 上のレール（機関部からハンドガードの先まで）
  rail(m, -0.45, 0.148, 0.043, BLK2);
  // ハンドガード（八角の筒）と、肉抜きの穴
  f.add(tube(0.0295, 0.0295, 0.30, 8), { p: [0, 0.010, -0.30], r: [0, 0, Math.PI / 8], c: FURN });
  f.add(tube(0.031, 0.031, 0.012, 8), { p: [0, 0.010, -0.156], r: [0, 0, Math.PI / 8], c: FURN2 });
  f.add(tube(0.0305, 0.0305, 0.008, 8), { p: [0, 0.010, -0.447], r: [0, 0, Math.PI / 8], c: FURN2 });
  for (const z of [-0.215, -0.30, -0.385]) {
    for (const ang of [0, Math.PI, Math.PI / 4, Math.PI * 3 / 4, -Math.PI / 2]) {
      const x = Math.cos(ang) * 0.0272, y = 0.010 - Math.sin(ang) * 0.0272;
      f.add(rbox(0.004, 0.009, 0.042, 0.0015), { p: [x, y, z], r: [0, 0, -ang], c: DARK });
    }
  }
  // 銃身・ガスの部品・銃口
  m.add(tube(0.0085, 0.0085, 0.19, 12), { p: [0, BARREL_Y, -0.545], c: STEEL });
  m.add(tube(0.013, 0.013, 0.028, 12), { p: [0, BARREL_Y, -0.47], c: BLK2 });
  m.add(tube(0.0135, 0.0135, 0.006, 12), { p: [0, BARREL_Y, -0.637], c: BLK2 });
  m.add(tube(0.0115, 0.0125, 0.05, 12), { p: [0, BARREL_Y, -0.665], c: BLK });
  for (let i = 0; i < 3; i++) m.add(new THREE.BoxGeometry(0.026, 0.0032, 0.03), { p: [0, BARREL_Y, -0.669], r: [0, 0, i * Math.PI / 3], c: DARK });
  m.add(tube(0.006, 0.006, 0.002, 10), { p: [0, BARREL_Y, MUZZLE_Z - 0.0005], c: DARK });
  // 握り・引き金まわり
  f.add(rbox(0.032, 0.10, 0.046, 0.011), { p: [0, -0.09, 0.12], r: [0.3, 0, 0], c: FURN });
  f.add(rbox(0.033, 0.012, 0.05, 0.005), { p: [0, -0.137, 0.135], r: [0.3, 0, 0], c: FURN2 });
  triggerGroup(m, BLK2);
  // ストック（筒＋伸び縮みする肩当て）
  m.add(tube(0.0135, 0.0135, 0.21, 12), { p: [0, 0.004, 0.255], c: BLK2 });
  m.add(tube(0.0175, 0.0175, 0.012, 12), { p: [0, 0.004, 0.158], c: STEEL });
  f.add(rbox(0.034, 0.05, 0.16, 0.011), { p: [0, -0.004, 0.305], c: FURN });
  f.add(rbox(0.030, 0.05, 0.09, 0.009), { p: [0, -0.045, 0.345], r: [-0.42, 0, 0], c: FURN });
  f.add(rbox(0.038, 0.112, 0.022, 0.008), { p: [0, -0.03, 0.395], c: RUBBER });
  f.add(rbox(0.006, 0.012, 0.03, 0.002), { p: [0, -0.034, 0.262], c: FURN2 });       // 長さを変えるレバー

  let lens = null, dot = null, adsZ = -0.48, sightY = SIGHT_Y;
  if (!tan) {
    // 金属の照準（前: 柱と左右の守り、後ろ: 左右の柱のあいだから見る）
    m.add(rbox(0.020, 0.012, 0.026, 0.002), { p: [0, 0.059, -0.42], c: BLK2 });
    m.add(new THREE.BoxGeometry(0.0034, 0.02, 0.0034), { p: [0, SIGHT_Y - 0.01, -0.42], c: DARK });
    for (const s of [-1, 1]) m.add(rbox(0.003, 0.024, 0.014, 0.001), { p: [s * 0.0105, 0.07, -0.42], r: [0, 0, -s * 0.12], c: BLK2 });
    m.add(rbox(0.026, 0.012, 0.03, 0.002), { p: [0, 0.059, 0.11], c: BLK2 });
    for (const s of [-1, 1]) m.add(rbox(0.006, 0.018, 0.008, 0.001), { p: [s * 0.0118, SIGHT_Y - 0.004, 0.11], c: DARK });
    m.add(rbox(0.008, 0.008, 0.012, 0.003), { p: [0.018, 0.06, 0.11], c: BLK2 });     // 調整つまみ
  } else {
    // ドットサイト（わくの中のレンズに赤い点）。たたんだ予備の照準を前に置く
    m.add(rbox(0.032, 0.013, 0.058, 0.003), { p: [0, 0.0595, 0.03], c: BLK });
    for (const s of [-1, 1]) m.add(rbox(0.005, 0.046, 0.04, 0.002), { p: [s * 0.0255, 0.089, 0.03], c: BLK });
    m.add(rbox(0.056, 0.005, 0.044, 0.002), { p: [0, 0.1135, 0.03], c: BLK });
    for (const s of [-1, 1]) m.add(rbox(0.006, 0.01, 0.012, 0.002), { p: [s * 0.031, 0.075, 0.03], c: BLK2 });
    m.add(rbox(0.02, 0.007, 0.03, 0.002), { p: [0, 0.057, -0.42], c: BLK2 });
    lens = { w: 0.046, h: 0.044, pos: [0, DOT_Y, 0.03] };
    dot = { r: 0.0011, pos: [0, DOT_Y, 0.0306] };
    adsZ = -0.34; sightY = DOT_Y;
  }

  // マガジン（中心が原点。少しだけ前へ反っている）
  const g = new Kit();
  const MAGC = tan ? TAN2 : BLK2;
  g.add(rbox(0.027, 0.085, 0.06, 0.006), { p: [0, 0.035, 0], c: MAGC });
  g.add(rbox(0.027, 0.085, 0.06, 0.006), { p: [0, -0.04, -0.006], r: [0.14, 0, 0], c: MAGC });
  for (const y of [-0.005, -0.03, -0.055]) g.add(rbox(0.0285, 0.004, 0.05, 0.001), { p: [0, y, -0.003 - (0.035 - y) * 0.05], r: [0.08, 0, 0], c: tan ? TAN : BLK });
  g.add(rbox(0.03, 0.008, 0.064, 0.003), { p: [0, -0.083, -0.012], r: [0.14, 0, 0], c: tan ? TAN : BLK });
  return { metal: m.build(), furn: f.build(), mag: g.build(), lens, dot, adsZ, sightY, wood: false };
}

function buildWood() {
  const m = new Kit(), f = new Kit();
  // 機関部（箱）と、上の丸いふた
  m.add(rbox(0.042, 0.058, 0.28, 0.005), { p: [0, 0.002, 0.03], c: BLUED });
  m.add(tube(0.0205, 0.0205, 0.24, 12), { p: [0, 0.03, 0.04], s: [1, 0.72, 1], c: BLUED });
  for (let z = -0.04; z < 0.13; z += 0.028) m.add(rbox(0.036, 0.004, 0.006, 0.001), { p: [0, 0.0445, z], c: BLK2 });
  m.add(rbox(0.036, 0.03, 0.03, 0.006), { p: [0, 0.02, 0.165], c: BLUED });
  // 右側: ボルトの取っ手・切りかえレバー
  m.add(rbox(0.003, 0.012, 0.11, 0.001), { p: [0.0222, 0.012, 0.0], c: DARK });
  m.add(cyl(0.0055, 0.0045, 0.03, 8), { p: [0.036, 0.012, -0.03], r: [0, 0, Math.PI / 2], c: STEEL });
  m.add(rbox(0.003, 0.014, 0.10, 0.001), { p: [0.0228, -0.008, 0.07], r: [-0.08, 0, 0], c: BLK2 });
  for (const z of [0.0, 0.11]) for (const s of [-1, 1]) m.add(cyl(0.0035, 0.0035, 0.002, 8), { p: [s * 0.0215, -0.012, z], r: [0, 0, Math.PI / 2], c: STEEL });
  // マガジンの差し口の前後
  m.add(rbox(0.036, 0.02, 0.03, 0.004), { p: [0, -0.036, -0.10], c: BLUED });
  // 後ろの照準（台と板）。板の後ろはしの切り欠きから前の柱を見る
  m.add(rbox(0.03, 0.022, 0.05, 0.004), { p: [0, 0.048, -0.125], c: BLUED });
  m.add(rbox(0.016, 0.005, 0.085, 0.001), { p: [0, 0.062, -0.15], r: [0.03, 0, 0], c: BLK2 });
  for (const s of [-1, 1]) m.add(new THREE.BoxGeometry(0.006, 0.012, 0.005), { p: [s * 0.0058, SIGHT_Y - 0.006, -0.108], c: DARK });
  // ガスの筒と、木のハンドガード（上・下）
  m.add(tube(0.0105, 0.0105, 0.27, 10), { p: [0, 0.041, -0.275], c: BLUED });
  f.add(tube(0.0195, 0.0205, 0.16, 12), { p: [0, 0.038, -0.245], s: [1, 0.85, 1], c: WOOD });
  f.add(rbox(0.046, 0.046, 0.21, 0.014), { p: [0, 0.0, -0.255], c: WOOD });
  f.add(rbox(0.048, 0.02, 0.07, 0.008), { p: [0, -0.012, -0.24], c: WOOD2 });
  m.add(rbox(0.05, 0.05, 0.012, 0.004), { p: [0, 0.004, -0.365], c: BLUED });
  m.add(rbox(0.05, 0.052, 0.012, 0.004), { p: [0, 0.006, -0.148], c: BLUED });
  // 銃身・ガスの取り出し口・前の照準の塔・銃口・そうじ棒
  m.add(tube(0.0085, 0.0085, 0.33, 12), { p: [0, BARREL_Y, -0.52], c: STEEL });
  m.add(rbox(0.022, 0.046, 0.032, 0.005), { p: [0, 0.027, -0.415], c: BLUED });
  m.add(rbox(0.018, 0.02, 0.024, 0.004), { p: [0, 0.022, -0.60], c: BLUED });
  m.add(rbox(0.008, 0.03, 0.016, 0.002), { p: [0, 0.045, -0.60], c: BLUED });
  m.add(new THREE.BoxGeometry(0.0034, 0.016, 0.0034), { p: [0, SIGHT_Y - 0.008, -0.60], c: DARK });
  for (const s of [-1, 1]) m.add(rbox(0.003, 0.02, 0.016, 0.001), { p: [s * 0.0095, 0.07, -0.60], r: [0, 0, -s * 0.2], c: BLUED });
  m.add(tube(0.0115, 0.012, 0.035, 12), { p: [0, BARREL_Y, -0.6725], c: BLUED });
  m.add(tube(0.006, 0.006, 0.002, 10), { p: [0, BARREL_Y, MUZZLE_Z - 0.0005], c: DARK });
  m.add(tube(0.003, 0.003, 0.29, 6), { p: [0, -0.008, -0.51], c: STEEL });
  // 握り・引き金まわり
  f.add(rbox(0.03, 0.098, 0.042, 0.011), { p: [0, -0.088, 0.12], r: [0.3, 0, 0], c: WOOD });
  triggerGroup(m, BLUED);
  // 木のストックと、鉄の肩当て
  f.add(rbox(0.034, 0.05, 0.10, 0.013), { p: [0, -0.008, 0.215], r: [-0.1, 0, 0], c: WOOD });
  f.add(rbox(0.036, 0.086, 0.17, 0.015), { p: [0, -0.036, 0.315], r: [-0.13, 0, 0], c: WOOD });
  f.add(rbox(0.037, 0.03, 0.12, 0.012), { p: [0, -0.06, 0.33], r: [-0.3, 0, 0], c: WOOD2 });
  m.add(rbox(0.039, 0.112, 0.012, 0.004), { p: [0, -0.048, 0.402], r: [-0.13, 0, 0], c: BLUED });
  m.add(rbox(0.006, 0.02, 0.012, 0.002), { p: [-0.02, -0.02, 0.34], c: STEEL });      // 負いひもの金具

  // マガジン（長くて、前へ大きく反っている）
  const g = new Kit();
  let y = 0.058, z = 0.0, a = 0.0;
  for (let i = 0; i < 5; i++) {
    g.add(rbox(0.028, 0.046, 0.058, 0.006), { p: [0, y, z], r: [a, 0, 0], c: BLUED });
    if (i > 0) g.add(rbox(0.0295, 0.004, 0.05, 0.001), { p: [0, y + 0.018, z + 0.004], r: [a, 0, 0], c: BLK2 });
    a += 0.13; y -= 0.036 * Math.cos(a); z -= 0.036 * Math.sin(a);
  }
  return { metal: m.build(), furn: f.build(), mag: g.build(), lens: null, dot: null, adsZ: -0.48, sightY: SIGHT_Y, wood: true };
}

/**
 * 銃の形を作る。
 * → { metal, furn, mag: BufferGeometry（頂点ごとに色。mag は中心が原点）, lens, dot（ドットサイトのレンズと点。無ければ null）,
 *     adsZ（構えたときの前後の位置）, sightY（照準の線の高さ）, wood }
 */
export function buildRifle(kind) {
  if (kind === LOOK_GUN.WOOD) return buildWood();
  return buildCarbine(kind === LOOK_GUN.TAN);
}

/** 銃の材質（金属の部分と、握り・ストックなどの部分） */
export function rifleMaterials(wood) {
  return {
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.3 }),
    furn: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: wood ? 0.55 : 0.82, metalness: 0 }),
  };
}

/** URL の ?gun=名前 を読む（確認用: 全員の銃をその見た目で描く）。無い・知らない名前なら null */
export function rifleKindFromUrl() {
  if (typeof location === 'undefined') return null;
  const m = /[?&]gun=([a-z0-9_-]+)/i.exec(location.search || '');
  return m && RIFLE_KINDS[m[1]] ? m[1] : null;
}
