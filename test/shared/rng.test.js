// shared/rng.js の確認（docs/02_仕様書.md §9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spreadDir, lookDir } from '../../shared/rng.js';

test('同じ引数なら同じ向き、引数が変われば向きも変わる', () => {
  const a = spreadDir(0.3, -0.1, 1.3, 2, 100, 0), b = spreadDir(0.3, -0.1, 1.3, 2, 100, 0);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, spreadDir(0.3, -0.1, 1.3, 2, 101, 0));
  assert.notDeepEqual(a, spreadDir(0.3, -0.1, 1.3, 3, 100, 0));
  assert.notDeepEqual(a, spreadDir(0.3, -0.1, 1.3, 2, 100, 1));
});

test('円すいの中に収まり、片寄らない', () => {
  const deg = 1.3, yaw = 1.1, pitch = 0.4, f = lookDir(yaw, pitch);
  let maxAng = 0; const mean = [0, 0, 0];
  for (let seq = 1; seq <= 4000; seq++) {
    const d = spreadDir(yaw, pitch, deg, seq % 10, seq, 0);
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9);
    const ang = Math.acos(Math.min(1, d[0] * f[0] + d[1] * f[1] + d[2] * f[2])) * 180 / Math.PI;
    maxAng = Math.max(maxAng, ang);
    for (let i = 0; i < 3; i++) mean[i] += d[i] / 4000;
  }
  assert.ok(maxAng <= deg + 1e-6, `最大 ${maxAng} 度`);
  assert.ok(maxAng > deg * 0.9, '円すいの端まで使っている');
  const ml = Math.hypot(...mean);
  const off = Math.acos(Math.min(1, (mean[0] * f[0] + mean[1] * f[1] + mean[2] * f[2]) / ml)) * 180 / Math.PI;
  assert.ok(off < 0.05, `平均のずれ ${off} 度`);
  assert.deepEqual(spreadDir(yaw, pitch, 0, 1, 1, 0).map((v) => +v.toFixed(9)), f.map((v) => +v.toFixed(9)));
});
