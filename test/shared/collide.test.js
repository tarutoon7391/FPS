// shared/collide.js の確認（docs/02_仕様書.md §9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import cfg from '../../shared/config.js';
import { collideCircle, groundAt, raycastWorld, raySphere, rayCylinder, rayPlayer } from '../../shared/collide.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const boxS = { k: 0, x0: -1, x1: 1, y0: 0, y1: 2, z0: -1, z1: 1 };
const cylS = { k: 1, x: 5, z: 0, r: 1, y0: 0, y1: 3 };

test('箱へのレイ', () => {
  const h = raycastWorld([boxS], { x: -5, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 100);
  assert.ok(near(h.t, 4)); assert.deepEqual(h.n, [-1, 0, 0]);
  assert.equal(raycastWorld([boxS], { x: -5, y: 3, z: 0 }, { x: 1, y: 0, z: 0 }, 100), null);   // 上を通る
  assert.equal(raycastWorld([boxS], { x: -5, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 3), null);     // 届かない
});

test('円柱へのレイと床へのレイ', () => {
  const h = raycastWorld([cylS], { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, 100);
  assert.ok(near(h.t, 4));
  const d = { x: 0, y: -1, z: 0 };
  assert.ok(near(raycastWorld([], { x: 0, y: 1.62, z: 0 }, d, 100).t, 1.62));
  assert.ok(near(raycastWorld([cylS], { x: 5, y: 5, z: 0 }, d, 100).t, 2), '円柱のふた');
});

test('球・立った円柱へのレイ', () => {
  assert.ok(near(raySphere({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, 0, 0, -10, 1), 9));
  assert.equal(raySphere({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 0, 0, -10, 1), -1);
  assert.equal(raySphere({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, 0, 0, -10, 1), -1);
  assert.ok(near(rayCylinder({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 0, -10, 0.5, 0, 2), 9.5));
  assert.equal(rayCylinder({ x: 0, y: 2.5, z: 0 }, { x: 0, y: 0, z: -1 }, 0, -10, 0.5, 0, 2), -1);
  // 上から撃ちおろすと、ふたに当たる
  assert.ok(near(rayCylinder({ x: 0, y: 5, z: -10 }, { x: 0, y: -1, z: 0 }, 0, -10, 0.5, 0, 2), 3));
});

test('プレイヤーの形: 頭と体を区別し、手前のほうを採る', () => {
  const hb = cfg.hitbox;
  const fwd = { x: 0, y: 0, z: -1 };
  const body = rayPlayer({ x: 0, y: 1.0, z: 0 }, fwd, 0, 0, -10, cfg);
  assert.equal(body.head, false); assert.ok(near(body.t, 10 - hb.bodyRadius));
  const head = rayPlayer({ x: 0, y: hb.headCenterY, z: 0 }, fwd, 0, 0, -10, cfg);
  assert.equal(head.head, true); assert.ok(near(head.t, 10 - hb.headRadius));
  assert.equal(rayPlayer({ x: 0, y: 1.9, z: 0 }, fwd, 0, 0, -10, cfg), null, '頭の上は外れ');
  assert.equal(rayPlayer({ x: 0.5, y: 1.0, z: 0 }, fwd, 0, 0, -10, cfg), null, '横は外れ');
  // 台の上（足元が高い）でも同じ形
  const up = rayPlayer({ x: 0, y: 1.6 + hb.headCenterY, z: 0 }, fwd, 0, 1.6, -10, cfg);
  assert.equal(up.head, true);
  // 体の上の端と頭の下が重なる高さでは、手前（体）を採る
  const both = rayPlayer({ x: 0, y: 1.44, z: 0 }, fwd, 0, 0, -10, cfg);
  assert.equal(both.head, false);
});

test('押し出しと足元の高さ', () => {
  const pos = { x: -1.2, z: 0 };
  collideCircle([boxS], pos, 0.38, 0, 1.75, 0.45);
  assert.ok(near(pos.x, -1.38));
  const pc = { x: 5.5, z: 0 };
  collideCircle([cylS], pc, 0.38, 0, 1.75, 0.45);
  assert.ok(near(pc.x, 6.38));
  // 上に立っているときは押し出さない
  const top = { x: 0, z: 0 };
  collideCircle([boxS], top, 0.38, 2, 3.75, 0.45);
  assert.deepEqual(top, { x: 0, z: 0 });
  assert.equal(groundAt([boxS], 0, 0, 2.45, 0.2), 2);
  assert.equal(groundAt([boxS], 0, 0, 1.0, 0.2), 0, '高すぎる面は足場にならない');
  assert.equal(groundAt([boxS], 3, 0, 5, 0.2), 0);
});
