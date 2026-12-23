// ブラウザの予測・補間と、サーバーの戦闘を、通信の遅れをまねてつなぐ（docs/02_仕様書.md §9）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import baseCfg from '../../shared/config.js';
import { BTN, TEAM, FLAG } from '../../shared/constants.js';
import arena1 from '../../shared/maps/arena1.js';
import { createGame } from '../../server/game/index.js';
import { createPredictor } from '../../public/js/net/predict.js';
import { createInterp } from '../../public/js/net/interp.js';
import { createClock } from '../../public/js/net/clock.js';

/**
 * サーバー（60Hz 計算・30Hz 送信）とブラウザ1つを、同じ時間軸の上で動かす。
 * upTicks・downTicks は片道の遅れ（ティック）。jitter は遅れの揺れ（0〜jitter ティックを足す）。
 * makeSample(i) がその回の入力（{ mx, mz, yaw, pitch, buttons }）を返す。
 */
function simulate({ ticks, upTicks, downTicks, jitter = 0, makeSample, cfg = baseCfg, onServerTick, checkAmmo = true }) {
  const game = createGame({ map: arena1, cfg, hooks: { onKill() {} } });
  game.addPlayer(0, TEAM.A, arena1.spawns.A[2]);
  const pred = createPredictor({ cfg, map: arena1, slot: 0 });
  // 最初の状態は match:start の直後のスナップショットで届く、という前提
  pred.onSnapshot(0, game.snapshotFor(0).me);
  const toServer = [], toClient = [];
  let worst = 0, checked = 0, rnd = 12345;
  const rand = () => { rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0; return rnd / 4294967296; };
  const log = [];
  // WebSocket は順番を守るので、揺れがあっても追い越しは起きない
  let upAt = 0, downAt = 0;
  const arriveUp = (i) => (upAt = Math.max(upAt, i + upTicks + Math.floor(rand() * (jitter + 1))));
  const arriveDown = (i) => (downAt = Math.max(downAt, i + downTicks + Math.floor(rand() * (jitter + 1))));
  for (let i = 1; i <= ticks; i++) {
    // ブラウザ: 入力を1個作って先に動かし、送る
    const { wire, events } = pred.tick(makeSample(i), 0);
    log.push({ seq: wire[0], x: pred.me.x, y: pred.me.y, z: pred.me.z, ammo: pred.me.ammo, events });
    toServer.push({ at: arriveUp(i), wire });
    // サーバー: 届いたぶんを入れて1ティック進める
    const arrived = [];
    for (let k = toServer.length - 1; k >= 0; k--) if (toServer[k].at <= i) arrived.push(...toServer.splice(k, 1));
    arrived.sort((a, b) => a.wire[0] - b.wire[0]);
    if (arrived.length) game.pushInputs(0, arrived.map((m) => m.wire));
    game.step();
    if (onServerTick) onServerTick(game, i);
    if (i % 2 === 0) toClient.push({ at: arriveDown(i), snap: structuredClone(game.snapshotFor(0)) });
    // ブラウザ: 届いたスナップショットで合わせ直す
    for (let k = 0; k < toClient.length; k++) {
      if (toClient[k].at > i) continue;
      const { snap } = toClient.splice(k, 1)[0]; k--;
      const mine = log.find((l) => l.seq === snap.a);
      if (mine) {
        // サーバーが seq まで処理した時点の位置は、ブラウザがその seq を予測した時点の位置と同じはず
        const d = Math.hypot(mine.x - snap.me[0], mine.y - snap.me[1], mine.z - snap.me[2]);
        worst = Math.max(worst, d); checked++;
        if (checkAmmo) assert.equal(snap.me[10], mine.ammo, `弾数が合う seq=${snap.a}`);
      }
      pred.onSnapshot(snap.a, snap.me);
    }
  }
  return { game, pred, worst, checked, log };
}

const walkAround = (i) => ({
  mx: Math.sin(i * 0.05), mz: 1, yaw: -Math.PI / 2 + Math.sin(i * 0.01) * 1.5, pitch: Math.sin(i * 0.03) * 0.3,
  buttons: (i % 70 === 0 ? BTN.JUMP : 0) | (i % 200 < 60 ? BTN.FIRE : 0) | (i % 300 > 200 ? BTN.SPRINT : 0) | (i % 500 === 499 ? BTN.RELOAD : 0),
});

test('遅れのある回線でも、予測とサーバーの位置・弾数がずれない（引き戻されない）', () => {
  for (const [up, down, jitter] of [[0, 0, 0], [3, 3, 0], [6, 6, 0], [9, 9, 2]]) {
    const r = simulate({ ticks: 1500, upTicks: up, downTicks: down, jitter, makeSample: walkAround });
    assert.ok(r.checked > 500, `合わせ直しを数えた ${r.checked}`);
    // 同じ計算を同じ入力で回しているので、ぴったり合う
    assert.ok(r.worst < 1e-9, `遅れ ${up}+${down} 揺れ ${jitter}: 最大のずれ ${r.worst} m`);
    const sp = r.game.getPlayer(0);
    assert.ok(Math.hypot(sp.x - arena1.spawns.A[2].x, sp.z - arena1.spawns.A[2].z) > 3, '実際に動いている');
  }
});

test('合わせ直しのあとも、描画用の位置はなめらかに動く（1フレームで大きく飛ばない）', () => {
  const cfg = baseCfg;
  let prev = null, maxJump = 0;
  const game = createGame({ map: arena1, cfg, hooks: { onKill() {} } });
  game.addPlayer(0, TEAM.A, arena1.spawns.A[2]);
  const pred = createPredictor({ cfg, map: arena1, slot: 0 });
  pred.onSnapshot(0, game.snapshotFor(0).me);
  const q = [];
  for (let i = 1; i <= 600; i++) {
    const { wire } = pred.tick({ mx: 0, mz: 1, yaw: -Math.PI / 2, pitch: 0, buttons: BTN.SPRINT }, 0);
    q.push({ at: i + 5, wire });
    while (q.length && q[0].at <= i) game.pushInputs(0, [q.shift().wire]);
    game.step();
    if (i % 2 === 0 && i > 12) {
      // わざと位置をずらしたスナップショット（サーバーと少し食い違った場合）
      const s = structuredClone(game.snapshotFor(0));
      if (i % 60 === 0) s.me[2] += 0.3;
      pred.onSnapshot(s.a, s.me);
    }
    pred.render(1 / 60, 1);
    const me = pred.me;
    if (prev) maxJump = Math.max(maxJump, Math.hypot(me.rx - prev.x, me.rz - prev.z));
    prev = { x: me.rx, z: me.rz };
  }
  const perFrame = cfg.player.sprintSpeed / 60;
  assert.ok(maxJump < perFrame + 0.12, `1フレームの動き ${maxJump} m（走り ${perFrame} m）`);
});

test('サーバーが復活させたら、予測も新しい位置へ一気に移る', () => {
  const r = simulate({
    ticks: 400, upTicks: 4, downTicks: 4, makeSample: walkAround, checkAmmo: false,
    onServerTick(game, i) {
      if (i === 200) { game.getPlayer(0).dead = true; }
      if (i === 260) game.respawn(0, arena1.spawns.A[4]);
    },
  });
  const sp = r.game.getPlayer(0);
  assert.equal(sp.dead, false);
  assert.ok(Math.hypot(r.pred.me.x - sp.x, r.pred.me.z - sp.z) < 2.5, '遅れのぶんだけ先にいる');
  r.pred.render(1 / 60, 1);
  assert.ok(Math.hypot(r.pred.me.rx - r.pred.me.x, r.pred.me.rz - r.pred.me.z) < 0.5);
});

test('補間: 前後のスナップショットを直線でつなぎ、大きく飛んだときはつながない', () => {
  const it = createInterp(baseCfg);
  it.push(10, [3, 0, 0, 0, 0, 0, FLAG.ON_GROUND]);
  it.push(12, [3, 1, 0, 1, 0.4, 0.2, FLAG.ON_GROUND]);
  it.push(14, [3, 20, 0, 20, 0, 0, FLAG.ON_GROUND]);   // 復活で遠くへ
  const out = {};
  assert.equal(it.sample(9, 11, out), false, '知らない slot');
  assert.ok(it.sample(3, 11, out));
  assert.ok(Math.abs(out.x - 0.5) < 1e-9 && Math.abs(out.z - 0.5) < 1e-9 && Math.abs(out.yaw - 0.2) < 1e-9);
  it.sample(3, 13, out); assert.equal(out.x, 1, '飛ぶ前の位置で待つ');
  it.sample(3, 99, out); assert.equal(out.x, 20, '新しすぎる時刻は最後の位置');
  it.sample(3, 1, out); assert.equal(out.x, 0, '古すぎる時刻は最初の位置');
  // 向きは近い側を回る
  const jt = createInterp(baseCfg);
  jt.push(0, [1, 0, 0, 0, 3.1, 0, 0]); jt.push(2, [1, 0, 0, 0, -3.1, 0, 0]);
  jt.sample(1, 1, out);
  assert.ok(Math.abs(Math.abs(out.yaw) - Math.PI) < 0.05, `yaw=${out.yaw}`);
  it.prune(new Set()); assert.equal(it.sample(3, 11, out), false);
});

test('サーバーのティックの見積もりは、届く時刻が揺れても安定する', () => {
  const clock = createClock(baseCfg);
  assert.equal(clock.now(0), -1);
  let rnd = 7; const rand = () => { rnd = (Math.imul(rnd, 1103515245) + 12345) >>> 0; return rnd / 4294967296; };
  let worst = 0;
  for (let t = 2; t <= 1200; t += 2) {
    const sentMs = t / 60 * 1000, arriveMs = sentMs + 50 + rand() * 20;   // 片道 50〜70ms
    clock.onSnapshot(t, arriveMs);
    if (t > 120) {
      // 見積もりは「本当のサーバーのティック − 平均の片道の遅れ（60ms = 3.6ティック）」のあたりで落ち着く
      const est = clock.now(arriveMs), truth = arriveMs / 1000 * 60;
      worst = Math.max(worst, Math.abs(est - (truth - 3.6)));
    }
  }
  assert.ok(worst < 0.4, `揺れ ${worst} ティック`);
});
