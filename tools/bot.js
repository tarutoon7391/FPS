#!/usr/bin/env node
// 部屋に入って走って撃つだけのテスト用クライアント（docs/01_計画書.md §6）。
// 1人では多人数の対戦を試せないので、これで人数を足す。
//
//   node tools/bot.js --url http://localhost:3000 --code ABCD --n 3      いまある部屋に3体入れる
//   node tools/bot.js --url http://localhost:3000 --create --start --n 4  部屋を作って4体で始める（コードを表示）
//
//   --name 名前の頭（既定 BOT）  --duration 秒（たったら終わる）  --quiet 途中経過を出さない
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { io } from 'socket.io-client';
import cfg from '../shared/config.js';
import { EV, BTN, FLAG, GEV, PHASE } from '../shared/constants.js';
import { getMap } from '../shared/maps/index.js';
import { raycastWorld } from '../shared/collide.js';

// bot の動きの調整値（ゲームの決まりではない）
const AIM_NOISE = 0.022;        // 狙いのぶれ（ラジアン）
const REACT_TICKS = 14;         // 敵が見えてから撃ちはじめるまで
const CHEST_Y = 1.1;            // 狙う高さ
const STUCK_CHECK_TICKS = 30;
const TICK_MS = 1000 / cfg.net.tickRate;

const wrapPi = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
const r4 = (v) => Math.round(v * 10000) / 10000;
const rand = (a, b) => a + Math.random() * (b - a);

/**
 * bot を1体作る。
 * @param opts { url, name, log?: (msg) => void }
 */
export function createBot({ url, name, log = () => {} }) {
  const socket = io(url, { transports: ['websocket', 'polling'], forceNew: true, reconnection: false });
  const bot = {
    socket, name, id: null, slot: -1, team: null, room: null, playing: false,
    kills: 0, deaths: 0, shotsHit: 0, errors: [], lastScore: [0, 0], results: [],
    create, join, start, leave, close,
  };

  let map = null, me = null, others = [], snapT = 0;
  let seq = 0, timer = null, due = 0, last = 0;
  // 動きの状態
  let strafe = 1, strafeLeft = 0, seenTicks = 0, noiseYaw = 0, noisePitch = 0;
  let wanderYaw = rand(-Math.PI, Math.PI), wanderLeft = 0, stuckAt = null, stuckLeft = STUCK_CHECK_TICKS;
  let yaw = 0, pitch = 0;

  const emitAck = (ev, data) => new Promise((resolve) => {
    const cb = (err, res) => resolve(err ? { ok: false, code: 'NO_ANSWER' } : res);
    if (data === undefined) socket.timeout(5000).emit(ev, cb); else socket.timeout(5000).emit(ev, data, cb);
  });
  const whenConnected = () => (socket.connected ? Promise.resolve() : new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', (e) => reject(new Error(`つながらない: ${e.message}`)));
  }));

  function onJoined(res) {
    if (!res || !res.ok) return res;
    bot.id = res.you.id; bot.slot = res.you.slot; bot.room = res.room;
    const mine = res.room.members.find((m) => m.slot === bot.slot);
    bot.team = mine ? mine.team : null;
    return res;
  }
  async function create() { await whenConnected(); return onJoined(await emitAck(EV.ROOM_CREATE, { name })); }
  async function join(code) { await whenConnected(); return onJoined(await emitAck(EV.ROOM_JOIN, { code, name })); }
  function start() { return emitAck(EV.ROOM_START); }
  function leave() { stopLoop(); socket.emit(EV.ROOM_LEAVE); bot.room = null; }
  function close() { stopLoop(); socket.close(); }

  socket.on(EV.ROOM_STATE, (rs) => {
    bot.room = rs;
    const mine = rs.members.find((m) => m.id === bot.id);
    if (mine) { bot.slot = mine.slot; bot.team = mine.team; }
  });
  socket.on(EV.MATCH_START, (ms) => {
    map = getMap(ms.mapId) || getMap('arena1');
    bot.slot = ms.you.slot; bot.team = ms.you.team;
    me = null; others = []; snapT = 0; seq = 0;
    bot.playing = true;
    startLoop();
    log(`${name}: 試合開始（slot ${bot.slot}・チーム ${bot.team}）`);
  });
  socket.on(EV.GAME_SNAP, (s) => { me = s.me; others = s.o; snapT = s.t; bot.lastScore = s.s; });
  socket.on(EV.GAME_EVENTS, (evs) => {
    for (const e of evs) {
      if (e.k === GEV.KILL) { if (e.by === bot.slot) bot.kills += 1; if (e.to === bot.slot) bot.deaths += 1; }
      else if (e.k === GEV.HIT && e.by === bot.slot) bot.shotsHit += 1;
    }
  });
  socket.on(EV.MATCH_END, (res) => {
    bot.playing = false; stopLoop();
    bot.results.push(res);
    log(`${name}: 試合終了 勝ち=${res.winner} スコア=${res.score.join('-')}`);
  });
  socket.on(EV.ERROR, (e) => { bot.errors.push(e.code); log(`${name}: error ${e.code}`); });
  socket.on('disconnect', () => { bot.playing = false; stopLoop(); });

  function startLoop() {
    stopLoop();
    last = performance.now(); due = 0;
    timer = setInterval(() => {
      const now = performance.now();
      due += (now - last) / TICK_MS; last = now;
      if (due > cfg.net.maxInputsPerMessage) due = cfg.net.maxInputsPerMessage;
      const batch = [];
      while (due >= 1) { due -= 1; batch.push(think()); }
      if (batch.length) socket.emit(EV.GAME_INPUT, { i: batch });
    }, 8);
  }
  function stopLoop() { if (timer) { clearInterval(timer); timer = null; } }

  function teamOf(slot) {
    const m = bot.room && bot.room.members.find((x) => x.slot === slot);
    return m ? m.team : null;
  }

  // 入力を1個作る: [seq, mx, mz, yaw, pitch, buttons, viewTick]
  function think() {
    seq += 1;
    let mx = 0, mz = 0, buttons = 0;
    if (me && (me[8] & FLAG.DEAD) === 0) {
      const x = me[0], y = me[1], z = me[2], ammo = me[10];
      const eye = { x, y: y + cfg.player.eyeHeight, z };
      // 一番近い敵（見えている敵を優先）
      let seen = null, seenD = Infinity, near = null, nearD = Infinity;
      for (const o of others) {
        if ((o[6] & FLAG.DEAD) !== 0 || teamOf(o[0]) === bot.team || teamOf(o[0]) === null) continue;
        const dx = o[1] - x, dy = o[2] + CHEST_Y - eye.y, dz = o[3] - z;
        const d = Math.hypot(dx, dy, dz);
        if (d < nearD) { nearD = d; near = o; }
        if (d < seenD && d > 0.01 && !raycastWorld(map.solids, eye, { x: dx / d, y: dy / d, z: dz / d }, d)) { seenD = d; seen = o; }
      }
      if (seen) {
        // 撃ち合い: 敵の方を向いて、横に動きながら撃つ
        seenTicks += 1;
        const dx = seen[1] - x, dy = seen[2] + CHEST_Y - eye.y, dz = seen[3] - z;
        noiseYaw += (rand(-1, 1) * AIM_NOISE - noiseYaw) * 0.15;
        noisePitch += (rand(-1, 1) * AIM_NOISE - noisePitch) * 0.15;
        yaw = Math.atan2(-dx, -dz) + noiseYaw;
        pitch = Math.atan2(dy, Math.hypot(dx, dz)) + noisePitch;
        if (seenTicks > REACT_TICKS) buttons |= BTN.FIRE;
        if (--strafeLeft <= 0) { strafe = -strafe; strafeLeft = Math.floor(rand(30, 90)); }
        mx = strafe * 127;
        mz = seenD > 14 ? 100 : seenD < 5 ? -100 : 0;
        if (Math.random() < 0.004) buttons |= BTN.JUMP;
      } else {
        // 移動: 一番近い敵の方へ走る。引っかかったら、しばらく別の向きへ
        seenTicks = 0;
        if (wanderLeft > 0) wanderLeft -= 1;
        else if (near) wanderYaw = Math.atan2(-(near[1] - x), -(near[3] - z));
        else if (Math.random() < 0.01) wanderYaw = rand(-Math.PI, Math.PI);
        if (--stuckLeft <= 0) {
          stuckLeft = STUCK_CHECK_TICKS;
          if (stuckAt && Math.hypot(x - stuckAt.x, z - stuckAt.z) < 0.6) {
            wanderYaw = wanderYaw + (Math.random() < 0.5 ? 1 : -1) * rand(1.0, 2.2);
            wanderLeft = Math.floor(rand(40, 110));
            buttons |= BTN.JUMP;
          }
          stuckAt = { x, z };
        }
        yaw = wanderYaw; pitch = 0;
        mz = 127; buttons |= BTN.SPRINT;
        if (ammo < cfg.weapons.rifle.mag / 3) buttons |= BTN.RELOAD;
      }
    }
    yaw = wrapPi(yaw);
    return [seq, mx, mz, r4(yaw), r4(pitch), buttons, snapT];
  }

  return bot;
}

// ---- ここから下は、コマンドとして動かしたときだけ ----
function parseArgs(argv) {
  const a = { url: 'http://localhost:3000', code: '', n: 1, create: false, start: false, name: 'BOT', duration: 0, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--url') a.url = argv[++i];
    else if (k === '--code') a.code = String(argv[++i] || '').toUpperCase();
    else if (k === '--n') a.n = Math.max(1, Math.min(cfg.room.maxMembers, Number(argv[++i]) || 1));
    else if (k === '--name') a.name = argv[++i];
    else if (k === '--duration') a.duration = Number(argv[++i]) || 0;
    else if (k === '--create') a.create = true;
    else if (k === '--start') a.start = true;
    else if (k === '--quiet') a.quiet = true;
    else { console.error(`分からない引数: ${k}`); process.exit(2); }
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.create && !a.code) {
    console.error('--code ABCD（入る部屋）か --create（部屋を作る）を指定する');
    process.exit(2);
  }
  const log = a.quiet ? () => {} : (m) => console.log(m);
  const bots = [];
  let code = a.code;
  for (let i = 0; i < a.n; i++) {
    const bot = createBot({ url: a.url, name: `${a.name}${i + 1}`.slice(0, cfg.room.nameMaxLength), log });
    const res = (a.create && i === 0) ? await bot.create() : await bot.join(code);
    if (!res.ok) { console.error(`${bot.name}: 入れなかった（${res.code}）`); bot.close(); continue; }
    if (a.create && i === 0) { code = res.room.code; console.log(`部屋コード: ${code}`); }
    bots.push(bot);
  }
  if (bots.length === 0) process.exit(1);
  console.log(`${bots.length} 体が部屋 ${code} に入った`);

  // --start: ロビーにいる間は、ホストの bot が試合を始める（終わってロビーに戻ったら、また始める）
  let starting = false;
  const startTimer = a.start ? setInterval(async () => {
    const host = bots.find((b) => b.room && b.room.hostId === b.id);
    if (!host || starting || host.room.phase !== PHASE.LOBBY) return;
    starting = true;
    const res = await host.start();
    if (!res.ok && !a.quiet) console.log(`開始できなかった（${res.code}）`);
    starting = false;
  }, 1500) : null;

  const report = () => {
    const b0 = bots[0];
    console.log(`スコア ${b0.lastScore.join('-')} | ` + bots.map((b) => `${b.name}(${b.team}) ${b.kills}K/${b.deaths}D`).join('  '));
  };
  const reportTimer = a.quiet ? null : setInterval(report, 10000);

  const finish = () => {
    if (startTimer) clearInterval(startTimer);
    if (reportTimer) clearInterval(reportTimer);
    report();
    const errs = bots.flatMap((b) => b.errors);
    console.log(`終わり。試合の決着 ${bots[0].results.length} 回、error ${errs.length} 件${errs.length ? `（${[...new Set(errs)].join(', ')}）` : ''}`);
    for (const b of bots) b.close();
    setTimeout(() => process.exit(0), 200);
  };
  if (a.duration > 0) setTimeout(finish, a.duration * 1000);
  process.on('SIGINT', finish);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
