// ステージの絵（見た目だけ）。画像ファイルは使わず、canvas に描いて作る。
// どの関数も { c: 色の絵, h: 高さの絵（白いほど手前。無いこともある） } を返す。toMaterial() で材質にする。
import * as THREE from 'three';

// ---- 見た目だけの数値
const ANISO = 4;                 // 斜めから見たときのぼけを減らす
const NORMAL_STRENGTH = 2.2;     // 高さの絵から作るでこぼこの強さ（既定）

/** 種から決まる乱数（同じ種なら、いつも同じ絵になる） */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mk = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
};

// ---- 部品

/** ぼんやりした明暗のむら。cell px ごとに1つの明暗を置いて、なめらかに広げる（上下左右がつながる） */
export function blotch(g, w, h, R, cell, alpha, dark = '#000', light = '#fff') {
  const n = Math.max(2, Math.round(w / cell)), m = Math.max(2, Math.round(h / cell));
  const [s, sg] = mk(n + 2, m + 2);
  const v = [];
  for (let i = 0; i < n * m; i++) v.push(R());
  for (let y = 0; y < m + 2; y++) for (let x = 0; x < n + 2; x++) {
    const r = v[((y + m - 1) % m) * n + ((x + n - 1) % n)];
    sg.globalAlpha = Math.abs(r - 0.5) * 2;
    sg.fillStyle = r < 0.5 ? dark : light;
    sg.fillRect(x, y, 1, 1);
  }
  const sx = w / n, sy = h / m;
  g.save();
  g.globalAlpha = alpha;
  g.imageSmoothingEnabled = true;
  g.drawImage(s, -sx, -sy, (n + 2) * sx, (m + 2) * sy);
  g.restore();
}

/** 細かい粒（砂利・しみ） */
export function speckle(g, w, h, R, count, r0, r1, colors, alpha) {
  g.save();
  for (let i = 0; i < count; i++) {
    g.globalAlpha = alpha * (0.4 + 0.6 * R());
    g.fillStyle = colors[(R() * colors.length) | 0];
    const r = r0 + (r1 - r0) * R() * R();
    g.beginPath(); g.arc(R() * w, R() * h, r, 0, 6.2832); g.fill();
  }
  g.restore();
}

/** ひび（折れ線） */
export function cracks(g, w, h, R, count, len, color, width = 1) {
  g.save();
  g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round';
  for (let i = 0; i < count; i++) {
    let x = R() * w, y = R() * h, a = R() * 6.2832;
    g.beginPath(); g.moveTo(x, y);
    const steps = 6 + ((R() * 10) | 0);
    for (let k = 0; k < steps; k++) {
      a += (R() - 0.5) * 1.3;
      x += Math.cos(a) * len / steps * (0.5 + R()); y += Math.sin(a) * len / steps * (0.5 + R());
      g.lineTo(x, y);
    }
    g.globalAlpha = 0.35 + 0.5 * R();
    g.stroke();
  }
  g.restore();
}

/** 上から垂れた汚れ・さびのすじ */
function streaks(g, x0, y0, w, h, R, count, color, maxLen) {
  g.save();
  for (let i = 0; i < count; i++) {
    const x = x0 + R() * w, len = maxLen * (0.25 + 0.75 * R()), wd = 1.5 + R() * 5;
    const gr = g.createLinearGradient(0, y0, 0, y0 + len);
    gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.18 + 0.4 * R();
    g.fillStyle = gr; g.fillRect(x, y0, wd, Math.min(len, h));
  }
  g.restore();
}

/** 高さの絵から、でこぼこ（法線）の絵を作る。上下左右がつながる */
export function normalFromHeight(hc, strength = NORMAL_STRENGTH) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = mk(w, h);
  const out = g.createImageData(w, h), d = out.data;
  for (let y = 0; y < h; y++) {
    const yu = ((y + h - 1) % h) * w, yd = ((y + 1) % h) * w, y0 = y * w;
    for (let x = 0; x < w; x++) {
      const xl = (x + w - 1) % w, xr = (x + 1) % w;
      const dx = (src[(y0 + xr) * 4] - src[(y0 + xl) * 4]) / 255 * strength;
      const dy = (src[(yd + x) * 4] - src[(yu + x) * 4]) / 255 * strength;
      const il = 1 / Math.hypot(dx, dy, 1), i = (y0 + x) * 4;
      d[i] = (-dx * il * 0.5 + 0.5) * 255; d[i + 1] = (dy * il * 0.5 + 0.5) * 255; d[i + 2] = (il * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return c;
}

/**
 * 絵を材質にする。o = { rough, metal, repeat: 繰り返すか（既定 true）, strength: でこぼこの強さ, color: 掛ける色 }
 * 返した材質の userData.textures に、あとで捨てる絵が入っている
 */
export function toMaterial(tex, o = {}) {
  const repeat = o.repeat !== false;
  const setup = (t) => {
    if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
    t.anisotropy = ANISO;
    return t;
  };
  const map = setup(new THREE.CanvasTexture(tex.c));
  map.colorSpace = THREE.SRGBColorSpace;
  const textures = [map];
  const p = { map, roughness: o.rough ?? 0.9, metalness: o.metal ?? 0 };
  if (o.color !== undefined) p.color = o.color;
  if (tex.h) {
    const nm = setup(new THREE.CanvasTexture(normalFromHeight(tex.h, o.strength)));
    nm.colorSpace = THREE.NoColorSpace;
    p.normalMap = nm; textures.push(nm);
  }
  const mat = new THREE.MeshStandardMaterial(p);
  mat.userData.textures = textures;
  return mat;
}

const gray = (g, w, h, v = 128) => { g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, 0, w, h); };

// ---- 地面

/** コンクリート。o = { size, base, joints: 1枚をいくつに割るか（目地）, cracks: ひびの数, holes: 型枠の穴を描くか } */
export function concrete(seed, o = {}) {
  const S = o.size || 512, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = o.base || '#8e908c'; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, S / 3, 0.12); blotch(g, S, S, R, S / 10, 0.09); blotch(g, S, S, R, 12, 0.07); blotch(g, S, S, R, 3, 0.10);
  speckle(g, S, S, R, S * 2, 0.4, 1.5, ['#3c3d3b', '#c9cac4', '#6c6a62'], 0.32);
  gray(hg, S, S); blotch(hg, S, S, R, 8, 0.22); blotch(hg, S, S, R, 2, 0.25);
  if (o.cracks) { cracks(g, S, S, R, o.cracks, S * 0.5, '#2c2c2a', 1.2); }
  if (o.joints) {
    const n = o.joints;
    for (const [cx, style, wd] of [[g, 'rgba(28,28,26,0.6)', 3], [hg, '#1c1c1c', 5]]) {
      cx.fillStyle = style;
      for (let i = 0; i <= n; i++) { const p = i * S / n; cx.fillRect(p - wd / 2, 0, wd, S); cx.fillRect(0, p - wd / 2, S, wd); }
    }
    // 目地のまわりの汚れ
    g.fillStyle = 'rgba(40,36,30,0.10)';
    for (let i = 0; i <= n; i++) { const p = i * S / n; g.fillRect(p - 9, 0, 18, S); g.fillRect(0, p - 9, S, 18); }
  }
  if (o.holes) {
    // 型枠をとめた穴（プレキャストの壁によくある並び）
    for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 2; ix++) {
      const x = S * (0.25 + 0.5 * ix), y = S * (0.25 + 0.5 * iy);
      g.fillStyle = 'rgba(30,30,28,0.55)'; g.beginPath(); g.arc(x, y, S * 0.012, 0, 6.2832); g.fill();
      hg.fillStyle = '#303030'; hg.beginPath(); hg.arc(x, y, S * 0.014, 0, 6.2832); hg.fill();
    }
  }
  return { c, h: hc };
}

/** アスファルト */
export function asphalt(seed, o = {}) {
  const S = o.size || 512, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = o.base || '#3f4042'; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, S / 3, 0.16); blotch(g, S, S, R, S / 12, 0.10); blotch(g, S, S, R, 4, 0.10);
  speckle(g, S, S, R, S * 9, 0.4, 1.3, ['#8a8b8c', '#1d1e20', '#6b6a66', '#a5a39c'], 0.42);
  // 補修のあと（少し色の違う四角）
  for (let i = 0; i < 2; i++) {
    g.fillStyle = `rgba(${R() < 0.5 ? '20,20,22' : '90,90,92'},0.16)`;
    g.fillRect(R() * S * 0.7, R() * S * 0.7, S * (0.12 + 0.2 * R()), S * (0.08 + 0.15 * R()));
  }
  cracks(g, S, S, R, 5, S * 0.55, '#141416', 1.4);
  gray(hg, S, S); blotch(hg, S, S, R, 3, 0.4); blotch(hg, S, S, R, 1.5, 0.3);
  return { c, h: hc };
}

/** 砂まじりの固い土 */
export function sand(seed, o = {}) {
  const S = o.size || 512, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = o.base || '#b3966a'; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, S / 2.5, 0.16, '#5a4022', '#f2dcae'); blotch(g, S, S, R, S / 9, 0.11, '#5a4022', '#f2dcae');
  blotch(g, S, S, R, 10, 0.08); blotch(g, S, S, R, 3, 0.10);
  speckle(g, S, S, R, S * 5, 0.4, 1.4, ['#6d5433', '#e4d0a4', '#8b7350'], 0.4);
  speckle(g, S, S, R, 70, 1.5, 4.5, ['#7b6a55', '#9a8a72', '#5f5244'], 0.7);        // 小石
  gray(hg, S, S); blotch(hg, S, S, R, 24, 0.3); blotch(hg, S, S, R, 5, 0.3); blotch(hg, S, S, R, 2, 0.25);
  speckle(hg, S, S, R, 70, 1.5, 4.5, ['#e0e0e0'], 0.8);
  return { c, h: hc };
}

// ---- 壁

/** れんがの並びを描く（色の絵と高さの絵の両方に使う）。cols × rows 個で、1段ごとに半分ずらす */
function brickRows(g, S, R, cols, rows, mortar, fill) {
  const bw = S / cols, bh = S / rows;
  for (let r = 0; r < rows; r++) for (let k = -1; k < cols; k++) {
    const x = (k + (r % 2) * 0.5) * bw, y = r * bh;
    g.fillStyle = fill(R);
    g.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
  }
}

/** れんがの壁。o = { colors: れんがの色の候補, mortar: 目地の色, cols, rows } */
export function brick(seed, o = {}) {
  const S = o.size || 512, R = rng(seed), cols = o.cols || 8, rows = o.rows || 24;
  const colors = o.colors || ['#8c4a3a', '#96523f', '#7d4234', '#a05c48', '#874838'];
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = o.mortar || '#a9a498'; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, 6, 0.12);
  brickRows(g, S, R, cols, rows, 3, (r) => colors[(r() * colors.length) | 0]);
  blotch(g, S, S, R, S / 3, 0.12); blotch(g, S, S, R, 14, 0.08); blotch(g, S, S, R, 3, 0.10);
  hg.fillStyle = '#4a4a4a'; hg.fillRect(0, 0, S, S);
  const R2 = rng(seed + 1);
  brickRows(hg, S, R2, cols, rows, 4, (r) => { const v = 185 + ((r() * 40) | 0); return `rgb(${v},${v},${v})`; });
  blotch(hg, S, S, R2, 3, 0.18);
  return { c, h: hc };
}

/** しっくい・泥の壁。o = { base, bricks: はがれた所に見せるれんがの色（無ければはがれ無し）, cracks } */
export function plaster(seed, o = {}) {
  const S = o.size || 512, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = o.base || '#c9b08a'; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, S / 2.5, 0.13, '#4c3a22', '#fff2d6'); blotch(g, S, S, R, S / 10, 0.09, '#4c3a22', '#fff2d6');
  blotch(g, S, S, R, 9, 0.06); blotch(g, S, S, R, 3, 0.08);
  speckle(g, S, S, R, S * 1.5, 0.4, 1.2, ['#7a6444', '#efe0c0'], 0.28);
  gray(hg, S, S, 150); blotch(hg, S, S, R, 20, 0.18); blotch(hg, S, S, R, 4, 0.2);
  if (o.bricks) {
    // はがれて下のれんがが見えている所（いびつな形）
    const [bc, bg] = mk(S, S), [bh, bhg] = mk(S, S);
    const cols = o.bricks;
    bg.fillStyle = '#5d4a36'; bg.fillRect(0, 0, S, S);
    brickRows(bg, S, R, 8, 24, 3, (r) => cols[(r() * cols.length) | 0]);
    bhg.fillStyle = '#383838'; bhg.fillRect(0, 0, S, S);
    brickRows(bhg, S, R, 8, 24, 4, () => '#6e6e6e');
    for (let i = 0; i < (o.patches ?? 3); i++) {
      const x = S * (0.15 + 0.7 * R()), y = S * (0.15 + 0.7 * R()), r = S * (0.05 + 0.07 * R());
      for (const [cx, src] of [[g, bc], [hg, bh]]) {
        cx.save(); cx.beginPath();
        const RR = rng(seed * 31 + i);
        for (let k = 0; k <= 14; k++) {
          const a = k / 14 * 6.2832, rr = r * (0.6 + 0.8 * RR());
          const px = x + Math.cos(a) * rr * 1.4, py = y + Math.sin(a) * rr;
          if (k === 0) cx.moveTo(px, py); else cx.lineTo(px, py);
        }
        cx.closePath(); cx.clip(); cx.drawImage(src, 0, 0); cx.restore();
      }
    }
  }
  cracks(g, S, S, R, o.cracks ?? 4, S * 0.45, '#4a3a28', 1.1);
  return { c, h: hc };
}

/** 土のうの壁（横2個 × 縦3段で1枚） */
export function sandbags(seed, o = {}) {
  const W = 512, H = 256, R = rng(seed), cols = 2, rows = 3;
  const [c, g] = mk(W, H), [hc, hg] = mk(W, H);
  g.fillStyle = '#3b3122'; g.fillRect(0, 0, W, H);
  hg.fillStyle = '#101010'; hg.fillRect(0, 0, W, H);
  const bw = W / cols, bh = H / rows, tones = o.colors || ['#a8946a', '#9c8960', '#b09c74', '#948258'];
  const round = (cx, x, y, w, h, r) => { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); };
  for (let r = 0; r < rows; r++) for (let k = -1; k <= cols; k++) {
    const x = (k + (r % 2) * 0.5) * bw + 3, y = r * bh + 2, w = bw - 6, h = bh - 4;
    round(g, x, y, w, h, h * 0.42); g.fillStyle = tones[(R() * tones.length) | 0]; g.fill();
    // 上が明るく、下が暗い（ふくらみ）
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(255,245,215,0.22)'); gr.addColorStop(0.45, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.38)');
    round(g, x, y, w, h, h * 0.42); g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(60,48,30,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x + w * 0.08, y + h * 0.5); g.lineTo(x + w * 0.92, y + h * 0.5 + (R() - 0.5) * 4); g.stroke();   // 縫い目
    const hgr = hg.createLinearGradient(0, y, 0, y + h);
    hgr.addColorStop(0, '#505050'); hgr.addColorStop(0.5, '#f0f0f0'); hgr.addColorStop(1, '#505050');
    round(hg, x, y, w, h, h * 0.42); hg.fillStyle = hgr; hg.fill();
  }
  blotch(g, W, H, R, 60, 0.12); blotch(g, W, H, R, 2, 0.16);       // 布の目
  blotch(hg, W, H, R, 2, 0.12);
  return { c, h: hc };
}

// ---- 木・鉄

/** 木箱の1面（1枚の絵を1面にぴったり貼る）。o = { tone: 板の色, stencil: 白い印を描くか } */
export function crate(seed, o = {}) {
  const S = 256, R = rng(seed), F = 26, n = 5;
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  const tone = o.tone || [150, 112, 66];
  const col = (k) => `rgb(${(tone[0] * k) | 0},${(tone[1] * k) | 0},${(tone[2] * k) | 0})`;
  const plank = (x, y, w, h, vertical, lift) => {
    g.fillStyle = col(0.82 + 0.3 * R()); g.fillRect(x, y, w, h);
    // 木目
    g.strokeStyle = 'rgba(60,38,16,0.22)'; g.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      if (vertical) { const px = x + R() * w; g.moveTo(px, y); g.bezierCurveTo(px + (R() - 0.5) * 6, y + h * 0.3, px + (R() - 0.5) * 6, y + h * 0.7, px + (R() - 0.5) * 4, y + h); }
      else { const py = y + R() * h; g.moveTo(x, py); g.bezierCurveTo(x + w * 0.3, py + (R() - 0.5) * 6, x + w * 0.7, py + (R() - 0.5) * 6, x + w, py + (R() - 0.5) * 4); }
      g.stroke();
    }
    g.strokeStyle = 'rgba(30,18,6,0.65)'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    hg.fillStyle = `rgb(${lift},${lift},${lift})`; hg.fillRect(x + 2, y + 2, w - 4, h - 4);
  };
  hg.fillStyle = '#202020'; hg.fillRect(0, 0, S, S);
  const pw = (S - 2 * F) / n;
  for (let i = 0; i < n; i++) plank(F + i * pw, F, pw, S - 2 * F, true, 120);
  // 斜めの筋交い
  g.save(); g.translate(S / 2, S / 2); g.rotate(-Math.atan2(S - 2 * F, S - 2 * F));
  const dl = Math.hypot(S - 2 * F, S - 2 * F);
  g.fillStyle = col(0.95); g.fillRect(-dl / 2, -F * 0.42, dl, F * 0.84);
  g.strokeStyle = 'rgba(30,18,6,0.6)'; g.lineWidth = 2; g.strokeRect(-dl / 2, -F * 0.42, dl, F * 0.84);
  g.restore();
  hg.save(); hg.translate(S / 2, S / 2); hg.rotate(-Math.PI / 4); hg.fillStyle = '#b4b4b4'; hg.fillRect(-dl / 2, -F * 0.4, dl, F * 0.8); hg.restore();
  // 枠
  plank(0, 0, S, F, false, 235); plank(0, S - F, S, F, false, 235); plank(0, F, F, S - 2 * F, true, 235); plank(S - F, F, F, S - 2 * F, true, 235);
  // 釘
  for (const [x, y] of [[F / 2, F / 2], [S - F / 2, F / 2], [F / 2, S - F / 2], [S - F / 2, S - F / 2], [S / 2, F / 2], [S / 2, S - F / 2]]) {
    g.fillStyle = 'rgba(25,25,28,0.8)'; g.beginPath(); g.arc(x, y, 2.4, 0, 6.2832); g.fill();
  }
  if (o.stencil) {
    g.save(); g.globalAlpha = 0.55; g.fillStyle = '#e9e2cf';
    g.fillRect(S * 0.3, S * 0.62, S * 0.4, 7); g.fillRect(S * 0.3, S * 0.62 + 13, S * 0.26, 7);
    g.restore();
  }
  blotch(g, S, S, R, 60, 0.14); blotch(g, S, S, R, 2.5, 0.10);
  return { c, h: hc };
}

/**
 * コンテナの側面を、絵の中の四角に描く。o = { door: 扉の面か, period: 波の幅 px, mark: 白い印 }
 * 色の絵 g と高さの絵 hg の両方に描く
 */
export function paintContainer(g, hg, x, y, w, h, color, R, o = {}) {
  const rail = h * 0.045, post = w * 0.012 + 6, p = o.period || 34;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  hg.save(); hg.beginPath(); hg.rect(x, y, w, h); hg.clip();
  g.fillStyle = color; g.fillRect(x, y, w, h);
  hg.fillStyle = '#787878'; hg.fillRect(x, y, w, h);
  if (o.door) {
    // 両開きの扉: 平らな板に、縦の棒（かんぬき）と、ちょうつがい
    const half = (w - 2 * post) / 2;
    for (let d = 0; d < 2; d++) {
      const dx = x + post + d * half;
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 3; g.strokeRect(dx + 2, y + rail + 2, half - 4, h - 2 * rail - 4);
      hg.fillStyle = '#909090'; hg.fillRect(dx + 4, y + rail + 4, half - 8, h - 2 * rail - 8);
      for (let k = 0; k < 2; k++) {
        const bx = dx + half * (0.28 + 0.44 * k);
        g.fillStyle = 'rgba(205,208,210,0.85)'; g.fillRect(bx - 3, y + rail, 6, h - 2 * rail);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(bx + 3, y + rail, 2, h - 2 * rail);
        hg.fillStyle = '#e8e8e8'; hg.fillRect(bx - 3, y + rail, 6, h - 2 * rail);
        g.fillStyle = 'rgba(40,42,46,0.9)'; g.fillRect(bx - 10, y + h * 0.56, 20, 9);     // 取っ手
      }
      for (let k = 0; k < 4; k++) {
        const hy = y + rail + (h - 2 * rail) * (0.1 + 0.8 * k / 3), hx = d === 0 ? dx + 2 : dx + half - 12;
        g.fillStyle = 'rgba(30,30,34,0.75)'; g.fillRect(hx, hy - 4, 10, 8);
      }
    }
  } else {
    // 波板: 縦の山と谷
    for (let px = x + post; px < x + w - post; px += p) {
      const gr = g.createLinearGradient(px, 0, px + p, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0.30)'); gr.addColorStop(0.18, 'rgba(0,0,0,0.05)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.13)');
      gr.addColorStop(0.62, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.8, 'rgba(0,0,0,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.30)');
      g.fillStyle = gr; g.fillRect(px, y + rail, p, h - 2 * rail);
      const hgr = hg.createLinearGradient(px, 0, px + p, 0);
      hgr.addColorStop(0, '#2a2a2a'); hgr.addColorStop(0.28, '#d8d8d8'); hgr.addColorStop(0.66, '#d8d8d8'); hgr.addColorStop(1, '#2a2a2a');
      hg.fillStyle = hgr; hg.fillRect(px, y + rail, p, h - 2 * rail);
    }
    if (o.mark) {
      // 会社の印のつもりの白い帯と、番号のつもりの小さい四角
      g.save(); g.globalAlpha = 0.8; g.fillStyle = '#e8e8e4';
      const mx = x + w * (0.12 + 0.5 * R()), my = y + h * 0.22;
      g.fillRect(mx, my, w * 0.16, h * 0.07); g.fillRect(mx, my + h * 0.1, w * 0.1, h * 0.035);
      for (let k = 0; k < 6; k++) g.fillRect(x + w * 0.74 + k * 11, y + h * 0.16, 7, 11);
      g.restore();
    }
  }
  // 上下の枠と、両端の柱
  g.fillStyle = 'rgba(0,0,0,0.32)'; g.fillRect(x, y, w, rail); g.fillRect(x, y + h - rail, w, rail);
  g.fillRect(x, y, post, h); g.fillRect(x + w - post, y, post, h);
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x, y + rail - 2, w, 2);
  hg.fillStyle = '#f4f4f4'; hg.fillRect(x, y, w, rail); hg.fillRect(x, y + h - rail, w, rail); hg.fillRect(x, y, post, h); hg.fillRect(x + w - post, y, post, h);
  // すみの金具
  g.fillStyle = 'rgba(20,20,24,0.55)';
  for (const [cx, cy] of [[x, y], [x + w - post * 1.6, y], [x, y + h - rail * 1.5], [x + w - post * 1.6, y + h - rail * 1.5]]) g.fillRect(cx, cy, post * 1.6, rail * 1.5);
  // さびと汚れ
  streaks(g, x, y + rail, w, h, R, o.rust ?? 16, 'rgba(96,52,24,0.9)', h * 0.55);
  streaks(g, x, y + rail, w, h, R, 10, 'rgba(20,20,20,0.8)', h * 0.4);
  const dirt = g.createLinearGradient(0, y + h * 0.72, 0, y + h);
  dirt.addColorStop(0, 'rgba(70,58,44,0)'); dirt.addColorStop(1, 'rgba(70,58,44,0.42)');
  g.fillStyle = dirt; g.fillRect(x, y + h * 0.72, w, h * 0.28);
  for (let i = 0; i < 26; i++) {     // こすれ・へこみ
    g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},${0.05 + 0.1 * R()})`;
    g.fillRect(x + R() * w, y + R() * h, 6 + R() * 50, 1 + R() * 2.5);
  }
  g.restore(); hg.restore();
}

/** コンテナ1個の1面（1枚の絵を1面にぴったり貼る） */
export function containerFace(seed, color, o = {}) {
  const W = o.w || 512, H = o.h || 512, R = rng(seed);
  const [c, g] = mk(W, H), [hc, hg] = mk(W, H);
  paintContainer(g, hg, 0, 0, W, H, color, R, o);
  blotch(g, W, H, R, 90, 0.10); blotch(g, W, H, R, 3, 0.05);
  return { c, h: hc };
}

/** コンテナを積んだ壁（横 cols 個 × 縦2段を1枚に）。colors から順に色を選ぶ */
export function containerWall(seed, colors, o = {}) {
  const W = 2048, H = 1024, R = rng(seed), cols = o.cols || 2;
  const [c, g] = mk(W, H), [hc, hg] = mk(W, H);
  let k = (R() * colors.length) | 0;
  for (let r = 0; r < 2; r++) for (let i = 0; i < cols; i++) {
    paintContainer(g, hg, i * W / cols, r * H / 2, W / cols, H / 2, colors[k % colors.length], R, { mark: R() < 0.7, period: 34 });
    k += 1 + ((R() * 2) | 0);
  }
  // 段のあいだのすきま
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, H / 2 - 2, W, 4);
  hg.fillStyle = '#000'; hg.fillRect(0, H / 2 - 3, W, 6);
  for (let i = 0; i <= cols; i++) { g.fillRect(i * W / cols - 2, 0, 4, H); hg.fillRect(i * W / cols - 3, 0, 6, H); }
  blotch(g, W, H, R, 200, 0.10); blotch(g, W, H, R, 3, 0.05);
  return { c, h: hc };
}

/** 塗った鉄のタンク（円柱にぐるっと巻く） */
export function tank(seed, color, o = {}) {
  const W = 1024, H = 512, R = rng(seed);
  const [c, g] = mk(W, H), [hc, hg] = mk(W, H);
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  gray(hg, W, H, 120);
  blotch(g, W, H, R, 160, 0.12); blotch(g, W, H, R, 30, 0.06);
  // 溶接の帯と、びょう
  for (const fy of [0.0, 0.34, 0.67, 0.97]) {
    const y = H * fy;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, W, 14); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y, W, 3);
    hg.fillStyle = '#e6e6e6'; hg.fillRect(0, y, W, 14);
    for (let x = 16; x < W; x += 40) { g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.arc(x, y + 7, 3, 0, 6.2832); g.fill(); }
    streaks(g, 0, y + 12, W, H, R, 22, 'rgba(100,54,24,0.9)', H * 0.28);
  }
  if (o.band) {     // 注意の帯（黄と黒）
    const y = H * 0.44, bh = H * 0.11;
    g.fillStyle = '#d9b019'; g.fillRect(0, y, W, bh);
    g.fillStyle = '#1c1c1e';
    for (let x = -bh; x < W + bh; x += 64) { g.beginPath(); g.moveTo(x, y + bh); g.lineTo(x + 32, y + bh); g.lineTo(x + 32 + bh, y); g.lineTo(x + bh, y); g.closePath(); g.fill(); }
    blotch(g, W, H, R, 20, 0.08);
  }
  const dirt = g.createLinearGradient(0, H * 0.75, 0, H);
  dirt.addColorStop(0, 'rgba(60,50,38,0)'); dirt.addColorStop(1, 'rgba(60,50,38,0.5)');
  g.fillStyle = dirt; g.fillRect(0, H * 0.75, W, H * 0.25);
  blotch(g, W, H, R, 3, 0.06);
  return { c, h: hc };
}

/** しま鋼板（すべり止めの鉄板） */
export function treadPlate(seed, o = {}) {
  const S = 256, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = o.base || '#5c6064'; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, 70, 0.16); blotch(g, S, S, R, 4, 0.10);
  gray(hg, S, S, 90);
  const n = 8, st = S / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const cx = (x + 0.5) * st, cy = (y + 0.5) * st, a = ((x + y) % 2 ? 1 : -1) * Math.PI / 4;
    for (const [ctx, style] of [[g, 'rgba(235,238,240,0.30)'], [hg, '#f0f0f0']]) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a); ctx.fillStyle = style;
      ctx.beginPath(); ctx.ellipse(0, 0, st * 0.36, st * 0.1, 0, 0, 6.2832); ctx.fill(); ctx.restore();
    }
  }
  speckle(g, S, S, R, 120, 1, 5, ['#7a4a26', '#3a3c40'], 0.25);       // さび
  return { c, h: hc };
}

/** 配電盤のような鉄の箱の1面（1枚を1面にぴったり） */
export function cabinet(seed, color, o = {}) {
  const S = 256, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = color; g.fillRect(0, 0, S, S);
  gray(hg, S, S, 110);
  blotch(g, S, S, R, 80, 0.12);
  const doors = o.doors ?? 2, m = 12, dw = (S - 2 * m) / doors;
  for (let d = 0; d < doors; d++) {
    const x = m + d * dw;
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2.5; g.strokeRect(x + 2, m, dw - 4, S - 2 * m - 8);
    hg.fillStyle = '#d0d0d0'; hg.fillRect(x + 4, m + 2, dw - 8, S - 2 * m - 12);
    // 通気のよろい
    for (let k = 0; k < 6; k++) {
      const y = m + 22 + k * 9;
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x + dw * 0.2, y, dw * 0.6, 4);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + dw * 0.2, y + 4, dw * 0.6, 2);
      hg.fillStyle = '#404040'; hg.fillRect(x + dw * 0.2, y, dw * 0.6, 4);
    }
    g.fillStyle = 'rgba(30,30,34,0.85)'; g.fillRect(x + (d === 0 ? dw - 16 : 8), S * 0.55, 7, 26);       // 取っ手
  }
  // 注意の印（黄色い三角）
  g.fillStyle = '#e3bb1d'; g.beginPath(); g.moveTo(S * 0.5 - dw * 0.5 + 34, S * 0.80); g.lineTo(S * 0.5 - dw * 0.5 + 58, S * 0.80); g.lineTo(S * 0.5 - dw * 0.5 + 46, S * 0.70); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, S - 10, S, 10);      // 台
  streaks(g, 0, m, S, S, R, 8, 'rgba(90,50,24,0.9)', S * 0.4);
  blotch(g, S, S, R, 3, 0.06);
  return { c, h: hc };
}

/** 屋根や上の面に使う、汚れた平らな面 */
export function flatTop(seed, base) {
  const S = 256, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  blotch(g, S, S, R, 90, 0.2); blotch(g, S, S, R, 20, 0.12); blotch(g, S, S, R, 3, 0.10);
  speckle(g, S, S, R, 200, 0.5, 2.5, ['#2a2a2a', '#d8d8d0'], 0.25);
  gray(hg, S, S); blotch(hg, S, S, R, 5, 0.2);
  return { c, h: hc };
}

// ---- 建物の面

/** 窓を1つ描く。空が映ったガラスと枠 */
function windowAt(g, hg, x, y, w, h, R, o = {}) {
  const fr = o.frame || '#d9d6cc';
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x - 5, y - 5, w + 10, h + 12);      // くぼみの影
  hg.fillStyle = '#303030'; hg.fillRect(x - 5, y - 5, w + 10, h + 10);
  const gr = g.createLinearGradient(0, y, 0, y + h);
  const dark = R() < (o.darkChance ?? 0.35);
  gr.addColorStop(0, dark ? '#1e2630' : '#6f8fae'); gr.addColorStop(0.55, dark ? '#161b22' : '#3d5068'); gr.addColorStop(1, '#141920');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  if (!dark && R() < 0.5) { g.fillStyle = 'rgba(235,225,200,0.5)'; g.fillRect(x, y, w * (0.25 + 0.3 * R()), h); }      // カーテン
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(x, y + h * 0.7); g.lineTo(x + w * 0.6, y); g.lineTo(x + w * 0.85, y); g.lineTo(x, y + h); g.closePath(); g.fill();
  g.strokeStyle = fr; g.lineWidth = 5; g.strokeRect(x, y, w, h);
  g.lineWidth = 3; g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); if (o.cross) { g.moveTo(x, y + h * 0.42); g.lineTo(x + w, y + h * 0.42); } g.stroke();
  g.fillStyle = o.sill || '#b9b6ac'; g.fillRect(x - 9, y + h + 2, w + 18, 8);       // 窓台
  hg.fillStyle = '#e8e8e8'; hg.fillRect(x - 9, y + h + 2, w + 18, 8);
  hg.strokeStyle = '#c8c8c8'; hg.lineWidth = 5; hg.strokeRect(x, y, w, h);
  // 窓の下の雨だれ
  streaks(g, x - 6, y + h + 10, w + 12, 200, R, 5, 'rgba(30,26,22,0.8)', 110);
}

/**
 * 街の建物の面（2階ぶん。幅12 m × 高さ6 m を1枚に）。base は壁の絵（れんが など）
 * o = { awning: 1階のひさしの色, shop: 1階の並び }
 */
export function cityFacade(seed, base, o = {}) {
  const W = 2048, H = 1024, R = rng(seed);
  const [c, g] = mk(W, H), [hc, hg] = mk(W, H);
  // 壁を敷きつめる（base は 2 m ぶんの絵 → 12 m に6枚）
  const tw = W / 6, th = H / 3;
  for (let y = 0; y < 3; y++) for (let x = 0; x < 6; x++) { g.drawImage(base.c, x * tw, y * th, tw, th); hg.drawImage(base.h, x * tw, y * th, tw, th); }
  blotch(g, W, H, R, 260, 0.14); blotch(g, W, H, R, 60, 0.07);
  const band = (y, h, col, lift) => { g.fillStyle = col; g.fillRect(0, y, W, h); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, y + h, W, 5); hg.fillStyle = lift; hg.fillRect(0, y, W, h); };
  band(0, 34, '#8d8a80', '#f2f2f2');                 // 上のふち
  band(H * 0.5 - 14, 28, '#9a968b', '#e8e8e8');      // 階のあいだの帯
  band(H - 70, 70, '#6f6d68', '#d8d8d8');            // 足もとの台
  // 2階の窓
  const n = 6, ww = 150, wh = 250;
  for (let i = 0; i < n; i++) windowAt(g, hg, (i + 0.5) * W / n - ww / 2, 92, ww, wh, R, { cross: true });
  // 1階: 店のシャッター・扉・窓
  const row = o.shop || ['shutter', 'door', 'window', 'shutter', 'window', 'door'];
  for (let i = 0; i < row.length; i++) {
    const cx = (i + 0.5) * W / row.length, y0 = H * 0.5 + 40, hh = H - 70 - y0;
    if (row[i] === 'shutter') {
      const w = 250, x = cx - w / 2;
      g.fillStyle = '#7d848a'; g.fillRect(x, y0, w, hh);
      for (let y = y0; y < y0 + hh; y += 14) { g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, y, w, 4); g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x, y + 4, w, 3); hg.fillStyle = '#404040'; hg.fillRect(x, y, w, 4); hg.fillStyle = '#d0d0d0'; hg.fillRect(x, y + 4, w, 10); }
      g.strokeStyle = '#4a4e52'; g.lineWidth = 8; g.strokeRect(x, y0, w, hh);
      streaks(g, x, y0, w, hh, R, 9, 'rgba(90,50,24,0.9)', hh * 0.7);
    } else if (row[i] === 'door') {
      const w = 150, x = cx - w / 2;
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x - 8, y0 - 8, w + 16, hh + 8);
      g.fillStyle = R() < 0.5 ? '#3f3229' : '#2f4a43'; g.fillRect(x, y0, w, hh);
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 3; g.strokeRect(x + 16, y0 + 18, w - 32, hh * 0.4); g.strokeRect(x + 16, y0 + hh * 0.52, w - 32, hh * 0.4);
      g.fillStyle = '#c9b46a'; g.fillRect(x + w - 26, y0 + hh * 0.5, 10, 22);
      hg.fillStyle = '#303030'; hg.fillRect(x - 8, y0 - 8, w + 16, hh + 8); hg.fillStyle = '#808080'; hg.fillRect(x, y0, w, hh);
    } else {
      windowAt(g, hg, cx - 115, y0 + 10, 230, hh * 0.62, R, { darkChance: 0.6 });
    }
    if (o.awning && row[i] !== 'door') {
      // ひさし（チームの色）
      const w = 290, x = cx - w / 2, y = y0 - 34;
      g.fillStyle = o.awning; g.fillRect(x, y, w, 40);
      g.fillStyle = 'rgba(255,255,255,0.35)'; for (let k = 0; k < 6; k++) g.fillRect(x + k * w / 6, y, w / 12, 40);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y + 40, w, 10);
      hg.fillStyle = '#ffffff'; hg.fillRect(x, y, w, 40);
    }
  }
  // 足もとの汚れ
  const dirt = g.createLinearGradient(0, H * 0.8, 0, H);
  dirt.addColorStop(0, 'rgba(40,34,28,0)'); dirt.addColorStop(1, 'rgba(40,34,28,0.4)');
  g.fillStyle = dirt; g.fillRect(0, H * 0.8, W, H * 0.2);
  return { c, h: hc };
}

/** 遠くの建物の面（窓が並ぶだけ。幅8 m × 高さ6 m を1枚に、2階ぶん） */
export function towerFacade(seed, wall, o = {}) {
  const S = 512, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.fillStyle = wall; g.fillRect(0, 0, S, S);
  gray(hg, S, S, 170);
  blotch(g, S, S, R, 120, 0.14); blotch(g, S, S, R, 4, 0.06);
  const cols = o.cols || 4;
  for (let r = 0; r < 2; r++) for (let i = 0; i < cols; i++) {
    const w = S / cols * 0.56, h = S / 2 * 0.5, x = (i + 0.5) * S / cols - w / 2, y = r * S / 2 + S / 2 * 0.22;
    const dark = R() < 0.5;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, dark ? '#222b36' : '#7797b6'); gr.addColorStop(1, dark ? '#141920' : '#34465c');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x - 3, y + h, w + 6, 5);
    hg.fillStyle = '#505050'; hg.fillRect(x, y, w, h);
  }
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, S / 2 - 3, S, 6); g.fillRect(0, S - 3, S, 3); g.fillRect(0, 0, S, 3);
  return { c, h: hc };
}

/**
 * 砂漠の町の壁（幅12 m × 高さ6 m を1枚に）。base はしっくいの絵
 * o = { banner: 垂らす布の色（チームの色） }
 */
export function adobeWall(seed, base, o = {}) {
  const W = 2048, H = 1024, R = rng(seed);
  const [c, g] = mk(W, H), [hc, hg] = mk(W, H);
  const tw = W / 4, th = H / 2;        // base は 3 m ぶん
  for (let y = 0; y < 2; y++) for (let x = 0; x < 4; x++) { g.drawImage(base.c, x * tw, y * th, tw, th); hg.drawImage(base.h, x * tw, y * th, tw, th); }
  blotch(g, W, H, R, 300, 0.16, '#3c2a14', '#fff0d0'); blotch(g, W, H, R, 70, 0.07);
  // 上のふち（屋上の手すり壁）と、はりの先
  g.fillStyle = 'rgba(70,50,28,0.35)'; g.fillRect(0, 0, W, 26); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 26, W, 5);
  hg.fillStyle = '#f0f0f0'; hg.fillRect(0, 0, W, 26);
  for (let x = 60; x < W; x += 170) {
    const y = 150 + (R() - 0.5) * 6;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + 5, y + 16, 17, 22, 0, 0, 6.2832); g.fill();       // 影
    g.fillStyle = '#5b4126'; g.beginPath(); g.arc(x, y, 15, 0, 6.2832); g.fill();
    g.fillStyle = '#7a5a36'; g.beginPath(); g.arc(x - 2, y - 2, 9, 0, 6.2832); g.fill();
    hg.fillStyle = '#ffffff'; hg.beginPath(); hg.arc(x, y, 15, 0, 6.2832); hg.fill();
  }
  // 小さい窓（木のよろい戸）と、扉
  const items = ['win', 'door', 'win', 'arch', 'win', 'door'];
  for (let i = 0; i < items.length; i++) {
    const cx = (i + 0.5) * W / items.length + (R() - 0.5) * 40;
    // 2階の窓
    const w2 = 96, h2 = 130, x2 = cx - w2 / 2, y2 = 250;
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x2 - 6, y2 - 6, w2 + 12, h2 + 12);
    g.fillStyle = R() < 0.5 ? '#1c1814' : '#3f5a66'; g.fillRect(x2, y2, w2, h2);
    g.strokeStyle = '#5f4429'; g.lineWidth = 6; g.strokeRect(x2, y2, w2, h2);
    g.lineWidth = 3; for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x2 + k * w2 / 4, y2); g.lineTo(x2 + k * w2 / 4, y2 + h2); g.stroke(); }
    hg.fillStyle = '#383838'; hg.fillRect(x2 - 6, y2 - 6, w2 + 12, h2 + 12);
    streaks(g, x2, y2 + h2 + 4, w2, 200, R, 4, 'rgba(60,42,24,0.8)', 120);
    const y0 = H * 0.56, hh = H - y0;
    if (items[i] === 'door' || items[i] === 'arch') {
      const w = items[i] === 'arch' ? 190 : 150, x = cx - w / 2;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath(); g.moveTo(x - 8, H); g.lineTo(x - 8, y0 + 60); g.quadraticCurveTo(cx, y0 - (items[i] === 'arch' ? 60 : 8), x + w + 8, y0 + 60); g.lineTo(x + w + 8, H); g.closePath(); g.fill();
      hg.fillStyle = '#2a2a2a'; hg.fillRect(x - 8, y0, w + 16, hh);
      g.fillStyle = items[i] === 'arch' ? '#15110d' : '#4d6f7c';
      g.beginPath(); g.moveTo(x, H); g.lineTo(x, y0 + 64); g.quadraticCurveTo(cx, y0 + (items[i] === 'arch' ? -44 : 6), x + w, y0 + 64); g.lineTo(x + w, H); g.closePath(); g.fill();
      if (items[i] === 'door') {
        g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 3;
        for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(x + k * w / 5, y0 + 50); g.lineTo(x + k * w / 5, H); g.stroke(); }
        g.fillStyle = '#2a2a2c'; g.fillRect(x + w - 30, y0 + hh * 0.5, 9, 20);
      }
    } else {
      const w = 130, h = 150, x = cx - w / 2, y = y0 + 60;
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x - 6, y - 6, w + 12, h + 12);
      g.fillStyle = '#6b4c2c'; g.fillRect(x, y, w, h);
      for (let yy = y + 6; yy < y + h; yy += 12) { g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x + 6, yy, w - 12, 4); }
      g.strokeStyle = '#4a321a'; g.lineWidth = 5; g.strokeRect(x, y, w, h); g.beginPath(); g.moveTo(cx, y); g.lineTo(cx, y + h); g.stroke();
      hg.fillStyle = '#3c3c3c'; hg.fillRect(x - 6, y - 6, w + 12, h + 12);
    }
    if (o.banner && i % 2 === 0) {
      // 垂らした布（チームの色）
      const w = 120, x = cx + 110, y = 60, h = 330;
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x + 8, y + 8, w, h);
      const gr = g.createLinearGradient(x, 0, x + w, 0);
      gr.addColorStop(0, o.banner); gr.addColorStop(0.3, o.bannerLight || o.banner); gr.addColorStop(0.6, o.banner); gr.addColorStop(1, o.bannerDark || o.banner);
      g.fillStyle = gr; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h); g.lineTo(x + w / 2, y + h - 34); g.lineTo(x, y + h); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(x + 16, y + 44, w - 32, 10); g.fillRect(x + 16, y + h - 96, w - 32, 10);
      g.fillStyle = '#4a321a'; g.fillRect(x - 12, y - 8, w + 24, 10);
    }
  }
  // 足もと: 雨と砂で削れた帯
  const dirt = g.createLinearGradient(0, H * 0.78, 0, H);
  dirt.addColorStop(0, 'rgba(96,70,40,0)'); dirt.addColorStop(1, 'rgba(96,70,40,0.5)');
  g.fillStyle = dirt; g.fillRect(0, H * 0.78, W, H * 0.22);
  cracks(g, W, H, R, 9, 260, '#4a3a28', 1.6);
  return { c, h: hc };
}

/** 小屋の1面（1枚を1面にぴったり）。base は壁の絵、o = { door, window, panel: 縦の継ぎ目の数, roofLine } */
export function hutFace(seed, base, o = {}) {
  const S = 512, R = rng(seed);
  const [c, g] = mk(S, S), [hc, hg] = mk(S, S);
  g.drawImage(base.c, 0, 0, S, S); hg.drawImage(base.h, 0, 0, S, S);
  blotch(g, S, S, R, 130, 0.14);
  if (o.panel) {
    for (let i = 0; i <= o.panel; i++) { const x = i * S / o.panel; g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x - 2, 0, 4, S); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 2, 0, 2, S); hg.fillStyle = '#383838'; hg.fillRect(x - 2, 0, 4, S); }
  }
  g.fillStyle = o.trim || 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, S, 20); g.fillRect(0, S - 26, S, 26);
  hg.fillStyle = '#f0f0f0'; hg.fillRect(0, 0, S, 20); hg.fillRect(0, S - 26, S, 26);
  if (o.door) {
    const w = 150, h = 330, x = S * 0.62, y = S - 26 - h;
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x - 7, y - 7, w + 14, h + 7);
    g.fillStyle = o.door; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 3; g.strokeRect(x + 14, y + 16, w - 28, h * 0.42); g.strokeRect(x + 14, y + h * 0.54, w - 28, h * 0.4);
    g.fillStyle = '#c8c8c0'; g.fillRect(x + 16, y + h * 0.5, 9, 22);
    hg.fillStyle = '#404040'; hg.fillRect(x - 7, y - 7, w + 14, h + 7); hg.fillStyle = '#909090'; hg.fillRect(x, y, w, h);
  }
  if (o.window) windowAt(g, hg, S * 0.14, S * 0.26, 170, 150, R, { cross: false, frame: o.frame, sill: o.sill });
  streaks(g, 0, 20, S, S, R, 12, 'rgba(50,40,30,0.8)', S * 0.4);
  const dirt = g.createLinearGradient(0, S * 0.75, 0, S);
  dirt.addColorStop(0, 'rgba(60,48,34,0)'); dirt.addColorStop(1, 'rgba(60,48,34,0.42)');
  g.fillStyle = dirt; g.fillRect(0, S * 0.75, S, S * 0.25);
  return { c, h: hc };
}

/** 色の絵に、色の帯を足した写しを作る（注意のしま など）。draw(g, w, h) で上に描く */
export function withPaint(tex, draw) {
  const [c, g] = mk(tex.c.width, tex.c.height);
  g.drawImage(tex.c, 0, 0);
  draw(g, c.width, c.height);
  return { c, h: tex.h };
}

/** 斜めのしま（注意の帯）を四角に描く。b が null なら、a のしまだけを描く（あいだは透ける） */
export function hazard(g, x, y, w, h, a = '#d9b019', b = '#1c1c1e', step = 36) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (b) { g.fillStyle = a; g.fillRect(x, y, w, h); }
  g.fillStyle = b || a;
  for (let px = x - h; px < x + w + h; px += step * 2) { g.beginPath(); g.moveTo(px, y + h); g.lineTo(px + step, y + h); g.lineTo(px + step + h, y); g.lineTo(px + h, y); g.closePath(); g.fill(); }
  g.restore();
}
