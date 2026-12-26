// 人の形（リアル寄り）。avatars.js の骨組み（腰・胴・頭・腕・脚の置き方）はそのままに、部品の形と材質だけを入れかえる。
// 大きさは avatars.js の骨の長さに合わせてある。向きは前が -z、右が +x、上が +y。
import * as THREE from 'three';
import { Kit, rbox, cyl, ball, loft } from './geomkit.js';
import { teamColor } from './colors.js';
import { LOOK_BODY } from '../../../shared/constants.js';

// ---- 見た目だけの数値
/**
 * 装備の種類。
 *   cloth: 服の色の決め方（team = チームの色をどれだけ残すか 0〜1、base = 混ぜる色、gain = 明るさ）
 *   gear / gear2: ベスト・ポーチ・ヘルメットの色   boot / glove: くつと手袋   face: 顔を出すか（false なら目出し帽）
 */
export const BODY_STYLES = {
  [LOOK_BODY.FIELD]: {
    label: '迷彩の戦闘服（チームの色は腕章と帯）',
    cloth: { team: 0.12, base: 0x7c7d68, gain: 0.86 }, gear: 0x857354, gear2: 0x66583f, helmet: 0x77684c,
    boot: 0x54422f, glove: 0x39342b, face: true, accentGain: 1.0,
  },
  [LOOK_BODY.BLACK]: {
    label: '黒い特殊部隊（チームの色は腕章と帯だけ）',
    cloth: { team: 0.0, base: 0x40444c, gain: 1.0 }, gear: 0x2b2e34, gear2: 0x383c43, helmet: 0x30333a,
    boot: 0x1d1e21, glove: 0x222428, face: false, accentGain: 1.15,
  },
  [LOOK_BODY.TEAM]: {
    label: 'チームの色の戦闘服（見分けやすい）',
    cloth: { team: 0.80, base: 0x565a60, gain: 0.8 }, gear: 0x343840, gear2: 0x42474f, helmet: null,
    boot: 0x1a1b1e, glove: 0x212327, face: true, accentGain: 1.0,
  },
};
const SKIN = 0xd2a882, SKIN2 = 0xb98f6c, LENS = 0x1a2630, STRAP = 0x202226, MASK = 0x33363c;
const SHADE_POCKET = 0.82, SHADE_SEAM = 0.68;       // 服の上のポケットやぬい目を、どれだけ暗くするか
const SHADOW_R = 0.55, SHADOW_OPACITY = 0.42;       // 足もとの影（丸いぼかし）
const CAMO_SIZE = 128, CAMO_REPEAT = [3, 2];
const gray = (v) => new THREE.Color(v, v, v).getHex();

/** URL の ?body=名前 を読む（確認用: 全員をその見た目で描く）。無い・知らない名前なら null */
export function bodyStyleFromUrl() {
  if (typeof location === 'undefined') return null;
  const m = /[?&]body=([a-z0-9_-]+)/i.exec(location.search || '');
  return m && BODY_STYLES[m[1]] ? m[1] : null;
}

const _a = new THREE.Color(), _b = new THREE.Color();
/** 服の色（チームごと） */
export function clothColor(style, team, out = new THREE.Color()) {
  const c = BODY_STYLES[style].cloth;
  _a.setHex(teamColor(team)); _b.setHex(c.base);
  return out.copy(_b).lerp(_a, c.team).multiplyScalar(c.gain);
}
/** 腕章・帯の色（チームの色そのまま） */
export function accentColor(style, team, out = new THREE.Color()) {
  return out.setHex(teamColor(team)).multiplyScalar(BODY_STYLES[style].accentGain);
}

let camoTex = null, shadowTex = null;
/** 服のまだら模様（明るさだけの絵。服の色に掛けて使う） */
export function camoTexture() {
  if (camoTex) return camoTex;
  const c = document.createElement('canvas');
  c.width = CAMO_SIZE; c.height = CAMO_SIZE;
  const g = c.getContext('2d');
  g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, CAMO_SIZE, CAMO_SIZE);
  // 決まった乱数（毎回同じ模様にする）
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const tones = ['#b6b6b6', '#ffffff', '#a2a2a2', '#cccccc'];
  for (let i = 0; i < 46; i++) {
    g.fillStyle = tones[i % tones.length];
    const x = rnd() * CAMO_SIZE, y = rnd() * CAMO_SIZE, r = 6 + rnd() * 13;
    // はしをまたぐ模様は、反対側にも描いて、つなぎ目が見えないようにする
    for (const ox of [-CAMO_SIZE, 0, CAMO_SIZE]) for (const oy of [-CAMO_SIZE, 0, CAMO_SIZE]) {
      g.beginPath();
      g.ellipse(x + ox, y + oy, r, r * (0.45 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }
  camoTex = new THREE.CanvasTexture(c);
  camoTex.colorSpace = THREE.NoColorSpace;      // 明るさの倍率としてそのまま使う
  camoTex.wrapS = camoTex.wrapT = THREE.RepeatWrapping;
  camoTex.repeat.set(CAMO_REPEAT[0], CAMO_REPEAT[1]);
  return camoTex;
}
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.45, 'rgba(0,0,0,0.6)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

// ---- 部品の形（種類ごとに1回だけ作って、全員で使い回す）
const cache = new Map();

function torsoParts(st) {
  const cloth = new Kit(), gear = new Kit(), accent = new Kit();
  // 胴（腰が原点。首の付け根は y = 0.50）
  cloth.add(loft([
    [-0.03, 0.158, 0.108, 0, 0, 2.5], [0.06, 0.160, 0.11, 0, 0, 2.5], [0.17, 0.168, 0.116, 0, 0, 2.4],
    [0.29, 0.190, 0.128, 0, -0.006, 2.4], [0.38, 0.202, 0.124, 0, -0.004, 2.3], [0.435, 0.172, 0.104, 0, 0, 2.2],
    [0.475, 0.085, 0.075, 0, 0, 2], [0.50, 0.058, 0.058, 0, 0, 2],
  ], 16));
  for (const s of [-1, 1]) cloth.add(ball(0.066, 12, 8), { p: [s * 0.218, 0.405, 0], s: [1, 0.95, 1.05] });
  // ベスト（前後の板と、わき腹の帯・肩ひも）
  gear.add(rbox(0.275, 0.285, 0.055, 0.022), { p: [0, 0.275, -0.112], c: st.gear });
  gear.add(rbox(0.27, 0.285, 0.05, 0.022), { p: [0, 0.275, 0.112], c: st.gear });
  gear.add(rbox(0.37, 0.115, 0.248, 0.05), { p: [0, 0.18, 0], c: st.gear2 });
  for (const s of [-1, 1]) {
    gear.add(rbox(0.058, 0.022, 0.15, 0.009), { p: [s * 0.098, 0.452, 0], c: st.gear2 });
    gear.add(rbox(0.058, 0.06, 0.022, 0.009), { p: [s * 0.098, 0.425, -0.078], r: [0.5, 0, 0], c: st.gear2 });
    gear.add(rbox(0.058, 0.06, 0.022, 0.009), { p: [s * 0.098, 0.425, 0.078], r: [-0.5, 0, 0], c: st.gear2 });
  }
  // 前: マガジンのポーチ3つ、胸の小物入れ
  for (const x of [-0.088, 0, 0.088]) {
    gear.add(rbox(0.076, 0.125, 0.042, 0.012), { p: [x, 0.185, -0.152], c: st.gear2 });
    gear.add(rbox(0.078, 0.04, 0.046, 0.01), { p: [x, 0.235, -0.153], c: st.gear });
    gear.add(rbox(0.05, 0.03, 0.03, 0.006), { p: [x, 0.262, -0.146], c: 0x1b1c1f });
  }
  gear.add(rbox(0.15, 0.07, 0.026, 0.01), { p: [0, 0.355, -0.146], c: st.gear2 });
  // 左肩の無線機とアンテナ、背中の荷物、腰のベルトと小物
  gear.add(rbox(0.05, 0.11, 0.042, 0.01), { p: [-0.155, 0.235, 0.035], c: 0x1b1c1f });
  gear.add(cyl(0.004, 0.005, 0.2, 6), { p: [-0.155, 0.385, 0.045], r: [-0.1, 0, 0.06], c: 0x121315 });
  gear.add(rbox(0.21, 0.27, 0.07, 0.028), { p: [0, 0.27, 0.168], c: st.gear2 });
  gear.add(rbox(0.16, 0.08, 0.04, 0.016), { p: [0, 0.2, 0.215], c: st.gear });
  gear.add(rbox(0.352, 0.05, 0.242, 0.035), { p: [0, 0.035, 0], c: 0x1e1f23 });
  gear.add(rbox(0.05, 0.022, 0.012, 0.004), { p: [0, 0.035, -0.118], c: 0x55585e });
  gear.add(rbox(0.07, 0.09, 0.05, 0.014), { p: [-0.15, 0.0, 0.07], c: st.gear2 });
  // チームの印（背中と胸の札）
  accent.add(rbox(0.11, 0.05, 0.008, 0.003), { p: [0, 0.355, 0.2045] });
  accent.add(rbox(0.07, 0.035, 0.008, 0.003), { p: [0.055, 0.36, -0.1605] });
  return { cloth: cloth.build(), gear: gear.build(), accent: accent.build() };
}

function headParts(st, HEAD_UP) {
  const gear = new Kit(), accent = new Kit();
  const y0 = HEAD_UP;                                   // 頭の中心
  const skin = st.face ? SKIN : MASK;
  gear.add(cyl(0.05, 0.056, 0.1, 10), { p: [0, 0.035, 0.004], c: st.face ? SKIN2 : MASK });      // 首
  gear.add(ball(0.1, 14, 10), { p: [0, y0 - 0.005, 0], s: [0.93, 1.14, 1.04], c: skin });        // 頭
  if (st.face) {
    gear.add(rbox(0.024, 0.034, 0.03, 0.01), { p: [0, y0 - 0.03, -0.1], c: SKIN });               // 鼻
    gear.add(rbox(0.13, 0.05, 0.06, 0.022), { p: [0, y0 - 0.075, -0.06], c: SKIN2 });             // あご
  }
  // ヘルメット（耳の上で切れた形）と、横のレール・前の金具・あごひも
  const hc = st.helmet;
  const helmetRings = [
    [y0 - 0.01, 0.128, 0.142, 0, 0.014, 2.2], [y0 + 0.035, 0.135, 0.150, 0, 0.014, 2.2], [y0 + 0.08, 0.124, 0.138, 0, 0.012, 2.1],
    [y0 + 0.115, 0.092, 0.104, 0, 0.01, 2], [y0 + 0.136, 0.042, 0.048, 0, 0.008, 2],
  ];
  const helmet = new Kit();
  helmet.add(loft(helmetRings, 16));
  for (const s of [-1, 1]) {
    gear.add(rbox(0.012, 0.03, 0.1, 0.004), { p: [s * 0.134, y0 + 0.03, 0.02], c: 0x17181b });
    gear.add(rbox(0.008, 0.11, 0.012, 0.003), { p: [s * 0.108, y0 - 0.06, -0.02], r: [0.25, 0, s * 0.12], c: STRAP });
    // 通信用のヘッドセット
    gear.add(cyl(0.036, 0.036, 0.03, 12), { p: [s * 0.108, y0 - 0.012, 0.012], r: [0, 0, Math.PI / 2], c: 0x1c1d20 });
  }
  gear.add(rbox(0.045, 0.042, 0.014, 0.004), { p: [0, y0 + 0.06, -0.14], c: 0x17181b });
  gear.add(rbox(0.05, 0.016, 0.03, 0.006), { p: [0, y0 - 0.115, -0.07], c: STRAP });
  gear.add(cyl(0.004, 0.004, 0.09, 6), { p: [-0.085, y0 - 0.06, -0.07], r: [1.1, 0, 0.5], c: 0x121315 });     // マイク
  // ゴーグル（わくとレンズ）と、後ろへ回るひも
  gear.add(rbox(0.186, 0.072, 0.044, 0.024), { p: [0, y0 + 0.012, -0.09], c: STRAP });
  gear.add(rbox(0.162, 0.05, 0.03, 0.018), { p: [0, y0 + 0.012, -0.102], c: LENS });
  // チームの帯（ヘルメットを一周）
  accent.add(loft([[y0 + 0.022, 0.1375, 0.1525, 0, 0.014, 2.2], [y0 + 0.046, 0.1368, 0.1518, 0, 0.014, 2.2]], 16, false, false));
  return { gear: gear.build(), helmet: helmet.build(), accent: accent.build(), helmetColor: hc };
}

function hipsParts(st) {
  const cloth = new Kit(), gear = new Kit();
  cloth.add(loft([[-0.1, 0.135, 0.102, 0, 0, 2.4], [-0.03, 0.178, 0.12, 0, 0, 2.4], [0.05, 0.170, 0.114, 0, 0, 2.4], [0.09, 0.16, 0.108, 0, 0, 2.4]], 14));
  gear.add(rbox(0.06, 0.15, 0.075, 0.018), { p: [0.19, -0.075, -0.01], c: 0x1c1d20 });            // 右の太もものホルスター
  gear.add(rbox(0.03, 0.06, 0.03, 0.008), { p: [0.196, -0.005, -0.015], c: 0x101113 });
  gear.add(rbox(0.09, 0.1, 0.06, 0.02), { p: [-0.13, -0.02, 0.085], c: st.gear2 });                // 左うしろのポーチ
  return { cloth: cloth.build(), gear: gear.build() };
}

/** 骨に沿う部品（腕・脚）。y = -len/2 が付け根、+len/2 が先。前は -z */
function limbParts(st, L) {
  const P = {};
  const seg = (rings, n = 12) => loft(rings, n);
  // 上腕（そで）と、チームの腕章
  {
    const k = new Kit(), acc = new Kit(), h = L.upperArm / 2;
    k.add(seg([[-h - 0.01, 0.054, 0.056], [-h + 0.05, 0.064, 0.066], [0, 0.059, 0.06], [h - 0.03, 0.051, 0.052], [h + 0.012, 0.047, 0.048]]));
    
    acc.add(loft([[-h + 0.085, 0.0645, 0.066], [-h + 0.135, 0.062, 0.0635]], 12, false, false));
    P.upperArm = k.build(); P.armband = acc.build();
  }
  // 前腕と、手袋のそで口
  {
    const k = new Kit(), g = new Kit(), h = L.foreArm / 2;
    k.add(seg([[-h - 0.012, 0.047, 0.048], [-h + 0.05, 0.052, 0.053], [h - 0.07, 0.043, 0.044], [h - 0.02, 0.038, 0.039]]));
    g.add(seg([[h - 0.045, 0.040, 0.041], [h + 0.005, 0.037, 0.038]]), { c: st.glove });
    P.foreArm = k.build(); P.cuff = g.build();
  }
  // 手（銃の向きに合わせて置く。右手は握りを包む、左手は下から支える）
  {
    const r = new Kit(), l = new Kit(), c = st.glove, c2 = 0x3c3f45;
    r.add(rbox(0.058, 0.086, 0.066, 0.02), { p: [0.006, 0.004, 0.004], r: [0.3, 0, 0], c });
    r.add(rbox(0.02, 0.07, 0.04, 0.008), { p: [-0.02, 0.0, -0.022], r: [0.3, 0, 0], c });
    r.add(rbox(0.018, 0.02, 0.05, 0.008), { p: [-0.022, 0.036, -0.012], c });
    r.add(rbox(0.016, 0.016, 0.05, 0.007), { p: [0.022, 0.04, -0.04], c });
    r.add(rbox(0.03, 0.02, 0.04, 0.007), { p: [0.03, 0.012, 0.02], r: [0.3, 0, 0], c: c2 });
    l.add(rbox(0.074, 0.036, 0.09, 0.016), { p: [0, -0.008, 0], c });
    l.add(rbox(0.022, 0.056, 0.088, 0.01), { p: [0.036, 0.024, 0], r: [0, 0, 0.2], c });
    l.add(rbox(0.02, 0.05, 0.03, 0.009), { p: [-0.037, 0.02, 0.022], r: [0, 0, -0.2], c });
    l.add(rbox(0.014, 0.02, 0.08, 0.005), { p: [0.047, 0.004, 0], c: c2 });
    P.handR = r.build(); P.handL = l.build();
  }
  // 太もも（左右でポケットの側が逆。side = +1 は部品の +x 側につく）
  for (const side of [-1, 1]) {
    const k = new Kit(), h = L.thigh / 2;
    k.add(seg([[-h - 0.02, 0.088, 0.096], [-h + 0.07, 0.097, 0.104], [0, 0.088, 0.093], [h - 0.05, 0.072, 0.076], [h + 0.012, 0.065, 0.069]], 14));
    k.add(rbox(0.03, 0.13, 0.115, 0.012), { p: [side * 0.082, 0.01, 0.0], c: gray(SHADE_POCKET) });
    k.add(rbox(0.032, 0.035, 0.118, 0.008), { p: [side * 0.083, -0.045, 0.0], c: gray(SHADE_SEAM) });
    P[side < 0 ? 'thighA' : 'thighB'] = k.build();
  }
  // すね（ズボンのすそ）と、ひざ当て・くつの筒
  {
    const k = new Kit(), g = new Kit(), h = L.shin / 2;
    k.add(seg([[-h - 0.012, 0.067, 0.071], [-h + 0.09, 0.07, 0.08, 0, 0.008], [h - 0.13, 0.058, 0.062, 0, 0.004], [h - 0.085, 0.062, 0.064]], 14));
    g.add(rbox(0.108, 0.115, 0.05, 0.024), { p: [0, -h + 0.005, -0.064], c: st.gear });
    g.add(rbox(0.09, 0.06, 0.03, 0.012), { p: [0, -h + 0.005, -0.082], c: st.gear2 });
    g.add(rbox(0.14, 0.022, 0.12, 0.01), { p: [0, -h + 0.045, -0.008], c: STRAP });
    g.add(loft([[h - 0.105, 0.058, 0.061], [h - 0.02, 0.052, 0.057], [h + 0.02, 0.05, 0.058]], 12), { c: st.boot });
    P.shin = k.build(); P.shinGear = g.build();
  }
  // くつ（中心は足の箱の中心。前は -z）
  {
    const k = new Kit(), F = L.foot;
    k.add(rbox(F[0] + 0.002, 0.066, F[2] - 0.035, 0.016), { p: [0, 0.006, 0.014], c: st.boot });
    k.add(ball(0.055, 10, 6), { p: [0, -0.004, -F[2] / 2 + 0.058], s: [1.0, 0.72, 1.1], c: st.boot });
    k.add(rbox(0.094, 0.07, 0.105, 0.032), { p: [0, 0.045, F[2] / 2 - 0.075], c: st.boot });
    k.add(rbox(F[0] + 0.006, 0.018, F[2] - 0.012, 0.007), { p: [0, -F[1] / 2 + 0.009, 0.004], c: 0x1d1e20 });
    P.foot = k.build();
  }
  return P;
}

/**
 * その種類の部品一式。L = avatars.js の骨の長さ { upperArm, foreArm, thigh, shin, foot: [幅, 高さ, 奥行き], headUp }
 */
export function soldierParts(style, L) {
  if (cache.has(style)) return cache.get(style);
  const st = BODY_STYLES[style];
  const parts = { torso: torsoParts(st), head: headParts(st, L.headUp), hips: hipsParts(st), limb: limbParts(st, L) };
  cache.set(style, parts);
  return parts;
}

let sharedGear = null;
/** 全員で使い回す材質（装備。色は形のほうに持たせてある） */
export function gearMaterial() {
  if (!sharedGear) sharedGear = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02 });
  return sharedGear;
}

/** 1人ぶんの材質（チームの色が入るもの）。→ { cloth, accent, helmet }。使い終わったら dispose する */
export function soldierMaterials(style, team) {
  const st = BODY_STYLES[style];
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, map: camoTexture() });
  const accent = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0, emissiveIntensity: 0.25 });
  const helmet = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.02, map: camoTexture() });
  const m = { cloth, accent, helmet, style };
  setSoldierTeam(m, team);
  if (st.helmet !== null) helmet.color.setHex(st.helmet);
  return m;
}
export function setSoldierTeam(m, team) {
  clothColor(m.style, team, m.cloth.color);
  accentColor(m.style, team, m.accent.color);
  m.accent.emissive.copy(m.accent.color);
  if (BODY_STYLES[m.style].helmet === null) m.helmet.color.setHex(teamColor(team)).multiplyScalar(0.62);
}

/** 足もとの影（丸いぼかし）。地面すれすれに置く板 */
export function makeBlobShadow() {
  const mat = new THREE.MeshBasicMaterial({ map: shadowTexture(), color: 0x000000, transparent: true, opacity: SHADOW_OPACITY, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SHADOW_R * 2, SHADOW_R * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return mesh;
}
