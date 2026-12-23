// スポーン点選び（docs/02_仕様書.md §1.4）。

/**
 * 自分のチームのスポーン点のうち「生きている敵から一番遠い点」。
 * 敵がいなければ、先頭から順（index 番目）。
 * @param enemies [{ x, z }]
 */
export function pickSpawn(map, team, enemies, index = 0) {
  const pts = map.spawns[team];
  if (!enemies || enemies.length === 0) return pts[index % pts.length];
  let best = pts[0], bestD = -1;
  for (const pt of pts) {
    let near = Infinity;   // この点から一番近い敵までの距離（の2乗）
    for (const e of enemies) {
      const d = (pt.x - e.x) ** 2 + (pt.z - e.z) ** 2;
      if (d < near) near = d;
    }
    if (near > bestD) { bestD = near; best = pt; }
  }
  return best;
}
