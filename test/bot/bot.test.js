// CPU（bot）: 道さがし、撃ち合い、部屋での出し入れ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import baseCfg from '../../shared/config.js';
import { EV, ERR, GEV, PHASE, TEAM } from '../../shared/constants.js';
import arena1 from '../../shared/maps/arena1.js';
import { createGame } from '../../server/game/index.js';
import { createRoomManager } from '../../server/room/index.js';
import { buildNav } from '../../server/bot/nav.js';
import { createBot } from '../../server/bot/ai.js';
import { fakeIo } from '../room/helpers.js';

test('道さがし: A のスポーンから B のスポーンまで、通れるマスだけでつながる', () => {
  const nav = buildNav(arena1, baseCfg);
  const a = arena1.spawns.A[2], b = arena1.spawns.B[2];
  const path = nav.path(a.x, a.z, b.x, b.z);
  assert.ok(path.length > 40, `道の長さ ${path.length}`);
  for (const c of path) assert.equal(nav.blocked[c], 0);
  assert.equal(path[path.length - 1], nav.cellOf(b.x, b.z));
  // となりどうしは1マスずつ
  for (let i = 1; i < path.length; i++) {
    const dx = Math.abs(path[i] % nav.w - path[i - 1] % nav.w), dz = Math.abs(Math.floor(path[i] / nav.w) - Math.floor(path[i - 1] / nav.w));
    assert.ok(dx <= 1 && dz <= 1);
  }
  // 壁の中のマスは通れない。壁ごしは、まっすぐ歩けない
  assert.equal(nav.blocked[nav.cellOf(0, 0)], 1, '中央の壁');
  assert.equal(nav.walkable(-5, 0, 5, 0), false);
  assert.equal(nav.walkable(-26.5, -14, 26.5, -14), true, '壁ぎわの通り道');
  assert.equal(nav.blocked[nav.nearestFree(nav.cellOf(0, 0))], 0);
});

/** bot を1体、止まっている相手と同じ試合に入れて進める */
function duel({ ticks, seed = 1, cfg = baseCfg, targetAt }) {
  const kills = [];
  const game = createGame({ map: arena1, cfg, hooks: { onKill: (k) => kills.push({ ...k, tick: game.tick }) } });
  game.addPlayer(0, TEAM.A, arena1.spawns.A[2]);
  game.addPlayer(1, TEAM.B, targetAt);
  const bot = createBot({ cfg, map: arena1, nav: buildNav(arena1, cfg), slot: 0, seed });
  let maxStep = 0, prev = null, shots = 0, hits = 0;
  for (let i = 0; i < ticks && kills.length === 0; i++) {
    const me = game.getPlayer(0), t = game.getPlayer(1);
    const wire = bot.think(game.tick, me, [{ slot: 1, x: t.x, y: t.y, z: t.z, dead: t.dead }]);
    assert.equal(wire.length, 7);
    assert.ok(Number.isInteger(wire[1]) && Math.abs(wire[1]) <= 127 && Number.isInteger(wire[2]) && Math.abs(wire[2]) <= 127);
    assert.ok(Number.isFinite(wire[3]) && Math.abs(wire[4]) <= cfg.player.pitchLimit);
    game.pushInputs(0, [wire]);
    game.step();
    for (const e of game.drainEvents()) { if (e.k === GEV.SHOT) shots++; if (e.k === GEV.HIT) hits++; }
    if (prev) maxStep = Math.max(maxStep, Math.hypot(me.x - prev.x, me.z - prev.z));
    prev = { x: me.x, z: me.z };
  }
  return { game, kills, shots, hits, maxStep };
}

test('bot は壁を回りこんで相手を見つけ、撃って倒す（人と同じ入力だけで動く）', () => {
  for (const seed of [1, 2, 3]) {
    const r = duel({ ticks: 60 * 40, seed, targetAt: { x: 16, z: 14, yaw: 0 } });   // 相手は中央の壁の向こうで止まっている
    assert.equal(r.kills.length, 1, `seed ${seed}: 40秒以内に倒す`);
    assert.deepEqual({ by: r.kills[0].by, to: r.kills[0].to }, { by: 0, to: 1 });
    assert.ok(r.shots >= 5 && r.hits >= 3, `撃った ${r.shots} 当たった ${r.hits}`);
    // 走る速さを超えて動いていない（壁に押し出されるぶんの、わずかな上乗せだけ）
    assert.ok(r.maxStep <= baseCfg.player.sprintSpeed / baseCfg.net.tickRate * 1.05, `1ティックの動き ${r.maxStep}`);
  }
});

function roomSetup(over = {}) {
  const cfg = structuredClone(baseCfg);
  Object.assign(cfg.match, { killTarget: 4, timeLimitSec: 90, respawnSec: 1 }, over.match);
  Object.assign(cfg.room, { resultSec: 1 });
  const io = fakeIo();
  const rooms = createRoomManager({ io, cfg, createGame });
  return { cfg, io, rooms };
}
const lastState = (io, id) => io.sent.filter((m) => m.id === id && m.ev === EV.ROOM_STATE).pop().data;

test('CPU は相手のスポーンのまわりへは歩いて入らない（出待ちを減らす）', () => {
  const cfg = baseCfg, nav = buildNav(arena1, cfg);
  const zoneB = nav.spawnZone(TEAM.B, cfg.bot.spawnAvoidRadius);
  const b = arena1.spawns.B[2];
  assert.equal(zoneB[nav.cellOf(b.x, b.z)], 1);
  assert.equal(zoneB[nav.cellOf(0, -14)], 0);
  const path = nav.path(arena1.spawns.A[2].x, arena1.spawns.A[2].z, b.x, b.z, zoneB);
  assert.ok(path.length > 20);
  for (const c of path) assert.equal(zoneB[c], 0, '道は印の外だけを通る');
  // 実際に動かしても、スポーンの中には入らない。外から見えれば撃つ
  const game = createGame({ map: arena1, cfg, hooks: { onKill() {} } });
  game.addPlayer(0, TEAM.A, arena1.spawns.A[2]);
  game.addPlayer(1, TEAM.B, b);
  const bot = createBot({ cfg, map: arena1, nav, slot: 0, seed: 5, avoid: zoneB });
  let minD = Infinity;
  for (let i = 0; i < 60 * 30; i++) {
    const me = game.getPlayer(0), t = game.getPlayer(1);
    game.pushInputs(0, [bot.think(game.tick, me, [{ slot: 1, x: t.x, y: t.y, z: t.z, dead: t.dead }])]);
    game.step();
    for (const s of arena1.spawns.B) minD = Math.min(minD, Math.hypot(me.x - s.x, me.z - s.z));
  }
  assert.ok(minD > cfg.bot.spawnAvoidRadius - 1.5, `スポーン点にいちばん近づいた距離 ${minD}`);
  // 自分がその中に居る（押しこまれた）ときは、外へ出る道がある
  const out = nav.path(b.x, b.z, 0, -14, zoneB);
  assert.ok(out.length > 5);
});

test('CPU は撃ち合いの横歩きでも、相手のスポーンのまわりへ入らない（2対2を90秒）', () => {
  const { rooms, cfg } = roomSetup({ match: { killTarget: 999, timeLimitSec: 120, respawnSec: 3 } });
  rooms.create('h', 'ホスト');
  rooms.setConfig('h', { teamSize: 2, fillBots: true });
  rooms.start('h');
  const room = rooms.roomOf('h'), m = room.match;
  let inside = 0, alive = 0;
  for (let i = 0; i < 60 * 90; i++) {
    room.game.pushInputs(0, [[i + 1, 0, 0, 0, 0, 0, room.game.tick]]);   // 人は立っているだけ
    rooms.tickAll();
    for (const mem of room.members.values()) {
      if (!mem.bot) continue;
      const p = room.game.getPlayer(mem.slot);
      if (!p || p.dead) continue;
      alive += 1;
      if (m.zones[mem.team === TEAM.A ? TEAM.B : TEAM.A][m.nav.cellOf(p.x, p.z)]) inside += 1;
    }
  }
  assert.ok(alive > 60 * 90 * 2, 'CPU は動いている');
  // 押し合いで一瞬はみ出すぶんだけは許す（直す前は 200 ティックを超えていた）
  assert.ok(inside <= 20, `相手のスポーンのまわりにいたティック ${inside}（${cfg.bot.spawnAvoidRadius} m）`);
});

test('部屋の設定: 1チームの人数と CPU で埋めるかは、ホストがロビーで変える', () => {
  const { rooms, io } = roomSetup();
  const r = rooms.create('h', 'ホスト');
  assert.equal(r.room.teamSize, 5); assert.equal(r.room.fillBots, false);
  rooms.join('g', r.room.code, 'ゲスト');
  assert.deepEqual(rooms.setConfig('g', { teamSize: 2 }), { ok: false, code: ERR.NOT_HOST });
  assert.deepEqual(rooms.setConfig('h', { teamSize: 2, fillBots: true }), { ok: true });
  assert.equal(lastState(io, 'g').teamSize, 2); assert.equal(lastState(io, 'g').fillBots, true);
  // 人数の上限は 2×teamSize
  rooms.join('a', r.room.code, 'A'); rooms.join('b', r.room.code, 'B');
  assert.equal(rooms.join('c', r.room.code, 'C').code, ERR.ROOM_FULL);
  // 今いる人数より小さくはできない
  assert.deepEqual(rooms.setConfig('h', { teamSize: 1 }), { ok: false, code: ERR.TEAM_FULL });
  rooms.start('h');
  assert.deepEqual(rooms.setConfig('h', { teamSize: 3 }), { ok: false, code: ERR.BAD_PHASE });
});

test('CPU で埋める: 開始で両チームが teamSize 人になり、人が入ると CPU が抜け、人が抜けると CPU が戻る。試合が終わると CPU は居なくなる', () => {
  const { rooms, io, cfg } = roomSetup();
  const r = rooms.create('h', 'ホスト');
  rooms.setConfig('h', { teamSize: 3, fillBots: true });
  rooms.start('h');
  let st = lastState(io, 'h');
  const count = (s, team, bot) => s.members.filter((m) => m.team === team && !!m.bot === bot).length;
  assert.equal(st.members.length, 6);
  assert.deepEqual([count(st, TEAM.A, false), count(st, TEAM.A, true), count(st, TEAM.B, true)], [1, 2, 3]);
  assert.ok(st.members.filter((m) => m.bot).every((m) => m.name.startsWith(cfg.bot.namePrefix)));
  assert.deepEqual(st.members.map((m) => m.slot), [0, 1, 2, 3, 4, 5]);
  const room = rooms.roomOf('h');
  // CPU は自分で入力を出すので、止まったままにならない
  for (let i = 0; i < 120; i++) { room.game.pushInputs(0, [[i + 1, 0, 0, 0, 0, 0, room.game.tick]]); rooms.tickAll(); }
  const b0 = st.members.find((m) => m.bot);
  assert.ok(room.game.getPlayer(b0.slot).pt >= 119);
  // 人が途中で入る: 人の少ない B に入り、B の CPU が1体抜ける
  const j = rooms.join('g', r.room.code, 'ゲスト');
  assert.equal(j.ok, true);
  st = lastState(io, 'h');
  assert.equal(st.members.length, 6);
  assert.deepEqual([count(st, TEAM.B, false), count(st, TEAM.B, true)], [1, 2]);
  assert.equal(io.sent.filter((m) => m.id === 'g' && m.ev === EV.MATCH_START).length, 1);
  // CPU へは何も送らない
  assert.equal(io.sent.filter((m) => String(m.id).startsWith('bot:')).length, 0);
  // 抜けると CPU が戻る
  rooms.leave('g');
  st = lastState(io, 'h');
  assert.deepEqual([st.members.length, count(st, TEAM.B, true)], [6, 3]);
  // CPU どうしが撃ち合って決着がつく（人は立っているだけ）
  let ended = null, n = 0;
  while (!ended && n < cfg.match.timeLimitSec * cfg.net.tickRate + 10) {
    n++;
    room.game && room.game.pushInputs(0, [[1000 + n, 0, 0, 0, 0, 0, room.game.tick]]);
    rooms.tickAll();
    if (n % 2 === 0) rooms.sendAll();
    ended = io.sent.find((m) => m.id === 'h' && m.ev === EV.MATCH_END) || null;
  }
  assert.ok(ended, '試合が終わる');
  assert.ok(ended.data.score[0] + ended.data.score[1] >= 1, `スコア ${ended.data.score}`);
  assert.ok(ended.data.stats.some((s) => s.bot && s.kills > 0), 'CPU がキルを取っている');
  st = lastState(io, 'h');
  assert.equal(st.phase, PHASE.RESULT);
  assert.equal(st.members.length, 1, '結果とロビーでは人だけ');
  // 人が全員抜けたら部屋は消える
  rooms.leave('h');
  assert.equal(rooms.count(), 0);
});

test('CPU で埋めないときは、今までどおり（人数が合わなくても始まる）', () => {
  const { rooms, io } = roomSetup();
  const r = rooms.create('h', 'ホスト');
  rooms.setConfig('h', { teamSize: 2 });
  rooms.join('g', r.room.code, 'ゲスト'); rooms.join('k', r.room.code, 'K');
  rooms.start('h');
  const st = lastState(io, 'h');
  assert.equal(st.members.length, 3);
  assert.ok(st.members.every((m) => !m.bot));
});
