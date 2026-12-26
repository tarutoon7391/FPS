// 通信と予測のまとめ役（docs/02_仕様書.md §3.7・§6）。
// state に書きこみ、bus に出来事を出す。位置も当たりも勝敗も、決めるのはサーバーだけ。
import cfg from '../../../shared/config.js';
import { EV, GEV, PHASE, ERR } from '../../../shared/constants.js';
import { getMap } from '../../../shared/maps/index.js';
import { state, bus } from '../state.js';
import { input } from '../view/input.js';
import { connect } from './socket.js';
import { createClock } from './clock.js';
import { createPredictor } from './predict.js';
import { createInterp } from './interp.js';
import { installActions } from './actions.js';

const STEP = 1 / cfg.net.tickRate;
const MAX_STEPS_PER_FRAME = cfg.net.maxInputsPerMessage;

let socket = null;
let game = null;          // 試合中だけ { predictor, map }
const clock = createClock(cfg);
const interp = createInterp(cfg);
let acc = 0;              // まだ入力にしていない時間
let pingTimer = null;
const tmp = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0 };

function setScreen(screen) {
  input.setActive(screen === 'game');
  if (state.screen === screen) return;
  state.screen = screen;
  bus.emit('screen', { screen });
}

function memberOf(slot) {
  return state.room ? state.room.members.find((m) => m.slot === slot) || null : null;
}

function endGame() {
  game = null;
  acc = 0;
  clock.reset();
  interp.reset();
  state.players.clear();
  state.me = null;
}

function leaveToTitle() {
  endGame();
  state.room = null; state.you = null; state.match = null; state.result = null;
  setScreen('title');
}

function applyRoom(room) {
  state.room = room;
  if (state.you) {
    const mine = room.members.find((m) => m.id === state.you.id);
    if (mine) { state.you.slot = mine.slot; state.you.team = mine.team; state.you.body = mine.body; state.you.gun = mine.gun; }
  }
  // 名前とチームの変化を、描いている人たちへ反映する
  for (const [slot, p] of state.players) {
    const m = room.members.find((x) => x.slot === slot);
    if (m) { p.name = m.name; p.team = m.team; p.body = m.body; p.gun = m.gun; }
  }
  if (state.match && Array.isArray(room.score)) state.match.score = room.score;
  // 結果を見せ終わってロビーに戻った
  if (room.phase === PHASE.LOBBY && (state.screen === 'result' || state.screen === 'game')) {
    endGame();
    state.match = null; state.result = null;
    setScreen('lobby');
  }
}

function onJoined(res) {
  const mine = res.room.members.find((m) => m.id === res.you.id);
  state.you = { id: res.you.id, slot: res.you.slot, team: mine ? mine.team : null, body: mine ? mine.body : undefined, gun: mine ? mine.gun : undefined };
  state.result = null;
  applyRoom(res.room);
  if (state.screen === 'title') setScreen('lobby');   // 試合の途中なら、すぐ match:start が届いて game になる
}

function onMatchStart(d) {
  const map = getMap(d.mapId);
  if (!map || !state.you) return;
  endGame();
  state.you.slot = d.you.slot; state.you.team = d.you.team;
  game = { predictor: createPredictor({ cfg, map, slot: d.you.slot }), map };
  state.me = game.predictor.me;
  state.match = {
    mapId: d.mapId, score: [0, 0], killTarget: d.killTarget,
    timeLeftSec: d.timeLimitTicks / cfg.net.tickRate,
  };
  state.result = null;
  // ゲーム画面へは、最初の状態が届いてから切りかえる（届く前は自分の位置が分からない）
}

function onSnap(s) {
  if (!game || !s || !Array.isArray(s.me) || !Array.isArray(s.o)) return;
  clock.onSnapshot(s.t, performance.now());
  game.predictor.onSnapshot(s.a, s.me);
  if (state.screen !== 'game' && state.screen !== 'result') setScreen('game');
  const present = new Set();
  for (const row of s.o) { present.add(row[0]); interp.push(s.t, row); }
  interp.prune(present);
  for (const slot of [...state.players.keys()]) if (!present.has(slot)) state.players.delete(slot);
  if (state.match) {
    state.match.score = s.s;
    state.match.timeLeftSec = Math.max(0, s.r / cfg.net.tickRate);
  }
}

function onEvents(list) {
  if (!Array.isArray(list)) return;
  for (const e of list) {
    if (!e) continue;
    if (e.k === GEV.HIT && state.me && state.you && e.to === state.you.slot) state.me.hp = e.hp;
    if (e.k === GEV.SHOT || e.k === GEV.HIT || e.k === GEV.KILL || e.k === GEV.SPAWN) bus.emit(e.k, e);
  }
}

function sendPing() {
  if (!socket || !socket.connected) return;
  socket.timeout(4000).emit(EV.NET_PING, { c: performance.now() }, (err, res) => {
    if (err || !res || typeof res.c !== 'number') return;
    const rtt = Math.max(0, performance.now() - res.c);
    state.net.pingMs = state.net.pingMs > 0 ? Math.round(state.net.pingMs * 0.6 + rtt * 0.4) : Math.round(rtt);
  });
}

export function init() {
  socket = connect();
  installActions(socket, { onJoined, onLeft: leaveToTitle });

  socket.on('connect', () => { state.net.connected = true; sendPing(); });
  socket.on('disconnect', () => {
    state.net.connected = false;
    if (state.room) {
      // 部屋はサーバーのメモリにあるので、切れたら入り直しになる
      leaveToTitle();
      bus.emit('error', { code: 'DISCONNECTED', msg: 'サーバーとの接続が切れた' });
    }
  });
  socket.on(EV.ROOM_STATE, (room) => { if (state.you && room && Array.isArray(room.members)) applyRoom(room); });
  socket.on(EV.MATCH_START, onMatchStart);
  socket.on(EV.GAME_SNAP, onSnap);
  socket.on(EV.GAME_EVENTS, onEvents);
  socket.on(EV.MATCH_END, (d) => {
    if (!state.you || !d) return;
    state.result = d;
    if (state.match && Array.isArray(d.score)) state.match.score = d.score;
    setScreen('result');
  });
  socket.on(EV.ERROR, (e) => {
    if (!e) return;
    if (e.code === ERR.TIMEOUT) leaveToTitle();   // 入力が長く届かず、部屋から外された
    bus.emit('error', { code: e.code, msg: e.msg });
  });

  pingTimer = setInterval(sendPing, cfg.net.pingIntervalMs);
  // 動作確認用（コンソールから状態を見る）
  globalThis.__fps = { state, bus, cfg };
}

export function update(dt) {
  if (!game || state.screen === 'result') { acc = 0; return; }
  const pred = game.predictor;
  const now = performance.now();
  const est = clock.now(now);
  const viewTick = est < 0 ? 0 : est - cfg.net.interpDelayTicks;

  // 1/60秒きざみで入力を作り、先に動かして、同じ入力を送る
  acc += dt;
  if (acc > STEP * MAX_STEPS_PER_FRAME) acc = STEP * MAX_STEPS_PER_FRAME;   // 止まっていたぶんは追いかけない
  const out = [];
  while (acc >= STEP) {
    acc -= STEP;
    const { wire, events } = pred.tick(input.sample(), viewTick);
    out.push(wire);
    for (const e of events) bus.emit('sim', e);
  }
  if (out.length && socket.connected) socket.emit(EV.GAME_INPUT, { i: out });
  pred.render(dt, acc / STEP);

  // ほかの人は、少し前のティックの位置を補間して描く
  for (const slot of interp.slots()) {
    if (!interp.sample(slot, viewTick, tmp)) continue;
    let p = state.players.get(slot);
    if (!p) {
      const m = memberOf(slot);
      p = { slot, name: m ? m.name : '', team: m ? m.team : null, body: m ? m.body : undefined, gun: m ? m.gun : undefined, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0 };
      state.players.set(slot, p);
    }
    p.x = tmp.x; p.y = tmp.y; p.z = tmp.z; p.yaw = tmp.yaw; p.pitch = tmp.pitch; p.flags = tmp.flags;
  }
}
