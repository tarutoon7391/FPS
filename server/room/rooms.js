// 部屋の管理（docs/02_仕様書.md §1.1・§1.2・§5.2）。部屋と試合はメモリに持つ。
import { EV, ERR, PHASE } from '../../shared/constants.js';
import { getMap, DEFAULT_MAP_ID } from '../../shared/maps/index.js';
import { fail } from '../io.js';
import { pickTeam, teamHasRoom } from './teams.js';
import { startMatch, joinMatch, leaveMatch, tickMatch, sendMatch, notifyTimeout } from './match.js';

class Room {
  constructor(code) {
    this.code = code;
    this.phase = PHASE.LOBBY;
    this.hostId = null;
    this.members = new Map();   // socketId → { id, slot, name, team, order }
    this.score = [0, 0];
    this.game = null;           // playing の間だけ Game
    this.match = null;
    this.resultTicksLeft = 0;
  }
  slotOf(socketId) {
    const m = this.members.get(socketId);
    return m ? m.slot : -1;
  }
  memberBySlot(slot) {
    for (const m of this.members.values()) if (m.slot === slot) return m;
    return null;
  }
  sortedMembers() {
    return [...this.members.values()].sort((a, b) => a.slot - b.slot);
  }
  freeSlot(max) {
    const used = new Set();
    for (const m of this.members.values()) used.add(m.slot);
    for (let s = 0; s < max; s++) if (!used.has(s)) return s;
    return -1;
  }
  /** RoomState（§3.4） */
  state() {
    return {
      code: this.code, phase: this.phase, hostId: this.hostId,
      members: this.sortedMembers().map((m) => ({ id: m.id, slot: m.slot, name: m.name, team: m.team })),
      score: [this.score[0], this.score[1]],
    };
  }
}

/**
 * @param {{ io: Object, cfg: Object, createGame: Function, map?: Object }} opts
 *   map は省くと既定のマップ（テストでは小さなマップを渡せる）
 * @returns {import('../contract.js').RoomManager}
 */
export function createRoomManager({ io, cfg, createGame, map }) {
  const byCode = new Map();     // code → Room
  const bySocket = new Map();   // socketId → Room
  const deps = { io, cfg, createGame, map: map || getMap(DEFAULT_MAP_ID) };
  let order = 0;                // 入った順（ホストの引き継ぎに使う）

  function newCode() {
    const { codeLength, codeChars } = cfg.room;
    for (;;) {
      let c = '';
      for (let i = 0; i < codeLength; i++) c += codeChars[Math.floor(Math.random() * codeChars.length)];
      if (!byCode.has(c)) return c;
    }
  }

  function broadcastState(room) {
    const st = room.state();
    for (const m of room.members.values()) io.to(m.id).emit(EV.ROOM_STATE, st);
  }

  function addMember(room, socketId, name) {
    const mem = {
      id: socketId, slot: room.freeSlot(cfg.room.maxMembers), name,
      team: pickTeam(room.members.values()), order: order++,
    };
    room.members.set(socketId, mem);
    bySocket.set(socketId, room);
    if (!room.hostId) room.hostId = socketId;
    return mem;
  }

  const joined = (room, mem) => ({ ok: true, you: { id: mem.id, slot: mem.slot }, room: room.state() });

  const rooms = {
    /** `room:create` */
    create(socketId, name) {
      if (bySocket.has(socketId)) return fail(ERR.ALREADY_IN_ROOM);
      const room = new Room(newCode());
      byCode.set(room.code, room);
      const mem = addMember(room, socketId, name);
      return joined(room, mem);
    },

    /**
     * `room:join`。reply を渡すと、返事（ack）→ `room:state` → （試合中なら）`match:start` の順で届くように、
     * 返事を先に送る
     */
    join(socketId, code, name, reply) {
      const answer = (res) => { if (reply) reply(res); return res; };
      if (bySocket.has(socketId)) return answer(fail(ERR.ALREADY_IN_ROOM));
      const room = byCode.get(code);
      if (!room) return answer(fail(ERR.ROOM_NOT_FOUND));
      if (room.members.size >= cfg.room.maxMembers) return answer(fail(ERR.ROOM_FULL));
      const mem = addMember(room, socketId, name);
      const res = answer(joined(room, mem));
      broadcastState(room);
      // 試合の途中なら、すぐ出撃する
      if (room.phase === PHASE.PLAYING && room.game) joinMatch(room, mem, deps);
      return res;
    },

    /** `room:leave`・切断・タイムアウト。部屋に居なければ何もしない */
    leave(socketId) {
      const room = bySocket.get(socketId);
      if (!room) return false;
      const mem = room.members.get(socketId);
      leaveMatch(room, mem);
      room.members.delete(socketId);
      bySocket.delete(socketId);
      if (room.members.size === 0) {
        // 全員抜けたら部屋を消す
        room.game = null; room.match = null;
        byCode.delete(room.code);
        return true;
      }
      if (room.hostId === socketId) {
        // 一番古くからいる人が引き継ぐ
        let oldest = null;
        for (const m of room.members.values()) if (!oldest || m.order < oldest.order) oldest = m;
        room.hostId = oldest.id;
      }
      broadcastState(room);
      return true;
    },

    /** `room:team` */
    setTeam(socketId, team) {
      const room = bySocket.get(socketId);
      if (!room) return fail(ERR.NOT_IN_ROOM);
      if (room.phase !== PHASE.LOBBY) return fail(ERR.BAD_PHASE);
      const mem = room.members.get(socketId);
      if (mem.team === team) return { ok: true };
      if (!teamHasRoom(room.members.values(), team, cfg)) return fail(ERR.TEAM_FULL);
      mem.team = team;
      broadcastState(room);
      return { ok: true };
    },

    /** `room:start` */
    start(socketId) {
      const room = bySocket.get(socketId);
      if (!room) return fail(ERR.NOT_IN_ROOM);
      if (room.hostId !== socketId) return fail(ERR.NOT_HOST);
      if (room.phase !== PHASE.LOBBY) return fail(ERR.BAD_PHASE);
      startMatch(room, deps);
      broadcastState(room);
      return { ok: true };
    },

    /** ループから1ティックごと */
    tickAll() {
      for (const room of [...byCode.values()]) {
        if (room.phase === PHASE.PLAYING && room.game) {
          const ended = tickMatch(room, deps, (mem) => {
            rooms.leave(mem.id);
            notifyTimeout(io, mem.id);
          });
          if (ended) broadcastState(room);
        } else if (room.phase === PHASE.RESULT) {
          room.resultTicksLeft -= 1;
          if (room.resultTicksLeft <= 0) {
            room.phase = PHASE.LOBBY;
            broadcastState(room);
          }
        }
      }
    },

    /** ループから送信のたび */
    sendAll() {
      for (const room of byCode.values()) {
        if (room.phase === PHASE.PLAYING && room.game) sendMatch(room, deps);
      }
    },

    roomOf(socketId) { return bySocket.get(socketId) || null; },

    /** 確認用: 今ある部屋の数 */
    count() { return byCode.size; },
  };
  return rooms;
}
