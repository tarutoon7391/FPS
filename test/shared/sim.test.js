// shared/sim.js の確認（docs/02_仕様書.md §9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import cfg from '../../shared/config.js';
import { BTN, FLAG, SEV } from '../../shared/constants.js';
import { createPlayer, spawn, step, pack, unpack, flagsOf, eyeHeightOf, crouchDrop } from '../../shared/sim.js';
import arena1 from '../../shared/maps/arena1.js';

const flat = { id: 'flat', bounds: { x0: -50, x1: 50, z0: -50, z1: 50 }, solids: [], spawns: { A: [], B: [] } };
const inp = (seq, o = {}) => ({ seq, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, ...o });
function fresh(map = flat, point = { x: 0, z: 0, yaw: 0 }) {
  const p = createPlayer(cfg, 0); spawn(p, cfg, point); return p;
}
function run(p, map, n, make) {
  const evs = [];
  for (let i = 1; i <= n; i++) evs.push(...step(p, make(i), map, cfg));
  return evs;
}

test('同じ入力の列なら必ず同じ結果になる', () => {
  const mk = (i) => inp(i, { mx: Math.sin(i * 0.1), mz: Math.cos(i * 0.07), yaw: i * 0.013, pitch: Math.sin(i * 0.02),
    buttons: (i % 50 === 0 ? BTN.JUMP : 0) | (i % 3 === 0 ? BTN.FIRE : 0) | (i % 90 < 30 ? BTN.SPRINT : 0) });
  const a = fresh(arena1, arena1.spawns.A[0]), b = fresh(arena1, arena1.spawns.A[0]);
  run(a, arena1, 600, mk); run(b, arena1, 600, mk);
  assert.deepEqual(a, b);
});

test('歩きとダッシュの速さが設定どおり', () => {
  const p = fresh();
  run(p, flat, 120, (i) => inp(i, { mz: 1 }));
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - cfg.player.walkSpeed) < 0.01);
  assert.ok(p.z < -5, 'yaw 0 の前は -z');
  run(p, flat, 120, (i) => inp(200 + i, { mz: 1, buttons: BTN.SPRINT }));
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - cfg.player.sprintSpeed) < 0.01);
  assert.equal(p.sprinting, true);
  // 撃っている間・ADS 中はダッシュできない
  step(p, inp(999, { mz: 1, buttons: BTN.SPRINT | BTN.FIRE }), flat, cfg);
  assert.equal(p.sprinting, false);
  run(p, flat, 120, (i) => inp(1000 + i, { mz: 1, buttons: BTN.SPRINT | BTN.ADS }));
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - cfg.player.walkSpeed * cfg.player.adsSpeedMul) < 0.01);
});

test('壁を抜けない', () => {
  const map = { ...flat, solids: [{ k: 0, x0: -5, x1: 5, y0: 0, y1: 3, z0: -4, z1: -3.9 }] };   // 薄い壁
  const p = fresh(map);
  run(p, map, 300, (i) => inp(i, { mz: 1, buttons: BTN.SPRINT }));
  assert.ok(p.z > -3.9 + cfg.player.radius - 1e-6, `壁の手前で止まる z=${p.z}`);
  // 外周の壁も抜けない
  const q = fresh(arena1, arena1.spawns.A[2]);
  run(q, arena1, 600, (i) => inp(i, { mz: 1, yaw: Math.PI / 2, buttons: BTN.SPRINT }));   // -x へ走る
  assert.ok(q.x >= arena1.bounds.x0 + cfg.player.radius - 1e-6);
});

test('0.45 m までの段差は登れて、それより高い箱は登れない', () => {
  const low = { ...flat, solids: [{ k: 0, x0: -2, x1: 2, y0: 0, y1: 0.4, z0: -6, z1: -3 }] };
  const p = fresh(low);
  run(p, low, 60, (i) => inp(i, { mz: 1 }));
  assert.ok(Math.abs(p.y - 0.4) < 1e-9 && p.onGround, `段の上にいる y=${p.y}`);
  const high = { ...flat, solids: [{ k: 0, x0: -2, x1: 2, y0: 0, y1: 0.6, z0: -6, z1: -3 }] };
  const q = fresh(high);
  run(q, high, 60, (i) => inp(i, { mz: 1 }));
  assert.equal(q.y, 0);
  assert.ok(q.z > -3);
});

test('ジャンプと着地', () => {
  const p = fresh();
  const evs = [...step(p, inp(1, { buttons: BTN.JUMP }), flat, cfg)];
  assert.equal(evs[0].k, SEV.JUMP);
  assert.equal(p.onGround, false);
  let top = 0, n = 1, landed = null;
  while (!p.onGround && n < 200) {
    n++; const e = step(p, inp(n, { buttons: BTN.JUMP }), flat, cfg);   // 押しっぱなしでも空中では跳べない
    top = Math.max(top, p.y);
    landed = e.find((x) => x.k === SEV.LAND) || landed;
    assert.ok(!e.some((x) => x.k === SEV.JUMP) || p.onGround === false && e.some((x) => x.k === SEV.LAND));
  }
  const ideal = cfg.player.jumpSpeed ** 2 / (2 * cfg.player.gravity);
  assert.ok(Math.abs(top - ideal) < 0.1, `高さ ${top} ≒ ${ideal}`);
  assert.ok(landed && landed.speed > 7);
  assert.equal(p.y, 0);
});

test('連射の間隔・弾数・リロード', () => {
  const w = cfg.weapons.rifle;
  const p = fresh();
  const fireAt = [];
  let reloadStart = -1, reloadEnd = -1, i = 0;
  while (reloadEnd < 0 && i < 2000) {
    i++;
    for (const e of step(p, inp(i, { buttons: BTN.FIRE }), flat, cfg)) {
      if (e.k === SEV.FIRE && reloadEnd < 0) { fireAt.push(i); assert.equal(e.d.length, w.pellets); assert.ok(Math.abs(Math.hypot(...e.d[0]) - 1) < 1e-9); }
      if (e.k === SEV.RELOAD_START && reloadStart < 0) reloadStart = i;
      if (e.k === SEV.RELOAD_END) reloadEnd = i;
    }
  }
  assert.equal(fireAt.length, w.mag, 'マガジンの数だけ撃てる');
  for (let k = 1; k < fireAt.length; k++) assert.equal(fireAt[k] - fireAt[k - 1], w.cooldownTicks);
  assert.equal(reloadEnd - reloadStart, w.reloadTicks);
  assert.equal(p.ammo, w.mag - 1, 'リロードが終わったステップから、また撃てる');
  // R キーでもリロードできる。満タンなら始まらない
  const full = fresh();
  assert.equal(step(full, inp(1, { buttons: BTN.RELOAD }), flat, cfg).length, 0);
  run(p, flat, 20, (n) => inp(i + 1 + n, { buttons: BTN.FIRE }));
  const e = step(p, inp(i + 30, { buttons: BTN.RELOAD }), flat, cfg);
  assert.equal(e[0].k, SEV.RELOAD_START);
  // リロード中は撃てない
  assert.equal(step(p, inp(i + 31, { buttons: BTN.FIRE }), flat, cfg).length, 0);
});

test('倒れている間は pt が進むだけ。HP は step の中で変わらない', () => {
  const p = fresh();
  p.hp = 37;
  run(p, flat, 10, (i) => inp(i, { mz: 1, buttons: BTN.FIRE }));
  assert.equal(p.hp, 37);
  p.dead = true;
  const before = { ...p };
  const e = step(p, inp(11, { mz: 1, buttons: BTN.FIRE | BTN.JUMP }), flat, cfg);
  assert.deepEqual(e, []);
  assert.deepEqual(p, { ...before, pt: before.pt + 1 });
});

test('pack → unpack でぴったり元に戻る', () => {
  const p = fresh(arena1, arena1.spawns.B[1]);
  run(p, arena1, 137, (i) => inp(i, { mx: 0.3, mz: 1, yaw: 1.2 + i * 0.01, pitch: -0.2, buttons: i % 40 === 0 ? BTN.JUMP : BTN.FIRE }));
  const q = unpack(JSON.parse(JSON.stringify(pack(p))), createPlayer(cfg, p.slot));   // 通信と同じく JSON を通す
  assert.deepEqual(q, p);
  // 戻した状態から同じ入力で進めても、同じ結果になる
  run(p, arena1, 60, (i) => inp(200 + i, { mz: 1, yaw: 0.5 }));
  run(q, arena1, 60, (i) => inp(200 + i, { mz: 1, yaw: 0.5 }));
  assert.deepEqual(q, p);
});

test('arena1 は点対称で、スポーン点は各5つ。相手のスポーンは直接見えない', async () => {
  const { raycastWorld } = await import('../../shared/collide.js');
  assert.equal(arena1.spawns.A.length, 5); assert.equal(arena1.spawns.B.length, 5);
  const key = (s) => (s.k === 0 ? [0, s.x0, s.x1, s.y0, s.y1, s.z0, s.z1] : [1, s.x, s.z, s.r, s.y0, s.y1]).map((v) => Math.round(v * 1000)).join(',');
  const keys = new Set(arena1.solids.map(key));
  for (const s of arena1.solids) {
    const m = s.k === 0 ? { k: 0, x0: -s.x1, x1: -s.x0, y0: s.y0, y1: s.y1, z0: -s.z1, z1: -s.z0 } : { k: 1, x: -s.x, z: -s.z, r: s.r, y0: s.y0, y1: s.y1 };
    assert.ok(keys.has(key(m)), '点対称の相手がある');
  }
  for (const a of arena1.spawns.A) for (const b of arena1.spawns.B) {
    const o = { x: a.x, y: cfg.player.eyeHeight, z: a.z };
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    assert.ok(raycastWorld(arena1.solids, o, { x: dx / len, y: 0, z: dz / len }, len), 'あいだに壁がある');
  }
  // スポーン点は何にも埋まっていない
  for (const s of [...arena1.spawns.A, ...arena1.spawns.B]) {
    const p = fresh(arena1, s);
    step(p, inp(1), arena1, cfg);
    assert.ok(Math.abs(p.x - s.x) < 1e-9 && Math.abs(p.z - s.z) < 1e-9 && p.y === 0);
  }
});

test('しゃがみ: 押している間だけ。crouchTicks かけて目と体が下がり、遅くなり、ダッシュできず、弾がばらけにくい', () => {
  const pc = cfg.player, w = cfg.weapons.rifle;
  const p = fresh();
  assert.equal(eyeHeightOf(p, cfg), pc.eyeHeight);
  // 半分のところでは、目の高さも半分だけ下がっている
  run(p, flat, pc.crouchTicks / 2, (i) => inp(i, { buttons: BTN.CROUCH }));
  assert.equal(p.crouch, true);
  assert.ok(Math.abs(p.duck - 0.5) < 1e-9);
  assert.ok(Math.abs(eyeHeightOf(p, cfg) - (pc.eyeHeight - crouchDrop(cfg) / 2)) < 1e-9);
  run(p, flat, pc.crouchTicks, (i) => inp(100 + i, { buttons: BTN.CROUCH }));
  assert.equal(p.duck, 1);
  assert.ok(Math.abs(eyeHeightOf(p, cfg) - pc.crouchEyeHeight) < 1e-9);
  assert.ok((flagsOf(p) & FLAG.CROUCH) !== 0);
  // しゃがみ歩きは遅い。ダッシュのボタンは効かない
  run(p, flat, 120, (i) => inp(200 + i, { mz: 1, buttons: BTN.CROUCH | BTN.SPRINT }));
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - pc.walkSpeed * pc.crouchSpeedMul) < 0.01);
  assert.equal(p.sprinting, false);
  // 弾の出どころは下がった目の高さ。状態は pack / unpack で保たれる
  const evs = step(p, inp(999, { buttons: BTN.CROUCH | BTN.FIRE }), flat, cfg);
  const fire = evs.find((e) => e.k === SEV.FIRE);
  assert.ok(Math.abs(fire.o[1] - (p.y + pc.crouchEyeHeight)) < 1e-9);
  const q = unpack(pack(p), createPlayer(cfg, 0));
  assert.equal(q.duck, 1); assert.equal(q.crouch, true);
  // 離すと crouchTicks で立つ
  run(p, flat, pc.crouchTicks, (i) => inp(2000 + i));
  assert.equal(p.duck, 0); assert.equal(p.crouch, false);
  // ばらけ: しゃがみきって撃つと、立って撃つより狙いからのずれが小さい（同じ slot・同じ seq なので比べられる）
  const off = (crouched) => {
    const a = fresh();
    if (crouched) run(a, flat, pc.crouchTicks, (i) => inp(i, { buttons: BTN.CROUCH }));
    else run(a, flat, pc.crouchTicks, (i) => inp(i));
    const d = step(a, inp(500, { buttons: BTN.FIRE | (crouched ? BTN.CROUCH : 0) }), flat, cfg).find((e) => e.k === SEV.FIRE).d[0];
    return Math.atan2(Math.hypot(d[0], d[1]), -d[2]);     // yaw 0・pitch 0 の前は (0, 0, -1)
  };
  const stand = off(false), duck = off(true);
  assert.ok(stand > 0 && stand <= w.spreadDeg * Math.PI / 180 + 1e-9);
  assert.ok(Math.abs(duck - stand * pc.crouchSpreadMul) < 1e-6, `立ち ${stand} しゃがみ ${duck}`);
});
