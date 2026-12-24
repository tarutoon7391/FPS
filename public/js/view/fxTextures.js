// エフェクト用の絵（canvas に描いてテクスチャにする）。fx.js と viewmodel.js が同じものを使い回す。
import * as THREE from 'three';

// ---- 見た目だけの数値
const SIZE = 128;                 // 絵の一辺（px）
const STAR_VARIANTS = 4;          // 銃口の光の形の種類（毎発ランダムに選ぶ）
const TONGUE_VARIANTS = 2;        // 横から見た炎の形の種類

let cache = null;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 決まった並びの乱数（形を毎回同じにするため。見た目だけ）
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** まるい、ふちがぼけた光 */
function drawGlow() {
  const c = canvas(64, 64), g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.3, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return c;
}

/** 銃口の光（正面から見た星形）。とがった炎が何本か出る */
function drawStar(seed) {
  const c = canvas(SIZE, SIZE), g = c.getContext('2d'), r = rng(seed);
  const cx = SIZE / 2, cy = SIZE / 2, R = SIZE / 2;
  g.globalCompositeOperation = 'lighter';
  // 外側の炎（オレンジ）
  const spikes = 5 + Math.floor(r() * 3);
  const base = r() * Math.PI * 2;
  for (let i = 0; i < spikes; i++) {
    const a = base + (i / spikes) * Math.PI * 2 + (r() - 0.5) * 0.5;
    const len = R * (0.55 + r() * 0.42), wid = R * (0.1 + r() * 0.1);
    const grad = g.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    grad.addColorStop(0, 'rgba(255, 236, 170, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 170, 70, 0.6)');
    grad.addColorStop(1, 'rgba(255, 110, 30, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx + Math.cos(a + Math.PI / 2) * wid, cy + Math.sin(a + Math.PI / 2) * wid);
    g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    g.lineTo(cx + Math.cos(a - Math.PI / 2) * wid, cy + Math.sin(a - Math.PI / 2) * wid);
    g.closePath(); g.fill();
  }
  // 芯（白っぽい）
  const core = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
  core.addColorStop(0, 'rgba(255, 255, 240, 1)');
  core.addColorStop(0.4, 'rgba(255, 226, 150, 0.7)');
  core.addColorStop(1, 'rgba(255, 160, 60, 0)');
  g.fillStyle = core; g.fillRect(0, 0, SIZE, SIZE);
  return c;
}

/** 銃口の光（横から見た炎）。左が銃口、右へ伸びて細くなる */
function drawTongue(seed) {
  const c = canvas(SIZE, SIZE / 2), g = c.getContext('2d'), r = rng(seed);
  const h = SIZE / 2, cy = h / 2;
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const len = SIZE * (0.6 + r() * 0.38), wid = h * (0.22 + r() * 0.2), off = (r() - 0.5) * h * 0.25;
    const grad = g.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, 'rgba(255, 244, 200, 0.95)');
    grad.addColorStop(0.35, 'rgba(255, 190, 90, 0.7)');
    grad.addColorStop(1, 'rgba(255, 110, 30, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, cy - wid * 0.6);
    g.quadraticCurveTo(len * 0.3, cy - wid + off, len, cy + off);
    g.quadraticCurveTo(len * 0.3, cy + wid + off, 0, cy + wid * 0.6);
    g.closePath(); g.fill();
  }
  return c;
}

/** 弾の光の筋。左がうしろ（消えていく）、右が先頭（明るい）。上下の中心が芯 */
function drawStreak() {
  const w = SIZE, h = 32, c = canvas(w, h), g = c.getContext('2d');
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = Math.abs((y + 0.5) / h - 0.5) * 2;            // 0 = 芯、1 = ふち
    const halo = Math.max(0, 1 - v) ** 1.5 * 0.6, core = v < 0.28 ? 1 : 0;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;                              // 0 = うしろ、1 = 先頭
      const along = u ** 1.6 * (u > 0.97 ? (1 - u) / 0.03 : 1);   // うしろへ向けて薄く。先頭の角は丸める
      const a = Math.min(1, (halo + core) * along);
      const i = (y * w + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** もやっとした煙のかたまり */
function drawSmoke(seed) {
  const c = canvas(SIZE, SIZE), g = c.getContext('2d'), r = rng(seed);
  for (let i = 0; i < 9; i++) {
    const x = SIZE / 2 + (r() - 0.5) * SIZE * 0.36, y = SIZE / 2 + (r() - 0.5) * SIZE * 0.36;
    const rad = SIZE * (0.18 + r() * 0.14);
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad; g.fillRect(0, 0, SIZE, SIZE);
  }
  return c;
}

/** 弾痕（黒っぽい穴と、まわりの欠け） */
function drawHole(seed) {
  const c = canvas(64, 64), g = c.getContext('2d'), r = rng(seed);
  // まわりのすす
  const soot = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  soot.addColorStop(0, 'rgba(20, 18, 16, 0.75)');
  soot.addColorStop(0.5, 'rgba(30, 28, 26, 0.32)');
  soot.addColorStop(1, 'rgba(30, 28, 26, 0)');
  g.fillStyle = soot; g.fillRect(0, 0, 64, 64);
  // 欠けた跡
  g.fillStyle = 'rgba(14, 13, 12, 0.7)';
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2, d = 6 + r() * 9, s = 2 + r() * 4;
    g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, s, 0, Math.PI * 2); g.fill();
  }
  // 穴
  g.fillStyle = 'rgba(4, 4, 4, 0.96)';
  g.beginPath(); g.arc(32, 32, 8, 0, Math.PI * 2); g.fill();
  return c;
}

/** → { glow, stars[], tongues[], streak, smoke, holes[] }（最初の1回だけ作る） */
export function fxTextures() {
  if (cache) return cache;
  cache = {
    glow: tex(drawGlow()),
    stars: Array.from({ length: STAR_VARIANTS }, (_, i) => tex(drawStar(11 + i * 7))),
    tongues: Array.from({ length: TONGUE_VARIANTS }, (_, i) => tex(drawTongue(31 + i * 5))),
    streak: tex(drawStreak()),
    smoke: tex(drawSmoke(53)),
    holes: [tex(drawHole(71)), tex(drawHole(89))],
  };
  return cache;
}

/** 全部のテクスチャの一覧（確認用の道具が使う） */
export function allFxTextures() {
  const t = fxTextures();
  return [t.glow, ...t.stars, ...t.tongues, t.streak, t.smoke, ...t.holes];
}
