// 試合の進行: スコア・復活・勝敗・時間切れ・途中参加・途中退室（docs/02_仕様書.md §1.2〜§1.4、§9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EV, ERR, GEV, PHASE, TEAM } from '../../shared/constants.js';
import arena1 from '../../shared/maps/arena1.js';
import { pickSpawn } from '../../server/room/spawn.js';
import { pickTeam, countTeams, teamHasRoom } from '../../server/room/teams.js';
import { setup } from './helpers.js';

const evsFor = (io, id) => io.sent.filter((m) => m.id === id && m.ev === EV.GAME_EVENTS).flatMap((m) => m.data);

test('出来事と状態の配信: spawn は全員へ、shot は撃った本人以外へ、出来事が無ければ game:ev は送らない', () => {
  const { rooms, fill, io, fg, cfg } = setup();
  fill(4);
  rooms.start('s0'); io.clear();
  rooms.tickAll(); rooms.sendAll();
  for (const id of ['s0', 's1', 's2', 's3']) {
    const sp = evsFor(io, id).filter((e) => e.k === GEV.SPAWN);
    assert.deepEqual(sp.map((e) => e.slot).sort(), [0, 1, 2, 3]);
    assert.equal(sp[0].p.length, 3);
    const snaps = io.sent.filter((m) => m.id === id && m.ev === EV.GAME_SNAP);
    assert.equal(snaps.length, 1);
    assert.deepEqual(Object.keys(snaps[0].data).sort(), ['a', 'me', 'o', 'r', 's', 't']);
    assert.equal(snaps[0].data.t, 1);
    assert.equal(snaps[0].data.r, cfg.match.timeLimitSec * cfg.net.tickRate - 1);
    assert.deepEqual(snaps[0].data.s, [0, 0]);
  }
  io.clear();
  fg.last().events.push({ k: GEV.SHOT, by: 1, o: [0, 1.62, 0], h: [0, 1, -5] });
  rooms.tickAll(); rooms.sendAll();
  assert.equal(evsFor(io, 's1').length, 0, '撃った本人には shot を送らない');
  assert.equal(evsFor(io, 's0').filter((e) => e.k === GEV.SHOT).length, 1);
  io.clear();
  rooms.tickAll(); rooms.sendAll();
  assert.equal(io.sent.filter((m) => m.ev === EV.GAME_EVENTS).length, 0);
  assert.equal(io.sent.filter((m) => m.ev === EV.GAME_SNAP).length, 4);
});

test('キル: スコアが入り、hit → kill の順で届き、3秒（設定）後に敵から一番遠い点で復活する', () => {
  const { rooms, fill, io, fg, cfg } = setup({ match: { respawnSec: 3, timeLimitSec: 60 } });
  fill(4);
  rooms.start('s0');
  const g = fg.last(), room = rooms.roomOf('s0');
  rooms.tickAll(); rooms.sendAll(); io.clear();
  // B の slot 1 が A の slot 0 を倒す
  g.kill(1, 0, true);
  // 生きている敵（B）を、A のスポーン点の z=-8 側に寄せておく
  g.players.get(1).point = { x: -26.5, z: -8, yaw: 0 };
  g.players.get(3).point = { x: -26.5, z: -4, yaw: 0 };
  rooms.tickAll(); rooms.sendAll();
  assert.deepEqual(room.score, [0, 1]);
  const evs = evsFor(io, 's2');
  assert.deepEqual(evs.map((e) => e.k), [GEV.HIT, GEV.KILL]);
  assert.deepEqual(evs[1], { k: GEV.KILL, by: 1, to: 0, head: 1 });
  assert.deepEqual(io.sent.filter((m) => m.ev === EV.GAME_SNAP).pop().data.s, [0, 1]);

  const respawnTicks = cfg.match.respawnSec * cfg.net.tickRate;
  for (let i = 0; i < respawnTicks - 2; i++) { g.keepAlive(); rooms.tickAll(); }
  assert.equal(g.respawned.length, 0, 'まだ復活しない');
  g.keepAlive(); rooms.tickAll();
  assert.equal(g.respawned.length, 1);
  assert.equal(g.respawned[0].slot, 0);
  assert.deepEqual(g.respawned[0].point, arena1.spawns.A[4], '敵（z=-8・-4 にいる）から一番遠い z=8');
  io.clear(); rooms.sendAll();
  const sp = evsFor(io, 's1').filter((e) => e.k === GEV.SPAWN);
  assert.deepEqual(sp, [{ k: GEV.SPAWN, slot: 0, p: [-26.5, 0, 8], yaw: arena1.spawns.A[4].yaw }]);
});

test('30キル（設定）先取で終わる → result を見せて lobby に戻る', () => {
  const { rooms, fill, io, fg, cfg, ticks } = setup();
  fill(4);
  rooms.start('s0');
  const g = fg.last(), room = rooms.roomOf('s0');
  ticks(1);
  g.kill(0, 1); ticks(1);
  g.players.get(1).dead = false;
  g.kill(2, 3, true); ticks(1);
  g.players.get(3).dead = false;
  g.kill(1, 0); ticks(1);
  assert.equal(room.phase, PHASE.PLAYING);
  io.clear();
  g.kill(0, 3); ticks(1);
  assert.equal(room.phase, PHASE.RESULT);
  assert.equal(room.game, null);
  // 最後の kill は match:end より先に届く
  const forS1 = io.sent.filter((m) => m.id === 's1').map((m) => m.ev);
  assert.ok(forS1.indexOf(EV.GAME_EVENTS) >= 0 && forS1.indexOf(EV.GAME_EVENTS) < forS1.indexOf(EV.MATCH_END));
  assert.ok(forS1.indexOf(EV.MATCH_END) < forS1.lastIndexOf(EV.ROOM_STATE));
  const end = io.sent.find((m) => m.ev === EV.MATCH_END).data;
  assert.equal(end.winner, TEAM.A);
  assert.deepEqual(end.score, [3, 1]);
  assert.deepEqual(end.stats.sort((a, b) => a.slot - b.slot), [
    { slot: 0, name: 'P0', team: TEAM.A, kills: 2, deaths: 1 },
    { slot: 1, name: 'P1', team: TEAM.B, kills: 1, deaths: 1 },
    { slot: 2, name: 'P2', team: TEAM.A, kills: 1, deaths: 0 },
    { slot: 3, name: 'P3', team: TEAM.B, kills: 0, deaths: 2 },
  ]);
  assert.equal(io.sent.filter((m) => m.ev === EV.MATCH_END).length, 4);
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).pop().data.phase, PHASE.RESULT);
  // result の間は始められない
  assert.deepEqual(rooms.start('s0'), { ok: false, code: ERR.BAD_PHASE });
  io.clear();
  ticks(cfg.room.resultSec * cfg.net.tickRate - 1);
  assert.equal(room.phase, PHASE.RESULT);
  ticks(1);
  assert.equal(room.phase, PHASE.LOBBY);
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).length, 4);
  // もう一度始められて、スコアは 0 から
  assert.deepEqual(rooms.start('s0'), { ok: true });
  assert.deepEqual(room.score, [0, 0]);
  assert.equal(fg.games.length, 2);
});

test('時間切れ: キルの多いほうの勝ち、同数なら引き分け', () => {
  // fill(2) では slot 0 が A、slot 1 が B
  const cases = [{ kills: [1], winner: TEAM.B }, { kills: [0], winner: TEAM.A }, { kills: [], winner: 'draw' }];
  for (const { kills, winner } of cases) {
    const { rooms, fill, io, fg, cfg, ticks } = setup();
    fill(2);
    rooms.start('s0');
    const g = fg.last();
    ticks(1);
    for (const by of kills) { g.kill(by, 1 - by); ticks(1); }
    const limit = cfg.match.timeLimitSec * cfg.net.tickRate;
    ticks(limit - g.tick - 1);
    assert.equal(rooms.roomOf('s0').phase, PHASE.PLAYING);
    ticks(1);
    const end = io.sent.find((m) => m.ev === EV.MATCH_END);
    assert.ok(end, '時間で終わる');
    assert.equal(end.data.winner, winner);
  }
});

test('途中参加: 少ないチームに入ってすぐ出撃。返事 → room:state → match:start → いま出ている人の spawn の順', () => {
  const { rooms, fill, io, fg } = setup();
  const { code } = fill(3);   // A: s0・s2、B: s1
  rooms.start('s0');
  const g = fg.last();
  rooms.tickAll(); rooms.sendAll();
  g.players.get(1).dead = true;   // 倒れている人の spawn は送らない
  io.clear();
  const seen = [];
  const r = rooms.join('s3', code, '途中', () => seen.push(io.sent.length));
  assert.equal(r.ok, true);
  assert.deepEqual(seen, [0], '返事が最初');
  const mine = io.sent.filter((m) => m.id === 's3').map((m) => m.ev);
  assert.deepEqual(mine, [EV.ROOM_STATE, EV.MATCH_START, EV.GAME_EVENTS]);
  assert.equal(io.sent.find((m) => m.id === 's3' && m.ev === EV.MATCH_START).data.you.team, TEAM.B);
  assert.deepEqual(evsFor(io, 's3').map((e) => e.slot).sort(), [0, 2]);
  assert.equal(g.players.get(3).team, TEAM.B);
  // 本人の spawn は、次の配信で全員（本人も）へ
  io.clear(); rooms.tickAll(); rooms.sendAll();
  for (const id of ['s0', 's3']) assert.deepEqual(evsFor(io, id).filter((e) => e.k === GEV.SPAWN).map((e) => e.slot), [3]);
});

test('途中退室: キルはチームのスコアに残り、結果にも残る。予定していた復活は消える', () => {
  const { rooms, fill, io, fg, ticks } = setup({ match: { timeLimitSec: 60 } });
  fill(4);
  rooms.start('s0');
  const g = fg.last(), room = rooms.roomOf('s2');
  ticks(1);
  g.kill(0, 1); ticks(1);
  rooms.leave('s0');   // キルした人が抜ける
  rooms.leave('s1');   // 倒れている人も抜ける
  assert.deepEqual(room.score, [1, 0]);
  assert.equal(g.players.has(0), false);
  ticks(120);
  assert.equal(g.respawned.length, 0);
  g.kill(2, 3); ticks(1); g.players.get(3).dead = false;
  g.kill(2, 3); ticks(1);
  const end = io.sent.find((m) => m.ev === EV.MATCH_END).data;
  assert.deepEqual(end.score, [3, 0]);
  assert.equal(end.stats.find((s) => s.slot === 0).kills, 1);
  assert.equal(io.sent.filter((m) => m.ev === EV.MATCH_END).length, 2, '残っている2人だけに届く');
});

test('入力が長く無い人は部屋から外して TIMEOUT を送る。全員いなくなれば部屋は消える', () => {
  const { rooms, fill, io, fg, cfg } = setup();
  fill(2);
  rooms.start('s0');
  const g = fg.last();
  const limit = cfg.net.idleKickSec * cfg.net.tickRate;
  for (let i = 0; i < limit - 1; i++) { g.players.get(0).idle = 0; rooms.tickAll(); }   // s0 だけ入力が届いている
  assert.ok(rooms.roomOf('s1'));
  io.clear();
  g.players.get(0).idle = 0; rooms.tickAll();
  assert.equal(rooms.roomOf('s1'), null);
  assert.deepEqual(io.sent.filter((m) => m.id === 's1' && m.ev === EV.ERROR).map((m) => m.data.code), [ERR.TIMEOUT]);
  assert.equal(io.sent.filter((m) => m.id === 's0' && m.ev === EV.ROOM_STATE).length, 1);
  assert.equal(g.players.has(1), false);
  for (let i = 0; i < limit + 1; i++) rooms.tickAll();
  assert.equal(rooms.count(), 0);
});

test('スポーン点選びとチーム分けの部品', () => {
  assert.equal(pickSpawn(arena1, TEAM.A, [], 0), arena1.spawns.A[0]);
  assert.equal(pickSpawn(arena1, TEAM.A, [], 6), arena1.spawns.A[1]);
  assert.equal(pickSpawn(arena1, TEAM.B, [{ x: 26, z: 8 }], 0), arena1.spawns.B.find((s) => s.z === -8));
  const ms = [{ team: TEAM.A }, { team: TEAM.B }, { team: TEAM.A }];
  assert.deepEqual(countTeams(ms), { A: 2, B: 1 });
  assert.equal(pickTeam(ms), TEAM.B);
  assert.equal(pickTeam([]), TEAM.A);
  assert.equal(teamHasRoom(ms, TEAM.A, { room: { teamMax: 2 } }), false);
});
