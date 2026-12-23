// 入力の番号から決まる乱数。ブラウザとサーバーで同じ引数なら必ず同じ結果になる。
// Three.js・DOM・Node の機能は使わない。

function hash32(a, b, c) {
  let h = (Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x7F4A7C15, 0x85EBCA6B) ^ Math.imul((c | 0) + 0x165667B1, 0xC2B2AE35)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7FEB352D) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x846CA68B) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 向き（yaw・pitch）から前向きの単位ベクトル。Three.js のカメラ（YXZ）と同じ向き。 */
export function lookDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/**
 * 拡散を足した弾の向き。→ [dx, dy, dz]（長さ1）
 * spreadDeg は円すいの半角（度）。slot・seq・pellet が同じなら必ず同じ向き。
 */
export function spreadDir(yaw, pitch, spreadDeg, slot, seq, pellet) {
  const u1 = hash32(slot + 1, seq, pellet * 2 + 1) / 4294967296;
  const u2 = hash32(slot + 1, seq, pellet * 2 + 2) / 4294967296;
  const theta = spreadDeg * Math.PI / 180 * Math.sqrt(u1);
  const phi = 2 * Math.PI * u2;
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  // 前・右・上
  const fx = -sy * cp, fy = sp, fz = -cy * cp;
  const rx = cy, rz = -sy;                       // 右（ry = 0）
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;   // 上 = 右 × 前
  const st = Math.sin(theta), ct = Math.cos(theta), cph = Math.cos(phi), sph = Math.sin(phi);
  const dx = fx * ct + (rx * cph + ux * sph) * st;
  const dy = fy * ct + (uy * sph) * st;
  const dz = fz * ct + (rz * cph + uz * sph) * st;
  const len = Math.hypot(dx, dy, dz) || 1;
  return [dx / len, dy / len, dz / len];
}
