// 箱と円柱の当たり、レイキャスト（DUSTBORNE の「collision & rays」から移した）。
// Three.js・DOM・Node の機能は使わない。数とふつうのオブジェクトだけ。
// solids の形: 箱 { k:0, x0,x1,y0,y1,z0,z1 }、円柱 { k:1, x,z,r,y0,y1 }

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** 円柱（プレイヤー）を solids から押し出す。pos を書きかえる。 */
export function collideCircle(solids, pos, r, feetY, headY, stepH) {
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (headY <= s.y0 || feetY >= s.y1 - stepH) continue;   // 上下で重ならない／登れる段
    if (s.k === 0) {
      if (s.y0 > feetY + 0.9) continue;                      // 天井は別で見る
      const cx = clamp(pos.x, s.x0, s.x1), cz = clamp(pos.z, s.z0, s.z1);
      const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x = cx + dx / d * r; pos.z = cz + dz / d * r;
        } else {
          // 中に入りこんだら、一番近い面へ出す
          const pl = pos.x - s.x0, pr = s.x1 - pos.x, pb = pos.z - s.z0, pf = s.z1 - pos.z;
          const m = Math.min(pl, pr, pb, pf);
          if (m === pl) pos.x = s.x0 - r; else if (m === pr) pos.x = s.x1 + r;
          else if (m === pb) pos.z = s.z0 - r; else pos.z = s.z1 + r;
        }
      }
    } else {
      const dx = pos.x - s.x, dz = pos.z - s.z, rr = s.r + r, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 1e-4;
        pos.x = s.x + dx / d * rr; pos.z = s.z + dz / d * rr;
      }
    }
  }
}

/** 足元の高さ（maxY より低い面のうち一番高いもの。何も無ければ床の 0）。 */
export function groundAt(solids, x, z, maxY, r) {
  let g = 0;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (s.y1 > maxY || s.y1 <= g) continue;
    if (s.k === 0) {
      if (x + r > s.x0 && x - r < s.x1 && z + r > s.z0 && z - r < s.z1) g = s.y1;
    } else {
      const dx = x - s.x, dz = z - s.z, rr = s.r + r * 0.5;
      if (dx * dx + dz * dz < rr * rr) g = s.y1;
    }
  }
  return g;
}

function rayBox(o, d, s) {
  let tmin = -Infinity, tmax = Infinity, ax = -1, sg = 0;
  const lo = [s.x0, s.y0, s.z0], hi = [s.x1, s.y1, s.z1], oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dd[i]) < 1e-9) { if (oo[i] < lo[i] || oo[i] > hi[i]) return null; continue; }
    let t1 = (lo[i] - oo[i]) / dd[i], t2 = (hi[i] - oo[i]) / dd[i], g = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; g = 1; }
    if (t1 > tmin) { tmin = t1; ax = i; sg = g; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  const n = [0, 0, 0]; if (ax >= 0) n[ax] = sg;
  return { t: Math.max(0, tmin), n };
}

function rayCylSolid(o, d, s) {
  const ox = o.x - s.x, oz = o.z - s.z, a = d.x * d.x + d.z * d.z;
  let best = Infinity, n = null;
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - s.r * s.r, h = b * b - a * c;
    if (h >= 0) {
      const t = (-b - Math.sqrt(h)) / a;
      if (t >= 0) {
        const y = o.y + d.y * t;
        if (y >= s.y0 && y <= s.y1) { best = t; n = [(ox + d.x * t) / s.r, 0, (oz + d.z * t) / s.r]; }
      }
    }
  }
  if (d.y < 0 && o.y > s.y1) {
    const t = (s.y1 - o.y) / d.y;
    if (t < best) {
      const hx = ox + d.x * t, hz = oz + d.z * t;
      if (hx * hx + hz * hz <= s.r * s.r) { best = t; n = [0, 1, 0]; }
    }
  }
  return n ? { t: best, n } : null;
}

/** マップ（床 y=0 も含む）へのレイ。→ { t, n } か null */
export function raycastWorld(solids, o, d, maxT) {
  let best = null, bt = maxT;
  if (d.y < -1e-6) {
    const t = -o.y / d.y;
    if (t >= 0 && t < bt) { bt = t; best = { t, n: [0, 1, 0] }; }
  }
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    const h = s.k === 0 ? rayBox(o, d, s) : rayCylSolid(o, d, s);
    if (h && h.t < bt) { bt = h.t; best = { t: h.t, n: h.n }; }
  }
  return best;
}

/** 球へのレイ。→ t か -1（d は長さ1） */
export function raySphere(o, d, cx, cy, cz, r) {
  const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - c;
  if (h < 0) return -1;
  const sq = Math.sqrt(h);
  const t = -b - sq;
  if (t >= 0) return t;
  return (-b + sq >= 0) ? 0 : -1;
}

/** 立っている円柱（ふたつき）へのレイ。→ t か -1 */
export function rayCylinder(o, d, x, z, r, y0, y1) {
  const ox = o.x - x, oz = o.z - z, a = d.x * d.x + d.z * d.z;
  let best = -1;
  // 中から撃ったとき
  if (ox * ox + oz * oz < r * r && o.y >= y0 && o.y <= y1) return 0;
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - r * r, h = b * b - a * c;
    if (h >= 0) {
      const t = (-b - Math.sqrt(h)) / a;
      if (t >= 0) {
        const y = o.y + d.y * t;
        if (y >= y0 && y <= y1) best = t;
      }
    }
  }
  // 上と下のふた
  if (Math.abs(d.y) > 1e-9) {
    const capY = d.y < 0 ? y1 : y0;
    if ((d.y < 0 && o.y > y1) || (d.y > 0 && o.y < y0)) {
      const t = (capY - o.y) / d.y;
      if (t >= 0 && (best < 0 || t < best)) {
        const hx = ox + d.x * t, hz = oz + d.z * t;
        if (hx * hx + hz * hz <= r * r) best = t;
      }
    }
  }
  return best;
}

/**
 * プレイヤーの当たりの形（体の円柱と頭の球、仕様書 §1.7）へのレイ。→ { t, head } か null
 * drop = しゃがみで下がっている量（m）。体の上端と頭の中心がそのぶん下がる
 */
export function rayPlayer(o, d, px, py, pz, cfg, drop = 0) {
  const hb = cfg.hitbox;
  const tb = rayCylinder(o, d, px, pz, hb.bodyRadius, py, py + hb.bodyTop - drop);
  const th = raySphere(o, d, px, py + hb.headCenterY - drop, pz, hb.headRadius);
  if (tb < 0 && th < 0) return null;
  if (th >= 0 && (tb < 0 || th <= tb)) return { t: th, head: true };
  return { t: tb, head: false };
}
