// ステージの見た目（リアル寄りの候補）。形（当たり）は shared/maps のまま変えない。
// 箱と柱に絵を貼り、地面の印・ふちの影・囲いの外の景色を足すだけ。ゲームの決まりには関わらない。
import * as THREE from 'three';
import { LOOK_STAGE } from '../../../shared/constants.js';
import { TEAM_CSS } from './colors.js';
import * as T from './stageTex.js';

// ---- 見た目だけの数値
const HIGH_MIN_Y = 2.5;            // これ以上の高さは「高い箱」
const STAIR_MAX_Y = 1.7;           // 壁ぎわでこれ以下の高さは「階段」
const GROUND_TILE_M = 4;           // 地面の絵1枚の大きさ
const WALL_TILE = [12, 6];         // 囲いの壁の絵1枚の大きさ（横・縦 m）
const OVERLAY_PX_PER_M = 30;       // 地面の印の絵の細かさ
const OUTER_GROUND_M = 700;        // 囲いの外まで続く地面の広さ
const CELL_GAP = 0.012;            // 箱を小分けにしたときのすきま
const AO_SPREAD_M = 0.55;          // 物の足もとの暗がりの広がり
const SHADOW_MAP = 2048;           // 太陽の影の細かさ
const SHADOW_MARGIN = 10;          // 影を計算する範囲の余白（m）
const SHADOW_BIAS = -0.0004, SHADOW_NORMAL_BIAS = 0.04;
// ロビーの回るカメラの通り道とその内側では、囲いの外の物を低くする（ステージが隠れないように）
const LOW_ZONE_RX = 50, LOW_ZONE_RZ = 41, LOW_ZONE_MAX_H = 9.5;
const inLowZone = (x, z) => (x / LOW_ZONE_RX) ** 2 + (z / LOW_ZONE_RZ) ** 2 < 1;

/** 前の、色を塗っただけの箱のステージ（軽い。?stage=plain で自分の画面だけこれにできる） */
export const STAGE_PLAIN = 'plain';

/**
 * URL の ?stage=名前。自分の画面だけ、部屋の設定より先にこの見た目で描く（見比べ用、重いとき用）。無ければ null
 * 名前は LOOK_STAGE のどれかか、plain
 */
export function stageStyleFromUrl() {
  if (typeof location === 'undefined') return null;
  const m = /[?&]stage=([a-z]+)/.exec(location.search || '');
  return m && (m[1] === STAGE_PLAIN || Object.values(LOOK_STAGE).includes(m[1])) ? m[1] : null;
}

// ---- 形の小道具

/**
 * 箱。面ごとに絵の大きさを合わせる。
 * o.tile = [横 m, 縦 m]（側面）、o.topTile = m（上と下の面）。言わなければ、1枚の絵を面にぴったり貼る
 */
function boxGeo(w, h, d, o = {}) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];      // 面の順: +x, -x, +y, -y, +z, -z
  const ou = o.off ? o.off[0] : 0, ov = o.off ? o.off[1] : 0;
  for (let f = 0; f < 6; f++) {
    const top = f === 2 || f === 3;
    const t = top ? (o.topTile ? [o.topTile, o.topTile] : null) : o.tile;
    if (!t) continue;
    const su = dims[f][0] / t[0], sv = dims[f][1] / t[1];
    for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * su + ou, uv.getY(k) * sv + (top ? ov : 0)); }
  }
  return g;
}

/** 6面ぶんの材質（+x, -x, 上, 下, +z, -z） */
const six = (side, top, f = {}) => [f.px || side, f.nx || side, top, top, f.pz || side, f.nz || side];

/** 同じ材質の箱の面を、1つの形にまとめる（箱1個ずつ描くより、描く回数がずっと少ない） */
class Batch {
  constructor() { this.by = new Map(); }

  /** geo = boxGeo() で作った箱（足したあと捨てる）。mats = 材質1つか、6面ぶんの並び。x, y, z は箱の中心 */
  addBox(geo, mats, x, y, z) {
    const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv, idx = geo.index;
    for (let f = 0; f < 6; f++) {
      const mat = Array.isArray(mats) ? mats[f] : mats;
      let b = this.by.get(mat);
      if (!b) { b = { pos: [], nrm: [], uv: [], idx: [] }; this.by.set(mat, b); }
      const shift = b.pos.length / 3 - f * 4;
      for (let i = f * 4; i < f * 4 + 4; i++) {
        b.pos.push(pos.getX(i) + x, pos.getY(i) + y, pos.getZ(i) + z);
        b.nrm.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
        b.uv.push(uv.getX(i), uv.getY(i));
      }
      for (let i = f * 6; i < f * 6 + 6; i++) b.idx.push(idx.getX(i) + shift);
    }
    geo.dispose();
  }

  /** まとめた形を、材質ごとに1つのメッシュにして置く */
  flush(B, shadow) {
    for (const [mat, b] of this.by) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setIndex(b.idx);
      B.mesh(g, mat, 0, 0, 0, shadow);
    }
    this.by.clear();
  }
}

class Build {
  constructor(map) {
    this.map = map; this.group = new THREE.Group(); this.trash = new Set(); this.R = T.rng(20261227);
    this.solid = new Batch();      // マップの箱（影を落とし、影を受ける）
    this.back = new Batch();       // 囲いの外の飾り（影は無し）
  }

  mat(tex, o) { const m = T.toMaterial(tex, o); this.trash.add(m); for (const t of m.userData.textures) this.trash.add(t); return m; }

  flat(color, o = {}) { const m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0 }); this.trash.add(m); return m; }

  mesh(geo, mat, x, y, z, shadow = true) {
    this.trash.add(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = shadow;
    this.group.add(m);
    return m;
  }

  /** マップの箱（solid）を、そのままの大きさで置く */
  box(s, mats, o) {
    this.solid.addBox(boxGeo(s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0, o), mats, (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2);
  }

  /** マップの箱に重ねる小さな飾りの箱（影あり）。x, y, z は中心 */
  trim(w, h, d, mats, x, y, z, o) { this.solid.addBox(boxGeo(w, h, d, o), mats, x, y, z); }

  /** 囲いの外の飾りの箱（当たりは無い）。x, z は中心、y0 は底 */
  prop(w, h, d, mats, x, y0, z, o) { this.back.addBox(boxGeo(w, h, d, o), mats, x, y0 + h / 2, z); }

  /** 箱の上から見た形を、target m くらいの升に小分けにして fn(小さい箱, 番号) を呼ぶ */
  cells(s, target, fn) {
    const w = s.x1 - s.x0, d = s.z1 - s.z0;
    const nx = Math.max(1, Math.round(w / target)), nz = Math.max(1, Math.round(d / target));
    let i = 0;
    for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
      fn({
        k: 0, y0: s.y0, y1: s.y1,
        x0: s.x0 + ix * w / nx + CELL_GAP, x1: s.x0 + (ix + 1) * w / nx - CELL_GAP,
        z0: s.z0 + iz * d / nz + CELL_GAP, z1: s.z0 + (iz + 1) * d / nz - CELL_GAP,
      }, i++);
    }
  }
}

function classify(s, b) {
  if (s.k === 1) return 'pillar';
  const outside = s.x1 <= b.x0 || s.x0 >= b.x1 || s.z1 <= b.z0 || s.z0 >= b.z1;
  if (outside) return s.x1 <= b.x0 ? 'wallA' : s.x0 >= b.x1 ? 'wallB' : 'wall';
  const w = s.x1 - s.x0, d = s.z1 - s.z0;
  if (s.y1 <= STAIR_MAX_Y && (s.z1 >= b.z1 - 1e-6 || s.z0 <= b.z0 + 1e-6)) return 'stair';
  if (s.y1 >= HIGH_MIN_Y) return (Math.min(w, d) <= 2.2 && Math.max(w, d) >= 6) ? 'barrier' : 'block';
  return Math.max(w, d) / Math.min(w, d) >= 1.9 ? 'lowLong' : 'lowBox';
}

// ---- 地面の印に使う小道具（px は canvas の座標。左が A 側、上が -z）

/** 塗った線がすり減った感じにする（描いたものをところどころ消す） */
function wear(g, w, h, R, amount) {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  T.blotch(g, w, h, R, 90, amount, '#000', '#000'); T.blotch(g, w, h, R, 14, amount * 0.9, '#000', '#000');
  T.speckle(g, w, h, R, (w * h) / 500, 1, 5, ['#000'], amount * 1.6);
  g.restore();
}

/** タイヤのあと（2本の線） */
function tireMarks(g, P, R, count, w, h, color) {
  g.save(); g.strokeStyle = color; g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x0 = R() * w, y0 = R() * h, x3 = R() * w, y3 = R() * h;
    const x1 = x0 + (R() - 0.5) * w * 0.5, y1 = y0 + (R() - 0.5) * h * 0.8, x2 = x3 + (R() - 0.5) * w * 0.5, y2 = y3 + (R() - 0.5) * h * 0.8;
    for (const off of [-0.8, 0.8]) {
      g.lineWidth = 0.26 * P; g.globalAlpha = 0.10 + 0.14 * R();
      g.beginPath(); g.moveTo(x0, y0 + off * P); g.bezierCurveTo(x1, y1 + off * P, x2, y2 + off * P, x3, y3 + off * P); g.stroke();
    }
  }
  g.restore();
}

/** しみ（油・水） */
function stains(g, P, R, count, w, h, rgb) {
  for (let i = 0; i < count; i++) {
    const x = R() * w, y = R() * h, r = (0.4 + 1.6 * R() * R()) * P;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${0.22 + 0.25 * R()})`); gr.addColorStop(0.6, `rgba(${rgb},0.10)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r * (0.7 + 0.6 * R()), r, R() * 3, 0, 6.2832); g.fill();
  }
}

// ---- 3通りの見た目

/** 港のコンテナ置き場 */
function themeYard(B) {
  const METAL = { rough: 0.62, metal: 0.12, strength: 3 };
  const ground = B.mat(T.concrete(11, { joints: 1, cracks: 1 }), { rough: 0.95, strength: 1.6 });
  const panel = B.mat(T.concrete(12, { holes: true, joints: 1, base: '#9a9b96' }), { rough: 0.9, strength: 1.6 });
  const plain = B.mat(T.concrete(13, { base: '#8a8b87' }), { rough: 0.95, strength: 1.4 });
  const blockBase = T.concrete(14, { base: '#a3a49f' });
  const edge = (g, w, h) => { g.strokeStyle = 'rgba(0,0,0,0.42)'; g.lineWidth = 10; g.strokeRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 3; g.strokeRect(8, 8, w - 16, h - 16); };
  const blockSide = [
    B.mat(T.withPaint(blockBase, (g, w, h) => { T.hazard(g, 0, h * 0.10, w, h * 0.17, '#d9b019', '#1c1c1e', 40); edge(g, w, h); }), { repeat: false, rough: 0.92, strength: 1.4 }),
    B.mat(T.withPaint(blockBase, (g, w, h) => { edge(g, w, h); }), { repeat: false, rough: 0.92, strength: 1.4 }),
  ];
  const blockTop = B.mat(T.withPaint(blockBase, (g, w, h) => {
    edge(g, w, h);
    for (const fx of [0.28, 0.72]) {      // つり上げ用のくぼみ
      const gr = g.createRadialGradient(w * fx, h * 0.5, 2, w * fx, h * 0.5, w * 0.09);
      gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.8, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(w * fx, h * 0.5, w * 0.09, 0, 6.2832); g.fill();
    }
  }), { repeat: false, rough: 0.95, strength: 1.4 });
  const crates = [
    B.mat(T.crate(31), { repeat: false, rough: 0.85, strength: 2.6 }),
    B.mat(T.crate(32, { stencil: true }), { repeat: false, rough: 0.85, strength: 2.6 }),
    B.mat(T.crate(33, { tone: [128, 100, 64], stencil: true }), { repeat: false, rough: 0.85, strength: 2.6 }),
  ];
  const tread = B.mat(T.treadPlate(41), { rough: 0.55, metal: 0.35, strength: 3 });
  const stairSide = B.mat(T.flatTop(42, '#b3941c'), { rough: 0.7, metal: 0.1 });
  const wallTop = B.mat(T.flatTop(43, '#63676b'), { rough: 0.8, metal: 0.1 });
  const NEUTRAL = ['#3d6b4f', '#b88a2a', '#8a8d90', '#d6d2c4', '#6a4a36', '#2f5d63'];
  const walls = {
    wallA: B.mat(T.containerWall(21, ['#2a5d9c', '#3f7fbf', '#1f4a7d', '#8a8d90', '#3a6ea8']), METAL),
    wallB: B.mat(T.containerWall(22, ['#a83a2e', '#c2553f', '#8a2f26', '#8a8d90', '#b5483a']), METAL),
    wall: B.mat(T.containerWall(23, NEUTRAL), METAL),
  };
  const BLOCK_COLORS = ['#2f6e4c', '#b9922a'];
  const tankMat = [B.mat(T.tank(51, '#c8c9c4', { band: true }), { ...METAL, repeat: false }), B.mat(T.flatTop(52, '#9a9c98'), { rough: 0.7, metal: 0.15 })];
  let blockN = 0;
  return {
    ground, walls, wallTop,
    barrier: (s) => B.box(s, six(panel, plain), { tile: [2, 3], topTile: 2 }),
    block: (s) => {
      const col = BLOCK_COLORS[blockN++ % BLOCK_COLORS.length], seed = 60 + blockN * 5;
      const side = B.mat(T.containerFace(seed, col, { period: 40, mark: true }), { ...METAL, repeat: false });
      const door = B.mat(T.containerFace(seed + 1, col, { door: true }), { ...METAL, repeat: false });
      const top = B.mat(T.containerFace(seed + 2, col, { period: 64, rust: 30 }), { ...METAL, repeat: false });
      B.box(s, six(side, top, { px: door }));
    },
    pillar: (s) => B.mesh(new THREE.CylinderGeometry(s.r, s.r, s.y1 - s.y0, 32), [tankMat[0], tankMat[1], tankMat[1]], s.x, (s.y0 + s.y1) / 2, s.z),
    lowLong: (s) => B.cells(s, 1.6, (c, i) => B.box(c, six(blockSide[i % 2], blockTop))),
    lowBox: (s) => B.cells(s, 1.0, (c, i) => { const m = crates[(i + Math.abs((s.x0 * 3) | 0)) % crates.length]; B.box(c, six(m, m)); }),
    stair: (s) => B.box(s, six(stairSide, tread), { tile: [1, 1], topTile: 1 }),
    overlay: (g, P, b, W, H, R) => {
      const [pc, pg] = T.mk(W, H);
      const X = (x) => (x - b.x0) * P, Z = (z) => (z - b.z0) * P;
      // スポーンのあたり: チームの色のしま
      for (const [team, x0, x1] of [['A', b.x0 + 0.4, b.x0 + 7], ['B', b.x1 - 7, b.x1 - 0.4]]) {
        pg.save(); pg.globalAlpha = 0.9;
        T.hazard(pg, X(x0), Z(b.z0 + 9), X(x1) - X(x0), Z(b.z1 - 9) - Z(b.z0 + 9), TEAM_CSS[team], null, 0.9 * P);
        pg.restore();
        pg.strokeStyle = TEAM_CSS[team]; pg.lineWidth = 0.18 * P; pg.strokeRect(X(x0), Z(b.z0 + 9), X(x1) - X(x0), Z(b.z1 - 9) - Z(b.z0 + 9));
      }
      // 通路の黄色い線と、中央の白い線
      pg.strokeStyle = '#d9b019'; pg.lineWidth = 0.14 * P;
      pg.strokeRect(X(b.x0 + 1.2), Z(b.z0 + 1.2), X(b.x1 - 1.2) - X(b.x0 + 1.2), Z(b.z1 - 1.2) - Z(b.z0 + 1.2));
      pg.setLineDash([2.2 * P, 1.4 * P]);
      for (const z of [-14, 14]) { pg.beginPath(); pg.moveTo(X(b.x0 + 8), Z(z)); pg.lineTo(X(b.x1 - 8), Z(z)); pg.stroke(); }
      pg.setLineDash([]);
      pg.fillStyle = '#e6e4dc'; pg.fillRect(X(0) - 0.09 * P, Z(b.z0 + 1.2), 0.18 * P, Z(b.z1 - 1.2) - Z(b.z0 + 1.2));
      // 置き場の升（白い角かっこ）
      pg.strokeStyle = '#e6e4dc'; pg.lineWidth = 0.12 * P;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) {
        const x = sx * (4.5 + k * 3.6), z = sz * 3.2 + (sz > 0 ? 6 : -6);
        pg.strokeRect(X(Math.min(x, x + sx * 3)), Z(Math.min(z, z + sz * 6.2)), 3 * P, 6.2 * P);
      }
      wear(pg, W, H, R, 0.32);
      g.drawImage(pc, 0, 0);
      tireMarks(g, P, R, 7, W, H, '#101010');
      stains(g, P, R, 26, W, H, '24,22,20');
    },
    backdrop: (b) => {
      // 囲いの外に積んだコンテナ
      const palette = [...NEUTRAL, '#2a5d9c', '#a83a2e', '#c8742a'].map((c, i) => B.mat(T.containerFace(200 + i, c, { w: 512, h: 256, period: 22, mark: true, rust: 8 }), { ...METAL, repeat: false }));
      const R = T.rng(77);
      for (const sz of [-1, 1]) for (let row = 0; row < 5; row++) for (let col = -7; col <= 7; col++) {
        if (R() < 0.16) continue;
        const z = sz * (b.z1 + 6 + row * 5.6), x = col * 6.5 + (row % 2) * 2;
        const n = Math.min(2 + ((R() * 4) | 0), inLowZone(x, z) ? 3 : 9);
        for (let k = 0; k < n; k++) B.prop(6.06, 2.6, 2.44, palette[(R() * palette.length) | 0], x + (R() - 0.5) * 0.15, k * 2.6, z);
      }
      for (const sx of [-1, 1]) for (let row = 0; row < 4; row++) for (let col = -5; col <= 5; col++) {
        if (R() < 0.2) continue;
        const x = sx * (b.x1 + 7 + row * 5.6), z = col * 6.5;
        const n = Math.min(2 + ((R() * 4) | 0), inLowZone(x, z) ? 3 : 9);
        for (let k = 0; k < n; k++) B.prop(2.44, 2.6, 6.06, palette[(R() * palette.length) | 0], x, k * 2.6, z + (R() - 0.5) * 0.15);
      }
      // 門型のクレーン
      const paint = B.flat('#c9552b', { rough: 0.6, metal: 0.2 }), dark = B.flat('#2c3036', { rough: 0.7, metal: 0.3 }), white = B.flat('#dcdcd6', { rough: 0.6 });
      for (const [cx, cz] of [[-42, -78], [30, -92], [58, 80]]) {
        for (const lx of [-13, 13]) for (const lz of [-7, 7]) B.prop(1.6, 34, 1.6, paint, cx + lx, 0, cz + lz);
        B.prop(30, 2.4, 1.4, paint, cx, 17, cz - 7); B.prop(30, 2.4, 1.4, paint, cx, 17, cz + 7);
        B.prop(64, 3.2, 4, paint, cx + 6, 34, cz); B.prop(64, 0.6, 4.4, white, cx + 6, 37.2, cz);
        B.prop(5, 4, 5, dark, cx + 10, 29.8, cz); B.prop(3.4, 2.2, 3.4, white, cx - 8, 31.6, cz);
        B.prop(0.5, 16, 0.5, dark, cx + 22, 18, cz);
      }
      // 照明の柱
      for (const [x, z] of [[-33, -23], [0, -23.5], [33, -23], [-33, 23], [0, 23.5], [33, 23]]) {
        B.prop(0.36, 15, 0.36, dark, x, 0, z);
        B.prop(2.6, 0.5, 1.0, dark, x, 15, z + (z < 0 ? 0.6 : -0.6));
        B.prop(2.2, 0.12, 0.8, white, x, 14.9, z + (z < 0 ? 0.6 : -0.6));
      }
      // 倉庫
      const shed = B.mat(T.containerFace(230, '#aeb4b8', { w: 512, h: 512, period: 18, rust: 20 }), { ...METAL });
      B.prop(70, 13, 30, six(shed, wallTop), 20, 0, 118, { tile: [8, 13], topTile: 8 });
      B.prop(40, 11, 60, six(shed, wallTop), -112, 0, 10, { tile: [8, 11], topTile: 8 });
    },
  };
}

/** 砂漠の町 */
function themeDesert(B) {
  const BRICKS = ['#a68662', '#96785a', '#b0906a', '#8c7052'];
  const ground = B.mat(T.sand(11), { rough: 1, strength: 2 });
  const wallBase = T.plaster(12, { base: '#cdb48c', bricks: BRICKS, patches: 1, cracks: 3 });
  const mud = B.mat(T.plaster(13, { base: '#c2a67c', bricks: BRICKS, patches: 2, cracks: 6 }), { rough: 1, strength: 2 });
  const cap = B.mat(T.plaster(14, { base: '#a88c64', cracks: 2 }), { rough: 1, strength: 1.5 });
  const stone = B.mat(T.brick(15, { cols: 4, rows: 8, colors: ['#b8a07a', '#a8926e', '#c4ac86', '#9c8662'], mortar: '#7d6c52' }), { rough: 1, strength: 2.4 });
  const bags = B.mat(T.sandbags(16), { rough: 1, strength: 3.2 });
  const crates = [
    B.mat(T.crate(31, { tone: [132, 100, 62] }), { repeat: false, rough: 0.9, strength: 2.6 }),
    B.mat(T.crate(32, { tone: [118, 92, 60], stencil: true }), { repeat: false, rough: 0.9, strength: 2.6 }),
    B.mat(T.crate(33, { tone: [146, 112, 70] }), { repeat: false, rough: 0.9, strength: 2.6 }),
  ];
  const banner = (c, light, dark) => ({ banner: c, bannerLight: light, bannerDark: dark });
  const walls = {
    wallA: B.mat(T.adobeWall(21, wallBase, banner('#2f7fd6', '#5aa6f2', '#1f5ea8')), { rough: 1, strength: 1.8 }),
    wallB: B.mat(T.adobeWall(22, wallBase, banner('#d4483c', '#f0776a', '#a8322a')), { rough: 1, strength: 1.8 }),
    wall: B.mat(T.adobeWall(23, wallBase), { rough: 1, strength: 1.8 }),
  };
  const hutBase = T.plaster(41, { base: '#d6c09a', cracks: 3 });
  const hut = {
    door: B.mat(T.hutFace(42, hutBase, { door: '#3f6a78', trim: 'rgba(90,66,40,0.45)' }), { repeat: false, rough: 1, strength: 1.8 }),
    win: B.mat(T.hutFace(43, hutBase, { window: true, frame: '#5f4429', sill: '#8a6c48', trim: 'rgba(90,66,40,0.45)' }), { repeat: false, rough: 1, strength: 1.8 }),
    wall: B.mat(T.hutFace(44, hutBase, { trim: 'rgba(90,66,40,0.45)' }), { repeat: false, rough: 1, strength: 1.8 }),
  };
  const pillarMat = B.mat(T.plaster(51, { base: '#c8ad84', bricks: BRICKS, patches: 2, cracks: 5 }), { rough: 1, strength: 2 });
  return {
    ground, walls, wallTop: cap,
    barrier: (s) => B.box(s, six(mud, cap), { tile: [3, 3], topTile: 3, off: [B.R(), B.R()] }),
    block: (s) => B.box(s, six(hut.wall, cap, { px: hut.door, nz: hut.win, nx: hut.win }), { topTile: 3 }),
    pillar: (s) => {
      const g = new THREE.CylinderGeometry(s.r, s.r, s.y1 - s.y0, 28), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i));       // ぐるりを絵2枚ぶんに
      B.mesh(g, [pillarMat, cap, cap], s.x, (s.y0 + s.y1) / 2, s.z);
    },
    lowLong: (s) => B.box(s, six(bags, bags), { tile: [1.2, 0.6], topTile: 0.9 }),
    lowBox: (s) => B.cells(s, 1.0, (c, i) => { const m = crates[(i + Math.abs((s.x0 * 3) | 0)) % crates.length]; B.box(c, six(m, m)); }),
    stair: (s) => B.box(s, six(stone, cap), { tile: [2, 2], topTile: 3 }),
    overlay: (g, P, b, W, H, R) => {
      const X = (x) => (x - b.x0) * P, Z = (z) => (z - b.z0) * P;
      // 踏み固められた道（明るい帯）
      g.save(); g.strokeStyle = 'rgba(240,224,186,0.30)'; g.lineCap = 'round'; g.lineWidth = 3.4 * P;
      for (const z of [-14.5, 14.5, 0]) { g.beginPath(); g.moveTo(X(b.x0 + 3), Z(z * 0.6)); g.bezierCurveTo(X(-12), Z(z), X(12), Z(z), X(b.x1 - 3), Z(z * 0.6)); g.stroke(); }
      g.restore();
      tireMarks(g, P, R, 5, W, H, '#3a2a18');
      stains(g, P, R, 34, W, H, '70,50,28');
      // じゅうたん（スポーンのあたり。チームの色）
      for (const [team, cx] of [['A', b.x0 + 4.2], ['B', b.x1 - 4.2]]) for (const cz of [-6, 0, 6]) {
        const x = X(cx - 0.9), y = Z(cz - 1.4), w = 1.8 * P, h = 2.8 * P;
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 3, y + 3, w, h);
        g.fillStyle = TEAM_CSS[team]; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(60,34,16,0.42)'; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(30,18,10,0.35)'; for (let k = 0; k < 12; k++) g.fillRect(x, y + k * h / 12, w, h / 40);
        g.strokeStyle = 'rgba(245,232,200,0.8)'; g.lineWidth = 0.09 * P; g.strokeRect(x + 0.2 * P, y + 0.2 * P, w - 0.4 * P, h - 0.4 * P);
        g.fillStyle = 'rgba(245,232,200,0.7)';
        for (let k = 0; k < 3; k++) { const yy = y + h * (0.25 + 0.25 * k); g.beginPath(); g.moveTo(x + w / 2, yy - 0.26 * P); g.lineTo(x + w / 2 + 0.36 * P, yy); g.lineTo(x + w / 2, yy + 0.26 * P); g.lineTo(x + w / 2 - 0.36 * P, yy); g.closePath(); g.fill(); }
      }
      // 石ころ
      for (let i = 0; i < 160; i++) {
        const x = R() * W, y = R() * H, r = (0.04 + 0.12 * R() * R()) * P;
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(x + r * 0.4, y + r * 0.5, r, r * 0.7, 0, 0, 6.2832); g.fill();
        g.fillStyle = ['#8f8068', '#a39378', '#77695a'][(R() * 3) | 0]; g.beginPath(); g.ellipse(x, y, r, r * 0.75, R() * 3, 0, 6.2832); g.fill();
      }
    },
    backdrop: (b) => {
      const R = T.rng(88);
      const houses = [
        B.mat(T.plaster(61, { base: '#cfb890', cracks: 3 }), { rough: 1, strength: 1.5 }),
        B.mat(T.plaster(62, { base: '#bfa47a', bricks: BRICKS, patches: 2 }), { rough: 1, strength: 1.5 }),
        B.mat(T.plaster(63, { base: '#d9c8a6', cracks: 2 }), { rough: 1, strength: 1.5 }),
      ];
      const dark = B.flat('#2a221a', { rough: 1 });
      // 囲いのまわりの家（平らな屋根の箱）
      for (let gx = -96; gx <= 96; gx += 12) for (let gz = -84; gz <= 84; gz += 12) {
        if (Math.abs(gx) < b.x1 + 8 && Math.abs(gz) < b.z1 + 8) continue;
        if (R() < 0.3) continue;
        const w = 6 + R() * 5, d = 6 + R() * 5, near = Math.max(Math.abs(gx) - b.x1, Math.abs(gz) - b.z1) < 14;
        const x = gx + (R() - 0.5) * 3, z = gz + (R() - 0.5) * 3;
        const h = Math.min(near ? 7.5 + R() * 4 : 4 + R() * 7, inLowZone(x, z) ? LOW_ZONE_MAX_H - 1.5 : 99);
        const m = houses[(R() * houses.length) | 0];
        B.prop(w, h, d, six(m, cap), x, 0, z, { tile: [3, 3], topTile: 3, off: [R(), R()] });
        // 窓の穴
        if (R() < 0.8) B.prop(0.9, 1.2, 0.08, dark, x + (R() - 0.5) * w * 0.5, h - 2.4, z + (z > 0 ? -d / 2 : d / 2) + (z > 0 ? -0.02 : 0.02));
        if (R() < 0.5) B.prop(w * 0.4, 1.0 + R() * 2, d * 0.4, six(m, cap), x + w * 0.2, h, z - d * 0.2, { tile: [3, 3], topTile: 3 });       // 屋上の小屋
      }
      // 塔
      for (const [x, z, h] of [[-52, -46, 22], [64, 40, 18]]) {
        B.prop(4.2, h, 4.2, six(houses[0], cap), x, 0, z, { tile: [3, 3], topTile: 3 });
        B.prop(5.2, 0.6, 5.2, cap, x, h, z); B.prop(2.6, 3, 2.6, six(houses[2], cap), x, h + 0.6, z, { tile: [3, 3], topTile: 3 });
      }
      // 遠くの砂の丘
      const dune = B.flat('#c4a878', { rough: 1 });
      const sph = new THREE.SphereGeometry(1, 20, 10);
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * 6.2832 + R() * 0.4, r = 125 + R() * 50;
        const m = B.mesh(sph, dune, Math.cos(a) * r, -4, Math.sin(a) * r, false);
        m.scale.set(45 + R() * 45, 8 + R() * 12, 40 + R() * 40);
      }
    },
  };
}

/** 街の路地 */
function themeCity(B) {
  const METAL = { rough: 0.6, metal: 0.15, strength: 2.6 };
  const ground = B.mat(T.asphalt(11), { rough: 0.95, strength: 2.4 });
  const brickTex = T.brick(12);
  const brickMat = B.mat(brickTex, { rough: 0.95, strength: 2.6 });
  const conc = B.mat(T.concrete(13, { base: '#96978f' }), { rough: 0.95, strength: 1.4 });
  const stucco = T.plaster(14, { base: '#b9b2a2', cracks: 3 });
  const walls = {
    wallA: B.mat(T.cityFacade(21, brickTex, { awning: '#2f7fd6' }), { rough: 0.9, strength: 2.2 }),
    wallB: B.mat(T.cityFacade(22, brickTex, { awning: '#d4483c' }), { rough: 0.9, strength: 2.2 }),
    wall: B.mat(T.cityFacade(23, stucco, { shop: ['window', 'door', 'shutter', 'window', 'door', 'shutter'] }), { rough: 0.9, strength: 2.2 }),
  };
  const wallTop = B.mat(T.flatTop(24, '#5c5d5e'), { rough: 0.95 });
  const panelBase = T.flatTop(31, '#d5d1c2');
  const hut = {
    door: B.mat(T.hutFace(32, panelBase, { door: '#49606e', window: true, panel: 4 }), { repeat: false, rough: 0.7, metal: 0.05, strength: 2 }),
    win: B.mat(T.hutFace(33, panelBase, { window: true, panel: 4 }), { repeat: false, rough: 0.7, metal: 0.05, strength: 2 }),
    wall: B.mat(T.hutFace(34, panelBase, { panel: 4 }), { repeat: false, rough: 0.7, metal: 0.05, strength: 2 }),
    roof: B.mat(T.flatTop(35, '#74787c'), { rough: 0.8 }),
  };
  const barBase = T.concrete(41, { base: '#b0b1ab' });
  const stripe = (a, b) => (g, w, h) => {
    T.hazard(g, 0, h * 0.12, w, h * 0.2, a, b, 44);
    g.strokeStyle = 'rgba(0,0,0,0.42)'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
  };
  const barSide = [
    B.mat(T.withPaint(barBase, stripe('#c9372c', '#eeeeea')), { repeat: false, rough: 0.92, strength: 1.4 }),
    B.mat(T.withPaint(barBase, (g, w, h) => { g.strokeStyle = 'rgba(0,0,0,0.42)'; g.lineWidth = 10; g.strokeRect(0, 0, w, h); }), { repeat: false, rough: 0.92, strength: 1.4 }),
  ];
  const barTop = B.mat(T.withPaint(barBase, (g, w, h) => { g.strokeStyle = 'rgba(0,0,0,0.42)'; g.lineWidth = 10; g.strokeRect(0, 0, w, h); }), { repeat: false, rough: 0.95, strength: 1.4 });
  const cabs = [
    B.mat(T.cabinet(51, '#6f8274'), { ...METAL, repeat: false }),
    B.mat(T.cabinet(52, '#8b9096', { doors: 1 }), { ...METAL, repeat: false }),
    B.mat(T.cabinet(53, '#7b8a94'), { ...METAL, repeat: false }),
  ];
  const cabTop = B.mat(T.flatTop(54, '#6a7074'), { rough: 0.6, metal: 0.2 });
  // 広告の柱: コンクリートに、色あせた貼り紙
  const poster = (() => {
    const W = 1024, H = 512, R = T.rng(61), [c, g] = T.mk(W, H), [hc, hg] = T.mk(W, H);
    const base = T.concrete(62, { base: '#a9aaa4' });
    g.drawImage(base.c, 0, 0, W / 2, H); g.drawImage(base.c, W / 2, 0, W / 2, H);
    hg.drawImage(base.h, 0, 0, W / 2, H); hg.drawImage(base.h, W / 2, 0, W / 2, H);
    const cols = ['#c9b458', '#b5553f', '#3f6a8a', '#d8d2c0', '#5b8a66', '#8a5a80'];
    for (let i = 0; i < 9; i++) {
      const w = 90 + R() * 70, h = 120 + R() * 90, x = i * W / 9 + R() * 20, y = 80 + R() * 150;
      g.save(); g.translate(x + w / 2, y + h / 2); g.rotate((R() - 0.5) * 0.08);
      g.fillStyle = cols[(R() * cols.length) | 0]; g.fillRect(-w / 2, -h / 2, w, h);
      g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(-w * 0.36, -h * 0.34, w * 0.72, h * 0.14); g.fillRect(-w * 0.36, h * 0.18, w * 0.5, h * 0.05); g.fillRect(-w * 0.36, h * 0.28, w * 0.62, h * 0.05);
      g.fillStyle = 'rgba(20,20,20,0.6)'; g.beginPath(); g.arc(0, -h * 0.02, w * 0.16, 0, 6.2832); g.fill();
      g.restore();
    }
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, W, 40); g.fillRect(0, H - 46, W, 46);
    hg.fillStyle = '#f0f0f0'; hg.fillRect(0, 0, W, 40); hg.fillRect(0, H - 46, W, 46);
    T.blotch(g, W, H, R, 120, 0.2); T.blotch(g, W, H, R, 4, 0.08);
    return { c, h: hc };
  })();
  const pillarMat = B.mat(poster, { repeat: false, rough: 0.9, strength: 1.6 });
  return {
    ground, walls, wallTop,
    barrier: (s) => {
      B.box(s, six(brickMat, conc), { tile: [2, 2], topTile: 2, off: [B.R(), 0] });
      // 上にのせたコンクリートのふた（少しだけ出っぱる）
      B.trim(s.x1 - s.x0 + 0.08, 0.14, s.z1 - s.z0 + 0.08, conc, (s.x0 + s.x1) / 2, s.y1 - 0.07, (s.z0 + s.z1) / 2, { tile: [2, 2], topTile: 2 });
    },
    block: (s) => B.box(s, six(hut.wall, hut.roof, { px: hut.door, nz: hut.win }), { topTile: 3 }),
    pillar: (s) => B.mesh(new THREE.CylinderGeometry(s.r, s.r, s.y1 - s.y0, 32), [pillarMat, wallTop, wallTop], s.x, (s.y0 + s.y1) / 2, s.z),
    lowLong: (s) => B.cells(s, 1.6, (c, i) => B.box(c, six(barSide[i % 2], barTop))),
    lowBox: (s) => B.cells(s, 1.0, (c, i) => B.box(c, six(cabs[(i + Math.abs((s.x0 * 3) | 0)) % cabs.length], cabTop), { topTile: 1 })),
    stair: (s) => B.box(s, six(conc, conc), { tile: [2, 2], topTile: 2 }),
    overlay: (g, P, b, W, H, R) => {
      const [pc, pg] = T.mk(W, H);
      const X = (x) => (x - b.x0) * P, Z = (z) => (z - b.z0) * P;
      // 歩道（両わき）: 敷石と縁石
      const SIDE = 14.6;
      for (const [z0, z1] of [[b.z0, -SIDE], [SIDE, b.z1]]) {
        g.fillStyle = '#9d9c95'; g.fillRect(0, Z(z0), W, Z(z1) - Z(z0));
        g.fillStyle = 'rgba(40,40,38,0.35)';
        for (let x = b.x0; x <= b.x1; x += 0.6) g.fillRect(X(x) - 1, Z(z0), 2, Z(z1) - Z(z0));
        for (let z = z0; z <= z1; z += 0.6) g.fillRect(0, Z(z) - 1, W, 2);
      }
      g.fillStyle = '#c4c3bb';
      g.fillRect(0, Z(-SIDE) - 0.16 * P, W, 0.32 * P); g.fillRect(0, Z(SIDE) - 0.16 * P, W, 0.32 * P);
      // 道の線
      pg.fillStyle = '#e9e7df';
      pg.fillRect(0, Z(-13.4), W, 0.14 * P); pg.fillRect(0, Z(13.4), W, 0.14 * P);
      for (let x = b.x0 + 9; x < b.x1 - 9; x += 4) pg.fillRect(X(x), Z(0) - 0.07 * P, 2.2 * P, 0.14 * P);
      // 横断歩道
      for (const cx of [-17.2, 17.2]) for (let z = -12.6; z < 12.6; z += 1.0) pg.fillRect(X(cx - 1.5), Z(z), 3 * P, 0.5 * P);
      // スポーンのあたり: チームの色の枠
      for (const [team, x0, x1] of [['A', b.x0 + 0.5, b.x0 + 6.8], ['B', b.x1 - 6.8, b.x1 - 0.5]]) {
        pg.save(); pg.globalAlpha = 0.5; pg.fillStyle = TEAM_CSS[team]; pg.fillRect(X(x0), Z(-12.6), X(x1) - X(x0), Z(12.6) - Z(-12.6)); pg.restore();
        pg.strokeStyle = TEAM_CSS[team]; pg.lineWidth = 0.2 * P;
        pg.strokeRect(X(x0), Z(-12.6), X(x1) - X(x0), Z(12.6) - Z(-12.6));
        for (let z = -7.6; z < 12.6; z += 5) { pg.beginPath(); pg.moveTo(X(x0), Z(z)); pg.lineTo(X(x1), Z(z)); pg.stroke(); }
      }
      wear(pg, W, H, R, 0.3);
      g.drawImage(pc, 0, 0);
      // マンホールと排水のふた
      for (const [x, z] of [[-9, 4.5], [11, -6], [3, 10.5], [-14, -9.5]]) {
        g.fillStyle = '#2b2c2e'; g.beginPath(); g.arc(X(x), Z(z), 0.42 * P, 0, 6.2832); g.fill();
        g.strokeStyle = '#5a5b5e'; g.lineWidth = 0.05 * P; g.beginPath(); g.arc(X(x), Z(z), 0.34 * P, 0, 6.2832); g.stroke();
        g.beginPath(); g.moveTo(X(x) - 0.3 * P, Z(z)); g.lineTo(X(x) + 0.3 * P, Z(z)); g.moveTo(X(x), Z(z) - 0.3 * P); g.lineTo(X(x), Z(z) + 0.3 * P); g.stroke();
      }
      tireMarks(g, P, R, 6, W, H, '#0c0c0c');
      stains(g, P, R, 20, W, H, '16,16,18');
    },
    backdrop: (b) => {
      const R = T.rng(99);
      const faces = [
        B.mat(T.towerFacade(71, '#8a6a58'), { rough: 0.85, strength: 1.5 }),
        B.mat(T.towerFacade(72, '#a8a69c'), { rough: 0.85, strength: 1.5 }),
        B.mat(T.towerFacade(73, '#6f7880', { cols: 5 }), { rough: 0.7, strength: 1.5 }),
        B.mat(T.towerFacade(74, '#b9a88a'), { rough: 0.85, strength: 1.5 }),
        B.mat(T.towerFacade(75, '#5a5550', { cols: 3 }), { rough: 0.85, strength: 1.5 }),
      ];
      const dark = B.flat('#33363a', { rough: 0.8 });
      for (let gx = -110; gx <= 110; gx += 22) for (let gz = -98; gz <= 98; gz += 22) {
        if (Math.abs(gx) < b.x1 + 10 && Math.abs(gz) < b.z1 + 10) continue;
        if (R() < 0.12) continue;
        const dist = Math.max(Math.abs(gx) - b.x1, Math.abs(gz) - b.z1);
        const x = gx + (R() - 0.5) * 3, z = gz + (R() - 0.5) * 3;
        const w = 13 + R() * 6, d = 13 + R() * 6;
        const h = inLowZone(x, z) ? 9 : Math.round((dist < 24 ? 12 + R() * 12 : 18 + R() * 36) / 3) * 3;
        B.prop(w, h, d, six(faces[(R() * faces.length) | 0], wallTop), x, 0, z, { tile: [8, 6], topTile: 4 });
        if (R() < 0.6) B.prop(3 + R() * 3, 2 + R() * 2, 3 + R() * 3, dark, x + (R() - 0.5) * w * 0.4, h, z + (R() - 0.5) * d * 0.4);      // 屋上の機械
        if (R() < 0.25) B.prop(0.2, 6 + R() * 6, 0.2, dark, x, h, z);       // アンテナ
      }
      // 街灯
      for (const [x, z] of [[-20, -21.2], [0, -21.2], [20, -21.2], [-20, 21.2], [0, 21.2], [20, 21.2]]) {
        B.prop(0.22, 9, 0.22, dark, x, 0, z);
        B.prop(0.3, 0.2, 2.2, dark, x, 8.9, z + (z < 0 ? 1 : -1));
      }
    },
  };
}

const THEMES = { [LOOK_STAGE.YARD]: themeYard, [LOOK_STAGE.DESERT]: themeDesert, [LOOK_STAGE.CITY]: themeCity };

/** 地面の上に重ねる絵（印・汚れ・足もとの暗がり） */
function buildOverlay(B, theme) {
  const map = B.map, b = map.bounds, P = OVERLAY_PX_PER_M;
  const W = Math.round((b.x1 - b.x0) * P), H = Math.round((b.z1 - b.z0) * P);
  const [c, g] = T.mk(W, H);
  const R = T.rng(4242);
  // 大きなむら
  T.blotch(g, W, H, R, 5 * P, 0.16, '#000', '#fff'); T.blotch(g, W, H, R, 1.2 * P, 0.06, '#000', '#fff');
  theme.overlay(g, P, b, W, H, R);
  // 物の足もとの暗がり（影が届かない所にも、接地している感じを出す）
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = AO_SPREAD_M * P; g.fillStyle = 'rgba(0,0,0,0.45)';
  for (const s of map.solids) {
    if (s.k === 1) { g.beginPath(); g.arc((s.x - b.x0) * P, (s.z - b.z0) * P, s.r * P, 0, 6.2832); g.fill(); continue; }
    g.fillRect((s.x0 - b.x0) * P, (s.z0 - b.z0) * P, (s.x1 - s.x0) * P, (s.z1 - s.z0) * P);
  }
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.95, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  B.trash.add(tex); B.trash.add(mat);
  const m = B.mesh(new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0), mat, (b.x0 + b.x1) / 2, 0.004, (b.z0 + b.z1) / 2);
  m.rotation.x = -Math.PI / 2; m.castShadow = false; m.renderOrder = 1;
}

/** マップのメッシュ一式を、リアル寄りの見た目で作る。→ THREE.Group（userData.dispose() で片づける。userData.shadows が true） */
export function buildStage(map, styleName) {
  const B = new Build(map), b = map.bounds;
  const theme = (THEMES[styleName] || themeYard)(B);

  // 地面（囲いの外まで続く1枚）
  const gg = new THREE.PlaneGeometry(OUTER_GROUND_M, OUTER_GROUND_M), guv = gg.attributes.uv;
  for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * OUTER_GROUND_M / GROUND_TILE_M, guv.getY(i) * OUTER_GROUND_M / GROUND_TILE_M);
  const ground = B.mesh(gg, theme.ground, 0, 0, 0);
  ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
  buildOverlay(B, theme);

  for (const s of map.solids) {
    const kind = classify(s, b);
    if (kind === 'wall' || kind === 'wallA' || kind === 'wallB') B.box(s, six(theme.walls[kind], theme.wallTop), { tile: WALL_TILE, topTile: 4 });
    else theme[kind](s);
  }
  theme.backdrop(b);
  B.solid.flush(B, true);
  B.back.flush(B, false);

  B.group.userData.shadows = true;
  B.group.userData.dispose = () => { for (const d of B.trash) d.dispose(); };
  return B.group;
}

/** 太陽の影をつける（動かない物だけ。1回計算して使い回す）。空を変えたあとにも呼ぶ */
export function setupSunShadow(gfx, map) {
  const r = gfx.renderer, sun = gfx.lights && gfx.lights.sun;
  if (!r || !r.shadowMap || !sun || gfx.svg) return;
  const b = map.bounds, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const half = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 + SHADOW_MARGIN;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  sun.castShadow = true;
  sun.target.position.set(cx, 0, cz);
  if (!sun.target.parent) gfx.scene.add(sun.target);
  const dist = sun.position.distanceTo(sun.target.position), cam = sun.shadow.camera;
  cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
  cam.near = Math.max(1, dist - half * 1.6); cam.far = dist + half * 1.6;
  cam.updateProjectionMatrix();
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.bias = SHADOW_BIAS; sun.shadow.normalBias = SHADOW_NORMAL_BIAS;
  r.shadowMap.needsUpdate = true;
}
