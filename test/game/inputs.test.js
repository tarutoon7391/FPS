// 入力の処理: 順番・まとめ送り・速く動けない・止めても無敵にならない（docs/02_仕様書.md §3.5、§9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BTN, GEV, TEAM } from '../../shared/constants.js';
import { setup, wire, aimAt } from './helpers.js';

test('入力は番号順に1回ずつ処理する。前より大きくない番号は捨てる', () => {
  const { game } = setup([{ slot: 0 }]);
  game.pushInputs(0, [wire(1, { mz: 127 }), wire(2, { mz: 127 }), wire(3, { mz: 127 })]);
  game.pushInputs(0, [wire(2, { mz: 127 }), wire(3, { mz: 127 }), wire(1, { mz: 127 })]);   // 送り直し・古いもの
  for (let i = 0; i < 6; i++) game.step();
  assert.equal(game.getPlayer(0).pt, 3);
  assert.equal(game.snapshotFor(0).a, 3);
  game.pushInputs(0, [wire(10), wire(7), wire(11)]);   // 7 は 10 より前なので捨てる
  for (let i = 0; i < 4; i++) game.step();
  assert.equal(game.getPlayer(0).pt, 5);
  assert.equal(game.snapshotFor(0).a, 11);
  assert.equal(game.tick, 10);
});

test('入力を倍の速さで送っても、速くは動けない', () => {
  const { game, send, cfg } = setup([{ slot: 0, x: -10 }, { slot: 1, x: 10 }]);
  const N = 180;
  for (let i = 0; i < N; i++) {
    send(0, { mz: 127 });                          // 正直な人: 1ティックに1個
    send(1, { mz: 127 }); send(1, { mz: 127 });   // ずるい人: 1ティックに2個
    game.step();
    assert.ok(game.getPlayer(1).pt <= game.tick, '進めたステップ数は実時間を超えない');
  }
  const honest = game.getPlayer(0), cheat = game.getPlayer(1);
  assert.equal(honest.pt, N);
  assert.ok(cheat.pt <= N);
  assert.ok(Math.abs(cheat.z) <= Math.abs(honest.z) + 1e-6, `ずるい人 ${cheat.z} / 正直な人 ${honest.z}`);
  assert.ok(Math.abs(honest.z) > cfg.player.walkSpeed * (N / cfg.net.tickRate) * 0.9, '正直な人はふつうに進む');
  // 連射も速くならない: 撃ちっぱなしでも弾の数は実時間ぶんまで
  const g2 = setup([{ slot: 0 }]);
  for (let i = 0; i < 70; i++) { g2.send(0, { buttons: BTN.FIRE }); g2.send(0, { buttons: BTN.FIRE }); g2.game.step(); }
  const shots = g2.game.drainEvents().filter((e) => e.k === GEV.SHOT).length;
  assert.equal(shots, Math.ceil(70 / cfg.weapons.rifle.cooldownTicks));
});

test('遅れてまとめて届いたぶんは、たまった持ち点の範囲で追いつく（1ティックに最大10個）', () => {
  const { game, cfg } = setup([{ slot: 0 }]);
  for (let i = 0; i < 8; i++) game.step();                      // 8ティック、何も届かない
  assert.equal(game.getPlayer(0).pt, 0);
  game.pushInputs(0, [1, 2, 3, 4, 5, 6, 7, 8].map((s) => wire(s, { mz: 127 })));
  game.step();
  assert.equal(game.getPlayer(0).pt, 8, '8個まとめて処理して追いつく');
  assert.ok(game.getPlayer(0).pt <= game.tick);
  // 待ち行列は8個まで。あふれた古い入力は捨てて、番号は処理済みにする。ボタンは次へ引き継ぐ
  const g2 = setup([{ slot: 0 }]);
  const many = [];
  for (let s = 1; s <= 12; s++) many.push(wire(s, { buttons: s === 1 ? BTN.JUMP : 0 }));
  g2.game.pushInputs(0, many);
  g2.game.step();
  assert.equal(g2.game.getPlayer(0).pt, 1, '持ち点は1しか無い');
  assert.equal(g2.game.snapshotFor(0).a, 5, '1〜4 は捨てて、5 を処理した');
  assert.equal(g2.game.getPlayer(0).onGround, false, '捨てた入力のジャンプは引き継がれる');
  assert.equal(cfg.net.inputQueueKeep, 8);
});

test('入力が止まっても無敵にならない: 空の入力で進み、撃たれれば当たる', () => {
  const { game, send, cfg, run } = setup([
    { slot: 0, team: TEAM.A, x: 0, z: 0 }, { slot: 1, team: TEAM.B, x: 0, z: -15 },
  ]);
  // slot 1 は跳んだ直後に入力を止める（タブを隠した・回線を切った）
  send(0); send(1, { buttons: BTN.JUMP }); game.step();
  assert.equal(game.getPlayer(1).onGround, false);
  const timeout = cfg.net.inputTimeoutTicks;
  for (let i = 0; i < timeout; i++) { send(0); game.step(); }
  assert.equal(game.getPlayer(1).pt, 1, '10ティックは待つ');
  const yFrozen = game.getPlayer(1).y;
  assert.ok(yFrozen > 0);
  for (let i = 0; i < 80; i++) { send(0); game.step(); }
  assert.equal(game.getPlayer(1).pt, 81, 'そのあとは毎ティック、空の入力で進む');
  assert.equal(game.getPlayer(1).y, 0, '空中で止まったままにならない');
  assert.equal(game.getPlayer(1).onGround, true);
  assert.ok(game.idleTicks(1) >= 90);
  assert.ok(game.idleTicks(0) <= 1, '入力が届いている人は数えない');
  // 撃てば当たる
  const eye = { x: 0, y: cfg.player.eyeHeight, z: 0 };
  const aim = aimAt(eye, { x: 0, y: 1.0, z: -15 });
  game.drainEvents();
  send(0, { ...aim, buttons: BTN.FIRE, viewTick: game.tick }); game.step();
  const hit = game.drainEvents().find((e) => e.k === GEV.HIT);
  assert.ok(hit && hit.to === 1, '止まっている人に当たる');
  // あとから遅れてまとめて届いたら、新しい8個だけ残してすぐ追いつく（待ち行列をためたままにしない）
  const before = game.getPlayer(1).pt;
  const late = [];
  for (let s = 2; s <= 13; s++) late.push(wire(s, { mz: 127 }));
  game.pushInputs(1, late);
  run(1, () => send(0));
  assert.equal(game.getPlayer(1).pt, before + cfg.net.inputQueueKeep, '残した8個をまとめて処理する');
  assert.equal(game.snapshotFor(1).a, 13);
  // そのあとは1ティックに1個。実時間より先へ進めるのは、持ち点の上限（10ステップ）まで
  for (let i = 0; i < 30; i++) { send(0); game.pushInputs(1, [wire(14 + i * 2, { mz: 127 }), wire(15 + i * 2, { mz: 127 })]); game.step(); }
  assert.ok(game.getPlayer(1).pt <= game.tick + cfg.net.inputBurstMax, `pt=${game.getPlayer(1).pt} tick=${game.tick}`);
  assert.ok(game.getPlayer(1).pt <= before + cfg.net.inputQueueKeep + 30 + 2, '倍の速さで送っても、1ティックに1個ぶんしか進まない');
});

test('倒れている間も入力は同じように消費する', () => {
  const { game, send } = setup([{ slot: 0 }]);
  game.getPlayer(0).dead = true;
  for (let i = 0; i < 5; i++) { send(0, { mz: 127, buttons: BTN.FIRE }); game.step(); }
  assert.equal(game.getPlayer(0).pt, 5);
  assert.equal(game.snapshotFor(0).a, 5);
  assert.equal(game.getPlayer(0).z, 0);
  assert.equal(game.drainEvents().length, 0);
});
