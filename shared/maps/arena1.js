// 箱だけのマップ（docs/02_仕様書.md §7）。60 m × 40 m。A は -x 側、B は +x 側。
// 中心で点対称（(x, z) → (-x, -z)）なので、どちらのチームにも同じ形になる。

const H_WALL = 6, H_HIGH = 3, H_LOW = 1.2, STEP = 0.4;
const box = (x0, x1, z0, z1, y1, y0 = 0) => ({ k: 0, x0, x1, y0, y1, z0, z1 });
const cyl = (x, z, r, y1, y0 = 0) => ({ k: 1, x, z, r, y0, y1 });
// 点対称の相手
const mirror = (s) => (s.k === 0
  ? { k: 0, x0: -s.x1, x1: -s.x0, y0: s.y0, y1: s.y1, z0: -s.z1, z1: -s.z0 }
  : { k: 1, x: -s.x, z: -s.z, r: s.r, y0: s.y0, y1: s.y1 });

const X = 30, Z = 20;

// 外周の壁（外へ出られない）
const walls = [
  box(-X - 1, -X, -Z - 1, Z + 1, H_WALL), box(X, X + 1, -Z - 1, Z + 1, H_WALL),
  box(-X, X, -Z - 1, -Z, H_WALL), box(-X, X, Z, Z + 1, H_WALL),
];

// 片側（A 側と +z 側）だけ書いて、点対称に写す
const half = [
  box(-22, -21, -10, 10, H_HIGH),          // スポーン前の壁（相手のスポーンが直接見えない）
  box(-12, -9, 8, 11, H_HIGH),             // 高い箱
  cyl(-8, -6, 0.9, H_HIGH),                // 柱
  box(-14, -11, -12, -10.5, H_LOW),        // 低い箱
  box(-6, -4, -3, -1, H_LOW),
  box(-17, -15, 1, 4, H_LOW),
  box(-2.5, 2.5, 11.5, 12.7, H_LOW),       // 横道の遮蔽
  // 階段と台（+z の壁ぎわ）。0.4 m ずつ登る
  box(-7.0, -5.8, 16.5, Z, STEP * 1),
  box(-5.8, -4.6, 16.5, Z, STEP * 2),
  box(-4.6, -3.4, 16.5, Z, STEP * 3),
  box(-3.4, 3.4, 16.5, Z, STEP * 4),
  box(3.4, 4.6, 16.5, Z, STEP * 3),
  box(4.6, 5.8, 16.5, Z, STEP * 2),
  box(5.8, 7.0, 16.5, Z, STEP * 1),
];

const solids = [
  ...walls,
  box(-1, 1, -7, 7, H_HIGH),               // 中央の壁
  ...half, ...half.map(mirror),
];

const YAW_TO_PLUS_X = -Math.PI / 2, YAW_TO_MINUS_X = Math.PI / 2;
const spawnZ = [-8, -4, 0, 4, 8];

export default {
  id: 'arena1',
  bounds: { x0: -X, x1: X, z0: -Z, z1: Z },
  solids,
  spawns: {
    A: spawnZ.map((z) => ({ x: -26.5, z, yaw: YAW_TO_PLUS_X })),
    B: spawnZ.map((z) => ({ x: 26.5, z: -z, yaw: YAW_TO_MINUS_X })),
  },
};
