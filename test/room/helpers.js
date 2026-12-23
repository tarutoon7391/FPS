// room のテスト用の道具。本物のソケットと本物の戦闘の代わりに、記録するだけのものを使う。
import baseCfg from '../../shared/config.js';
import { GEV, FLAG } from '../../shared/constants.js';
import { createRoomManager } from '../../server/room/index.js';

/** 試合が早く終わる設定 */
export function testCfg(over = {}) {
  const cfg = structuredClone(baseCfg);
  Object.assign(cfg.match, { killTarget: 3, timeLimitSec: 2, respawnSec: 1 }, over.match);
  Object.assign(cfg.room, { resultSec: 1 }, over.room);
  Object.assign(cfg.net, { idleKickSec: 1 }, over.net);
  return cfg;
}

/** 送ったものを記録するだけの io */
export function fakeIo() {
  const sent = [];
  return {
    sent,
    to(id) { return { emit(ev, data) { sent.push({ id, ev, data: structuredClone(data) }); } }; },
    /** その人へ送ったもの（ev で絞れる）。取り出したぶんは消える */
    take(id, ev) {
      const out = [];
      for (let i = 0; i < sent.length; i++) {
        if (sent[i].id === id && (!ev || sent[i].ev === ev)) { out.push(sent[i]); sent.splice(i--, 1); }
      }
      return out;
    },
    clear() { sent.length = 0; },
  };
}

/** 呼ばれたことを記録するだけの戦闘。kill() で「倒した」を起こせる */
export function fakeGameFactory() {
  const games = [];
  function createGame({ map, cfg, hooks }) {
    const g = {
      tick: 0, map, cfg, hooks,
      players: new Map(),     // slot → { team, point, dead, idle }
      respawned: [], pushed: [], events: [],
      addPlayer(slot, team, point) { g.players.set(slot, { team, point, dead: false, idle: 0 }); },
      removePlayer(slot) { g.players.delete(slot); },
      respawn(slot, point) { const p = g.players.get(slot); if (p) { p.dead = false; p.point = point; g.respawned.push({ slot, point }); } },
      pushInputs(slot, inputs) { g.pushed.push({ slot, inputs }); const p = g.players.get(slot); if (p) p.idle = 0; },
      step() { g.tick += 1; for (const p of g.players.values()) p.idle += 1; },
      snapshotFor(slot) {
        if (!g.players.has(slot)) return null;
        const o = [];
        for (const [s, p] of g.players) if (s !== slot) o.push([s, p.point.x, 0, p.point.z, p.point.yaw, 0, p.dead ? FLAG.DEAD : FLAG.ON_GROUND]);
        return { a: 0, me: [], o };
      },
      drainEvents() { const e = g.events; g.events = []; return e; },
      alivePositions(team) {
        const out = [];
        for (const p of g.players.values()) if (p.team === team && !p.dead) out.push({ x: p.point.x, z: p.point.z });
        return out;
      },
      idleTicks(slot) { const p = g.players.get(slot); return p ? p.idle : 0; },
      // --- テストから使う ---
      /** by が to を倒した（hit の出来事 → onKill の順は本物と同じ） */
      kill(by, to, head = false) {
        g.events.push({ k: GEV.HIT, by, to, dmg: 20, head: head ? 1 : 0, hp: 0 });
        g.players.get(to).dead = true;
        hooks.onKill({ by, to, head });
      },
      /** 全員が入力を送りつづけていることにする */
      keepAlive() { for (const p of g.players.values()) p.idle = 0; },
    };
    games.push(g);
    return g;
  }
  return { createGame, games, last: () => games[games.length - 1] };
}

/** 部屋の管理ひとそろい */
export function setup(over) {
  const cfg = testCfg(over);
  const io = fakeIo();
  const fg = fakeGameFactory();
  const rooms = createRoomManager({ io, cfg, createGame: fg.createGame });
  /** n ティック進める（入力は届いていることにする） */
  const ticks = (n, alive = true) => {
    for (let i = 0; i < n; i++) { if (alive && fg.last()) fg.last().keepAlive(); rooms.tickAll(); }
  };
  /** 部屋を作って n 人にする。→ { code, ids } */
  const fill = (n) => {
    const ids = [];
    const r = rooms.create('s0', 'P0'); ids.push('s0');
    for (let i = 1; i < n; i++) { rooms.join(`s${i}`, r.room.code, `P${i}`); ids.push(`s${i}`); }
    io.clear();
    return { code: r.room.code, ids };
  };
  return { cfg, io, fg, rooms, ticks, fill };
}
