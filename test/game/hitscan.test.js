// 射撃の判定: 巻き戻し・壁・味方・頭・キル・状態の形（docs/02_仕様書.md §3.6、§9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BTN, FLAG, GEV, TEAM } from '../../shared/constants.js';
import { setup, flat, aimAt } from './helpers.js';

const EYE = 1.62;
const eyeOf = (p) => ({ x: p.x, y: p.y + EYE, z: p.z });

// 撃つ人（A・slot 0）は原点で止まり、相手（B・slot 1）は 20 m 先を横へ歩きつづける。
// ticks ティックたったところで「viewTick の位置」を狙って1発撃ち、当たったかを返す。
function movingTargetShot({ ticks = 60, aimTick, viewTick }) {
  const s = setup([{ slot: 0, team: TEAM.A, x: 0, z: 0 }, { slot: 1, team: TEAM.B, x: -4, z: -20 }]);
  const { game, send } = s;
  const posAt = [{ ...pos(game.getPlayer(1)) }];
  for (let i = 0; i < ticks; i++) {
    send(0); send(1, { mx: 127 });
    game.step();
    posAt[game.tick] = pos(game.getPlayer(1));
  }
  game.drainEvents();
  const from = eyeOf(game.getPlayer(0));
  const t0 = Math.floor(aimTick), f = aimTick - t0;
  const a = posAt[t0], b = posAt[Math.min(t0 + 1, ticks)];
  const target = { x: a.x + (b.x - a.x) * f, y: 1.0, z: a.z + (b.z - a.z) * f };
  send(0, { ...aimAt(from, target), buttons: BTN.FIRE, viewTick });
  send(1, { mx: 127 });
  game.step();
  const evs = game.drainEvents();
  return { hit: evs.find((e) => e.k === GEV.HIT) || null, shot: evs.find((e) => e.k === GEV.SHOT), moved: posAt[ticks].x - a.x, s };
}
function pos(p) { return { x: p.x, y: p.y, z: p.z }; }

test('巻き戻し判定: 遅れのある人が「自分の画面で見ていた位置」を撃てば、動いている相手に当たる', () => {
  // 撃つティックは 61。10ティック前（51）の位置を見て撃った
  const r = movingTargetShot({ aimTick: 51, viewTick: 51 });
  assert.ok(r.moved > 0.8, `そのあいだに相手は ${r.moved} m 動いている（当たりの半径より大きい）`);
  assert.ok(r.hit, '巻き戻して当たる');
  assert.equal(r.hit.to, 1); assert.equal(r.hit.by, 0); assert.equal(r.hit.head, 0); assert.equal(r.hit.dmg, 20); assert.equal(r.hit.hp, 80);
  // ティックの間（小数）も直線でつないで当たる
  assert.ok(movingTargetShot({ aimTick: 50.5, viewTick: 50.5 }).hit);
});

test('巻き戻し判定: 同じ所を撃っても、巻き戻さなければ（viewTick が今なら）外れる', () => {
  const r = movingTargetShot({ aimTick: 51, viewTick: 61 });
  assert.equal(r.hit, null);
  assert.ok(r.shot, '撃ったこと自体は出来事になる');
});

test('巻き戻し判定: 上限（maxRewindTicks）を超えた古い位置を撃っても当たらない', () => {
  const s = setup([{ slot: 0 }]);
  const max = s.cfg.net.maxRewindTicks;
  // 上限ぎりぎりは当たる
  assert.ok(movingTargetShot({ ticks: 80, aimTick: 81 - max, viewTick: 81 - max }).hit);
  // 30ティック前を見ていた人: 上限のティックまでしか巻き戻さないので、30ティック前の位置を撃っても外れ
  assert.equal(movingTargetShot({ ticks: 80, aimTick: 81 - 30, viewTick: 81 - 30 }).hit, null);
  // 未来のティックを言っても、今の位置で判定するだけ
  assert.ok(movingTargetShot({ ticks: 60, aimTick: 60, viewTick: 9999 }).hit);
});

test('壁ごしは当たらない。弾は壁で止まる', () => {
  const wall = { k: 0, x0: -5, x1: 5, y0: 0, y1: 3, z0: -10.5, z1: -10 };
  const { game, send, cfg } = setup(
    [{ slot: 0, team: TEAM.A, x: 0, z: 0 }, { slot: 1, team: TEAM.B, x: 0, z: -20 }], { map: flat([wall]) });
  const aim = aimAt({ x: 0, y: cfg.player.eyeHeight, z: 0 }, { x: 0, y: 1.0, z: -20 });
  send(0, { ...aim, buttons: BTN.FIRE, viewTick: 0 }); send(1); game.step();
  const evs = game.drainEvents();
  assert.equal(evs.filter((e) => e.k === GEV.HIT).length, 0);
  const shot = evs.find((e) => e.k === GEV.SHOT);
  assert.ok(Math.abs(shot.h[2] - (-10)) < 0.02, `壁の面で止まる z=${shot.h[2]}`);
  assert.deepEqual(shot.o, [0, cfg.player.eyeHeight, 0]);
  assert.equal(game.getPlayer(1).hp, 100);
});

test('味方と自分には当たらない。味方の向こうの敵には当たる。何も無ければ射程の端まで飛ぶ', () => {
  const { game, send, cfg } = setup([
    { slot: 0, team: TEAM.A, x: 0, z: 0 }, { slot: 2, team: TEAM.A, x: 0, z: -8 }, { slot: 1, team: TEAM.B, x: 0, z: -16 },
  ]);
  const aim = aimAt({ x: 0, y: cfg.player.eyeHeight, z: 0 }, { x: 0, y: 1.0, z: -16 });
  send(0, { ...aim, buttons: BTN.FIRE }); send(1); send(2); game.step();
  let evs = game.drainEvents();
  const hit = evs.find((e) => e.k === GEV.HIT);
  assert.equal(hit.to, 1, '味方（slot 2）を通りぬけて敵に当たる');
  assert.equal(game.getPlayer(2).hp, 100);
  assert.equal(game.getPlayer(0).hp, 100);
  const shot = evs.find((e) => e.k === GEV.SHOT);
  assert.ok(Math.abs(shot.h[2] - (-16 + cfg.hitbox.bodyRadius)) < 0.02, '弾は当たった相手の所で止まる');
  // 空へ撃つ
  for (let i = 0; i < cfg.weapons.rifle.cooldownTicks; i++) { send(0); send(1); send(2); game.step(); }
  send(0, { yaw: 0, pitch: 0.5, buttons: BTN.FIRE }); game.step();
  evs = game.drainEvents();
  const far = evs.find((e) => e.k === GEV.SHOT);
  const len = Math.hypot(far.h[0] - far.o[0], far.h[1] - far.o[1], far.h[2] - far.o[2]);
  assert.ok(Math.abs(len - cfg.weapons.rifle.range) < 0.05);
  assert.equal(evs.filter((e) => e.k === GEV.HIT).length, 0);
});

test('頭は2倍。HP が0で倒れて onKill が1回呼ばれ、倒れた人にはもう当たらない。復活すればまた当たる', () => {
  const { game, send, cfg, kills } = setup([
    { slot: 0, team: TEAM.A, x: 0, z: 0 }, { slot: 1, team: TEAM.B, x: 0, z: -12 },
  ]);
  const w = cfg.weapons.rifle;
  const eye = { x: 0, y: cfg.player.eyeHeight, z: 0 };
  const head = aimAt(eye, { x: 0, y: cfg.hitbox.headCenterY, z: -12 });
  const body = aimAt(eye, { x: 0, y: 0.8, z: -12 });
  const fireOnce = (aim) => {
    send(0, { ...aim, buttons: BTN.FIRE, viewTick: game.tick }); send(1); game.step();
    const evs = game.drainEvents();
    for (let i = 0; i < w.cooldownTicks; i++) { send(0, aim); send(1); game.step(); }
    return evs;
  };
  let evs = fireOnce(head);
  assert.deepEqual(evs.find((e) => e.k === GEV.HIT), { k: GEV.HIT, by: 0, to: 1, dmg: w.damage * w.headMul, head: 1, hp: 60 });
  evs = fireOnce(body);
  assert.equal(evs.find((e) => e.k === GEV.HIT).hp, 40);
  assert.equal(kills.length, 0);
  fireOnce(body);
  evs = fireOnce(head);
  assert.equal(evs.find((e) => e.k === GEV.HIT).hp, 0, 'HP は0より下がらない');
  assert.deepEqual(kills, [{ by: 0, to: 1, head: true }]);
  assert.equal(game.getPlayer(1).dead, true);
  assert.ok((game.snapshotFor(0).o[0][6] & FLAG.DEAD) !== 0);
  assert.deepEqual(game.alivePositions(TEAM.B), []);
  // 倒れている人には当たらない
  evs = fireOnce(body);
  assert.equal(evs.filter((e) => e.k === GEV.HIT).length, 0);
  assert.equal(kills.length, 1);
  // 別の場所に復活。倒れていたティックの位置を見て撃っても当たらない
  const deadTick = game.tick;
  game.respawn(1, { x: 6, z: -12, yaw: 0 });
  assert.equal(game.getPlayer(1).hp, cfg.player.hpMax);
  assert.deepEqual(game.alivePositions(TEAM.B), [{ x: 6, z: -12 }]);
  const at = aimAt(eye, { x: 6, y: 0.8, z: -12 });
  send(0, { ...at, buttons: BTN.FIRE, viewTick: deadTick }); send(1); game.step();
  assert.equal(game.drainEvents().filter((e) => e.k === GEV.HIT).length, 0, 'そのティックでは倒れていた');
  for (let i = 0; i < w.cooldownTicks; i++) { send(0, at); send(1); game.step(); }
  send(0, { ...at, buttons: BTN.FIRE, viewTick: game.tick }); send(1); game.step();
  assert.equal(game.drainEvents().filter((e) => e.k === GEV.HIT).length, 1);
});

test('途中で入った人: 入る前のティックを見て撃っても当たらない（まだ居なかった）', () => {
  const { game, send, cfg, seq } = setup([{ slot: 0, team: TEAM.A, x: 0, z: 0 }]);
  for (let i = 0; i < 30; i++) { send(0); game.step(); }
  game.addPlayer(1, TEAM.B, { x: 0, z: -10, yaw: 0 }); seq.set(1, 0);
  const joinTick = game.tick;
  const aim = aimAt({ x: 0, y: cfg.player.eyeHeight, z: 0 }, { x: 0, y: 1, z: -10 });
  send(0, { ...aim, buttons: BTN.FIRE, viewTick: joinTick - 5 }); send(1); game.step();
  assert.equal(game.drainEvents().filter((e) => e.k === GEV.HIT).length, 0);
  for (let i = 0; i < cfg.weapons.rifle.cooldownTicks; i++) { send(0, aim); send(1); game.step(); }
  send(0, { ...aim, buttons: BTN.FIRE, viewTick: joinTick }); send(1); game.step();
  assert.equal(game.drainEvents().filter((e) => e.k === GEV.HIT).length, 1);
});

test('状態（snapshotFor）の形と、抜けた人の扱い', () => {
  const { game, send } = setup([
    { slot: 0, team: TEAM.A, x: 1.23456, z: 2 }, { slot: 3, team: TEAM.B, x: -3, z: 4.56789, yaw: 1 }, { slot: 5, team: TEAM.B, x: 9, z: 9 },
  ]);
  send(0); send(3, { yaw: 1.23456, pitch: -0.54321 }); send(5); game.step();
  const snap = game.snapshotFor(0);
  assert.deepEqual(Object.keys(snap).sort(), ['a', 'me', 'o']);
  assert.equal(snap.a, 1);
  assert.equal(snap.me.length, 15);
  assert.equal(snap.me[0], 1.23456, '自分の状態は丸めない（予測とぴったり合わせるため）');
  assert.deepEqual(snap.o.map((o) => o[0]), [3, 5]);
  assert.deepEqual(snap.o[0], [3, -3, 0, 4.57, 1.235, -0.543, FLAG.ON_GROUND], 'ほかの人は座標2けた・角度3けた');
  assert.equal(game.snapshotFor(9), null);
  game.removePlayer(3);
  assert.deepEqual(game.snapshotFor(0).o.map((o) => o[0]), [5]);
  assert.equal(game.getPlayer(3), null);
  game.pushInputs(3, [[1, 0, 0, 0, 0, 0, 0]]);   // 居ない人の入力は捨てるだけ
  game.step();
  assert.equal(game.tick, 2);
});

test('しゃがみ: 当たりの形が下がる。立っていれば当たる高さの弾が、しゃがんだ相手の頭の上を抜ける', () => {
  const shotAt = (crouch, y) => {
    const s = setup([{ slot: 0, team: TEAM.A, x: 0, z: 0 }, { slot: 1, team: TEAM.B, x: 0, z: -15 }]);
    const { game, send, cfg } = s;
    for (let i = 0; i < cfg.player.crouchTicks + 2; i++) { send(0); send(1, { buttons: crouch ? BTN.CROUCH : 0 }); game.step(); }
    game.drainEvents();
    const t = game.getPlayer(1);
    send(0, { ...aimAt(eyeOf(game.getPlayer(0)), { x: t.x, y, z: t.z }), buttons: BTN.FIRE, viewTick: game.tick });
    send(1, { buttons: crouch ? BTN.CROUCH : 0 });
    game.step();
    return { hit: game.drainEvents().find((e) => e.k === GEV.HIT) || null, s };
  };
  // 立っている相手: 頭の高さ（1.60）は頭、胸の高さ（1.2）は体
  assert.equal(shotAt(false, 1.6).hit.head, 1);
  assert.equal(shotAt(false, 1.2).hit.head, 0);
  // しゃがんだ相手: 立ち姿の頭の高さは抜ける。下がった頭（1.60 − 0.5）に当たる。体の上端も下がる
  const r = shotAt(true, 1.6);
  assert.equal(r.hit, null);
  const drop = r.s.cfg.player.eyeHeight - r.s.cfg.player.crouchEyeHeight;
  assert.equal(shotAt(true, r.s.cfg.hitbox.headCenterY - drop).hit.head, 1);
  assert.equal(shotAt(true, 0.6).hit.head, 0);
  // 他人へ送る状態にも、しゃがみのフラグが乗る
  assert.ok((r.s.game.snapshotFor(0).o[0][6] & FLAG.CROUCH) !== 0);
});
