// CPU（bot）の道さがし。マップを 1 m のマスに分け、通れるマスを幅優先でたどる。
// 登れない高さの箱と柱をよけるだけの簡単なもの（階段や箱の上は使わない）。
import { collideCircle } from '../../shared/collide.js';

const CELL = 1;            // マスの大きさ（m）
const CLEARANCE = 0.1;     // 体の半径に足すゆとり（m）

export function buildNav(map, cfg) {
  const { x0, x1, z0, z1 } = map.bounds;
  const w = Math.ceil((x1 - x0) / CELL), h = Math.ceil((z1 - z0) / CELL), n = w * h;
  const blocked = new Uint8Array(n);
  const r = cfg.player.radius + CLEARANCE;
  const tall = map.solids.filter((s) => s.y1 > cfg.player.stepHeight);   // 登れる段はよけない
  const pos = { x: 0, z: 0 };
  const cx = (i) => x0 + ((i % w) + 0.5) * CELL;
  const cz = (i) => z0 + (Math.floor(i / w) + 0.5) * CELL;
  for (let i = 0; i < n; i++) {
    pos.x = cx(i); pos.z = cz(i);
    const bx = pos.x, bz = pos.z;
    collideCircle(tall, pos, r, 0, cfg.player.height, 0);
    if (pos.x !== bx || pos.z !== bz) blocked[i] = 1;
  }
  const prev = new Int32Array(n), queue = new Int32Array(n);

  function cellOf(x, z) {
    let ix = Math.floor((x - x0) / CELL), iz = Math.floor((z - z0) / CELL);
    if (ix < 0) ix = 0; else if (ix >= w) ix = w - 1;
    if (iz < 0) iz = 0; else if (iz >= h) iz = h - 1;
    return iz * w + ix;
  }

  /** あるチームのスポーン点から radius m 以内のマスに印をつけたもの（相手チームの CPU が入らない場所） */
  function spawnZone(team, radius) {
    const mask = new Uint8Array(n);
    const pts = (map.spawns && map.spawns[team]) || [];
    for (let i = 0; i < n; i++) {
      for (const p of pts) {
        if ((cx(i) - p.x) ** 2 + (cz(i) - p.z) ** 2 <= radius * radius) { mask[i] = 1; break; }
      }
    }
    return mask;
  }

  /** そのマスが通れなければ、近くの通れるマスを返す。avoid は入らない場所の印（無くてもよい） */
  function nearestFree(i, avoid) {
    const bad = (j) => blocked[j] || (avoid && avoid[j]);
    if (!bad(i)) return i;
    const ix = i % w, iz = Math.floor(i / w);
    for (let d = 1; d < Math.max(w, h); d++) {
      let best = -1, bestD = Infinity;
      for (let dz = -d; dz <= d; dz++) for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
        const jx = ix + dx, jz = iz + dz;
        if (jx < 0 || jx >= w || jz < 0 || jz >= h) continue;
        const j = jz * w + jx;
        if (bad(j)) continue;
        const dd = dx * dx + dz * dz;
        if (dd < bestD) { bestD = dd; best = j; }
      }
      if (best >= 0) return best;
    }
    return i;
  }

  /** (fx, fz) から (tx, tz) までの道。マスの番号の配列（出発のマスは入らない）。行けなければ空 */
  function path(fx, fz, tx, tz, avoid) {
    // 出発点が「入らない場所」の中でも、そこから出る道はさがす
    const start = nearestFree(cellOf(fx, fz)), goal = nearestFree(cellOf(tx, tz), avoid);
    if (start === goal) return [goal];
    prev.fill(-1);
    let head = 0, tail = 0;
    queue[tail++] = start; prev[start] = start;
    while (head < tail) {
      const c = queue[head++];
      if (c === goal) break;
      const ix = c % w, iz = (c - ix) / w;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const jx = ix + dx, jz = iz + dz;
        if (jx < 0 || jx >= w || jz < 0 || jz >= h) continue;
        const j = jz * w + jx;
        if (prev[j] !== -1 || blocked[j]) continue;
        if (avoid && avoid[j] && !avoid[c]) continue;   // 外から中へは入らない（中から外へは出られる）
        // 斜めは、角をかすめないときだけ
        if (dx !== 0 && dz !== 0 && (blocked[iz * w + jx] || blocked[jz * w + ix])) continue;
        prev[j] = c; queue[tail++] = j;
      }
    }
    if (prev[goal] === -1) return [];
    const out = [];
    for (let c = goal; c !== start; c = prev[c]) out.push(c);
    return out.reverse();
  }

  /** 2点のあいだを、まっすぐ歩いて行けるか（通れないマスをまたがないか） */
  function walkable(ax, az, bx, bz, avoid) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / 0.4));
    const inside = avoid ? avoid[cellOf(ax, az)] : 0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, c = cellOf(ax + dx * t, az + dz * t);
      if (blocked[c] || (avoid && avoid[c] && !inside)) return false;
    }
    return true;
  }

  return { w, h, blocked, cellOf, nearestFree, path, walkable, spawnZone, cx, cz };
}
