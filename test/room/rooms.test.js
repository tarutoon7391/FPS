// 部屋: 入退室・満員・チーム分け・ホスト引き継ぎ・開始（docs/02_仕様書.md §1.1〜§1.3、§9）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EV, ERR, PHASE, TEAM, LOOK_BODY, LOOK_GUN, LOOK_DEFAULT, LOOK_STAGE, LOOK_STAGE_DEFAULT } from '../../shared/constants.js';
import { setup } from './helpers.js';

test('部屋を作る: コードは4文字、作った人がホストで A の slot 0', () => {
  const { rooms, cfg } = setup();
  const r = rooms.create('s0', 'たると');
  assert.equal(r.ok, true);
  assert.deepEqual(r.you, { id: 's0', slot: 0 });
  assert.equal(r.room.code.length, cfg.room.codeLength);
  for (const ch of r.room.code) assert.ok(cfg.room.codeChars.includes(ch));
  assert.equal(r.room.phase, PHASE.LOBBY);
  assert.equal(r.room.hostId, 's0');
  assert.deepEqual(r.room.members, [{ id: 's0', slot: 0, name: 'たると', team: TEAM.A, body: LOOK_DEFAULT.body, gun: LOOK_DEFAULT.gun }]);
  assert.deepEqual(r.room.score, [0, 0]);
  assert.equal(rooms.roomOf('s0').slotOf('s0'), 0);
  assert.equal(rooms.roomOf('s0').slotOf('zz'), -1);
  assert.equal(rooms.roomOf('zz'), null);
});

test('参加: 少ないチームへ（同数なら A）、全員へ room:state、返事が先に届く', () => {
  const { rooms, io } = setup();
  const { room } = rooms.create('s0', 'P0');
  const order = [];
  const r1 = rooms.join('s1', room.code, 'P1', (res) => { order.push('ack'); assert.equal(res.ok, true); });
  assert.equal(io.sent.length, 2, 'ack のあとで room:state が2人へ');
  assert.deepEqual(order, ['ack']);
  assert.equal(r1.you.slot, 1);
  const teams = [TEAM.A, TEAM.B];
  for (let i = 2; i < 6; i++) rooms.join(`s${i}`, room.code, `P${i}`);
  const st = io.sent.filter((m) => m.ev === EV.ROOM_STATE).pop().data;
  assert.deepEqual(st.members.map((m) => m.team), [TEAM.A, TEAM.B, TEAM.A, TEAM.B, TEAM.A, TEAM.B]);
  assert.deepEqual(st.members.map((m) => m.slot), [0, 1, 2, 3, 4, 5]);
  assert.equal(teams.length, 2);
  // 最後の参加では6人全員へ届く
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).slice(-6).map((m) => m.id).sort().join(), 's0,s1,s2,s3,s4,s5');
});

test('参加の失敗: 見つからない・もう入っている・満員', () => {
  const { rooms, cfg } = setup();
  const { room } = rooms.create('s0', 'P0');
  assert.deepEqual(rooms.join('s1', 'ZZZZ', 'P1'), { ok: false, code: ERR.ROOM_NOT_FOUND });
  assert.deepEqual(rooms.join('s0', room.code, 'P0'), { ok: false, code: ERR.ALREADY_IN_ROOM });
  assert.deepEqual(rooms.create('s0', 'P0'), { ok: false, code: ERR.ALREADY_IN_ROOM });
  for (let i = 1; i < cfg.room.maxMembers; i++) assert.equal(rooms.join(`s${i}`, room.code, `P${i}`).ok, true);
  assert.deepEqual(rooms.join('s99', room.code, 'P99'), { ok: false, code: ERR.ROOM_FULL });
  // 10人なら 5 対 5
  const st = rooms.roomOf('s0').state();
  assert.equal(st.members.filter((m) => m.team === TEAM.A).length, cfg.room.teamMax);
  assert.equal(st.members.filter((m) => m.team === TEAM.B).length, cfg.room.teamMax);
});

test('チーム変更: ロビーの間だけ、相手側が5人未満のとき', () => {
  const { rooms, fill, io } = setup();
  fill(10);
  assert.deepEqual(rooms.setTeam('s0', TEAM.B), { ok: false, code: ERR.TEAM_FULL });
  assert.deepEqual(rooms.setTeam('s0', TEAM.A), { ok: true }, '同じチームなら何もしない');
  assert.deepEqual(rooms.setTeam('zz', TEAM.A), { ok: false, code: ERR.NOT_IN_ROOM });
  rooms.leave('s1');   // B が4人に
  io.clear();
  assert.deepEqual(rooms.setTeam('s0', TEAM.B), { ok: true });
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).length, 9);
  assert.equal(rooms.roomOf('s0').state().members.find((m) => m.id === 's0').team, TEAM.B);
  rooms.start(rooms.roomOf('s0').hostId);
  assert.deepEqual(rooms.setTeam('s2', TEAM.A), { ok: false, code: ERR.BAD_PHASE });
});

test('見た目: 入るときに決められる。変えられるのはロビーの間だけ、自分のぶんだけ。CPU にも付く', () => {
  const { rooms, io } = setup();
  const r = rooms.create('s0', 'P0', { body: LOOK_BODY.BLACK, gun: LOOK_GUN.WOOD });
  rooms.join('s1', r.room.code, 'P1');
  const lookOf = (id) => { const m = rooms.roomOf('s0').state().members.find((x) => x.id === id); return { body: m.body, gun: m.gun }; };
  assert.deepEqual(lookOf('s0'), { body: LOOK_BODY.BLACK, gun: LOOK_GUN.WOOD });
  assert.deepEqual(lookOf('s1'), LOOK_DEFAULT, '言わなければ既定');
  io.clear();
  assert.deepEqual(rooms.setLook('s1', { gun: LOOK_GUN.TAN }), { ok: true });
  assert.deepEqual(lookOf('s1'), { body: LOOK_DEFAULT.body, gun: LOOK_GUN.TAN }, '片方だけ変えたら、もう片方は残る');
  assert.deepEqual(lookOf('s0'), { body: LOOK_BODY.BLACK, gun: LOOK_GUN.WOOD }, 'ほかの人のぶんは変わらない');
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).length, 2, '全員へ room:state');
  assert.deepEqual(rooms.setLook('zz', { body: LOOK_BODY.TEAM }), { ok: false, code: ERR.NOT_IN_ROOM });
  rooms.setConfig('s0', { fillBots: true });
  rooms.start('s0');
  assert.deepEqual(rooms.setLook('s1', { body: LOOK_BODY.TEAM }), { ok: false, code: ERR.BAD_PHASE });
  const bots = rooms.roomOf('s0').state().members.filter((m) => m.bot);
  assert.ok(bots.length > 0);
  for (const b of bots) {
    assert.ok(Object.values(LOOK_BODY).includes(b.body), 'CPU の人の見た目');
    assert.ok(Object.values(LOOK_GUN).includes(b.gun), 'CPU の銃の見た目');
  }
});

test('ステージの見た目: 部屋ごと。変えられるのはホストだけ、ロビーの間だけ', () => {
  const { rooms, io } = setup();
  const r = rooms.create('s0', 'P0');
  assert.equal(r.room.stage, LOOK_STAGE_DEFAULT, '初めは既定');
  rooms.join('s1', r.room.code, 'P1');
  io.clear();
  assert.deepEqual(rooms.setConfig('s1', { stage: LOOK_STAGE.CITY }), { ok: false, code: ERR.NOT_HOST });
  assert.deepEqual(rooms.setConfig('s0', { stage: LOOK_STAGE.CITY }), { ok: true });
  const sent = io.take('s1', EV.ROOM_STATE);
  assert.equal(sent.length, 1, 'ほかの人へ room:state');
  assert.equal(sent[0].data.stage, LOOK_STAGE.CITY);
  assert.equal(sent[0].data.teamSize, r.room.teamSize, 'ほかの設定は変わらない');
  rooms.start('s0');
  assert.deepEqual(rooms.setConfig('s0', { stage: LOOK_STAGE.DESERT }), { ok: false, code: ERR.BAD_PHASE });
  assert.equal(rooms.roomOf('s0').state().stage, LOOK_STAGE.CITY, '試合中は変わらない');
});

test('退室: ホストは一番古くからいる人が引き継ぐ。空いた slot は次の人が使う。全員抜けたら部屋を消す', () => {
  const { rooms, fill, io } = setup();
  const { code } = fill(4);
  rooms.leave('s0');
  assert.equal(rooms.roomOf('s1').hostId, 's1');
  assert.equal(rooms.roomOf('s0'), null);
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).length, 3, '残った3人へ room:state');
  rooms.leave('s2');
  const r = rooms.join('s9', code, 'P9');
  assert.equal(r.you.slot, 0, '一番小さい空き番号');
  assert.equal(rooms.join('s8', code, 'P8').you.slot, 2);
  rooms.leave('s1');
  assert.equal(rooms.roomOf('s3').hostId, 's3', '残っている中で一番古い人');
  for (const id of ['s3', 's9', 's8']) rooms.leave(id);
  assert.equal(rooms.count(), 0);
  assert.deepEqual(rooms.join('s5', code, 'P5'), { ok: false, code: ERR.ROOM_NOT_FOUND });
  assert.equal(rooms.leave('nobody'), false);
});

test('開始: ホストだけ、ロビーのときだけ。1人でも始められる', () => {
  const { rooms, fill, io, fg, cfg } = setup();
  fill(3);
  assert.deepEqual(rooms.start('zz'), { ok: false, code: ERR.NOT_IN_ROOM });
  assert.deepEqual(rooms.start('s1'), { ok: false, code: ERR.NOT_HOST });
  assert.deepEqual(rooms.start('s0'), { ok: true });
  assert.deepEqual(rooms.start('s0'), { ok: false, code: ERR.BAD_PHASE });
  const room = rooms.roomOf('s0');
  assert.equal(room.phase, PHASE.PLAYING);
  assert.ok(room.game);
  // 1人ずつ match:start
  const starts = io.sent.filter((m) => m.ev === EV.MATCH_START);
  assert.equal(starts.length, 3);
  assert.deepEqual(starts.find((m) => m.id === 's1').data, {
    mapId: 'arena1', you: { slot: 1, team: TEAM.B },
    killTarget: cfg.match.killTarget, timeLimitTicks: cfg.match.timeLimitSec * cfg.net.tickRate,
  });
  // 全員が出撃していて、同じチームの2人は別のスポーン点
  const g = fg.last();
  assert.equal(g.players.size, 3);
  assert.notDeepEqual(g.players.get(0).point, g.players.get(2).point);
  assert.equal(io.sent.filter((m) => m.ev === EV.ROOM_STATE).pop().data.phase, PHASE.PLAYING);

  const solo = setup();
  solo.rooms.create('a', 'ひとり');
  assert.deepEqual(solo.rooms.start('a'), { ok: true });
});
