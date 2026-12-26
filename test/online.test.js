// サーバーを実際に起動し、Socket.io クライアント4つで
// 「入室 → 開始 → 撃ち合い → 決着 → ロビー」を通す（docs/02_仕様書.md §9）。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import baseCfg from '../shared/config.js';
import { EV, ERR, BTN, FLAG, GEV, PHASE, TEAM, LOOK_BODY, LOOK_GUN, LOOK_DEFAULT, LOOK_STAGE } from '../shared/constants.js';
import { createGameServer } from '../server/app.js';

// 早く決着がつく設定と、遮るものの無い小さなマップ
const cfg = structuredClone(baseCfg);
Object.assign(cfg.match, { killTarget: 3, respawnSec: 1, timeLimitSec: 40 });
Object.assign(cfg.room, { resultSec: 1 });
const YAW_PLUS_X = -Math.PI / 2, YAW_MINUS_X = Math.PI / 2;
const map = {
  id: 'testflat', bounds: { x0: -20, x1: 20, z0: -20, z1: 20 }, solids: [],
  spawns: {
    A: [-6, -3, 0, 3, 6].map((z) => ({ x: -8, z, yaw: YAW_PLUS_X })),
    B: [-6, -3, 0, 3, 6].map((z) => ({ x: 8, z, yaw: YAW_MINUS_X })),
  },
};

let server, url;
const clients = [];

before(async () => {
  server = createGameServer({ cfg, map });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  url = `http://localhost:${server.httpServer.address().port}`;
});
after(async () => {
  for (const c of clients) c.close();
  await server.close();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 5000, what = '条件') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(10); }
  assert.fail(`${what} を待ったが、${ms}ms たっても起きなかった`);
}

// テスト用のクライアント。届いたものを覚えておき、試合中は一番近い敵を向いて撃つ
function client(name) {
  const socket = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  const c = {
    socket, name, you: null, room: null, errors: [], starts: [], ends: [], snaps: 0, lastSnap: null, events: [],
    emit: (ev, data) => new Promise((resolve) => {
      if (data === undefined) socket.emit(ev, resolve); else socket.emit(ev, data, resolve);
    }),
    close() { clearInterval(c.timer); socket.close(); },
    timer: null, seq: 0, play: true,
  };
  socket.on(EV.ROOM_STATE, (rs) => { c.room = rs; });
  socket.on(EV.ERROR, (e) => c.errors.push(e.code));
  socket.on(EV.GAME_SNAP, (s) => { c.snaps += 1; c.lastSnap = s; });
  socket.on(EV.GAME_EVENTS, (evs) => { assert.ok(Array.isArray(evs)); c.events.push(...evs); });
  socket.on(EV.MATCH_END, (res) => { c.ends.push(res); clearInterval(c.timer); });
  socket.on(EV.MATCH_START, (ms) => {
    c.starts.push(ms); c.seq = 0; c.lastSnap = null;
    clearInterval(c.timer);
    c.timer = setInterval(() => {
      const s = c.lastSnap;
      let yaw = 0, pitch = 0, buttons = 0;
      if (s && c.play && (s.me[8] & FLAG.DEAD) === 0) {
        const teamOf = (slot) => c.room.members.find((m) => m.slot === slot)?.team;
        let best = null, bd = Infinity;
        for (const o of s.o) {
          if ((o[6] & FLAG.DEAD) !== 0 || teamOf(o[0]) === ms.you.team) continue;
          const d = Math.hypot(o[1] - s.me[0], o[3] - s.me[2]);
          if (d < bd) { bd = d; best = o; }
        }
        if (best) {
          const dx = best[1] - s.me[0], dz = best[3] - s.me[2], dy = best[2] + 1.0 - (s.me[1] + cfg.player.eyeHeight);
          yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, Math.hypot(dx, dz));
          buttons = BTN.FIRE | BTN.ADS;
        }
      }
      if (c.crouch) buttons |= BTN.CROUCH;
      c.seq += 1;
      socket.emit(EV.GAME_INPUT, { i: [[c.seq, 0, 0, Math.round(yaw * 1e4) / 1e4, Math.round(pitch * 1e4) / 1e4, buttons, s ? s.t : 0]] });
    }, 1000 / 60);
  });
  clients.push(c);
  return c;
}
const connected = (c) => new Promise((resolve) => (c.socket.connected ? resolve() : c.socket.once('connect', resolve)));

test('配信: 画面・共有コード・three・Socket.io のクライアントが取れる', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/healthz', 'text/plain'], ['/shared/config.js', 'javascript'],
    ['/js/main.js', 'javascript'], ['/vendor/three/three.module.js', 'javascript'], ['/socket.io/socket.io.esm.min.js', 'javascript']]) {
    const res = await fetch(url + path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get('content-type').includes(type), `${path}: ${res.headers.get('content-type')}`);
  }
  assert.equal(await (await fetch(`${url}/healthz`)).text(), 'ok');
  assert.equal((await fetch(`${url}/server/index.js`)).status, 404, 'サーバーのコードは配らない');
});

test('入室 → 開始 → 撃ち合い → 決着 → ロビー', async () => {
  const [c1, c2, c3, c4] = ['いち', 'に', 'さん', 'よん'].map(client);
  await Promise.all([c1, c2, c3, c4].map(connected));

  // --- 入室 ---
  assert.deepEqual(await c1.emit(EV.NET_PING, { c: 123.5 }), { c: 123.5, t: -1 });
  const made = await c1.emit(EV.ROOM_CREATE, { name: 'いち<b>' });
  assert.equal(made.ok, true);
  assert.deepEqual(made.you, { id: c1.socket.id, slot: 0 });
  assert.equal(made.room.members[0].name, 'いちb');
  const code = made.room.code;
  assert.deepEqual(await c2.emit(EV.ROOM_JOIN, { code: 'ZZZZ', name: 'に' }), { ok: false, code: ERR.ROOM_NOT_FOUND });
  for (const c of [c2, c3, c4]) {
    const res = await c.emit(EV.ROOM_JOIN, { code: code.toLowerCase(), name: c.name });
    assert.equal(res.ok, true);
    c.you = res.you;
  }
  assert.deepEqual(await c2.emit(EV.ROOM_JOIN, { code, name: 'に' }), { ok: false, code: ERR.ALREADY_IN_ROOM });
  await waitFor(() => [c1, c2, c3, c4].every((c) => c.room && c.room.members.length === 4), 3000, '4人ぶんの room:state');
  assert.deepEqual(c1.room.members.map((m) => m.team), [TEAM.A, TEAM.B, TEAM.A, TEAM.B]);
  assert.deepEqual(c1.room.members.map((m) => m.slot), [0, 1, 2, 3]);
  assert.equal(c1.room.hostId, c1.socket.id);

  // --- 不正な入力 ---
  assert.deepEqual(await c2.emit(EV.ROOM_CREATE, 'x'), { ok: false, code: ERR.BAD_REQUEST });
  assert.deepEqual(await c2.emit(EV.ROOM_TEAM, { team: 'Z' }), { ok: false, code: ERR.BAD_REQUEST });
  await waitFor(() => c2.errors.filter((e) => e === ERR.BAD_REQUEST).length === 2, 2000, 'BAD_REQUEST の error');

  // --- チーム変更と開始 ---
  assert.deepEqual(await c2.emit(EV.ROOM_TEAM, { team: TEAM.A }), { ok: true });
  await waitFor(() => c4.room.members[1].team === TEAM.A, 2000, 'チーム変更の room:state');
  assert.deepEqual(await c2.emit(EV.ROOM_TEAM, { team: TEAM.B }), { ok: true });
  // --- 見た目（人と銃） ---
  assert.deepEqual(await c2.emit(EV.ROOM_LOOK, { body: LOOK_BODY.BLACK, gun: LOOK_GUN.WOOD }), { ok: true });
  await waitFor(() => c4.room.members[1].body === LOOK_BODY.BLACK && c4.room.members[1].gun === LOOK_GUN.WOOD, 2000, '見た目の room:state');
  assert.equal(c4.room.members[0].body, LOOK_DEFAULT.body, 'ほかの人は既定のまま');
  assert.deepEqual(await c2.emit(EV.ROOM_LOOK, { body: 'gold' }), { ok: false, code: ERR.BAD_REQUEST });
  // --- ステージの見た目（ホストが決める） ---
  assert.deepEqual(await c2.emit(EV.ROOM_CONFIG, { stage: LOOK_STAGE.DESERT }), { ok: false, code: ERR.NOT_HOST });
  assert.deepEqual(await c1.emit(EV.ROOM_CONFIG, { stage: LOOK_STAGE.DESERT }), { ok: true });
  await waitFor(() => c4.room.stage === LOOK_STAGE.DESERT, 2000, 'ステージの room:state');
  assert.deepEqual(await c2.emit(EV.ROOM_CONFIG, { stage: 'moon' }), { ok: false, code: ERR.BAD_REQUEST });
  assert.deepEqual(await c2.emit(EV.ROOM_START), { ok: false, code: ERR.NOT_HOST });
  assert.deepEqual(await c1.emit(EV.ROOM_START), { ok: true });
  await waitFor(() => [c1, c2, c3, c4].every((c) => c.starts.length === 1), 3000, 'match:start');
  assert.deepEqual(c3.starts[0], { mapId: 'testflat', you: { slot: 2, team: TEAM.A }, killTarget: 3, timeLimitTicks: 40 * cfg.net.tickRate });
  assert.equal(c2.room.phase, PHASE.PLAYING);
  assert.deepEqual(await c1.emit(EV.ROOM_START), { ok: false, code: ERR.BAD_PHASE });

  // --- 試合中 ---
  await waitFor(() => [c1, c2, c3, c4].every((c) => c.snaps >= 10), 3000, 'game:snap');
  const ping = await c1.emit(EV.NET_PING, { c: 1 });
  assert.ok(ping.t > 0, '試合中は今のティックが返る');
  const s = c1.lastSnap;
  assert.deepEqual(Object.keys(s).sort(), ['a', 'me', 'o', 'r', 's', 't']);
  assert.equal(s.me.length, 15);
  assert.equal(s.o.length, 3);
  assert.ok(s.a > 0, '入力が処理されている');
  // 開始のとき、全員ぶんの spawn が届く
  assert.deepEqual(c4.events.filter((e) => e.k === GEV.SPAWN).slice(0, 4).map((e) => e.slot).sort(), [0, 1, 2, 3]);
  // しゃがみのボタンは、通信を通っても受け取られる（自分の duck が 1 になり、ほかの人にはフラグで届く）
  c1.crouch = true;
  await waitFor(() => c1.lastSnap.me[14] === 1 && (c2.lastSnap.o.find((o) => o[0] === 0)[6] & FLAG.CROUCH) !== 0, 2000, 'しゃがみが届く');
  assert.deepEqual(c1.errors, [], 'しゃがみの入力で error が返らない');
  c1.crouch = false;
  // おかしな game:input は捨てて error を返す
  c3.socket.emit(EV.GAME_INPUT, { i: [[1, 0, 0, 'x', 0, 0, 0]] });
  c3.socket.emit(EV.GAME_INPUT, { i: 'nope' });
  await waitFor(() => c3.errors.filter((e) => e === ERR.BAD_REQUEST).length === 2, 2000, 'game:input の BAD_REQUEST');

  // --- 決着 ---
  await waitFor(() => [c1, c2, c3, c4].every((c) => c.ends.length === 1), 30000, 'match:end');
  const end = c1.ends[0];
  assert.ok([TEAM.A, TEAM.B].includes(end.winner));
  assert.equal(Math.max(...end.score), 3, '3キル先取');
  assert.equal(end.stats.length, 4);
  assert.equal(end.stats.reduce((n, st) => n + st.kills, 0), end.score[0] + end.score[1]);
  assert.equal(end.stats.reduce((n, st) => n + st.deaths, 0), end.score[0] + end.score[1]);
  assert.deepEqual(c4.ends[0], end);
  const kills = c1.events.filter((e) => e.k === GEV.KILL);
  assert.equal(kills.length, end.score[0] + end.score[1], 'kill は全員へ、落とさず届く');
  assert.ok(c1.events.some((e) => e.k === GEV.HIT));
  for (const c of [c1, c2, c3, c4]) {
    const mySlot = c.starts[0].you.slot;
    assert.ok(!c.events.some((e) => e.k === GEV.SHOT && e.by === mySlot), '自分の shot は届かない');
    assert.ok(c.events.some((e) => e.k === GEV.SHOT && e.by !== mySlot), 'ほかの人の shot は届く');
    assert.deepEqual(c.errors.filter((e) => e !== ERR.BAD_REQUEST), []);
  }
  // hit のあとで、その人の kill が届く
  const firstKill = c2.events.findIndex((e) => e.k === GEV.KILL);
  assert.ok(c2.events.slice(0, firstKill).some((e) => e.k === GEV.HIT && e.to === kills[0].to && e.hp === 0));
  assert.equal(c1.room.phase, PHASE.RESULT);
  assert.deepEqual(await c1.emit(EV.NET_PING, { c: 1 }), { c: 1, t: -1 });

  // --- ロビーに戻る ---
  await waitFor(() => [c1, c2, c3, c4].every((c) => c.room.phase === PHASE.LOBBY), 4000, 'ロビーに戻る');

  // --- 退室とホストの引き継ぎ ---
  c1.socket.emit(EV.ROOM_LEAVE);
  await waitFor(() => c2.room.members.length === 3, 2000, '退室の room:state');
  assert.equal(c2.room.hostId, c2.socket.id);
  c2.socket.close();   // 切断も退室と同じ
  await waitFor(() => c3.room.members.length === 2, 2000, '切断の room:state');
  assert.equal(c3.room.hostId, c3.socket.id);
  assert.deepEqual(await c1.emit(EV.ROOM_START), { ok: false, code: ERR.NOT_IN_ROOM });
});

test('途中参加・復活・回数の上限', async () => {
  const host = client('ホスト'), late = client('あとから'), flood = client('連打');
  await Promise.all([host, late, flood].map(connected));
  host.play = false; late.play = false;   // 撃たない（試合を終わらせない）
  const made = await host.emit(EV.ROOM_CREATE, { name: 'ホスト' });
  assert.deepEqual(await host.emit(EV.ROOM_START), { ok: true }, '1人でも始められる');
  await waitFor(() => host.snaps >= 5, 3000, 'game:snap');
  assert.equal(host.lastSnap.o.length, 0);

  // 途中参加: 返事のあとで match:start が届き、すぐ動ける
  const order = [];
  late.socket.on(EV.MATCH_START, () => order.push('start'));
  late.socket.on(EV.ROOM_STATE, () => order.push('state'));
  const res = await new Promise((resolve) => {
    late.socket.emit(EV.ROOM_JOIN, { code: made.room.code, name: 'あとから' }, (r) => { order.push('ack'); resolve(r); });
  });
  assert.equal(res.ok, true);
  assert.equal(res.room.phase, PHASE.PLAYING);
  await waitFor(() => late.starts.length === 1 && late.snaps >= 5, 3000, '途中参加の match:start');
  assert.deepEqual(order.slice(0, 3), ['ack', 'state', 'start'], '返事 → room:state → match:start の順');
  assert.equal(late.starts[0].you.team, TEAM.B);
  await waitFor(() => host.lastSnap.o.length === 1, 2000, 'ホストの状態に途中参加の人が入る');
  assert.ok(host.events.some((e) => e.k === GEV.SPAWN && e.slot === late.starts[0].you.slot));
  assert.ok(late.events.some((e) => e.k === GEV.SPAWN && e.slot === 0), 'いま出ている人の spawn が届く');

  // ホストが撃って倒す → 1秒後に復活
  host.play = true;
  await waitFor(() => host.events.some((e) => e.k === GEV.KILL && e.to === 1), 10000, 'キル');
  host.play = false;
  const spawnsBefore = late.events.filter((e) => e.k === GEV.SPAWN && e.slot === 1).length;
  await waitFor(() => late.events.filter((e) => e.k === GEV.SPAWN && e.slot === 1).length > spawnsBefore, 3000, '復活の spawn');
  await waitFor(() => (late.lastSnap.me[8] & FLAG.DEAD) === 0 && late.lastSnap.me[9] === cfg.player.hpMax, 2000, '復活後の HP');
  assert.deepEqual(host.lastSnap.s, [1, 0]);

  // 1秒に150を超えるメッセージは捨てて RATE_LIMIT
  for (let i = 0; i < 400; i++) flood.socket.emit(EV.NET_PING, { c: i }, () => {});
  await waitFor(() => flood.errors.includes(ERR.RATE_LIMIT), 3000, 'RATE_LIMIT');
});
