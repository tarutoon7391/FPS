// 形を組むための小道具（見た目だけ）。丸みのある箱・筒・球・輪切りの形を、1つの BufferGeometry にまとめる。
// まとめた形は頂点ごとに色を持つ（材質は vertexColors: true で使う）。向きは前が -z、右が +x、上が +y。
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();
const _nm = new THREE.Matrix3(), _c = new THREE.Color();

/** 部品をためて、最後に1つの形にする */
export class Kit {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.uv = []; this.idx = []; this.base = 0; }

  /**
   * g: 足す形（足したあと捨てる）。
   * o: { p: [x, y, z] 位置, r: [rx, ry, rz] 回転（XYZ の順）, s: 倍率（数か [sx, sy, sz]）, c: 色（0xrrggbb。無ければ形の色、それも無ければ白） }
   */
  add(g, o = {}) {
    const p = o.p || [0, 0, 0], r = o.r || [0, 0, 0];
    const s = o.s === undefined ? [1, 1, 1] : (typeof o.s === 'number' ? [o.s, o.s, o.s] : o.s);
    _q.setFromEuler(_e.set(r[0], r[1], r[2], 'XYZ'));
    _m.compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
    _nm.getNormalMatrix(_m);
    _c.setHex(o.c ?? 0xffffff);
    const gp = g.attributes.position, gn = g.attributes.normal, gu = g.attributes.uv, gi = g.index;
    const gc = o.c === undefined ? g.attributes.color : null;      // 色を言わなければ、形がもともと持っている色を使う
    for (let i = 0; i < gp.count; i++) {
      _p.fromBufferAttribute(gp, i).applyMatrix4(_m);
      _n.fromBufferAttribute(gn, i).applyMatrix3(_nm).normalize();
      this.pos.push(_p.x, _p.y, _p.z);
      this.nrm.push(_n.x, _n.y, _n.z);
      if (gc) this.col.push(gc.getX(i), gc.getY(i), gc.getZ(i)); else this.col.push(_c.r, _c.g, _c.b);
      if (gu) this.uv.push(gu.getX(i), gu.getY(i)); else this.uv.push(0, 0);
    }
    if (gi) for (let i = 0; i < gi.count; i++) this.idx.push(gi.getX(i) + this.base);
    else for (let i = 0; i < gp.count; i++) this.idx.push(i + this.base);
    this.base += gp.count;
    g.dispose();
    return this;
  }

  build() {
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    out.setIndex(this.idx);
    return out;
  }
}

/** 角を丸めた箱（r = 丸みの半径）。角は1段の面取りを、なめらかな法線でつないだもの */
export function rbox(w, h, d, r = 0.004) {
  const half = [w / 2, h / 2, d / 2];
  r = Math.min(r, half[0] * 0.98, half[1] * 0.98, half[2] * 0.98);
  if (r <= 1e-5) return new THREE.BoxGeometry(w, h, d);
  const pos = [], nrm = [], uv = [], idx = [];
  let base = 0;
  // 面ごと: 面の向きの軸 a と、面の中の2軸 u・v
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3;
    const cu = [-half[u], -half[u] + r, half[u] - r, half[u]];
    const cv = [-half[v], -half[v] + r, half[v] - r, half[v]];
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const q = [0, 0, 0];
        q[a] = sign * half[a]; q[u] = cu[i]; q[v] = cv[j];
        const inner = [0, 0, 0];
        for (let k = 0; k < 3; k++) inner[k] = Math.max(-half[k] + r, Math.min(half[k] - r, q[k]));
        let nx = q[0] - inner[0], ny = q[1] - inner[1], nz = q[2] - inner[2];
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        pos.push(inner[0] + nx * r, inner[1] + ny * r, inner[2] + nz * r);
        nrm.push(nx, ny, nz);
        uv.push(i / 3, j / 3);
      }
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        const p0 = base + j * 4 + i, p1 = p0 + 1, p2 = p0 + 4, p3 = p2 + 1;
        if (sign > 0) idx.push(p0, p1, p2, p1, p3, p2); else idx.push(p0, p2, p1, p1, p2, p3);
      }
      base += 16;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** 筒（軸は y）。rt = 上の半径、rb = 下の半径 */
export const cyl = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg, 1);
/** 軸が z（前後）を向いた筒。rf = 前（-z 側）の半径、rr = 後ろの半径 */
export function tube(rf, rr, len, seg = 12) {
  const g = new THREE.CylinderGeometry(rf, rr, len, seg, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}
export const ball = (r, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
/** 両はしが丸い棒（軸は y。len = まっすぐな部分の長さ） */
export const capsule = (r, len, seg = 10) => new THREE.CapsuleGeometry(r, len, 4, seg);

/**
 * 輪切りをつないだ形（胴・手足・ヘルメットなど）。軸は y。
 * rings: [y, rx, rz, cx = 0, cz = 0, n = 2] の列（下から上へ）。n は角ばり具合（2 = だ円、大きいほど四角い）
 * capBottom / capTop: はしをふさぐか
 */
export function loft(rings, seg = 14, capBottom = true, capTop = true) {
  const pos = [], uv = [], idx = [];
  const R = rings.length;
  for (let j = 0; j < R; j++) {
    const [y, rx, rz, cx = 0, cz = 0, n = 2] = rings[j];
    for (let i = 0; i <= seg; i++) {
      const t = (i % seg) / seg * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t), e = 2 / n;
      pos.push(cx + rx * Math.sign(c) * Math.abs(c) ** e, y, cz + rz * Math.sign(s) * Math.abs(s) ** e);
      uv.push(i / seg, j / (R - 1));
    }
  }
  const W = seg + 1;
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const cap = (j, top) => {
    const [y, , , cx = 0, cz = 0] = rings[j];
    const center = pos.length / 3;
    pos.push(cx, y, cz); uv.push(0.5, top ? 1 : 0);
    for (let i = 0; i < seg; i++) {
      const a = j * W + i, b = a + 1;
      if (top) idx.push(center, b, a); else idx.push(center, a, b);
    }
  };
  if (capBottom) cap(0, false);
  if (capTop) cap(R - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // つなぎ目（i = 0 と i = seg は同じ場所）の法線をそろえる
  const nr = g.attributes.normal;
  for (let j = 0; j < R; j++) {
    const a = j * W, b = a + seg;
    const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}
